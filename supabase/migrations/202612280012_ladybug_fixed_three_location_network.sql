-- Convert the existing single-company setup into the fixed three-location LADYBUG Bags Store network.
-- Existing Ranjana branch and warehouse IDs are preserved so stock, receipts and movement history remain attached.
DO $$
DECLARE
  v_company uuid := '4925f5b1-f72c-46c0-9c21-89cba0a210b2';
  v_ranjana uuid := '6a2e4b2b-ccba-4676-b7a5-fdc996716b74';
  v_stc uuid;
BEGIN
  UPDATE public.companies
  SET company_name='LADYBUG Bags Store', updated_at=now()
  WHERE id=v_company;

  UPDATE public.branches
  SET branch_name='Ranjana Complex', is_head_office=true
  WHERE id=v_ranjana AND company_id=v_company;

  INSERT INTO public.branches(company_id,branch_name,branch_code,address,timezone,is_head_office,is_active)
  VALUES(v_company,'STC 85/86 Complex','STC8586','STC 85/86 Complex, New Road, Kathmandu, Nepal','Asia/Kathmandu',false,true)
  ON CONFLICT(company_id,branch_code) DO UPDATE
  SET branch_name=EXCLUDED.branch_name,address=EXCLUDED.address,is_active=true
  RETURNING id INTO v_stc;

  UPDATE public.warehouses
  SET warehouse_name='Main Warehouse', warehouse_code='WH1', is_default=true, is_active=true
  WHERE company_id=v_company AND id='14440c6b-ea04-46c4-9c5a-0258617d7b81';

  INSERT INTO public.branch_memberships(company_id,branch_id,user_id)
  SELECT v_company,v_stc,cm.user_id
  FROM public.company_members cm
  WHERE cm.company_id=v_company AND cm.role='owner' AND cm.is_active=true
  ON CONFLICT(branch_id,user_id) DO NOTHING;
END $$;
