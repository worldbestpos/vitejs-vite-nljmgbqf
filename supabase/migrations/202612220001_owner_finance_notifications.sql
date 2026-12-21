-- Additive owner finance, notification and staff-payroll tables for LADYBUG Bags Store.
-- Applied to the connected Supabase project on 2026-12-22. No existing records were deleted.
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
create table if not exists public.owner_finance_accounts (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade, account_name text not null,
 account_holder text not null default 'Owner', bank_name text,
 account_type text not null default 'bank' check(account_type in ('bank','cash','wallet','other')),
 currency text not null default 'NPR', opening_balance numeric(14,2) not null default 0,
 is_active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists public.owner_finance_entries (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 account_id uuid references public.owner_finance_accounts(id) on delete set null,
 related_account_id uuid references public.owner_finance_accounts(id) on delete set null,
 entry_type text not null check(entry_type in ('income','expense','transfer','payable','receivable','cheque_payment','bank_payment')),
 category text not null, amount numeric(14,2) not null check(amount>0), currency text not null default 'NPR',
 transaction_date date not null default current_date, person_name text, payment_method text,
 reference_number text, due_date date,
 status text not null default 'completed' check(status in ('pending','completed','paid','received','cancelled')),
 description text, created_at timestamptz not null default now()
);
create index if not exists owner_finance_entries_date_idx on public.owner_finance_entries(company_id,owner_id,transaction_date desc);
create table if not exists public.owner_payment_reminders (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 reminder_type text not null check(reminder_type in ('pay','receive','rent','other')),
 title text not null, person_name text, amount numeric(14,2), currency text not null default 'NPR',
 due_date date not null, is_done boolean not null default false, notes text, created_at timestamptz not null default now()
);
create table if not exists public.owner_notifications (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, title text not null, message text not null,
 notification_type text not null default 'activity', is_read boolean not null default false,
 related_branch_id uuid references public.branches(id) on delete set null, created_at timestamptz not null default now()
);
create index if not exists owner_notifications_user_date_idx on public.owner_notifications(company_id,user_id,created_at desc);
alter table public.staff_compensation_settings enable row level security;
alter table public.staff_ledger_entries enable row level security;
alter table public.owner_finance_accounts enable row level security;
alter table public.owner_finance_entries enable row level security;
alter table public.owner_payment_reminders enable row level security;
alter table public.owner_notifications enable row level security;
drop policy if exists staff_compensation_read on public.staff_compensation_settings;
create policy staff_compensation_read on public.staff_compensation_settings for select to authenticated using(user_id=auth.uid() or public.is_company_owner(company_id) or public.has_company_permission(company_id,'staff.finance.manage'));
drop policy if exists staff_compensation_owner_write on public.staff_compensation_settings;
create policy staff_compensation_owner_write on public.staff_compensation_settings for all to authenticated using(public.is_company_owner(company_id) or public.has_company_permission(company_id,'staff.finance.manage')) with check(public.is_company_owner(company_id) or public.has_company_permission(company_id,'staff.finance.manage'));
drop policy if exists staff_ledger_read on public.staff_ledger_entries;
create policy staff_ledger_read on public.staff_ledger_entries for select to authenticated using(user_id=auth.uid() or public.is_company_owner(company_id) or public.has_company_permission(company_id,'staff.finance.manage'));
drop policy if exists staff_ledger_owner_write on public.staff_ledger_entries;
create policy staff_ledger_owner_write on public.staff_ledger_entries for all to authenticated using(public.is_company_owner(company_id) or public.has_company_permission(company_id,'staff.finance.manage')) with check(public.is_company_owner(company_id) or public.has_company_permission(company_id,'staff.finance.manage'));
drop policy if exists owner_finance_accounts_owner_all on public.owner_finance_accounts;
create policy owner_finance_accounts_owner_all on public.owner_finance_accounts for all to authenticated using(owner_id=auth.uid() and public.is_company_owner(company_id)) with check(owner_id=auth.uid() and public.is_company_owner(company_id));
drop policy if exists owner_finance_entries_owner_all on public.owner_finance_entries;
create policy owner_finance_entries_owner_all on public.owner_finance_entries for all to authenticated using(owner_id=auth.uid() and public.is_company_owner(company_id)) with check(owner_id=auth.uid() and public.is_company_owner(company_id));
drop policy if exists owner_payment_reminders_owner_all on public.owner_payment_reminders;
create policy owner_payment_reminders_owner_all on public.owner_payment_reminders for all to authenticated using(owner_id=auth.uid() and public.is_company_owner(company_id)) with check(owner_id=auth.uid() and public.is_company_owner(company_id));
drop policy if exists owner_notifications_owner_all on public.owner_notifications;
create policy owner_notifications_owner_all on public.owner_notifications for all to authenticated using(user_id=auth.uid() and public.is_company_owner(company_id)) with check(user_id=auth.uid() and public.is_company_owner(company_id));
grant select,insert,update,delete on public.staff_compensation_settings, public.staff_ledger_entries, public.owner_finance_accounts, public.owner_finance_entries, public.owner_payment_reminders, public.owner_notifications to authenticated;
