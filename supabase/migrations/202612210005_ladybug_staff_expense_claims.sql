create table if not exists public.staff_expense_claims (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  submitted_by uuid not null references auth.users(id),
  expense_date date not null default current_date,
  reason text not null check (length(trim(reason)) > 0),
  description text,
  amount numeric(14,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

create index if not exists staff_expense_claims_company_branch_date_idx
  on public.staff_expense_claims(company_id, branch_id, expense_date desc);
create index if not exists staff_expense_claims_submitter_idx
  on public.staff_expense_claims(submitted_by, created_at desc);

alter table public.staff_expense_claims enable row level security;

drop policy if exists "Staff view own expense claims and owners view company claims" on public.staff_expense_claims;
create policy "Staff view own expense claims and owners view company claims"
  on public.staff_expense_claims for select to authenticated
  using (
    submitted_by = auth.uid()
    or exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_expense_claims.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
        and cm.role in ('owner','admin')
    )
  );

drop policy if exists "Staff submit own expense claims" on public.staff_expense_claims;
create policy "Staff submit own expense claims"
  on public.staff_expense_claims for insert to authenticated
  with check (
    submitted_by = auth.uid()
    and exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_expense_claims.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
    )
    and exists (
      select 1 from public.branches b
      where b.id = staff_expense_claims.branch_id
        and b.company_id = staff_expense_claims.company_id
        and b.is_active = true
    )
  );

drop policy if exists "Owners review staff expense claims" on public.staff_expense_claims;
create policy "Owners review staff expense claims"
  on public.staff_expense_claims for update to authenticated
  using (
    exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_expense_claims.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
        and cm.role in ('owner','admin')
    )
  )
  with check (
    exists (
      select 1 from public.company_members cm
      where cm.company_id = staff_expense_claims.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
        and cm.role in ('owner','admin')
    )
  );
