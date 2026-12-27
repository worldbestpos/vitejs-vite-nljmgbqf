alter table public.bag_unit_returns drop constraint if exists bag_unit_returns_refund_status_check;
alter table public.bag_unit_returns add constraint bag_unit_returns_refund_status_check check(refund_status in ('not_refunded','pending','refunded'));
create or replace function public.pos_return_bag_unit(
 p_company_id uuid,p_unit_id uuid,p_sale_id uuid,p_return_reason text,p_restock boolean,
 p_refund_amount numeric default 0,p_refund_status text default 'not_refunded',p_refund_method text default 'cash'
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_unit public.bag_units%rowtype; v_sale public.sales%rowtype; v_line public.sale_items%rowtype; v_cost numeric:=0; v_return_id uuid; v_payment_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'sales.manage') or not public.has_company_permission(p_company_id,'inventory.manage') then raise exception 'Sales and inventory permissions are required to process a return.'; end if;
 if nullif(btrim(p_return_reason),'') is null then raise exception 'Enter a return reason.'; end if;
 if p_refund_amount is null or p_refund_amount<0 then raise exception 'Refund amount cannot be negative.'; end if;
 if p_refund_status not in ('not_refunded','pending','refunded') then raise exception 'Invalid refund status.'; end if;
 if p_refund_amount=0 and p_refund_status<>'not_refunded' then raise exception 'Choose not refunded when the refund amount is zero.'; end if;
 if p_refund_amount>0 and p_refund_status='not_refunded' then raise exception 'Choose refund pending or refunded for a positive refund amount.'; end if;
 if p_refund_amount>0 and p_refund_status='refunded' and p_refund_method not in ('cash','bank','card','wallet','cheque','other') then raise exception 'Choose a valid refund method.'; end if;
 select * into v_unit from public.bag_units where id=p_unit_id and company_id=p_company_id for update;
 if not found or v_unit.status<>'sold' or v_unit.sale_id<>p_sale_id then raise exception 'This bag is not recorded as sold on the selected bill.'; end if;
 select * into v_sale from public.sales where id=p_sale_id and company_id=p_company_id and status='completed' for update;
 if not found or v_sale.branch_id<>v_unit.branch_id then raise exception 'Original completed sale was not found at this shop.'; end if;
 if not exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=v_sale.branch_id and bm.user_id=auth.uid()) and not public.is_company_owner(p_company_id) then raise exception 'You do not have access to the original shop.'; end if;
 select * into v_line from public.sale_items where company_id=p_company_id and sale_id=p_sale_id and product_id=v_unit.product_id limit 1;
 if not found then raise exception 'The original sale line was not found.'; end if;
 if p_refund_amount>round(v_line.line_total/nullif(v_line.quantity,0),2) then raise exception 'Refund cannot exceed the original net unit sale price.'; end if;
 if exists(select 1 from public.bag_unit_returns where company_id=p_company_id and bag_unit_id=p_unit_id and sale_id=p_sale_id) then raise exception 'This bag has already been returned against this bill.'; end if;
 if p_restock then
  update public.branch_inventory set quantity_on_hand=quantity_on_hand+1,updated_at=now() where company_id=p_company_id and branch_id=v_sale.branch_id and product_id=v_unit.product_id returning average_cost into v_cost;
  if not found then raise exception 'No stock row exists at the original shop; reconcile stock before restocking this return.'; end if;
  insert into public.stock_movements(company_id,branch_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,reference_id,notes,created_by)
  values(p_company_id,v_sale.branch_id,v_unit.product_id,'sale_return',1,coalesce(v_line.unit_cost,v_cost,0),'bag_return',p_unit_id,'Customer return of '||v_unit.serial_code,auth.uid());
  update public.bag_units set status='returned',inventory_counted=true,updated_at=now() where id=p_unit_id;
 else
  update public.bag_units set status='damaged',inventory_counted=false,updated_at=now() where id=p_unit_id;
  insert into public.bag_unit_service_events(company_id,bag_unit_id,event_type,issue_category,description,repair_cost,created_by)
  values(p_company_id,p_unit_id,'damage_reported','Customer return',p_return_reason,0,auth.uid());
 end if;
 insert into public.bag_unit_returns(company_id,bag_unit_id,sale_id,branch_id,return_reason,item_condition,restocked,refund_amount,refund_status,refund_method,created_by)
 values(p_company_id,p_unit_id,p_sale_id,v_sale.branch_id,btrim(p_return_reason),case when p_restock then 'resellable' else 'damaged' end,p_restock,p_refund_amount,p_refund_status,case when p_refund_amount>0 then p_refund_method end,auth.uid())
 returning id into v_return_id;
 if p_refund_amount>0 and p_refund_status='refunded' then
  insert into public.payments(company_id,branch_id,sale_id,direction,amount,payment_method,reference_number,notes,recorded_by)
  values(p_company_id,v_sale.branch_id,p_sale_id,'out',p_refund_amount,p_refund_method,'RETURN-'||v_return_id::text,'Refund for returned bag '||v_unit.serial_code,auth.uid())
  returning id into v_payment_id;
  update public.bag_unit_returns set refund_payment_id=v_payment_id where id=v_return_id;
 end if;
 return jsonb_build_object('return_id',v_return_id,'serial_code',v_unit.serial_code,'restocked',p_restock,'refund_amount',p_refund_amount,'refund_status',p_refund_status,'payment_id',v_payment_id);
end; $$;
revoke all on function public.pos_return_bag_unit(uuid,uuid,uuid,text,boolean,numeric,text,text) from public,anon;
grant execute on function public.pos_return_bag_unit(uuid,uuid,uuid,text,boolean,numeric,text,text) to authenticated;