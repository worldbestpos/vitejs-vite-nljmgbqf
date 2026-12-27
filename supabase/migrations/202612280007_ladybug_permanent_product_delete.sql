-- Fix owner product deletion and keep dashboard catalogue counts aligned with active products.
-- The owner RPC performs guarded permanent deletion; dependent operational/financial history blocks it.
create or replace function public.pos_owner_permanently_delete_product(p_company_id uuid, p_product_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product public.products%rowtype;
begin
  if auth.uid() is null or not public.is_company_owner(p_company_id) then
    raise exception 'Only the main business owner can permanently delete products.';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id and company_id = p_company_id
  for update;

  if not found then raise exception 'Product not found.'; end if;

  if exists (select 1 from public.sale_items where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.purchase_items where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.bag_units where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.stock_movements where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.warehouse_receipts where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.warehouse_inventory_movements where product_id=p_product_id) then
    raise exception 'This product has sales, purchase, barcode, warehouse receipt or stock-movement history. It cannot be permanently deleted because that history must be preserved.';
  end if;

  if exists (select 1 from public.branch_inventory where company_id=p_company_id and product_id=p_product_id and (quantity_on_hand <> 0 or quantity_reserved <> 0))
     or exists (select 1 from public.warehouse_inventory where company_id=p_company_id and product_id=p_product_id and (quantity_on_hand <> 0 or quantity_reserved <> 0)) then
    raise exception 'This product still has stock. Transfer or adjust the stock to zero before permanent deletion.';
  end if;

  delete from public.branch_inventory where company_id=p_company_id and product_id=p_product_id;
  delete from public.warehouse_inventory where company_id=p_company_id and product_id=p_product_id;
  delete from public.products where id=p_product_id and company_id=p_company_id;

  return jsonb_build_object('deleted', true, 'product_id', p_product_id, 'product_name', v_product.product_name);
end;
$$;

revoke all on function public.pos_owner_permanently_delete_product(uuid,uuid) from public, anon;
grant execute on function public.pos_owner_permanently_delete_product(uuid,uuid) to authenticated;
