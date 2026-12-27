create table if not exists public.product_color_options (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  color_name text not null check (length(trim(color_name)) between 1 and 40),
  color_hex text not null default '#64748b' check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  is_available boolean not null default false,
  created_at timestamptz not null default now(),
  unique (product_id, color_name)
);

alter table public.product_color_options enable row level security;
revoke all on public.product_color_options from public, anon;
grant select, insert, update, delete on public.product_color_options to authenticated;

create policy product_color_options_select on public.product_color_options
for select to authenticated using (is_company_member(company_id));

create policy product_color_options_insert on public.product_color_options
for insert to authenticated with check (
  has_company_permission(company_id, 'products.manage')
  and exists (
    select 1 from public.products p
    where p.id = product_id and p.company_id = product_color_options.company_id
  )
);

create policy product_color_options_update on public.product_color_options
for update to authenticated
using (has_company_permission(company_id, 'products.manage'))
with check (
  has_company_permission(company_id, 'products.manage')
  and exists (
    select 1 from public.products p
    where p.id = product_id and p.company_id = product_color_options.company_id
  )
);

create policy product_color_options_delete on public.product_color_options
for delete to authenticated using (has_company_permission(company_id, 'products.manage'));
