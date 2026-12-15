/* Pre-orders for the Quest School community: pick items, teacher/student details, Benefit payment checked by Claude on the server. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var KEY = "dc_po_order", CART = "dc_po_cart", ME = "dc_po_me";
  var cfg = null, qty = {}, hold = null, shot = null, timerT = null, busy = false;

  DC.mountChrome();
  DC.logView();

  function esc(s) { return DC.esc(s); }
  function bd(f) { return (Number(f) / 1000).toFixed(3) + " BD"; }
  function toast(m) { var t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2800); }
  function errText(e) { return ((e && e.message) || "Something went wrong. Please try again.").replace(/^.*?:\s*/, ""); }
  function who() { var r = document.querySelector('input[name="who"]:checked'); return r ? r.value : null; }
  function section() { var r = document.querySelector('input[name="section"]:checked'); return r ? r.value : null; }
  function products() { return (cfg && cfg.products) || []; }
  function lines() { return products().filter(function (p) { return qty[p.id] > 0; }).map(function (p) { return { id: p.id, name: p.name, price_fils: p.price_fils, qty: qty[p.id] }; }); }
  function total() { return lines().reduce(function (a, l) { return a + l.price_fils * l.qty; }, 0); }
  function ibanPretty(s) { return String(s || "").replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim(); }
  function saveCart() { try { var c = {}; Object.keys(qty).forEach(function (k) { if (qty[k] > 0) c[k] = qty[k]; }); localStorage.setItem(CART, JSON.stringify({ items: c, promo: promo ? promo.code : ($("promoInput").value.trim().toUpperCase() || null), at: Date.now() })); } catch (e) {} }
  function loadCart() {
    try {
      var c = JSON.parse(localStorage.getItem(CART) || "null");
      if (!c || !c.items || Date.now() - (c.at || 0) > 7 * 864e5) return;   // forget carts older than a week
      var max = (cfg && cfg.max_qty_per_item) || 10;
      products().forEach(function (p) { var n = Math.floor(+c.items[p.id] || 0); if (n > 0) qty[p.id] = Math.min(n, max); });
      if (c.promo) $("promoInput").value = c.promo;
    } catch (e) {}
  }
  function saveMe() {
    try { var m = { who: who() || "", section: section() || "" }; ["tName", "tSubject", "tCC", "tPhone", "sName", "sClass", "sCC", "sPhone", "gName", "gCC", "gPhone"].forEach(function (id) { m[id] = $(id).value; }); localStorage.setItem(ME, JSON.stringify(m)); } catch (e) {}
  }
  function showWho() { var w = who(); $("teacherForm").hidden = w !== "teacher"; $("studentForm").hidden = w !== "student"; $("guestForm").hidden = w !== "guest"; }
  function loadMe() {
    try {
      var m = JSON.parse(localStorage.getItem(ME) || "null"); if (!m) return;
      if (m.name && !m.tName) { m.tName = m.name; m.tSubject = m.subject; m.tCC = m.cc; m.tPhone = m.phone; m.who = "teacher"; }   // older saved details
      ["tName", "tSubject", "tPhone", "sName", "sClass", "sPhone", "gName", "gPhone"].forEach(function (id) { if (m[id]) $(id).value = m[id]; });
      ["tCC", "sCC", "gCC"].forEach(function (id) { if (m[id] && [].some.call($(id).options, function (o) { return o.value === m[id]; })) $(id).value = m[id]; });
      var r = m.section && document.querySelector('input[name="section"][value="' + m.section + '"]'); if (r) r.checked = true;
      var w = m.who && document.querySelector('input[name="who"][value="' + m.who + '"]'); if (w) w.checked = true;
      showWho();
    } catch (e) {}
  }
  function phoneOf(ccId, id) { var d = $(id).value.replace(/[^0-9]/g, ""); return d ? $(ccId).value + d : ""; }

  /* ---------- start ---------- */
  function ready() { return !!(DC.sb && window.DC_CONFIG && DC_CONFIG.preorderEnabled); }
  function showNotReady() { $("notReady").hidden = false; $("formArea").hidden = true; }

  function init() {
    $("notReady").hidden = true;
    if (!ready()) { showNotReady(); return Promise.resolve(); }
    return DC.sb.rpc("po_get_config").then(function (r) {
      if (r.error || !r.data) { showNotReady(); return; }
      cfg = r.data; built = false;
      if (!cfg.orders_open) { $("notReady").textContent = "Online orders are closed right now. Come and visit our stall!"; showNotReady(); return; }
      var cc = (window.DC_COUNTRIES || [["Bahrain", "+973"]]).map(function (c) { return '<option value="' + c[1] + '"' + (c[0] === "Bahrain" ? " selected" : "") + ">" + esc(c[0]) + " (" + c[1] + ")</option>"; }).join("");
      $("tCC").innerHTML = cc; $("sCC").innerHTML = cc; $("gCC").innerHTML = cc;
      $("ibanText").textContent = ibanPretty(cfg.iban); $("accName").textContent = cfg.account_name ? "Account name: " + cfg.account_name : "";
      if (cfg.delivery_text) $("doneNote").textContent = cfg.delivery_text;
      $("formArea").hidden = false; $("findArea").hidden = false; $("poBar").hidden = false;
      loadMe(); loadCart(); renderProducts();
      return resume();
    }, showNotReady);
  }
  window.__poInit = init;

  /* ---------- 1. items ---------- */
  var built = false;
  function buildGrid() {
    $("prodList").innerHTML = products().map(function (p) {
      return '<article class="po-card" data-card="' + p.id + '">' +
        '<div class="po-card__img">' + (p.image ? '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" decoding="async">' : "") + '<span class="po-card__badge" hidden></span></div>' +
        '<div class="po-card__body"><h3>' + esc(p.name) + '</h3><p class="po-card__price">' + bd(p.price_fils) + "</p>" +
        '<div class="po-card__ctl"><button type="button" class="btn btn--sm po-add" data-inc="' + p.id + '">Add</button>' +
        '<div class="po-qty" hidden><button type="button" data-dec="' + p.id + '" aria-label="Remove one ' + esc(p.name) + '">−</button><output>0</output><button type="button" data-inc="' + p.id + '" aria-label="Add one ' + esc(p.name) + '">+</button></div></div>' +
        "</div></article>";
    }).join("");
    built = true;
  }
  function updateCard(id) {
    var c = document.querySelector('[data-card="' + id + '"]'); if (!c) return;
    var n = qty[id] || 0;
    c.classList.toggle("is-on", n > 0);
    var badge = c.querySelector(".po-card__badge"); badge.hidden = !n; badge.textContent = n;
    c.querySelector(".po-add").hidden = n > 0;
    c.querySelector(".po-qty").hidden = !n;
    c.querySelector(".po-qty output").textContent = n;
  }
  function renderTotals() {
    if (cfg) saveCart();
    var ls = lines(), count = ls.reduce(function (a, l) { return a + l.qty; }, 0);
    var promoLine = promo && promo.discount_fils ? "<small>" + count + " item" + (count > 1 ? "s" : "") + " · " + esc(promo.code) + (cashOff() ? " −" + bd(cashOff()) : "") + (giftFils() ? " + 🎁" : "") + "</small>" : "<small>" + count + " item" + (count > 1 ? "s" : "") + "</small>";
    $("summary").innerHTML = count ? promoLine + "<b>" + (promo && payable() <= 0 ? "FREE" : bd(payable())) + "</b>" : "<small>Your order</small><b>Tap Add on an item</b>";
    $("next1").disabled = !count;
    document.querySelectorAll("[data-sum]").forEach(function (x) {
      x.innerHTML = ls.map(function (l) { return esc(l.qty + " × " + l.name) + ' <span class="muted">' + bd(l.price_fils * l.qty) + "</span>"; }).join("<br>") +
        (promo && promo.gifts && promo.gifts.length ? promo.gifts.map(function (g) { return "<br>🎁 " + esc(g.qty + " × " + g.name) + ' <b>FREE</b>'; }).join("") : "") +
        (cashOff() ? '<br>Promo <b>' + esc(promo.code) + "</b> <span class=\"muted\">−" + bd(cashOff()) + "</span>" : "") +
        (count ? "<br><b>Total: " + (promo && payable() <= 0 ? "FREE" : bd(payable())) + "</b>" : "");
    });
    var free = !hold && !!promo && lines().length > 0 && payable() <= 0;
    $("freeNote").hidden = !free; $("payInfo").hidden = free;
    $("paySteps").hidden = free || !!hold; document.querySelector(".po-steps--shot").hidden = free;
    if (!busy) $("startPay").textContent = free ? "Confirm my free order" : "I'm ready to pay";
    $("payAmount").textContent = bd(hold ? hold.amount_fils : payable()); document.querySelectorAll(".js-pay").forEach(function (x) { x.textContent = bd(hold ? hold.amount_fils : payable()); }); $("payAmount2").textContent = bd(hold ? hold.amount_fils : payable());
    if (promo) showPromo();
  }
  function renderProducts() {
    if (!built) buildGrid();
    products().forEach(function (p) { updateCard(p.id); });
    refreshPromo(); renderTotals();
  }
  $("prodList").addEventListener("click", function (e) {
    if (hold) return;
    var inc = e.target.closest("[data-inc]"), dec = e.target.closest("[data-dec]"), id;
    if (inc) { id = inc.dataset.inc; if ((qty[id] || 0) >= (cfg.max_qty_per_item || 10)) { toast("You can order up to " + cfg.max_qty_per_item + " of each item."); return; } qty[id] = (qty[id] || 0) + 1; }
    else if (dec) { id = dec.dataset.dec; qty[id] = Math.max(0, (qty[id] || 0) - 1); }
    else return;
    updateCard(id); refreshPromo(); renderTotals();
    var c = document.querySelector('[data-card="' + id + '"] .po-card__ctl ' + (qty[id] ? ".po-qty [data-inc]" : ".po-add")); if (c) c.focus({ preventScroll: true });
  });

  /* ---------- promo code (worked out by the database) ---------- */
  var promo = null;   // {code, label, discount_fils, gifts, note}
  function refreshPromo() {}
  function giftFils() { return promo ? (promo.gifts || []).reduce(function (a, g) { return a + g.price_fils * g.qty; }, 0) : 0; }
  function cashOff() { return promo ? Math.max(0, (promo.discount_fils || 0) - giftFils()) : 0; }   // discount that is not free gifts
  function payable() { return total() + giftFils() - (promo ? promo.discount_fils || 0 : 0); }
  function freeFils(items) { return (items || []).reduce(function (a, l) { return a + (l.free ? l.price_fils * l.qty : 0); }, 0); }
  function checkPromo(code, celebrate) {
    var d = details();
    $("promoBtn").disabled = true;
    return DC.sb.rpc("po_check_promo", { p_code: code, p_items: lines().map(function (l) { return { id: l.id, qty: l.qty }; }), p_type: d.type || null, p_phone: d.phone || null }).then(function (r) {
      $("promoBtn").disabled = false;
      if (r.error || !r.data || !r.data.ok) { promo = null; showPromo(); renderTotals(); $("promoMsg").textContent = (r.data && r.data.message) || "This code does not work."; $("promoMsg").className = "err"; return; }
      promo = { code: r.data.code, label: r.data.label, discount_fils: r.data.discount_fils || 0, gifts: r.data.gifts || [], note: r.data.note, letter: r.data.letter || "", deals: r.data.deals || [] };
      $("promoMsg").textContent = ""; showPromo(); renderTotals();
      if (celebrate) openReward();
      else if (promo.letter && letterSeen !== promo.code) { letterSeen = promo.code; openLetter(); }
    });
  }
  $("promoForm").addEventListener("submit", function (e) {
    e.preventDefault(); if (hold) return;
    var code = $("promoInput").value.trim().toUpperCase(); $("promoMsg").textContent = ""; $("promoMsg").className = "stock-note";
    if (code) checkPromo(code, true);
  });
  /* ---------- what the code gives, in a fun way ---------- */
  function promoParts() { return String((promo && promo.label) || "").split(" + ").filter(Boolean); }
  function dealText(d) { return d.pct === 100 ? "FREE" : d.pct + "% off"; }
  function missingItems() {   // [{p, deal}] items a deal discounts that are not in the cart yet
    if (!promo) return [];
    var out = [];
    (promo.deals || []).forEach(function (d) {
      if (d.units > 0 || !d.ids || !d.ids.length) return;
      products().forEach(function (p) { if (d.ids.indexOf(p.id) !== -1 && !(qty[p.id] > 0)) out.push({ p: p, deal: dealText(d) }); });
    });
    return out;
  }
  function missingHtml() {
    var miss = missingItems(); if (!miss.length) return "";
    var got = (promo.deals || []).filter(function (d) { return d.units > 0; }).map(function (d) { return "<b>" + dealText(d) + " " + esc(d.ids && d.ids.length ? d.ids.map(function (id) { var p = products().filter(function (x) { return x.id === id; })[0]; return p ? p.name : ""; }).join(" / ") : "items") + "</b>"; });
    var gifts = (promo.gifts || []).map(function (g) { return "🎁 <b>FREE " + esc(g.qty + " × " + g.name) + "</b>"; });
    var have = got.concat(gifts);
    return '<div class="po-missing"><p>🛍️ <b>Detention Club added these deals for you:</b></p><ul class="po-missing__list">' +
      miss.map(function (m) { return "<li><b>" + m.deal + "</b> " + esc(m.p.name) + ' <span class="muted">(not in your order yet)</span></li>'; }).join("") +
      (have.length ? have.map(function (h) { return "<li>" + h + ' <span class="muted">(already in your order ✓)</span></li>'; }).join("") : "") + "</ul>" +
      "<p>Add the missing item" + (miss.length > 1 ? "s" : "") + " now to get the discount!</p>" +
      miss.map(function (m) { return '<button type="button" class="btn btn--sm po-addmiss" data-addmiss="' + m.p.id + '">➕ Add ' + esc(m.p.name) + " (" + m.deal + ")</button>"; }).join("") + "</div>";
  }
  function addMissing(id) {
    if (hold) return;
    qty[id] = (qty[id] || 0) + 1; renderProducts();
    toast("Added! Your promo is updating…");
    return checkPromo(promo.code).then(function () { if (!$("rewardBox").hidden) fillReward(); });
  }
  function confetti() {
    var box = $("confetti"), colors = ["#f26b1d", "#ffd23f", "#3bb273", "#e84a8a", "#4d9de0", "#ffffff"], h = "";
    for (var i = 0; i < 70; i++) {
      h += '<i style="left:' + (Math.random() * 100).toFixed(1) + "%;background:" + colors[i % colors.length] + ";animation-delay:" + (Math.random() * 0.6).toFixed(2) + "s;animation-duration:" + (1.8 + Math.random() * 1.6).toFixed(2) +
        "s;transform:rotate(" + Math.floor(Math.random() * 360) + "deg);width:" + (6 + Math.floor(Math.random() * 6)) + "px\"></i>";
    }
    box.innerHTML = h;
  }
  function fillReward() {
    var gifts = promo.gifts || [], parts = promoParts().filter(function (x) { return !/^free gift:/.test(x); });
    $("rewardTitle").textContent = gifts.length && !parts.length ? "You got a free gift!" : "You unlocked a surprise!";
    $("rewardSub").innerHTML = "🛍️ <b>Detention Club added this for you</b> with code <b>" + esc(promo.code) + "</b>." + (promo.discount_fils && !missingItems().length ? " You save <b>" + bd(promo.discount_fils) + "</b>!" : "");
    $("rewardList").innerHTML =
      gifts.map(function (g) {
        var p = products().filter(function (x) { return x.id === g.id; })[0] || {};
        return '<div class="po-reward__item po-reward__item--gift">' + (p.image ? '<img src="' + esc(p.image) + '" alt="">' : '<span class="po-reward__ic">🎁</span>') +
          "<div><small>FREE GIFT</small><b>" + esc(g.qty + " × " + g.name) + "</b></div></div>";
      }).join("") +
      parts.map(function (x) {
        var ic = /^Free /.test(x) ? "🎁" : /BD off$/.test(x) ? "💸" : "🏷️";
        return '<div class="po-reward__item"><span class="po-reward__ic">' + ic + "</span><div><small>YOUR DEAL</small><b>" + esc(x) + "</b></div></div>";
      }).join("");
    $("rewardMissing").innerHTML = missingHtml() || (promo.note && !/item discount/.test(promo.note) ? '<p class="po-missing">' + esc(promo.note) + "</p>" : "");
  }
  function openReward() {
    if (!promo) return;
    fillReward(); confetti();
    $("rewardClose").textContent = promo.letter && letterSeen !== promo.code ? "Continue to your letter 💌" : "Yay! Continue";
    $("rewardBox").hidden = false; document.body.classList.add("is-checking"); $("rewardClose").focus();
  }
  function closeReward() {
    $("rewardBox").hidden = true; $("confetti").innerHTML = ""; document.body.classList.remove("is-checking");
    if (promo && promo.letter && letterSeen !== promo.code) { letterSeen = promo.code; openLetter(); }
  }
  $("rewardClose").addEventListener("click", closeReward);
  $("rewardBox").addEventListener("click", function (e) {
    var a = e.target.closest("[data-addmiss]"); if (a) { addMissing(+a.dataset.addmiss); return; }
  });   // stays open until "Continue" is pressed

  var letterSeen = null;
  function openLetter() {
    if (!promo || !promo.letter) return;
    $("letterText").innerHTML = esc(promo.letter).replace(/\n/g, "<br>");
    $("letterBox").hidden = false; document.body.classList.add("is-checking"); $("letterClose").focus();
  }
  function closeLetter() { $("letterBox").hidden = true; document.body.classList.remove("is-checking"); }
  $("letterClose").addEventListener("click", closeLetter);
  $("letterBox").addEventListener("click", function (e) { if (e.target === $("letterBox")) closeLetter(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("letterBox").hidden) closeLetter(); });
  $("promoText").addEventListener("click", function (e) {
    if (e.target.closest("[data-letter]")) openLetter();
    if (e.target.closest("[data-reward]")) openReward();
    var a = e.target.closest("[data-addmiss]"); if (a) addMissing(+a.dataset.addmiss);
    if (e.target.closest("[data-goback]") && !hold) {
      var item = promo && /item discount/.test(promo.note || "");
      go(1); window.scrollTo({ top: 0, behavior: "smooth" });
      toast(item ? "Add the item from your promo code, then press Next. Your code stays on." : "Add more items, then press Next. Your code stays on.");
    }
  });
  function showPromo() {
    if (!promo) { $("promoApplied").hidden = true; $("promoForm").hidden = false; return; }
    $("promoApplied").hidden = false; $("promoForm").hidden = true;
    $("promoText").innerHTML = "<b>" + esc(promo.code) + "</b> · " + esc(promo.label || "") +
      (promo.discount_fils ? " · you save <b>" + bd(promo.discount_fils) + "</b>" : "") +
      (promo.note && !hold ? (missingItems().length ? missingHtml() : '<br><small>' + esc(promo.note) + "</small>") +
        '<br><button type="button" class="btn btn--ghost btn--sm po-goback" data-goback>← Go back to the items</button>' : "") +
      '<br><button type="button" class="po-letter__link" data-reward>🎉 See what you got</button>' +
      (promo.letter ? '<br><button type="button" class="po-letter__link" data-letter>💌 Read your letter</button>' : "");
  }
  $("promoRemove").addEventListener("click", function () { if (hold) return; promo = null; $("promoInput").value = ""; showPromo(); renderTotals(); });

  /* ---------- steps ---------- */
  function go(step) {
    document.querySelectorAll("#formArea [data-step]").forEach(function (x) { x.hidden = x.dataset.step !== String(step); });
    document.querySelectorAll("#stepBar li").forEach(function (li) { var k = +li.dataset.s; li.className = k < step ? "is-done" : k === step ? "is-on" : ""; });
    $("poIntro").hidden = step !== 1;
    $("poBar").hidden = step !== 1;
    $("formArea").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  $("next1").addEventListener("click", function () { if (!total()) { toast("Add at least one item first."); return; } go(2); });

  document.querySelectorAll('input[name="who"]').forEach(function (r) {
    r.addEventListener("change", function () { showWho(); saveMe(); $("err2").textContent = ""; });
  });
  ["teacherForm", "studentForm", "guestForm"].forEach(function (f) { $(f).addEventListener("input", saveMe); $(f).addEventListener("change", saveMe); });
  function details() {
    var w = who();
    if (!w) return { error: "Choose Teacher, Student or Parent / visitor." };
    if (w === "guest") {
      var gp = phoneOf("gCC", "gPhone");
      if ($("gName").value.trim().split(/\s+/).length < 2) return { error: "Please enter your full name (first and last name)." };
      if ($("gPhone").value.replace(/[^0-9]/g, "").length < 8) return { error: "Please enter your phone number." };
      return { type: "guest", name: $("gName").value.trim(), phone: gp, subject: "", section: "", cls: "" };
    }
    if (w === "teacher") {
      var tp = phoneOf("tCC", "tPhone");
      if ($("tName").value.trim().length < 3) return { error: "Please enter your name." };
      if ($("tSubject").value.trim().length < 2) return { error: "Please enter what you teach." };
      if (!section()) return { error: "Choose Senior School or Junior School." };
      if (tp && $("tPhone").value.replace(/[^0-9]/g, "").length < 8) return { error: "Please check your phone number, or leave it empty." };
      return { type: "teacher", name: $("tName").value.trim(), phone: tp, subject: $("tSubject").value.trim(), section: section(), cls: "" };
    }
    var sp = phoneOf("sCC", "sPhone");
    if ($("sName").value.trim().split(/\s+/).length < 2) return { error: "Please enter your full name (first and last name)." };
    if ($("sClass").value.trim().length < 1) return { error: "Please enter your class and year." };
    if ($("sPhone").value.replace(/[^0-9]/g, "").length < 8) return { error: "Please enter your phone number." };
    return { type: "student", name: $("sName").value.trim(), phone: sp, subject: "", section: "", cls: $("sClass").value.trim() };
  }
  $("next2").addEventListener("click", function () { var d = details(); $("err2").textContent = d.error || ""; if (!d.error) { go(3); if (promo) checkPromo(promo.code); } });
  document.querySelectorAll("[data-back]").forEach(function (b) { b.addEventListener("click", function () { if (!hold) go(+b.dataset.back); }); });

  $("copyIban").addEventListener("click", function () {
    var t = String(cfg.iban).replace(/\s+/g, "");
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast("IBAN copied"); }, function () { toast("Press and hold the IBAN to copy it"); });
  });

  /* ---------- 3. pay ---------- */
  $("startPay").addEventListener("click", function () {
    var d = details(); $("err3").textContent = "";
    if (!$("agreeNoRefund").checked) { $("err3").textContent = "Please tick the box to confirm you will pick up your order (no refunds)."; $("agreeBox").scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    if (d.error) { go(2); $("err2").textContent = d.error; return; }
    if (!total()) { go(1); return; }
    if (busy) return; busy = true; $("startPay").disabled = true; $("startPay").textContent = "Saving your order…";
    DC.sb.rpc("po_create_order", { p_type: d.type, p_name: d.name, p_phone: d.phone, p_subject: d.subject, p_section: d.section, p_class: d.cls,
      p_items: lines().map(function (l) { return { id: l.id, qty: l.qty }; }), p_promo: promo ? promo.code : null }).then(function (r) {
      busy = false; $("startPay").disabled = false; $("startPay").textContent = "I'm ready to pay";
      if (r.error) { $("err3").textContent = errText(r.error); renderTotals(); return; }
      if (r.data.free) {   // 100% promo: confirmed without payment
        forget(); qty = {}; try { localStorage.removeItem(CART); } catch (e) {} renderProducts();
        showDone({ code: r.data.code, name: d.name, phone: d.phone, items: r.data.items, amount_fils: 0, discount_fils: r.data.discount_fils || 0, promo: r.data.promo_code || null, free: true });
        return;
      }
      var o = { code: r.data.code, token: r.data.claim_token, amount_fils: r.data.amount_fils, discount_fils: r.data.discount_fils || 0, promo: r.data.promo_code || null, items: r.data.items, hold_expires_at: r.data.hold_expires_at, name: d.name, phone: d.phone };
      remember(o); enterPaying(o);
    });
  });

  function enterPaying(o) {
    hold = o;
    (o.items || []).forEach(function (l) { if (!l.free) qty[l.id] = l.qty; });
    $("formArea").hidden = false; $("doneArea").hidden = true;
    go(3); $("startPay").hidden = true; $("back3").hidden = true; $("uploadBox").hidden = false; $("paySteps").hidden = true; $("agreeBox").hidden = true; $("promoRemove").hidden = true; if (!promo) $("promoBox").hidden = true;
    renderProducts(); tick(); clearInterval(timerT); timerT = setInterval(tick, 1000);
  }
  function tick() {
    if (!hold) return;
    var left = Math.floor((new Date(hold.hold_expires_at).getTime() - Date.now()) / 1000);
    if (left <= 0) { expired(); return; }
    $("holdNotice").innerHTML = "Please pay and upload your screenshot within <b>" + String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(left % 60).padStart(2, "0") + "</b>.";
  }
  function expired() {
    clearInterval(timerT); forget();
    hold = null; shot = null; $("uploadBox").hidden = true; $("startPay").hidden = false; $("back3").hidden = false; $("paySteps").hidden = false; $("agreeBox").hidden = false; $("promoRemove").hidden = false; $("promoBox").hidden = false;
    $("err3").textContent = "The time to pay ran out. If you have not paid yet, press the button to try again."; $("shotFile").value = ""; $("shotPreview").hidden = true; $("okBtn").disabled = true;
  }

  $("cancelOrder").addEventListener("click", function () {
    if (!hold || busy) return;
    if (!confirm("Cancel this order?\n\nOnly cancel if you have NOT sent the money yet. Your items stay in your cart so you can change them.")) return;
    var b = $("cancelOrder"); b.disabled = true; b.textContent = "Cancelling…";
    DC.sb.rpc("po_cancel_order", { p_code: hold.code, p_token: hold.token }).then(function (r) {
      b.disabled = false; b.textContent = "✕ Cancel and change my items";
      var d = r.data;
      if (r.error || !d) { $("checkResult").innerHTML = '<p class="err">Could not cancel. Check your internet and try again.</p>'; return; }
      if (!d.ok) { $("checkResult").innerHTML = '<p class="err">' + esc(d.message || "Could not cancel.") + "</p>"; return; }
      clearInterval(timerT); forget();
      hold = null; shot = null; $("uploadBox").hidden = true; $("startPay").hidden = false; $("back3").hidden = false; $("paySteps").hidden = false; $("agreeBox").hidden = false; $("promoRemove").hidden = false; $("promoBox").hidden = false;
      $("err3").textContent = ""; $("checkResult").innerHTML = ""; $("shotFile").value = ""; $("shotPreview").hidden = true; $("okBtn").disabled = true;
      go(1); renderProducts(); window.scrollTo({ top: 0, behavior: "smooth" }); toast("Order cancelled. You can change your items now.");
    }, function () { b.disabled = false; b.textContent = "✕ Cancel and change my items"; $("checkResult").innerHTML = '<p class="err">Could not cancel. Check your internet and try again.</p>'; });
  });

  $("shotFile").addEventListener("change", function () {
    var f = this.files[0]; shot = null; $("okBtn").disabled = true; $("shotPreview").hidden = true; $("checkResult").innerHTML = "";
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { $("checkResult").innerHTML = '<p class="err">Please choose a PNG or JPG screenshot.</p>'; return; }
    var img = new Image(), url = URL.createObjectURL(f);
    img.onload = function () {
      var s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      var data = c.toDataURL("image/jpeg", 0.9);
      shot = { media_type: "image/jpeg", base64: data.split(",")[1] };
      $("shotPreview").src = data; $("shotPreview").hidden = false; $("okBtn").disabled = !hold;
    };
    img.onerror = function () { $("checkResult").innerHTML = '<p class="err">We could not open that image. Please try another screenshot.</p>'; };
    img.src = url;
  });

  $("okBtn").addEventListener("click", function () {
    if (!hold || !shot || busy) return;
    busy = true; $("okBtn").disabled = true; $("okBtn").innerHTML = '<span class="spin" aria-hidden="true"></span> AI is checking your payment…';
    $("checkResult").innerHTML = '<p class="muted">Our AI is checking your screenshot. This takes a few seconds, please wait.</p>';
    var back = function () { busy = false; $("okBtn").textContent = "OK, check my payment"; $("okBtn").disabled = !shot; };
    $("checking").hidden = false; document.body.classList.add("is-checking");
    var done = function () { $("checking").hidden = true; document.body.classList.remove("is-checking"); };
    DC.sb.functions.invoke("verify-payments", { body: { kind: "preorder", code: hold.code, token: hold.token, image_base64: shot.base64, media_type: shot.media_type } }).then(function (r) {
      done();
      var d = r.data;
      if (r.error || !d) { $("checkResult").innerHTML = '<p class="err">We could not reach the payment checker. Check your internet and try again.</p>'; back(); return; }
      if (d.ok) { finish(); return; }
      if (d.error === "rejected") {
        $("checkResult").innerHTML = '<div class="notice" style="background:var(--color-paper-2)"><b>We could not confirm this payment.</b><ul style="margin:6px 0 0;padding-left:1.1rem">' +
          (d.reasons || []).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" +
          (d.attempts_left != null ? '<p style="margin-top:6px">' + (d.attempts_left > 0 ? "You have " + d.attempts_left + " more " + (d.attempts_left === 1 ? "try" : "tries") + "." : "You have no tries left. Please contact us on Instagram with your screenshot.") + "</p>" : "") + "</div>";
        $("shotFile").value = ""; shot = null; $("shotPreview").hidden = true; busy = false; $("okBtn").textContent = "OK, check my payment"; $("okBtn").disabled = true; return;
      }
      if (d.error === "not_pending") { $("checkResult").innerHTML = '<p class="err">' + esc(d.message) + "</p>"; busy = false; $("okBtn").textContent = "OK, check my payment"; expired(); return; }
      $("checkResult").innerHTML = '<p class="err">' + esc(d.message || "Something went wrong. Please try again.") + "</p>"; back();
    }, function () { done(); $("checkResult").innerHTML = '<p class="err">We could not reach the payment checker. Check your internet and try again.</p>'; back(); });
  });

  function finish() {
    var o = hold; clearInterval(timerT); forget(); try { localStorage.removeItem(CART); } catch (e) {} hold = null; busy = false; $("okBtn").textContent = "OK, check my payment";
    showDone(o);
  }

  /* ---------- 4. done ---------- */
  function showDone(o) {
    $("formArea").hidden = true; $("poIntro").hidden = true; $("poBar").hidden = true; $("doneArea").hidden = false; $("findArea").hidden = false;
    $("doneWho").textContent = o.name || "Thank you!";
    $("doneCode").hidden = !o.code; if (o.code) $("doneCode").innerHTML = "Your order code<b>" + esc(o.code) + "</b><span>Show this at our stall to pick up your order</span><span>📍 <b style=\"font-size:inherit;letter-spacing:0\">National Day CP area, Quest School</b></span>";
    $("doneMsg").textContent = o.free ? "Your free order is confirmed. No payment needed. Thank you!" : "Our AI checked your payment and it is confirmed. Thank you!";
    $("doneItems").innerHTML = (o.items || []).map(function (l) { return "<li><span>" + (l.free ? "🎁 " : "") + esc(l.qty + " × " + l.name) + "</span><span><b>" + (l.free ? "FREE" : bd(l.price_fils * l.qty)) + "</b></span></li>"; }).join("") +
      ((o.discount_fils || 0) > freeFils(o.items) ? "<li><span>Promo " + esc(o.promo || "") + "</span><span>−" + bd(o.discount_fils - freeFils(o.items)) + "</span></li>" : "") + "<li><span><b>Total paid</b></span><span><b>" + (o.free || !o.amount_fils ? "FREE" : bd(o.amount_fils)) + "</b></span></li>";
    if (o.phone) $("findPhone").value = o.phone;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  $("newOrder").addEventListener("click", function () {
    forget(); qty = {}; hold = null; shot = null; promo = null; $("promoInput").value = ""; showPromo();
    $("doneArea").hidden = true; $("formArea").hidden = false; $("startPay").hidden = false; $("back3").hidden = false; $("uploadBox").hidden = true; $("paySteps").hidden = false; $("agreeBox").hidden = false; $("promoRemove").hidden = false; $("promoBox").hidden = false;
    $("shotFile").value = ""; $("shotPreview").hidden = true; $("checkResult").innerHTML = ""; $("err3").textContent = "";
    renderProducts(); go(1);
  });

  function remember(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
  function forget() { try { localStorage.removeItem(KEY); } catch (e) {} }
  function resume() {
    var s = null; try { s = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
    if (!s || !s.code || !s.token) return;
    return DC.sb.rpc("po_my_order", { p_code: s.code, p_token: s.token }).then(function (r) {
      var o = r.data; if (!o) { forget(); return; }
      if (o.status === "pending_payment" && new Date(o.hold_expires_at) > new Date()) enterPaying({ code: o.code, token: s.token, amount_fils: o.amount_fils, items: o.items, hold_expires_at: o.hold_expires_at, name: s.name, phone: s.phone });
      else if (o.paid) { forget(); qty = {}; try { localStorage.removeItem(CART); } catch (e) {} renderProducts(); showDone({ code: o.code, name: s.name, phone: s.phone, items: o.items, amount_fils: o.amount_fils }); }
      else forget();
    });
  }

  /* ---------- find my order ---------- */
  var LBL = { paid: "Paid · ready to pick up", delivered: "Picked up" };
  $("findForm").addEventListener("submit", function (e) {
    e.preventDefault(); $("findErr").textContent = ""; $("findResult").innerHTML = "";
    DC.sb.rpc("po_lookup_phone", { p_phone: $("findPhone").value }).then(function (r) {
      var list = r.data || [];
      if (r.error || !list.length) { $("findErr").textContent = "We could not find a paid order with that phone number."; return; }
      $("findResult").innerHTML = list.map(function (o) {
        return '<div class="form-card" style="max-width:30rem;margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><b>' + esc(o.name) + " · " + new Date(o.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + '</b><span class="status ' + (o.status === "delivered" ? "delivered" : "ready") + '">' + esc(LBL[o.status] || o.status) + '</span></div><ul class="items-list">' +
          (o.items || []).map(function (l) { return "<li><span>" + (l.free ? "🎁 " : "") + esc(l.qty + " × " + l.name) + "</span><span>" + (l.free ? "FREE" : bd(l.price_fils * l.qty)) + "</span></li>"; }).join("") + "</ul><p><b>Total " + bd(o.amount_fils) + "</b></p></div>";
      }).join("");
    });
  });

  init();
})();
