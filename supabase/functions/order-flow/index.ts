// Detention Club: order-flow (Supabase Edge Function). Runs in the cloud, so it works with the Mac closed.
//
//   action "confirm"   (called by the checkout page right after an order is placed / paid)
//                      → emails the customer the order confirmation, and emails the shop "new order: get it ready".
//   action "ready"     (owner taps "Ready" in admin)
//                      → pickup order: tracking shows "Ready to collect" + email.
//                      → delivery order: books the Parcel driver (if Parcel is set up), tracking shows "On the way" + email.
//   action "delivered" (owner taps "Delivered" in admin)
//                      → marks delivered (cash orders marked paid) + thank-you / review email.
//
// "ready" and "delivered" only work for the logged-in admin. Each email is sent once (remembered in po_orders).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   GMAIL_APP_PASSWORD   Gmail app password of detentionclub0@gmail.com   (required for emails)
//   GMAIL_USER           default detentionclub0@gmail.com
//   OWNER_EMAIL          where "new order" notices go, default = GMAIL_USER
//   ADMIN_EMAIL          admin login, default ali@detentionclub.app
//   SITE_URL             default https://detention-club-omega.vercel.app
//   PARCEL_CLIENT_ID, PARCEL_SECRET_KEY, PARCEL_MODE ("test" or "live"), PARCEL_VEHICLE (default Bike)
//   PICKUP_BLOCK, PICKUP_PHONE, PICKUP_ADDRESS   our pickup point for the driver
// Without the Parcel secrets, "ready" still updates tracking and emails the customer; the driver is booked by hand.

import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const env = (k: string, d = "") => Deno.env.get(k) || d;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const secretKey = env("SUPABASE_SERVICE_ROLE_KEY") || (() => { try { const j = JSON.parse(env("SUPABASE_SECRET_KEYS", "{}")); return j.default || Object.values(j)[0]; } catch { return ""; } })();
const db = createClient(env("SUPABASE_URL"), secretKey as string);

// ---------- email ----------
const GMAIL = () => env("GMAIL_USER", "detentionclub0@gmail.com");
const SITE = () => env("SITE_URL", "https://detention-club-omega.vercel.app").replace(/\/$/, "");
async function sendMail(to: string, subject: string, text: string) {
  const pass = env("GMAIL_APP_PASSWORD");
  if (!pass) throw new Error("GMAIL_APP_PASSWORD secret is not set");
  const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: GMAIL(), pass } });
  await t.sendMail({ from: `"Detention Club" <${GMAIL()}>`, to, subject, text });
}
const bd = (f: number) => (Number(f || 0) / 1000).toFixed(3) + " BD";
const trackLink = (o: any) => SITE() + "/track.html?code=" + o.code;
const SIGN = "Kind regards,\nDetention Club\ndetentionclub0@gmail.com · Instagram @detention_club67";
// o._was = { productId: was_fils } is filled in by load() below (sale "was" price), used to show what the customer saved
const wasOf = (o: any, l: any) => Number((o._was || {})[l.id] || 0);
const saveOf = (o: any, l: any) => (!l.free && wasOf(o, l) > l.price_fils ? (wasOf(o, l) - l.price_fils) * l.qty : 0);
const savedTotal = (o: any) => (o.items || []).reduce((a: number, l: any) => a + saveOf(o, l), 0);
const itemsText = (o: any) => (o.items || []).map((l: any, i: number) => `  ${i + 1}. ${l.qty} x ${l.name}${l.free ? " (gift)" : " - " + bd(l.price_fils * l.qty) + (saveOf(o, l) ? " (was " + bd(wasOf(o, l) * l.qty) + ", you save " + bd(saveOf(o, l)) + ")" : "")}`).join("\n");
const addr = (o: any) => [o.flat && "Flat " + o.flat, o.house && "House " + o.house, o.road && "Road " + o.road, o.block && "Block " + o.block, o.area].filter(Boolean).join(", ");
const cashDue = (o: any) => o.pay_method === "cash" && !o.paid;
function totals(o: any) {
  let t = `Items: ${bd(o.subtotal_fils)}\n`;
  if (savedTotal(o)) t += `You saved with the Bahrain National Day sale: ${bd(savedTotal(o))}\n`;
  if (o.discount_fils) t += `Discount: -${bd(o.discount_fils)}\n`;
  t += o.pickup ? "Pickup: no delivery fee\n" : `Delivery: ${o.delivery_fils ? bd(o.delivery_fils) : "Free"}\n`;
  return t + `Total: ${bd(o.amount_fils)} (${o.pay_method === "cash" ? "cash" : "paid by BenefitPay"})`;
}
// Parcel pickup: the NEXT day at PICKUP_HOUR (default 12 = 12:00 noon, Bahrain). Same Day = delivered within 6 hours of pickup.
function nextDayPickup() { const h = Number(env("PICKUP_HOUR", "12")); const d = new Date(Date.now() + 27 * 3600e3); return d.toISOString().slice(0, 10) + "T" + String(h).padStart(2, "0") + ":00:00+03:00"; }
function pickupWords(iso: string) { const d = new Date(iso); const day = d.toLocaleDateString("en-GB", { timeZone: "Asia/Bahrain", weekday: "long", day: "numeric", month: "long" }); const h = Number(iso.slice(11, 13)); const hh = (x: number) => (x % 12 || 12) + ":00 " + (x < 12 ? "am" : "pm"); return { day, at: h === 12 ? "12:00 noon" : hh(h), by: hh(Math.min(h + 6, 23)) }; }
function email(o: any, step: string) {
  const hi = `Dear ${String(o.name).split(" ")[0]},\n\n`;
  if (step === "confirm") return { subject: `Order confirmed - Detention Club (${o.code})`, text: hi +
    `Thank you for your order. We have received it and we are getting it ready.\n\nORDER ${o.code}\n${itemsText(o)}\n\n${totals(o)}\n\n` +
    (o.pickup ? "PICKUP\nYou chose to collect your order. We will email you as soon as it is ready to collect.\n\n"
              : `DELIVERY\nAddress: ${addr(o)}\nWe will email you again when the driver is on the way.${cashDue(o) ? " Please have " + bd(o.amount_fils) + " in cash ready for the driver." : ""}\n\n`) +
    `Track your order any time:\n${trackLink(o)}\n\n${SIGN}` };
  if (step === "ready") return o.pickup
    ? { subject: `Your order is ready to collect - Detention Club (${o.code})`, text: hi + `Good news: your order ${o.code} is packed and ready to collect.\n\n${itemsText(o)}\n\n${cashDue(o) ? "Please bring " + bd(o.amount_fils) + " in cash.\n\n" : ""}Track your order:\n${trackLink(o)}\n\n${SIGN}` }
    : { subject: `Your order is on the way - Detention Club (${o.code})`, text: hi + `Your order ${o.code} is packed and a Parcel driver is booked.\n\nPickup: ${pickupWords(o._pickup || nextDayPickup()).day} at ${pickupWords(o._pickup || nextDayPickup()).at}. It will reach you within 6 hours of pickup (by about ${pickupWords(o._pickup || nextDayPickup()).by}).\n\nAddress: ${addr(o)}\n${cashDue(o) ? "Please have " + bd(o.amount_fils) + " in cash ready for the driver.\n" : ""}Please keep your phone nearby so the driver can call you.\n\nFollow it here:\n${trackLink(o)}\n\n${SIGN}` };
  return { subject: `Thank you for your order - Detention Club (${o.code})`, text: hi +
    `Thank you for ordering from Detention Club. We hope you love your toys!\n\nIt would mean a lot to us if you left a quick review: open any toy in our shop and press "Write a review", using your order code ${o.code}.\n${SITE()}/shop.html\n\nThank you for supporting a student-run shop.\n\n${SIGN}` };
}
function ownerNotice(o: any) {
  return { subject: `NEW ORDER ${o.code} - get it ready`, text:
    `New order ${o.code} from ${o.name} (${o.phone}).\n\nGet it ready:\n${itemsText(o)}\n\n` +
    (o.pickup ? "PICKUP (friend code): they collect it, no driver.\n" : `Deliver to: ${addr(o)}\n`) +
    `Total ${bd(o.amount_fils)} · ${o.pay_method === "cash" ? "CASH on delivery" : "paid by BenefitPay"}\n\n` +
    `When it's packed, open admin → this order → tap "Ready".\n${SITE()}/admin.html` };
}

// ---------- Parcel ----------
const PARCEL = "https://api.tryparcel.com";
const parcelReady = () => !!(env("PARCEL_CLIENT_ID") && env("PARCEL_SECRET_KEY") && env("PICKUP_BLOCK") && env("PICKUP_PHONE") && env("PICKUP_ADDRESS"));
function e164(p: string) { let s = String(p || "").replace(/[^\d+]/g, ""); if (s.startsWith("00")) s = "+" + s.slice(2); if (!s.startsWith("+")) s = (s.startsWith("973") ? "+" : "+973") + s; return s; }
async function parcelApi(method: string, path: string, token: string, body?: unknown) {
  const r = await fetch(PARCEL + path, { method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let d: any; try { d = JSON.parse(t); } catch { d = { message: t.slice(0, 200) }; }
  if (!r.ok || (d.status && d.status >= 400)) throw new Error("Parcel " + (d.status || r.status) + ": " + (d.message || "error"));
  return d;
}
async function bookParcel(o: any) {
  const live = env("PARCEL_MODE", "test") === "live";
  const basic = btoa(env("PARCEL_CLIENT_ID") + ":" + env("PARCEL_SECRET_KEY"));
  const tr = await fetch(PARCEL + "/oauth2/token", { method: "POST", headers: { Authorization: "Basic " + basic, "Content-Type": "application/json" }, body: JSON.stringify({ grant_type: "client_credentials", scope: live ? "api/tasks" : "api/test" }) });
  const tk = (await tr.json()).access_token; if (!tk) throw new Error("Parcel login failed");
  const blocks = (await parcelApi("GET", "/api/v4/blocks", tk)).data || [];
  const at = (n: number) => { const b = blocks.find((x: any) => +x.id === +n); if (!b) throw new Error("Block " + n + " not in Parcel's list"); return { lat: +b.latitude, lng: +b.longitude }; };
  const d = await parcelApi("POST", "/api/v4/task", tk, {
    type: 1, vehicle: env("PARCEL_VEHICLE", "Bike"),
    pickup: { name: "Detention Club", phone: e164(env("PICKUP_PHONE")), address: { fullAddress: env("PICKUP_ADDRESS"), location: at(+env("PICKUP_BLOCK")) }, instant: false, time: (o._pickup = nextDayPickup()) },   // next day 12:00, Same Day service
    deliveries: [{ name: o.name, phone: e164(o.phone), notes: [o.code, o.address_note].filter(Boolean).join(" · "), address: { fullAddress: addr(o), location: { ...at(o.block), accurate: false } },
      cashCollected: cashDue(o) ? o.amount_fils / 1000 : 0, orderId: o.code }],
  });
  return { id: String(d.data?.taskRelation || d.data?.id || ""), mode: live ? "live" : "test" };
}

// ---------- actions ----------
async function load(code: string) {
  const { data, error } = await db.from("po_orders").select("*").eq("code", String(code || "").trim().toUpperCase()).maybeSingle();
  if (error) throw error; if (!data) throw new Error("Order not found");
  const ids = [...new Set((data.items || []).map((l: any) => l.id))];
  if (ids.length) { const { data: ps } = await db.from("po_products").select("id,was_fils").in("id", ids); data._was = Object.fromEntries((ps || []).map((p: any) => [p.id, p.was_fils])); }
  return data;
}
async function isAdmin(req: Request) {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data } = await db.auth.getUser(jwt);
  return !!data?.user && data.user.email?.toLowerCase() === env("ADMIN_EMAIL", "ali@detentionclub.app").toLowerCase();
}
async function sha256(s: string) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((x) => x.toString(16).padStart(2, "0")).join(""); }
// claim the email slot first so two calls can never send twice
async function claim(o: any, col: string) {
  const { data } = await db.from("po_orders").update({ [col]: new Date().toISOString() }).eq("id", o.id).is(col, null).select("id");
  return !!(data && data.length);
}

async function confirm(code: string, token: string) {
  const o = await load(code);
  if (!token || (await sha256(token)) !== o.claim_token_hash) throw new Error("not allowed");
  if (!(o.paid || o.pay_method === "cash") || ["cancelled", "expired"].includes(o.status)) return { sent: false, reason: "not paid yet" };
  if (!(await claim(o, "mail_confirm_at"))) return { sent: false, reason: "already sent" };
  if (o.email) { const m = email(o, "confirm"); await sendMail(o.email, m.subject, m.text); }
  const n = ownerNotice(o); await sendMail(env("OWNER_EMAIL", GMAIL()), n.subject, n.text).catch(() => {});
  return { sent: !!o.email };
}
async function ready(code: string) {
  const o = await load(code); const now = new Date().toISOString(); const out: any = { code: o.code };
  if (["cancelled", "expired", "delivered"].includes(o.status)) throw new Error("This order is " + o.status + ".");
  if (!o.paid && o.pay_method !== "cash") throw new Error("This order is not paid yet.");
  if (o.pickup) {
    await db.from("po_orders").update({ ready_at: o.ready_at || now }).eq("id", o.id);
  } else {
    if (!o.parcel_id && parcelReady()) {
      const b = await bookParcel(o); out.parcel = b;
      await db.from("po_orders").update({ parcel_id: b.mode + ":" + b.id }).eq("id", o.id);
    } else out.parcel = o.parcel_id ? { already: o.parcel_id } : { skipped: "Parcel not set up: book the driver yourself" };
    await db.from("po_orders").update({ status: "out_for_delivery", out_at: o.out_at || now, ready_at: o.ready_at || now }).eq("id", o.id);
  }
  if (o.email && (await claim(o, "mail_out_at"))) { const m = email(o, "ready"); await sendMail(o.email, m.subject, m.text); out.emailed = true; }
  return out;
}
async function delivered(code: string) {
  const o = await load(code); const now = new Date().toISOString(); const out: any = { code: o.code };
  if (["cancelled", "expired"].includes(o.status)) throw new Error("This order is " + o.status + ".");
  const patch: any = { status: "delivered", delivered_at: o.delivered_at || now, ready_at: o.ready_at || now };
  if (cashDue(o)) Object.assign(patch, { paid: true, paid_at: now, paid_fils: o.amount_fils });
  await db.from("po_orders").update(patch).eq("id", o.id);
  if (o.email && (await claim(o, "mail_thanks_at"))) { const m = email(o, "delivered"); await sendMail(o.email, m.subject, m.text); out.emailed = true; }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === "confirm") return json(await confirm(b.code, b.token));
    if (b.action === "ready" || b.action === "delivered") {
      if (!(await isAdmin(req))) return json({ error: "Please log in to admin again." }, 401);
      return json(b.action === "ready" ? await ready(b.code) : await delivered(b.code));
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "error" }, 400);
  }
});
