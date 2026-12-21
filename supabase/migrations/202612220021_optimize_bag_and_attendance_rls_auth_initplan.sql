-- Improve RLS policy planning by evaluating auth.uid() once per statement.
-- Preserve the existing access rules exactly.
drop policy if exists bag_units_insert on public.bag_units;
create policy bag_units_insert on public.bag_units
for insert to authenticated
with check (
  has_company_permission(company_id, 'inventory.manage')
  and (
    is_company_owner(company_id)
    or (
      location_type = 'branch'
      and exists (
        select 1 from public.branch_memberships bm
        where bm.company_id = bag_units.company_id
          and bm.branch_id = bag_units.branch_id
          and bm.user_id = (select auth.uid())
      )
    )
    or (
      location_type = 'warehouse'
      and exists (
        select 1 from public.warehouses w
        join public.branch_memberships bm
          on bm.company_id = w.company_id and bm.branch_id = w.branch_id
        where w.id = bag_units.warehouse_id
          and w.company_id = bag_units.company_id
          and bm.user_id = (select auth.uid())
      )
    )
  )
);

drop policy if exists bag_units_select on public.bag_units;
create policy bag_units_select on public.bag_units
for select to authenticated
using (
  is_company_member(company_id)
  and (
    is_company_owner(company_id)
    or (
      location_type = 'branch'
      and exists (
        select 1 from public.branch_memberships bm
        where bm.company_id = bag_units.company_id
          and bm.branch_id = bag_units.branch_id
          and bm.user_id = (select auth.uid())
      )
    )
    or (
      location_type = 'warehouse'
      and exists (
        select 1
        from public.warehouses w
        join public.branch_memberships bm
          on bm.company_id = w.company_id and bm.branch_id = w.branch_id
        where w.id = bag_units.warehouse_id
          and w.company_id = bag_units.company_id
          and bm.user_id = (select auth.uid())
      )
    )
  )
);

drop policy if exists bag_units_update on public.bag_units;
create policy bag_units_update on public.bag_units
for update to authenticated
using (
  has_company_permission(company_id, 'inventory.manage')
  and (
    is_company_owner(company_id)
    or (
      location_type = 'branch'
      and exists (
        select 1 from public.branch_memberships bm
        where bm.company_id = bag_units.company_id
          and bm.branch_id = bag_units.branch_id
          and bm.user_id = (select auth.uid())
      )
    )
    or (
      location_type = 'warehouse'
      and exists (
        select 1
        from public.warehouses w
        join public.branch_memberships bm
          on bm.company_id = w.company_id and bm.branch_id = w.branch_id
        where w.id = bag_units.warehouse_id
          and w.company_id = bag_units.company_id
          and bm.user_id = (select auth.uid())
      )
    )
  )
)
with check (
  has_company_permission(company_id, 'inventory.manage')
  and (
    is_company_owner(company_id)
    or (
      location_type = 'branch'
      and exists (
        select 1 from public.branch_memberships bm
        where bm.company_id = bag_units.company_id
          and bm.branch_id = bag_units.branch_id
          and bm.user_id = (select auth.uid())
      )
    )
    or (
      location_type = 'warehouse'
      and exists (
        select 1
        from public.warehouses w
        join public.branch_memberships bm
          on bm.company_id = w.company_id and bm.branch_id = w.branch_id
        where w.id = bag_units.warehouse_id
          and w.company_id = bag_units.company_id
          and bm.user_id = (select auth.uid())
      )
    )
  )
);

drop policy if exists "Staff clock own attendance" on public.staff_attendance;
create policy "Staff clock own attendance" on public.staff_attendance
for insert to authenticated
with check (
  staff_user_id = (select auth.uid())
  and check_in_at is not null
  and check_out_at is null
  and exists (
    select 1 from public.company_members cm
    where cm.company_id = staff_attendance.company_id
      and cm.user_id = (select auth.uid())
      and cm.is_active = true
  )
  and exists (
    select 1 from public.branches b
    where b.id = staff_attendance.branch_id
      and b.company_id = staff_attendance.company_id
      and b.is_active = true
  )
);

drop policy if exists "Staff clock out own attendance" on public.staff_attendance;
create policy "Staff clock out own attendance" on public.staff_attendance
for update to authenticated
using (
  staff_user_id = (select auth.uid())
  and check_out_at is null
)
with check (
  staff_user_id = (select auth.uid())
  and check_in_at is not null
  and check_out_at is not null
);

drop policy if exists "Staff view own or permitted attendance" on public.staff_attendance;
create policy "Staff view own or permitted attendance" on public.staff_attendance
for select to authenticated
using (
  staff_user_id = (select auth.uid())
  or has_company_permission(company_id, 'attendance.view')
  or has_company_permission(company_id, 'attendance.manage')
);
