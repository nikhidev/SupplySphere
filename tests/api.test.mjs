import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import request from 'supertest';
import {connect} from '../server/database.mjs';
import {apiFor} from '../server/api.mjs';

const password='synthetic-api-test-credential';
const ids=['procurement','supplier','warehouse','planner','quality','finance'];
let db,api,procurement,supplier,warehouse,planner,quality,finance;
const first='53fa8788-ec58-47ac-a8b3-a6d6fb4371e2',second='7b525faf-4286-4c39-98cb-b914253062bc';
const change=(agent,id,action)=>agent.post('/work-orders/'+id+'/actions').send({action});
before(async()=>{
  db=await connect({url:process.env.TEST_DATABASE_URL});
  api=apiFor(db,{passwords:Object.fromEntries(ids.map(id=>[id,password]))});
  [procurement,supplier,warehouse,planner,quality,finance]=ids.map(()=>request.agent(api));
  for(const [agent,account] of [procurement,supplier,warehouse,planner,quality,finance].map((agent,index)=>[agent,ids[index]]))await agent.post('/auth/login').send({account,password}).expect(200);
});
after(async()=>db?.close());
test('password and role boundaries',async()=>{
  await request(api).get('/inventory').expect(401);
  await request(api).post('/auth/login').send({account:'warehouse',password,role:'planner'}).expect(401);
  await supplier.get('/inventory').expect(403);
  await change(warehouse,first,'release').expect(403);
});
test('competing orders cannot over-allocate and shortage rolls back every material',async()=>{
  const planning=await planner.get('/planning').expect(200);
  assert.equal(planning.body.data.materials.find(item=>item.id==='steel').shortage,5000);
  const allocations=await Promise.all([change(planner,first,'release'),change(planner,second,'release')]);
  assert.deepEqual(allocations.map(item=>item.status).sort(),[200,409]);
  const winner=allocations.find(item=>item.status===200).body.data.id;
  const losing=winner===first?second:first;
  const units=winner===first?30:20;
  assert.equal((await db.query('SELECT count(*)::int AS n FROM reservations WHERE work_order=$1',[losing])).rows[0].n,0);
  const inventory=await warehouse.get('/inventory').expect(200);
  assert.equal(inventory.body.data.find(item=>item.item==='steel').reserved,units*500);
  assert.equal(inventory.body.data.find(item=>item.item==='bolt').reserved,units*4);
  await change(warehouse,losing,'complete').expect(409);
  const completed=(await change(warehouse,winner,'complete').expect(200)).body.data;
  await change(warehouse,winner,'complete').expect(200).expect(r=>assert.deepEqual(r.body.data,completed));
  const batch=completed.batch;
  const path='/lots/'+batch;
  const shipping={reference:randomUUID(),qty:2,destination:'Synthetic dispatch dock'};
  await warehouse.post(path+'/dispatch').send(shipping).expect(409);
  await warehouse.post(path+'/inspect').send({outcome:'pass',note:'Visual inspection passed'}).expect(403);
  await quality.post(path+'/inspect').send({outcome:'pass',note:'Visual inspection passed'}).expect(200);
  await warehouse.post(path+'/dispatch').send(shipping).expect(200);
  await warehouse.post(path+'/dispatch').send(shipping).expect(200);
  await warehouse.get(path+'/trace').expect(200).expect(r=>{
    assert.equal(r.body.data.lot.qty,units-2);
    assert.equal(r.body.data.sources.length,2);
    assert.equal(r.body.data.movements.filter(m=>m.kind==='dispatch').length,1);
  });
  const mismatches=await db.query(`SELECT l.id FROM lots l LEFT JOIN ledger e ON l.id=e.lot
    GROUP BY l.id HAVING coalesce(sum(e.delta),0)<>l.qty`);
  assert.equal(mismatches.rows.length,0);
});
test('supplier scope, unit conversion, approval and idempotent receipt',async()=>{
  const input={supplier:'vertex',item:'steel',qty:5,unit:'kg',price:20,due:'2099-12-01',bin:'A-01'};
  await procurement.post('/purchase-orders').send({...input,unit:'each'}).expect(422);
  const po=(await procurement.post('/purchase-orders').send(input).expect(201)).body.data.id;
  await procurement.post('/purchase-orders').send({...input,supplier:'northline'}).expect(201);
  await supplier.get('/purchase-orders').expect(200).expect(r=>{
    assert.equal(r.body.data.length,1);assert.equal(r.body.data[0].qty,5000);
  });
  const reference=randomUUID();
  await warehouse.post('/purchase-orders/'+po+'/receive').send({reference}).expect(409);
  await finance.post('/purchase-orders/'+po+'/approve').expect(200);
  const receipts=await Promise.all([warehouse.post('/purchase-orders/'+po+'/receive').send({reference}),warehouse.post('/purchase-orders/'+po+'/receive').send({reference})]);
  assert.ok(receipts.every(r=>r.status===200));
  assert.equal(receipts[0].body.data.lot,receipts[1].body.data.lot);
  await warehouse.post('/purchase-orders/'+po+'/receive').send({reference:randomUUID()}).expect(409);
  const {rows}=await db.query("SELECT count(*)::int AS n FROM ledger WHERE kind='receipt'");
  assert.equal(rows[0].n,1);
});
