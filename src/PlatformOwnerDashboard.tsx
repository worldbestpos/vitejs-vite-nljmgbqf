import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import './PlatformOwnerDashboard.css';

type Company={id:string;company_name:string;currency:string;contact_email:string|null;phone:string|null;address:string|null};
type Branch={id:string;branch_name:string;branch_code:string;address:string|null;is_head_office:boolean};
type Warehouse={id:string;warehouse_name:string;branch_id:string;address:string|null};
type LocationCard={id:string;branchId:string;name:string;kind:'warehouse'|'shop';units:number;products:number;address:string|null};
type ShopStats={company_id:string;sales_count:number;sales_total:number;purchases_count:number;purchases_total:number;expenses_total:number;products_count:number;customers_count:number};

const money=(value:number,currency='NPR')=>new Intl.NumberFormat('en-IN',{style:'currency',currency,maximumFractionDigits:0}).format(Number(value||0));

export default function PlatformOwnerDashboard({userEmail,onOpenShop}:{userEmail:string;onOpenShop:(companyId:string,branchId:string,page?:string)=>void}){
 const [company,setCompany]=useState<Company|null>(null);
 const [branches,setBranches]=useState<Branch[]>([]);
 const [locations,setLocations]=useState<LocationCard[]>([]);
 const [stats,setStats]=useState<ShopStats|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [refreshKey,setRefreshKey]=useState(0);
 useEffect(()=>{
  let cancelled=false;
  (async()=>{
   setLoading(true);setError('');
   try{
    const [{data:companies,error:companyError},{data:summary,error:summaryError}]=await Promise.all([
     supabase.from('companies').select('id,company_name,currency,contact_email,phone,address').order('created_at',{ascending:true}).limit(1),
     supabase.rpc('platform_shop_summary')
    ]);
    if(companyError)throw companyError;if(summaryError)throw summaryError;
    const current=(companies||[])[0] as Company|undefined;
    if(!current)throw new Error('Your LADYBUG business profile could not be found.');
    const [{data:branchRows,error:branchError},{data:warehouseRows,error:warehouseError},{data:branchStock,error:branchStockError},{data:warehouseStock,error:warehouseStockError}]=await Promise.all([
     supabase.from('branches').select('id,branch_name,branch_code,address,is_head_office').eq('company_id',current.id).eq('is_active',true).order('is_head_office',{ascending:false}),
     supabase.from('warehouses').select('id,warehouse_name,branch_id,address').eq('company_id',current.id).eq('is_active',true),
     supabase.from('branch_inventory').select('branch_id,product_id,quantity_on_hand').eq('company_id',current.id),
     supabase.from('warehouse_inventory').select('warehouse_id,product_id,quantity_on_hand').eq('company_id',current.id)
    ]);
    const failed=branchError||warehouseError||branchStockError||warehouseStockError;if(failed)throw failed;
    const bs=(branchRows||[]) as Branch[],ws=(warehouseRows||[]) as Warehouse[];
    const cards:LocationCard[]=[];
    for(const b of bs){const stock=(branchStock||[]).filter((x:any)=>x.branch_id===b.id);cards.push({id:b.id,branchId:b.id,name:b.branch_name,kind:'shop',units:stock.reduce((n:number,x:any)=>n+Number(x.quantity_on_hand||0),0),products:new Set(stock.filter((x:any)=>Number(x.quantity_on_hand||0)>0).map((x:any)=>x.product_id)).size,address:b.address});}
    for(const w of ws){const stock=(warehouseStock||[]).filter((x:any)=>x.warehouse_id===w.id);cards.push({id:w.id,branchId:w.branch_id,name:w.warehouse_name,kind:'warehouse',units:stock.reduce((n:number,x:any)=>n+Number(x.quantity_on_hand||0),0),products:new Set(stock.filter((x:any)=>Number(x.quantity_on_hand||0)>0).map((x:any)=>x.product_id)).size,address:w.address});}
    if(!cancelled){setCompany(current);setBranches(bs);setLocations(cards);setStats(((summary||[]) as ShopStats[]).find(x=>x.company_id===current.id)||null);}
   }catch(e){if(!cancelled)setError(e instanceof Error?e.message:'Could not load the business overview.');}
   finally{if(!cancelled)setLoading(false);}
  })();
  return()=>{cancelled=true;};
 },[refreshKey]);
 const shopCards=locations.filter(x=>x.kind==='shop');
 const warehouseCards=locations.filter(x=>x.kind==='warehouse');
 const totalUnits=locations.reduce((n,x)=>n+x.units,0);
 const totalLocationProducts=useMemo(()=>new Set(locations.flatMap(x=>x.products?[x.id+':'+x.products]:[])).size,[locations]);
 const currency=company?.currency||'NPR';
 const firstBranch=branches.find(x=>x.is_head_office)||branches[0];
 return <div className="platform-page lb-owner-network">
  <header className="platform-header">
   <div className="platform-brand-mark">LB</div>
   <div className="platform-heading-copy"><span className="platform-eyebrow">LADYBUG BAGS STORE</span><h1>Business Owner Dashboard</h1><p>One business · one central warehouse · two shops · one owner</p></div>
   <div className="platform-account"><span className="platform-live-dot"/>{userEmail}</div>
  </header>
  {error&&<div className="platform-alert error">{error}</div>}
  <section className="platform-kpi-grid lb-owner-kpis">
   <article className="platform-kpi purple"><span>Business locations</span><strong>{loading?'—':locations.length}</strong><small>{shopCards.length} shops · {warehouseCards.length} warehouse(s)</small></article>
   <article className="platform-kpi blue"><span>Stock across all locations</span><strong>{loading?'—':totalUnits.toLocaleString()}</strong><small>Warehouse + both shops</small></article>
   <article className="platform-kpi orange"><span>Sales transactions</span><strong>{loading?'—':Number(stats?.sales_count||0).toLocaleString()}</strong><small>{money(Number(stats?.sales_total||0),currency)} recorded</small></article>
   <article className="platform-kpi pink"><span>Products / customers</span><strong>{loading?'—':(stats?.products_count||0)+' / '+(stats?.customers_count||0)}</strong><small>Business-wide records</small></article>
  </section>
  <section className="platform-section-head"><div><span className="platform-eyebrow">YOUR BUSINESS NETWORK</span><h2>Warehouse & shops</h2><p>All stock belongs to one business and moves between these locations with a recorded transfer history.</p></div><button className="platform-quiet-button" onClick={()=>setRefreshKey(x=>x+1)} disabled={loading}>↻ Refresh stock</button></section>
  <section className="lb-network-grid">
   {loading?<div className="platform-panel platform-loading">Loading locations and stock…</div>:warehouseCards.map(location=><article className="lb-network-card lb-warehouse-card" key={location.id}>
    <div className="lb-network-card-top"><span className="lb-network-icon">🚚</span><span className="lb-network-kind">CENTRAL IMPORT WAREHOUSE</span></div>
    <h3>{location.name}</h3><p>{location.address||'Nepal · Main warehouse'}</p>
    <div className="lb-network-stock"><div><strong>{location.units.toLocaleString()}</strong><small>Units stored</small></div><div><strong>{location.products}</strong><small>Products stocked</small></div></div>
    <button onClick={()=>onOpenShop(company!.id,location.branchId,'Warehouse & Imports')} disabled={!company}>Receive China imports · Manage transfers →</button>
   </article>)}
   {!loading&&shopCards.map((location,index)=><article className="lb-network-card" key={location.id}>
    <div className="lb-network-card-top"><span className="lb-network-icon">{index===0?'🏪':'🏬'}</span><span className="lb-network-kind">SHOP {index+1}</span></div>
    <h3>{location.name}</h3><p>{location.address||'New Road, Kathmandu, Nepal'}</p>
    <div className="lb-network-stock"><div><strong>{location.units.toLocaleString()}</strong><small>Units in this shop</small></div><div><strong>{location.products}</strong><small>Products stocked</small></div></div>
    <button onClick={()=>onOpenShop(company!.id,location.branchId,'Dashboard')} disabled={!company}>Open this shop →</button>
   </article>)}
   {!loading&&locations.length===0&&<div className="platform-panel platform-loading">No active locations are set up yet.</div>}
  </section>
  <section className="lb-owner-personal">
   <div><span className="platform-eyebrow">PRIVATE OWNER RECORDS</span><h2>Personal transactions & savings</h2><p>Keep the owner's own income, savings, cash movements and personal expenses separate from LADYBUG business accounts.</p></div>
   <button className="platform-primary-button" disabled={!company||!firstBranch} onClick={()=>onOpenShop(company!.id,firstBranch!.id,'Owner Control Center')}>Open personal finance →</button>
  </section>
  <footer className="platform-footer">LADYBUG BAGS STORE <span>One owner-controlled business · {shopCards.length} shop(s) · {warehouseCards.length} warehouse(s)</span></footer>
 </div>;
}
