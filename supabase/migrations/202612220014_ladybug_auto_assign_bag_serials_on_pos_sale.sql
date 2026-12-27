create or replace function public.pos_auto_assign_bag_serial_after_sale_item()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_track boolean; v_sale_status text;
begin
 if auth.uid() is null then return new; end if;
 if not public.has_company_permission(new.company_id,'inventory.manage') then return new; end if;
 select s.status into v_sale_status from public.sales s where s.id=new.sale_id and s.company_id=new.company_id;
 if v_sale_status<>'completed' then return new; end if;
 select p.track_stock into v_track from public.products p where p.id=new.product_id and p.company_id=new.company_id;
 if not coalesce(v_track,false) then return new; end if;
 with chosen as (
  select u.id from public.bag_units u
  where u.company_id=new.company_id and u.product_id=new.product_id and u.location_type='branch'
   and u.branch_id=new.branch_id and u.status in ('in_stock','returned') and u.inventory_counted
  order by u.registered_at,u.id for update skip locked limit greatest(floor(new.quantity),0)::integer
 )
 update public.bag_units u set status='sold',inventory_counted=false,sale_id=new.sale_id,sold_at=now(),updated_at=now()
 from chosen c where u.id=c.id;
 return new;
end; $$;
revoke all on function public.pos_auto_assign_bag_serial_after_sale_item() from public,anon;
drop trigger if exists pos_auto_assign_bag_serial_after_sale_item on public.sale_items;
create trigger pos_auto_assign_bag_serial_after_sale_item after insert on public.sale_items
for each row execute function public.pos_auto_assign_bag_serial_after_sale_item();