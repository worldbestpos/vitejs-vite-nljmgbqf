-- Legacy inactive rows should never reserve a SKU/barcode after deletion.
-- Only remove a matching inactive product if it has no operational history or remaining stock.
create or replace function public.pos_owner_cleanup_inactive_product_identifier(
  p_company_id uuid,
  p_sku text default null,
  p_barcode text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product record;
  v_deleted integer := 0;
begin
  if auth.uid() is null or not public.is_company_owner(p_company_id) then
    raise exception 'Only the main business owner can create products using this company.';
  end if;
  if nullif(trim(coalesce(p_sku,'')), '') is null and nullif(trim(coalesce(p_barcode,'')), '') is null then
    return jsonb_build_object('deleted_count',0);
  end if;

  for v_product in
    select id
    from public.products
    where company_id=p_company_id
      and is_active=false
      and (
        (nullif(trim(coalesce(p_sku,'')), '') is not null and lower(coalesce(sku,''))=lower(trim(p_sku)))
        or
        (nullif(trim(coalesce(p_barcode,'')), '') is not null and lower(coalesce(barcode,''))=lower(trim(p_barcode)))
      )
    for update
  loop
    perform public.pos_owner_permanently_delete_product(p_company_id, v_product.id);
    v_deleted := v_deleted + 1;
  end loop;

  return jsonb_build_object('deleted_count',v_deleted);
end;
$$;
revoke all on function public.pos_owner_cleanup_inactive_product_identifier(uuid,text,text) from public, anon;
grant execute on function public.pos_owner_cleanup_inactive_product_identifier(uuid,text,text) to authenticated;