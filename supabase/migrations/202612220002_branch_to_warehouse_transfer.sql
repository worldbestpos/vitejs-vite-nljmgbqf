-- LADYBUG Bags Store: atomic shop-to-central-warehouse transfer.
-- Additive function only; no existing records or tables are changed.
create or replace function public.pos_transfer_branch_to_warehouse(
  p_company_id uuid,
  p_source_branch_id uuid,
  p_warehouse_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_user uuid := auth.uid();
  v_wh public.warehouses%rowtype;
  v_src public.branch_inventory%rowtype;
  v_dst public.warehouse_inventory%rowtype;
  v_dst_qty numeric;
  v_dst_cost numeric;
  v_cost numeric;
begin
  if v_user is null then raise exception 'Please sign in first.'; end if;
  if not public.has_company_permission(p_company_id, 'inventory.manage') then
    raise exception 'You do not have permission to transfer stock.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Transfer quantity must be greater than zero.';
  end if;
  if not exists (
    select 1 from public.branches b
    where b.id = p_source_branch_id and b.company_id = p_company_id and b.is_active
      and (public.is_company_owner(p_company_id) or exists (
        select 1 from public.branch_memberships bm
        where bm.company_id = p_company_id and bm.branch_id = b.id and bm.user_id = v_user
      ))
  ) then raise exception 'You do not have access to the source shop.'; end if;

  select * into v_wh from public.warehouses
  where id = p_warehouse_id and company_id = p_company_id and is_active
  for update;
  if not found then raise exception 'Active warehouse not found.'; end if;
  if not (public.is_company_owner(p_company_id) or exists (
    select 1 from public.branch_memberships bm
    where bm.company_id = p_company_id and bm.branch_id = v_wh.branch_id and bm.user_id = v_user
  )) then raise exception 'You do not have access to the destination warehouse.'; end if;

  if not exists (
    select 1 from public.products p
    where p.id = p_product_id and p.company_id = p_company_id and p.is_active
  ) then raise exception 'Product not found or inactive.'; end if;

  -- Serialize transfers of the same product to prevent concurrent quantity/cost races.
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text || ':' || p_product_id::text, 0));

  select * into v_src from public.branch_inventory
  where company_id = p_company_id and branch_id = p_source_branch_id and product_id = p_product_id
  for update;
  if not found then raise exception 'No stock record exists at the source shop.'; end if;
  if coalesce(v_src.quantity_on_hand, 0) - coalesce(v_src.quantity_reserved, 0) < p_quantity then
    raise exception 'Transfer quantity exceeds available shop stock.';
  end if;
  v_cost := coalesce(v_src.average_cost, 0);

  update public.branch_inventory
  set quantity_on_hand = quantity_on_hand - p_quantity, updated_at = now()
  where id = v_src.id;

  insert into public.warehouse_inventory(
    company_id, warehouse_id, product_id, quantity_on_hand, quantity_reserved, reorder_level, average_cost, updated_at
  ) values (p_company_id, p_warehouse_id, p_product_id, 0, 0, 0, v_cost, now())
  on conflict (warehouse_id, product_id) do nothing;

  select * into v_dst from public.warehouse_inventory
  where company_id = p_company_id and warehouse_id = p_warehouse_id and product_id = p_product_id
  for update;
  v_dst_qty := coalesce(v_dst.quantity_on_hand, 0);
  v_dst_cost := case when v_dst_qty + p_quantity > 0
    then round(((v_dst_qty * coalesce(v_dst.average_cost, 0)) + (p_quantity * v_cost)) / (v_dst_qty + p_quantity), 4)
    else v_cost end;

  update public.warehouse_inventory
  set quantity_on_hand = v_dst_qty + p_quantity, average_cost = v_dst_cost, updated_at = now()
  where id = v_dst.id;

  insert into public.stock_movements(
    company_id, branch_id, product_id, movement_type, quantity_delta, unit_cost, reference_type, notes, created_by
  ) values
  (p_company_id, p_source_branch_id, p_product_id, 'transfer_out', -p_quantity, v_cost, 'warehouse_transfer',
   'Shop ' || p_source_branch_id || ' → warehouse ' || v_wh.warehouse_name ||
   case when coalesce(p_notes, '') = '' then '' else ': ' || p_notes end, v_user),
  (p_company_id, v_wh.branch_id, p_product_id, 'transfer_in', p_quantity, v_cost, 'warehouse_transfer',
   'Shop ' || p_source_branch_id || ' → warehouse ' || v_wh.warehouse_name ||
   case when coalesce(p_notes, '') = '' then '' else ': ' || p_notes end, v_user);

  return jsonb_build_object(
    'quantity', p_quantity, 'unit_cost', v_cost, 'total_cost', round(p_quantity * v_cost, 2),
    'new_warehouse_average_cost', v_dst_cost
  );
end;
$function$;

revoke all on function public.pos_transfer_branch_to_warehouse(uuid, uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function public.pos_transfer_branch_to_warehouse(uuid, uuid, uuid, uuid, numeric, text) to authenticated;
