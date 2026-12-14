/* Pre-order admin: orders (deliver / delete / reset), payments, items & prices, views, settings. Database rules allow this only for the logged-in admin. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var sb = window.__poSb || supabase.createClient(DC_CONFIG.supabaseUrl, DC_CONFIG.supabaseAnonKey);
  var S = null, rows = [], items = [], timer = null;
  var LBL = { pending_payment: "Waiting for payment", paid: "To pick up", delivered: "Picked up", cancelled: "Cancelled", expired: "Not paid" };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(m) { var t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600); }
  function bd(f) { return (Number(f) / 1000).toFixed(3) + " BD"; }
  function when(t) { return t ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""; }
  function stat(v, l) { return '<div class="stat"><b>' + v + "</b><span>" + l + "</span></div>"; }
  function got(o) { return o.paid ? (o.paid_fils || o.amount_fils) : 0; }

  sb.auth.getSession().then(function (r) { if (r.data.session) enter(); });
  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault(); var u = $("lEmail").value.trim();
    sb.auth.signInWithPassword({ email: u.indexOf("@") > -1 ? u : u.toLowerCase() + "@detentionclub.app", password: $("lPass").value }).then(function (r) {
      if (r.error) $("lErr").textContent = "Wrong username or password."; else enter();
    });
  });
  $("logoutBtn").addEventListener("click", function () { sb.auth.signOut().then(function () { location.reload(); }); });
  $("refreshBtn").addEventListener("click", load);
  $("tabs").addEventListener("click", function (e) {
    var b = e.target.closest(".tab"); if (!b) return;
    document.querySelectorAll("#tabs .tab").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });
    ["orders", "pay", "items", "promos", "views", "settings"].forEach(function (k) { $("p_" + k).hidden = k !== b.dataset.tab; });
    if (b.dataset.tab === "views") loadViews();
    if (b.dataset.tab === "pay") loadPayments();
    if (b.dataset.tab === "promos") loadPromos();
  });

  function enter() { $("loginView").hidden = true; $("app").hidden = false; load(); clearInterval(timer); timer = setInterval(function () { if (!document.hidden && !$("p_orders").hidden) load(); }, 30000); }

  function load() {
    sb.rpc("po_expire").then(function () {});
    sb.from("po_settings").select("*").eq("id", 1).single().then(function (r) {
      if (r.error) { toast("Could not load: " + r.error.message); return; }
      S = r.data; fillSettings();
    });
    sb.from("po_products").select("*").order("sort").order("id").then(function (r) { items = r.data || []; drawItems(); });
    sb.from("po_orders").select("*").order("created_at", { ascending: false }).limit(2000).then(function (r) {
      if (r.error) { toast(r.error.message); return; }
      rows = r.data || []; drawOrders();
    });
  }

  /* ---------- orders ---------- */
  function whoLine(o) {
    return o.customer_type === "teacher"
      ? "Teacher · " + esc(o.subject || "") + " · " + (o.school_section === "senior" ? "Senior School" : o.school_section === "junior" ? "Junior School" : "")
      : o.customer_type === "guest" ? "Parent / visitor" : "Student · " + esc(o.class_year || "");
  }
  function drawOrders() {
    var paid = rows.filter(function (o) { return o.paid; });
    var money = paid.reduce(function (a, o) { return a + got(o); }, 0);
    var toDo = paid.filter(function (o) { return o.status === "paid"; });
    $("stats").innerHTML = stat(bd(money), "Total money") + stat(toDo.length, "To pick up") + stat(paid.filter(function (o) { return o.status === "delivered"; }).length, "Picked up") +
      stat(paid.filter(function (o) { return o.customer_type === "teacher"; }).length, "Teacher orders") + stat(paid.filter(function (o) { return o.customer_type === "student"; }).length, "Student orders");
    // what to prepare: total of each item across orders still to deliver
    var need = {};
    toDo.forEach(function (o) { (o.items || []).forEach(function (l) { need[l.name] = (need[l.name] || 0) + l.qty; }); });
    var keys = Object.keys(need).sort(function (a, b) { return need[b] - need[a]; });
    $("toMake").innerHTML = keys.length ? '<div class="notice blue"><b>Items to prepare for pick up:</b> ' + keys.map(function (k) { return esc(need[k] + " × " + k); }).join(" · ") + "</div>" : "";

    var q = $("q").value.trim().toLowerCase(), st = $("fStatus").value, w = $("fWho").value;
    var list = rows.filter(function (o) {
      if (st === "" ? !o.paid : o.status !== st) return false;
      if (w && o.customer_type !== w) return false;
      return !q || [o.name, o.phone, o.class_year, o.subject, o.code].join(" ").toLowerCase().indexOf(q) > -1;
    });
    $("orderList").innerHTML = list.map(function (o) {
      var extra = o.paid && o.paid_fils && o.paid_fils > o.amount_fils ? ' <span class="status ready">sent ' + bd(o.paid_fils) + "</span>" : "";
      return '<div class="form-card" style="margin-bottom:10px;display:grid;gap:6px">' +
        '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>' + esc(o.name) + '</b><span class="status ' + (o.status === "delivered" ? "delivered" : o.status === "paid" ? "ready" : "received") + '">' + LBL[o.status] + "</span></div>" +
        "<div><small>" + whoLine(o) + (o.phone ? " · " + esc(o.phone) : " · no phone") + " · " + when(o.created_at) + " · " + esc(o.code) + "</small></div>" +
        '<ul class="items-list" style="margin:0">' + (o.items || []).map(function (l) { return "<li><span>" + (l.free ? "🎁 " : "") + esc(l.qty + " × " + l.name) + "</span><span>" + (l.free ? "FREE" : bd(l.price_fils * l.qty)) + "</span></li>"; }).join("") +
        ((o.discount_fils || 0) > freeOf(o) ? "<li><span>Promo " + esc(o.promo_code || "") + "</span><span>−" + bd(o.discount_fils - freeOf(o)) + "</span></li>" : "") +
        "<li><span><b>Total</b></span><span><b>" + bd(o.amount_fils) + "</b>" + extra + "</span></li></ul>" +
        '<div class="actions">' +
          (o.status === "paid" ? '<button class="btn btn--sm" data-act="deliver" data-id="' + o.id + '">✓ Picked up</button>' : "") +
          (o.status === "delivered" ? '<button class="btn btn--ghost btn--sm" data-act="undeliver" data-id="' + o.id + '">Not picked up yet</button>' : "") +
          (o.screenshot_path ? '<button class="btn btn--ghost btn--sm" data-act="shot" data-path="' + esc(o.screenshot_path) + '">Screenshot</button>' : "") +
          '<button class="btn btn--ghost btn--sm" data-act="del" data-id="' + o.id + '" style="color:var(--color-pink)">Delete</button></div></div>';
    }).join("") || '<p class="muted">No orders here.</p>';
  }
  ["q", "fStatus", "fWho"].forEach(function (id) { $(id).addEventListener(id === "q" ? "input" : "change", drawOrders); });

  function done(r, msg) { if (r.error) toast(r.error.message); else { toast(msg); load(); } }
  function byId(id) { return rows.filter(function (o) { return o.id === id; })[0]; }
  function shot(path) { sb.storage.from("fc-payments").createSignedUrl(path, 300).then(function (r) { if (r.data) window.open(r.data.signedUrl, "_blank"); else toast("Screenshot not found"); }); }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"); if (!b) return;
    var id = b.dataset.id, o = byId(id);
    if (b.dataset.act === "shot") return shot(b.dataset.path);
    if (b.dataset.act === "deliver") return sb.from("po_orders").update({ status: "delivered", delivered_at: new Date().toISOString() }).eq("id", id).then(function (r) { done(r, "Marked as picked up"); });
    if (b.dataset.act === "undeliver") return sb.from("po_orders").update({ status: "paid", delivered_at: null }).eq("id", id).then(function (r) { done(r, "Moved back to To pick up"); });
    if (b.dataset.act === "del" && o) {
      if (!confirm("Delete " + o.name + "'s order? " + (o.paid ? bd(got(o)) + " is removed from the total. " : "") + "This cannot be undone.")) return;
      if (o.screenshot_path) sb.storage.from("fc-payments").remove([o.screenshot_path]).then(function () {});
      sb.from("po_orders").delete().eq("id", id).then(function (r) { done(r, "Order deleted"); });
    }
  });
  $("resetBtn").addEventListener("click", function () {
    if (!confirm("Delete ALL " + rows.length + " orders and reset the total money to 0? This cannot be undone.")) return;
    if (prompt("Type RESET to confirm") !== "RESET") { toast("Not reset"); return; }
    var paths = rows.map(function (o) { return o.screenshot_path; }).filter(Boolean);
    if (paths.length) sb.storage.from("fc-payments").remove(paths).then(function () {});
    sb.from("po_orders").delete().not("id", "is", null).then(function (r) { done(r, "Everything was reset"); });
  });

  /* ---------- payments ---------- */
  function loadPayments() {
    sb.from("po_attempts").select("*, po_orders(name, code, amount_fils)").order("at", { ascending: false }).limit(200).then(function (r) {
      var list = r.data || [];
      $("payList").innerHTML = list.map(function (a) {
        var ex = a.extraction || {}, o = a.po_orders || {};
        return '<div class="form-card" style="margin-bottom:10px;display:grid;gap:4px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>' + esc(o.name || "Deleted order") + " · " + (o.amount_fils ? bd(o.amount_fils) : "") + '</b><span class="status ' + (a.passed ? "ready" : "cancelled") + '">' + (a.passed ? "Passed" : "Rejected") + "</span></div>" +
          "<small>" + when(a.at) + (ex.amount_bhd != null ? " · read " + Number(ex.amount_bhd).toFixed(3) + " BD" : "") + (ex.transaction_datetime ? " · paid " + esc(ex.transaction_datetime) : "") + (ex.reference ? " · Ref " + esc(ex.reference) : "") + (ex.sender_name ? " · from " + esc(ex.sender_name) : "") + "</small>" +
          (!a.passed && a.reasons ? "<small>" + (a.reasons || []).map(esc).join(" ") + "</small>" : "") +
          (a.screenshot_path ? '<div><button class="btn btn--ghost btn--sm" data-act="shot" data-path="' + esc(a.screenshot_path) + '">Screenshot</button></div>' : "") + "</div>";
      }).join("") || '<p class="muted">No payments yet.</p>';
    });
  }

  /* ---------- items ---------- */
  function drawItems() {
    $("itemTable").innerHTML = "<tr><th>Item</th><th>Price (fils)</th><th>Show</th><th></th></tr>" + items.map(function (p) {
      return "<tr><td>" + esc(p.name) + '</td><td><input type="number" min="0" step="100" value="' + p.price_fils + '" id="pr' + p.id + '" style="width:7rem"></td><td><input type="checkbox" id="ac' + p.id + '"' + (p.active ? " checked" : "") + '></td><td><button class="btn btn--ghost btn--sm" data-save="' + p.id + '">Save</button></td></tr>';
    }).join("");
  }
  $("itemTable").addEventListener("click", function (e) {
    var b = e.target.closest("[data-save]"); if (!b) return;
    var id = b.dataset.save;
    sb.from("po_products").update({ price_fils: Math.max(0, Math.round(+$("pr" + id).value)), active: $("ac" + id).checked }).eq("id", id).then(function (r) { done(r, "Saved"); });
  });

  function freeOf(o) { return (o.items || []).reduce(function (a, l) { return a + (l.free ? l.price_fils * l.qty : 0); }, 0); }
  /* ---------- promo codes ---------- */
  var promos = [];
  function pname(id) { var p = items.filter(function (x) { return x.id === +id; })[0]; return p ? p.name : "item " + id; }
  function describe(p) {
    var parts = [];
    dealsOf(p).forEach(function (d) {
      parts.push((d.pct === 100 ? "FREE" : d.pct + "% off") + " " + (d.qty ? d.qty + " × " : "all ") + (d.ids && d.ids.length ? d.ids.map(pname).join(" / ") : "any item (cheapest first)"));
    });
    if (p.pct_off) parts.push(p.pct_off + "% off the order");
    if (p.fils_off) parts.push(bd(p.fils_off) + " off");
    if (p.gifts && p.gifts.length) parts.push("free gift: " + p.gifts.map(function (g) { return g.qty + " × " + pname(g.id); }).join(", "));
    return parts.join(" + ") || "nothing yet";
  }
  function dealsOf(p) { return p.item_deals || (p.item_pct ? [{ ids: p.product_ids || [], pct: p.item_pct, qty: p.item_qty }] : []); }
  function dealRow() {
    if (!items.length) { toast("Items are still loading. Try again."); return; }
    var d = document.createElement("div"); d.className = "pm-deal";
    d.innerHTML = '<div class="pm-deal__top"><label class="field">% off<input type="number" class="pm-deal__pct" min="1" max="100" step="1" value="50"></label>' +
      '<label class="field">How many pieces? (empty = all)<input type="number" class="pm-deal__qty" min="1" step="1" placeholder="e.g. 1"></label>' +
      '<button type="button" class="btn btn--ghost btn--sm pm-deal__rm" aria-label="Remove this deal">✕</button></div>' +
      '<span class="muted">Which items? (tick none = any item, cheapest first)</span><div class="pm-pick">' +
      items.map(function (p) { return '<label class="check"><input type="checkbox" value="' + p.id + '"><span>' + esc(p.name) + " (" + bd(p.price_fils) + ")</span></label>"; }).join("") + "</div>";
    d.querySelector(".pm-deal__rm").addEventListener("click", function () { d.remove(); preview(); });
    $("pmDeals").appendChild(d);
  }
  function rulesOf(p) {
    return [p.for_type ? p.for_type + "s only" : "", p.once_per_phone ? "once per phone" : "", p.min_fils ? "over " + bd(p.min_fils) : "", p.max_uses ? "max " + p.max_uses + " orders" : "",
      p.expires_at ? "ends " + new Date(p.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""].filter(Boolean).join(", ") || "none";
  }
  function giftRow() {
    if (!items.length) { toast("Items are still loading. Try again."); return; }
    var d = document.createElement("div"); d.className = "pm-gift";
    d.innerHTML = '<select>' + items.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + " (" + bd(p.price_fils) + ")</option>"; }).join("") + '</select><input type="number" min="1" value="1" aria-label="How many"><button type="button" class="btn btn--ghost btn--sm" aria-label="Remove gift">✕</button>';
    d.querySelector("button").addEventListener("click", function () { d.remove(); preview(); });
    d.addEventListener("change", preview);
    $("pmGifts").appendChild(d);
  }
  function formPromo() {
    var row = { pct_off: null, fils_off: null, item_pct: null, product_ids: null, item_qty: null, gifts: null };
    if ($("pmUsePct").checked) row.pct_off = Math.round(+$("pmPct").value);
    if ($("pmUseFix").checked) row.fils_off = Math.round(+$("pmFix").value * 1000);
    if ($("pmUseItem").checked) {
      var deals = [].slice.call(document.querySelectorAll("#pmDeals .pm-deal")).map(function (d) {
        var q = +d.querySelector(".pm-deal__qty").value;
        return { ids: [].slice.call(d.querySelectorAll(".pm-pick input:checked")).map(function (c) { return +c.value; }),
                 pct: Math.round(+d.querySelector(".pm-deal__pct").value), qty: q ? Math.round(q) : null };
      });
      if (deals.length) row.item_deals = deals;
    }
    if ($("pmUseGift").checked) {
      row.gifts = [].slice.call(document.querySelectorAll("#pmGifts .pm-gift")).map(function (g) { return { id: +g.querySelector("select").value, qty: Math.max(1, Math.round(+g.querySelector("input").value || 1)) }; });
      if (!row.gifts.length) row.gifts = null;
    }
    row.for_type = $("pmFor").value || null; row.once_per_phone = $("pmOnce").checked;
    row.min_fils = Math.round((+$("pmMin").value || 0) * 1000);
    row.max_uses = +$("pmMax").value ? Math.round(+$("pmMax").value) : null;
    row.expires_at = $("pmEnd").value ? new Date($("pmEnd").value + "T23:59:59+03:00").toISOString() : null;
    if ($("pmLetter").value.trim()) row.letter = $("pmLetter").value.trim();
    return row;
  }
  function preview() { var r = formPromo(); $("pmPreview").textContent = "Customers get: " + describe(r) + ". Rules: " + rulesOf(r) + "."; }
  function setKind() {
    document.querySelectorAll(".pm-part").forEach(function (part) { part.querySelector(".pm-body").hidden = !part.querySelector("input[type=checkbox]").checked; });
    if ($("pmUseGift").checked && !$("pmGifts").children.length) giftRow();
    if ($("pmUseItem").checked && !$("pmDeals").children.length) dealRow();
    preview();
  }
  ["pmUsePct", "pmUseFix", "pmUseItem", "pmUseGift"].forEach(function (id) { $(id).addEventListener("change", setKind); });
  $("p_promos").addEventListener("input", preview); $("p_promos").addEventListener("change", preview);
  $("pmAddGift").addEventListener("click", function () { giftRow(); preview(); });
  $("pmAddDeal").addEventListener("click", function () { dealRow(); preview(); });
  $("pmRand").addEventListener("click", function () { var a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", c = "DC"; for (var i = 0; i < 6; i++) c += a[Math.floor(Math.random() * a.length)]; $("pmCode").value = c; });
  function loadPromos() {
    setKind();
    sb.from("po_promos").select("*").order("created_at", { ascending: false }).then(function (r) {
      promos = r.data || [];
      var used = {}, saved = {};
      rows.forEach(function (o) { if (o.promo_code && o.paid) { used[o.promo_code] = (used[o.promo_code] || 0) + 1; saved[o.promo_code] = (saved[o.promo_code] || 0) + (o.discount_fils || 0); } });
      $("promoTable").innerHTML = "<tr><th>Code</th><th>Gives</th><th>Rules</th><th>Used</th><th>On</th><th></th></tr>" + promos.map(function (p) {
        return "<tr><td><b>" + esc(p.code) + "</b></td><td>" + esc(describe(p)) + "</td><td>" + esc(rulesOf(p)) + "</td><td>" + (used[p.code] || 0) + (saved[p.code] ? " (−" + bd(saved[p.code]) + ")" : "") +
          '</td><td><input type="checkbox" data-pmon="' + esc(p.code) + '"' + (p.active ? " checked" : "") + '></td><td><button class="btn btn--ghost btn--sm" data-pmletter="' + esc(p.code) + '">' + (p.letter ? "💌 Edit letter" : "💌 Add letter") + '</button> <button class="btn btn--ghost btn--sm" data-pmdel="' + esc(p.code) + '" style="color:var(--color-pink)">Delete</button></td></tr>';
      }).join("") + (promos.length ? "" : '<tr><td colspan="6" class="muted">No promo codes yet.</td></tr>');
    });
  }
  $("pmBtn").addEventListener("click", function () {
    $("pmErr").textContent = "";
    var code = $("pmCode").value.trim().toUpperCase().replace(/\s+/g, ""), row = formPromo();
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) { $("pmErr").textContent = "Code: use 3 to 20 letters or numbers, no spaces."; return; }
    if (row.pct_off == null && row.fils_off == null && !row.item_deals && !row.gifts) { $("pmErr").textContent = "Tick at least one thing the code gives."; return; }
    if ((row.item_deals || []).some(function (d) { return !(d.pct >= 1 && d.pct <= 100); })) { $("pmErr").textContent = "Each item deal needs a % between 1 and 100."; return; }
    if ([row.pct_off].some(function (v) { return v != null && !(v >= 1 && v <= 100); })) { $("pmErr").textContent = "Percent must be between 1 and 100."; return; }
    if (row.fils_off != null && !(row.fils_off >= 100)) { $("pmErr").textContent = "BD off must be at least 0.100."; return; }
    row.code = code;
    sb.from("po_promos").insert(row).then(function (r) {
      if (r.error) { $("pmErr").textContent = r.error.code === "23505" ? "That code already exists." : r.error.message; return; }
      toast("Promo code " + code + " added");
      ["pmCode", "pmMin", "pmMax", "pmEnd", "pmLetter"].forEach(function (id) { $(id).value = ""; }); $("pmOnce").checked = false; $("pmFor").value = ""; $("pmGifts").innerHTML = ""; $("pmDeals").innerHTML = "";
      ["pmUsePct", "pmUseFix", "pmUseItem", "pmUseGift"].forEach(function (id) { $(id).checked = false; });
      loadPromos();
    });
  });
  $("promoTable").addEventListener("change", function (e) {
    var c = e.target.closest("[data-pmon]"); if (!c) return;
    sb.from("po_promos").update({ active: c.checked }).eq("code", c.dataset.pmon).then(function (r) { if (r.error) toast(r.error.message); else toast(c.checked ? "Turned on" : "Turned off"); });
  });
  var letterCode = null;
  $("pmLetterText").addEventListener("input", function () { $("pmLetterCount").textContent = $("pmLetterText").value.length; });
  $("pmLetterDlg").addEventListener("close", function () {
    if ($("pmLetterDlg").returnValue !== "save" || !letterCode) return;
    var text = $("pmLetterText").value.trim() || null, code = letterCode;
    sb.from("po_promos").update({ letter: text }).eq("code", code).then(function (r) {
      if (r.error) toast(r.error.message); else { toast(text ? "Letter saved for " + code : "Letter removed from " + code); loadPromos(); }
    });
  });
  $("promoTable").addEventListener("click", function (e) {
    var l = e.target.closest("[data-pmletter]");
    if (l) {
      letterCode = l.dataset.pmletter;
      var p = promos.filter(function (x) { return x.code === letterCode; })[0] || {};
      $("pmLetterTitle").textContent = "💌 Letter for " + letterCode; $("pmLetterText").value = p.letter || ""; $("pmLetterCount").textContent = (p.letter || "").length;
      $("pmLetterDlg").returnValue = ""; $("pmLetterDlg").showModal(); $("pmLetterText").focus(); return;
    }
    var b = e.target.closest("[data-pmdel]"); if (!b) return;
    if (!confirm("Delete promo code " + b.dataset.pmdel + "? Orders that already used it keep their discount.")) return;
    sb.from("po_promos").delete().eq("code", b.dataset.pmdel).then(function (r) { if (r.error) toast(r.error.message); else { toast("Deleted"); loadPromos(); } });
  });

  /* ---------- views ---------- */
  function loadViews() {
    var since = new Date(Date.now() - 30 * 864e5).toISOString();
    sb.from("page_views").select("visitor_id,path,at").gte("at", since).order("at", { ascending: false }).limit(5000).then(function (r) {
      var v = r.data || [], uniq = {}, days = {}, po = 0;
      v.forEach(function (x) { uniq[x.visitor_id] = 1; var d = x.at.slice(0, 10); days[d] = (days[d] || 0) + 1; if (/preorder/.test(x.path)) po++; });
      var today = new Date().toISOString().slice(0, 10);
      $("viewStats").innerHTML = stat(v.length, "Views (30 days)") + stat(Object.keys(uniq).length, "Visitors") + stat(days[today] || 0, "Views today") + stat(po, "Order page views");
      $("viewTable").innerHTML = "<tr><th>Day</th><th>Views</th></tr>" + Object.keys(days).sort().reverse().map(function (d) { return "<tr><td>" + d + "</td><td>" + days[d] + "</td></tr>"; }).join("");
    });
  }

  /* ---------- settings ---------- */
  function fillSettings() {
    if (document.activeElement && $("p_settings").contains(document.activeElement)) return;
    $("sOpen").checked = S.orders_open; $("sIban").value = S.iban; $("sAcc").value = S.account_name; $("sDel").value = S.delivery_text; $("sMax").value = S.max_qty_per_item;
  }
  $("sBtn").addEventListener("click", function () {
    $("sErr").textContent = "";
    var iban = $("sIban").value.replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(iban)) { $("sErr").textContent = "Enter a valid IBAN."; return; }
    sb.from("po_settings").update({ orders_open: $("sOpen").checked, iban: iban, account_name: $("sAcc").value.trim(), delivery_text: $("sDel").value.trim() || S.delivery_text, max_qty_per_item: Math.max(1, +$("sMax").value || 10) })
      .eq("id", 1).then(function (r) { if (r.error) $("sErr").textContent = r.error.message; else { toast("Saved"); load(); } });
  });
  $("pwBtn").addEventListener("click", function () {
    var v = $("pw1").value; $("pwErr").textContent = "";
    if (v.length < 6) { $("pwErr").textContent = "Use at least 6 characters."; return; }
    sb.auth.updateUser({ password: v }).then(function (r) { if (r.error) $("pwErr").textContent = r.error.message; else { $("pw1").value = ""; toast("Password changed"); } });
  });
  $("tBtn").addEventListener("click", function () {
    var f = $("tFile").files[0]; if (!f) { toast("Choose a screenshot first"); return; }
    var rd = new FileReader(); $("tOut").textContent = "Checking…";
    rd.onload = function () {
      var img = new Image(); img.onload = function () {
        var s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = img.width * s; c.height = img.height * s; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        sb.functions.invoke("verify-payments", { body: { kind: "preorder", dry_run: true, image_base64: c.toDataURL("image/jpeg", .9).split(",")[1], media_type: "image/jpeg", expected_fils: Math.round(+$("tAmt").value * 1000) || 500 } })
          .then(function (r) { $("tOut").textContent = JSON.stringify(r.data || r.error, null, 2); });
      }; img.src = rd.result;
    }; rd.readAsDataURL(f);
  });
})();
