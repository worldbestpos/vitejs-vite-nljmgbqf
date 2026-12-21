drop policy if exists bag_unit_returns_select on public.bag_unit_returns;
create policy bag_unit_returns_select on public.bag_unit_returns for select to authenticated using(
 public.is_company_member(company_id) and (public.has_company_permission(company_id,'sales.manage') or public.has_company_permission(company_id,'inventory.manage'))
);
