-- Consolidate overlapping permissive policies without changing who can access rows.
drop policy if exists "Permitted managers manage attendance" on public.staff_attendance;

drop policy if exists "Staff clock own attendance" on public.staff_attendance;
create policy "Staff clock own attendance" on public.staff_attendance
for insert to authenticated
with check (
  has_company_permission(company_id, 'attendance.manage')
  or (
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
  )
);

drop policy if exists "Staff clock out own attendance" on public.staff_attendance;
create policy "Staff clock out own attendance" on public.staff_attendance
for update to authenticated
using (
  has_company_permission(company_id, 'attendance.manage')
  or (
    staff_user_id = (select auth.uid())
    and check_out_at is null
  )
)
with check (
  has_company_permission(company_id, 'attendance.manage')
  or (
    staff_user_id = (select auth.uid())
    and check_in_at is not null
    and check_out_at is not null
  )
);

drop policy if exists "Staff view own or permitted attendance" on public.staff_attendance;
create policy "Staff view own or permitted attendance" on public.staff_attendance
for select to authenticated
using (
  staff_user_id = (select auth.uid())
  or has_company_permission(company_id, 'attendance.view')
  or has_company_permission(company_id, 'attendance.manage')
);

create policy "Permitted managers delete attendance" on public.staff_attendance
for delete to authenticated
using (has_company_permission(company_id, 'attendance.manage'));

drop policy if exists profiles_select_company_members on public.profiles;
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own_or_company_owner on public.profiles
for select to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1
    from public.company_members m
    where m.user_id = profiles.id
      and is_company_owner(m.company_id)
  )
);
