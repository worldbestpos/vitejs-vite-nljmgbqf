-- Hardening and staff alerts for LADYBUG Bags Store.
revoke all on function public.pos_transfer_stock(uuid,uuid,uuid,uuid,numeric,text) from public, anon;
grant execute on function public.pos_transfer_stock(uuid,uuid,uuid,uuid,numeric,text) to authenticated;

drop policy if exists staff_compensation_owner_write on public.staff_compensation_settings;
drop policy if exists staff_ledger_owner_write on public.staff_ledger_entries;
drop policy if exists staff_compensation_read on public.staff_compensation_settings;
drop policy if exists staff_ledger_read on public.staff_ledger_entries;
create policy staff_compensation_read on public.staff_compensation_settings for select to authenticated using(user_id=(select auth.uid()) or (select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));
create policy staff_compensation_insert on public.staff_compensation_settings for insert to authenticated with check((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));
create policy staff_compensation_update on public.staff_compensation_settings for update to authenticated using((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage'))) with check((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));
create policy staff_compensation_delete on public.staff_compensation_settings for delete to authenticated using((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));
create policy staff_ledger_read on public.staff_ledger_entries for select to authenticated using(user_id=(select auth.uid()) or (select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));
create policy staff_ledger_insert on public.staff_ledger_entries for insert to authenticated with check((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));
create policy staff_ledger_update on public.staff_ledger_entries for update to authenticated using((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage'))) with check((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));
create policy staff_ledger_delete on public.staff_ledger_entries for delete to authenticated using((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));

drop policy if exists owner_finance_accounts_owner_all on public.owner_finance_accounts;
create policy owner_finance_accounts_owner_all on public.owner_finance_accounts for all to authenticated using(owner_id=(select auth.uid()) and (select public.is_company_owner(company_id))) with check(owner_id=(select auth.uid()) and (select public.is_company_owner(company_id)));
drop policy if exists owner_finance_entries_owner_all on public.owner_finance_entries;
create policy owner_finance_entries_owner_all on public.owner_finance_entries for all to authenticated using(owner_id=(select auth.uid()) and (select public.is_company_owner(company_id))) with check(owner_id=(select auth.uid()) and (select public.is_company_owner(company_id)));
drop policy if exists owner_payment_reminders_owner_all on public.owner_payment_reminders;
create policy owner_payment_reminders_owner_all on public.owner_payment_reminders for all to authenticated using(owner_id=(select auth.uid()) and (select public.is_company_owner(company_id))) with check(owner_id=(select auth.uid()) and (select public.is_company_owner(company_id)));
drop policy if exists owner_notifications_owner_all on public.owner_notifications;
create policy owner_notifications_owner_all on public.owner_notifications for all to authenticated using(user_id=(select auth.uid()) and (select public.is_company_owner(company_id))) with check(user_id=(select auth.uid()) and (select public.is_company_owner(company_id)));

create index if not exists owner_finance_accounts_company_idx on public.owner_finance_accounts(company_id);
create index if not exists owner_finance_accounts_owner_idx on public.owner_finance_accounts(owner_id);
create index if not exists owner_finance_entries_owner_idx on public.owner_finance_entries(owner_id);
create index if not exists owner_finance_entries_account_idx on public.owner_finance_entries(account_id);
create index if not exists owner_finance_entries_related_account_idx on public.owner_finance_entries(related_account_id);
create index if not exists owner_payment_reminders_owner_idx on public.owner_payment_reminders(owner_id);
create index if not exists owner_notifications_user_idx on public.owner_notifications(user_id);
create index if not exists owner_notifications_branch_idx on public.owner_notifications(related_branch_id);
create index if not exists staff_ledger_user_idx on public.staff_ledger_entries(user_id);
create index if not exists staff_ledger_created_by_idx on public.staff_ledger_entries(created_by);
create index if not exists staff_compensation_user_idx on public.staff_compensation_settings(user_id);

create table if not exists public.staff_notifications(
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, title text not null, message text not null,
 notification_type text not null default 'payroll', is_read boolean not null default false, created_at timestamptz not null default now()
);
alter table public.staff_notifications enable row level security;
drop policy if exists staff_notifications_read_own on public.staff_notifications;
create policy staff_notifications_read_own on public.staff_notifications for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists staff_notifications_update_own on public.staff_notifications;
create policy staff_notifications_update_own on public.staff_notifications for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
drop policy if exists staff_notifications_owner_insert on public.staff_notifications;
create policy staff_notifications_owner_insert on public.staff_notifications for insert to authenticated with check((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'staff.finance.manage')));
grant select,update,insert on public.staff_notifications to authenticated;
create index if not exists staff_notifications_user_date_idx on public.staff_notifications(user_id,created_at desc);

create or replace function public.ladybug_notify_staff_ledger()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_title text; v_message text;
begin
 if not exists(select 1 from public.companies c where c.id=new.company_id and c.company_name='LADYBUG Bags Store') then return new; end if;
 v_title:=case new.entry_type when 'bonus' then 'Bonus added' when 'advance' then 'Money received / advance recorded' when 'salary' then 'Salary credited' when 'salary_paid' then 'Salary paid' else 'Staff account updated' end;
 v_message:=new.currency||' '||new.amount::text||case when coalesce(new.note,'')='' then '' else ' · '||new.note end;
 insert into public.staff_notifications(company_id,user_id,title,message,notification_type) values(new.company_id,new.user_id,v_title,v_message,'payroll');
 return new;
end $$;
revoke all on function public.ladybug_notify_staff_ledger() from public,anon,authenticated;
drop trigger if exists ladybug_notify_staff_ledger on public.staff_ledger_entries;
create trigger ladybug_notify_staff_ledger after insert on public.staff_ledger_entries for each row execute function public.ladybug_notify_staff_ledger();

create or replace function public.ladybug_notify_staff_salary_setting()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from public.companies c where c.id=new.company_id and c.company_name='LADYBUG Bags Store') then return new; end if;
 insert into public.staff_notifications(company_id,user_id,title,message,notification_type)
 values(new.company_id,new.user_id,'Salary details updated','Monthly salary: '||new.currency||' '||new.monthly_salary::text||' · Salary day: '||new.salary_day::text,'payroll');
 return new;
end $$;
revoke all on function public.ladybug_notify_staff_salary_setting() from public,anon,authenticated;
drop trigger if exists ladybug_notify_staff_salary_setting on public.staff_compensation_settings;
create trigger ladybug_notify_staff_salary_setting after insert or update on public.staff_compensation_settings for each row execute function public.ladybug_notify_staff_salary_setting();

create or replace function public.ladybug_create_salary_due_notice()
returns void language plpgsql security definer set search_path=public as $$
declare v_setting record; v_today date:=timezone('Asia/Kathmandu',now())::date;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 for v_setting in select s.company_id,s.monthly_salary,s.salary_day,s.currency from public.staff_compensation_settings s join public.companies c on c.id=s.company_id where s.user_id=auth.uid() and c.company_name='LADYBUG Bags Store' loop
  if extract(day from v_today)::int=v_setting.salary_day
   and not exists(select 1 from public.staff_notifications n where n.company_id=v_setting.company_id and n.user_id=auth.uid() and n.notification_type='salary_due' and (n.created_at at time zone 'Asia/Kathmandu')::date=v_today) then
   insert into public.staff_notifications(company_id,user_id,title,message,notification_type)
   values(v_setting.company_id,auth.uid(),'Salary date reminder','Your salary is scheduled for today: '||v_setting.currency||' '||v_setting.monthly_salary::text,'salary_due');
  end if;
 end loop;
end $$;
revoke all on function public.ladybug_create_salary_due_notice() from public,anon;
grant execute on function public.ladybug_create_salary_due_notice() to authenticated;


create table if not exists public.staff_expense_claims(
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete cascade,
 branch_id uuid not null, submitted_by uuid not null references auth.users(id) on delete cascade,
 expense_date date not null default current_date, reason text not null, description text,
 amount numeric(14,2) not null check(amount>0), status text not null default 'pending' check(status in ('pending','approved','rejected')),
 reviewed_by uuid references auth.users(id) on delete set null, reviewed_at timestamptz, review_note text,
 created_at timestamptz not null default now(),
 constraint staff_expense_claims_branch_company_fk foreign key(branch_id,company_id) references public.branches(id,company_id) on delete cascade
);
alter table public.staff_expense_claims enable row level security;

drop policy if exists "Staff view own expense claims and owners view company claims" on public.staff_expense_claims;
drop policy if exists "Staff submit own expense claims" on public.staff_expense_claims;
drop policy if exists "Owners review staff expense claims" on public.staff_expense_claims;

drop policy if exists staff_expense_claims_read on public.staff_expense_claims;
create policy staff_expense_claims_read on public.staff_expense_claims for select to authenticated using(submitted_by=(select auth.uid()) or (select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'expenses.manage')));
drop policy if exists staff_expense_claims_submit on public.staff_expense_claims;
create policy staff_expense_claims_submit on public.staff_expense_claims for insert to authenticated with check(submitted_by=(select auth.uid()) and ((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'expenses.submit'))));
drop policy if exists staff_expense_claims_review on public.staff_expense_claims;
create policy staff_expense_claims_review on public.staff_expense_claims for update to authenticated using((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'expenses.manage'))) with check((select public.is_company_owner(company_id)) or (select public.has_company_permission(company_id,'expenses.manage')));
grant select,insert,update on public.staff_expense_claims to authenticated;
create index if not exists staff_expense_claims_company_date_idx on public.staff_expense_claims(company_id,expense_date desc);
create index if not exists staff_expense_claims_submitter_idx on public.staff_expense_claims(submitted_by,expense_date desc);

alter publication supabase_realtime add table public.staff_notifications;
