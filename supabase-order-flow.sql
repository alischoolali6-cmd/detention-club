-- Detention Club: order flow for the Paperclip orders agent (17 Dec 2026)
-- Adds: customer email at checkout, friends pickup code, "ready" step on the tracking page,
-- and a private agent key so the orders agent can read orders and move them along.
-- Run once in Supabase → SQL Editor.

alter table po_orders add column if not exists email text;
alter table po_orders add column if not exists pickup boolean not null default false;
alter table po_orders add column if not exists ready_at timestamptz;
alter table po_orders add column if not exists agent_log jsonb not null default '[]'::jsonb;

-- Old version had 11 arguments; remove it so the website calls the new one.
drop function if exists po_place_order(text,text,text,int,text,text,text,text,jsonb,text,text);

create or replace function po_place_order(p_name text, p_phone text, p_area text, p_block int, p_road text, p_house text, p_flat text,
                                          p_note text, p_items jsonb, p_promo text default null, p_pay text default 'benefit',
                                          p_email text default null, p_pickup text default null)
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
  v_cash boolean := lower(coalesce(p_pay,'')) = 'cash'; v_v text; vx jsonb; v_name text;
  v_email text := nullif(lower(trim(coalesce(p_email,''))), '');
  v_pickup boolean := encode(sha256(convert_to(upper(trim(coalesce(p_pickup,''))), 'utf8')), 'hex') = '31398fe327f456fc6d68dad72acc9e6d25723e9fc90eebe749d76ad782fe2164';
begin
  perform po_expire();
  select * into s from po_settings where id = 1;
  if not s.orders_open or (s.iban = '' and not v_cash) then raise exception 'Online orders are closed right now.'; end if;
  if length(trim(coalesce(p_name,''))) < 3 or length(p_name) > 80 then raise exception 'Please enter your full name.'; end if;
  if v_phone is null or length(regexp_replace(v_phone,'[^0-9]','','g')) < 8 or length(v_phone) > 18 then raise exception 'Please enter a valid phone number.'; end if;
  if v_email is null or length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please enter a valid email address.'; end if;
  if nullif(trim(coalesce(p_pickup,'')),'') is not null and not v_pickup then raise exception 'That pickup code is not right. Check it or choose delivery.'; end if;
  if not v_pickup then
    if p_block is null or p_block not between 1 and 9999 then raise exception 'Please enter your block number.'; end if;
    if length(trim(coalesce(p_road,''))) < 1 then raise exception 'Please enter your road number.'; end if;
    if length(trim(coalesce(p_house,''))) < 1 then raise exception 'Please enter your house or building number.'; end if;
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Your cart is empty.'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    q := coalesce((it->>'qty')::int, 0);
    if q < 1 then continue; end if;
    if q > s.max_qty_per_item then raise exception 'You can order up to % of each item.', s.max_qty_per_item; end if;
    select * into pr from po_products where id = (it->>'id')::int and active for update;
    if not found then raise exception 'One of the items is no longer available. Please refresh the page.'; end if;
    v_v := nullif(trim(coalesce(it->>'v','')), ''); v_name := pr.name;
    if jsonb_array_length(coalesce(pr.variants, '[]'::jsonb)) > 0 then
      select x into vx from jsonb_array_elements(pr.variants) x where x->>'name' = v_v limit 1;
      if vx is null then raise exception 'Please choose a % for %.', lower(coalesce(pr.variant_label, 'option')), pr.name; end if;
      if (vx->>'stock') is not null and q > (vx->>'stock')::int then
        if (vx->>'stock')::int <= 0 then raise exception '% (%) is out of stock. Please remove it from your cart.', pr.name, v_v; end if;
        raise exception 'Only % left of % (%). Please lower the quantity.', vx->>'stock', pr.name, v_v;
      end if;
      v_name := pr.name || ' · ' || v_v;
    else
      v_v := null;
      if pr.stock is not null and q > pr.stock then
        if pr.stock = 0 then raise exception '% is out of stock. Please remove it from your cart.', pr.name; end if;
        raise exception 'Only % left of %. Please lower the quantity.', pr.stock, pr.name;
      end if;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', pr.id, 'name', v_name, 'price_fils', pr.price_fils, 'qty', q, 'v', v_v)));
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

  v_fee := case when v_pickup then 0 else po_delivery_fee(p_block, greatest(0, v_total - v_disc)) end;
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
                         delivery_fils, amount_fils, hold_expires_at, claim_token_hash, status, paid, paid_at, paid_fils, pay_method, email, pickup)
  values (v_code, 'customer', trim(p_name), v_phone, nullif(left(trim(coalesce(p_area,'')),60),''), case when v_pickup then null else p_block end, case when v_pickup then 'PICKUP' else left(trim(p_road),20) end, case when v_pickup then 'PICKUP' else left(trim(p_house),20) end,
          nullif(left(trim(coalesce(p_flat,'')),20),''), nullif(left(trim(coalesce(p_note,'')),300),''),
          v_items, v_total, v_disc, case when v_promo is not null and v_disc > 0 then v_promo end,
          v_fee, v_amount, v_hold, encode(sha256(convert_to(v_token, 'utf8')), 'hex'),
          case when v_amount <= 0 then 'paid' else 'pending_payment' end, v_amount <= 0,
          case when v_amount <= 0 then now() end, case when v_amount <= 0 then 0 end, case when v_cash then 'cash' else 'benefit' end, v_email, v_pickup);
  return jsonb_build_object('code', v_code, 'claim_token', v_token, 'subtotal_fils', v_total, 'discount_fils', v_disc,
    'promo_code', case when v_disc > 0 then v_promo end, 'delivery_fils', v_fee, 'amount_fils', v_amount, 'items', v_items,
    'hold_expires_at', v_hold, 'free', v_amount <= 0, 'pay_method', case when v_cash then 'cash' else 'benefit' end, 'pickup', v_pickup);
end $$;
revoke all on function po_place_order(text,text,text,int,text,text,text,text,jsonb,text,text,text,text) from public;
grant execute on function po_place_order(text,text,text,int,text,text,text,text,jsonb,text,text,text,text) to anon, authenticated;

-- Tracking page: also shows "Ready" and pickup orders.
create or replace function po_track(p_code text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o po_orders%rowtype; d8 text := right(regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g'), 8);
begin
  perform po_expire();
  select * into o from po_orders where code = upper(trim(coalesce(p_code,'')));
  if not found or length(d8) < 8 or right(regexp_replace(coalesce(o.phone,''),'[^0-9]','','g'), 8) <> d8 then return null; end if;
  return jsonb_build_object('code', o.code, 'name', split_part(o.name,' ',1), 'status', o.status, 'paid', o.paid, 'items', o.items,
    'subtotal_fils', o.subtotal_fils, 'discount_fils', o.discount_fils, 'delivery_fils', o.delivery_fils, 'amount_fils', o.amount_fils,
    'block', o.block, 'pay_method', o.pay_method, 'pickup', o.pickup, 'created_at', o.created_at, 'paid_at', o.paid_at,
    'ready_at', o.ready_at, 'out_at', o.out_at, 'delivered_at', o.delivered_at);
end $$;
grant execute on function po_track(text,text) to anon, authenticated;

-- ===== Private key for the orders agent (only its fingerprint is stored here) =====
create table if not exists po_agent_keys (key_hash text primary key, label text, created_at timestamptz not null default now());
alter table po_agent_keys enable row level security;   -- no policies: nobody can read it through the website
insert into po_agent_keys (key_hash, label) values ('3d1a3de889892c82253347c592f0bb29663f559c02725e84a51d839f0c08cf92', 'paperclip orders agent') on conflict do nothing;

create or replace function po_agent_ok(p_key text) returns boolean
language sql security definer set search_path = public as $$
  select exists (select 1 from po_agent_keys where key_hash = encode(sha256(convert_to(coalesce(p_key,''), 'utf8')), 'hex'));
$$;
revoke all on function po_agent_ok(text) from public, anon, authenticated;

-- Orders from the last N days (new and in progress), with everything the agent needs.
create or replace function po_agent_orders(p_key text, p_days int default 14) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not po_agent_ok(p_key) then raise exception 'not allowed'; end if;
  perform po_expire();
  return coalesce((select jsonb_agg(jsonb_build_object(
    'code', o.code, 'status', o.status, 'paid', o.paid, 'pay_method', o.pay_method, 'pickup', o.pickup,
    'name', o.name, 'phone', o.phone, 'email', o.email, 'area', o.area, 'block', o.block, 'road', o.road, 'house', o.house,
    'flat', o.flat, 'note', o.address_note, 'items', o.items, 'subtotal_fils', o.subtotal_fils, 'discount_fils', o.discount_fils,
    'delivery_fils', o.delivery_fils, 'amount_fils', o.amount_fils, 'created_at', o.created_at, 'paid_at', o.paid_at,
    'ready_at', o.ready_at, 'out_at', o.out_at, 'delivered_at', o.delivered_at, 'agent_log', o.agent_log) order by o.created_at)
    from po_orders o where o.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days,14), 60)))), '[]'::jsonb);
end $$;

-- Move an order along. Actions: ready, out, delivered, log (record that an email was sent etc.)
create or replace function po_agent_update(p_key text, p_code text, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o po_orders%rowtype; t timestamptz := now();
begin
  if not po_agent_ok(p_key) then raise exception 'not allowed'; end if;
  select * into o from po_orders where code = upper(trim(coalesce(p_code,''))) for update;
  if not found then raise exception 'order not found'; end if;
  if o.status in ('cancelled','expired') then raise exception 'order is %', o.status; end if;
  if o.status = 'pending_payment' and o.pay_method <> 'cash' and p_action <> 'log' then raise exception 'order is not paid yet'; end if;
  if p_action = 'ready' then
    update po_orders set ready_at = coalesce(ready_at, t) where id = o.id;
  elsif p_action = 'out' then
    update po_orders set status = 'out_for_delivery', out_at = t, ready_at = coalesce(ready_at, t) where id = o.id;
  elsif p_action = 'delivered' then
    if o.pay_method = 'cash' and not o.paid then
      update po_orders set status = 'delivered', delivered_at = t, ready_at = coalesce(ready_at, t), paid = true, paid_at = t, paid_fils = o.amount_fils where id = o.id;
    else
      update po_orders set status = 'delivered', delivered_at = t, ready_at = coalesce(ready_at, t) where id = o.id;
    end if;
  elsif p_action <> 'log' then
    raise exception 'unknown action %', p_action;
  end if;
  update po_orders set agent_log = agent_log || jsonb_build_array(jsonb_build_object('at', t, 'action', p_action, 'note', left(coalesce(p_note,''), 300))) where id = o.id;
  return (select jsonb_build_object('code', code, 'status', status, 'ready_at', ready_at, 'out_at', out_at, 'delivered_at', delivered_at, 'paid', paid) from po_orders where id = o.id);
end $$;

revoke all on function po_agent_orders(text,int) from public;
revoke all on function po_agent_update(text,text,text,text) from public;
grant execute on function po_agent_orders(text,int) to anon;
grant execute on function po_agent_update(text,text,text,text) to anon;

notify pgrst, 'reload schema';

-- ===== Cloud order flow (Edge Function "order-flow"): remembers which emails were sent and the Parcel booking =====
alter table po_orders add column if not exists mail_confirm_at timestamptz;
alter table po_orders add column if not exists mail_out_at timestamptz;
alter table po_orders add column if not exists mail_thanks_at timestamptz;
alter table po_orders add column if not exists parcel_id text;
notify pgrst, 'reload schema';
