-- Record warehouse and shop sides of transfers in their own movement ledgers.
CREATE OR REPLACE FUNCTION public.pos_transfer_warehouse_stock(
 p_company_id uuid,p_warehouse_id uuid,p_destination_branch_id uuid,p_product_id uuid,p_quantity numeric,p_notes text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
 v_user uuid:=auth.uid();v_wh public.warehouses%rowtype;v_src public.warehouse_inventory%rowtype;v_dst public.branch_inventory%rowtype;
 v_dst_qty numeric;v_dst_cost numeric;v_cost numeric;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first.';END IF;
 IF NOT public.has_company_permission(p_company_id,'inventory.manage') THEN RAISE EXCEPTION 'You do not have permission to transfer stock.';END IF;
 IF p_quantity IS NULL OR p_quantity<=0 THEN RAISE EXCEPTION 'Transfer quantity must be greater than zero.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_product_id::text,0));
 SELECT * INTO v_wh FROM public.warehouses WHERE id=p_warehouse_id AND company_id=p_company_id AND is_active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active warehouse not found.';END IF;
 IF NOT (public.is_company_owner(p_company_id) OR EXISTS(SELECT 1 FROM public.branch_memberships bm WHERE bm.company_id=p_company_id AND bm.branch_id=v_wh.branch_id AND bm.user_id=v_user)) THEN RAISE EXCEPTION 'You do not have access to the source warehouse.';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=p_destination_branch_id AND b.company_id=p_company_id AND b.is_active AND (public.is_company_owner(p_company_id) OR EXISTS(SELECT 1 FROM public.branch_memberships bm WHERE bm.company_id=p_company_id AND bm.branch_id=b.id AND bm.user_id=v_user))) THEN RAISE EXCEPTION 'You do not have access to the destination shop.';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=p_product_id AND p.company_id=p_company_id AND p.is_active) THEN RAISE EXCEPTION 'Product not found or inactive.';END IF;
 SELECT * INTO v_src FROM public.warehouse_inventory WHERE company_id=p_company_id AND warehouse_id=p_warehouse_id AND product_id=p_product_id FOR UPDATE;
 IF NOT FOUND OR COALESCE(v_src.quantity_on_hand,0)-COALESCE(v_src.quantity_reserved,0)<p_quantity THEN RAISE EXCEPTION 'Transfer quantity exceeds available warehouse stock.';END IF;
 v_cost:=COALESCE(v_src.average_cost,0);
 UPDATE public.warehouse_inventory SET quantity_on_hand=quantity_on_hand-p_quantity,updated_at=now() WHERE id=v_src.id;
 INSERT INTO public.branch_inventory(company_id,branch_id,product_id,quantity_on_hand,quantity_reserved,reorder_level,average_cost,updated_at)
 VALUES(p_company_id,p_destination_branch_id,p_product_id,0,0,0,v_cost,now()) ON CONFLICT(branch_id,product_id) DO NOTHING;
 SELECT * INTO v_dst FROM public.branch_inventory WHERE company_id=p_company_id AND branch_id=p_destination_branch_id AND product_id=p_product_id FOR UPDATE;
 v_dst_qty:=COALESCE(v_dst.quantity_on_hand,0);
 v_dst_cost:=CASE WHEN v_dst_qty+p_quantity>0 THEN round(((v_dst_qty*COALESCE(v_dst.average_cost,0))+(p_quantity*v_cost))/(v_dst_qty+p_quantity),4) ELSE v_cost END;
 UPDATE public.branch_inventory SET quantity_on_hand=v_dst_qty+p_quantity,average_cost=v_dst_cost,updated_at=now() WHERE id=v_dst.id;
 INSERT INTO public.warehouse_inventory_movements(company_id,warehouse_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,notes,created_by)
 VALUES(p_company_id,p_warehouse_id,p_product_id,'transfer_out',-p_quantity,v_cost,'warehouse_transfer',v_wh.warehouse_name||' → '||(SELECT branch_name FROM public.branches WHERE id=p_destination_branch_id)||COALESCE(': '||p_notes,''),v_user);
 INSERT INTO public.stock_movements(company_id,branch_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,notes,created_by)
 VALUES(p_company_id,p_destination_branch_id,p_product_id,'transfer_in',p_quantity,v_cost,'warehouse_transfer',v_wh.warehouse_name||' → '||(SELECT branch_name FROM public.branches WHERE id=p_destination_branch_id)||COALESCE(': '||p_notes,''),v_user);
 RETURN jsonb_build_object('quantity',p_quantity,'unit_cost',v_cost,'total_cost',round(p_quantity*v_cost,2),'new_shop_average_cost',v_dst_cost);
END;$$;

CREATE OR REPLACE FUNCTION public.pos_transfer_branch_to_warehouse(
 p_company_id uuid,p_source_branch_id uuid,p_warehouse_id uuid,p_product_id uuid,p_quantity numeric,p_notes text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 v_user uuid:=auth.uid();v_wh public.warehouses%rowtype;v_src public.branch_inventory%rowtype;v_dst public.warehouse_inventory%rowtype;
 v_dst_qty numeric;v_dst_cost numeric;v_cost numeric;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first.';END IF;
 IF NOT public.has_company_permission(p_company_id,'inventory.manage') THEN RAISE EXCEPTION 'You do not have permission to transfer stock.';END IF;
 IF p_quantity IS NULL OR p_quantity<=0 THEN RAISE EXCEPTION 'Transfer quantity must be greater than zero.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_product_id::text,0));
 IF NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=p_source_branch_id AND b.company_id=p_company_id AND b.is_active AND (public.is_company_owner(p_company_id) OR EXISTS(SELECT 1 FROM public.branch_memberships bm WHERE bm.company_id=p_company_id AND bm.branch_id=b.id AND bm.user_id=v_user))) THEN RAISE EXCEPTION 'You do not have access to the source shop.';END IF;
 SELECT * INTO v_wh FROM public.warehouses WHERE id=p_warehouse_id AND company_id=p_company_id AND is_active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active warehouse not found.';END IF;
 IF NOT (public.is_company_owner(p_company_id) OR EXISTS(SELECT 1 FROM public.branch_memberships bm WHERE bm.company_id=p_company_id AND bm.branch_id=v_wh.branch_id AND bm.user_id=v_user)) THEN RAISE EXCEPTION 'You do not have access to the destination warehouse.';END IF;
 SELECT * INTO v_src FROM public.branch_inventory WHERE company_id=p_company_id AND branch_id=p_source_branch_id AND product_id=p_product_id FOR UPDATE;
 IF NOT FOUND OR COALESCE(v_src.quantity_on_hand,0)-COALESCE(v_src.quantity_reserved,0)<p_quantity THEN RAISE EXCEPTION 'Transfer quantity exceeds available shop stock.';END IF;
 v_cost:=COALESCE(v_src.average_cost,0);
 UPDATE public.branch_inventory SET quantity_on_hand=quantity_on_hand-p_quantity,updated_at=now() WHERE id=v_src.id;
 INSERT INTO public.warehouse_inventory(company_id,warehouse_id,product_id,quantity_on_hand,quantity_reserved,reorder_level,average_cost,updated_at)
 VALUES(p_company_id,p_warehouse_id,p_product_id,0,0,0,v_cost,now()) ON CONFLICT(warehouse_id,product_id) DO NOTHING;
 SELECT * INTO v_dst FROM public.warehouse_inventory WHERE company_id=p_company_id AND warehouse_id=p_warehouse_id AND product_id=p_product_id FOR UPDATE;
 v_dst_qty:=COALESCE(v_dst.quantity_on_hand,0);
 v_dst_cost:=CASE WHEN v_dst_qty+p_quantity>0 THEN round(((v_dst_qty*COALESCE(v_dst.average_cost,0))+(p_quantity*v_cost))/(v_dst_qty+p_quantity),4) ELSE v_cost END;
 UPDATE public.warehouse_inventory SET quantity_on_hand=v_dst_qty+p_quantity,average_cost=v_dst_cost,updated_at=now() WHERE id=v_dst.id;
 INSERT INTO public.stock_movements(company_id,branch_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,notes,created_by)
 VALUES(p_company_id,p_source_branch_id,p_product_id,'transfer_out',-p_quantity,v_cost,'warehouse_transfer',(SELECT branch_name FROM public.branches WHERE id=p_source_branch_id)||' → '||v_wh.warehouse_name||COALESCE(': '||p_notes,''),v_user);
 INSERT INTO public.warehouse_inventory_movements(company_id,warehouse_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,notes,created_by)
 VALUES(p_company_id,p_warehouse_id,p_product_id,'transfer_in',p_quantity,v_cost,'warehouse_transfer',(SELECT branch_name FROM public.branches WHERE id=p_source_branch_id)||' → '||v_wh.warehouse_name||COALESCE(': '||p_notes,''),v_user);
 RETURN jsonb_build_object('quantity',p_quantity,'unit_cost',v_cost,'total_cost',round(p_quantity*v_cost,2),'new_warehouse_average_cost',v_dst_cost);
END;$$;