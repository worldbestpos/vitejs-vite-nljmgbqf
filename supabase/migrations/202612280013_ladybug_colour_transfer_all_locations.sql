-- Colour-aware transfers across every pair of the three stock locations.
CREATE OR REPLACE FUNCTION public.pos_transfer_color_stock(
 p_company_id uuid,
 p_transfer_mode text,
 p_warehouse_id uuid,
 p_source_branch_id uuid,
 p_destination_branch_id uuid,
 p_product_id uuid,
 p_color_option_id uuid,
 p_quantity numeric,
 p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 v_user uuid:=auth.uid();
 v_color public.product_color_options%rowtype;
 v_source_qty numeric;
 v_destination_qty numeric;
 v_source_type text;
 v_source_branch uuid;
 v_source_warehouse uuid;
 v_dest_type text;
 v_dest_branch uuid;
 v_dest_warehouse uuid;
 v_cost numeric:=0;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first.'; END IF;
 IF NOT public.has_company_permission(p_company_id,'inventory.manage') THEN RAISE EXCEPTION 'Inventory permission required.'; END IF;
 IF p_quantity IS NULL OR p_quantity<=0 THEN RAISE EXCEPTION 'Transfer quantity must be greater than zero.'; END IF;
 IF p_transfer_mode NOT IN ('warehouse-to-shop','shop-to-warehouse','shop-to-shop') THEN RAISE EXCEPTION 'Invalid transfer direction.'; END IF;
 SELECT * INTO v_color FROM public.product_color_options
 WHERE id=p_color_option_id AND product_id=p_product_id AND company_id=p_company_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Colour does not belong to this product.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_product_id::text||':'||p_color_option_id::text,0));
 IF p_transfer_mode='warehouse-to-shop' THEN
  v_source_type:='warehouse';v_source_warehouse:=p_warehouse_id;
  v_dest_type:='branch';v_dest_branch:=p_destination_branch_id;
 ELSIF p_transfer_mode='shop-to-warehouse' THEN
  v_source_type:='branch';v_source_branch:=p_source_branch_id;
  v_dest_type:='warehouse';v_dest_warehouse:=p_warehouse_id;
 ELSE
  v_source_type:='branch';v_source_branch:=p_source_branch_id;
  v_dest_type:='branch';v_dest_branch:=p_destination_branch_id;
  IF p_source_branch_id=p_destination_branch_id THEN RAISE EXCEPTION 'Source and destination must be different.'; END IF;
 END IF;
 IF v_source_type='branch' THEN
  SELECT quantity_on_hand INTO v_source_qty FROM public.product_color_inventory
  WHERE company_id=p_company_id AND product_id=p_product_id AND color_option_id=p_color_option_id
   AND location_type='branch' AND branch_id=v_source_branch FOR UPDATE;
 ELSE
  SELECT quantity_on_hand INTO v_source_qty FROM public.product_color_inventory
  WHERE company_id=p_company_id AND product_id=p_product_id AND color_option_id=p_color_option_id
   AND location_type='warehouse' AND warehouse_id=v_source_warehouse FOR UPDATE;
 END IF;
 IF NOT FOUND OR COALESCE(v_source_qty,0)<p_quantity THEN
  RAISE EXCEPTION 'Insufficient stock for colour %. Available: %, requested: %.',v_color.color_name,COALESCE(v_source_qty,0),p_quantity;
 END IF;
 IF p_transfer_mode='warehouse-to-shop' THEN
  PERFORM public.pos_transfer_warehouse_stock(p_company_id,p_warehouse_id,p_destination_branch_id,p_product_id,p_quantity,p_notes);
 ELSIF p_transfer_mode='shop-to-warehouse' THEN
  PERFORM public.pos_transfer_branch_to_warehouse(p_company_id,p_source_branch_id,p_warehouse_id,p_product_id,p_quantity,p_notes);
 ELSE
  PERFORM public.pos_transfer_stock(p_company_id,p_source_branch_id,p_destination_branch_id,p_product_id,p_quantity,p_notes);
 END IF;
 IF v_source_type='branch' THEN
  UPDATE public.product_color_inventory SET quantity_on_hand=quantity_on_hand-p_quantity,updated_at=now()
  WHERE company_id=p_company_id AND color_option_id=p_color_option_id AND location_type='branch' AND branch_id=v_source_branch;
 ELSE
  UPDATE public.product_color_inventory SET quantity_on_hand=quantity_on_hand-p_quantity,updated_at=now()
  WHERE company_id=p_company_id AND color_option_id=p_color_option_id AND location_type='warehouse' AND warehouse_id=v_source_warehouse;
 END IF;
 IF v_dest_type='branch' THEN
  UPDATE public.product_color_inventory SET quantity_on_hand=quantity_on_hand+p_quantity,updated_at=now()
  WHERE company_id=p_company_id AND color_option_id=p_color_option_id AND location_type='branch' AND branch_id=v_dest_branch;
  IF NOT FOUND THEN
   INSERT INTO public.product_color_inventory(company_id,product_id,color_option_id,location_type,branch_id,quantity_on_hand,updated_at)
   VALUES(p_company_id,p_product_id,p_color_option_id,'branch',v_dest_branch,p_quantity,now());
  END IF;
 ELSE
  UPDATE public.product_color_inventory SET quantity_on_hand=quantity_on_hand+p_quantity,updated_at=now()
  WHERE company_id=p_company_id AND color_option_id=p_color_option_id AND location_type='warehouse' AND warehouse_id=v_dest_warehouse;
  IF NOT FOUND THEN
   INSERT INTO public.product_color_inventory(company_id,product_id,color_option_id,location_type,warehouse_id,quantity_on_hand,updated_at)
   VALUES(p_company_id,p_product_id,p_color_option_id,'warehouse',v_dest_warehouse,p_quantity,now());
  END IF;
 END IF;
 RETURN jsonb_build_object('product_id',p_product_id,'color',v_color.color_name,'quantity',p_quantity,'transfer_mode',p_transfer_mode);
END; $$;
REVOKE ALL ON FUNCTION public.pos_transfer_color_stock(uuid,text,uuid,uuid,uuid,uuid,uuid,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pos_transfer_color_stock(uuid,text,uuid,uuid,uuid,uuid,uuid,numeric,text) TO authenticated;
