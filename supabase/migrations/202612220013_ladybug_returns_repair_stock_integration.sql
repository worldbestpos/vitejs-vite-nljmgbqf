
alter table public.bag_units add column if not exists inventory_counted boolean not null default true;
update public.bag_units set inventory_counted=(status in ('in_stock','returned')) where inventory_counted is distinct from (status in ('in_stock','returned'));
create table if not exists public.warehouse_inventory_movements(
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 warehouse_id uuid not null references public.warehouses(id) on delete restrict, product_id uuid not null references public.products(id) on delete restrict,
 movement_type text not null check(movement_type in ('purchase','transfer_in','transfer_out','damage','adjustment','sale_return')),
 quantity_delta numeric not null check(quantity_delta<>0), unit_cost numeric not null default 0 check(unit_cost>=0),
 reference_type text, reference_id uuid, notes text, created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create index if not exists warehouse_inventory_movements_lookup_idx on public.warehouse_inventory_movements(company_id,warehouse_id,product_id,created_at desc);
alter table public.warehouse_inventory_movements enable row level security;
revoke all on table public.warehouse_inventory_movements from public,anon;
grant select,insert on table public.warehouse_inventory_movements to authenticated;
drop policy if exists warehouse_inventory_movements_select on public.warehouse_inventory_movements;
create policy warehouse_inventory_movements_select on public.warehouse_inventory_movements for select to authenticated using(public.is_company_member(company_id));
drop policy if exists warehouse_inventory_movements_insert on public.warehouse_inventory_movements;
create policy warehouse_inventory_movements_insert on public.warehouse_inventory_movements for insert to authenticated with check(public.has_company_permission(company_id,'inventory.manage'));
create table if not exists public.bag_unit_returns(
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 bag_unit_id uuid not null references public.bag_units(id) on delete restrict, sale_id uuid not null references public.sales(id) on delete restrict,
 branch_id uuid not null references public.branches(id) on delete restrict, return_reason text not null,
 item_condition text not null check(item_condition in ('resellable','damaged')), restocked boolean not null default false,
 refund_amount numeric(14,2) not null default 0 check(refund_amount>=0),
 refund_status text not null default 'not_refunded' check(refund_status in ('not_refunded','pending','refunded','store_credit')),
 refund_method text check(refund_method in ('cash','bank','card','wallet','cheque','other')),
 refund_payment_id uuid references public.payments(id) on delete set null, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), unique(sale_id,bag_unit_id)
);
create index if not exists bag_unit_returns_company_date_idx on public.bag_unit_returns(company_id,created_at desc);
alter table public.bag_unit_returns enable row level security;
revoke all on table public.bag_unit_returns from public,anon;
grant select on table public.bag_unit_returns to authenticated;
drop policy if exists bag_unit_returns_select on public.bag_unit_returns;
create policy bag_unit_returns_select on public.bag_unit_returns for select to authenticated using(public.is_company_member(company_id) and (public.has_company_permission(company_id,'sales.manage') or public.has_company_permission(company_id,'inventory.manage')));
alter table public.payments drop constraint if exists payments_one_source_ck;
alter table public.payments add constraint payments_one_source_ck check(
 ((sale_id is not null) and (purchase_id is null) and (direction in ('in','out')))
 or ((sale_id is null) and (purchase_id is not null) and (direction='out'))
);
create or replace function public.pos_record_bag_service_event(
 p_company_id uuid,p_unit_id uuid,p_event_type text,p_issue_category text default null,p_description text default null,
 p_service_provider text default null,p_repair_cost numeric default 0,p_warranty_until date default null
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_unit public.bag_units%rowtype; v_new_status text; v_cost numeric:=0;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'Inventory permission required.'; end if;
 if p_repair_cost is null or p_repair_cost<0 then raise exception 'Repair cost cannot be negative.'; end if;
 select * into v_unit from public.bag_units where id=p_unit_id and company_id=p_company_id for update;
 if not found then raise exception 'Bag serial not found.'; end if;
 case p_event_type
  when 'damage_reported' then
   if v_unit.status not in ('in_stock','returned') then raise exception 'Only an unsold bag can be reported damaged.'; end if;
   v_new_status:='damaged';
   if v_unit.inventory_counted then
    if v_unit.location_type='branch' then
     update public.branch_inventory set quantity_on_hand=quantity_on_hand-1,updated_at=now()
      where company_id=p_company_id and branch_id=v_unit.branch_id and product_id=v_unit.product_id and quantity_on_hand-quantity_reserved>=1 returning average_cost into v_cost;
    else
     update public.warehouse_inventory set quantity_on_hand=quantity_on_hand-1,updated_at=now()
      where company_id=p_company_id and warehouse_id=v_unit.warehouse_id and product_id=v_unit.product_id and quantity_on_hand-quantity_reserved>=1 returning average_cost into v_cost;
    end if;
    if not found then raise exception 'Cannot remove this bag from stock: available quantity is insufficient.'; end if;
    if v_unit.location_type='branch' then
     insert into public.stock_movements(company_id,branch_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,reference_id,notes,created_by)
     values(p_company_id,v_unit.branch_id,v_unit.product_id,'damage',-1,coalesce(v_cost,0),'bag_unit',v_unit.id,'Damaged bag '||v_unit.serial_code,auth.uid());
    else
     insert into public.warehouse_inventory_movements(company_id,warehouse_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,reference_id,notes,created_by)
     values(p_company_id,v_unit.warehouse_id,v_unit.product_id,'damage',-1,coalesce(v_cost,0),'bag_unit',v_unit.id,'Damaged bag '||v_unit.serial_code,auth.uid());
    end if;
   end if;
  when 'repair_started' then
   if v_unit.status<>'damaged' then raise exception 'Report damage before starting a repair.'; end if;
   v_new_status:='in_repair';
  when 'repair_completed' then
   if v_unit.status<>'in_repair' then raise exception 'This bag is not currently in repair.'; end if;
   v_new_status:='in_stock';
   if not v_unit.inventory_counted then
    if v_unit.location_type='branch' then
     insert into public.branch_inventory(company_id,branch_id,product_id,quantity_on_hand,average_cost) values(p_company_id,v_unit.branch_id,v_unit.product_id,1,0)
     on conflict(branch_id,product_id) do update set quantity_on_hand=public.branch_inventory.quantity_on_hand+1,updated_at=now();
     select average_cost into v_cost from public.branch_inventory where company_id=p_company_id and branch_id=v_unit.branch_id and product_id=v_unit.product_id;
     insert into public.stock_movements(company_id,branch_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,reference_id,notes,created_by)
     values(p_company_id,v_unit.branch_id,v_unit.product_id,'adjustment',1,coalesce(v_cost,0),'bag_unit',v_unit.id,'Repaired bag returned to sellable stock: '||v_unit.serial_code,auth.uid());
    else
     insert into public.warehouse_inventory(company_id,warehouse_id,product_id,quantity_on_hand,average_cost) values(p_company_id,v_unit.warehouse_id,v_unit.product_id,1,0)
     on conflict(warehouse_id,product_id) do update set quantity_on_hand=public.warehouse_inventory.quantity_on_hand+1,updated_at=now();
     select average_cost into v_cost from public.warehouse_inventory where company_id=p_company_id and warehouse_id=v_unit.warehouse_id and product_id=v_unit.product_id;
     insert into public.warehouse_inventory_movements(company_id,warehouse_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,reference_id,notes,created_by)
     values(p_company_id,v_unit.warehouse_id,v_unit.product_id,'adjustment',1,coalesce(v_cost,0),'bag_unit',v_unit.id,'Repaired bag returned to sellable stock: '||v_unit.serial_code,auth.uid());
    end if;
   end if;
  when 'write_off' then
   if v_unit.status not in ('damaged','in_repair') then raise exception 'Only a damaged or repairing bag can be written off.'; end if;
   v_new_status:='write_off';
  else raise exception 'Invalid service event.';
 end case;
 insert into public.bag_unit_service_events(company_id,bag_unit_id,event_type,issue_category,description,service_provider,repair_cost,warranty_until,created_by)
 values(p_company_id,p_unit_id,p_event_type,nullif(btrim(p_issue_category),''),nullif(btrim(p_description),''),nullif(btrim(p_service_provider),''),p_repair_cost,p_warranty_until,auth.uid());
 update public.bag_units set status=v_new_status,inventory_counted=case when p_event_type='repair_completed' then true when p_event_type in ('write_off','damage_reported') then false else inventory_counted end,updated_at=now() where id=p_unit_id;
 return jsonb_build_object('serial_code',v_unit.serial_code,'old_status',v_unit.status,'new_status',v_new_status,'inventory_counted',case when p_event_type='repair_completed' then true else false end,'event_type',p_event_type);
end; $$;
revoke all on function public.pos_record_bag_service_event(uuid,uuid,text,text,text,text,numeric,date) from public,anon;
grant execute on function public.pos_record_bag_service_event(uuid,uuid,text,text,text,text,numeric,date) to authenticated;
create or replace function public.pos_return_bag_unit(
 p_company_id uuid,p_unit_id uuid,p_sale_id uuid,p_return_reason text,p_restock boolean,
 p_refund_amount numeric default 0,p_refund_status text default 'not_refunded',p_refund_method text default 'cash'
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_unit public.bag_units%rowtype; v_sale public.sales%rowtype; v_line public.sale_items%rowtype; v_cost numeric:=0; v_return_id uuid; v_payment_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'sales.manage') or not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'Sales and inventory permissions are required to process a return.'; end if;
 if nullif(btrim(p_return_reason),'') is null then raise exception 'Enter a return reason.'; end if;
 if p_refund_amount is null or p_refund_amount<0 then raise exception 'Refund amount cannot be negative.'; end if;
 if p_refund_status not in ('not_refunded','pending','refunded','store_credit') then raise exception 'Invalid refund status.'; end if;
 if p_refund_amount>0 and p_refund_status='refunded' and p_refund_method not in ('cash','bank','card','wallet','cheque','other') then raise exception 'Choose a valid refund method.'; end if;
 select * into v_unit from public.bag_units where id=p_unit_id and company_id=p_company_id for update;
 if not found or v_unit.status<>'sold' or v_unit.sale_id<>p_sale_id then raise exception 'This bag is not recorded as sold on the selected bill.'; end if;
 select * into v_sale from public.sales where id=p_sale_id and company_id=p_company_id and status='completed' for update;
 if not found or v_sale.branch_id<>v_unit.branch_id then raise exception 'Original completed sale was not found at this shop.'; end if;
 if not exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=v_sale.branch_id and bm.user_id=auth.uid()) and not public.is_company_owner(p_company_id) then raise exception 'You do not have access to the original shop.'; end if;
 select * into v_line from public.sale_items where company_id=p_company_id and sale_id=p_sale_id and product_id=v_unit.product_id limit 1;
 if not found then raise exception 'The original sale line was not found.'; end if;
 if p_refund_amount>round(v_line.line_total/nullif(v_line.quantity,0),2) then raise exception 'Refund cannot exceed the original net unit sale price.'; end if;
 if exists(select 1 from public.bag_unit_returns where company_id=p_company_id and bag_unit_id=p_unit_id and sale_id=p_sale_id) then raise exception 'This bag has already been returned against this bill.'; end if;
 if p_restock then
  update public.branch_inventory set quantity_on_hand=quantity_on_hand+1,updated_at=now() where company_id=p_company_id and branch_id=v_sale.branch_id and product_id=v_unit.product_id returning average_cost into v_cost;
  if not found then raise exception 'No stock row exists at the original shop; reconcile stock before restocking this return.'; end if;
  insert into public.stock_movements(company_id,branch_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,reference_id,notes,created_by)
  values(p_company_id,v_sale.branch_id,v_unit.product_id,'sale_return',1,coalesce(v_line.unit_cost,v_cost,0),'bag_return',p_unit_id,'Customer return of '||v_unit.serial_code,auth.uid());
  update public.bag_units set status='returned',inventory_counted=true,updated_at=now() where id=p_unit_id;
 else
  update public.bag_units set status='damaged',inventory_counted=false,updated_at=now() where id=p_unit_id;
  insert into public.bag_unit_service_events(company_id,bag_unit_id,event_type,issue_category,description,repair_cost,created_by)
  values(p_company_id,p_unit_id,'damage_reported','Customer return',p_return_reason,0,auth.uid());
 end if;
 insert into public.bag_unit_returns(company_id,bag_unit_id,sale_id,branch_id,return_reason,item_condition,restocked,refund_amount,refund_status,refund_method,created_by)
 values(p_company_id,p_unit_id,p_sale_id,v_sale.branch_id,btrim(p_return_reason),case when p_restock then 'resellable' else 'damaged' end,p_restock,p_refund_amount,p_refund_status,case when p_refund_amount>0 then p_refund_method end,auth.uid())
 returning id into v_return_id;
 if p_refund_amount>0 and p_refund_status='refunded' then
  insert into public.payments(company_id,branch_id,sale_id,direction,amount,payment_method,reference_number,notes,recorded_by)
  values(p_company_id,v_sale.branch_id,p_sale_id,'out',p_refund_amount,p_refund_method,'RETURN-'||v_return_id::text,'Refund for returned bag '||v_unit.serial_code,auth.uid())
  returning id into v_payment_id;
  update public.bag_unit_returns set refund_payment_id=v_payment_id where id=v_return_id;
 end if;
 return jsonb_build_object('return_id',v_return_id,'serial_code',v_unit.serial_code,'restocked',p_restock,'refund_amount',p_refund_amount,'refund_status',p_refund_status,'payment_id',v_payment_id);
end; $$;
revoke all on function public.pos_return_bag_unit(uuid,uuid,uuid,text,boolean,numeric,text,text) from public,anon;
grant execute on function public.pos_return_bag_unit(uuid,uuid,uuid,text,boolean,numeric,text,text) to authenticated;
create or replace function public.pos_mark_bag_unit_sold(p_company_id uuid,p_unit_id uuid,p_sale_id uuid)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_unit public.bag_units%rowtype; v_sale public.sales%rowtype; v_sold_count integer; v_sale_qty numeric;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'Inventory permission required to assign a serial to a sale.'; end if;
 select * into v_unit from public.bag_units where id=p_unit_id and company_id=p_company_id for update;
 if not found or v_unit.status not in ('in_stock','returned') then raise exception 'This serial is not available.'; end if;
 select * into v_sale from public.sales where id=p_sale_id and company_id=p_company_id and status='completed';
 if not found then raise exception 'Completed sale not found.'; end if;
 if v_unit.location_type<>'branch' or v_unit.branch_id<>v_sale.branch_id then raise exception 'This bag is not at the sale shop.'; end if;
 select coalesce(sum(si.quantity),0) into v_sale_qty from public.sale_items si where si.company_id=p_company_id and si.sale_id=p_sale_id and si.product_id=v_unit.product_id;
 if v_sale_qty<1 then raise exception 'Sale does not contain this product.'; end if;
 select count(*) into v_sold_count from public.bag_units u where u.company_id=p_company_id and u.sale_id=p_sale_id and u.product_id=v_unit.product_id and u.status='sold';
 if v_sold_count>=v_sale_qty then raise exception 'All units for this product on the selected bill already have serials assigned.'; end if;
 update public.bag_units set status='sold',inventory_counted=false,sale_id=p_sale_id,sold_at=now(),updated_at=now() where id=v_unit.id;
 return jsonb_build_object('serial_code',v_unit.serial_code,'sale_id',p_sale_id);
end; $$;
revoke all on function public.pos_mark_bag_unit_sold(uuid,uuid,uuid) from public,anon;
grant execute on function public.pos_mark_bag_unit_sold(uuid,uuid,uuid) to authenticated;
