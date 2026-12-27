drop policy if exists warehouse_inventory_movements_select on public.warehouse_inventory_movements;
create policy warehouse_inventory_movements_select on public.warehouse_inventory_movements for select to authenticated using(
 public.is_company_owner(company_id) or exists(select 1 from public.warehouses w join public.branch_memberships bm on bm.company_id=w.company_id and bm.branch_id=w.branch_id where w.id=warehouse_inventory_movements.warehouse_id and w.company_id=warehouse_inventory_movements.company_id and bm.user_id=(select auth.uid()))
);
drop policy if exists warehouse_inventory_movements_insert on public.warehouse_inventory_movements;
create policy warehouse_inventory_movements_insert on public.warehouse_inventory_movements for insert to authenticated with check(
 public.has_company_permission(company_id,'inventory.manage') and
 (public.is_company_owner(company_id) or exists(select 1 from public.warehouses w join public.branch_memberships bm on bm.company_id=w.company_id and bm.branch_id=w.branch_id where w.id=warehouse_inventory_movements.warehouse_id and w.company_id=warehouse_inventory_movements.company_id and bm.user_id=(select auth.uid())))
);
drop policy if exists bag_unit_returns_select on public.bag_unit_returns;
create policy bag_unit_returns_select on public.bag_unit_returns for select to authenticated using(
 (public.has_company_permission(company_id,'sales.manage') or public.has_company_permission(company_id,'inventory.manage')) and
 (public.is_company_owner(company_id) or exists(select 1 from public.branch_memberships bm where bm.company_id=bag_unit_returns.company_id and bm.branch_id=bag_unit_returns.branch_id and bm.user_id=(select auth.uid())))
);