
alter table public.sale_items
  add column if not exists color_option_id uuid references public.product_color_options(id) on delete set null,
  add column if not exists color_name_snapshot text;

do $migration$
declare
  v_def text;
  v_loop text := E'for v_item in\n    select x.product_id, sum(x.quantity)::numeric as quantity\n    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)\n    group by x.product_id\n  loop';
  v_variant_loop text := E'for v_item in\n    select x.product_id, x.color_option_id, sum(x.quantity)::numeric as quantity\n    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, color_option_id uuid)\n    group by x.product_id, x.color_option_id\n  loop';
  v_insert_old text := E'insert into public.sale_items (\n      company_id, branch_id, sale_id, product_id, product_name_snapshot,\n      sku_snapshot, quantity, unit_price, unit_cost, discount_amount, tax_amount, line_total\n    ) values (\n      p_company_id, p_branch_id, v_sale_id, v_product.id, v_product.product_name,\n      v_product.sku, v_item.quantity, v_product.selling_price, v_product.purchase_price,\n      0, v_line_tax, v_line_total\n    );';
  v_insert_new text := E'insert into public.sale_items (\n      company_id, branch_id, sale_id, product_id, product_name_snapshot,\n      sku_snapshot, quantity, unit_price, unit_cost, discount_amount, tax_amount, line_total,\n      color_option_id, color_name_snapshot\n    ) values (\n      p_company_id, p_branch_id, v_sale_id, v_product.id, v_product.product_name,\n      v_product.sku, v_item.quantity, v_product.selling_price, v_product.purchase_price,\n      0, v_line_tax, v_line_total, v_item.color_option_id,\n      (select co.color_name from public.product_color_options co where co.id = v_item.color_option_id)\n    );';
  v_pos integer;
  v_first integer;
  v_second integer;
begin
  v_def := pg_get_functiondef('public.pos_create_sale(uuid,uuid,uuid,jsonb,numeric,text)'::regprocedure);
  v_def := replace(v_def, 'v_credit_id uuid;', E'v_credit_id uuid;\n  v_color_name text;');
  if position('v_color_name text;' in v_def) = 0 then raise exception 'Could not add colour local variable to sale function.'; end if;
  v_def := replace(v_def,
    E'  v_total := round(v_subtotal + v_tax, 2);',
    E'  -- Validate each selected colour against stock at this shop.\n  for v_item in\n    select x.product_id, x.color_option_id, sum(x.quantity)::numeric as quantity\n    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, color_option_id uuid)\n    where x.color_option_id is not null\n    group by x.product_id, x.color_option_id\n  loop\n    select co.color_name into v_color_name from public.product_color_options co\n    where co.id = v_item.color_option_id and co.product_id = v_item.product_id and co.company_id = p_company_id;\n    if not found then raise exception ''Selected colour does not belong to this product.''; end if;\n    select quantity_on_hand into v_on_hand from public.product_color_inventory\n    where company_id = p_company_id and product_id = v_item.product_id and color_option_id = v_item.color_option_id\n      and location_type = ''branch'' and branch_id = p_branch_id for update;\n    if not found or v_on_hand < v_item.quantity then\n      raise exception ''Insufficient colour stock for %. Available: %, requested: %.'', v_color_name, coalesce(v_on_hand,0), v_item.quantity;\n    end if;\n  end loop;\n  if exists (select 1 from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, color_option_id uuid)\n    join public.product_color_inventory pci on pci.product_id=x.product_id and pci.company_id=p_company_id\n      and pci.location_type=''branch'' and pci.branch_id=p_branch_id where x.color_option_id is null) then\n    raise exception ''Select a colour for this product before completing the sale.'';\n  end if;\n\n  v_total := round(v_subtotal + v_tax, 2);');
  if position('Validate each selected colour against stock' in v_def) = 0 then raise exception 'Could not add colour stock validation.'; end if;
  v_first := strpos(v_def, v_loop);
  if v_first = 0 then raise exception 'Could not find first product loop.'; end if;
  v_second := strpos(substr(v_def, v_first + length(v_loop)), v_loop);
  if v_second = 0 then raise exception 'Could not find second product loop.'; end if;
  v_pos := v_first + length(v_loop) + v_second - 1;
  v_def := overlay(v_def placing v_variant_loop from v_pos for length(v_loop));
  if position(v_insert_old in v_def) = 0 then raise exception 'Could not find sale item insert block.'; end if;
  v_def := replace(v_def, v_insert_old, v_insert_new);
  v_def := replace(v_def,
    E'      insert into public.stock_movements (',
    E'      if v_item.color_option_id is not null then\n        update public.product_color_inventory\n        set quantity_on_hand = quantity_on_hand - v_item.quantity, updated_at = now()\n        where company_id = p_company_id and product_id = v_product.id and color_option_id = v_item.color_option_id\n          and location_type = ''branch'' and branch_id = p_branch_id;\n      end if;\n\n      insert into public.stock_movements (');
  if position('update public.product_color_inventory' in v_def) = 0 then raise exception 'Could not add colour stock deduction.'; end if;
  execute v_def;
end;
$migration$;
