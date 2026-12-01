import express from 'express';
import next from 'next';
import {connect} from './database.mjs';
import {apiFor} from './api.mjs';

const port=Number(process.env.PORT||4508),host=process.env.HOST||'127.0.0.1';
const db=await connect({url:process.env.DATABASE_URL,path:process.env.SUPPLYSPHERE_EPHEMERAL==='1'?undefined:'.data/supplysphere'});
const app=express();
app.disable('x-powered-by');
app.use('/api/v1',apiFor(db,{passwords:JSON.parse(process.env.ACCOUNT_PASSWORDS||'{}'),registrationEnabled:!!process.env.DATABASE_URL||(['127.0.0.1','localhost','::1'].includes(host)&&process.env.SUPPLYSPHERE_EPHEMERAL!=='1'),secure:process.env.COOKIE_SECURE==='1'}));
const ui=next({dev:!process.argv.includes('--production'),hostname:host,port,webpack:true});
await ui.prepare();
const handle=ui.getRequestHandler();
app.use((req,res)=>handle(req,res));
const server=app.listen(port,host,()=>console.log('SupplySphere listening at http://'+host+':'+port));
function stop(){
  server.close(async()=>{await db.close();process.exit(0);});
  setTimeout(()=>process.exit(1),10000).unref();
}
process.once('SIGINT',stop);process.once('SIGTERM',stop);
