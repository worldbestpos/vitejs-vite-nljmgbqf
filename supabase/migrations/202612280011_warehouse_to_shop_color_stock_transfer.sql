CREATE OR REPLACE FUNCTION public.pos_transfer_warehouse_color_stock(
 p_company_id uuid,p_warehouse_id uuid,p_destination_branch_id uuid,p_product_id uuid,p_color_option_id uuid,p_quantity numeric,p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 v_user uuid:=auth.uid(); v_wh public.warehouses%rowtype; v_product public.products%rowtype; v_color public.product_color_options%rowtype;
 v_src public.warehouse_inventory%rowtype; v_dst public.branch_inventory%rowtype; v_color_qty numeric;
 v_new_cost numeric; v_rows integer;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first.'; END IF;
 IF NOT public.has_company_permission(p_company_id,'inventory.manage') THEN RAISE EXCEPTION 'Inventory permission required.'; END IF;
 IF p_quantity IS NULL OR p_quantity<=0 THEN RAISE EXCEPTION 'Transfer quantity must be greater than zero.'; END IF;
 SELECT * INTO v_wh FROM public.warehouses WHERE id=p_warehouse_id AND company_id=p_company_id AND is_active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active warehouse not found.'; END IF;
 IF NOT (public.is_company_owner(p_company_id) OR EXISTS(SELECT 1 FROM public.branch_memberships bm WHERE bm.company_id=p_company_id AND bm.branch_id=v_wh.branch_id AND bm.user_id=v_user)) THEN RAISE EXCEPTION 'No access to source warehouse.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=p_destination_branch_id AND b.company_id=p_company_id AND b.is_active AND (public.is_company_owner(p_company_id) OR EXISTS(SELECT 1 FROM public.branch_memberships bm WHERE bm.company_id=p_company_id AND bm.branch_id=b.id AND bm.user_id=v_user))) THEN RAISE EXCEPTION 'Destination shop not found or inaccessible.'; END IF;
 SELECT * INTO v_product FROM public.products WHERE id=p_product_id AND company_id=p_company_id AND is_active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Product not found or inactive.'; END IF;
 SELECT * INTO v_color FROM public.product_color_options WHERE id=p_color_option_id AND product_id=p_product_id AND company_id=p_company_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Colour does not belong to this product.'; END IF;
 SELECT * INTO v_src FROM public.warehouse_inventory WHERE company_id=p_company_id AND warehouse_id=p_warehouse_id AND product_id=p_product_id FOR UPDATE;
 IF NOT FOUND OR COALESCE(v_src.quantity_on_hand,0)-COALESCE(v_src.quantity_reserved,0)<p_quantity THEN RAISE EXCEPTION 'Insufficient warehouse product stock.'; END IF;
 SELECT quantity_on_hand INTO v_color_qty FROM public.product_color_inventory WHERE company_id=p_company_id AND product_id=p_product_id AND color_option_id=p_color_option_id AND location_type='warehouse' AND warehouse_id=p_warehouse_id FOR UPDATE;
 IF NOT FOUND OR COALESCE(v_color_qty,0)<p_quantity THEN RAISE EXCEPTION 'Insufficient warehouse stock for colour %. Available: %, requested: %.',v_color.color_name,COALESCE(v_color_qty,0),p_quantity; END IF;
 INSERT INTO public.branch_inventory(company_id,branch_id,product_id,quantity_on_hand,quantity_reserved,reorder_level,average_cost)
 VALUES(p_company_id,p_destination_branch_id,p_product_id,0,0,0,v_src.average_cost) ON CONFLICT(branch_id,product_id) DO NOTHING;
 SELECT * INTO v_dst FROM public.branch_inventory WHERE company_id=p_company_id AND branch_id=p_destination_branch_id AND product_id=p_product_id FOR UPDATE;
 v_new_cost:=CASE WHEN COALESCE(v_dst.quantity_on_hand,0)+p_quantity>0 THEN round(((COALESCE(v_dst.quantity_on_hand,0)*COALESCE(v_dst.average_cost,0))+(p_quantity*COALESCE(v_src.average_cost,v_product.purchase_price)))/(COALESCE(v_dst.quantity_on_hand,0)+p_quantity),4) ELSE COALESCE(v_src.average_cost,v_product.purchase_price) END;
 UPDATE public.warehouse_inventory SET quantity_on_hand=quantity_on_hand-p_quantity,updated_at=now() WHERE id=v_src.id;
 UPDATE public.branch_inventory SET quantity_on_hand=quantity_on_hand+p_quantity,average_cost=v_new_cost,updated_at=now() WHERE id=v_dst.id;
 UPDATE public.product_color_inventory SET quantity_on_hand=quantity_on_hand-p_quantity,updated_at=now() WHERE company_id=p_company_id AND color_option_id=p_color_option_id AND location_type='warehouse' AND warehouse_id=p_warehouse_id;
 UPDATE public.product_color_inventory SET quantity_on_hand=quantity_on_hand+p_quantity,updated_at=now() WHERE company_id=p_company_id AND color_option_id=p_color_option_id AND location_type='branch' AND branch_id=p_destination_branch_id;
 GET DIAGNOSTICS v_rows=ROW_COUNT;
 IF v_rows=0 THEN
  INSERT INTO public.product_color_inventory(company_id,product_id,color_option_id,location_type,branch_id,quantity_on_hand,updated_at)
  VALUES(p_company_id,p_product_id,p_color_option_id,'branch',p_destination_branch_id,p_quantity,now());
 END IF;
 INSERT INTO public.warehouse_inventory_movements(company_id,warehouse_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,notes,created_by)
 VALUES(p_company_id,p_warehouse_id,p_product_id,'transfer_out',-p_quantity,COALESCE(v_src.average_cost,v_product.purchase_price),'warehouse_color_transfer',COALESCE(p_notes,'Colour '||v_color.color_name),v_user);
 INSERT INTO public.stock_movements(company_id,branch_id,product_id,movement_type,quantity_delta,unit_cost,reference_type,notes,created_by)
 VALUES(p_company_id,p_destination_branch_id,p_product_id,'transfer_in',p_quantity,COALESCE(v_src.average_cost,v_product.purchase_price),'warehouse_color_transfer',COALESCE(p_notes,'Colour '||v_color.color_name),v_user);
 RETURN jsonb_build_object('product_id',p_product_id,'color',v_color.color_name,'quantity',p_quantity,'unit_cost',COALESCE(v_src.average_cost,v_product.purchase_price),'total_cost',round(p_quantity*COALESCE(v_src.average_cost,v_product.purchase_price),2));
END; $$;
REVOKE ALL ON FUNCTION public.pos_transfer_warehouse_color_stock(uuid,uuid,uuid,uuid,uuid,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pos_transfer_warehouse_color_stock(uuid,uuid,uuid,uuid,uuid,numeric,text) TO authenticated;
