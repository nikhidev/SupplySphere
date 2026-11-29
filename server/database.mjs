import {PGlite} from '@electric-sql/pglite';
import pg from 'pg';
import {mkdir,readFile} from 'node:fs/promises';
import {dirname} from 'node:path';

export async function connect({url,path}={}){
  let db;
  if(url){
    const pool=new pg.Pool({connectionString:url});
    db={query:pool.query.bind(pool),close:pool.end.bind(pool),async transaction(work){
      const client=await pool.connect();
      try{await client.query('BEGIN');const result=await work(client);await client.query('COMMIT');return result;}
      catch(error){await client.query('ROLLBACK');throw error;}
      finally{client.release();}
    }};
  }else{
    if(path)await mkdir(dirname(path),{recursive:true});
    db=new PGlite(path);
  }
  const schema=await readFile(new URL('../db/schema.sql',import.meta.url),'utf8');
  await db.transaction(async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(10540)');
    if(url)await tx.query(schema);else await tx.exec(schema);
    await tx.query("INSERT INTO accounts VALUES ('procurement','Meera Rao','procurement'),('supplier','Kiran Shah','supplier'),('warehouse','Aditi Menon','warehouse'),('planner','Avery Chen','planner'),('quality','Riley Sen','quality'),('finance','Taylor Das','finance') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO suppliers VALUES ('vertex','supplier','Vertex Metals',7),('northline',NULL,'Northline Components',4) ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO warehouses VALUES ('plant','Bengaluru Plant') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO bins VALUES ('A-01','plant') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO items VALUES ('steel','Steel sheet','g','raw'),('bolt','Mounting bolt','each','raw'),('housing','Drive housing','each','finished') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO boms VALUES ('drive-v1','housing',1) ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO bom_lines VALUES ('drive-v1','steel',500),('drive-v1','bolt',4) ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO lots (id,item,bin,qty,state) VALUES ('c440cbe6-01be-42b0-9bc3-9409ed246abb','steel','A-01',20000,'available'),('8e643c74-1a63-4da1-8d90-ed6045004630','bolt','A-01',240,'available') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO ledger (id,lot,delta,kind,ref,actor) VALUES ('8c6a312c-5717-4cec-8a78-8f7623a90eae','c440cbe6-01be-42b0-9bc3-9409ed246abb',20000,'opening','c440cbe6-01be-42b0-9bc3-9409ed246abb','warehouse'),('feb768ed-8a79-47ce-92f6-003f5f027eea','8e643c74-1a63-4da1-8d90-ed6045004630',240,'opening','8e643c74-1a63-4da1-8d90-ed6045004630','warehouse') ON CONFLICT DO NOTHING");
    await tx.query("INSERT INTO work_orders (id,bom,bin,qty,state) VALUES ('53fa8788-ec58-47ac-a8b3-a6d6fb4371e2','drive-v1','A-01',30,'planned'),('7b525faf-4286-4c39-98cb-b914253062bc','drive-v1','A-01',20,'planned') ON CONFLICT DO NOTHING");
  });
  return db;
}
