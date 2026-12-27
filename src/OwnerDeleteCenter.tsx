import { useEffect, useState } from 'react';
import { supabase } from './supabase';

type Row = { id: string; label: string; detail: string; active: boolean; kind: 'product'|'shop'|'warehouse'; locked?: boolean };

export default function OwnerDeleteCenter({ companyId }: { companyId: string }) {
  const [rows,setRows]=useState<Row[]>([]);
  const [showDeleted,setShowDeleted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');

  async function load(){
    setError('');
    const [p,b,w]=await Promise.all([
      supabase.from('products').select('id,product_name,sku,is_active').eq('company_id',companyId).order('product_name'),
      supabase.from('branches').select('id,branch_name,branch_code,is_active,is_head_office').eq('company_id',companyId).eq('is_head_office',false).order('branch_name'),
      supabase.from('warehouses').select('id,warehouse_name,warehouse_code,is_active,is_default').eq('company_id',companyId).order('warehouse_name')
    ]);
    const failed=[p,b,w].find(x=>x.error); if(failed?.error){setError(failed.error.message);return;}
    setRows([
      ...(p.data||[]).map((x:any)=>({id:x.id,label:x.product_name,detail:'Product'+(x.sku?' · '+x.sku:''),active:x.is_active,kind:'product' as const})),
      ...(b.data||[]).map((x:any)=>({id:x.id,label:x.branch_name,detail:'Shop · '+(x.branch_code||'Location'),active:x.is_active,kind:'shop' as const})),
      ...(w.data||[]).map((x:any)=>({id:x.id,label:x.warehouse_name,detail:'Warehouse · '+(x.warehouse_code||'Location'),active:x.is_active,kind:'warehouse' as const,locked:x.is_default}))
    ]);
  }
  useEffect(()=>{void load();},[companyId]);
  async function change(row:Row){
    if(row.locked){setError('The default warehouse cannot be deleted.');return;}
    const action=row.active?'delete':'restore';
    if(!window.confirm((action==='delete'?'Delete ':'Restore ')+row.label+'? '+(action==='delete'?'It will disappear from active lists. Historical records will be kept.':'')))return;
    setBusy(true);setError('');setMessage('');
    const table=row.kind==='product'?'products':row.kind==='shop'?'branches':'warehouses';
    const {error:e}=await supabase.from(table).update({is_active:!row.active}).eq('id',row.id).eq('company_id',companyId);
    setBusy(false);
    if(e){setError(e.message);return;}
    setMessage(row.active?'Deleted. Historical sales and purchase records are preserved.':'Restored successfully.');
    await load();
  }
  async function permanentlyDeleteProduct(row: Row) {
    if (row.kind !== 'product') return;
    if (!window.confirm('PERMANENTLY DELETE ' + row.label + '? This cannot be undone. If it has sales, purchase, barcode or stock history, the system will block deletion.')) return;
    setBusy(true); setError(''); setMessage('');
    const { data, error: rpcError } = await supabase.rpc('pos_owner_permanently_delete_product', { p_company_id: companyId, p_product_id: row.id });
    setBusy(false);
    if (rpcError) { setError(rpcError.message); return; }
    setMessage('Permanently deleted: ' + (data?.product_name || row.label));
    await load();
  }
  const visible=rows.filter(x=>showDeleted?!x.active:x.active);
  return <div style={{display:'grid',gap:16,color:'var(--drg-text,#e8f3ed)'}}>
    <header><div style={{fontSize:11,fontWeight:800,letterSpacing:1.5,color:'#16a36a'}}>OWNER ONLY · DATA CONTROL</div><h2 style={{margin:'5px 0'}}>Deleted Items</h2><p style={{opacity:.75}}>Delete shops, warehouses and products. Deleted products leave the active catalogue. Restore them here or permanently delete products that have no linked history.</p></header>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <button onClick={()=>setShowDeleted(false)} style={{padding:'10px 14px',borderRadius:9,border:0,background:!showDeleted?'#147a4c':'var(--card,#fff)',color:!showDeleted?'white':'var(--drg-text,#222)'}}>Active items ({rows.filter(x=>x.active).length})</button>
      <button onClick={()=>setShowDeleted(true)} style={{padding:'10px 14px',borderRadius:9,border:0,background:showDeleted?'#147a4c':'var(--card,#fff)',color:showDeleted?'white':'var(--drg-text,#222)'}}>Deleted items ({rows.filter(x=>!x.active).length})</button>
      <button onClick={()=>void load()} style={{padding:'10px 14px',borderRadius:9}}>Refresh</button>
    </div>
    {error&&<p role="alert" style={{color:'#ef7777'}}>{error}</p>}{message&&<p role="status" style={{color:'#16a36a'}}>{message}</p>}
    <section style={{display:'grid',gap:10}}>
      {visible.map(row=><article key={row.kind+row.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',padding:15,border:'1px solid var(--drg-border,rgba(128,145,160,.25))',borderRadius:12,background:'var(--drg-card,transparent)'}}>
        <div><strong>{row.label}</strong><div style={{fontSize:12,opacity:.7,marginTop:4}}>{row.detail}</div></div>
        <button disabled={busy||row.locked} onClick={()=>void change(row)} style={{border:0,borderRadius:9,padding:'9px 14px',fontWeight:800,color:'white',background:row.active?'#b42318':'#16834a',opacity:row.locked ? 0.5 : 1}}>{row.active?'Delete':'Restore'}</button>
        {showDeleted && row.kind === 'product' && <button disabled={busy} onClick={()=>void permanentlyDeleteProduct(row)} style={{border:0,borderRadius:9,padding:'9px 14px',fontWeight:800,color:'white',background:'#7f1d1d'}}>Permanently delete</button>}
      </article>)}
      {!visible.length&&<p>{showDeleted?'No deleted items.':'No active products, shops or warehouses.'}</p>}
    </section>
    <p style={{fontSize:12,opacity:.65}}>Permanent deletion is available for products only when no sales, purchase, barcode or stock history depends on them. Linked history is protected.</p>
  </div>;
}
