create table if not exists public.product_color_inventory (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  color_option_id uuid not null references public.product_color_options(id) on delete cascade,
  location_type text not null check (location_type in ('branch','warehouse')),
  branch_id uuid references public.branches(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id) on delete cascade,
  quantity_on_hand numeric not null default 0 check (quantity_on_hand >= 0),
  updated_at timestamptz not null default now(),
  check ((location_type='branch' and branch_id is not null and warehouse_id is null) or (location_type='warehouse' and warehouse_id is not null and branch_id is null)),
  unique (color_option_id, location_type, branch_id, warehouse_id)
);
alter table public.product_color_inventory enable row level security;
revoke all on public.product_color_inventory from public, anon, authenticated;
grant select on public.product_color_inventory to authenticated;
create policy product_color_inventory_read on public.product_color_inventory
for select to authenticated using (is_company_member(company_id));
create unique index if not exists product_color_inventory_branch_unique
on public.product_color_inventory(color_option_id, branch_id) where location_type='branch';
create unique index if not exists product_color_inventory_warehouse_unique
on public.product_color_inventory(color_option_id, warehouse_id) where location_type='warehouse';

create or replace function public.sync_product_color_available()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_color_id uuid;
begin
  v_color_id := coalesce(new.color_option_id, old.color_option_id);
  update public.product_color_options c
  set is_available = exists(select 1 from public.product_color_inventory i where i.color_option_id=v_color_id and i.quantity_on_hand>0)
  where c.id=v_color_id;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$;
revoke all on function public.sync_product_color_available() from public, anon, authenticated;
drop trigger if exists trg_sync_product_color_available on public.product_color_inventory;
create trigger trg_sync_product_color_available
after insert or update or delete on public.product_color_inventory
for each row execute function public.sync_product_color_available();

create or replace function public.pos_set_product_color_stock(
  p_company_id uuid, p_product_id uuid, p_color_option_id uuid,
  p_location_type text, p_branch_id uuid, p_warehouse_id uuid, p_quantity numeric
) returns jsonb
language plpgsql security definer set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_delta numeric;
  v_old numeric := 0;
  v_product public.products%rowtype;
  v_color public.product_color_options%rowtype;
  v_wh public.warehouses%rowtype;
  v_branch public.branches%rowtype;
  v_new_total numeric;
begin
  if v_user is null then raise exception 'Please sign in first.'; end if;
  if not public.has_company_permission(p_company_id,'inventory.manage')
     or not public.has_company_permission(p_company_id,'products.manage') then
    raise exception 'You need product and inventory permissions.';
  end if;
  if p_quantity is null or p_quantity < 0 then raise exception 'Stock quantity must be zero or greater.'; end if;
  if p_location_type not in ('branch','warehouse') then raise exception 'Choose a shop or warehouse.'; end if;
  select * into v_product from public.products where id=p_product_id and company_id=p_company_id and is_active for update;
  if not found then raise exception 'Product not found or inactive.'; end if;
  select * into v_color from public.product_color_options where id=p_color_option_id and product_id=p_product_id and company_id=p_company_id for update;
  if not found then raise exception 'Colour option not found.'; end if;
  if p_location_type='branch' then
    if p_branch_id is null or p_warehouse_id is not null then raise exception 'Choose exactly one shop.'; end if;
    select * into v_branch from public.branches where id=p_branch_id and company_id=p_company_id and is_active for update;
    if not found then raise exception 'Active shop not found.'; end if;
    if not (public.is_company_owner(p_company_id) or exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=p_branch_id and bm.user_id=v_user)) then raise exception 'You do not have access to this shop.'; end if;
    select quantity_on_hand into v_old from public.product_color_inventory where color_option_id=p_color_option_id and location_type='branch' and branch_id=p_branch_id for update;
    v_old:=coalesce(v_old,0); v_delta:=p_quantity-v_old;
    insert into public.branch_inventory(company_id,branch_id,product_id,quantity_on_hand,quantity_reserved,reorder_level,average_cost)
    values(p_company_id,p_branch_id,p_product_id,0,0,0,v_product.purchase_price)
    on conflict(branch_id,product_id) do nothing;
    select quantity_on_hand into v_new_total from public.branch_inventory where company_id=p_company_id and branch_id=p_branch_id and product_id=p_product_id for update;
    if coalesce(v_new_total,0)+v_delta < 0 then raise exception 'This colour stock adjustment would make total product stock negative.'; end if;
    update public.branch_inventory set quantity_on_hand=quantity_on_hand+v_delta,updated_at=now() where company_id=p_company_id and branch_id=p_branch_id and product_id=p_product_id;
    insert into public.stock_movements(company_id,branch_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,notes,created_by)
    select p_company_id,p_branch_id,p_product_id,'adjustment',v_delta,v_product.purchase_price,'color_stock','Colour: '||v_color.color_name,v_user where v_delta<>0;
    insert into public.product_color_inventory(company_id,product_id,color_option_id,location_type,branch_id,quantity_on_hand,updated_at)
    values(p_company_id,p_product_id,p_color_option_id,'branch',p_branch_id,p_quantity,now())
    on conflict do update set quantity_on_hand=excluded.quantity_on_hand,updated_at=now();
  else
    if p_warehouse_id is null or p_branch_id is not null then raise exception 'Choose exactly one warehouse.'; end if;
    select * into v_wh from public.warehouses where id=p_warehouse_id and company_id=p_company_id and is_active for update;
    if not found then raise exception 'Active warehouse not found.'; end if;
    if not (public.is_company_owner(p_company_id) or exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=v_wh.branch_id and bm.user_id=v_user)) then raise exception 'You do not have access to this warehouse.'; end if;
    select quantity_on_hand into v_old from public.product_color_inventory where color_option_id=p_color_option_id and location_type='warehouse' and warehouse_id=p_warehouse_id for update;
    v_old:=coalesce(v_old,0); v_delta:=p_quantity-v_old;
    insert into public.warehouse_inventory(company_id,warehouse_id,product_id,quantity_on_hand,quantity_reserved,reorder_level,average_cost)
    values(p_company_id,p_warehouse_id,p_product_id,0,0,0,v_product.purchase_price)
    on conflict(warehouse_id,product_id) do nothing;
    select quantity_on_hand into v_new_total from public.warehouse_inventory where company_id=p_company_id and warehouse_id=p_warehouse_id and product_id=p_product_id for update;
    if coalesce(v_new_total,0)+v_delta < 0 then raise exception 'This colour stock adjustment would make total product stock negative.'; end if;
    update public.warehouse_inventory set quantity_on_hand=quantity_on_hand+v_delta,updated_at=now() where company_id=p_company_id and warehouse_id=p_warehouse_id and product_id=p_product_id;
    insert into public.product_color_inventory(company_id,product_id,color_option_id,location_type,warehouse_id,quantity_on_hand,updated_at)
    values(p_company_id,p_product_id,p_color_option_id,'warehouse',p_warehouse_id,p_quantity,now())
    on conflict do update set quantity_on_hand=excluded.quantity_on_hand,updated_at=now();
  end if;
  return jsonb_build_object('product_id',p_product_id,'color',v_color.color_name,'previous_color_quantity',v_old,'new_color_quantity',p_quantity,'quantity_delta',v_delta);
end;
$$;
revoke all on function public.pos_set_product_color_stock(uuid,uuid,uuid,text,uuid,uuid,numeric) from public,anon;
grant execute on function public.pos_set_product_color_stock(uuid,uuid,uuid,text,uuid,uuid,numeric) to authenticated;
