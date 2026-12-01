'use client';

import {PublicSignup} from './public-signup';

import {FormEvent,useState} from 'react';
import {QueryClient,QueryClientProvider,useQuery,useQueryClient} from '@tanstack/react-query';
import {z} from 'zod';

type Account={id:string;name:string;role:string};
type Purchase={id:string;supplier_name:string;item_name:string;qty:number;uom:string;price:number|null;state:string;due:string};
type Item={id:string;name:string;uom:string;kind:string};
type Supplier={id:string;name:string;lead_days:number};
type Work={id:string;product_name:string;qty:number;bin:string;state:string;batch:string|null};
type Lot={id:string;name:string;bin:string;qty:number;reserved:number;state:string;uom:string;kind:string;source:string|null};
type Bom={id:string;product_name:string;version:number;parts:{item:string;qty:number;uom:string}[]};
type Movement={id?:string;name?:string;delta:number;kind:string;uom?:string;created:string};
type Shipment={reference:string;name:string;qty:number;destination:string};
type Plan={materials:{id:string;name:string;uom:string;available:number;demand:number;shortage:number;reorder:number;forecast:number}[];stats:Record<string,number>;capacity:number;source:string};
type Trace={lot:Lot;sources:{lot:string;qty:number;name:string;uom:string}[];movements:Movement[];inspection?:{outcome:string;note:string}};
type Tab='Planning'|'Purchasing'|'Inventory'|'Work orders'|'Quality'|'Dispatch';
type Modal={type:'account'|'purchase'|'work'|'inspect'|'dispatch'|'trace';id?:string};
const roles=[['procurement','Procurement officer'],['supplier','Supplier'],['warehouse','Warehouse operator'],['planner','Production planner'],['quality','Quality inspector'],['finance','Finance officer']];
const roleTabs:Record<string,Tab[]>={procurement:['Purchasing'],supplier:['Purchasing'],warehouse:['Inventory','Purchasing','Work orders','Dispatch'],planner:['Planning','Work orders','Inventory'],quality:['Quality','Inventory'],finance:['Planning','Purchasing','Inventory','Dispatch']};
const icons:Record<Tab,string>={Planning:'▦',Purchasing:'▤',Inventory:'▧','Work orders':'◈',Quality:'◉',Dispatch:'▣'};
const day=()=>new Date(Date.now()+7*86400000).toISOString().slice(0,10);
const format=(n:number)=>n.toLocaleString('en-IN');
const login=z.object({account:z.string().trim().min(1),password:z.string().min(1)});
const num=z.coerce.number().int().positive();
async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
  const response=await fetch('/api/v1'+path,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error?.message||'Request failed.');
  return result.data;
}
export default function Page(){
  const [cache]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}}));
  return <QueryClientProvider client={cache}><Workspace/></QueryClientProvider>;
}
function Workspace(){
  const cache=useQueryClient();
  const [nav,setNav]=useState<Tab|null>(null);
  const [modal,setModal]=useState<Modal|null>(null);
  const [selectedRole,setRole]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const [failed,setFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [refs,setRefs]=useState<Record<string,string>>({});
  const [itemId,setItemId]=useState('steel');
  const config=useQuery({queryKey:['config'],queryFn:()=>api<{registrationEnabled:boolean}>('/config')}).data;
  const role=selectedRole??(config?.registrationEnabled?'supplier':'planner');
  const user=useQuery({queryKey:['me'],queryFn:()=>api<Account>('/auth/me').catch(()=>null)}).data;
  const tabs=user?roleTabs[user.role]:[];
  const active=nav&&tabs.includes(nav)?nav:tabs[0];
  const enabled=(value:Tab)=>!!user&&active===value;
  const plan=useQuery({queryKey:['planning',user?.id],queryFn:()=>api<Plan>('/planning'),enabled:enabled('Planning')});
  const pos=useQuery({queryKey:['orders',user?.id],queryFn:()=>api<Purchase[]>('/purchase-orders'),enabled:enabled('Purchasing')});
  const lots=useQuery({queryKey:['lots',user?.id],queryFn:()=>api<Lot[]>('/inventory'),enabled:!!user&&['Inventory','Quality','Dispatch'].includes(active)});
  const ledger=useQuery({queryKey:['ledger',user?.id],queryFn:()=>api<Movement[]>('/ledger'),enabled:enabled('Inventory')&&['warehouse','finance'].includes(user?.role||'')});
  const works=useQuery({queryKey:['work',user?.id],queryFn:()=>api<Work[]>('/work-orders'),enabled:enabled('Work orders')});
  const boms=useQuery({queryKey:['bom',user?.id],queryFn:()=>api<Bom[]>('/boms'),enabled:enabled('Work orders')});
  const suppliers=useQuery({queryKey:['suppliers',user?.id],queryFn:()=>api<Supplier[]>('/suppliers'),enabled:enabled('Purchasing')&&['procurement','finance'].includes(user?.role||'')});
  const items=useQuery({queryKey:['items',user?.id],queryFn:()=>api<Item[]>('/items'),enabled:modal?.type==='purchase'});
  const shipments=useQuery({queryKey:['dispatches',user?.id],queryFn:()=>api<Shipment[]>('/dispatches'),enabled:enabled('Dispatch')});
  const trace=useQuery({queryKey:['trace',user?.id,modal?.id],queryFn:()=>api<Trace>('/lots/'+modal?.id+'/trace'),enabled:modal?.type==='trace'});
  const item=items.data?.find(row=>row.id===itemId);
  const open=(type:Modal['type'],id?:string)=>{setMessage('');setModal({type,id});};
  function reference(key:string){
    const current=refs[key]||crypto.randomUUID();
    setRefs({...refs,[key]:current});return current;
  }
  async function run(work:()=>Promise<string>){
    setBusy(true);setMessage('');setFailed(false);
    try{setMessage(await work());await cache.invalidateQueries({predicate:query=>query.queryKey[0]!=='me'});}
    catch(error){setFailed(true);setMessage(error instanceof Error?error.message:'Try again.');}
    finally{setBusy(false);}
  }
  function post(path:string,body:unknown,message:string){
    void run(async()=>{await api(path,'POST',body);return message;});
  }
  function submit(event:FormEvent<HTMLFormElement>,work:(form:FormData)=>Promise<string>){
    event.preventDefault();const form=new FormData(event.currentTarget);void run(()=>work(form));
  }
  const notice=message&&<p className={'notice '+(failed?'error':'')} role={failed?'alert':'status'}>{message}</p>;
  const dialogName=modal?{account:user?'Your account':'Sign in to SupplySphere',purchase:'New purchase order',work:'New work order',inspect:'Inspect finished batch',dispatch:'Dispatch finished batch',trace:'Batch traceability'}[modal.type]:'';
  const desc:Record<Tab,string>={Planning:'Compare planned demand with stock and production capacity.',Purchasing:'Track supplier orders from draft to goods receipt.',Inventory:'Review physical stock, allocations and stock movements.','Work orders':'Release materials and receive finished batches.',Quality:'Inspect finished batches before they can leave the plant.',Dispatch:'Ship quality-released units and trace dispatched batches.'};
  return <div className={'frame '+(!user?'public':'')}>
    {user&&<aside className="sidebar"><Brand/><p className="group">WORKSPACE</p><nav aria-label="Workspace">{tabs.map(tab=><button key={tab} aria-current={active===tab?'page':undefined} onClick={()=>{setNav(tab);setMessage('');}}><span aria-hidden="true">{icons[tab]}</span>{tab}</button>)}</nav><div className="plant"><span>●</span> Bengaluru plant · A-01</div></aside>}
    <div className="body"><header><div className="shell top">{user?<span>Manufacturing operations</span>:<Brand/>}<button className="secondary account" onClick={()=>open('account')}>{user?user.name:'Sign in'}</button></div></header>
      <main className="shell">
      {!user&&<section className="hero"><div><p className="eyebrow">MANUFACTURING OPERATIONS</p><h1>Material in.<br/>Quality out.</h1><p>Follow materials from purchase order to finished dispatch in one plant workspace.</p><button className="primary" onClick={()=>open('account')}>Sign in to the plant</button></div><div className="route"><span>01&nbsp; Receive materials</span><span>02&nbsp; Reserve and produce</span><span>03&nbsp; Inspect and dispatch</span></div></section>}
      {user&&<>
        <div className="heading"><div><h1>{active}</h1><p>{desc[active]}</p></div><div className="actions">{active==='Purchasing'&&user.role==='procurement'&&<button className="primary" onClick={()=>open('purchase')}>New purchase order</button>}{active==='Work orders'&&user.role==='planner'&&<button className="primary" onClick={()=>open('work')}>New work order</button>}</div></div>
        {!modal&&notice}
        {[plan,pos,lots,ledger,works,boms,suppliers,shipments].map((q,i)=>q.error&&<p className="notice error" role="alert" key={i}>{q.error.message}</p>)}
        {active==='Planning'&&<>
          <div className="metrics">{[['Completed orders',plan.data?.stats.completed],['On quality hold',plan.data?.stats.held],['Available capacity',plan.data?.capacity]].map(([label,value])=><div className="metric" key={label}><p>{label}</p><strong>{value??'–'}</strong></div>)}</div>
          <section className="panel"><h2>Material requirements</h2><p>Planned orders, available stock and the shortage to cover.</p>
            {plan.isPending&&<p>Loading planning data…</p>}
            <div className="table-wrap"><table><thead><tr>{['Material','Available','Demand','Shortage','Reorder point','30-day baseline'].map(s=><th key={s}>{s}</th>)}</tr></thead><tbody>{plan.data?.materials.map(row=><tr key={row.id}><th>{row.name}</th><td>{format(row.available)} {row.uom}</td><td>{format(row.demand)}</td><td><Tag value={row.shortage?format(row.shortage)+' '+row.uom:'Covered'} tone={row.shortage?'hold':'available'}/></td><td>{format(row.reorder)}</td><td>{format(row.forecast)}</td></tr>)}</tbody></table></div>
          </section>
          <section className="panel"><h2>Operations snapshot</h2><div className="chips">{[['Goods receipts','receipts'],['On time','on_time'],['Aged lots','aged'],['Inspections passed','passed'],['Inspected','inspected'],['Dispatches','dispatched']].map(([name,key])=><Tag key={key} value={name+' · '+(plan.data?.stats[key]??'–')}/>)}</div></section>
        </>}
        {active==='Purchasing'&&<>
          <section className="panel"><h2>Purchase orders</h2>{pos.data?.length===0&&<p>No purchase orders yet.</p>}
            {pos.data?.map(row=><article className="record" key={row.id}><div><h3>{row.item_name} · {format(row.qty)} {row.uom}</h3><p>{row.supplier_name} · Due {row.due}</p></div><div className="actions"><Tag value={row.state}/>{user.role==='finance'&&row.state==='draft'&&<button className="primary" disabled={busy} onClick={()=>post('/purchase-orders/'+row.id+'/approve',undefined,'Purchase order approved.')}>Approve</button>}
            {user.role==='warehouse'&&row.state==='approved'&&<button className="primary" disabled={busy} onClick={()=>post('/purchase-orders/'+row.id+'/receive',{reference:reference(row.id)},'Goods received and ledger updated.')}>Receive goods</button>}</div></article>)}
          </section>
          {!!suppliers.data?.length&&<section className="panel"><h2>Suppliers</h2>{suppliers.data.map(s=><article className="record" key={s.id}><h3>{s.name}</h3><p>{s.lead_days} day lead time</p></article>)}</section>}
        </>}
        {active==='Work orders'&&<>
          <section className="panel"><h2>Production queue</h2>{works.data?.map(row=><article className="record" key={row.id}><div><h3>{row.product_name} · {row.qty} units</h3><p>{row.bin} · {row.id.slice(0,8)}</p></div><div className="actions"><Tag value={row.state}/>
            {user.role==='planner'&&row.state==='planned'&&<button className="primary" disabled={busy} onClick={()=>post('/work-orders/'+row.id+'/actions',{action:'release'},'Materials reserved and work order released.')}>Release materials</button>}
            {user.role==='warehouse'&&row.state==='released'&&<button className="primary" disabled={busy} onClick={()=>post('/work-orders/'+row.id+'/actions',{action:'complete'},'Output received on quality hold.')}>Complete production</button>}
            {row.batch&&<button className="secondary" onClick={()=>open('trace',row.batch!)}>Trace batch</button>}</div></article>)}</section>
          <section className="panel"><h2>Bills of materials</h2>{boms.data?.map(row=><article className="record" key={row.id}><div><h3>{row.product_name} · Version {row.version}</h3><p>{row.parts.map(part=>part.item+' '+part.qty+' '+part.uom).join(' · ')}</p></div></article>)}</section>
        </>}
        {['Inventory','Quality','Dispatch'].includes(active)&&<section className="panel"><h2>{active==='Quality'?'Finished batches':active==='Dispatch'?'Dispatch-ready stock':'Stock lots'}</h2>
          {lots.isPending&&<p>Loading stock…</p>}
          {lots.data?.filter(l=>active==='Inventory'||(l.kind==='finished'&&(active!=='Dispatch'||l.state==='available'&&l.qty>0))).map(row=><article className="record" key={row.id}><div><h3>{row.name} · {row.id.slice(0,8)}</h3><p>{row.bin} · {format(row.qty)} {row.uom} on hand · {format(row.reserved)} reserved</p></div><div className="actions"><Tag value={row.state==='hold'?'Quality hold':row.state} tone={row.state}/><button className="secondary" onClick={()=>open('trace',row.id)}>Trace lot</button>
            {active==='Quality'&&row.state==='hold'&&<button className="primary" onClick={()=>open('inspect',row.id)}>Inspect batch</button>}
            {active==='Dispatch'&&user.role==='warehouse'&&<button className="primary" onClick={()=>open('dispatch',row.id)}>Dispatch</button>}</div></article>)}
          {lots.data&&!lots.data.some(l=>active==='Inventory'||(l.kind==='finished'&&(active!=='Dispatch'||l.state==='available'&&l.qty>0)))&&<p>No lots in this view.</p>}
        </section>}
        {active==='Inventory'&&!!ledger.data?.length&&<section className="panel"><h2>Stock ledger</h2>{ledger.data.map(row=><article className="record" key={row.id}><div><h3>{row.name}</h3><p>{row.kind} · {new Date(row.created).toLocaleString()}</p></div><strong>{row.delta>0?'+':''}{format(row.delta)} {row.uom}</strong></article>)}</section>}
        {active==='Dispatch'&&<section className="panel"><h2>Recorded dispatches</h2>{shipments.data?.length===0&&<p>No dispatches yet.</p>}{shipments.data?.map(row=><article className="record" key={row.reference}><div><h3>{row.name} · {row.qty} units</h3><p>{row.destination}</p></div><Tag value="Recorded"/></article>)}</section>}
      </>}
      <footer>SupplySphere · Synthetic plant and transaction data</footer>
      </main>
    </div>
    {modal&&<Dialog title={dialogName} close={()=>setModal(null)}>
      {notice}
      {modal.type==='account'&&!user&&config?.registrationEnabled&&<PublicSignup busy={busy} submit={event=>submit(event,async form=>{
        const next=await api<Account>('/auth/register','POST',{account:form.get('account'),name:form.get('name'),password:form.get('password')});
        cache.setQueryData(['me'],next);setNav(roleTabs[next.role][0]);setModal(null);return 'Signed in as '+next.name+'.';
      })}/>}
      {modal.type==='account'&&(user?<><p>{user.name} · {roles.find(([id])=>id===user.role)?.[1]}</p><button className="secondary" onClick={()=>void run(async()=>{await api('/auth/logout','POST');cache.setQueryData(['me'],null);setNav(null);setModal(null);return 'Signed out.';})}>Sign out</button></>:<form onSubmit={event=>submit(event,async form=>{
        const credentials=login.parse({account:form.get('account'),password:form.get('password')});
        const next=await api<Account>('/auth/login','POST',{...credentials,account:credentials.account.toLowerCase(),role});
        cache.setQueryData(['me'],next);setNav(roleTabs[next.role][0]);setModal(null);return 'Signed in as '+next.name+'.';
      })}><label>Sign in as<select value={role} onChange={e=>setRole(e.target.value)}>{roles.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label>Username<input name="account" autoComplete="username" required/></label><label>Password<input name="password" type="password" autoComplete="current-password" required/></label><button className="primary" disabled={busy}>Sign in</button></form>)}
      {modal.type==='purchase'&&<form onSubmit={event=>submit(event,async form=>{
        await api('/purchase-orders','POST',{supplier:form.get('supplier'),item:itemId,unit:form.get('unit'),qty:num.parse(form.get('qty')),price:num.parse(form.get('price')),due:form.get('due'),bin:'A-01'});setModal(null);return 'Purchase order drafted.';
      })}><label>Supplier<select name="supplier">{suppliers.data?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Item<select value={itemId} onChange={e=>setItemId(e.target.value)}>{items.data?.filter(x=>x.kind==='raw').map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Measure<select name="unit" key={itemId}>{(item?.uom==='g'?['g','kg']:['each']).map(u=><option key={u}>{u}</option>)}</select></label><label>Quantity<input name="qty" type="number" min="1" required/></label><label>Price in paise per base unit<input name="price" type="number" min="1" defaultValue="20" required/></label><label>Expected date<input name="due" type="date" defaultValue={day()} required/></label><button className="primary" disabled={busy||!item}>Create draft</button></form>}
      {modal.type==='work'&&<form onSubmit={event=>submit(event,async form=>{
        await api('/work-orders','POST',{bom:form.get('bom'),bin:'A-01',qty:num.parse(form.get('qty'))});setModal(null);return 'Work order planned.';
      })}><label>BOM<select name="bom">{boms.data?.map(b=> <option key={b.id} value={b.id}>{b.product_name} v{b.version}</option>)}</select></label><label>Finished units<input name="qty" type="number" min="1" max="1000" required/></label><button className="primary" disabled={busy}>Plan work order</button></form>}
      {modal.type==='inspect'&&<form onSubmit={event=>submit(event,async form=>{
        await api('/lots/'+modal.id+'/inspect','POST',{outcome:form.get('outcome'),note:form.get('note')});setModal(null);return 'Inspection recorded.';
      })}><label>Outcome<select name="outcome"><option value="pass">Pass and release</option><option value="fail">Reject batch</option></select></label><label>Notes<textarea name="note" minLength={4} maxLength={150} required/></label><button className="primary" disabled={busy}>Record inspection</button></form>}
      {modal.type==='dispatch'&&<form onSubmit={event=>submit(event,async form=>{
        await api('/lots/'+modal.id+'/dispatch','POST',{reference:reference('dispatch-'+modal.id),qty:num.parse(form.get('qty')),destination:form.get('destination')});setRefs(saved=>{const next={...saved};delete next['dispatch-'+modal.id];return next;});setModal(null);return 'Sandbox dispatch recorded.';
      })}><label>Units<input name="qty" type="number" min="1" required/></label><label>Destination<input name="destination" minLength={4} maxLength={150} required/></label><button className="primary" disabled={busy}>Record sandbox dispatch</button></form>}
      {modal.type==='trace'&&<>{trace.error&&<p role="alert">{trace.error.message}</p>}{trace.data&&<><p>{trace.data.lot.name} · {trace.data.lot.id}</p><h3>Raw material source lots</h3>{trace.data.sources.length===0&&<p>No upstream batch entries.</p>}{trace.data.sources.map(s=><p key={s.lot}>{s.name} · {format(s.qty)} {s.uom} · {s.lot.slice(0,8)}</p>)}<h3>Ledger movements</h3>{trace.data.movements.map((m,i)=><p key={i}>{m.kind} · {m.delta}</p>)}{trace.data.inspection&&<p>Inspection {trace.data.inspection.outcome} · {trace.data.inspection.note}</p>}</>}</>}
    </Dialog>}
  </div>;
}
function Brand(){return <div className="brand"><span>▦</span> SupplySphere</div>;}
function Tag({value,tone=value}:{value:string;tone?:string}){return <span className={'tag '+tone}>{value}</span>;}
function Dialog({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}){
  return <dialog ref={node=>{if(node&&!node.open)node.showModal();}} onCancel={event=>{event.preventDefault();close();}} aria-label={title}><div className="dialog-head"><h2>{title}</h2><button className="secondary" onClick={close}>Close</button></div>{children}</dialog>;
}
