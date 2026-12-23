-- Atomic stock transfer between active branches of one company.
-- Uses the existing branch_inventory and stock_movements tables.
create or replace function public.pos_transfer_stock(
  p_company_id uuid,
  p_source_branch_id uuid,
  p_destination_branch_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_source public.branch_inventory%rowtype;
  v_destination public.branch_inventory%rowtype;
  v_source_available numeric;
  v_unit_cost numeric;
  v_destination_quantity numeric;
  v_destination_cost numeric;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Transfer quantity must be greater than zero';
  end if;
  if p_source_branch_id = p_destination_branch_id then
    raise exception 'Source and destination must be different';
  end if;

  select cm.role into v_role
  from public.company_members cm
  where cm.company_id = p_company_id
    and cm.user_id = v_user_id
    and cm.is_active = true
  limit 1;

  if v_role is null then
    raise exception 'You are not an active member of this business';
  end if;

  if lower(v_role) not in ('owner', 'admin') then
    if not exists (
      select 1 from public.branch_memberships bm
      where bm.company_id = p_company_id
        and bm.user_id = v_user_id
        and bm.branch_id = p_source_branch_id
    ) or not exists (
      select 1 from public.branch_memberships bm
      where bm.company_id = p_company_id
        and bm.user_id = v_user_id
        and bm.branch_id = p_destination_branch_id
    ) then
      raise exception 'You must have access to both locations to transfer stock';
    end if;
  end if;

  if not exists (
    select 1 from public.branches
    where id = p_source_branch_id and company_id = p_company_id and is_active = true
  ) or not exists (
    select 1 from public.branches
    where id = p_destination_branch_id and company_id = p_company_id and is_active = true
  ) then
    raise exception 'Both locations must be active branches of this business';
  end if;

  perform 1 from public.products
  where id = p_product_id and company_id = p_company_id and is_active = true;
  if not found then
    raise exception 'Product not found in this business';
  end if;

  select * into v_source
  from public.branch_inventory
  where company_id = p_company_id
    and branch_id = p_source_branch_id
    and product_id = p_product_id
  for update;

  if not found then
    raise exception 'No stock record exists at the source location';
  end if;

  v_source_available := coalesce(v_source.quantity_on_hand, 0) - coalesce(v_source.quantity_reserved, 0);
  if v_source_available < p_quantity then
    raise exception 'Transfer quantity exceeds available source stock';
  end if;

  v_unit_cost := coalesce(v_source.average_cost, 0);

  update public.branch_inventory
  set quantity_on_hand = quantity_on_hand - p_quantity,
      updated_at = now()
  where id = v_source.id;

  select * into v_destination
  from public.branch_inventory
  where company_id = p_company_id
    and branch_id = p_destination_branch_id
    and product_id = p_product_id
  for update;

  if found then
    v_destination_quantity := coalesce(v_destination.quantity_on_hand, 0);
    v_destination_cost := case
      when v_destination_quantity + p_quantity > 0 then
        ((v_destination_quantity * coalesce(v_destination.average_cost, 0)) + (p_quantity * v_unit_cost))
        / (v_destination_quantity + p_quantity)
      else v_unit_cost
    end;

    update public.branch_inventory
    set quantity_on_hand = quantity_on_hand + p_quantity,
        average_cost = v_destination_cost,
        updated_at = now()
    where id = v_destination.id;
  else
    insert into public.branch_inventory (
      company_id, branch_id, product_id, quantity_on_hand,
      quantity_reserved, average_cost, reorder_level, updated_at
    ) values (
      p_company_id, p_destination_branch_id, p_product_id, p_quantity,
      0, v_unit_cost, 0, now()
    );
  end if;

  insert into public.stock_movements (
    company_id, branch_id, product_id, movement_type,
    quantity_delta, unit_cost, notes
  ) values
  (
    p_company_id, p_source_branch_id, p_product_id, 'transfer_out',
    -p_quantity, v_unit_cost,
    concat('Transfer to branch ', p_destination_branch_id, case when coalesce(p_notes, '') = '' then '' else ': ' || p_notes end)
  ),
  (
    p_company_id, p_destination_branch_id, p_product_id, 'transfer_in',
    p_quantity, v_unit_cost,
    concat('Transfer from branch ', p_source_branch_id, case when coalesce(p_notes, '') = '' then '' else ': ' || p_notes end)
  );
end;
$$;

revoke all on function public.pos_transfer_stock(uuid, uuid, uuid, uuid, numeric, text) from public;
grant execute on function public.pos_transfer_stock(uuid, uuid, uuid, uuid, numeric, text) to authenticated;
