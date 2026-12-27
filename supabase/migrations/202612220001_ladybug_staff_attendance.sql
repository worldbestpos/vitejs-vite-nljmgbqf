create table if not exists public.staff_attendance (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  staff_user_id uuid not null references auth.users(id) on delete cascade,
  work_date date not null default current_date,
  check_in_at timestamptz,
  check_out_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_attendance_one_record_per_day unique(company_id, staff_user_id, work_date),
  constraint staff_attendance_checkout_after_checkin check (check_out_at is null or (check_in_at is not null and check_out_at >= check_in_at))
);

create index if not exists staff_attendance_company_date_idx
  on public.staff_attendance(company_id, work_date desc, branch_id);
create index if not exists staff_attendance_staff_date_idx
  on public.staff_attendance(staff_user_id, work_date desc);

alter table public.staff_attendance enable row level security;

drop policy if exists "Staff view own attendance and managers view company attendance" on public.staff_attendance;
create policy "Staff view own attendance and managers view company attendance"
  on public.staff_attendance for select to authenticated
  using (
    staff_user_id = auth.uid()
    or exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_attendance.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
        and cm.role in ('owner','admin')
    )
  );

drop policy if exists "Staff clock own attendance" on public.staff_attendance;
create policy "Staff clock own attendance"
  on public.staff_attendance for insert to authenticated
  with check (
    staff_user_id = auth.uid()
    and check_in_at is not null
    and check_out_at is null
    and exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_attendance.company_id
        and cm.user_id = auth.uid()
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
create policy "Staff clock out own attendance"
  on public.staff_attendance for update to authenticated
  using (
    staff_user_id = auth.uid()
    and check_out_at is null
    and exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_attendance.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
    )
  )
  with check (
    staff_user_id = auth.uid()
    and check_in_at is not null
    and check_out_at is not null
  );

drop policy if exists "Managers manage attendance records" on public.staff_attendance;
create policy "Managers manage attendance records"
  on public.staff_attendance for all to authenticated
  using (
    exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_attendance.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
        and cm.role in ('owner','admin')
    )
  )
  with check (
    exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_attendance.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
        and cm.role in ('owner','admin')
    )
  );
