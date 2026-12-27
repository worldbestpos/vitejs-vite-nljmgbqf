-- Fix colour stock upserts by targeting the existing partial unique indexes.
-- This preserves one stock row per colour and location.
CREATE OR REPLACE FUNCTION public.pos_set_product_color_stock(
  p_company_id uuid,
  p_product_id uuid,
  p_color_option_id uuid,
  p_location_type text,
  p_branch_id uuid,
  p_warehouse_id uuid,
  p_quantity numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
    if not (public.is_company_owner(p_company_id) or exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=p_branch_id and bm.user_id=v_user)) then
      raise exception 'You do not have access to this shop.';
    end if;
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
    on conflict (color_option_id, branch_id) where location_type='branch'
    do update set quantity_on_hand=excluded.quantity_on_hand,updated_at=now();
  else
    if p_warehouse_id is null or p_branch_id is not null then raise exception 'Choose exactly one warehouse.'; end if;
    select * into v_wh from public.warehouses where id=p_warehouse_id and company_id=p_company_id and is_active for update;
    if not found then raise exception 'Active warehouse not found.'; end if;
    if not (public.is_company_owner(p_company_id) or exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=v_wh.branch_id and bm.user_id=v_user)) then
      raise exception 'You do not have access to this warehouse.';
    end if;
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
    on conflict (color_option_id, warehouse_id) where location_type='warehouse'
    do update set quantity_on_hand=excluded.quantity_on_hand,updated_at=now();
  end if;
  update public.product_color_options set is_available=(p_quantity>0) where id=p_color_option_id;
  return jsonb_build_object('product_id',p_product_id,'color',v_color.color_name,'previous_color_quantity',v_old,'new_color_quantity',p_quantity,'quantity_delta',v_delta);
end;
$function$;
