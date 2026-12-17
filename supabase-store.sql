-- =====================================================================
-- Detention Club online store (run AFTER supabase-preorder.sql).
-- Delivery by block, stock, product details, verified reviews, order
-- tracking, visitor analytics and the AI shop assistant's chat log.
-- Safe to run more than once.
-- =====================================================================

-- ============ SETTINGS ============
alter table po_settings add column if not exists delivery_default_fils int;          -- fee for any block not in the list (null = only listed blocks)
alter table po_settings add column if not exists free_delivery_over_fils int;        -- free delivery when the items cost at least this (null = never)
alter table po_settings add column if not exists delivery_days text not null default '1 to 2 days';
alter table po_settings add column if not exists whatsapp text not null default '';
do $$ begin
  alter table po_settings add constraint po_settings_delivery_chk check (
    (delivery_default_fils is null or delivery_default_fils between 0 and 20000)
    and (free_delivery_over_fils is null or free_delivery_over_fils > 0));
exception when duplicate_object then null; end $$;
update po_settings set delivery_default_fils = coalesce(delivery_default_fils, 1000),
  delivery_text = case when delivery_text ilike '%stall%' or delivery_text ilike '%quest school%' or delivery_text ilike '%pick up%'
                       then 'We will message you on WhatsApp before we come. Delivery takes 1 to 2 days.' else delivery_text end
where id = 1;

-- ============ DELIVERY FEES BY BLOCK ============
create table if not exists po_blocks (
  block int primary key check (block between 1 and 9999),
  fee_fils int not null check (fee_fils between 0 and 20000),
  active boolean not null default true,         -- false = we do not deliver to this block
  area text,
  updated_at timestamptz not null default now()
);
alter table po_blocks enable row level security;
drop policy if exists "admin all po_blocks" on po_blocks;
create policy "admin all po_blocks" on po_blocks for all to authenticated using (true) with check (true);
grant select, insert, update, delete on po_blocks to authenticated, service_role;

create or replace function po_delivery_fee(p_block int, p_items_fils int default 0) returns int
language plpgsql stable security definer set search_path = public as $$
declare s po_settings%rowtype; b po_blocks%rowtype;
begin
  select * into s from po_settings where id = 1;
  if p_block is null then return null; end if;
  select * into b from po_blocks where block = p_block;
  if found and not b.active then return null; end if;
  if s.free_delivery_over_fils is not null and p_items_fils >= s.free_delivery_over_fils then return 0; end if;
  if found then return b.fee_fils; end if;
  return s.delivery_default_fils;   -- null = we do not deliver there
end $$;

-- ============ PRODUCTS ============
alter table po_products add column if not exists category text not null default 'squish';
alter table po_products add column if not exists stock int check (stock is null or stock >= 0);   -- null = not counted
alter table po_products add column if not exists quality text;      -- e.g. "Slow-rising, soft-touch"
alter table po_products add column if not exists material text;
alter table po_products add column if not exists size text;
alter table po_products add column if not exists features text;     -- one point per line
alter table po_products add column if not exists featured boolean not null default false;
alter table po_products add column if not exists images text[];     -- extra photos
alter table po_products add column if not exists created_at timestamptz not null default now();
update po_products set category = 'fidget' where id in (9, 10) and category = 'squish';
update po_products set category = 'fun'    where id in (11, 12, 13) and category = 'squish';
update po_products set featured = true where id in (5, 8, 6) and not exists (select 1 from po_products where featured);
update po_products set images = array['images/banana-squishies.jpeg'] where id = 4 and images is null;
update po_products set images = array['images/watermelon-squishies.jpeg'] where id = 3 and images is null;
update po_products set images = array['images/cheer-megaphones.jpeg'] where id = 11 and images is null;
update po_products set images = array['images/3d-printed-gradient-items.jpeg'] where id = 9 and images is null;
update po_products set images = array['images/silicone-cup-phone-holders.jpeg'] where id = 10 and images is null;
update po_products set images = array['images/fashionable-glasses.jpeg'] where id = 12 and images is null;

-- ============ ORDERS: delivery address + new statuses ============
alter table po_orders add column if not exists area text;
alter table po_orders add column if not exists block int;
alter table po_orders add column if not exists road text;
alter table po_orders add column if not exists house text;
alter table po_orders add column if not exists flat text;
alter table po_orders add column if not exists address_note text;
alter table po_orders add column if not exists delivery_fils int not null default 0;
alter table po_orders add column if not exists out_at timestamptz;
alter table po_orders add column if not exists stock_taken boolean not null default false;
alter table po_orders drop constraint if exists po_orders_customer_type_check;
alter table po_orders add constraint po_orders_customer_type_check check (customer_type in ('teacher','student','guest','customer'));
alter table po_orders drop constraint if exists po_orders_status_check;
alter table po_orders add constraint po_orders_status_check check (status in ('pending_payment','paid','out_for_delivery','delivered','cancelled','expired'));
create index if not exists po_orders_created_idx on po_orders (created_at desc);

-- take paid items out of stock (works for the payment checker, free orders and admin edits)
create or replace function po_take_stock() returns trigger language plpgsql security definer set search_path = public as $$
declare l jsonb;
begin
  if new.paid and not new.stock_taken then
    for l in select * from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) loop
      update po_products set stock = greatest(0, stock - coalesce((l->>'qty')::int, 0)) where id = (l->>'id')::int and stock is not null;
    end loop;
    new.stock_taken := true;
  end if;
  return new;
end $$;
drop trigger if exists po_take_stock on po_orders;
create trigger po_take_stock before insert or update of paid on po_orders for each row execute function po_take_stock();
update po_orders set stock_taken = true where paid and not stock_taken;   -- old orders: stock already counted by hand

-- ============ REVIEWS (only real buyers) ============
create table if not exists po_reviews (
  id bigint generated by default as identity primary key,
  product_id int not null references po_products(id) on delete cascade,
  order_code text not null,
  name text not null,
  rating int not null check (rating between 1 and 5),
  comment text check (comment is null or length(comment) <= 600),
  approved boolean not null default true,
  created_at timestamptz not null default now(),
  unique (order_code, product_id)
);
alter table po_reviews enable row level security;
drop policy if exists "admin all po_reviews" on po_reviews;
create policy "admin all po_reviews" on po_reviews for all to authenticated using (true) with check (true);
grant select, insert, update, delete on po_reviews to authenticated, service_role;

create or replace function po_add_review(p_code text, p_phone text, p_product int, p_rating int, p_comment text, p_name text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o po_orders%rowtype; d8 text := right(regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g'), 8);
begin
  select * into o from po_orders where code = upper(trim(coalesce(p_code,'')));
  if not found or length(d8) < 8 or right(regexp_replace(coalesce(o.phone,''),'[^0-9]','','g'), 8) <> d8 then
    return jsonb_build_object('ok', false, 'message', 'We could not find an order with this code and phone number.');
  end if;
  if not o.paid then return jsonb_build_object('ok', false, 'message', 'You can review an item after your order is paid.'); end if;
  if not exists (select 1 from jsonb_array_elements(o.items) l where (l->>'id')::int = p_product) then
    return jsonb_build_object('ok', false, 'message', 'This item is not in that order.');
  end if;
  if p_rating is null or p_rating not between 1 and 5 then return jsonb_build_object('ok', false, 'message', 'Choose 1 to 5 stars.'); end if;
  insert into po_reviews (product_id, order_code, name, rating, comment)
  values (p_product, o.code, left(coalesce(nullif(trim(p_name),''), split_part(o.name,' ',1)), 40), p_rating, nullif(left(trim(coalesce(p_comment,'')), 600), ''))
  on conflict (order_code, product_id) do update set rating = excluded.rating, comment = excluded.comment, name = excluded.name, created_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function po_get_reviews(p_product int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'rating', r.rating, 'comment', r.comment, 'at', r.created_at) order by r.created_at desc), '[]'::jsonb)
  from (select * from po_reviews where product_id = p_product and approved order by created_at desc limit 50) r
$$;

-- ============ STORE CONFIG (one call loads the whole shop) ============
create or replace function po_store() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'orders_open', s.orders_open and s.iban <> '', 'iban', s.iban, 'account_name', s.account_name,
    'hold_minutes', s.hold_minutes, 'max_qty_per_item', s.max_qty_per_item, 'delivery_text', s.delivery_text,
    'delivery_default_fils', s.delivery_default_fils, 'free_delivery_over_fils', s.free_delivery_over_fils,
    'delivery_days', s.delivery_days, 'whatsapp', s.whatsapp,
    'blocks', coalesce((select jsonb_object_agg(b.block::text, case when b.active then b.fee_fils else -1 end) from po_blocks b), '{}'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'price_fils', p.price_fils, 'image', p.image, 'images', coalesce(to_jsonb(p.images), '[]'::jsonb),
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

-- ============ PLACE A DELIVERY ORDER ============
create or replace function po_place_order(p_name text, p_phone text, p_area text, p_block int, p_road text, p_house text, p_flat text,
                                          p_note text, p_items jsonb, p_promo text default null)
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
begin
  perform po_expire();
  select * into s from po_settings where id = 1;
  if not s.orders_open or s.iban = '' then raise exception 'Online orders are closed right now.'; end if;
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
  v_hold := now() + make_interval(mins => s.hold_minutes);
  insert into po_orders (code, customer_type, name, phone, area, block, road, house, flat, address_note, items, subtotal_fils, discount_fils, promo_code,
                         delivery_fils, amount_fils, hold_expires_at, claim_token_hash, status, paid, paid_at, paid_fils)
  values (v_code, 'customer', trim(p_name), v_phone, nullif(left(trim(coalesce(p_area,'')),60),''), p_block, left(trim(p_road),20), left(trim(p_house),20),
          nullif(left(trim(coalesce(p_flat,'')),20),''), nullif(left(trim(coalesce(p_note,'')),300),''),
          v_items, v_total, v_disc, case when v_promo is not null and v_disc > 0 then v_promo end,
          v_fee, v_amount, v_hold, encode(sha256(convert_to(v_token, 'utf8')), 'hex'),
          case when v_amount <= 0 then 'paid' else 'pending_payment' end, v_amount <= 0,
          case when v_amount <= 0 then now() end, case when v_amount <= 0 then 0 end);
  return jsonb_build_object('code', v_code, 'claim_token', v_token, 'subtotal_fils', v_total, 'discount_fils', v_disc,
    'promo_code', case when v_disc > 0 then v_promo end, 'delivery_fils', v_fee, 'amount_fils', v_amount, 'items', v_items,
    'hold_expires_at', v_hold, 'free', v_amount <= 0);
end $$;

-- ============ TRACK AN ORDER (code + phone) ============
create or replace function po_track(p_code text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o po_orders%rowtype; d8 text := right(regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g'), 8);
begin
  perform po_expire();
  select * into o from po_orders where code = upper(trim(coalesce(p_code,'')));
  if not found or length(d8) < 8 or right(regexp_replace(coalesce(o.phone,''),'[^0-9]','','g'), 8) <> d8 then return null; end if;
  return jsonb_build_object('code', o.code, 'name', split_part(o.name,' ',1), 'status', o.status, 'paid', o.paid, 'items', o.items,
    'subtotal_fils', o.subtotal_fils, 'discount_fils', o.discount_fils, 'delivery_fils', o.delivery_fils, 'amount_fils', o.amount_fils,
    'block', o.block, 'created_at', o.created_at, 'paid_at', o.paid_at, 'out_at', o.out_at, 'delivered_at', o.delivered_at);
end $$;

-- ============ ANALYTICS ============
create table if not exists po_events (
  id bigint generated by default as identity primary key,
  visitor_id text check (visitor_id is null or length(visitor_id) <= 64),
  type text not null check (type in ('view','product','add','cart','checkout','order','search','chat')),
  product_id int,
  path text check (path is null or length(path) <= 200),
  ref text check (ref is null or length(ref) <= 200),
  device text check (device is null or device in ('mobile','desktop')),
  q text check (q is null or length(q) <= 80),
  at timestamptz not null default now()
);
create index if not exists po_events_at_idx on po_events (at desc);
alter table po_events enable row level security;
drop policy if exists "anyone logs an event" on po_events;
create policy "anyone logs an event" on po_events for insert to anon, authenticated with check (true);
drop policy if exists "admin reads events" on po_events;
create policy "admin reads events" on po_events for select to authenticated using (true);
drop policy if exists "admin deletes events" on po_events;
create policy "admin deletes events" on po_events for delete to authenticated using (true);
grant insert on po_events to anon;
grant select, insert, delete on po_events to authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- ============ AI ASSISTANT CHAT LOG ============
create table if not exists po_chats (
  id bigint generated by default as identity primary key,
  visitor_id text,
  question text not null,
  answer text,
  at timestamptz not null default now()
);
create index if not exists po_chats_at_idx on po_chats (at desc);
alter table po_chats enable row level security;
drop policy if exists "admin all po_chats" on po_chats;
create policy "admin all po_chats" on po_chats for all to authenticated using (true) with check (true);
grant select, insert, delete on po_chats to authenticated, service_role;

-- ============ PERMISSIONS ============
revoke all on function po_delivery_fee(int,int) from public;
revoke all on function po_store() from public;
revoke all on function po_place_order(text,text,text,int,text,text,text,text,jsonb,text) from public;
revoke all on function po_track(text,text) from public;
revoke all on function po_add_review(text,text,int,int,text,text) from public;
revoke all on function po_get_reviews(int) from public;
grant execute on function po_delivery_fee(int,int) to anon, authenticated, service_role;
grant execute on function po_store() to anon, authenticated, service_role;
grant execute on function po_place_order(text,text,text,int,text,text,text,text,jsonb,text) to anon, authenticated;
grant execute on function po_track(text,text) to anon, authenticated;
grant execute on function po_add_review(text,text,int,int,text,text) to anon, authenticated;
grant execute on function po_get_reviews(int) to anon, authenticated;
