import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { supabase } from './supabase';

type Product = { id: string; product_name: string; sku: string | null };
type Branch = { id: string; branch_name: string };
type Warehouse = { id: string; warehouse_name: string; branch_id: string };
type BagUnit = { id: string; product_id: string; serial_code: string; location_type: 'warehouse'|'branch'; warehouse_id: string|null; branch_id: string|null; status: string; sale_id: string|null; created_at: string };
type Sale = { id: string; bill_number: string; sale_date: string };
type ServiceEvent = {id:string;event_type:string;issue_category:string|null;description:string|null;service_provider:string|null;repair_cost:number;warranty_until:string|null;event_date:string};
type ReturnEvent = {id:string;return_reason:string;item_condition:string;restocked:boolean;refund_amount:number;refund_status:string;created_at:string};
type Props = { companyId: string; branchId: string; canProcessReturns?: boolean };

const code39: Record<string,string> = {
 '0':'nnnwwnwnn','1':'wnnwnnnnw','2':'nnwwnnnnw','3':'wnwwnnnnn','4':'nnnwwnnnw','5':'wnnwwnnnn','6':'nnwwwnnnn','7':'nnnwnnwnw','8':'wnnwnnwnn','9':'nnwwnnwnn',
 'A':'wnnnnwnnw','B':'nnwnnwnnw','C':'wnwnnwnnn','D':'nnnnwwnnw','E':'wnnnwwnnn','F':'nnwnwwnnn','G':'nnnnnwwnw','H':'wnnnnwwnn','I':'nnwnnwwnn','J':'nnnnwwwnn',
 'K':'wnnnnnnww','L':'nnwnnnnww','M':'wnwnnnnwn','N':'nnnnwnnww','O':'wnnnwnnwn','P':'nnwnwnnwn','Q':'nnnnnnwww','R':'wnnnnnwwn','S':'nnwnnnwwn','T':'nnnnwnwwn',
 'U':'wwnnnnnnw','V':'nwwnnnnnw','W':'wwwnnnnnn','X':'nwnnwnnnw','Y':'wwnnwnnnn','Z':'nwwnwnnnn','-':'nwnnnnwnw','.':'wwnnnnwnn',' ':'nwwnnnwnn','$':'nwnwnwnnn','/':'nwnwnnnwn','+':'nwnnnwnwn','%':'nnnwnwnwn','*':'nwnnwnwnn'
};
function Barcode({ value }: { value: string }) {
 const chars = ('*'+value.toUpperCase()+'*').split('');
 const units = chars.flatMap((ch,i) => [...(code39[ch] || code39['-'])].map((w,j)=>({wide:w==='w',bar:j%2===0})).concat(i<chars.length-1?[{wide:false,bar:false}]:[]));
 const total = units.reduce((sum,u)=>sum+(u.wide?3:1),0)+20;
 let x=10;
 return <svg viewBox={'0 0 '+total+' 42'} role="img" aria-label={'Barcode '+value} style={{width:'100%',maxWidth:270,height:42,background:'#fff',display:'block'}}>
  {units.map((u,i)=>{const width=u.wide?3:1;const el=u.bar?<rect key={i} x={x} y="1" width={width} height="31" fill="#111"/>:null;x+=width;return el;})}
 </svg>;
}

const base: CSSProperties = { color:'#e8f5ed', background:'#07150f', border:'1px solid #214c36', borderRadius:12, padding:16 };
const field: CSSProperties = { width:'100%', boxSizing:'border-box', padding:'10px 12px', borderRadius:8, border:'1px solid #355c45', background:'#0d2117', color:'#f2fff6' };
const button: CSSProperties = { border:0, borderRadius:8, padding:'10px 14px', background:'#16834d', color:'#fff', fontWeight:700, cursor:'pointer' };

export default function BagSerialManager({companyId,branchId,canProcessReturns=false}:Props) {
 const [products,setProducts]=useState<Product[]>([]);
 const [branches,setBranches]=useState<Branch[]>([]);
 const [warehouses,setWarehouses]=useState<Warehouse[]>([]);
 const [units,setUnits]=useState<BagUnit[]>([]);
 const [sales,setSales]=useState<Sale[]>([]);
 const [productId,setProductId]=useState('');
 const [locationType,setLocationType]=useState<'warehouse'|'branch'>('warehouse');
 const [locationId,setLocationId]=useState('');
 const [serialText,setSerialText]=useState('');
 const [notes,setNotes]=useState('');
 const [search,setSearch]=useState('');
 const [selectedId,setSelectedId]=useState('');
 const [destinationType,setDestinationType]=useState<'warehouse'|'branch'>('branch');
 const [destinationId,setDestinationId]=useState('');
 const [saleId,setSaleId]=useState('');
 const [serviceEvents,setServiceEvents]=useState<ServiceEvent[]>([]);
 const [returnEvents,setReturnEvents]=useState<ReturnEvent[]>([]);
 const [returnReason,setReturnReason]=useState('');
 const [restockReturned,setRestockReturned]=useState(true);
 const [refundAmount,setRefundAmount]=useState('0');
 const [refundStatus,setRefundStatus]=useState('not_refunded');
 const [refundMethod,setRefundMethod]=useState('cash');
 const [issueCategory,setIssueCategory]=useState('Stitching / zip');
 const [serviceDescription,setServiceDescription]=useState('');
 const [serviceProvider,setServiceProvider]=useState('');
 const [repairCost,setRepairCost]=useState('0');
 const [warrantyUntil,setWarrantyUntil]=useState('');
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');

 const accessibleWarehouses=warehouses;
 const locations=locationType==='warehouse'?accessibleWarehouses:branches;
 const destinations=destinationType==='warehouse'?accessibleWarehouses:branches;
 const selected=units.find(u=>u.id===selectedId)||null;
 const selectedProduct=products.find(p=>p.id===selected?.product_id);
 const locationName=(u:BagUnit)=>u.location_type==='warehouse'?warehouses.find(w=>w.id===u.warehouse_id)?.warehouse_name||'Warehouse':branches.find(b=>b.id===u.branch_id)?.branch_name||'Shop';
 const filtered=useMemo(()=>units.filter(u=>{const p=products.find(x=>x.id===u.product_id);const term=search.toLowerCase();return !term||u.serial_code.toLowerCase().includes(term)||(p?.product_name||'').toLowerCase().includes(term)||(p?.sku||'').toLowerCase().includes(term);}),[units,products,search]);

 async function load(){
  setLoading(true);setError('');
  const [p,b,w,u,s]=await Promise.all([
   supabase.from('products').select('id,product_name,sku').eq('company_id',companyId).eq('is_active',true).order('product_name'),
   supabase.from('branches').select('id,branch_name').eq('company_id',companyId).eq('is_active',true).order('branch_name'),
   supabase.from('warehouses').select('id,warehouse_name,branch_id').eq('company_id',companyId).eq('is_active',true).order('warehouse_name'),
   supabase.from('bag_units').select('id,product_id,serial_code,location_type,warehouse_id,branch_id,status,sale_id,created_at').eq('company_id',companyId).order('created_at',{ascending:false}).limit(500),
   supabase.from('sales').select('id,bill_number,sale_date').eq('company_id',companyId).eq('branch_id',branchId).eq('status','completed').order('sale_date',{ascending:false}).limit(100)
  ]);
  const failed=[p,b,w,u,s].find(x=>x.error);
  if(failed?.error)setError(failed.error.message);
  setProducts(p.data||[]);setBranches(b.data||[]);setWarehouses(w.data||[]);setUnits((u.data||[]) as BagUnit[]);setSales(s.data||[]);
  if(w.data?.length){setLocationId(current=>current||w.data[0].id);}else{setLocationType('branch');setLocationId(branchId);}
  setDestinationId(current=>current||b.data?.find((x:Branch)=>x.id!==branchId)?.id||b.data?.[0]?.id||'');
  setProductId(current=>current||p.data?.[0]?.id||'');
  setSaleId(current=>current||s.data?.[0]?.id||'');
  setLoading(false);
 }
 useEffect(()=>{void load();},[companyId,branchId]);
 useEffect(()=>{let active=true;async function fetchEvents(){if(!selectedId){setServiceEvents([]);return;}const {data,error}=await supabase.from('bag_unit_service_events').select('id,event_type,issue_category,description,service_provider,repair_cost,warranty_until,event_date').eq('company_id',companyId).eq('bag_unit_id',selectedId).order('event_date',{ascending:false});if(active){if(error)setError(error.message);setServiceEvents((data||[]) as ServiceEvent[]);}}void fetchEvents();return()=>{active=false;};},[companyId,selectedId]);
 useEffect(()=>{let active=true;async function fetchReturns(){if(!selectedId){setReturnEvents([]);return;}const {data,error}=await supabase.from('bag_unit_returns').select('id,return_reason,item_condition,restocked,refund_amount,refund_status,created_at').eq('company_id',companyId).eq('bag_unit_id',selectedId).order('created_at',{ascending:false});if(active){if(error&& !/permission|policy/i.test(error.message))setError(error.message);setReturnEvents((data||[]) as ReturnEvent[]);}}void fetchReturns();return()=>{active=false;};},[companyId,selectedId]);
 async function processReturn(){
  if(!selected||!selected.sale_id)return;setSaving(true);setError('');setMessage('');
  try{const amount=Number(refundAmount||0);const status=amount<=0?'not_refunded':refundStatus;
   const {data,error}=await supabase.rpc('pos_return_bag_unit',{p_company_id:companyId,p_unit_id:selected.id,p_sale_id:selected.sale_id,p_return_reason:returnReason,p_restock:restockReturned,p_refund_amount:amount,p_refund_status:status,p_refund_method:refundMethod});
   if(error)throw error;
   setMessage('Return saved for '+selected.serial_code+'. '+(data.restocked?'Returned to sellable stock.':'Recorded as damaged and excluded from sellable stock.'));
   setReturnReason('');setRefundAmount('0');await load();
   const {data:history}=await supabase.from('bag_unit_returns').select('id,return_reason,item_condition,restocked,refund_amount,refund_status,created_at').eq('company_id',companyId).eq('bag_unit_id',selected.id).order('created_at',{ascending:false});setReturnEvents((history||[]) as ReturnEvent[]);
  }catch(e){setError(e instanceof Error?e.message:'Could not process customer return.');}finally{setSaving(false);}
 }

 async function completePendingRefund(returnId:string){
  if(!canProcessReturns)return;setSaving(true);setError('');setMessage('');
  try{
   const {data,error}=await supabase.rpc('pos_complete_bag_return_refund',{p_company_id:companyId,p_return_id:returnId,p_payment_method:refundMethod,p_reference_number:null});
   if(error)throw error;
   setMessage('Refund paid and recorded in shop payments: '+Number(data.amount||0).toLocaleString()+'.');
   const {data:history,error:historyError}=await supabase.from('bag_unit_returns').select('id,return_reason,item_condition,restocked,refund_amount,refund_status,created_at').eq('company_id',companyId).eq('bag_unit_id',selectedId).order('created_at',{ascending:false});
   if(historyError)throw historyError;setReturnEvents((history||[]) as ReturnEvent[]);
  }catch(e){setError(e instanceof Error?e.message:'Could not complete refund.');}finally{setSaving(false);}
 }

 async function recordService(eventType:'damage_reported'|'repair_started'|'repair_completed'|'write_off'){
  if(!selected)return;setSaving(true);setError('');setMessage('');
  try{const {data,error}=await supabase.rpc('pos_record_bag_service_event',{p_company_id:companyId,p_unit_id:selected.id,p_event_type:eventType,p_issue_category:issueCategory||null,p_description:serviceDescription||null,p_service_provider:serviceProvider||null,p_repair_cost:eventType==='repair_completed'?Number(repairCost||0):0,p_warranty_until:warrantyUntil||null});if(error)throw error;setMessage('Service record saved. '+selected.serial_code+' status: '+data.new_status+'.');setServiceDescription('');await load();const {data:history}=await supabase.from('bag_unit_service_events').select('id,event_type,issue_category,description,service_provider,repair_cost,warranty_until,event_date').eq('company_id',companyId).eq('bag_unit_id',selected.id).order('event_date',{ascending:false});setServiceEvents((history||[]) as ServiceEvent[]);}catch(e){setError(e instanceof Error?e.message:'Could not save service record.');}finally{setSaving(false);}
 }


 async function register(){
  setSaving(true);setError('');setMessage('');
  try{
   const codes=serialText.split(/[\r\n,;\t]+/).map(x=>x.trim()).filter(Boolean);
   if(!productId||!locationId||!codes.length)throw new Error('Choose a product and location, then scan or paste serial numbers.');
   const {data,error:rpcError}=await supabase.rpc('pos_register_bag_units',{p_company_id:companyId,p_product_id:productId,p_location_type:locationType,p_location_id:locationId,p_serial_codes:codes,p_notes:notes||null});
   if(rpcError)throw rpcError;
   setMessage((data?.registered||codes.length)+' bag serial(s) registered. Stock quantity was not changed; these serials are linked to existing stock.');
   setSerialText('');setNotes('');await load();
  }catch(e){setError(e instanceof Error?e.message:'Could not register serials.');}
  finally{setSaving(false);}
 }
 async function transfer(){
  if(!selected) return;
  setSaving(true);setError('');setMessage('');
  try{
   const {error:rpcError}=await supabase.rpc('pos_transfer_bag_unit',{p_company_id:companyId,p_unit_id:selected.id,p_destination_type:destinationType,p_destination_id:destinationId,p_notes:notes||'Individual bag barcode transfer'});
   if(rpcError)throw rpcError;
   setMessage('Bag '+selected.serial_code+' transferred. The matching stock quantity and movement history were updated.');
   setSelectedId('');setNotes('');await load();
  }catch(e){setError(e instanceof Error?e.message:'Could not transfer this bag.');}
  finally{setSaving(false);}
 }
 async function markSold(){
  if(!selected||!saleId)return;
  setSaving(true);setError('');setMessage('');
  try{
   const {error:rpcError}=await supabase.rpc('pos_mark_bag_unit_sold',{p_company_id:companyId,p_unit_id:selected.id,p_sale_id:saleId});
   if(rpcError)throw rpcError;
   setMessage('Serial '+selected.serial_code+' linked to the selected completed bill.');
   setSelectedId('');await load();
  }catch(e){setError(e instanceof Error?e.message:'Could not link serial to sale.');}
  finally{setSaving(false);}
 }
 function printSelected(){
  if(!selected)return;
  const product=selectedProduct?.product_name||'LADYBUG Bag';
  const w=window.open('','_blank','width=520,height=420');
  if(!w){setError('Allow pop-ups to print barcode labels.');return;}
  w.document.write('<html><head><title>Bag barcode label</title><style>body{font-family:Arial;padding:24px}.label{border:1px dashed #888;padding:18px;width:280px;text-align:center}svg{width:100%;height:55px}strong{display:block;margin:6px}</style></head><body><div class="label"><strong>'+product.replace(/[<>&"]/g,'')+'</strong><div id="barcode"></div><strong>'+selected.serial_code.replace(/[<>&"]/g,'')+'</strong></div></body></html>');
  const svg=document.querySelector('#bag-barcode-print svg');
  if(svg){const target=w.document.getElementById('barcode');if(target)target.innerHTML=svg.outerHTML;}
  w.document.close();w.focus();w.print();
 }
 const totalInStock=units.filter(u=>u.status==='in_stock'||u.status==='returned').length;
 const sold=units.filter(u=>u.status==='sold').length;
 const damaged=units.filter(u=>u.status==='damaged').length;

 return <div style={{display:'grid',gap:16,color:'#e8f5ed'}}>
  <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap',alignItems:'center'}}>
   <div><h2 style={{margin:'0 0 5px'}}>Individual Bag Barcodes</h2><div style={{color:'#a9c7b5',fontSize:13}}>Track each physical bag across the warehouse and both shops.</div></div>
   <button style={{...button,background:'#244b36'}} onClick={()=>void load()}>Refresh</button>
  </div>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(145px,1fr))',gap:10}}>
   {[['Registered in stock',totalInStock],['Sold',sold],['Damaged',damaged],['In repair',units.filter(u=>u.status==='in_repair').length],['Written off',units.filter(u=>u.status==='write_off').length]].map(([label,value])=><div key={String(label)} style={base}><div style={{fontSize:12,color:'#a9c7b5'}}>{label}</div><div style={{fontSize:26,fontWeight:800,marginTop:4}}>{value}</div></div>)}
  </div>
  {error&&<div style={{...base,borderColor:'#8f3e3e',color:'#ffb7b7'}}>{error}</div>}
  {message&&<div style={{...base,borderColor:'#28764a',color:'#9ef0b9'}}>{message}</div>}
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(290px,1fr))',gap:14}}>
   <section style={base}>
    <h3 style={{marginTop:0}}>Register existing bags</h3>
    <p style={{fontSize:12,color:'#a9c7b5'}}>Register individual serial numbers against stock already received. This does not add stock again.</p>
    <label style={{display:'block',fontSize:12,marginBottom:5}}>Product</label>
    <select value={productId} onChange={e=>setProductId(e.target.value)} style={field}><option value="">Choose product</option>{products.map(p=><option key={p.id} value={p.id}>{p.product_name}{p.sku?' · '+p.sku:''}</option>)}</select>
    <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginTop:10}}>
     <div><label style={{fontSize:12}}>Location type</label><select style={field} value={locationType} onChange={e=>{const t=e.target.value as 'warehouse'|'branch';setLocationType(t);setLocationId(t==='warehouse'?warehouses[0]?.id||'':branchId);}}><option value="warehouse">Warehouse</option><option value="branch">Shop</option></select></div>
     <div><label style={{fontSize:12}}>Location</label><select style={field} value={locationId} onChange={e=>setLocationId(e.target.value)}>{locations.map((l:any)=><option key={l.id} value={l.id}>{l.warehouse_name||l.branch_name}</option>)}</select></div>
    </div>
    <label style={{display:'block',fontSize:12,margin:'10px 0 5px'}}>Scan serials (one per line)</label>
    <textarea value={serialText} onChange={e=>setSerialText(e.target.value)} rows={5} placeholder={'LB-000001\nLB-000002\nLB-000003'} style={{...field,resize:'vertical'}}/>
    <label style={{display:'block',fontSize:12,margin:'10px 0 5px'}}>Note (optional)</label>
    <input value={notes} onChange={e=>setNotes(e.target.value)} style={field} placeholder="Shipment or batch reference"/>
    <button disabled={saving||!serialText.trim()} onClick={()=>void register()} style={{...button,width:'100%',marginTop:12}}>{saving?'Saving…':'Register scanned bags'}</button>
   </section>
   <section style={base}>
    <h3 style={{marginTop:0}}>Move or sell a bag</h3>
    <p style={{fontSize:12,color:'#a9c7b5'}}>Select a registered bag. Transfers also update the normal stock ledger.</p>
    <label style={{display:'block',fontSize:12,marginBottom:5}}>Selected bag</label>
    <select value={selectedId} onChange={e=>setSelectedId(e.target.value)} style={field}><option value="">Choose scanned bag</option>{units.map(u=><option key={u.id} value={u.id}>{u.serial_code} · {products.find(p=>p.id===u.product_id)?.product_name||'Bag'} · {locationName(u)}</option>)}</select>
    {selected&&<div id="bag-barcode-print" style={{background:'#fff',padding:10,borderRadius:8,marginTop:10,color:'#111'}}><Barcode value={selected.serial_code}/><div style={{fontSize:12,textAlign:'center',color:'#111'}}>{selectedProduct?.product_name} · {selected.serial_code}</div><button onClick={printSelected} style={{...button,marginTop:8}}>Print barcode label</button></div>}
    <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginTop:12}}>
     <div><label style={{fontSize:12}}>Destination type</label><select style={field} value={destinationType} onChange={e=>{const t=e.target.value as 'warehouse'|'branch';setDestinationType(t);setDestinationId(t==='warehouse'?warehouses[0]?.id||'':branches.find(b=>b.id!==branchId)?.id||branchId);}}><option value="branch">Shop</option><option value="warehouse">Warehouse</option></select></div>
     <div><label style={{fontSize:12}}>Destination</label><select style={field} value={destinationId} onChange={e=>setDestinationId(e.target.value)}>{destinations.map((l:any)=><option key={l.id} value={l.id}>{l.warehouse_name||l.branch_name}</option>)}</select></div>
    </div>
    <button disabled={saving||!selected||!destinationId||!['in_stock','returned'].includes(selected.status)} onClick={()=>void transfer()} style={{...button,width:'100%',marginTop:10}}>Transfer this bag</button>
    <div style={{borderTop:'1px solid #315641',marginTop:14,paddingTop:12}}>
     <label style={{display:'block',fontSize:12,marginBottom:5}}>Link sold bag to completed bill</label>
     <select value={saleId} onChange={e=>setSaleId(e.target.value)} style={field}><option value="">Choose completed bill</option>{sales.map(s=><option key={s.id} value={s.id}>{s.bill_number} · {new Date(s.sale_date).toLocaleDateString()}</option>)}</select>
     <button disabled={saving||!selected||!saleId||!['in_stock','returned'].includes(selected.status)} onClick={()=>void markSold()} style={{...button,width:'100%',marginTop:8,background:'#7b5b20'}}>Link serial to bill as sold</button>
    </div>
   </section>
  </div>
  {selected&&selected.status==='sold'&&canProcessReturns&&<section style={base}>
   <h3 style={{marginTop:0}}>Customer return — {selected.serial_code}</h3>
   <p style={{fontSize:12,color:'#a9c7b5'}}>This bag is linked to its original bill. Processing a return updates the shop stock, return history and refund ledger together.</p>
   <label style={{display:'block',fontSize:12}}>Return reason</label>
   <textarea rows={2} value={returnReason} onChange={e=>setReturnReason(e.target.value)} style={{...field,marginTop:5}} placeholder="Why is the customer returning this bag?"/>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:8,marginTop:9}}>
    <div><label style={{fontSize:12}}>Bag condition</label><select value={restockReturned?'resellable':'damaged'} onChange={e=>setRestockReturned(e.target.value==='resellable')} style={field}><option value="resellable">Good — return to shop stock</option><option value="damaged">Damaged — send for repair</option></select></div>
    <div><label style={{fontSize:12}}>Refund amount</label><input type="number" min="0" step="0.01" value={refundAmount} onChange={e=>setRefundAmount(e.target.value)} style={field}/></div>
    <div><label style={{fontSize:12}}>Refund status</label><select value={refundStatus} onChange={e=>setRefundStatus(e.target.value)} style={field}><option value="not_refunded">Not refunded</option><option value="pending">Refund pending</option><option value="refunded">Refund paid now</option></select></div>
    <div><label style={{fontSize:12}}>Refund method</label><select value={refundMethod} onChange={e=>setRefundMethod(e.target.value)} style={field}>{['cash','bank','card','wallet','cheque','other'].map(x=><option key={x} value={x}>{x}</option>)}</select></div>
   </div>
   <button disabled={saving||!returnReason.trim()||Number(refundAmount||0)<0} onClick={()=>void processReturn()} style={{...button,marginTop:10,background:'#9a6424'}}>{saving?'Saving return…':'Confirm customer return'}</button>
  </section>}
  {selected&&returnEvents.length>0&&<section style={base}>
   <h3 style={{marginTop:0}}>Return history — {selected.serial_code}</h3>
   {returnEvents.map(ev=><div key={ev.id} style={{padding:'8px 0',borderTop:'1px solid #315641',fontSize:12}}><b>{ev.item_condition==='resellable'?'Restocked':'Damaged return'}</b> · {new Date(ev.created_at).toLocaleString()}<div>{ev.return_reason} · Refund {Number(ev.refund_amount).toLocaleString()} · {ev.refund_status.replace(/_/g,' ')}</div>{canProcessReturns&&ev.refund_status==='pending'&&Number(ev.refund_amount)>0?<button disabled={saving} onClick={()=>void completePendingRefund(ev.id)} style={{...button,marginTop:6,background:'#187a48'}}>Mark refund paid ({refundMethod})</button>:null}</div>)}
  </section>}
  {selected&&<section style={base}>
   <h3 style={{marginTop:0}}>Damage, repair & warranty — {selected.serial_code}</h3>
   <p style={{fontSize:12,color:'#a9c7b5'}}>Every action is recorded. Damage removes the bag from sellable stock; completing a repair adds it back. Write-offs remain excluded from stock.</p>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:8}}>
    <div><label style={{fontSize:12}}>Issue type</label><select value={issueCategory} onChange={e=>setIssueCategory(e.target.value)} style={field}>{['Stitching / zip','Handle / strap','Fabric / material','Color / finish','Customer return','Other'].map(x=><option key={x}>{x}</option>)}</select></div>
    <div><label style={{fontSize:12}}>Repair cost</label><input type="number" min="0" step="0.01" value={repairCost} onChange={e=>setRepairCost(e.target.value)} style={field}/></div>
    <div><label style={{fontSize:12}}>Repair shop / provider</label><input value={serviceProvider} onChange={e=>setServiceProvider(e.target.value)} style={field} placeholder="Repair provider"/></div>
    <div><label style={{fontSize:12}}>Warranty until</label><input type="date" value={warrantyUntil} onChange={e=>setWarrantyUntil(e.target.value)} style={field}/></div>
   </div>
   <label style={{display:'block',fontSize:12,marginTop:9}}>Issue / repair notes</label><textarea rows={2} value={serviceDescription} onChange={e=>setServiceDescription(e.target.value)} style={{...field,marginTop:5}} placeholder="Describe damage, repair or warranty details"/>
   <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}>
    {selected.status==='in_stock'||selected.status==='returned'?<button disabled={saving} style={{...button,background:'#9a6424'}} onClick={()=>void recordService('damage_reported')}>Report damaged</button>:null}
    {selected.status==='damaged'?<button disabled={saving} style={button} onClick={()=>void recordService('repair_started')}>Send for repair</button>:null}
    {selected.status==='in_repair'?<button disabled={saving} style={button} onClick={()=>void recordService('repair_completed')}>Repair completed</button>:null}
    {['damaged','in_repair'].includes(selected.status)?<button disabled={saving} style={{...button,background:'#8b3333'}} onClick={()=>void recordService('write_off')}>Write off bag</button>:null}
   </div>
   <h4>Service history</h4>
   {serviceEvents.length===0?<p style={{fontSize:12,color:'#a9c7b5'}}>No service events recorded for this bag.</p>:serviceEvents.map(ev=><div key={ev.id} style={{padding:'9px 0',borderTop:'1px solid #315641',fontSize:12}}><b>{ev.event_type.replace(/_/g,' ').toUpperCase()}</b> · {new Date(ev.event_date).toLocaleString()}<div>{ev.issue_category||''}{ev.service_provider?' · '+ev.service_provider:''}{ev.repair_cost?' · Cost '+Number(ev.repair_cost).toLocaleString():''}{ev.warranty_until?' · Warranty to '+ev.warranty_until:''}</div>{ev.description&&<div style={{color:'#a9c7b5'}}>{ev.description}</div>}</div>)}
  </section>}
  <section style={base}>
   <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap',alignItems:'center'}}><h3 style={{margin:0}}>Bag serial register</h3><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search serial / product / SKU" style={{...field,maxWidth:300}}/></div>
   {loading?<p>Loading bag register…</p>:<div style={{overflowX:'auto',marginTop:10}}><table style={{width:'100%',borderCollapse:'collapse',minWidth:650}}><thead><tr>{['Serial','Product','Current location','Status','Registered'].map(x=><th key={x} style={{textAlign:'left',padding:9,borderBottom:'1px solid #315641',fontSize:12}}>{x}</th>)}</tr></thead><tbody>{filtered.map(u=><tr key={u.id} onClick={()=>setSelectedId(u.id)} style={{cursor:'pointer',background:selectedId===u.id?'#153a27':'transparent'}}><td style={{padding:9,borderBottom:'1px solid #21402e',fontWeight:700}}>{u.serial_code}</td><td style={{padding:9,borderBottom:'1px solid #21402e'}}>{products.find(p=>p.id===u.product_id)?.product_name||'—'}</td><td style={{padding:9,borderBottom:'1px solid #21402e'}}>{locationName(u)}</td><td style={{padding:9,borderBottom:'1px solid #21402e'}}>{u.status}</td><td style={{padding:9,borderBottom:'1px solid #21402e'}}>{new Date(u.created_at).toLocaleDateString()}</td></tr>)}</tbody></table>{filtered.length===0&&<p style={{color:'#a9c7b5'}}>No bag serials found.</p>}</div>}
  </section>
 </div>;
}
