import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { supabase } from './supabase';
import './OwnerControlCenter.css';

type Branch={id:string;branch_name:string;address:string|null;is_head_office:boolean};
type Account={id:string;account_name:string;account_holder:string;bank_name:string|null;account_type:string;currency:string;opening_balance:number};
type Entry={id:string;account_id:string|null;related_account_id:string|null;entry_type:string;category:string;amount:number;currency:string;transaction_date:string;person_name:string|null;due_date:string|null;status:string;description:string|null;payment_method:string|null;reference_number:string|null};
type Reminder={id:string;reminder_type:string;title:string;person_name:string|null;amount:number|null;currency:string;due_date:string;is_done:boolean;notes:string|null};
type Notice={id:string;title:string;message:string;notification_type:string;is_read:boolean;created_at:string};
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kathmandu'});
const money=(n:number,c='NPR')=>new Intl.NumberFormat('en-IN',{style:'currency',currency:c,maximumFractionDigits:0}).format(Number(n||0));
const BACKUP_TABLES=[
 'branches','company_settings','warehouses','product_categories','products','branch_inventory','stock_movements','warehouse_receipts','warehouse_inventory',
 'sales','sale_items','purchases','purchase_items','expenses','expense_categories','customers','suppliers',
 'company_members','branch_memberships','user_permissions','staff_compensation_settings','staff_ledger_entries',
 'owner_finance_accounts','owner_finance_entries','owner_payment_reminders','owner_notifications'
] as const;
const CONFLICTS:Record<string,string>={company_members:'company_id,user_id',branch_memberships:'branch_id,user_id',branch_inventory:'branch_id,product_id',warehouse_inventory:'warehouse_id,product_id',staff_compensation_settings:'company_id,user_id',company_settings:'company_id'};

export default function OwnerControlCenter({companyId,currency,ownerId}:{companyId:string;currency:string;ownerId:string}){
 const [tab,setTab]=useState<'overview'|'personal'|'reminders'|'backup'>('overview');
 const [branches,setBranches]=useState<Branch[]>([]);
 const [branchFilter,setBranchFilter]=useState('all');
 const [summary,setSummary]=useState({units:0,stockValue:0,sales:0,grossMargin:0,expenses:0,profit:0,staff:0,shops:0,losses:0});
 const [accounts,setAccounts]=useState<Account[]>([]);
 const [entries,setEntries]=useState<Entry[]>([]);
 const [reminders,setReminders]=useState<Reminder[]>([]);
 const [notices,setNotices]=useState<Notice[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const [accountForm,setAccountForm]=useState({account_name:'',account_holder:'Owner',bank_name:'',account_type:'bank',opening_balance:'0'});
 const [entryForm,setEntryForm]=useState({account_id:'',entry_type:'expense',category:'Personal expense',amount:'',transaction_date:today(),person_name:'',payment_method:'cash',reference_number:'',due_date:'',related_account_id:'',status:'completed',description:''});
 const [reminderForm,setReminderForm]=useState({reminder_type:'pay',title:'',person_name:'',amount:'',due_date:today(),notes:''});
 const [backupFile,setBackupFile]=useState<File|null>(null);
 const [backupPreview,setBackupPreview]=useState<{created_at:string;tables:Record<string,unknown[]>;company_id:string}|null>(null);
 const [sound,setSound]=useState(()=>localStorage.getItem('ladybug-notification-sound')==='on');

 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const [{data:bs,error:be},{data:bi,error:bie},{data:wi,error:wie},{data:ss,error:se},{data:si,error:sie},{data:ex,error:ee},{data:members,error:me},{data:ac,error:ae},{data:fe,error:fee},{data:rr,error:re},{data:nn,error:ne}] = await Promise.all([
    supabase.from('branches').select('id,branch_name,address,is_head_office').eq('company_id',companyId).eq('is_active',true).order('branch_name'),
    supabase.from('branch_inventory').select('branch_id,quantity_on_hand,average_cost,reorder_level').eq('company_id',companyId),
    supabase.from('warehouse_inventory').select('quantity_on_hand,average_cost').eq('company_id',companyId),
    supabase.from('sales').select('branch_id,total_amount,status').eq('company_id',companyId),
    supabase.from('sale_items').select('branch_id,quantity,unit_cost,line_total').eq('company_id',companyId),
    supabase.from('expenses').select('branch_id,amount,description').eq('company_id',companyId),
    supabase.from('company_members').select('user_id,role').eq('company_id',companyId).eq('is_active',true),
    supabase.from('owner_finance_accounts').select('id,account_name,account_holder,bank_name,account_type,currency,opening_balance').eq('company_id',companyId).eq('owner_id',ownerId).eq('is_active',true).order('created_at'),
    supabase.from('owner_finance_entries').select('id,account_id,related_account_id,entry_type,category,amount,currency,transaction_date,person_name,due_date,status,description,payment_method,reference_number').eq('company_id',companyId).eq('owner_id',ownerId).order('transaction_date',{ascending:false}).limit(500),
    supabase.from('owner_payment_reminders').select('id,reminder_type,title,person_name,amount,currency,due_date,is_done,notes').eq('company_id',companyId).eq('owner_id',ownerId).order('due_date'),
    supabase.from('owner_notifications').select('id,title,message,notification_type,is_read,created_at').eq('company_id',companyId).eq('user_id',ownerId).order('created_at',{ascending:false}).limit(50)
   ]);
   const failure=[be,bie,wie,se,sie,ee,me,ae,fee,re,ne].find(Boolean);if(failure)throw failure;
   const branchRows=(bs||[]) as Branch[];setBranches(branchRows);setAccounts((ac||[]) as Account[]);setEntries((fe||[]) as Entry[]);setReminders((rr||[]) as Reminder[]);setNotices((nn||[]) as Notice[]);
   const allowed=branchFilter==='all'?branchRows.map(b=>b.id):[branchFilter];
   const stockRows=(bi||[]).filter((r:any)=>allowed.includes(r.branch_id));
   const warehouseRows=branchFilter==='all'?(wi||[]):[];
   const units=stockRows.reduce((s:number,r:any)=>s+Number(r.quantity_on_hand||0),0)+warehouseRows.reduce((s:number,r:any)=>s+Number(r.quantity_on_hand||0),0);
   const stockValue=stockRows.reduce((s:number,r:any)=>s+Number(r.quantity_on_hand||0)*Number(r.average_cost||0),0)+warehouseRows.reduce((s:number,r:any)=>s+Number(r.quantity_on_hand||0)*Number(r.average_cost||0),0);
   const sales=(ss||[]).filter((r:any)=>allowed.includes(r.branch_id)&&!['cancelled','void','refunded'].includes(String(r.status||'').toLowerCase()));
   const salesTotal=sales.reduce((s:number,r:any)=>s+Number(r.total_amount||0),0);
   const items=(si||[]).filter((r:any)=>allowed.includes(r.branch_id));
   const margin=items.reduce((s:number,r:any)=>s+Number(r.line_total||0)-Number(r.quantity||0)*Number(r.unit_cost||0),0);
   const expenses=(ex||[]).filter((r:any)=>allowed.includes(r.branch_id));
   const expenseTotal=expenses.reduce((s:number,r:any)=>s+Number(r.amount||0),0);
   const lossTotal=expenses.filter((r:any)=>/damage|break|loss|waste/i.test(String(r.description||''))).reduce((s:number,r:any)=>s+Number(r.amount||0),0);
   setSummary({units,stockValue,sales:salesTotal,grossMargin:margin,expenses:expenseTotal,profit:margin-expenseTotal,staff:(members||[]).filter((m:any)=>m.role!=='owner').length,shops:branchRows.filter(b=>!b.is_head_office).length,losses:lossTotal});
   // Create one daily low-stock notice per location/product/day, without duplicating existing alerts.
   const low=(bi||[]).filter((r:any)=>allowed.includes(r.branch_id)&&Number(r.reorder_level)>0&&Number(r.quantity_on_hand)<=Number(r.reorder_level));
   for(const item of low.slice(0,20)){
    const branch=branchRows.find(b=>b.id===item.branch_id);
    const title='Low stock alert';
    const msg=(branch?.branch_name||'Shop')+' has stock at or below reorder level.';
    const duplicate=(nn||[]).some((n:any)=>n.title===title&&n.message===msg&&String(n.created_at).slice(0,10)===today());
    if(!duplicate) await supabase.from('owner_notifications').insert({company_id:companyId,user_id:ownerId,title,message:msg,notification_type:'low_stock'});
   }
   // Due reminders become owner notifications once per day.
   for(const reminder of (rr||[]) as Reminder[]){
    if(!reminder.is_done&&reminder.due_date<=today()){
     const msg=reminder.title+(reminder.person_name?' · '+reminder.person_name:'')+(reminder.amount?' · '+money(Number(reminder.amount),reminder.currency):'');
     const duplicate=(nn||[]).some((n:any)=>n.message===msg&&String(n.created_at).slice(0,10)===today());
     if(!duplicate) await supabase.from('owner_notifications').insert({company_id:companyId,user_id:ownerId,title:reminder.reminder_type==='receive'?'Payment to receive':'Payment due',message:msg,notification_type:'reminder'});
    }
   }
  }catch(e){setError(e instanceof Error?e.message:'Could not load owner dashboard.');}
  finally{setLoading(false);}
 },[companyId,ownerId,branchFilter]);
 useEffect(()=>{void load();},[load]);

 const balances=useMemo(()=>accounts.map(a=>{
  let value=Number(a.opening_balance||0);
  for(const e of entries){
   const amt=Number(e.amount||0);const completed=['completed','paid','received'].includes(e.status);
   if(e.account_id===a.id){
    if(completed&&(e.entry_type==='income'||(e.entry_type==='receivable'&&e.status==='received')))value+=amt;
    if(completed&&(e.entry_type==='expense'||e.entry_type==='cheque_payment'||e.entry_type==='bank_payment'||(e.entry_type==='payable'&&e.status==='paid')))value-=amt;
    if(completed&&e.entry_type==='transfer')value-=amt;
   }
   if(completed&&e.related_account_id===a.id&&e.entry_type==='transfer')value+=amt;
   if(!completed&&['payable','receivable'].includes(e.entry_type))continue;
  }
  return {...a,balance:value};
 }),[accounts,entries]);
 const unread=notices.filter(n=>!n.is_read).length;
 const notifySound=()=>{if(!sound)return;try{const Ctx=window.AudioContext||(window as any).webkitAudioContext;if(!Ctx)return;const ctx=new Ctx();const osc=ctx.createOscillator();const gain=ctx.createGain();osc.connect(gain);gain.connect(ctx.destination);osc.frequency.value=740;gain.gain.value=.05;osc.start();osc.stop(ctx.currentTime+.16);osc.onended=()=>void ctx.close();}catch{}};
 useEffect(()=>{if(unread>0)notifySound();},[unread]);
 async function addAccount(e:FormEvent){e.preventDefault();setBusy(true);setError('');const {error:e2}=await supabase.from('owner_finance_accounts').insert({company_id:companyId,owner_id:ownerId,...accountForm,opening_balance:Number(accountForm.opening_balance||0),bank_name:accountForm.bank_name||null});setBusy(false);if(e2)setError(e2.message);else{setMessage('Bank / cash account added.');setAccountForm({account_name:'',account_holder:'Owner',bank_name:'',account_type:'bank',opening_balance:'0'});await load();}}
 async function addEntry(e:FormEvent){e.preventDefault();if(entryForm.entry_type==='transfer'&&(!entryForm.account_id||!entryForm.related_account_id||entryForm.account_id===entryForm.related_account_id)){setError('Choose two different accounts for this transfer.');return;}setBusy(true);setError('');const {error:e2}=await supabase.from('owner_finance_entries').insert({company_id:companyId,owner_id:ownerId,...entryForm,amount:Number(entryForm.amount),account_id:entryForm.account_id||null,related_account_id:entryForm.entry_type==='transfer'?(entryForm.related_account_id||null):null,due_date:entryForm.due_date||null,person_name:entryForm.person_name||null,reference_number:entryForm.reference_number||null,description:entryForm.description||null});setBusy(false);if(e2)setError(e2.message);else{setMessage('Personal transaction saved.');setEntryForm(v=>({...v,amount:'',person_name:'',reference_number:'',description:''}));await load();}}
 async function addReminder(e:FormEvent){e.preventDefault();setBusy(true);const {error:e2}=await supabase.from('owner_payment_reminders').insert({company_id:companyId,owner_id:ownerId,...reminderForm,amount:reminderForm.amount?Number(reminderForm.amount):null});setBusy(false);if(e2)setError(e2.message);else{setMessage('Reminder saved.');setReminderForm({reminder_type:'pay',title:'',person_name:'',amount:'',due_date:today(),notes:''});await load();}}
 async function markReminderDone(id:string){const {error:e}=await supabase.from('owner_payment_reminders').update({is_done:true}).eq('id',id).eq('owner_id',ownerId);if(e)setError(e.message);else await load();}
 async function markAllRead(){const {error:e}=await supabase.from('owner_notifications').update({is_read:true}).eq('company_id',companyId).eq('user_id',ownerId).eq('is_read',false);if(e)setError(e.message);else await load();}
 async function exportBackup(){setBusy(true);setError('');try{const tables:Record<string,unknown[]>={};for(const table of BACKUP_TABLES){const rows:unknown[]=[];for(let start=0;;start+=1000){const {data,error:e}=await (supabase.from(table as any) as any).select('*').eq('company_id',companyId).range(start,start+999);if(e)throw new Error(table+': '+e.message);rows.push(...(data||[]));if(!data||data.length<1000)break;}tables[table]=rows;}const backup={app:'LADYBUG Bags Store',format_version:1,company_id:companyId,created_at:new Date().toISOString(),tables};const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='ladybug-backup-'+today()+'.json';a.click();URL.revokeObjectURL(url);setMessage('Backup downloaded. Keep a copy outside this computer.');}catch(e){setError(e instanceof Error?e.message:'Backup failed.');}finally{setBusy(false);}}
 async function inspectBackup(file:File|null){setBackupFile(file);setBackupPreview(null);if(!file)return;try{const parsed=JSON.parse(await file.text());if(parsed.app!=='LADYBUG Bags Store'||parsed.format_version!==1||parsed.company_id!==companyId||!parsed.tables)throw new Error('This backup does not match this LADYBUG business.');setBackupPreview(parsed);}catch(e){setError(e instanceof Error?e.message:'Invalid backup file.');}}
 async function restoreBackup(){if(!backupPreview||!backupFile)return;if(!window.confirm('Merge this backup into the current business? Existing records will NOT be deleted. Continue?'))return;setBusy(true);setError('');try{for(const table of BACKUP_TABLES){const rows=(backupPreview.tables[table]||[]) as any[];for(let i=0;i<rows.length;i+=250){const chunk=rows.slice(i,i+250);if(chunk.length){const {error:e}=await (supabase.from(table as any) as any).upsert(chunk,{onConflict:CONFLICTS[table]||'id',ignoreDuplicates:true});if(e)throw new Error(table+': '+e.message);}}}setMessage('Backup merged successfully. Existing records were not deleted.');setBackupFile(null);setBackupPreview(null);await load();}catch(e){setError(e instanceof Error?e.message:'Restore failed.');}finally{setBusy(false);}}
 async function exportDaily(){setBusy(true);try{const start=today()+'T00:00:00+05:45';const end=new Date(new Date(start).getTime()+86400000).toISOString();const [{data:sales},{data:expenses},{data:movements},{data:receipts}]=await Promise.all([supabase.from('sales').select('*').eq('company_id',companyId).gte('sale_date',start).lt('sale_date',end),supabase.from('expenses').select('*').eq('company_id',companyId).gte('expense_date',start).lt('expense_date',end),supabase.from('stock_movements').select('*').eq('company_id',companyId).gte('created_at',start).lt('created_at',end),supabase.from('warehouse_receipts').select('*').eq('company_id',companyId).gte('received_at',start).lt('received_at',end)]);const data={business:'LADYBUG Bags Store',date:today(),branches,summary,daily_sales:sales||[],daily_expenses:expenses||[],stock_movements:movements||[],warehouse_imports:receipts||[],notifications:notices,personal_transactions:entries.filter(e=>e.transaction_date===today()),reminders};const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=url;a.download='ladybug-daily-report-'+today()+'.json';a.click();URL.revokeObjectURL(url);setMessage('Daily activity report downloaded.');}finally{setBusy(false);}}
 const showMessage=message&&<p className="occ-message" role="status">{message}</p>;
 return <div className="occ">
  <div className="occ-head"><div><span className="occ-kicker">OWNER CONTROL CENTER</span><h1>LADYBUG Bags Store</h1><p>One place to manage your warehouse, both shops and personal records.</p></div><button className="occ-button" onClick={()=>void load()} disabled={loading}>↻ Refresh</button></div>
  <div className="occ-tabs">{[['overview','Business overview'],['personal','Personal finance'],['reminders','Payments & reminders'],['backup','Backup & recovery']].map(([id,label])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id as any)}>{label}</button>)}</div>
  {error&&<p className="occ-error" role="alert">{error}</p>}{showMessage}
  {tab==='overview'&&<><div className="occ-filter"><label>View location<select value={branchFilter} onChange={e=>setBranchFilter(e.target.value)}><option value="all">All locations + warehouse</option>{branches.map(b=><option key={b.id} value={b.id}>{b.branch_name}</option>)}</select></label><span>{branches.filter(b=>!b.is_head_office).length} shops · 1 warehouse</span></div>
   {loading?<p>Loading business totals…</p>:<div className="occ-stats">
    <Stat label="Total stock units" value={summary.units.toLocaleString()}/><Stat label="Stock cost value" value={money(summary.stockValue,currency)}/><Stat label="Sales recorded" value={money(summary.sales,currency)}/><Stat label="Gross margin" value={money(summary.grossMargin,currency)}/><Stat label="Shop expenses" value={money(summary.expenses,currency)}/><Stat label="Operating result*" value={money(summary.profit,currency)}/><Stat label="Recorded loss / damage" value={money(summary.losses,currency)}/><Stat label="Staff / shops" value={summary.staff+' / '+summary.shops}/>
   </div>}
   <div className="occ-actions"><button className="occ-button primary" onClick={()=>void exportDaily()} disabled={busy}>Download today’s report</button><button className="occ-button" onClick={()=>setTab('backup')}>Full backup / restore</button><button className="occ-button" onClick={()=>setTab('personal')}>Personal transactions</button></div>
   <p className="occ-note">*Operating result = recorded item gross margin minus recorded shop expenses. It is a management estimate, not a finalized accounting statement.</p>
   <section className="occ-panel"><h3>Shop locations</h3>{branches.map(b=><div className="occ-branch" key={b.id}><div><strong>{b.branch_name}</strong><small>{b.address|| (b.is_head_office?'Warehouse / head office':'Retail shop')}</small></div><span>{b.is_head_office?'Central location':'Shop'}</span></div>)}</section>
   <section className="occ-panel"><div className="occ-panel-title"><h3>Notifications</h3><button onClick={()=>void markAllRead()}>Mark all read</button></div>{notices.slice(0,8).map(n=><div className={'occ-notice '+(!n.is_read?'unread':'')} key={n.id}><span className="occ-dot"/><div><strong>{n.title}</strong><p>{n.message}</p><small>{new Date(n.created_at).toLocaleString()}</small></div></div>)}{!notices.length&&<p>No notifications yet. Low stock and due reminders appear here.</p>}</section>
  </>}
  {tab==='personal'&&<><section className="occ-panel"><h3>Bank, cash & wallet accounts</h3><form className="occ-form" onSubmit={addAccount}><Field label="Account label"><input required value={accountForm.account_name} onChange={e=>setAccountForm(v=>({...v,account_name:e.target.value}))} placeholder="e.g. Main bank account"/></Field><Field label="Account holder"><input required value={accountForm.account_holder} onChange={e=>setAccountForm(v=>({...v,account_holder:e.target.value}))} placeholder="Owner / spouse name"/></Field><Field label="Bank name"><input value={accountForm.bank_name} onChange={e=>setAccountForm(v=>({...v,bank_name:e.target.value}))} placeholder="Bank name"/></Field><Field label="Type"><select value={accountForm.account_type} onChange={e=>setAccountForm(v=>({...v,account_type:e.target.value}))}><option value="bank">Bank</option><option value="cash">Cash</option><option value="wallet">Wallet</option><option value="other">Other</option></select></Field><Field label="Opening balance"><input type="number" min="0" step="0.01" value={accountForm.opening_balance} onChange={e=>setAccountForm(v=>({...v,opening_balance:e.target.value}))}/></Field><button className="occ-button primary" disabled={busy}>Add account</button></form>
    <div className="occ-account-grid">{balances.map(a=><div className="occ-account" key={a.id}><small>{a.account_holder} · {a.bank_name||a.account_type}</small><strong>{money(a.balance,a.currency)}</strong><span>{a.account_name}</span></div>)}</div>
   </section>
   <section className="occ-panel"><h3>Record personal transaction</h3><form className="occ-form" onSubmit={addEntry}><Field label="Type"><select value={entryForm.entry_type} onChange={e=>setEntryForm(v=>({...v,entry_type:e.target.value,category:e.target.value==='income'?'Extra income':'Personal expense'}))}><option value="expense">Personal expense</option><option value="income">Extra income</option><option value="transfer">Transfer between accounts</option><option value="payable">Amount to pay</option><option value="receivable">Amount to receive</option><option value="cheque_payment">Cheque payment</option><option value="bank_payment">Bank payment</option></select></Field><Field label="Category"><input required value={entryForm.category} onChange={e=>setEntryForm(v=>({...v,category:e.target.value}))} placeholder="Rent, food, travel, other income…"/></Field><Field label="Amount"><input required type="number" min="0.01" step="0.01" value={entryForm.amount} onChange={e=>setEntryForm(v=>({...v,amount:e.target.value}))}/></Field><Field label="From / to account"><select value={entryForm.account_id} onChange={e=>setEntryForm(v=>({...v,account_id:e.target.value}))}><option value="">Not linked to account</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.account_name} · {a.account_holder}</option>)}</select></Field>{entryForm.entry_type==='transfer'&&<Field label="To account"><select value={entryForm.related_account_id} onChange={e=>setEntryForm(v=>({...v,related_account_id:e.target.value}))}><option value="">Choose destination account</option>{accounts.filter(a=>a.id!==entryForm.account_id).map(a=><option key={a.id} value={a.id}>{a.account_name} · {a.account_holder}</option>)}</select></Field>}<Field label="Date"><input type="date" value={entryForm.transaction_date} onChange={e=>setEntryForm(v=>({...v,transaction_date:e.target.value}))}/></Field><Field label="Person / party"><input value={entryForm.person_name} onChange={e=>setEntryForm(v=>({...v,person_name:e.target.value}))} placeholder="Whom to pay / receive from"/></Field><Field label="Payment method"><select value={entryForm.payment_method} onChange={e=>setEntryForm(v=>({...v,payment_method:e.target.value}))}><option value="cash">Cash</option><option value="bank">Bank</option><option value="cheque">Cheque</option><option value="wallet">Wallet</option><option value="other">Other</option></select></Field><Field label="Reference / cheque no."><input value={entryForm.reference_number} onChange={e=>setEntryForm(v=>({...v,reference_number:e.target.value}))}/></Field><Field label="Due date (if any)"><input type="date" value={entryForm.due_date} onChange={e=>setEntryForm(v=>({...v,due_date:e.target.value}))}/></Field><Field label="Status"><select value={entryForm.status} onChange={e=>setEntryForm(v=>({...v,status:e.target.value}))}><option value="completed">Completed</option><option value="pending">Pending</option><option value="paid">Paid</option><option value="received">Received</option></select></Field><Field label="Notes"><input value={entryForm.description} onChange={e=>setEntryForm(v=>({...v,description:e.target.value}))}/></Field><button className="occ-button primary" disabled={busy}>Save transaction</button></form>
   </section>
   <section className="occ-panel"><h3>Recent personal records</h3><div className="occ-table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Person</th><th>Amount</th><th>Status</th></tr></thead><tbody>{entries.slice(0,80).map(e=><tr key={e.id}><td>{e.transaction_date}</td><td>{e.entry_type.replace('_',' ')}</td><td>{e.category}</td><td>{e.person_name||'—'}</td><td>{money(Number(e.amount),e.currency)}</td><td>{e.status}</td></tr>)}</tbody></table></div></section>
  </>}
  {tab==='reminders'&&<><section className="occ-panel"><h3>Add a payment reminder</h3><form className="occ-form" onSubmit={addReminder}><Field label="Reminder type"><select value={reminderForm.reminder_type} onChange={e=>setReminderForm(v=>({...v,reminder_type:e.target.value}))}><option value="pay">Payment to make</option><option value="receive">Payment to receive</option><option value="rent">Shop rent</option><option value="other">Other</option></select></Field><Field label="Reminder title"><input required value={reminderForm.title} onChange={e=>setReminderForm(v=>({...v,title:e.target.value}))} placeholder="Monthly rent / supplier payment"/></Field><Field label="Person / company"><input value={reminderForm.person_name} onChange={e=>setReminderForm(v=>({...v,person_name:e.target.value}))}/></Field><Field label="Amount"><input type="number" min="0" step="0.01" value={reminderForm.amount} onChange={e=>setReminderForm(v=>({...v,amount:e.target.value}))}/></Field><Field label="Due date"><input type="date" value={reminderForm.due_date} onChange={e=>setReminderForm(v=>({...v,due_date:e.target.value}))}/></Field><Field label="Notes"><input value={reminderForm.notes} onChange={e=>setReminderForm(v=>({...v,notes:e.target.value}))}/></Field><button className="occ-button primary" disabled={busy}>Save reminder</button></form></section><section className="occ-panel"><h3>Upcoming and overdue payments</h3>{reminders.map(r=><div className="occ-branch" key={r.id}><div><strong>{r.title}</strong><small>{r.reminder_type} · {r.person_name||'No party'} · Due {r.due_date} · {r.amount?money(Number(r.amount),r.currency):'Amount not set'}</small></div>{r.is_done?<span>Completed</span>:<button className="occ-button" onClick={()=>void markReminderDone(r.id)}>Mark done</button>}</div>)}{!reminders.length&&<p>No reminders created.</p>}</section></>}
  {tab==='backup'&&<><section className="occ-panel"><h3>Daily report & complete backup</h3><p>Download a business backup regularly and keep it somewhere safe outside this computer.</p><button className="occ-button primary" onClick={()=>void exportDaily()} disabled={busy}>Download daily activity report</button> <button className="occ-button primary" onClick={()=>void exportBackup()} disabled={busy}>{busy?'Preparing…':'Download full business backup'}</button><p className="occ-note">The backup contains business records in this workspace. Login passwords and authentication secrets are never exported.</p></section><section className="occ-panel"><h3>Restore / import backup</h3><p>Choose a LADYBUG JSON backup. The system checks the business ID and merges records without deleting current data.</p><input type="file" accept=".json,application/json" onChange={e=>void inspectBackup(e.target.files?.[0]||null)}/>{backupPreview&&<div className="occ-restore"><strong>Backup verified · {new Date(backupPreview.created_at).toLocaleString()}</strong><p>{Object.entries(backupPreview.tables).map(([k,v])=>k+': '+v.length).join(' · ')}</p><button className="occ-button primary" disabled={busy} onClick={()=>void restoreBackup()}>{busy?'Restoring…':'Merge backup safely'}</button></div>}</section></>}
 </div>;
}
function Stat({label,value}:{label:string;value:string}){return <div className="occ-stat"><span>{label}</span><strong>{value}</strong></div>}
function Field({label,children}:{label:string;children:ReactNode}){return <label className="occ-field"><span>{label}</span>{children}</label>}

export function OwnerNotificationBell({companyId,ownerId}:{companyId:string;ownerId:string}){
 const [items,setItems]=useState<Notice[]>([]);const [open,setOpen]=useState(false);const [enabled,setEnabled]=useState(()=>localStorage.getItem('ladybug-notification-sound')==='on');
 const refresh=useCallback(async()=>{const {data}=await supabase.from('owner_notifications').select('id,title,message,notification_type,is_read,created_at').eq('company_id',companyId).eq('user_id',ownerId).order('created_at',{ascending:false}).limit(20);setItems((data||[]) as Notice[]);},[companyId,ownerId]);
 useEffect(()=>{void refresh();const ch=supabase.channel('ladybug-owner-notices-'+ownerId).on('postgres_changes',{event:'INSERT',schema:'public',table:'owner_notifications',filter:'user_id=eq.'+ownerId},payload=>{setItems(current=>[payload.new as Notice,...current].slice(0,20));if(enabled){try{const Ctx=window.AudioContext||(window as any).webkitAudioContext;const c=new Ctx();const o=c.createOscillator();const g=c.createGain();o.connect(g);g.connect(c.destination);g.frequency.value=760;g.start();o.stop(c.currentTime+.15);o.onended=()=>void c.close();}catch{}}}).subscribe();return()=>{void supabase.removeChannel(ch);};},[refresh,ownerId,enabled]);
 const unread=items.filter(x=>!x.is_read).length;
 async function readAll(){await supabase.from('owner_notifications').update({is_read:true}).eq('company_id',companyId).eq('user_id',ownerId).eq('is_read',false);setItems(v=>v.map(n=>({...n,is_read:true})));}
 return <div className="occ-bell-wrap"><button className="occ-bell" aria-label="Notifications" onClick={()=>setOpen(v=>!v)}>♢{unread>0&&<i>{unread>9?'9+':unread}</i>}</button>{open&&<div className="occ-bell-pop"><div className="occ-panel-title"><strong>Notifications</strong><button onClick={()=>void readAll()}>Mark read</button></div><label className="occ-sound-toggle"><input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);localStorage.setItem('ladybug-notification-sound',e.target.checked?'on':'off');}}/> Sound alerts</label>{items.map(n=><div className={'occ-notice '+(!n.is_read?'unread':'')} key={n.id}><span className="occ-dot"/><div><strong>{n.title}</strong><p>{n.message}</p><small>{new Date(n.created_at).toLocaleString()}</small></div></div>)}{!items.length&&<p>No new notifications.</p>}</div>}</div>;
}
