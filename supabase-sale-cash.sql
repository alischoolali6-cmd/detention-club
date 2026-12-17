-- Detention Club: after-National-Day sale + cash on delivery
alter table po_products add column if not exists was_fils int;
alter table po_orders add column if not exists pay_method text not null default 'benefit';

-- sale prices (was_fils = old price shown crossed out)
update po_products set was_fils = 500, price_fils = 100 where id = 1;
update po_products set was_fils = 1000, price_fils = 500 where id = 2;
update po_products set was_fils = 1000, price_fils = 500 where id = 3;
update po_products set was_fils = 1000, price_fils = 700 where id = 4;
update po_products set was_fils = 1500, price_fils = 700 where id = 5;
update po_products set was_fils = 2000, price_fils = 1200 where id = 6;
update po_products set was_fils = 2000, price_fils = 1300 where id = 7;
update po_products set was_fils = 2000, price_fils = 1000 where id = 8;
update po_products set was_fils = 500, price_fils = 100 where id = 9;
update po_products set was_fils = 700, price_fils = 500 where id = 10;
update po_products set was_fils = 1000, price_fils = 200 where id = 11;
update po_products set was_fils = 1000, price_fils = 600 where id = 12;
update po_products set was_fils = 1000, price_fils = 600 where id = 13;

drop function if exists po_place_order(text,text,text,int,text,text,text,text,jsonb,text);

create or replace function po_store() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'orders_open', s.orders_open and s.iban <> '', 'iban', s.iban, 'account_name', s.account_name,
    'hold_minutes', s.hold_minutes, 'max_qty_per_item', s.max_qty_per_item, 'delivery_text', s.delivery_text,
    'delivery_default_fils', s.delivery_default_fils, 'free_delivery_over_fils', s.free_delivery_over_fils,
    'delivery_days', s.delivery_days, 'whatsapp', s.whatsapp, 'cash_ok', true,
    'blocks', coalesce((select jsonb_object_agg(b.block::text, case when b.active then b.fee_fils else -1 end) from po_blocks b), '{}'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'price_fils', p.price_fils, 'was_fils', p.was_fils, 'image', p.image, 'images', coalesce(to_jsonb(p.images), '[]'::jsonb),
        'description', p.description, 'category', p.category, 'stock', p.stock, 'quality', p.quality, 'material', p.material,
        'size', p.size, 'features', p.features, 'featured', p.featured,
        'rating', (select round(avg(r.rating)::numeric, 1) from po_reviews r where r.product_id = p.id and r.approved),
        'reviews', (select count(*) from po_reviews r where r.product_id = p.id and r.approved),
        'sold', coalesce((select sum((l->>'qty')::int) from po_orders o, jsonb_array_elements(o.items) l
                          where o.paid and (l->>'id')::int = p.id and coalesce((l->>'free')::boolean, false) = false), 0)
      ) order by p.sort, p.id) from po_products p where p.active), '[]'::jsonb),
    'recent_reviews', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('name', r.name, 'rating', r.rating, 'comment', r.comment, 'product', p.name, 'at', r.created_at) x
        from po_reviews r join po_products p on p.id = r.product_id
        where r.approved and r.rating >= 4 and r.comment is not null order by r.created_at desc limit 6) t), '[]'::jsonb))
  from po_settings s where s.id = 1
$$;

create or replace function po_place_order(p_name text, p_phone text, p_area text, p_block int, p_road text, p_house text, p_flat text,
                                          p_note text, p_items jsonb, p_promo text default null, p_pay text default 'benefit')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  s po_settings%rowtype;
  v_phone text := nullif(regexp_replace(coalesce(p_phone,''), '[^0-9+]', '', 'g'), '');
  v_items jsonb := '[]'::jsonb; v_total int := 0; v_goods int := 0; it jsonb; pr po_products%rowtype; q int;
  v_code text; v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_hold timestamptz; v_fee int; v_amount int;
  v_promo text := nullif(upper(trim(coalesce(p_promo,''))), ''); v_disc int := 0; calc jsonb; g jsonb;
  v_cash boolean := lower(coalesce(p_pay,'')) = 'cash';
begin
  perform po_expire();
  select * into s from po_settings where id = 1;
  if not s.orders_open or (s.iban = '' and not v_cash) then raise exception 'Online orders are closed right now.'; end if;
  if length(trim(coalesce(p_name,''))) < 3 or length(p_name) > 80 then raise exception 'Please enter your full name.'; end if;
  if v_phone is null or length(regexp_replace(v_phone,'[^0-9]','','g')) < 8 or length(v_phone) > 18 then raise exception 'Please enter a valid phone number.'; end if;
  if p_block is null or p_block not between 1 and 9999 then raise exception 'Please enter your block number.'; end if;
  if length(trim(coalesce(p_road,''))) < 1 then raise exception 'Please enter your road number.'; end if;
  if length(trim(coalesce(p_house,''))) < 1 then raise exception 'Please enter your house or building number.'; end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Your cart is empty.'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    q := coalesce((it->>'qty')::int, 0);
    if q < 1 then continue; end if;
    if q > s.max_qty_per_item then raise exception 'You can order up to % of each item.', s.max_qty_per_item; end if;
    select * into pr from po_products where id = (it->>'id')::int and active for update;
    if not found then raise exception 'One of the items is no longer available. Please refresh the page.'; end if;
    if pr.stock is not null and q > pr.stock then
      if pr.stock = 0 then raise exception '% is sold out. Please remove it from your cart.', pr.name; end if;
      raise exception 'Only % left of %. Please lower the quantity.', pr.stock, pr.name;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('id', pr.id, 'name', pr.name, 'price_fils', pr.price_fils, 'qty', q));
    v_total := v_total + pr.price_fils * q;
  end loop;
  if jsonb_array_length(v_items) = 0 or v_total <= 0 then raise exception 'Your cart is empty.'; end if;
  v_goods := v_total;

  if v_promo is not null then
    perform 1 from po_promos where code = v_promo for update;
    calc := po_promo_calc(v_promo, v_items, 'customer', v_phone);
    if not (calc->>'ok')::boolean then raise exception '%', (calc->>'message') || ' Remove the promo code and try again.'; end if;
    v_disc := (calc->>'discount_fils')::int;
    for g in select * from jsonb_array_elements(calc->'gifts') loop
      v_items := v_items || jsonb_build_array(g);
      v_total := v_total + (g->>'price_fils')::int * (g->>'qty')::int;
    end loop;
  end if;

  v_fee := po_delivery_fee(p_block, greatest(0, v_total - v_disc));
  if v_fee is null then raise exception 'Sorry, we do not deliver to block % yet. Message us on Instagram and we will try to help.', p_block; end if;
  v_amount := v_total - v_disc + v_fee;

  if (select count(*) from po_orders where phone = v_phone and created_at > now() - interval '1 hour') >= 6 then
    raise exception 'Too many orders from this phone number. Please try again later.';
  end if;
  if (select count(*) from po_orders where status = 'pending_payment' and hold_expires_at > now()) >= 100 then
    raise exception 'Many people are ordering right now. Please try again in a few minutes.';
  end if;

  loop
    v_code := 'DC-' || (select string_agg(substr(alphabet, 1 + floor(random()*length(alphabet))::int, 1), '') from generate_series(1,6));
    exit when not exists (select 1 from po_orders where code = v_code);
  end loop;
  v_hold := case when v_cash then null else now() + make_interval(mins => s.hold_minutes) end;
  insert into po_orders (code, customer_type, name, phone, area, block, road, house, flat, address_note, items, subtotal_fils, discount_fils, promo_code,
                         delivery_fils, amount_fils, hold_expires_at, claim_token_hash, status, paid, paid_at, paid_fils, pay_method)
  values (v_code, 'customer', trim(p_name), v_phone, nullif(left(trim(coalesce(p_area,'')),60),''), p_block, left(trim(p_road),20), left(trim(p_house),20),
          nullif(left(trim(coalesce(p_flat,'')),20),''), nullif(left(trim(coalesce(p_note,'')),300),''),
          v_items, v_total, v_disc, case when v_promo is not null and v_disc > 0 then v_promo end,
          v_fee, v_amount, v_hold, encode(sha256(convert_to(v_token, 'utf8')), 'hex'),
          case when v_amount <= 0 then 'paid' else 'pending_payment' end, v_amount <= 0,
          case when v_amount <= 0 then now() end, case when v_amount <= 0 then 0 end, case when v_cash then 'cash' else 'benefit' end);
  return jsonb_build_object('code', v_code, 'claim_token', v_token, 'subtotal_fils', v_total, 'discount_fils', v_disc,
    'promo_code', case when v_disc > 0 then v_promo end, 'delivery_fils', v_fee, 'amount_fils', v_amount, 'items', v_items,
    'hold_expires_at', v_hold, 'free', v_amount <= 0, 'pay_method', case when v_cash then 'cash' else 'benefit' end);
end $$;

create or replace function po_track(p_code text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o po_orders%rowtype; d8 text := right(regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g'), 8);
begin
  perform po_expire();
  select * into o from po_orders where code = upper(trim(coalesce(p_code,'')));
  if not found or length(d8) < 8 or right(regexp_replace(coalesce(o.phone,''),'[^0-9]','','g'), 8) <> d8 then return null; end if;
  return jsonb_build_object('code', o.code, 'name', split_part(o.name,' ',1), 'status', o.status, 'paid', o.paid, 'items', o.items,
    'subtotal_fils', o.subtotal_fils, 'discount_fils', o.discount_fils, 'delivery_fils', o.delivery_fils, 'amount_fils', o.amount_fils,
    'block', o.block, 'pay_method', o.pay_method, 'created_at', o.created_at, 'paid_at', o.paid_at, 'out_at', o.out_at, 'delivered_at', o.delivered_at);
end $$;

revoke all on function po_place_order(text,text,text,int,text,text,text,text,jsonb,text,text) from public;
grant execute on function po_place_order(text,text,text,int,text,text,text,text,jsonb,text,text) to anon, authenticated;
grant execute on function po_store() to anon, authenticated;
grant execute on function po_track(text,text) to anon, authenticated;
