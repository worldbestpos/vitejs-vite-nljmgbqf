create or replace function public.pos_receive_warehouse_import_batch(
 p_company_id uuid,p_warehouse_id uuid,p_rows jsonb,p_supplier_name text default null,p_origin_country text default 'China',
 p_invoice_reference text default null,p_purchase_currency text default 'CNY',p_exchange_rate numeric default 1,
 p_freight_cost numeric default 0,p_customs_cost numeric default 0,p_clearance_cost numeric default 0,
 p_local_transport_cost numeric default 0,p_other_cost numeric default 0,p_notes text default null,p_received_at timestamptz default now()
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare
 v_row jsonb;v_product_id uuid;v_qty numeric;v_goods_foreign numeric;v_serial_codes text[];
 v_goods_base_total numeric:=0;v_qty_total numeric:=0;v_overhead numeric:=0;v_share numeric;
 v_result jsonb;v_serial_result jsonb;v_results jsonb:='[]'::jsonb;v_count integer:=0;v_index integer:=0;v_serial_count integer;
 v_freight numeric:=0;v_customs numeric:=0;v_clearance numeric:=0;v_transport numeric:=0;v_other numeric:=0;
 v_freight_used numeric:=0;v_customs_used numeric:=0;v_clearance_used numeric:=0;v_transport_used numeric:=0;v_other_used numeric:=0;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'purchases.manage') or not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'You need purchase and inventory permissions.'; end if;
 if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Shipment rows must be a CSV product list.'; end if;
 if jsonb_array_length(p_rows)<1 or jsonb_array_length(p_rows)>200 then raise exception 'Upload between 1 and 200 product rows.'; end if;
 if coalesce(p_exchange_rate,0)<=0 then raise exception 'Exchange rate must be greater than zero.'; end if;
 if least(coalesce(p_freight_cost,0),coalesce(p_customs_cost,0),coalesce(p_clearance_cost,0),coalesce(p_local_transport_cost,0),coalesce(p_other_cost,0))<0 then raise exception 'Import costs cannot be negative.'; end if;
 for v_row in select value from jsonb_array_elements(p_rows) loop
  v_product_id:=nullif(v_row->>'product_id','')::uuid;v_qty:=nullif(v_row->>'quantity','')::numeric;v_goods_foreign:=coalesce(nullif(v_row->>'goods_cost_foreign','')::numeric,0);
  if v_product_id is null or v_qty is null or v_qty<=0 or v_goods_foreign<0 then raise exception 'Every row needs a product, positive quantity and non-negative goods cost.'; end if;
  if not exists(select 1 from public.products p where p.id=v_product_id and p.company_id=p_company_id and p.is_active) then raise exception 'A selected product is not active in this business.'; end if;
  if v_row ? 'serial_codes' then
   if jsonb_typeof(v_row->'serial_codes') is distinct from 'array' then raise exception 'serial_codes must be an array.'; end if;
   select coalesce(array_agg(upper(btrim(value))),array[]::text[]) into v_serial_codes from jsonb_array_elements_text(v_row->'serial_codes');
   if cardinality(v_serial_codes)>0 then
    if v_qty<>trunc(v_qty) or cardinality(v_serial_codes)<>v_qty then raise exception 'The number of serial barcodes must exactly match the whole-number quantity for each product.'; end if;
    if exists(select 1 from unnest(v_serial_codes) s where nullif(btrim(s),'') is null or length(btrim(s))>100 or s !~ '^[A-Z0-9 .$/+%-]+$') then raise exception 'Serial barcodes must use valid Code 39 characters and be 100 characters or fewer.'; end if;
    if (select count(distinct s) from unnest(v_serial_codes) s)<>cardinality(v_serial_codes) then raise exception 'Duplicate serial barcodes in a product row.'; end if;
   end if;
  end if;
  v_goods_base_total:=v_goods_base_total+(v_goods_foreign*p_exchange_rate);v_qty_total:=v_qty_total+v_qty;v_count:=v_count+1;
 end loop;
 if (select count(distinct (value->>'product_id')) from jsonb_array_elements(p_rows))<>v_count then raise exception 'Each product must appear once in a shipment. Combine duplicate rows in the CSV.'; end if;
 select count(*) into v_serial_count from jsonb_array_elements(p_rows) r cross join lateral jsonb_array_elements_text(coalesce(r.value->'serial_codes','[]'::jsonb)) s(value);
 if v_serial_count<>(select count(distinct upper(btrim(s.value))) from jsonb_array_elements(p_rows) r cross join lateral jsonb_array_elements_text(coalesce(r.value->'serial_codes','[]'::jsonb)) s(value)) then raise exception 'Duplicate serial barcode across shipment rows.'; end if;
 v_overhead:=coalesce(p_freight_cost,0)+coalesce(p_customs_cost,0)+coalesce(p_clearance_cost,0)+coalesce(p_local_transport_cost,0)+coalesce(p_other_cost,0);
 for v_row in select value from jsonb_array_elements(p_rows) loop
  v_index:=v_index+1;v_product_id:=(v_row->>'product_id')::uuid;v_qty:=(v_row->>'quantity')::numeric;v_goods_foreign:=coalesce(nullif(v_row->>'goods_cost_foreign','')::numeric,0);
  if v_goods_base_total>0 then v_share:=(v_goods_foreign*p_exchange_rate)/v_goods_base_total;else v_share:=v_qty/v_qty_total;end if;
  if v_index=v_count then
   v_freight:=coalesce(p_freight_cost,0)-v_freight_used;v_customs:=coalesce(p_customs_cost,0)-v_customs_used;
   v_clearance:=coalesce(p_clearance_cost,0)-v_clearance_used;v_transport:=coalesce(p_local_transport_cost,0)-v_transport_used;v_other:=coalesce(p_other_cost,0)-v_other_used;
  else
   v_freight:=round(coalesce(p_freight_cost,0)*v_share,2);v_customs:=round(coalesce(p_customs_cost,0)*v_share,2);
   v_clearance:=round(coalesce(p_clearance_cost,0)*v_share,2);v_transport:=round(coalesce(p_local_transport_cost,0)*v_share,2);v_other:=round(coalesce(p_other_cost,0)*v_share,2);
  end if;
  v_freight_used:=v_freight_used+v_freight;v_customs_used:=v_customs_used+v_customs;v_clearance_used:=v_clearance_used+v_clearance;v_transport_used:=v_transport_used+v_transport;v_other_used:=v_other_used+v_other;
  v_result:=public.pos_receive_warehouse_stock_fx(p_company_id,p_warehouse_id,v_product_id,v_qty,p_supplier_name,p_origin_country,p_invoice_reference,v_goods_foreign,p_purchase_currency,p_exchange_rate,v_freight,v_customs,v_clearance,v_transport,v_other,p_received_at,concat_ws(' · ',p_notes,'Batch import'));
  if jsonb_typeof(v_row->'serial_codes')='array' and jsonb_array_length(v_row->'serial_codes')>0 then
   select array_agg(upper(btrim(value))) into v_serial_codes from jsonb_array_elements_text(v_row->'serial_codes');
   v_serial_result:=public.pos_register_bag_units(p_company_id,v_product_id,'warehouse',p_warehouse_id,v_serial_codes,'Registered during China shipment receiving');
   v_result:=v_result||jsonb_build_object('serials_registered',coalesce((v_serial_result->>'registered')::integer,0));
  end if;
  v_results:=v_results||jsonb_build_array(v_result);
 end loop;
 return jsonb_build_object('row_count',v_count,'receipts',v_results,'total_goods_cost_base',round(v_goods_base_total,2),'total_overhead',v_overhead,'total_landed_cost',round(v_goods_base_total+v_overhead,2));
end; $$;
revoke all on function public.pos_receive_warehouse_import_batch(uuid,uuid,jsonb,text,text,text,text,numeric,numeric,numeric,numeric,numeric,numeric,text,timestamp with time zone) from public,anon;
grant execute on function public.pos_receive_warehouse_import_batch(uuid,uuid,jsonb,text,text,text,text,numeric,numeric,numeric,numeric,numeric,numeric,text,timestamp with time zone) to authenticated;