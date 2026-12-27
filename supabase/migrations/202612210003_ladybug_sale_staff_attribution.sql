-- Record the authenticated staff member who creates each sale.
-- Existing sales are intentionally left unattributed; no historical guesses.
create table if not exists public.sale_staff_attribution (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  staff_user_id uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists sale_staff_attribution_company_branch_idx
  on public.sale_staff_attribution(company_id, branch_id, created_at desc);
create index if not exists sale_staff_attribution_staff_idx
  on public.sale_staff_attribution(staff_user_id, created_at desc);

alter table public.sale_staff_attribution enable row level security;

drop policy if exists "Company members can view sale staff attribution" on public.sale_staff_attribution;
create policy "Company members can view sale staff attribution"
  on public.sale_staff_attribution for select to authenticated
  using (
    exists (
      select 1 from public.company_members cm
      where cm.company_id = sale_staff_attribution.company_id
        and cm.user_id = auth.uid()
        and cm.is_active = true
    )
  );

create or replace function public.pos_record_sale_staff_attribution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    insert into public.sale_staff_attribution(sale_id, company_id, branch_id, staff_user_id)
    values (new.id, new.company_id, new.branch_id, auth.uid())
    on conflict (sale_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists pos_sales_staff_attribution on public.sales;
create trigger pos_sales_staff_attribution
  after insert on public.sales
  for each row execute function public.pos_record_sale_staff_attribution();

revoke all on function public.pos_record_sale_staff_attribution() from public, anon, authenticated;
