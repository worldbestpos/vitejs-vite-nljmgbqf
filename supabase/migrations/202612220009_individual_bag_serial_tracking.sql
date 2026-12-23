create table if not exists public.bag_units (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 product_id uuid not null references public.products(id),
 serial_code text not null,
 location_type text not null check (location_type in ('warehouse','branch')),
 warehouse_id uuid references public.warehouses(id),
 branch_id uuid references public.branches(id),
 status text not null default 'in_stock' check (status in ('in_stock','sold','damaged','returned')),
 sale_id uuid references public.sales(id),
 registered_at timestamptz not null default now(),
 sold_at timestamptz,
 notes text,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint bag_units_location_check check (
  (location_type='warehouse' and warehouse_id is not null and branch_id is null)
  or (location_type='branch' and branch_id is not null and warehouse_id is null)
 )
);
create unique index if not exists bag_units_company_serial_uidx on public.bag_units(company_id,upper(serial_code));
create index if not exists bag_units_location_product_idx on public.bag_units(company_id,location_type,warehouse_id,branch_id,product_id,status);
alter table public.bag_units enable row level security;
grant select,insert,update on public.bag_units to authenticated;
drop policy if exists bag_units_select on public.bag_units;
create policy bag_units_select on public.bag_units for select to authenticated using (
 public.is_company_member(company_id) and (
  public.is_company_owner(company_id)
  or (location_type='branch' and exists(select 1 from public.branch_memberships bm where bm.company_id=bag_units.company_id and bm.branch_id=bag_units.branch_id and bm.user_id=auth.uid()))
  or (location_type='warehouse' and exists(select 1 from public.warehouses w join public.branch_memberships bm on bm.company_id=w.company_id and bm.branch_id=w.branch_id where w.id=bag_units.warehouse_id and w.company_id=bag_units.company_id and bm.user_id=auth.uid()))
 )
);
drop policy if exists bag_units_insert on public.bag_units;
create policy bag_units_insert on public.bag_units for insert to authenticated with check (
 public.has_company_permission(company_id,'inventory.manage') and (
  public.is_company_owner(company_id)
  or (location_type='branch' and exists(select 1 from public.branch_memberships bm where bm.company_id=bag_units.company_id and bm.branch_id=bag_units.branch_id and bm.user_id=auth.uid()))
  or (location_type='warehouse' and exists(select 1 from public.warehouses w join public.branch_memberships bm on bm.company_id=w.company_id and bm.branch_id=w.branch_id where w.id=bag_units.warehouse_id and w.company_id=bag_units.company_id and bm.user_id=auth.uid()))
 )
);
drop policy if exists bag_units_update on public.bag_units;
create policy bag_units_update on public.bag_units for update to authenticated using (
 public.has_company_permission(company_id,'inventory.manage') and (
  public.is_company_owner(company_id)
  or (location_type='branch' and exists(select 1 from public.branch_memberships bm where bm.company_id=bag_units.company_id and bm.branch_id=bag_units.branch_id and bm.user_id=auth.uid()))
  or (location_type='warehouse' and exists(select 1 from public.warehouses w join public.branch_memberships bm on bm.company_id=w.company_id and bm.branch_id=w.branch_id where w.id=bag_units.warehouse_id and w.company_id=bag_units.company_id and bm.user_id=auth.uid()))
 )
) with check (
 public.has_company_permission(company_id,'inventory.manage') and (
  public.is_company_owner(company_id)
  or (location_type='branch' and exists(select 1 from public.branch_memberships bm where bm.company_id=bag_units.company_id and bm.branch_id=bag_units.branch_id and bm.user_id=auth.uid()))
  or (location_type='warehouse' and exists(select 1 from public.warehouses w join public.branch_memberships bm on bm.company_id=w.company_id and bm.branch_id=w.branch_id where w.id=bag_units.warehouse_id and w.company_id=bag_units.company_id and bm.user_id=auth.uid()))
 )
);
create or replace function public.pos_register_bag_units(p_company_id uuid,p_product_id uuid,p_location_type text,p_location_id uuid,p_serial_codes text[],p_notes text default null)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_count integer; v_available numeric; v_registered numeric; v_branch_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'Inventory permission required.'; end if;
 if p_serial_codes is null or cardinality(p_serial_codes)<1 or cardinality(p_serial_codes)>500 then raise exception 'Scan between 1 and 500 serial numbers.'; end if;
 if exists(select 1 from unnest(p_serial_codes) s where nullif(btrim(s),'') is null) then raise exception 'Serial numbers cannot be blank.'; end if;
 if (select count(distinct upper(btrim(s))) from unnest(p_serial_codes) s)<>cardinality(p_serial_codes) then raise exception 'Duplicate serial numbers in this scan.'; end if;
 if exists(select 1 from unnest(p_serial_codes) s where length(btrim(s))>100) then raise exception 'Serial numbers must be 100 characters or fewer.'; end if;
 if not exists(select 1 from public.products p where p.id=p_product_id and p.company_id=p_company_id and p.is_active) then raise exception 'Product not found.'; end if;
 if p_location_type='warehouse' then
  select w.branch_id into v_branch_id from public.warehouses w where w.id=p_location_id and w.company_id=p_company_id and w.is_active;
  if not found then raise exception 'Warehouse not found.'; end if;
  if not (public.is_company_owner(p_company_id) or exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=v_branch_id and bm.user_id=auth.uid())) then raise exception 'No access to this warehouse.'; end if;
  select coalesce(quantity_on_hand,0)-coalesce(quantity_reserved,0) into v_available from public.warehouse_inventory where company_id=p_company_id and warehouse_id=p_location_id and product_id=p_product_id for update;
 elsif p_location_type='branch' then
  if not exists(select 1 from public.branches b where b.id=p_location_id and b.company_id=p_company_id and b.is_active) then raise exception 'Shop not found.'; end if;
  if not (public.is_company_owner(p_company_id) or exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=p_location_id and bm.user_id=auth.uid())) then raise exception 'No access to this shop.'; end if;
  select coalesce(quantity_on_hand,0)-coalesce(quantity_reserved,0) into v_available from public.branch_inventory where company_id=p_company_id and branch_id=p_location_id and product_id=p_product_id for update;
 else raise exception 'Choose warehouse or shop location.'; end if;
 if v_available is null then raise exception 'No stock record exists at this location.'; end if;
 select count(*) into v_registered from public.bag_units u where u.company_id=p_company_id and u.product_id=p_product_id and u.status in ('in_stock','returned') and ((p_location_type='warehouse' and u.warehouse_id=p_location_id) or (p_location_type='branch' and u.branch_id=p_location_id));
 v_count:=cardinality(p_serial_codes);
 if v_count>v_available-v_registered then raise exception 'Only % unregistered stock units are available here.', greatest(v_available-v_registered,0); end if;
 insert into public.bag_units(company_id,product_id,serial_code,location_type,warehouse_id,branch_id,notes,created_by)
 select p_company_id,p_product_id,btrim(s),p_location_type,case when p_location_type='warehouse' then p_location_id end,case when p_location_type='branch' then p_location_id end,p_notes,auth.uid() from unnest(p_serial_codes) s;
 return jsonb_build_object('registered',v_count);
end; $$;
revoke all on function public.pos_register_bag_units(uuid,uuid,text,uuid,text[],text) from public,anon;
grant execute on function public.pos_register_bag_units(uuid,uuid,text,uuid,text[],text) to authenticated;
create or replace function public.pos_transfer_bag_unit(p_company_id uuid,p_unit_id uuid,p_destination_type text,p_destination_id uuid,p_notes text default null)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_unit public.bag_units%rowtype; v_result jsonb; v_wh_branch uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'Inventory permission required.'; end if;
 select * into v_unit from public.bag_units where id=p_unit_id and company_id=p_company_id for update;
 if not found or v_unit.status not in ('in_stock','returned') then raise exception 'Available bag serial not found.'; end if;
 if p_destination_type='branch' then
  if not exists(select 1 from public.branches where id=p_destination_id and company_id=p_company_id and is_active) then raise exception 'Destination shop not found.'; end if;
 elsif p_destination_type='warehouse' then
  select branch_id into v_wh_branch from public.warehouses where id=p_destination_id and company_id=p_company_id and is_active;
  if not found then raise exception 'Destination warehouse not found.'; end if;
 else raise exception 'Invalid destination.'; end if;
 if v_unit.location_type='warehouse' and p_destination_type='branch' then
  v_result:=public.pos_transfer_warehouse_stock(p_company_id,v_unit.warehouse_id,p_destination_id,v_unit.product_id,1,p_notes);
 elsif v_unit.location_type='branch' and p_destination_type='warehouse' then
  v_result:=public.pos_transfer_branch_to_warehouse(p_company_id,v_unit.branch_id,p_destination_id,v_unit.product_id,1,p_notes);
 elsif v_unit.location_type='branch' and p_destination_type='branch' then
  perform public.pos_transfer_stock(p_company_id,v_unit.branch_id,p_destination_id,v_unit.product_id,1,p_notes);
 else raise exception 'Bag is already at that warehouse.'; end if;
 update public.bag_units set location_type=p_destination_type,warehouse_id=case when p_destination_type='warehouse' then p_destination_id end,branch_id=case when p_destination_type='branch' then p_destination_id end,updated_at=now(),notes=coalesce(p_notes,notes) where id=v_unit.id;
 return jsonb_build_object('serial_code',v_unit.serial_code,'destination_type',p_destination_type,'destination_id',p_destination_id,'transfer',v_result);
end; $$;
revoke all on function public.pos_transfer_bag_unit(uuid,uuid,text,uuid,text) from public,anon;
grant execute on function public.pos_transfer_bag_unit(uuid,uuid,text,uuid,text) to authenticated;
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
 update public.bag_units set status='sold',sale_id=p_sale_id,sold_at=now(),updated_at=now() where id=v_unit.id;
 return jsonb_build_object('serial_code',v_unit.serial_code,'sale_id',p_sale_id);
end; $$;
revoke all on function public.pos_mark_bag_unit_sold(uuid,uuid,uuid) from public,anon;
grant execute on function public.pos_mark_bag_unit_sold(uuid,uuid,uuid) to authenticated;
