create or replace function public.pos_complete_bag_return_refund(
 p_company_id uuid,p_return_id uuid,p_payment_method text,p_reference_number text default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_return public.bag_unit_returns%rowtype;v_payment_id uuid;
begin
 if auth.uid() is null then raise exception 'Please sign in first.'; end if;
 if not public.has_company_permission(p_company_id,'sales.manage') then raise exception 'Sales management permission is required to complete a refund.'; end if;
 if p_payment_method not in ('cash','bank','card','wallet','cheque','other') then raise exception 'Choose a valid refund payment method.'; end if;
 select * into v_return from public.bag_unit_returns where id=p_return_id and company_id=p_company_id for update;
 if not found then raise exception 'Return record not found.'; end if;
 if not public.is_company_owner(p_company_id) and not exists(select 1 from public.branch_memberships bm where bm.company_id=p_company_id and bm.branch_id=v_return.branch_id and bm.user_id=auth.uid()) then raise exception 'You do not have access to the shop that recorded this return.'; end if;
 if v_return.refund_status<>'pending' or v_return.refund_amount<=0 then raise exception 'Only a pending refund with a positive amount can be completed.'; end if;
 if v_return.refund_payment_id is not null then raise exception 'A refund payment is already linked to this return.'; end if;
 insert into public.payments(company_id,branch_id,sale_id,direction,amount,payment_method,reference_number,notes,recorded_by)
 values(p_company_id,v_return.branch_id,v_return.sale_id,'out',v_return.refund_amount,p_payment_method,
  coalesce(nullif(btrim(p_reference_number),''),'RETURN-'||v_return.id::text),
  'Refund completed for returned bag '||(select serial_code from public.bag_units where id=v_return.bag_unit_id),auth.uid())
 returning id into v_payment_id;
 update public.bag_unit_returns set refund_status='refunded',refund_method=p_payment_method,refund_payment_id=v_payment_id where id=v_return.id;
 return jsonb_build_object('return_id',v_return.id,'payment_id',v_payment_id,'refund_status','refunded','amount',v_return.refund_amount);
end; $$;
revoke all on function public.pos_complete_bag_return_refund(uuid,uuid,text,text) from public,anon;
grant execute on function public.pos_complete_bag_return_refund(uuid,uuid,text,text) to authenticated;