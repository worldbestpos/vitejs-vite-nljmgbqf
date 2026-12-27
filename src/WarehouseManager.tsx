import { useEffect, useMemo, useState, type FormEvent, type CSSProperties, type ReactNode } from 'react';
import { supabase } from './supabase';

type Product = { id: string; product_name: string; sku: string | null; barcode: string | null; purchase_price: number };
type BatchRow = { product_id: string; product_label: string; quantity: number; goods_cost_foreign: number; serial_codes: string[]; line: number; error?: string };
type Warehouse = { id: string; warehouse_name: string; branch_id: string };
type Branch = { id: string; branch_name: string };
type Stock = { id: string; warehouse_id: string; product_id: string; quantity_on_hand: number; quantity_reserved: number; average_cost: number };
type ProductColor = { id: string; product_id: string; color_name: string; color_hex: string };
type TransferRow = {id:string;product_id:string;movement_type:string;quantity_delta:number;unit_cost:number;notes:string|null;created_at:string;location:string};
type Receipt = { id: string; product_id: string; warehouse_id: string; supplier_name: string | null; origin_country: string; invoice_reference: string | null; quantity: number; total_landed_cost: number; landed_unit_cost: number; purchase_currency:string; exchange_rate:number; goods_cost_foreign:number; received_at: string };

type Props = { companyId: string; branchId: string; currency: string; canManage?: boolean };

function readCsvRows(source: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < source.length; i++) { const ch = source[i];
    if (ch === '"' && quoted && source[i + 1] === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) { if (ch === '\r' && source[i + 1] === '\n') i++; row.push(cell.trim()); cell = ''; if (row.some(v => v)) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell.trim()); if (row.some(v => v)) rows.push(row); return rows;
}

const initialCosts = { goods: '0', freight: '0', customs: '0', clearance: '0', transport: '0', other: '0' };

export default function WarehouseManager({ companyId, branchId, currency, canManage = false }: Props) {
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [stock, setStock] = useState<Stock[]>([]);
  const [productColors, setProductColors] = useState<ProductColor[]>([]);
  const [transferColorId, setTransferColorId] = useState('');
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [supplier, setSupplier] = useState('');
  const [origin, setOrigin] = useState('China');
  const [invoice, setInvoice] = useState('');
  const [costs, setCosts] = useState(initialCosts);
  const [purchaseCurrency, setPurchaseCurrency] = useState('CNY');
  const [exchangeRate, setExchangeRate] = useState('0');
  const [notes, setNotes] = useState('');
  const [destination, setDestination] = useState(branchId);
  const [sourceBranch, setSourceBranch] = useState('');
  const [transferMode, setTransferMode] = useState<'warehouse-to-shop' | 'shop-to-warehouse' | 'shop-to-shop'>('warehouse-to-shop');
  const [transferProduct, setTransferProduct] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [tab, setTab] = useState<'receive' | 'batch' | 'transfer' | 'stock' | 'history'>('receive');
  const [batchRows, setBatchRows] = useState<BatchRow[]>([]);
  const [batchFileName, setBatchFileName] = useState('');
  const [batchSupplier, setBatchSupplier] = useState('');
  const [batchInvoice, setBatchInvoice] = useState('');
  const [batchOrigin, setBatchOrigin] = useState('China');
  const [batchNotes, setBatchNotes] = useState('');
  const [batchCosts, setBatchCosts] = useState({freight:'0',customs:'0',clearance:'0',transport:'0',other:'0'});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const shopBranches = branches;
  const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'NPR', maximumFractionDigits: 2 }).format(Number(n || 0));
  const totalCost = useMemo(() => Math.max(0,Number(costs.goods)||0)*Math.max(0,Number(exchangeRate)||0)+Object.entries(costs).filter(([key])=>key!=='goods').reduce((sum,[,v])=>sum+Math.max(0,Number(v)||0),0), [costs,exchangeRate]);
  const unitCost = Number(quantity) > 0 ? totalCost / Number(quantity) : 0;

  async function load() {
    setLoading(true); setError('');
    const [p, w, b, s, r, colors, warehouseMoves, shopMoves] = await Promise.all([
      supabase.from('products').select('id,product_name,sku,barcode,purchase_price').eq('company_id', companyId).eq('is_active', true).order('product_name'),
      supabase.from('warehouses').select('id,warehouse_name,branch_id').eq('company_id', companyId).eq('is_active', true).order('warehouse_name'),
      supabase.from('branches').select('id,branch_name').eq('company_id', companyId).eq('is_active', true).order('branch_name'),
      supabase.from('warehouse_inventory').select('id,warehouse_id,product_id,quantity_on_hand,quantity_reserved,average_cost').eq('company_id', companyId),
      supabase.from('warehouse_receipts').select('id,product_id,warehouse_id,supplier_name,origin_country,invoice_reference,quantity,total_landed_cost,landed_unit_cost,purchase_currency,exchange_rate,goods_cost_foreign,received_at').eq('company_id', companyId).order('received_at', { ascending: false }).limit(100),
      supabase.from('product_color_options').select('id,product_id,color_name,color_hex').eq('company_id',companyId),
      supabase.from('warehouse_inventory_movements').select('id,warehouse_id,product_id,movement_type,quantity_delta,unit_cost,notes,created_at').eq('company_id',companyId).order('created_at',{ascending:false}).limit(200),
      supabase.from('stock_movements').select('id,branch_id,product_id,movement_type,quantity_delta,unit_cost,notes,created_at').eq('company_id',companyId).in('movement_type',['transfer_in','transfer_out']).order('created_at',{ascending:false}).limit(200),
    ]);
    const failed = [p,w,b,s,r,colors,warehouseMoves,shopMoves].find(x => x.error);
    if (failed?.error) setError(failed.error.message);
    setProducts((p.data || []) as Product[]);
    setWarehouses((w.data || []) as Warehouse[]);
    setBranches((b.data || []) as Branch[]);
    const centralBranchId = (w.data || []).find((item: Warehouse) => item.id === (warehouseId || w.data?.[0]?.id))?.branch_id || branchId;
    const availableShops = (b.data || []) as Branch[];
    setDestination(current => current && current !== centralBranchId ? current : availableShops[0]?.id || '');
    setSourceBranch(current => current && current !== centralBranchId ? current : availableShops[0]?.id || '');
    setStock((s.data || []) as Stock[]);
    setProductColors((colors.data || []) as ProductColor[]);
    setReceipts((r.data || []) as Receipt[]);
    const warehouseNames=new Map((w.data||[]).map((x:any)=>[x.id,x.warehouse_name]));
    const branchNames=new Map((b.data||[]).map((x:any)=>[x.id,x.branch_name]));
    const transferRows:TransferRow[]=[
      ...(warehouseMoves.data||[]).filter((x:any)=>String(x.movement_type||'').startsWith('transfer_')).map((x:any)=>({...x,location:'Warehouse: '+(warehouseNames.get(x.warehouse_id)||'Unknown')})),
      ...(shopMoves.data||[]).map((x:any)=>({...x,location:'Shop: '+(branchNames.get(x.branch_id)||'Unknown')}))
    ].sort((a:any,b:any)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
    setTransfers(transferRows);
    setWarehouseId(current => current || w.data?.[0]?.id || '');
    setLoading(false);
  }

  useEffect(() => { void load(); }, [companyId]);

  async function deleteWarehouse(warehouse:Warehouse){if(!canManage)return;if(!window.confirm('Delete warehouse '+warehouse.warehouse_name+'? Active warehouse lists will hide it; import and stock history are preserved.'))return;setSaving(true);setError('');setNotice('');const {error:e}=await supabase.from('warehouses').update({is_active:false}).eq('id',warehouse.id).eq('company_id',companyId);setSaving(false);if(e){setError(e.message);return;}setNotice(warehouse.warehouse_name+' deleted. Historical records were preserved.');if(warehouseId===warehouse.id)setWarehouseId('');await load();}
  async function receive(e: FormEvent) {
    e.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      if (!warehouseId || !productId || Number(quantity) <= 0) throw new Error('Choose a warehouse, product and quantity greater than zero.');
      if (Number(exchangeRate) <= 0) throw new Error('Enter a valid exchange rate for the purchase currency.');
      const { data, error: rpcError } = await supabase.rpc('pos_receive_warehouse_stock_fx', {
        p_company_id: companyId, p_warehouse_id: warehouseId, p_product_id: productId,
        p_quantity: Number(quantity), p_supplier_name: supplier || null, p_origin_country: origin,
        p_invoice_reference: invoice || null, p_goods_cost_foreign: Number(costs.goods) || 0,
        p_purchase_currency: purchaseCurrency, p_exchange_rate: Number(exchangeRate),
        p_freight_cost: Number(costs.freight) || 0, p_customs_cost: Number(costs.customs) || 0,
        p_clearance_cost: Number(costs.clearance) || 0, p_local_transport_cost: Number(costs.transport) || 0,
        p_other_cost: Number(costs.other) || 0, p_received_at: new Date().toISOString(), p_notes: notes || null,
      });
      if (rpcError) throw rpcError;
      setNotice('Import received. Warehouse stock and weighted landed cost updated. Unit cost: ' + money(Number(data?.landed_unit_cost || 0)));
      setQuantity('1'); setSupplier(''); setInvoice(''); setCosts(initialCosts); setPurchaseCurrency('CNY'); setExchangeRate('0'); setNotes('');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not receive import.'); }
    finally { setSaving(false); }
  }


  async function loadBatchCsv(file?: File) {
    if (!file) return;
    setError(''); setNotice('');
    if (!file.name.toLowerCase().endsWith('.csv')) { setError('Choose a CSV file.'); return; }
    try {
      const data = readCsvRows(await file.text());
      if (data.length < 2) throw new Error('CSV needs a header and at least one product row.');
      const headers = data[0].map(v => v.toLowerCase().replace(/[\s-]+/g,'_'));
      const find = (names:string[]) => headers.findIndex(h=>names.includes(h));
      const skuIndex=find(['sku','product_sku','barcode','product_barcode']);
      const qtyIndex=find(['quantity','qty']);
      const goodsIndex=find(['goods_cost_foreign','goods_cost','purchase_cost']);
      const serialIndex=find(['serial_codes','bag_serials','unit_barcodes']);
      if (skuIndex<0 || qtyIndex<0 || goodsIndex<0) throw new Error('Required columns: sku, quantity, goods_cost_foreign. Optional: serial_codes (separate each bag barcode with |).');
      const rows:BatchRow[] = data.slice(1).map((r,i)=>{
        const code=(r[skuIndex]||'').trim();
        const product=products.find(p=>(p.sku||'').toLowerCase()===code.toLowerCase() || (p.barcode||'').toLowerCase()===code.toLowerCase());
        const qty=Number(r[qtyIndex]); const goods=Number(r[goodsIndex]);
        const serial_codes=serialIndex<0?[]:(r[serialIndex]||'').split('|').map(v=>v.trim().toUpperCase()).filter(Boolean);
        const serialError=serial_codes.length&&(!Number.isInteger(qty)||serial_codes.length!==qty)?'Serial count must exactly match whole-number quantity':serial_codes.some(v=>v.length>100||!/^[A-Z0-9 .$/+%-]+$/.test(v))?'A serial contains unsupported characters or exceeds 100 characters':new Set(serial_codes).size!==serial_codes.length?'Duplicate serials in this row':undefined;
        return {product_id:product?.id||'',product_label:product?.product_name||code,quantity:qty,goods_cost_foreign:goods,serial_codes,line:i+2,error:!product?'SKU/barcode not found':!Number.isFinite(qty)||qty<=0?'Quantity must be greater than zero':!Number.isFinite(goods)||goods<0?'Goods cost must be zero or more':serialError};
      });
      const seen=new Set<string>();const seenSerials=new Set<string>();
      for(const r of rows){if(!r.error&&seen.has(r.product_id))r.error='Duplicate product row; combine its quantity and cost.';seen.add(r.product_id);for(const serial of r.serial_codes){if(seenSerials.has(serial))r.error='Serial barcode is duplicated in this shipment.';seenSerials.add(serial);}}
      setBatchRows(rows);setBatchFileName(file.name);
    } catch(err) { setBatchRows([]); setError(err instanceof Error?err.message:'Could not read this CSV.'); }
  }

  async function receiveBatch(e:FormEvent) {
    e.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const valid=batchRows.filter(r=>!r.error);
      if(!warehouseId||!valid.length)throw new Error('Choose a warehouse and upload at least one valid product row.');
      if(Number(exchangeRate)<=0)throw new Error('Enter a valid exchange rate.');
      const args={
        p_company_id:companyId,p_warehouse_id:warehouseId,
        p_rows:valid.map(r=>({product_id:r.product_id,quantity:r.quantity,goods_cost_foreign:r.goods_cost_foreign,serial_codes:r.serial_codes})),
        p_supplier_name:batchSupplier||null,p_origin_country:batchOrigin,p_invoice_reference:batchInvoice||null,
        p_purchase_currency:purchaseCurrency,p_exchange_rate:Number(exchangeRate),
        p_freight_cost:Number(batchCosts.freight)||0,p_customs_cost:Number(batchCosts.customs)||0,
        p_clearance_cost:Number(batchCosts.clearance)||0,p_local_transport_cost:Number(batchCosts.transport)||0,
        p_other_cost:Number(batchCosts.other)||0,p_notes:batchNotes||null,p_received_at:new Date().toISOString()
      };
      const {data,error:rpcError}=await supabase.rpc('pos_receive_warehouse_import_batch',args);
      if(rpcError)throw rpcError;
      setNotice('Shipment received: '+Number(data?.row_count||valid.length)+' product lines. Total landed cost: '+money(Number(data?.total_landed_cost||0))+'. All rows were saved together.');
      setBatchRows([]);setBatchFileName('');setBatchSupplier('');setBatchInvoice('');setBatchNotes('');
      setBatchCosts({freight:'0',customs:'0',clearance:'0',transport:'0',other:'0'});
      await load();
    } catch(err){setError(err instanceof Error?err.message:'Could not receive shipment.');}
    finally{setSaving(false);}
  }

  function downloadBatchTemplate(){
    const csv='sku,quantity,goods_cost_foreign,serial_codes\nLB-TOTE-001,2,40,LB-TOTE-001-0001|LB-TOTE-001-0002\nLB-SHOULDER-002,1,30,LB-SHOULDER-002-0001\n';
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));
    const a=document.createElement('a');a.href=url;a.download='ladybug-china-shipment-template.csv';a.click();URL.revokeObjectURL(url);
  }

  async function transfer(e: FormEvent) {
    e.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      if (!warehouseId || !transferProduct || !destination || Number(transferQty) <= 0) throw new Error('Choose warehouse, product, destination and quantity.');
      const selectedProductColors = productColors.filter(c=>c.product_id===transferProduct);
      if(selectedProductColors.length && !transferColorId) throw new Error('Select the exact colour you are transferring.');
      if(selectedProductColors.length) {
        const {data,error:rpcError}=await supabase.rpc('pos_transfer_color_stock',{
          p_company_id:companyId,
          p_transfer_mode:transferMode,
          p_warehouse_id:warehouseId,
          p_source_branch_id:transferMode==='warehouse-to-shop'?null:sourceBranch,
          p_destination_branch_id:transferMode==='shop-to-warehouse'?null:destination,
          p_product_id:transferProduct,
          p_color_option_id:transferColorId,
          p_quantity:Number(transferQty),
          p_notes:'Colour-aware location transfer'
        });
        if(rpcError)throw rpcError;
        setNotice('Transfer completed. '+data.color+' · '+transferQty+' units moved between locations.');
      } else if (transferMode === 'warehouse-to-shop') {
        const { data, error: rpcError } = await supabase.rpc('pos_transfer_warehouse_stock', {
          p_company_id: companyId, p_warehouse_id: warehouseId, p_destination_branch_id: destination,
          p_product_id: transferProduct, p_quantity: Number(transferQty), p_notes: 'Warehouse dispatch',
        });
        if (rpcError) throw rpcError;
        setNotice('Transfer completed. ' + transferQty + ' units sent. Stock value: ' + money(Number(data?.total_cost || 0)));
      } else if (transferMode === 'shop-to-warehouse') {
        const { data, error: rpcError } = await supabase.rpc('pos_transfer_branch_to_warehouse', {
          p_company_id: companyId, p_source_branch_id: sourceBranch, p_warehouse_id: warehouseId,
          p_product_id: transferProduct, p_quantity: Number(transferQty), p_notes: 'Shop return to central warehouse',
        });
        if (rpcError) throw rpcError;
        setNotice('Return completed. ' + transferQty + ' units received. Stock value: ' + money(Number(data?.total_cost || 0)));
      } else {
        const { error: rpcError } = await supabase.rpc('pos_transfer_stock', {
          p_company_id: companyId, p_source_branch_id: sourceBranch, p_destination_branch_id: destination,
          p_product_id: transferProduct, p_quantity: Number(transferQty), p_notes: 'Inter-shop stock transfer',
        });
        if (rpcError) throw rpcError;
        setNotice('Shop-to-shop transfer completed. ' + transferQty + ' units moved.');
      }
      setTransferQty('1'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not transfer stock.'); }
    finally { setSaving(false); }
  }

  const productName = (id: string) => products.find(p => p.id === id)?.product_name || 'Unknown product';

  return <div style={{ display: 'grid', gap: 18, color: 'var(--drg-text,#e8f3ed)' }}>
    <div><div style={{ color: '#16a36a', fontSize: 11, fontWeight: 800, letterSpacing: 1.5 }}>IMPORTS · CENTRAL STOCK · DISPATCH</div>
      <h2 style={{ margin: '5px 0' }}>Warehouse & China imports</h2>
      <p style={{ margin: 0, opacity: .72 }}>Record the full landed cost, receive stock centrally, then send stock to your shops.</p></div>
    {error && <div role="alert" style={{ padding: 12, borderRadius: 10, background: '#4a1717', color: '#ffd5d5' }}>{error}</div>}
    {notice && <div role="status" style={{ padding: 12, borderRadius: 10, background: '#123d2a', color: '#c8ffe0' }}>{notice}</div>}
    {loading ? <p>Loading warehouse…</p> : <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['receive','batch','transfer','stock','history'] as const).map(v => <button key={v} onClick={() => setTab(v)} style={{ padding: '10px 14px', borderRadius: 9, border: '1px solid #25865a', background: tab === v ? '#147a4c' : 'transparent', color: 'inherit', fontWeight: 700 }}>{({receive:'Receive one product',batch:'Bulk shipment import',transfer:'Send to shop',stock:'Warehouse stock',history:'Import & transfer history'} as const)[v]}</button>)}
      </div>
      <div style={{display:'grid',gap:8,maxWidth:560}}><strong>Manage warehouses</strong>{warehouses.map(w=><div key={w.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap',padding:'9px 12px',border:'1px solid var(--drg-border,rgba(128,145,160,.25))',borderRadius:10}}><button type="button" onClick={()=>setWarehouseId(w.id)} style={{border:0,background:'transparent',color:'inherit',fontWeight:700,textAlign:'left'}}>{w.warehouse_name}{warehouseId===w.id?' · Selected':''}</button>{canManage&&<button type="button" disabled={saving} onClick={()=>void deleteWarehouse(w)} style={{border:'1px solid #b42318',color:'#b42318',background:'transparent',borderRadius:8,padding:'7px 11px',fontWeight:700}}>Delete warehouse</button>}</div>)}</div>
      {!warehouses.length && <p>No active warehouse exists for this shop. Ask the owner to add one in the database before receiving stock.</p>}
      {tab === 'receive' && <form onSubmit={receive} style={panel}>
        <h3 style={{ marginTop: 0 }}>New import / goods received</h3>
        <div style={grid}>
          <Field label="Product"><select required value={productId} onChange={e => setProductId(e.target.value)} style={field}><option value="">Choose product</option>{products.map(p => <option key={p.id} value={p.id}>{p.product_name} {p.sku ? '· '+p.sku : ''}</option>)}</select></Field>
          <Field label="Quantity"><input required type="number" min="0.001" step="0.001" value={quantity} onChange={e => setQuantity(e.target.value)} style={field}/></Field>
          <Field label="Supplier / factory"><input value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="China supplier name" style={field}/></Field>
          <Field label="Origin country"><input value={origin} onChange={e => setOrigin(e.target.value)} style={field}/></Field>
          <Field label="Invoice / shipment reference"><input value={invoice} onChange={e => setInvoice(e.target.value)} style={field}/></Field>
          <Field label="Purchase currency"><select value={purchaseCurrency} onChange={e=>{setPurchaseCurrency(e.target.value);setExchangeRate(e.target.value===currency?'1':'0');}} style={field}><option value="CNY">CNY · Chinese Yuan</option><option value="NPR">NPR · Nepalese Rupee</option><option value="USD">USD · US Dollar</option><option value="INR">INR · Indian Rupee</option></select></Field>
          <Field label={'Exchange rate ('+currency+' per 1 '+purchaseCurrency+')'}><input required type="number" min="0.000001" step="0.000001" value={exchangeRate} onChange={e=>setExchangeRate(e.target.value)} style={field}/></Field>
          <Field label={'Goods purchase cost ('+purchaseCurrency+')'}><input type="number" min="0" step="0.01" value={costs.goods} onChange={e => setCosts(v => ({...v,goods:e.target.value}))} style={field}/></Field>
          <Field label={'International freight ('+currency+')'}><input type="number" min="0" step="0.01" value={costs.freight} onChange={e => setCosts(v => ({...v,freight:e.target.value}))} style={field}/></Field>
          <Field label={'Customs / tax ('+currency+')'}><input type="number" min="0" step="0.01" value={costs.customs} onChange={e => setCosts(v => ({...v,customs:e.target.value}))} style={field}/></Field>
          <Field label={'Clearance / agent ('+currency+')'}><input type="number" min="0" step="0.01" value={costs.clearance} onChange={e => setCosts(v => ({...v,clearance:e.target.value}))} style={field}/></Field>
          <Field label={'China / Nepal local transport ('+currency+')'}><input type="number" min="0" step="0.01" value={costs.transport} onChange={e => setCosts(v => ({...v,transport:e.target.value}))} style={field}/></Field>
          <Field label={'Other landed costs ('+currency+')'}><input type="number" min="0" step="0.01" value={costs.other} onChange={e => setCosts(v => ({...v,other:e.target.value}))} style={field}/></Field>
        </div>
        <div style={{ padding: 14, borderRadius: 10, background: 'rgba(22,163,106,.12)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span>Total landed cost <strong>{money(totalCost)}</strong></span><span>Cost per unit <strong>{money(unitCost)}</strong></span>
        </div>
        <Field label="Notes"><textarea value={notes} onChange={e => setNotes(e.target.value)} style={{...field,minHeight:70}}/></Field>
        <button disabled={saving || !warehouses.length} style={primary}>{saving ? 'Saving…' : 'Receive into warehouse'}</button>
      </form>}

      {tab === 'batch' && <form onSubmit={receiveBatch} style={panel}>
        <h3 style={{marginTop:0}}>Receive a complete China shipment</h3>
        <p style={{margin:0,opacity:.75}}>Upload one CSV for all products. Add optional serial_codes separated by | to register every bag at the warehouse in the same shipment. Shared freight, customs and transport costs are allocated automatically.</p>
        <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center'}}>
          <button type="button" onClick={downloadBatchTemplate} style={{...primary,background:'#27563d'}}>Download shipment CSV template</button>
          <label style={{...primary,display:'inline-flex',alignItems:'center',cursor:'pointer'}}>Choose shipment CSV<input type="file" accept=".csv,text/csv" style={{display:'none'}} onChange={e=>void loadBatchCsv(e.target.files?.[0])}/></label>
          {batchFileName&&<span>{batchFileName}</span>}
        </div>
        <div style={grid}>
          <Field label="Supplier / factory"><input value={batchSupplier} onChange={e=>setBatchSupplier(e.target.value)} style={field}/></Field>
          <Field label="Shipment / invoice reference"><input value={batchInvoice} onChange={e=>setBatchInvoice(e.target.value)} style={field}/></Field>
          <Field label="Origin country"><input value={batchOrigin} onChange={e=>setBatchOrigin(e.target.value)} style={field}/></Field>
          <Field label="Purchase currency"><select value={purchaseCurrency} onChange={e=>{setPurchaseCurrency(e.target.value);setExchangeRate(e.target.value===currency?'1':'0');}} style={field}><option value="CNY">CNY · Chinese Yuan</option><option value="NPR">NPR · Nepalese Rupee</option><option value="USD">USD · US Dollar</option><option value="INR">INR · Indian Rupee</option></select></Field>
          <Field label={'Exchange rate ('+currency+' per 1 '+purchaseCurrency+')'}><input type="number" min="0.000001" step="0.000001" value={exchangeRate} onChange={e=>setExchangeRate(e.target.value)} style={field}/></Field>
          <Field label={'International freight ('+currency+')'}><input type="number" min="0" value={batchCosts.freight} onChange={e=>setBatchCosts(v=>({...v,freight:e.target.value}))} style={field}/></Field>
          <Field label={'Customs / tax ('+currency+')'}><input type="number" min="0" value={batchCosts.customs} onChange={e=>setBatchCosts(v=>({...v,customs:e.target.value}))} style={field}/></Field>
          <Field label={'Clearance / agent ('+currency+')'}><input type="number" min="0" value={batchCosts.clearance} onChange={e=>setBatchCosts(v=>({...v,clearance:e.target.value}))} style={field}/></Field>
          <Field label={'Local transport ('+currency+')'}><input type="number" min="0" value={batchCosts.transport} onChange={e=>setBatchCosts(v=>({...v,transport:e.target.value}))} style={field}/></Field>
          <Field label={'Other landed cost ('+currency+')'}><input type="number" min="0" value={batchCosts.other} onChange={e=>setBatchCosts(v=>({...v,other:e.target.value}))} style={field}/></Field>
        </div>
        {batchRows.length>0&&<div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr>{['Line','Product','Quantity','Goods cost ('+purchaseCurrency+')','Serials','Check'].map(v=><th key={v} style={th}>{v}</th>)}</tr></thead><tbody>{batchRows.map(r=><tr key={r.line}><td style={td}>{r.line}</td><td style={td}>{r.product_label}</td><td style={td}>{r.quantity}</td><td style={td}>{r.goods_cost_foreign}</td><td style={td}>{r.serial_codes.length?r.serial_codes.length+' barcode(s)':'Not supplied'}</td><td style={{...td,color:r.error?'#ff9a9a':'#6ee7a8'}}>{r.error||'Ready'}</td></tr>)}</tbody></table><p>{batchRows.filter(r=>!r.error).length} valid / {batchRows.length} total rows. Invalid rows will be skipped; valid rows are received together.</p></div>}
        <Field label="Shipment notes"><textarea value={batchNotes} onChange={e=>setBatchNotes(e.target.value)} style={{...field,minHeight:70}}/></Field>
        <button disabled={saving||!warehouses.length||!batchRows.some(r=>!r.error)} style={primary}>{saving?'Receiving shipment…':'Receive all valid products into warehouse'}</button>
      </form>}
      {tab === 'transfer' && <form onSubmit={transfer} style={panel}>
        <h3 style={{ marginTop: 0 }}>Move stock between warehouse and shops</h3>
        <Field label="Transfer direction"><select value={transferMode} onChange={e => { const mode = e.target.value as 'warehouse-to-shop' | 'shop-to-warehouse' | 'shop-to-shop'; const shops = branches; setTransferMode(mode); setTransferColorId(''); if (mode === 'shop-to-shop') { setSourceBranch(shops[0]?.id || ''); setDestination(shops[1]?.id || ''); } else if (mode === 'shop-to-warehouse') { setSourceBranch(shops[0]?.id || ''); } else { setDestination(shops[0]?.id || ''); } }} style={field}><option value="warehouse-to-shop">Warehouse → Shop</option><option value="shop-to-warehouse">Shop → Warehouse</option><option value="shop-to-shop">Shop → Shop</option></select></Field>
        <div style={grid}>
          <Field label="Product"><select required value={transferProduct} onChange={e => {setTransferProduct(e.target.value);setTransferColorId('');}} style={field}><option value="">Choose product</option>{products.map(p => <option key={p.id} value={p.id}>{p.product_name}</option>)}</select></Field>
          <Field label="Quantity"><input required type="number" min="0.001" step="0.001" value={transferQty} onChange={e => setTransferQty(e.target.value)} style={field}/></Field>
          {productColors.some(c=>c.product_id===transferProduct) && <Field label="Colour to transfer"><select required value={transferColorId} onChange={e=>setTransferColorId(e.target.value)} style={field}><option value="">Choose colour</option>{productColors.filter(c=>c.product_id===transferProduct).map(c=><option key={c.id} value={c.id}>{c.color_name}</option>)}</select></Field>}
          {transferMode === 'warehouse-to-shop'
            ? <Field label="Destination shop"><select value={destination} onChange={e => setDestination(e.target.value)} style={field}>{shopBranches.map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}</select></Field>
            : <><Field label="Source shop"><select value={sourceBranch} onChange={e => setSourceBranch(e.target.value)} style={field}><option value="">Choose source</option>{branches.map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}</select></Field>{transferMode === 'shop-to-shop' && <Field label="Destination shop"><select value={destination} onChange={e => setDestination(e.target.value)} style={field}><option value="">Choose destination</option>{shopBranches.filter(b => b.id !== sourceBranch).map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}</select></Field>}</>}
        </div>
        <p style={{ opacity: .72 }}>Transfers update both locations together and preserve the stock's average cost.</p>
        <button disabled={saving || !warehouses.length || (transferMode !== 'warehouse-to-shop' && (!sourceBranch || (transferMode === 'shop-to-shop' && (!destination || destination === sourceBranch))))} style={primary}>{saving ? 'Transferring…' : 'Confirm stock transfer'}</button>
      </form>}
      {tab === 'stock' && <div style={panel}><h3 style={{marginTop:0}}>Current warehouse stock</h3>{stock.filter(s => s.warehouse_id === warehouseId).length ? <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr><th style={th}>Product</th><th style={th}>On hand</th><th style={th}>Reserved</th><th style={th}>Available</th><th style={th}>Average landed cost</th><th style={th}>Stock value</th></tr></thead><tbody>{stock.filter(s => s.warehouse_id === warehouseId).map(s => <tr key={s.id}><td style={td}>{productName(s.product_id)}</td><td style={td}>{Number(s.quantity_on_hand).toLocaleString()}</td><td style={td}>{Number(s.quantity_reserved).toLocaleString()}</td><td style={td}>{(Number(s.quantity_on_hand)-Number(s.quantity_reserved)).toLocaleString()}</td><td style={td}>{money(Number(s.average_cost))}</td><td style={td}>{money(Number(s.quantity_on_hand)*Number(s.average_cost))}</td></tr>)}</tbody></table></div> : <p>No stock received in this warehouse yet.</p>}</div>}
{tab === 'history' && <div style={{display:'grid',gap:18}}>
        <div style={panel}><h3 style={{marginTop:0}}>Recent import receipts</h3>{receipts.length ? <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr><th style={th}>Date</th><th style={th}>Product</th><th style={th}>Supplier</th><th style={th}>Qty</th><th style={th}>Goods purchase</th><th style={th}>Exchange rate</th><th style={th}>Landed total ({currency})</th><th style={th}>Per unit</th></tr></thead><tbody>{receipts.map(r => <tr key={r.id}><td style={td}>{new Date(r.received_at).toLocaleDateString()}</td><td style={td}>{productName(r.product_id)}</td><td style={td}>{r.supplier_name || '—'}</td><td style={td}>{Number(r.quantity).toLocaleString()}</td><td style={td}>{r.purchase_currency} {Number(r.goods_cost_foreign).toLocaleString()}</td><td style={td}>{Number(r.exchange_rate).toLocaleString()}</td><td style={td}>{money(Number(r.total_landed_cost))}</td><td style={td}>{money(Number(r.landed_unit_cost))}</td></tr>)}</tbody></table></div> : <p>No import receipts recorded yet.</p>}</div>
        <div style={panel}><h3 style={{marginTop:0}}>Location transfer history</h3><p style={{opacity:.7,fontSize:12}}>Warehouse and shop sides of each stock transfer are recorded against the correct location.</p>{transfers.length ? <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr><th style={th}>Date</th><th style={th}>Product</th><th style={th}>Location</th><th style={th}>Movement</th><th style={th}>Quantity</th><th style={th}>Unit cost</th><th style={th}>Details</th></tr></thead><tbody>{transfers.map(m=><tr key={m.id}><td style={td}>{new Date(m.created_at).toLocaleString()}</td><td style={td}>{productName(m.product_id)}</td><td style={td}>{m.location}</td><td style={td}>{m.movement_type.replaceAll('_',' ')}</td><td style={td}>{Number(m.quantity_delta)>0?'+':''}{Number(m.quantity_delta).toLocaleString()}</td><td style={td}>{money(Number(m.unit_cost||0))}</td><td style={td}>{m.notes||'—'}</td></tr>)}</tbody></table></div>:<p>No location transfers recorded yet.</p>}</div>
      </div>}
    </>}
  </div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 650 }}>{label}{children}</label>;
}
const panel: CSSProperties = { display: 'grid', gap: 14, padding: 18, borderRadius: 14, border: '1px solid rgba(120,150,135,.28)', background: 'var(--drg-card,rgba(20,35,28,.65))' };
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 12 };
const field: React.CSSProperties = { width: '100%', padding: 11, borderRadius: 8, border: '1px solid #64756a', background: '#101c16', color: '#f0fff5' };
const primary: React.CSSProperties = { padding: '12px 16px', border: 0, borderRadius: 9, background: '#16834f', color: 'white', fontWeight: 800, cursor: 'pointer' };
const th: React.CSSProperties = { textAlign: 'left', padding: 10, borderBottom: '1px solid #526358', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: 10, borderBottom: '1px solid rgba(120,150,135,.2)' };
