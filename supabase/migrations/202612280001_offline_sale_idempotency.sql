create table if not exists public.pos_offline_sale_requests (
  client_transaction_id uuid primary key,
  company_id uuid not null,
  created_by uuid not null,
  response jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.pos_offline_sale_requests enable row level security;
revoke all on public.pos_offline_sale_requests from anon, authenticated, public;

create or replace function public.pos_create_sale_idempotent(
  p_client_transaction_id uuid,
  p_company_id uuid,
  p_branch_id uuid,
  p_customer_id uuid,
  p_items jsonb,
  p_paid_amount numeric default 0,
  p_payment_method text default 'cash'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_existing public.pos_offline_sale_requests%rowtype;
  v_result jsonb;
begin
  if v_user is null then raise exception 'Please sign in before syncing a sale.'; end if;
  if p_client_transaction_id is null then raise exception 'A unique offline transaction ID is required.'; end if;
  if not public.has_company_permission(p_company_id, 'sales.create') then
    raise exception 'You do not have permission to create sales.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_client_transaction_id::text, 0));
  select * into v_existing from public.pos_offline_sale_requests where client_transaction_id=p_client_transaction_id;
  if found then
    if v_existing.company_id <> p_company_id or v_existing.created_by <> v_user then
      raise exception 'This transaction ID is already registered to another account.';
    end if;
    return v_existing.response;
  end if;
  v_result := public.pos_create_sale(p_company_id,p_branch_id,p_customer_id,p_items,p_paid_amount,p_payment_method);
  insert into public.pos_offline_sale_requests(client_transaction_id,company_id,created_by,response)
  values(p_client_transaction_id,p_company_id,v_user,v_result);
  return v_result;
end;
$$;
revoke all on function public.pos_create_sale_idempotent(uuid,uuid,uuid,uuid,jsonb,numeric,text) from public, anon;
grant execute on function public.pos_create_sale_idempotent(uuid,uuid,uuid,uuid,jsonb,numeric,text) to authenticated;
