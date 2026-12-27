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
 'branches','company_settings','warehouses','product_categories','products','customers','suppliers','customer_price_rules','product_unit_conversions',
 'branch_inventory','warehouse_inventory','warehouse_receipts','stock_movements','warehouse_inventory_movements',
 'sales','sale_items','bag_units','bag_unit_service_events','purchases','purchase_items','payments','bag_unit_returns','credit_entries','credit_transactions',
 'wholesale_quotes','wholesale_quote_items','wholesale_sales_orders','wholesale_sales_order_items',
 'expenses','expense_categories','audit_logs',
 'company_members','branch_memberships','user_permissions','staff_attendance','staff_compensation_settings','staff_ledger_entries','staff_notifications','staff_expense_claims',
 'owner_finance_accounts','owner_finance_entries','owner_payment_reminders','owner_notifications'
] as const;
const CONFLICTS:Record<string,string>={company_members:'company_id,user_id',branch_memberships:'branch_id,user_id',branch_inventory:'branch_id,product_id',warehouse_inventory:'warehouse_id,product_id',staff_compensation_settings:'company_id,user_id',company_settings:'company_id'};

export default function OwnerControlCenter({companyId,currency,ownerId,initialTab='overview'}:{companyId:string;currency:string;ownerId:string;initialTab?:'overview'|'personal'|'reminders'|'backup'}){
 const [tab,setTab]=useState<'overview'|'personal'|'reminders'|'backup'>(initialTab);
 const [branches,setBranches]=useState<Branch[]>([]);
 const [branchFilter,setBranchFilter]=useState('all');
 const [summary,setSummary]=useState({units:0,stockValue:0,sales:0,grossMargin:0,expenses:0,profit:0,staff:0,shops:0,losses:0,damagedBags:0,writeOffBags:0,repairCosts:0,returnedBags:0,refunds:0,refundsPending:0,warehouseLosses:0});
 const [accounts,setAccounts]=useState<Account[]>([]);
 const [entries,setEntries]=useState<Entry[]>([]);
 const [reminders,setReminders]=useState<Reminder[]>([]);
 const [notices,setNotices]=useState<Notice[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const [accountForm,setAccountForm]=useState({account_name:'',account_holder:'Owner',bank_name:'',account_type:'bank',currency,opening_balance:'0'});
 const [entryForm,setEntryForm]=useState({account_id:'',entry_type:'expense',category:'Personal expense',amount:'',transaction_date:today(),person_name:'',payment_method:'cash',reference_number:'',due_date:'',related_account_id:'',currency,status:'completed',description:''});
 const [reminderForm,setReminderForm]=useState({reminder_type:'pay',title:'',person_name:'',amount:'',due_date:today(),notes:''});
 const [backupFile,setBackupFile]=useState<File|null>(null);
 const [backupPreview,setBackupPreview]=useState<{created_at:string;tables:Record<string,unknown[]>;company_id:string}|null>(null);

 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const [{data:bs,error:be},{data:bi,error:bie},{data:wi,error:wie},{data:ss,error:se},{data:si,error:sie},{data:ex,error:ee},{data:sm,error:sme},{data:members,error:me},{data:branchMembers,error:bme},{data:ac,error:ae},{data:fe,error:fee},{data:rr,error:re},{data:nn,error:ne},{data:bagRows,error:bagError},{data:warehouseRowsForBags,error:warehouseBagsError},{data:serviceRows,error:serviceError},{data:returnRows,error:returnError},{data:warehouseMovementRows,error:warehouseMovementError}] = await Promise.all([
    supabase.from('branches').select('id,branch_name,address,is_head_office').eq('company_id',companyId).eq('is_active',true).order('branch_name'),
    supabase.from('branch_inventory').select('branch_id,quantity_on_hand,average_cost,reorder_level').eq('company_id',companyId),
    supabase.from('warehouse_inventory').select('quantity_on_hand,average_cost').eq('company_id',companyId),
    supabase.from('sales').select('id,branch_id,total_amount,status').eq('company_id',companyId),
    supabase.from('sale_items').select('sale_id,branch_id,quantity,unit_cost,line_total').eq('company_id',companyId),
    supabase.from('expenses').select('branch_id,amount,description').eq('company_id',companyId),
    supabase.from('stock_movements').select('branch_id,movement_type,quantity_delta,unit_cost').eq('company_id',companyId),
    supabase.from('company_members').select('user_id,role').eq('company_id',companyId).eq('is_active',true),
    supabase.from('branch_memberships').select('branch_id,user_id').eq('company_id',companyId),
    supabase.from('owner_finance_accounts').select('id,account_name,account_holder,bank_name,account_type,currency,opening_balance').eq('company_id',companyId).eq('owner_id',ownerId).eq('is_active',true).order('created_at'),
    supabase.from('owner_finance_entries').select('id,account_id,related_account_id,entry_type,category,amount,currency,transaction_date,person_name,due_date,status,description,payment_method,reference_number').eq('company_id',companyId).eq('owner_id',ownerId).order('transaction_date',{ascending:false}).limit(1000),
    supabase.from('owner_payment_reminders').select('id,reminder_type,title,person_name,amount,currency,due_date,is_done,notes').eq('company_id',companyId).eq('owner_id',ownerId).order('due_date'),
    supabase.from('owner_notifications').select('id,title,message,notification_type,is_read,created_at').eq('company_id',companyId).eq('user_id',ownerId).order('created_at',{ascending:false}).limit(50)
,    supabase.from('bag_units').select('id,location_type,branch_id,warehouse_id,status').eq('company_id',companyId),
    supabase.from('warehouses').select('id,branch_id').eq('company_id',companyId),
    supabase.from('bag_unit_service_events').select('bag_unit_id,event_type,repair_cost').eq('company_id',companyId)
    ,supabase.from('bag_unit_returns').select('branch_id,refund_amount,refund_status').eq('company_id',companyId)
    ,supabase.from('warehouse_inventory_movements').select('warehouse_id,movement_type,quantity_delta,unit_cost').eq('company_id',companyId)
   ]);
   const failure=[be,bie,wie,se,sie,ee,sme,me,bme,ae,fee,re,ne,bagError,warehouseBagsError,serviceError,returnError,warehouseMovementError].find(Boolean);if(failure)throw failure;
   const branchRows=(bs||[]) as Branch[];setBranches(branchRows);setAccounts((ac||[]) as Account[]);setEntries((fe||[]) as Entry[]);setReminders((rr||[]) as Reminder[]);setNotices((nn||[]) as Notice[]);
   const allowed=branchFilter==='all'?branchRows.map(b=>b.id):[branchFilter];
   const stockRows=(bi||[]).filter((r:any)=>allowed.includes(r.branch_id));
   const headOfficeId=branchRows.find(b=>b.is_head_office)?.id;const warehouseRows=branchFilter==='all'||branchFilter===headOfficeId?(wi||[]):[];
   const units=stockRows.reduce((s:number,r:any)=>s+Number(r.quantity_on_hand||0),0)+warehouseRows.reduce((s:number,r:any)=>s+Number(r.quantity_on_hand||0),0);
   const stockValue=stockRows.reduce((s:number,r:any)=>s+Number(r.quantity_on_hand||0)*Number(r.average_cost||0),0)+warehouseRows.reduce((s:number,r:any)=>s+Number(r.quantity_on_hand||0)*Number(r.average_cost||0),0);
   const warehouseBranchIds=new Map((warehouseRowsForBags||[]).map((w:any)=>[w.id,w.branch_id]));
   const scopedBagUnits=(bagRows||[]).filter((u:any)=>branchFilter==='all'||(u.location_type==='branch'?allowed.includes(u.branch_id):allowed.includes(warehouseBranchIds.get(u.warehouse_id))));
   const scopedBagIds=new Set(scopedBagUnits.map((u:any)=>u.id));
   const damagedBags=scopedBagUnits.filter((u:any)=>u.status==='damaged'||u.status==='in_repair').length;
   const writeOffBags=scopedBagUnits.filter((u:any)=>u.status==='write_off').length;
   const repairCosts=(serviceRows||[]).filter((e:any)=>scopedBagIds.has(e.bag_unit_id)&&e.event_type==='repair_completed').reduce((sum:number,e:any)=>sum+Number(e.repair_cost||0),0);
   const scopedReturns=(returnRows||[]).filter((r:any)=>branchFilter==='all'||allowed.includes(r.branch_id));
   const returnedBags=scopedReturns.length;
   const refunds=scopedReturns.filter((r:any)=>r.refund_status==='refunded').reduce((sum:number,r:any)=>sum+Number(r.refund_amount||0),0);const refundsPending=scopedReturns.filter((r:any)=>r.refund_status==='pending').reduce((sum:number,r:any)=>sum+Number(r.refund_amount||0),0);
   const warehouseLosses=(warehouseMovementRows||[]).filter((r:any)=>r.movement_type==='damage'&&Number(r.quantity_delta)<0&&warehouseBranchIds.has(r.warehouse_id)&&(branchFilter==='all'||allowed.includes(warehouseBranchIds.get(r.warehouse_id)))).reduce((sum:number,r:any)=>sum+Math.abs(Number(r.quantity_delta))*Number(r.unit_cost||0),0);
   const sales=(ss||[]).filter((r:any)=>allowed.includes(r.branch_id)&&!['cancelled','void','refunded'].includes(String(r.status||'').toLowerCase()));
   const salesTotal=sales.reduce((s:number,r:any)=>s+Number(r.total_amount||0),0)-refunds-refundsPending;
   const saleIds=new Set(sales.map((r:any)=>r.id));const items=(si||[]).filter((r:any)=>allowed.includes(r.branch_id)&&saleIds.has(r.sale_id));
   const margin=items.reduce((s:number,r:any)=>s+Number(r.line_total||0)-Number(r.quantity||0)*Number(r.unit_cost||0),0)-refunds-refundsPending;
   const expenses=(ex||[]).filter((r:any)=>allowed.includes(r.branch_id));
   const expenseTotal=expenses.reduce((s:number,r:any)=>s+Number(r.amount||0),0);
   const expenseLoss=expenses.filter((r:any)=>/damage|break|loss|waste/i.test(String(r.description||''))).reduce((s:number,r:any)=>s+Number(r.amount||0),0);const damageLoss=(sm||[]).filter((r:any)=>allowed.includes(r.branch_id)&&r.movement_type==='damage'&&Number(r.quantity_delta)<0).reduce((s:number,r:any)=>s+Math.abs(Number(r.quantity_delta))*Number(r.unit_cost||0),0);const lossTotal=expenseLoss+damageLoss+warehouseLosses;const nonOwnerIds=new Set((members||[]).filter((m:any)=>m.role!=='owner').map((m:any)=>m.user_id));const staffCount=branchFilter==='all'?(members||[]).filter((m:any)=>m.role!=='owner').length:new Set((branchMembers||[]).filter((m:any)=>m.branch_id===branchFilter&&nonOwnerIds.has(m.user_id)).map((m:any)=>m.user_id)).size;
   setSummary({units,stockValue,sales:salesTotal,grossMargin:margin,expenses:expenseTotal,profit:margin-expenseTotal-damageLoss-warehouseLosses-repairCosts,staff:staffCount,shops:branchRows.filter(b=>!b.is_head_office).length,losses:lossTotal,damagedBags,writeOffBags,repairCosts,returnedBags,refunds,refundsPending,warehouseLosses});
  }catch(e){setError(e instanceof Error?e.message:'Could not load owner dashboard.');}
  finally{setLoading(false);}
 },[companyId,ownerId,branchFilter]);
 useEffect(()=>{void load();},[load]);

 async function deleteShopLocation(branch:Branch){if(branch.is_head_office){setError('The central/head-office location cannot be deleted.');return;}if(!window.confirm('Delete shop '+branch.branch_name+'? Active shop lists will hide it; historical records are preserved.'))return;setBusy(true);setError('');setMessage('');const {error:e}=await supabase.from('branches').update({is_active:false}).eq('id',branch.id).eq('company_id',companyId);setBusy(false);if(e){setError(e.message);return;}setMessage(branch.branch_name+' deleted. Historical records were preserved.');if(branchFilter===branch.id)setBranchFilter('all');await load();}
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
 async function addAccount(e:FormEvent){e.preventDefault();setBusy(true);setError('');const {error:e2}=await supabase.from('owner_finance_accounts').insert({company_id:companyId,owner_id:ownerId,...accountForm,opening_balance:Number(accountForm.opening_balance||0),bank_name:accountForm.bank_name||null});setBusy(false);if(e2)setError(e2.message);else{setMessage('Bank / cash account added.');setAccountForm({account_name:'',account_holder:'Owner',bank_name:'',account_type:'bank',currency,opening_balance:'0'});await load();}}
 async function addEntry(e:FormEvent){e.preventDefault();const source=accounts.find(a=>a.id===entryForm.account_id);const destination=accounts.find(a=>a.id===entryForm.related_account_id);if(entryForm.entry_type==='transfer'&&(!source||!destination||source.id===destination.id)){setError('Choose two different accounts for this transfer.');return;}if(entryForm.entry_type==='transfer'&&source?.currency!==destination?.currency){setError('Transfers between different currencies are not supported yet. Record the exchange as separate income and expense entries.');return;}setBusy(true);setError('');const {error:e2}=await supabase.from('owner_finance_entries').insert({company_id:companyId,owner_id:ownerId,...entryForm,currency:source?.currency||entryForm.currency,amount:Number(entryForm.amount),account_id:entryForm.account_id||null,related_account_id:entryForm.entry_type==='transfer'?(entryForm.related_account_id||null):null,due_date:entryForm.due_date||null,person_name:entryForm.person_name||null,reference_number:entryForm.reference_number||null,description:entryForm.description||null});setBusy(false);if(e2)setError(e2.message);else{setMessage('Personal transaction saved.');setEntryForm(v=>({...v,amount:'',person_name:'',reference_number:'',description:''}));await load();}}
 async function addReminder(e:FormEvent){e.preventDefault();setBusy(true);const {error:e2}=await supabase.from('owner_payment_reminders').insert({company_id:companyId,owner_id:ownerId,...reminderForm,amount:reminderForm.amount?Number(reminderForm.amount):null});setBusy(false);if(e2)setError(e2.message);else{setMessage('Reminder saved.');setReminderForm({reminder_type:'pay',title:'',person_name:'',amount:'',due_date:today(),notes:''});await load();}}
 async function markReminderDone(id:string){const {error:e}=await supabase.from('owner_payment_reminders').update({is_done:true}).eq('id',id).eq('owner_id',ownerId);if(e)setError(e.message);else await load();}
 async function markAllRead(){const {error:e}=await supabase.from('owner_notifications').update({is_read:true}).eq('company_id',companyId).eq('user_id',ownerId).eq('is_read',false);if(e)setError(e.message);else await load();}
 async function exportBackup(){setBusy(true);setError('');try{const tables:Record<string,unknown[]>={};for(const table of BACKUP_TABLES){const rows:unknown[]=[];for(let start=0;;start+=1000){const {data,error:e}=await (supabase.from(table as any) as any).select('*').eq('company_id',companyId).range(start,start+999);if(e)throw new Error(table+': '+e.message);rows.push(...(data||[]));if(!data||data.length<1000)break;}tables[table]=rows;}const backup={app:'LADYBUG Bags Store',format_version:1,company_id:companyId,created_at:new Date().toISOString(),tables};const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='ladybug-backup-'+today()+'.json';a.click();URL.revokeObjectURL(url);setMessage('Backup downloaded. Keep a copy outside this computer.');}catch(e){setError(e instanceof Error?e.message:'Backup failed.');}finally{setBusy(false);}}
 async function inspectBackup(file:File|null){setBackupFile(file);setBackupPreview(null);if(!file)return;try{const parsed=JSON.parse(await file.text());if(parsed.app!=='LADYBUG Bags Store'||parsed.format_version!==1||parsed.company_id!==companyId||!parsed.tables)throw new Error('This backup does not match this LADYBUG business.');setBackupPreview(parsed);}catch(e){setError(e instanceof Error?e.message:'Invalid backup file.');}}
 async function restoreBackup(){if(!backupPreview||!backupFile)return;if(!window.confirm('Merge this backup into the current business? Existing records will NOT be deleted. Continue?'))return;setBusy(true);setError('');try{for(const table of BACKUP_TABLES){const rows=(backupPreview.tables[table]||[]) as any[];for(let i=0;i<rows.length;i+=250){const chunk=rows.slice(i,i+250);if(chunk.length){const {error:e}=await (supabase.from(table as any) as any).upsert(chunk,{onConflict:CONFLICTS[table]||'id',ignoreDuplicates:true});if(e)throw new Error(table+': '+e.message);}}}setMessage('Backup merged successfully. Existing records were not deleted.');setBackupFile(null);setBackupPreview(null);await load();}catch(e){setError(e instanceof Error?e.message:'Restore failed.');}finally{setBusy(false);}}
 async function exportDaily(){
  setBusy(true);
  try{
   const start=today()+'T00:00:00+05:45';
   const end=new Date(new Date(start).getTime()+86400000).toISOString();
   const [{data:sales},{data:expenses},{data:movements},{data:receipts},{data:claims},{data:staffLedger},{data:attendance},{data:purchases},{data:personalFinance}]=await Promise.all([
    supabase.from('sales').select('*').eq('company_id',companyId).gte('sale_date',start).lt('sale_date',end),
    supabase.from('expenses').select('*').eq('company_id',companyId).gte('expense_date',start).lt('expense_date',end),
    supabase.from('stock_movements').select('*').eq('company_id',companyId).gte('created_at',start).lt('created_at',end),
    supabase.from('warehouse_receipts').select('*').eq('company_id',companyId).gte('received_at',start).lt('received_at',end),
    supabase.from('staff_expense_claims').select('*').eq('company_id',companyId).eq('expense_date',today()),
    supabase.from('staff_ledger_entries').select('*').eq('company_id',companyId).eq('entry_date',today()),
    supabase.from('staff_attendance').select('*').eq('company_id',companyId).eq('work_date',today()),
    supabase.from('purchases').select('*').eq('company_id',companyId).gte('purchase_date',start).lt('purchase_date',end),
    supabase.from('owner_finance_entries').select('*').eq('company_id',companyId).eq('owner_id',ownerId).eq('transaction_date',today())
   ]);
   const saleIds=(sales||[]).map((r:any)=>r.id);const purchaseIds=(purchases||[]).map((r:any)=>r.id);
   const [{data:saleItems},{data:purchaseItems}]=await Promise.all([
    saleIds.length?supabase.from('sale_items').select('*').in('sale_id',saleIds):Promise.resolve({data:[] as any[]}),
    purchaseIds.length?supabase.from('purchase_items').select('*').in('purchase_id',purchaseIds):Promise.resolve({data:[] as any[]})
   ]);
   const data={business:'LADYBUG Bags Store',date:today(),branches,summary,daily_sales:sales||[],daily_sale_items:saleItems||[],daily_expenses:expenses||[],daily_purchases:purchases||[],daily_purchase_items:purchaseItems||[],stock_movements:movements||[],warehouse_imports:receipts||[],staff_expense_claims:claims||[],staff_payroll_entries:staffLedger||[],staff_attendance:attendance||[],personal_finance:personalFinance||[],notifications:notices,personal_transactions:entries.filter(e=>e.transaction_date===today()),reminders};
   const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=url;a.download='ladybug-daily-report-'+today()+'.json';a.click();URL.revokeObjectURL(url);setMessage('Daily activity report downloaded.');
  }catch(e){setError(e instanceof Error?e.message:'Daily report export failed.');}
  finally{setBusy(false);}
 }
 const showMessage=message&&<p className="occ-message" role="status">{message}</p>;
 return <div className="occ">
  <div className="occ-head"><div><span className="occ-kicker">OWNER CONTROL CENTER</span><h1>LADYBUG Bags Store</h1><p>One place to manage your warehouse, both shops and personal records.</p></div><button className="occ-button" onClick={()=>void load()} disabled={loading}>↻ Refresh</button></div>
  <div className="occ-tabs">{[['overview','Business overview'],['personal','Personal finance'],['reminders','Payments & reminders'],['backup','Backup & recovery']].map(([id,label])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id as any)}>{label}</button>)}</div>
  {error&&<p className="occ-error" role="alert">{error}</p>}{showMessage}
  {tab==='overview'&&<><div className="occ-filter"><label>View location<select value={branchFilter} onChange={e=>setBranchFilter(e.target.value)}><option value="all">All locations + warehouse</option>{branches.map(b=><option key={b.id} value={b.id}>{b.branch_name}</option>)}</select></label><span>{branches.filter(b=>!b.is_head_office).length} shops · 1 warehouse</span></div>
   {loading?<p>Loading business totals…</p>:<div className="occ-stats">
    <Stat label="Total stock units" value={summary.units.toLocaleString()}/><Stat label="Stock cost value" value={money(summary.stockValue,currency)}/><Stat label="Sales recorded" value={money(summary.sales,currency)}/><Stat label="Gross margin" value={money(summary.grossMargin,currency)}/><Stat label="Shop expenses" value={money(summary.expenses,currency)}/><Stat label="Operating result*" value={money(summary.profit,currency)}/><Stat label="Recorded loss / damage" value={money(summary.losses,currency)}/><Stat label="Damaged / in repair bags" value={summary.damagedBags.toLocaleString()}/><Stat label="Written-off bags" value={summary.writeOffBags.toLocaleString()}/><Stat label="Recorded repair costs" value={money(summary.repairCosts,currency)}/><Stat label="Returned bags" value={summary.returnedBags.toLocaleString()}/><Stat label="Refunds paid" value={money(summary.refunds,currency)}/><Stat label="Pending refunds" value={money(summary.refundsPending,currency)}/><Stat label="Warehouse damage loss" value={money(summary.warehouseLosses,currency)}/><Stat label="Staff / shops" value={summary.staff+' / '+summary.shops}/>
   </div>}
   <div className="occ-actions"><button className="occ-button primary" onClick={()=>void exportDaily()} disabled={busy}>Download today’s report</button><button className="occ-button" onClick={()=>setTab('backup')}>Full backup / restore</button><button className="occ-button" onClick={()=>setTab('personal')}>Personal transactions</button></div>
   <p className="occ-note">*Operating result = recorded item gross margin minus recorded shop expenses. It is a management estimate, not a finalized accounting statement.</p>
   <section className="occ-panel"><h3>Shop locations</h3>{branches.map(b=><div className="occ-branch" key={b.id}><div><strong>{b.branch_name}</strong><small>{b.address|| (b.is_head_office?'Warehouse / head office':'Retail shop')}</small></div><span>{b.is_head_office?'Central location':'Shop'}</span>{!b.is_head_office&&<button className="occ-button" disabled={busy} style={{borderColor:'#b42318',color:'#b42318'}} onClick={()=>void deleteShopLocation(b)}>Delete shop</button>}</div>)}</section>
   <section className="occ-panel"><div className="occ-panel-title"><h3>Notifications</h3><button onClick={()=>void markAllRead()}>Mark all read</button></div>{notices.slice(0,8).map(n=><div className={'occ-notice '+(!n.is_read?'unread':'')} key={n.id}><span className="occ-dot"/><div><strong>{n.title}</strong><p>{n.message}</p><small>{new Date(n.created_at).toLocaleString()}</small></div></div>)}{!notices.length&&<p>No notifications yet. Low stock and due reminders appear here.</p>}</section>
  </>}
  {tab==='personal'&&<><section className="occ-panel"><h3>Bank, cash & wallet accounts</h3><form className="occ-form" onSubmit={addAccount}><Field label="Account label"><input required value={accountForm.account_name} onChange={e=>setAccountForm(v=>({...v,account_name:e.target.value}))} placeholder="e.g. Main bank account"/></Field><Field label="Account holder"><input required value={accountForm.account_holder} onChange={e=>setAccountForm(v=>({...v,account_holder:e.target.value}))} placeholder="Owner / spouse name"/></Field><Field label="Bank name"><input value={accountForm.bank_name} onChange={e=>setAccountForm(v=>({...v,bank_name:e.target.value}))} placeholder="Bank name"/></Field><Field label="Type"><select value={accountForm.account_type} onChange={e=>setAccountForm(v=>({...v,account_type:e.target.value}))}><option value="bank">Bank</option><option value="cash">Cash</option><option value="wallet">Wallet</option><option value="other">Other</option></select></Field><Field label="Currency"><select value={accountForm.currency} onChange={e=>setAccountForm(v=>({...v,currency:e.target.value}))}><option value="NPR">NPR</option><option value="INR">INR</option><option value="USD">USD</option><option value="CNY">CNY</option></select></Field><Field label="Opening balance"><input type="number" min="0" step="0.01" value={accountForm.opening_balance} onChange={e=>setAccountForm(v=>({...v,opening_balance:e.target.value}))}/></Field><button className="occ-button primary" disabled={busy}>Add account</button></form>
    <div className="occ-account-grid">{balances.map(a=><div className="occ-account" key={a.id}><small>{a.account_holder} · {a.bank_name||a.account_type}</small><strong>{money(a.balance,a.currency)}</strong><span>{a.account_name}</span></div>)}</div>
   </section>
   <section className="occ-panel"><h3>Record personal transaction</h3><form className="occ-form" onSubmit={addEntry}><Field label="Type"><select value={entryForm.entry_type} onChange={e=>setEntryForm(v=>({...v,entry_type:e.target.value,category:e.target.value==='income'?'Extra income':'Personal expense'}))}><option value="expense">Personal expense</option><option value="income">Extra income</option><option value="transfer">Transfer between accounts</option><option value="payable">Amount to pay</option><option value="receivable">Amount to receive</option><option value="cheque_payment">Cheque payment</option><option value="bank_payment">Bank payment</option></select></Field><Field label="Category"><input required value={entryForm.category} onChange={e=>setEntryForm(v=>({...v,category:e.target.value}))} placeholder="Rent, food, travel, other income…"/></Field><Field label="Amount"><input required type="number" min="0.01" step="0.01" value={entryForm.amount} onChange={e=>setEntryForm(v=>({...v,amount:e.target.value}))}/></Field><Field label="Currency"><select value={entryForm.currency} onChange={e=>setEntryForm(v=>({...v,currency:e.target.value}))}><option value="NPR">NPR</option><option value="INR">INR</option><option value="USD">USD</option><option value="CNY">CNY</option></select></Field><Field label="From / to account"><select value={entryForm.account_id} onChange={e=>setEntryForm(v=>({...v,account_id:e.target.value}))}><option value="">Not linked to account</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.account_name} · {a.account_holder}</option>)}</select></Field>{entryForm.entry_type==='transfer'&&<Field label="To account"><select value={entryForm.related_account_id} onChange={e=>setEntryForm(v=>({...v,related_account_id:e.target.value}))}><option value="">Choose destination account</option>{accounts.filter(a=>a.id!==entryForm.account_id).map(a=><option key={a.id} value={a.id}>{a.account_name} · {a.account_holder}</option>)}</select></Field>}<Field label="Date"><input type="date" value={entryForm.transaction_date} onChange={e=>setEntryForm(v=>({...v,transaction_date:e.target.value}))}/></Field><Field label="Person / party"><input value={entryForm.person_name} onChange={e=>setEntryForm(v=>({...v,person_name:e.target.value}))} placeholder="Whom to pay / receive from"/></Field><Field label="Payment method"><select value={entryForm.payment_method} onChange={e=>setEntryForm(v=>({...v,payment_method:e.target.value}))}><option value="cash">Cash</option><option value="bank">Bank</option><option value="cheque">Cheque</option><option value="wallet">Wallet</option><option value="other">Other</option></select></Field><Field label="Reference / cheque no."><input value={entryForm.reference_number} onChange={e=>setEntryForm(v=>({...v,reference_number:e.target.value}))}/></Field><Field label="Due date (if any)"><input type="date" value={entryForm.due_date} onChange={e=>setEntryForm(v=>({...v,due_date:e.target.value}))}/></Field><Field label="Status"><select value={entryForm.status} onChange={e=>setEntryForm(v=>({...v,status:e.target.value}))}><option value="completed">Completed</option><option value="pending">Pending</option><option value="paid">Paid</option><option value="received">Received</option></select></Field><Field label="Notes"><input value={entryForm.description} onChange={e=>setEntryForm(v=>({...v,description:e.target.value}))}/></Field><button className="occ-button primary" disabled={busy}>Save transaction</button></form>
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
 const [items,setItems]=useState<Notice[]>([]);
 const [open,setOpen]=useState(false);
 const [enabled,setEnabled]=useState(()=>localStorage.getItem('ladybug-notification-sound')==='on');
 const [deviceAllowed,setDeviceAllowed]=useState(()=>typeof Notification!=='undefined'&&Notification.permission==='granted');
 const [permissionState,setPermissionState]=useState(()=>typeof Notification==='undefined'?'unsupported':Notification.permission);
 const playSound=useCallback(()=>{if(!enabled)return;try{const Ctx=window.AudioContext||(window as any).webkitAudioContext;const ctx=new Ctx();const oscillator=ctx.createOscillator();const gain=ctx.createGain();oscillator.connect(gain);gain.connect(ctx.destination);oscillator.frequency.value=760;gain.gain.value=.045;oscillator.start();oscillator.stop(ctx.currentTime+.16);oscillator.onended=()=>void ctx.close();}catch{}},[enabled]);
 const deviceNotice=useCallback(async(title:string,message:string)=>{if(typeof Notification==='undefined'||Notification.permission!=='granted')return;try{if('serviceWorker'in navigator){const registration=await navigator.serviceWorker.ready;await registration.showNotification(title,{body:message,icon:'/ladybug-bags-logo.svg',badge:'/ladybug-bags-logo.svg',tag:'ladybug-'+title+'-'+Date.now()});}else new Notification(title,{body:message,icon:'/ladybug-bags-logo.svg'});}catch{}},[]);
 const refresh=useCallback(async()=>{
  const day=today();const todayStart=day+'T00:00:00+05:45';
  const [{data:branches},{data:stock},{data:products},{data:warehouseStock},{data:warehouses},{data:reminders},{data:existing}]=await Promise.all([
   supabase.from('branches').select('id,branch_name').eq('company_id',companyId).eq('is_active',true),
   supabase.from('branch_inventory').select('branch_id,product_id,quantity_on_hand,reorder_level').eq('company_id',companyId),
   supabase.from('products').select('id,product_name').eq('company_id',companyId),
   supabase.from('warehouse_inventory').select('warehouse_id,product_id,quantity_on_hand,reorder_level').eq('company_id',companyId),
   supabase.from('warehouses').select('id,warehouse_name').eq('company_id',companyId).eq('is_active',true),
   supabase.from('owner_payment_reminders').select('reminder_type,title,person_name,amount,currency,due_date,is_done').eq('company_id',companyId).eq('owner_id',ownerId),
   supabase.from('owner_notifications').select('id,title,message,created_at').eq('company_id',companyId).eq('user_id',ownerId).gte('created_at',todayStart)
  ]);
  const known=(existing||[]) as any[];
  const daily=known.some(n=>n.title==='Daily report reminder');
  if(!daily)await supabase.from('owner_notifications').insert({company_id:companyId,user_id:ownerId,title:'Daily report reminder',message:'Download and keep today’s business activity report as a backup.',notification_type:'backup'});
  for(const item of stock||[]){if(Number(item.reorder_level)>0&&Number(item.quantity_on_hand)<=Number(item.reorder_level)){const location=(branches||[]).find((b:any)=>b.id===item.branch_id)?.branch_name||'Shop';const productName=(products||[]).find((p:any)=>p.id===item.product_id)?.product_name||'Product';const msg=location+' · '+productName+' · '+item.quantity_on_hand+' left (reorder at '+item.reorder_level+').';if(!known.some(n=>n.title==='Low stock alert'&&n.message===msg))await supabase.from('owner_notifications').insert({company_id:companyId,user_id:ownerId,title:'Low stock alert',message:msg,notification_type:'low_stock'});}}
  for(const item of warehouseStock||[]){if(Number(item.reorder_level)>0&&Number(item.quantity_on_hand)<=Number(item.reorder_level)){const location=(warehouses||[]).find((w:any)=>w.id===item.warehouse_id)?.warehouse_name||'Warehouse';const productName=(products||[]).find((p:any)=>p.id===item.product_id)?.product_name||'Product';const msg=location+' · '+productName+' · '+item.quantity_on_hand+' left (reorder at '+item.reorder_level+').';if(!known.some(n=>n.title==='Low stock alert'&&n.message===msg))await supabase.from('owner_notifications').insert({company_id:companyId,user_id:ownerId,title:'Low stock alert',message:msg,notification_type:'low_stock'});}}
  for(const reminder of reminders||[]){if(reminder.is_done||!reminder.due_date)continue;const due=new Date(reminder.due_date+'T00:00:00+05:45');const now=new Date(day+'T00:00:00+05:45');const days=Math.round((due.getTime()-now.getTime())/86400000);if(days>7)continue;const dueText=days<0?'Overdue by '+Math.abs(days)+' days':days===0?'Due today':days===1?'Due tomorrow':'Due in '+days+' days';const message=dueText+' · '+reminder.title+(reminder.person_name?' · '+reminder.person_name:'')+(reminder.amount?' · '+money(Number(reminder.amount),reminder.currency):'');if(!known.some(n=>n.title===(reminder.reminder_type==='receive'?'Payment to receive':'Payment due')&&n.message===message))await supabase.from('owner_notifications').insert({company_id:companyId,user_id:ownerId,title:reminder.reminder_type==='receive'?'Payment to receive':'Payment due',message,notification_type:'reminder'});}
  const {data}=await supabase.from('owner_notifications').select('id,title,message,notification_type,is_read,created_at').eq('company_id',companyId).eq('user_id',ownerId).order('created_at',{ascending:false}).limit(30);
  setItems((data||[]) as Notice[]);
 },[companyId,ownerId]);
 useEffect(()=>{
  void refresh();
  const refreshTimer=window.setInterval(()=>void refresh(),60000);
  const channel=supabase.channel('ladybug-owner-notices-'+ownerId)
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'owner_notifications',filter:'user_id=eq.'+ownerId},payload=>{const item=payload.new as Notice;setItems(current=>[item,...current].slice(0,30));playSound();void deviceNotice(item.title,item.message);})
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'expenses',filter:'company_id=eq.'+companyId},payload=>{const e=payload.new as any;const title='New expense recorded';const message=(e.payee||e.description||'Business expense')+' · '+money(Number(e.amount||0))+' · '+new Date(e.expense_date||e.created_at).toLocaleDateString();setItems(current=>[{id:'expense-'+e.id,title,message,notification_type:'expense',is_read:false,created_at:e.created_at||new Date().toISOString()},...current].slice(0,30));playSound();void deviceNotice(title,message);})
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'payments',filter:'company_id=eq.'+companyId},payload=>{const p=payload.new as any;if(p.direction!=='in')return;const title='Payment received';const message=money(Number(p.amount||0))+' · '+(p.payment_method||'Payment')+(p.reference_number?' · Ref '+p.reference_number:'');setItems(current=>[{id:'payment-'+p.id,title,message,notification_type:'payment_received',is_read:false,created_at:p.created_at||new Date().toISOString()},...current].slice(0,30));playSound();void deviceNotice(title,message);})
   .subscribe();
  return()=>{window.clearInterval(refreshTimer);void supabase.removeChannel(channel);};
 },[refresh,ownerId,companyId,playSound,deviceNotice]);
 const unread=items.filter(x=>!x.is_read).length;
 async function readAll(){await supabase.from('owner_notifications').update({is_read:true}).eq('company_id',companyId).eq('user_id',ownerId).eq('is_read',false);setItems(v=>v.map(n=>({...n,is_read:true})));}
 async function enableDeviceAlerts(){if(typeof Notification==='undefined'){setPermissionState('unsupported');return;}const permission=await Notification.requestPermission();setPermissionState(permission);setDeviceAllowed(permission==='granted');if(permission==='granted'){await deviceNotice('Notifications enabled','LADYBUG Bags Store will show device alerts while the app is active.');}}
 return <div className="occ-bell-wrap">
  <button className="occ-bell" aria-label="Notifications" title="Notifications" onClick={()=>setOpen(v=>!v)}><span aria-hidden="true">🔔</span>{unread>0&&<i>{unread>9?'9+':unread}</i>}</button>
  {open&&<div className="occ-bell-pop">
   <div className="occ-panel-title"><strong>Business notifications</strong><button onClick={()=>void readAll()}>Mark read</button></div>
   <div className="occ-notification-settings">
    <label className="occ-sound-toggle"><input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);localStorage.setItem('ladybug-notification-sound',e.target.checked?'on':'off');}}/> Sound alerts</label>
    <button type="button" className="occ-device-alert-button" onClick={()=>void enableDeviceAlerts()}>{deviceAllowed?'✓ Device alerts enabled':permissionState==='denied'?'Allow in browser settings':permissionState==='unsupported'?'Device alerts unavailable':'Enable device alerts'}</button>
   </div>
   {items.map(n=><div className={'occ-notice '+(!n.is_read?'unread':'')} key={n.id}><span className="occ-dot"/><div><strong>{n.title}</strong><p>{n.message}</p><small>{new Date(n.created_at).toLocaleString()}</small></div></div>)}
   {!items.length&&<p>No new notifications.</p>}
  </div>}
 </div>;
}
