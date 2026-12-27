-- Daily cashier cash-up records. Each signed-in staff member can submit
-- one closing per shop and business date; company owners can review all closings.
create table if not exists public.daily_cash_closings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  business_date date not null,
  staff_user_id uuid not null references auth.users(id),
  expected_cash numeric(14,2) not null default 0 check (expected_cash >= 0),
  counted_cash numeric(14,2) not null check (counted_cash >= 0),
  cash_difference numeric(14,2) generated always as (counted_cash - expected_cash) stored,
  notes text,
  created_at timestamptz not null default now(),
  unique(company_id, branch_id, business_date, staff_user_id)
);

create index if not exists daily_cash_closings_company_branch_date_idx
  on public.daily_cash_closings(company_id, branch_id, business_date desc);

alter table public.daily_cash_closings enable row level security;

drop policy if exists "Staff can view own cash closings and owners can view company closings" on public.daily_cash_closings;
create policy "Staff can view own cash closings and owners can view company closings"
  on public.daily_cash_closings for select to authenticated
  using (
    staff_user_id = auth.uid()
    or exists (
      select 1 from public.company_members cm
      where cm.company_id = daily_cash_closings.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
        and cm.role in ('owner', 'admin')
    )
  );

drop policy if exists "Staff can create own cash closings" on public.daily_cash_closings;
create policy "Staff can create own cash closings"
  on public.daily_cash_closings for insert to authenticated
  with check (
    staff_user_id = auth.uid()
    and exists (
      select 1 from public.company_members cm
      where cm.company_id = daily_cash_closings.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
    )
  );

drop policy if exists "Staff can update own cash closings" on public.daily_cash_closings;
create policy "Staff can update own cash closings"
  on public.daily_cash_closings for update to authenticated
  using (
    staff_user_id = auth.uid()
    and exists (
      select 1 from public.company_members cm
      where cm.company_id = daily_cash_closings.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
    )
  )
  with check (
    staff_user_id = auth.uid()
    and exists (
      select 1 from public.company_members cm
      where cm.company_id = daily_cash_closings.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
    )
  );
