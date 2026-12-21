alter table public.bag_units drop constraint if exists bag_units_status_check;
alter table public.bag_units add constraint bag_units_status_check check (status in ('in_stock','sold','damaged','returned','in_repair','write_off'));
create table if not exists public.bag_unit_service_events (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 bag_unit_id uuid not null references public.bag_units(id) on delete cascade,
 event_type text not null check (event_type in ('damage_reported','repair_started','repair_completed','write_off')),
 issue_category text, description text, service_provider text,
 repair_cost numeric(14,2) not null default 0 check (repair_cost>=0),
 warranty_until date, event_date timestamptz not null default now(),
 created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index if not exists bag_unit_service_events_unit_idx on public.bag_unit_service_events(company_id,bag_unit_id,event_date desc);
alter table public.bag_unit_service_events enable row level security;
revoke all on table public.bag_unit_service_events from public,anon;
grant select on table public.bag_unit_service_events to authenticated;
drop policy if exists bag_unit_service_events_select on public.bag_unit_service_events;
create policy bag_unit_service_events_select on public.bag_unit_service_events for select to authenticated using (
 public.is_company_member(company_id) and public.has_company_permission(company_id,'inventory.manage')
 and exists(select 1 from public.bag_units u where u.id=bag_unit_service_events.bag_unit_id and u.company_id=bag_unit_service_events.company_id)
);
create or replace function public.pos_record_bag_service_event(
 p_company_id uuid,p_unit_id uuid,p_event_type text,p_issue_category text default null,p_description text default null,
 p_service_provider text default null,p_repair_cost numeric default 0,p_warranty_until date default null
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_unit public.bag_units%rowtype; v_new_status text;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'Inventory permission required.'; end if;
 if p_repair_cost is null or p_repair_cost<0 then raise exception 'Repair cost cannot be negative.'; end if;
 select * into v_unit from public.bag_units where id=p_unit_id and company_id=p_company_id for update;
 if not found then raise exception 'Bag serial not found.'; end if;
 case p_event_type
  when 'damage_reported' then
   if v_unit.status not in ('in_stock','returned') then raise exception 'Only an unsold bag can be reported damaged.'; end if;
   v_new_status:='damaged';
  when 'repair_started' then
   if v_unit.status<>'damaged' then raise exception 'Report damage before starting a repair.'; end if;
   v_new_status:='in_repair';
  when 'repair_completed' then
   if v_unit.status<>'in_repair' then raise exception 'This bag is not currently in repair.'; end if;
   v_new_status:='in_stock';
  when 'write_off' then
   if v_unit.status not in ('damaged','in_repair') then raise exception 'Only a damaged or repairing bag can be written off.'; end if;
   v_new_status:='write_off';
  else raise exception 'Invalid service event.';
 end case;
 insert into public.bag_unit_service_events(company_id,bag_unit_id,event_type,issue_category,description,service_provider,repair_cost,warranty_until,created_by)
 values(p_company_id,p_unit_id,p_event_type,nullif(btrim(p_issue_category),''),nullif(btrim(p_description),''),nullif(btrim(p_service_provider),''),p_repair_cost,p_warranty_until,auth.uid());
 update public.bag_units set status=v_new_status,updated_at=now() where id=p_unit_id;
 return jsonb_build_object('serial_code',v_unit.serial_code,'old_status',v_unit.status,'new_status',v_new_status,'event_type',p_event_type);
end; $$;
revoke all on function public.pos_record_bag_service_event(uuid,uuid,text,text,text,text,numeric,date) from public,anon;
grant execute on function public.pos_record_bag_service_event(uuid,uuid,text,text,text,text,numeric,date) to authenticated;