create or replace function public.pos_receive_warehouse_import_batch(
 p_company_id uuid,p_warehouse_id uuid,p_rows jsonb,p_supplier_name text default null,p_origin_country text default 'China',
 p_invoice_reference text default null,p_purchase_currency text default 'CNY',p_exchange_rate numeric default 1,
 p_freight_cost numeric default 0,p_customs_cost numeric default 0,p_clearance_cost numeric default 0,
 p_local_transport_cost numeric default 0,p_other_cost numeric default 0,p_notes text default null,p_received_at timestamptz default now()
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_row jsonb; v_product_id uuid; v_qty numeric; v_goods_foreign numeric; v_goods_base_total numeric:=0; v_qty_total numeric:=0; v_overhead numeric:=0; v_share numeric; v_result jsonb; v_results jsonb:='[]'::jsonb; v_count integer:=0;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'purchases.manage') or not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'You need purchase and inventory permissions.'; end if;
 if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)<1 or jsonb_array_length(p_rows)>200 then raise exception 'Upload between 1 and 200 product rows.'; end if;
 if coalesce(p_exchange_rate,0)<=0 then raise exception 'Exchange rate must be greater than zero.'; end if;
 if least(coalesce(p_freight_cost,0),coalesce(p_customs_cost,0),coalesce(p_clearance_cost,0),coalesce(p_local_transport_cost,0),coalesce(p_other_cost,0))<0 then raise exception 'Import costs cannot be negative.'; end if;
 for v_row in select value from jsonb_array_elements(p_rows) loop
  v_product_id:=nullif(v_row->>'product_id','')::uuid; v_qty:=nullif(v_row->>'quantity','')::numeric; v_goods_foreign:=coalesce(nullif(v_row->>'goods_cost_foreign','')::numeric,0);
  if v_product_id is null or v_qty is null or v_qty<=0 or v_goods_foreign<0 then raise exception 'Every row needs a product, positive quantity and non-negative goods cost.'; end if;
  if not exists(select 1 from public.products p where p.id=v_product_id and p.company_id=p_company_id and p.is_active) then raise exception 'A selected product is not active in this business.'; end if;
  v_goods_base_total:=v_goods_base_total+(v_goods_foreign*p_exchange_rate); v_qty_total:=v_qty_total+v_qty; v_count:=v_count+1;
 end loop;
 v_overhead:=coalesce(p_freight_cost,0)+coalesce(p_customs_cost,0)+coalesce(p_clearance_cost,0)+coalesce(p_local_transport_cost,0)+coalesce(p_other_cost,0);
 for v_row in select value from jsonb_array_elements(p_rows) loop
  v_product_id:=(v_row->>'product_id')::uuid; v_qty:=(v_row->>'quantity')::numeric; v_goods_foreign:=coalesce(nullif(v_row->>'goods_cost_foreign','')::numeric,0);
  if v_goods_base_total>0 then v_share:=(v_goods_foreign*p_exchange_rate)/v_goods_base_total; else v_share:=v_qty/v_qty_total; end if;
  v_result:=public.pos_receive_warehouse_stock_fx(p_company_id,p_warehouse_id,v_product_id,v_qty,p_supplier_name,p_origin_country,p_invoice_reference,v_goods_foreign,p_purchase_currency,p_exchange_rate,round(coalesce(p_freight_cost,0)*v_share,2),round(coalesce(p_customs_cost,0)*v_share,2),round(coalesce(p_clearance_cost,0)*v_share,2),round(coalesce(p_local_transport_cost,0)*v_share,2),round(coalesce(p_other_cost,0)*v_share,2),p_received_at,concat_ws(' · ',p_notes,'Batch import'));
  v_results:=v_results||jsonb_build_array(v_result);
 end loop;
 return jsonb_build_object('row_count',v_count,'receipts',v_results,'total_goods_cost_base',round(v_goods_base_total,2),'total_overhead',v_overhead,'total_landed_cost',round(v_goods_base_total+v_overhead,2));
end; $$;
revoke all on function public.pos_receive_warehouse_import_batch(uuid,uuid,jsonb,text,text,text,text,numeric,numeric,numeric,numeric,numeric,numeric,text,timestamptz) from public,anon;
grant execute on function public.pos_receive_warehouse_import_batch(uuid,uuid,jsonb,text,text,text,text,numeric,numeric,numeric,numeric,numeric,numeric,text,timestamptz) to authenticated;
