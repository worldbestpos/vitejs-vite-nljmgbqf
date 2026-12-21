do $$ begin
 if not exists(select 1 from pg_constraint where conname='bag_units_serial_code_format_check' and conrelid='public.bag_units'::regclass) then
  alter table public.bag_units add constraint bag_units_serial_code_format_check check (serial_code=upper(btrim(serial_code)) and serial_code ~ '^[A-Z0-9 .$/+%-]+$');
 end if;
end $$;
create or replace function public.pos_register_bag_units(p_company_id uuid,p_product_id uuid,p_location_type text,p_location_id uuid,p_serial_codes text[],p_notes text default null)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_count integer; v_available numeric; v_registered numeric; v_branch_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'Inventory permission required.'; end if;
 if p_serial_codes is null or cardinality(p_serial_codes)<1 or cardinality(p_serial_codes)>500 then raise exception 'Scan between 1 and 500 serial numbers.'; end if;
 if exists(select 1 from unnest(p_serial_codes) s where nullif(btrim(s),'') is null) then raise exception 'Serial numbers cannot be blank.'; end if;
 if exists(select 1 from unnest(p_serial_codes) s where upper(btrim(s)) !~ '^[A-Z0-9 .$/+%-]+$') then raise exception 'Use barcode-safe characters only: A-Z, 0-9, space, dot, slash, plus, percent, dollar or hyphen.'; end if;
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
 select p_company_id,p_product_id,upper(btrim(s)),p_location_type,case when p_location_type='warehouse' then p_location_id end,case when p_location_type='branch' then p_location_id end,p_notes,auth.uid() from unnest(p_serial_codes) s;
 return jsonb_build_object('registered',v_count);
end; $$;
revoke all on function public.pos_register_bag_units(uuid,uuid,text,uuid,text[],text) from public,anon;
grant execute on function public.pos_register_bag_units(uuid,uuid,text,uuid,text[],text) to authenticated;