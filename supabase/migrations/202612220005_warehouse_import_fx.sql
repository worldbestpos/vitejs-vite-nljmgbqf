-- Record original China purchase currency and convert goods cost to the workspace base currency.
alter table public.warehouse_receipts
 add column if not exists purchase_currency text not null default 'NPR',
 add column if not exists exchange_rate numeric(14,6) not null default 1 check(exchange_rate>0),
 add column if not exists goods_cost_foreign numeric(14,2) not null default 0 check(goods_cost_foreign>=0);

update public.warehouse_receipts set goods_cost_foreign=goods_cost where purchase_currency='NPR' and exchange_rate=1 and goods_cost_foreign=0 and goods_cost>0;

create or replace function public.pos_receive_warehouse_stock_fx(
 p_company_id uuid,p_warehouse_id uuid,p_product_id uuid,p_quantity numeric,
 p_supplier_name text default null,p_origin_country text default 'China',p_invoice_reference text default null,
 p_goods_cost_foreign numeric default 0,p_purchase_currency text default 'CNY',p_exchange_rate numeric default 1,
 p_freight_cost numeric default 0,p_customs_cost numeric default 0,p_clearance_cost numeric default 0,
 p_local_transport_cost numeric default 0,p_other_cost numeric default 0,
 p_received_at timestamptz default now(),p_notes text default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_result jsonb; v_receipt uuid; v_currency text; v_rate numeric;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'purchases.manage') or not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'You need purchase and inventory permissions.'; end if;
 if p_exchange_rate is null or p_exchange_rate<=0 then raise exception 'Exchange rate must be greater than zero.'; end if;
 if coalesce(p_goods_cost_foreign,0)<0 then raise exception 'Goods cost cannot be negative.'; end if;
 v_currency:=upper(coalesce(nullif(trim(p_purchase_currency),''),'CNY')); v_rate:=p_exchange_rate;
 v_result:=public.pos_receive_warehouse_stock(p_company_id,p_warehouse_id,p_product_id,p_quantity,p_supplier_name,p_origin_country,p_invoice_reference,round(coalesce(p_goods_cost_foreign,0)*v_rate,2),p_freight_cost,p_customs_cost,p_clearance_cost,p_local_transport_cost,p_other_cost,p_received_at,p_notes);
 v_receipt:=(v_result->>'receipt_id')::uuid;
 update public.warehouse_receipts set purchase_currency=v_currency,exchange_rate=v_rate,goods_cost_foreign=coalesce(p_goods_cost_foreign,0) where id=v_receipt and company_id=p_company_id;
 return v_result||jsonb_build_object('purchase_currency',v_currency,'exchange_rate',v_rate,'goods_cost_foreign',coalesce(p_goods_cost_foreign,0));
end $$;
revoke all on function public.pos_receive_warehouse_stock_fx(uuid,uuid,uuid,numeric,text,text,text,numeric,text,numeric,numeric,numeric,numeric,numeric,numeric,timestamptz,text) from public,anon;
grant execute on function public.pos_receive_warehouse_stock_fx(uuid,uuid,uuid,numeric,text,text,text,numeric,text,numeric,numeric,numeric,numeric,numeric,numeric,timestamptz,text) to authenticated;
