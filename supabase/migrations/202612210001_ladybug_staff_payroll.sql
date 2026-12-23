-- LADYBUG Bags Store staff earnings ledger. Take a backup before applying.
create table if not exists public.staff_compensation_settings (
 company_id uuid not null references public.companies(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 monthly_salary numeric(14,2) not null default 0 check(monthly_salary>=0),
 salary_day smallint not null default 30 check(salary_day between 1 and 31),
 currency text not null default 'NPR',
 updated_at timestamptz not null default now(),
 primary key(company_id,user_id)
);
create table if not exists public.staff_ledger_entries (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 entry_type text not null check(entry_type in ('salary','bonus','advance','deduction','salary_paid')),
 amount numeric(14,2) not null check(amount>0),
 currency text not null default 'NPR',
 entry_date date not null default current_date,
 note text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create index if not exists staff_ledger_company_user_date_idx on public.staff_ledger_entries(company_id,user_id,entry_date desc);
alter table public.staff_compensation_settings enable row level security;
alter table public.staff_ledger_entries enable row level security;
drop policy if exists staff_compensation_read on public.staff_compensation_settings;
create policy staff_compensation_read on public.staff_compensation_settings for select to authenticated using(user_id=auth.uid() or exists(select 1 from public.company_members m where m.company_id=staff_compensation_settings.company_id and m.user_id=auth.uid() and m.is_active and m.role in ('owner','admin')));
drop policy if exists staff_compensation_owner_write on public.staff_compensation_settings;
create policy staff_compensation_owner_write on public.staff_compensation_settings for all to authenticated using(exists(select 1 from public.company_members m where m.company_id=staff_compensation_settings.company_id and m.user_id=auth.uid() and m.is_active and m.role in ('owner','admin'))) with check(exists(select 1 from public.company_members m where m.company_id=staff_compensation_settings.company_id and m.user_id=auth.uid() and m.is_active and m.role in ('owner','admin')));
drop policy if exists staff_ledger_read on public.staff_ledger_entries;
create policy staff_ledger_read on public.staff_ledger_entries for select to authenticated using(user_id=auth.uid() or exists(select 1 from public.company_members m where m.company_id=staff_ledger_entries.company_id and m.user_id=auth.uid() and m.is_active and m.role in ('owner','admin')));
drop policy if exists staff_ledger_owner_write on public.staff_ledger_entries;
create policy staff_ledger_owner_write on public.staff_ledger_entries for all to authenticated using(exists(select 1 from public.company_members m where m.company_id=staff_ledger_entries.company_id and m.user_id=auth.uid() and m.is_active and m.role in ('owner','admin'))) with check(exists(select 1 from public.company_members m where m.company_id=staff_ledger_entries.company_id and m.user_id=auth.uid() and m.is_active and m.role in ('owner','admin')));
