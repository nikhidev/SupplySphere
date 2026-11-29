import express from 'express';
import {randomUUID} from 'node:crypto';
import {z,ZodError} from 'zod';
import {installAuth,permit,Problem,uuid} from './security.mjs';
import {one,advance,audit,movement} from './production.mjs';

const qty=z.number().int().min(1).max(1000000);
const bin=z.literal('A-01');
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value);
const warehouse=['warehouse'],planner=['planner'],quality=['quality'],purchase=['procurement','finance'],production=['planner','warehouse','quality','finance'];
const reply=(res,data,status=200)=>res.status(status).json({data});
const note=z.string().trim().min(4).max(150);
function itemQty(amount,unit,item){
  if(unit==='kg'&&item.uom==='g')return amount*1000;
  if(unit===item.uom)return amount;
  throw new Problem(422,'The measure does not match the item.');
}
export function apiFor(db,options={}){
  const api=express();
  api.disable('x-powered-by');
  let requests=0,errors=0;
  api.use((req,res,next)=>{
    const id=randomUUID();req.requestId=id;requests++;
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Request-Id':id});
    res.on('finish',()=>{
      if(res.statusCode>=500)errors++;
      if(process.env.REQUEST_LOGS==='1')console.log(JSON.stringify({id,method:req.method,route:req.route?.path,status:res.statusCode}));
    });
    if(!['GET','HEAD'].includes(req.method)&&req.headers.origin){
      try{if(new URL(req.headers.origin).host!==req.headers.host)throw new Error();}
      catch{return next(new Problem(403,'Cross-origin request rejected.'));}
    }
    next();
  });
  api.use(express.json({limit:'20kb'}));
  api.get('/health',(req,res)=>reply(res,{status:'ok'}));
  api.get('/ready',async(req,res)=>{await db.query('SELECT 1');reply(res,{status:'ready'});});
  api.get('/metrics',(req,res)=>res.type('text/plain').send('supplysphere_requests_total '+requests+'\nsupplysphere_errors_total '+errors+'\n'));
  installAuth(api,db,options);
  const list=(path,roles,sql)=>api.get(path,async(req,res)=>{
    permit(req,roles);
    const {page}=z.object({page:z.coerce.number().int().min(1).max(1000).default(1)}).parse(req.query);
    reply(res,(await db.query(sql+' LIMIT 100 OFFSET $1',[(page-1)*100])).rows);
  });
  list('/suppliers',purchase,'SELECT id,name,lead_days FROM suppliers ORDER BY name');
  list('/items',['procurement','warehouse','planner','quality','finance'],'SELECT * FROM items ORDER BY name');
  list('/warehouses',production,'SELECT w.id,w.name,b.id AS bin FROM warehouses w JOIN bins b ON b.warehouse=w.id ORDER BY b.id');
  list('/boms',production,`SELECT b.id,b.version,i.name AS product_name,json_agg(json_build_object('item',m.name,'qty',l.qty,'uom',m.uom) ORDER BY m.name) AS parts
    FROM boms b JOIN items i ON i.id=b.product JOIN bom_lines l ON l.bom=b.id JOIN items m ON m.id=l.item GROUP BY b.id,i.name ORDER BY b.id`);
  list('/inventory',production,`SELECT l.*,i.name,i.uom,i.kind FROM lots l JOIN items i ON i.id=l.item ORDER BY l.created DESC,l.id`);
  list('/ledger',['warehouse','finance'],`SELECT e.*,i.name,i.uom FROM ledger e JOIN lots l ON l.id=e.lot JOIN items i ON i.id=l.item ORDER BY e.created DESC,e.id`);
  list('/work-orders',production,`SELECT w.*,i.name AS product_name,l.id AS batch FROM work_orders w JOIN boms b ON b.id=w.bom JOIN items i ON i.id=b.product
    LEFT JOIN lots l ON l.source=w.id ORDER BY w.created DESC,w.qty DESC`);
  list('/dispatches',['warehouse','finance'],`SELECT d.*,i.name FROM dispatches d JOIN lots l ON l.id=d.lot JOIN items i ON i.id=l.item ORDER BY d.created DESC`);
  api.get('/purchase-orders',async(req,res)=>{
    permit(req,[...purchase,'supplier','warehouse']);
    const {page}=z.object({page:z.coerce.number().int().min(1).max(1000).default(1)}).parse(req.query);
    const {rows}=await db.query(`SELECT p.*,p.due::text,s.name AS supplier_name,i.name AS item_name,i.uom,l.qty,l.price,r.lot FROM purchase_orders p
      JOIN suppliers s ON s.id=p.supplier JOIN purchase_lines l ON l.po=p.id JOIN items i ON i.id=l.item LEFT JOIN receipts r ON r.po=p.id
      WHERE ($1<>'supplier' OR s.account=$2) AND ($1<>'warehouse' OR p.state<>'draft') ORDER BY p.created DESC LIMIT 100 OFFSET $3`,[req.user.role,req.user.id,(page-1)*100]);
    reply(res,rows.map(row=>req.user.role==='warehouse'?{...row,price:null}:row));
  });
  api.post('/purchase-orders',async(req,res)=>{
    permit(req,['procurement']);
    const v=z.object({supplier:z.string().max(40),item:z.string().max(40),qty,unit:z.enum(['g','kg','each']),price:z.number().int().positive().max(10000000),due:day,bin}).parse(req.body);
    const id=randomUUID();
    await db.transaction(async tx=>{
      const supplier=await one(tx,'SELECT id FROM suppliers WHERE id=$1',[v.supplier]);
      const item=await one(tx,"SELECT * FROM items WHERE id=$1 AND kind='raw'",[v.item]);
      if(!supplier||!item)throw new Problem(404,'Supplier or raw item not found.');
      const base=itemQty(v.qty,v.unit,item);
      if(base>1000000||base*v.price>1000000000)throw new Problem(422,'Purchase quantity or value exceeds the sandbox limit.');
      await tx.query("INSERT INTO purchase_orders(id,supplier,bin,state,due) VALUES ($1,$2,$3,'draft',$4)",[id,v.supplier,v.bin,v.due]);
      await tx.query('INSERT INTO purchase_lines VALUES ($1,$2,$3,$4)',[id,v.item,base,v.price]);
      await audit(tx,'purchase.drafted',id,req.user.id);
    });
    reply(res,{id,state:'draft'},201);
  });
  api.post('/purchase-orders/:id/approve',async(req,res)=>{
    permit(req,['finance']);
    const id=uuid.parse(req.params.id);
    await db.transaction(async tx=>{
      const order=await one(tx,'SELECT p.state,l.qty,l.price FROM purchase_orders p JOIN purchase_lines l ON l.po=p.id WHERE p.id=$1 FOR UPDATE OF p',[id]);
      if(!order)throw new Problem(404,'Purchase order not found.');
      if(order.state==='approved')return;
      if(order.state!=='draft')throw new Problem(409,'This order is already received.');
      if(order.qty*order.price>50000000)throw new Problem(422,'This order exceeds the configured finance approval limit.');
      await tx.query("UPDATE purchase_orders SET state='approved' WHERE id=$1",[id]);
      await audit(tx,'purchase.approved',id,req.user.id);
    });
    reply(res,{id,state:'approved'});
  });
  api.post('/purchase-orders/:id/receive',async(req,res)=>{
    permit(req,warehouse);
    const id=uuid.parse(req.params.id),{reference}=z.object({reference:uuid}).parse(req.body);
    const result=await db.transaction(async tx=>{
      const order=await one(tx,'SELECT p.*,l.item,l.qty FROM purchase_orders p JOIN purchase_lines l ON l.po=p.id WHERE p.id=$1 FOR UPDATE OF p',[id]);
      if(!order)throw new Problem(404,'Purchase order not found.');
      const saved=await one(tx,'SELECT * FROM receipts WHERE po=$1',[id]);
      if(saved){
        if(saved.reference!==reference)throw new Problem(409,'This purchase order already has a receipt.');
        return {id,lot:saved.lot};
      }
      if(order.state!=='approved')throw new Problem(409,'Finance must approve the order first.');
      const lot=randomUUID();
      await tx.query("INSERT INTO lots(id,item,bin,qty,state,source) VALUES ($1,$2,$3,$4,'available',$5)",[lot,order.item,order.bin,order.qty,id]);
      await tx.query('INSERT INTO receipts(po,reference,lot) VALUES ($1,$2,$3)',[id,reference,lot]);
      await movement(tx,lot,order.qty,'receipt',reference,req.user.id);
      await tx.query("UPDATE purchase_orders SET state='received' WHERE id=$1",[id]);
      await audit(tx,'purchase.received',id,req.user.id);
      return {id,lot};
    });
    reply(res,result);
  });
  api.post('/work-orders',async(req,res)=>{
    permit(req,planner);
    const {bom,bin:location,qty:units}=z.object({bom:z.string().max(40),bin,qty:z.number().int().min(1).max(1000)}).parse(req.body);
    const id=randomUUID();
    await db.transaction(async tx=>{
      if(!await one(tx,'SELECT id FROM boms WHERE id=$1',[bom]))throw new Problem(404,'BOM not found.');
      await tx.query("INSERT INTO work_orders (id,bom,bin,qty,state) VALUES ($1,$2,$3,$4,'planned')",[id,bom,location,units]);
      await audit(tx,'work.planned',id,req.user.id);
    });
    reply(res,{id,state:'planned'},201);
  });
  api.post('/work-orders/:id/actions',async(req,res)=>{
    const {action}=z.object({action:z.enum(['release','complete'])}).parse(req.body);
    permit(req,action==='release'?planner:warehouse);
    reply(res,await advance(db,uuid.parse(req.params.id),action,req.user.id));
  });
  api.post('/lots/:id/inspect',async(req,res)=>{
    permit(req,quality);
    const id=uuid.parse(req.params.id),{outcome,note:resultNote}=z.object({outcome:z.enum(['pass','fail']),note}).parse(req.body);
    const state=outcome==='pass'?'available':'rejected';
    await db.transaction(async tx=>{
      const lot=await one(tx,'SELECT * FROM lots WHERE id=$1 FOR UPDATE',[id]);
      if(!lot)throw new Problem(404,'Batch not found.');
      if(lot.state!=='hold')throw new Problem(409,'Only held batches can be inspected.');
      await tx.query('INSERT INTO inspections(lot,outcome,note,actor) VALUES ($1,$2,$3,$4)',[id,outcome,resultNote,req.user.id]);
      await tx.query('UPDATE lots SET state=$2 WHERE id=$1',[id,state]);
      await audit(tx,'quality.'+outcome,id,req.user.id);
    });
    reply(res,{id,state});
  });
  api.post('/lots/:id/dispatch',async(req,res)=>{
    permit(req,warehouse);
    const id=uuid.parse(req.params.id),v=z.object({reference:uuid,qty,destination:note}).parse(req.body);
    const result=await db.transaction(async tx=>{
      const lot=await one(tx,'SELECT l.*,i.kind FROM lots l JOIN items i ON i.id=l.item WHERE l.id=$1 FOR UPDATE OF l',[id]);
      if(!lot)throw new Problem(404,'Batch not found.');
      const previous=await one(tx,'SELECT * FROM dispatches WHERE reference=$1',[v.reference]);
      if(previous){
        if(previous.lot!==id||previous.qty!==v.qty||previous.destination!==v.destination)throw new Problem(409,'Dispatch reference already used.');
        return previous;
      }
      if(lot.state!=='available'||lot.kind!=='finished')throw new Problem(409,'The batch must pass quality before dispatch.');
      if(lot.qty<v.qty)throw new Problem(409,'Not enough finished units for this dispatch.');
      await tx.query('UPDATE lots SET qty=qty-$2 WHERE id=$1',[id,v.qty]);
      await movement(tx,id,-v.qty,'dispatch',v.reference,req.user.id);
      await audit(tx,'dispatch.recorded',v.reference,req.user.id);
      return one(tx,'INSERT INTO dispatches(reference,lot,qty,destination) VALUES ($1,$2,$3,$4) RETURNING *',[v.reference,id,v.qty,v.destination]);
    });
    reply(res,result);
  });
  api.get('/lots/:id/trace',async(req,res)=>{
    permit(req,production);
    const id=uuid.parse(req.params.id);
    const lot=await one(db,`SELECT l.*,i.name,i.kind FROM lots l JOIN items i ON i.id=l.item WHERE l.id=$1`,[id]);
    if(!lot)throw new Problem(404,'Lot not found.');
    const sources=(await db.query(`SELECT r.lot,r.qty,i.name,i.uom FROM reservations r JOIN lots l ON l.id=r.lot JOIN items i ON i.id=l.item WHERE r.work_order=$1`,[lot.kind==='finished'?lot.source:null])).rows;
    const movements=(await db.query('SELECT delta,kind,ref,created FROM ledger WHERE lot=$1 ORDER BY created',[id])).rows;
    const inspection=await one(db,'SELECT outcome,note,created FROM inspections WHERE lot=$1',[id]);
    reply(res,{lot,sources,movements,inspection});
  });
  api.get('/planning',async(req,res)=>{
    permit(req,['planner','finance']);
    const {rows}=await db.query(`SELECT i.id,i.name,i.uom,
      coalesce((SELECT sum(l.qty-l.reserved) FROM lots l WHERE l.item=i.id AND l.state='available'),0)::int AS available,
      coalesce((SELECT sum(w.qty*b.qty) FROM work_orders w JOIN bom_lines b ON b.bom=w.bom WHERE b.item=i.id AND w.state='planned'),0)::int AS demand,
      coalesce((SELECT sum(-e.delta) FROM ledger e JOIN lots l ON l.id=e.lot WHERE l.item=i.id AND e.kind='consume' AND e.created>now()-interval '30 days'),0)::int AS used
      FROM items i WHERE i.kind='raw' ORDER BY i.name`);
    const stats=await one(db,`SELECT (SELECT count(*) FROM work_orders WHERE state='completed')::int AS completed,
      (SELECT count(*) FROM lots WHERE state='hold')::int AS held,(SELECT count(*) FROM dispatches)::int AS dispatched,
      (SELECT count(*) FROM receipts)::int AS receipts,
      (SELECT count(*) FROM receipts r JOIN purchase_orders p ON p.id=r.po WHERE r.received_at::date<=p.due)::int AS on_time,
      (SELECT count(*) FROM lots WHERE qty>0 AND created<now()-interval '30 days')::int AS aged,
      (SELECT count(*) FROM inspections WHERE outcome='pass')::int AS passed,
      (SELECT count(*) FROM inspections)::int AS inspected,
      (SELECT coalesce(sum(qty),0) FROM work_orders WHERE state='planned')::int AS scheduled`);
    if(process.env.PLANNING_URL){
      try{
        const response=await fetch(new URL('/plan',process.env.PLANNING_URL),{method:'POST',headers:{'Content-Type':'application/json','X-Service-Key':process.env.SERVICE_KEY||''},body:JSON.stringify({materials:rows,stats}),signal:AbortSignal.timeout(1800)});
        if(response.ok)return reply(res,await response.json());
      }catch{}
    }
    reply(res,{materials:rows.map(m=>({...m,shortage:Math.max(0,m.demand-m.available),reorder:Math.ceil(m.used*7/30),forecast:m.used})),stats,capacity:Math.max(0,100-stats.scheduled),source:'local fallback'});
  });
  api.use((req,res,next)=>next(new Problem(404,'Endpoint not found.')));
  api.use((error,req,res,next)=>{
    const code=error instanceof Problem?error.status:error instanceof ZodError?400:error.code==='23505'?409:error.type==='entity.too.large'?413:error.type==='entity.parse.failed'?400:500;
    if(code===500)console.error(JSON.stringify({id:req.requestId,error:error.code||error.name}));
    res.status(code).json({error:{message:error instanceof Problem?error.message:code===409?'That reference already exists.':code===400?'Check the request fields.':code===413?'Request too large.':'The request could not be completed.',requestId:req.requestId}});
  });
  return api;
}
