-- Low-stock alerts per product colour and safe owner-only permanent product deletion.
alter table public.product_color_inventory
  add column if not exists low_stock_threshold numeric(14,2) not null default 5;

create or replace function public.ladybug_notify_color_low_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_name text;
  v_color_name text;
  v_location_name text;
  v_should_notify boolean := false;
begin
  if new.quantity_on_hand <= new.low_stock_threshold then
    if tg_op = 'INSERT' then
      v_should_notify := true;
    elsif old.quantity_on_hand > old.low_stock_threshold
       or old.low_stock_threshold is distinct from new.low_stock_threshold
       or old.location_type is distinct from new.location_type
       or old.branch_id is distinct from new.branch_id
       or old.warehouse_id is distinct from new.warehouse_id then
      v_should_notify := true;
    end if;
  end if;
  if not v_should_notify then return new; end if;

  select p.product_name, co.color_name into v_product_name, v_color_name
  from public.products p
  join public.product_color_options co on co.id = new.color_option_id
  where p.id = new.product_id and p.company_id = new.company_id;

  if new.location_type = 'branch' then
    select b.branch_name into v_location_name from public.branches b where b.id = new.branch_id;
  else
    select w.warehouse_name into v_location_name from public.warehouses w where w.id = new.warehouse_id;
  end if;

  insert into public.owner_notifications
    (company_id, user_id, title, message, notification_type, is_read, related_branch_id)
  select new.company_id, cm.user_id,
    'Low colour stock: ' || coalesce(v_color_name, 'Colour'),
    coalesce(v_product_name, 'Product') || ' · ' || coalesce(v_color_name, 'Colour') ||
      ' has ' || new.quantity_on_hand || ' left at ' || coalesce(v_location_name, 'location') ||
      ' (low-stock level: ' || new.low_stock_threshold || ').',
    'low_stock', false,
    case when new.location_type = 'branch' then new.branch_id else null end
  from public.company_members cm
  where cm.company_id = new.company_id and cm.is_active = true and cm.role = 'owner'
    and not exists (
      select 1 from public.owner_notifications n
      where n.company_id = new.company_id and n.user_id = cm.user_id
        and n.notification_type = 'low_stock'
        and n.title = 'Low colour stock: ' || coalesce(v_color_name, 'Colour')
        and n.message = coalesce(v_product_name, 'Product') || ' · ' || coalesce(v_color_name, 'Colour') ||
          ' has ' || new.quantity_on_hand || ' left at ' || coalesce(v_location_name, 'location') ||
          ' (low-stock level: ' || new.low_stock_threshold || ').'
        and n.created_at > now() - interval '10 minutes'
    );
  return new;
end;
$$;

drop trigger if exists trg_ladybug_notify_color_low_stock on public.product_color_inventory;
create trigger trg_ladybug_notify_color_low_stock
after insert or update of quantity_on_hand, low_stock_threshold, location_type, branch_id, warehouse_id
on public.product_color_inventory
for each row execute function public.ladybug_notify_color_low_stock();

revoke all on function public.ladybug_notify_color_low_stock() from public, anon, authenticated;

create or replace function public.pos_owner_permanently_delete_product(p_company_id uuid, p_product_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_product public.products%rowtype;
begin
  if auth.uid() is null or not public.is_company_owner(p_company_id) then
    raise exception 'Only the main business owner can permanently delete products.';
  end if;
  select * into v_product from public.products
  where id = p_product_id and company_id = p_company_id for update;
  if not found then raise exception 'Product not found.'; end if;
  if v_product.is_active then
    raise exception 'Delete the product first. Only deleted products can be permanently removed.';
  end if;
  if exists (select 1 from public.sale_items where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.purchase_items where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.bag_units where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.stock_movements where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.warehouse_receipts where company_id=p_company_id and product_id=p_product_id)
     or exists (select 1 from public.warehouse_inventory_movements where product_id=p_product_id) then
    raise exception 'This product has sales, purchase, barcode or stock-movement history. It is deleted from active lists, but permanent deletion is blocked to protect your records.';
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
