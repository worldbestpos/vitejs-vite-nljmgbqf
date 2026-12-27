
alter function public.pos_create_sale(uuid,uuid,uuid,jsonb,numeric,text) security definer;
revoke all on function public.pos_create_sale(uuid,uuid,uuid,jsonb,numeric,text) from public, anon;
grant execute on function public.pos_create_sale(uuid,uuid,uuid,jsonb,numeric,text) to authenticated;

revoke all on function public.sync_product_color_available() from public, anon, authenticated;
