import {randomUUID} from 'node:crypto';
import {Problem} from './security.mjs';

export const one=async(db,sql,values=[])=>{
  const {rows}=await db.query(sql,values);
  return rows[0];
};
export async function audit(tx,event,ref,actor){
  await tx.query('INSERT INTO audit(id,event,ref,actor) VALUES ($1,$2,$3,$4)',[randomUUID(),event,ref,actor]);
}
export async function movement(tx,lot,delta,kind,ref,actor){
  await tx.query('INSERT INTO ledger(id,lot,delta,kind,ref,actor) VALUES ($1,$2,$3,$4,$5,$6)',[randomUUID(),lot,delta,kind,ref,actor]);
}
export async function advance(db,id,action,actor){
  return db.transaction(async tx=>{
    const work=await one(tx,`SELECT w.*,b.product FROM work_orders w JOIN boms b ON b.id=w.bom
      WHERE w.id=$1 FOR UPDATE OF w`,[id]);
    if(!work)throw new Problem(404,'Work order not found.');
    if(action==='release'){
      if(work.state==='released')return {id,state:work.state};
      if(work.state!=='planned')throw new Problem(409,'This order has already completed.');
      const {rows:parts}=await tx.query('SELECT * FROM bom_lines WHERE bom=$1 ORDER BY item',[work.bom]);
      if(!parts.length)throw new Problem(422,'The BOM has no material lines.');
      for(const part of parts){
        let need=part.qty*work.qty;
        const {rows:lots}=await tx.query(`SELECT * FROM lots WHERE item=$1 AND bin=$2 AND state='available'
          AND qty>reserved ORDER BY created,id FOR UPDATE`,[part.item,work.bin]);
        for(const lot of lots){
          if(need===0)break;
          const take=Math.min(need,lot.qty-lot.reserved);
          await tx.query('UPDATE lots SET reserved=reserved+$2 WHERE id=$1',[lot.id,take]);
          await tx.query('INSERT INTO reservations VALUES ($1,$2,$3)',[id,lot.id,take]);
          need-=take;
        }
        if(need)throw new Problem(409,'Insufficient available '+part.item+' stock. No materials were reserved.');
      }
      await tx.query("UPDATE work_orders SET state='released' WHERE id=$1",[id]);
      await audit(tx,'work.released',id,actor);
      return {id,state:'released'};
    }
    if(work.state==='completed'){
      const saved=await one(tx,'SELECT id FROM lots WHERE source=$1',[id]);
      return {id,state:'completed',batch:saved.id};
    }
    if(work.state!=='released')throw new Problem(409,'Reserve materials before completing the order.');
    const {rows:parts}=await tx.query(`SELECT r.* FROM reservations r JOIN lots l ON l.id=r.lot
      WHERE r.work_order=$1 ORDER BY l.item,l.created,l.id FOR UPDATE OF l`,[id]);
    for(const part of parts){
      await tx.query('UPDATE lots SET qty=qty-$2,reserved=reserved-$2 WHERE id=$1',[part.lot,part.qty]);
      await movement(tx,part.lot,-part.qty,'consume',id,actor);
    }
    const batch=randomUUID();
    await tx.query("INSERT INTO lots (id,item,bin,qty,state,source) VALUES ($1,$2,$3,$4,'hold',$5)",[batch,work.product,work.bin,work.qty,id]);
    await movement(tx,batch,work.qty,'produce',id,actor);
    await tx.query("UPDATE work_orders SET state='completed' WHERE id=$1",[id]);
    await audit(tx,'work.completed',id,actor);
    return {id,state:'completed',batch};
  });
}
