/* Detention Club store: shared code for every public page.
   Catalogue (cached for instant load), cart, header/footer, product view, cart drawer, AI assistant, analytics. */
(function () {
  "use strict";
  var cfg = window.DC_CONFIG || {};
  var sb = window.supabase && cfg.supabaseUrl ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  var INSTAGRAM = "https://www.instagram.com/detention_club67/", EMAIL = "detentionclub0@gmail.com";
  var CATS = { squish: "Squishies", fidget: "Fidgets & desk", fun: "Fun & party" };
  var $ = function (s, r) { return (r || document).querySelector(s); };

  /* ---------- small helpers ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function bd(f) { return (Number(f || 0) / 1000).toFixed(3) + " BD"; }
  function catName(c) { return CATS[c] || (c ? c.charAt(0).toUpperCase() + c.slice(1) : "Other"); }
  var ICON = {
    bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7h12l-1 13H7L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8L12 2.8Z"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12Z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
  };
  function stars(r, n) { return n ? '<span class="stars">' + ICON.star + "<b>" + Number(r).toFixed(1) + '</b><span class="muted">(' + n + ")</span></span>" : '<span class="muted">No reviews yet</span>'; }
  // best sellers: the ones that really sold most; until sales are recorded, the ones the shop marks in admin
  function isBest(p) {
    var ps = products(), sold = ps.filter(function (x) { return x.sold > 0; });
    if (sold.length >= 3) return sold.sort(function (a, b) { return b.sold - a.sold; }).slice(0, 4).some(function (x) { return x.id === p.id; });
    return !!p.featured;
  }
  function stockText(p) {
    if (p.stock == null) return "";
    if (p.stock <= 0) return '<span class="stock stock--out">Out of stock</span>';
    return '<span class="stock' + (p.stock <= 5 ? " stock--low" : "") + '">' + (p.stock <= 5 ? "Only " : "") + p.stock + " left</span>";
  }

  /* ---------- toast ---------- */
  var toastEl;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "toast"; toastEl.setAttribute("role", "status"); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add("is-on");
    clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.classList.remove("is-on"); }, 2400);
  }

  /* ---------- analytics ---------- */
  var vid = (function () { try { var v = localStorage.getItem("dc_vid"); if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("dc_vid", v); } return v; } catch (e) { return null; } })();
  function track(type, productId, q) {
    if (!cfg.supabaseUrl || /localhost|127\.0\.0\.1/.test(location.hostname)) return;
    try {
      fetch(cfg.supabaseUrl + "/rest/v1/po_events", {
        method: "POST", keepalive: true,
        headers: { apikey: cfg.supabaseAnonKey, Authorization: "Bearer " + cfg.supabaseAnonKey, "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ visitor_id: vid, type: type, product_id: productId || null, path: location.pathname.slice(0, 200), q: q ? String(q).slice(0, 80) : null,
          ref: type === "view" && document.referrer && document.referrer.indexOf(location.host) < 0 ? document.referrer.slice(0, 200) : null,
          device: /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "mobile" : "desktop" })
      }).catch(function () {});
    } catch (e) {}
  }

  /* ---------- catalogue: cached copy renders instantly, fresh copy replaces it ---------- */
  var store = null, listeners = [];
  // our own photos: an advert photo as the main picture, and one photo per colour so people see the colour before they pick it
  var PHOTOS = {
    10: { main: "images/cup-ad.jpg", opts: { "Dark pink": "images/cup-dark-pink.jpg", "Pink": "images/cup-pink.jpg", "Light pink": "images/cup-light-pink.jpg", "Purple": "images/cup-purple.jpg", "Red": "images/cup-red.jpg", "Orange": "images/cup-orange.jpg" } }
  };
  function withPhotos(st) {
    (st && st.products || []).forEach(function (p) {
      var x = PHOTOS[p.id]; if (!x) return;
      p.image = x.main; p.optImg = x.opts;
      p.images = (p.variants || []).map(function (o) { return x.opts[o.name]; }).filter(Boolean);
    });
    return st;
  }
  try { var c = JSON.parse(localStorage.getItem("dc_store") || "null"); if (c && c.products) store = withPhotos(c); } catch (e) {}
  function onStore(f) { listeners.push(f); if (store) f(store); }
  var fresh = !sb ? Promise.resolve(store) : sb.rpc("po_store").then(function (r) {
    if (r.error || !r.data) return store;
    store = withPhotos(r.data); try { localStorage.setItem("dc_store", JSON.stringify(store)); } catch (e) {}
    pruneCart(); listeners.forEach(function (f) { f(store); });
    return store;
  }, function () { return store; });
  function products() { return store ? store.products : []; }
  function byId(id) { id = +id; return products().filter(function (p) { return p.id === id; })[0] || null; }
  function hasOpts(p) { return !!(p && p.variants && p.variants.length); }
  function optOf(p, v) { return hasOpts(p) ? p.variants.filter(function (x) { return x.name === v; })[0] || null : null; }
  function keyOf(id, v) { return v ? id + "|" + v : String(id); }
  function splitKey(k) { var i = String(k).indexOf("|"); return i < 0 ? { id: +k, v: null } : { id: +String(k).slice(0, i), v: String(k).slice(i + 1) }; }
  function maxQty(p, v) {
    var m = (store && store.max_qty_per_item) || 10; if (!p) return 0;
    if (hasOpts(p)) { var o = optOf(p, v); if (!o) return 0; return o.stock != null ? Math.min(m, o.stock) : m; }
    return p.stock != null ? Math.min(m, p.stock) : m;
  }

  /* ---------- cart ---------- */
  var cart = {}, cartFns = [];
  try { cart = JSON.parse(localStorage.getItem("dc_cart2") || "{}") || {}; } catch (e) { cart = {}; }
  function saveCart() { try { localStorage.setItem("dc_cart2", JSON.stringify(cart)); } catch (e) {} cartFns.forEach(function (f) { f(); }); }
  function pruneCart() {
    if (!store) return; var ch = false;
    Object.keys(cart).forEach(function (k) { var x = splitKey(k), p = byId(x.id), mx = maxQty(p, x.v); if (!p || mx <= 0) { delete cart[k]; ch = true; } else if (cart[k] > mx) { cart[k] = mx; ch = true; } });
    if (ch) saveCart(); else cartFns.forEach(function (f) { f(); });
  }
  // cart keys are "id" or "id|Option" (colour / size)
  function setQty(key, q) { var x = splitKey(key), p = byId(x.id); q = Math.max(0, Math.min(maxQty(p, x.v), q | 0)); key = keyOf(x.id, x.v); if (q) cart[key] = q; else delete cart[key]; saveCart(); }
  function addToCart(id, n, v) {
    var p = byId(id); if (!p) return false;
    if (hasOpts(p) && !optOf(p, v)) { openProduct(p.id); return false; }
    var key = keyOf(p.id, hasOpts(p) ? v : null), nm = p.name + (hasOpts(p) ? " (" + v + ")" : "");
    var have = cart[key] || 0, room = maxQty(p, v) - have;
    if (room <= 0) { toast(maxQty(p, v) <= 0 ? nm + " is out of stock" : "You already have the most we can sell of " + nm); return false; }
    setQty(key, have + Math.min(room, n || 1)); track("add", p.id);
    var b = $("#cartBtn"); if (b) { b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump"); }
    return true;
  }
  function lines() {
    return Object.keys(cart).map(function (k) {
      var x = splitKey(k), p = byId(x.id); if (!p) return null;
      var lp = x.v ? Object.assign({}, p, { name: p.name + " · " + x.v }) : p;
      return { key: k, id: p.id, v: x.v, p: lp, qty: cart[k] };
    }).filter(Boolean);
  }
  function inCartCount(id) { return Object.keys(cart).reduce(function (a, k) { return splitKey(k).id === +id ? a + cart[k] : a; }, 0); }
  function onSale(p) { return p && p.was_fils && p.was_fils > p.price_fils; }
  function salePct(p) { return onSale(p) ? Math.round((1 - p.price_fils / p.was_fils) * 100) : 0; }
  function saved(p, qty) { return onSale(p) ? (p.was_fils - p.price_fils) * (qty || 1) : 0; }
  function priceHtml(p) { return '<span class="price">' + bd(p.price_fils) + "</span>" + (onSale(p) ? ' <s class="was">' + bd(p.was_fils) + "</s>" : ""); }
  function minOrder() { return (store && store.min_order_fils) || 1000; }   // minimum order 1.000 BD
  function count() { return Object.keys(cart).reduce(function (a, k) { return a + cart[k]; }, 0); }
  function subtotal() { return lines().reduce(function (a, l) { return a + l.p.price_fils * l.qty; }, 0); }
  function clearCart() { cart = {}; saveCart(); }

  /* ---------- header / footer ---------- */
  function header(active) {
    var el = $("#bar"); if (!el) return;
    el.className = "bar";
    el.innerHTML = '<div class="wrap bar__in"><a class="brand" href="index.html" aria-label="Detention Club home">Detention Club</a>' +
      '<nav class="nav" aria-label="Main"><a href="index.html"' + (active === "home" ? ' aria-current="page"' : "") + '>Home</a><a href="shop.html"' + (active === "shop" ? ' aria-current="page"' : "") + '>Shop</a><a href="about.html"' + (active === "about" ? ' aria-current="page"' : "") + '>About</a><a href="index.html#how">How it works</a><a href="track.html"' + (active === "track" ? ' aria-current="page"' : "") + '>Track order</a><a href="index.html#faq">Help</a></nav>' +
      '<div class="bar__end"><a class="icon-btn" href="track.html" aria-label="Track order" title="Track order"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/></svg></a>' +
      '<button class="cart-btn" id="cartBtn" type="button" aria-label="Open cart">' + ICON.bag + '<span class="cart-btn__label">Cart</span><span class="cart-btn__n" id="cartN">0</span></button></div></div>';
    $("#cartBtn").addEventListener("click", openCart);
    var onScroll = function () { el.classList.toggle("is-scrolled", window.scrollY > 8); }; window.addEventListener("scroll", onScroll, { passive: true }); onScroll();
    var upd = function () { var n = count(); $("#cartN").textContent = n; $("#cartN").toggleAttribute("data-zero", !n); $("#cartBtn").setAttribute("aria-label", "Open cart, " + n + " item" + (n === 1 ? "" : "s")); };
    cartFns.push(upd); upd();
  }
  function footer() {
    var el = $("#foot"); if (!el) return;
    el.className = "foot";
    el.innerHTML = '<div class="wrap"><div class="foot__big" aria-hidden="true">Detention Club</div><div class="foot__grid"><div><a class="brand" href="index.html">Detention Club</a>' +
      '<p style="margin-top:10px;max-width:34ch">Squishies, fidgets and fun stuff, picked by a student in Bahrain and delivered to your door.</p></div>' +
      '<div><h3>Shop</h3><a href="shop.html">All toys</a><a href="shop.html#cat=squish" data-cat="squish">Squishies</a><a href="shop.html#cat=fidget" data-cat="fidget">Fidgets &amp; desk</a><a href="shop.html#cat=fun" data-cat="fun">Fun &amp; party</a></div>' +
      '<div><h3>Orders</h3><a href="track.html">Track your order</a><a href="index.html#how">Delivery &amp; payment</a><a href="index.html#faq">Help</a><a href="about.html">Our story</a><a href="terms.html">Terms &amp; privacy</a></div>' +
      '<div><h3>Contact</h3><a href="' + INSTAGRAM + '" target="_blank" rel="noopener">Instagram @detention_club67</a><a href="mailto:' + EMAIL + '">' + EMAIL + "</a></div></div>" +
      '<div class="foot__base"><span>© ' + new Date().getFullYear() + " Detention Club, Bahrain</span><span>Delivery across Bahrain · BenefitPay · <a href=\"admin.html\" style=\"display:inline;padding:0;text-decoration:underline\">Admin</a></span></div></div>";
    el.addEventListener("click", function (e) { var a = e.target.closest("[data-cat]"); if (a && window.DCShop) { e.preventDefault(); window.DCShop.setCat(a.dataset.cat); } });
  }

  /* ---------- sheets ---------- */
  var scrim = null, openSheet = null, lastFocus = null;
  function ensureScrim() {
    if (scrim) return; scrim = document.createElement("div"); scrim.className = "scrim"; scrim.hidden = true; document.body.appendChild(scrim);
    scrim.addEventListener("click", closeSheet);
    document.addEventListener("keydown", function (e) {
      if (!openSheet) return;
      if (e.key === "Escape") closeSheet();
      if (e.key === "Tab") {   // keep focus inside the open sheet
        var f = [].filter.call(openSheet.querySelectorAll("button,a[href],input,select,textarea,[tabindex]"), function (x) { return !x.disabled && x.offsetParent !== null && x.tabIndex >= 0; });
        if (!f.length) return; var a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    });
  }
  function showSheet(el) {
    ensureScrim(); if (openSheet && openSheet !== el) hideSheet(openSheet);
    lastFocus = document.activeElement; openSheet = el; scrim.hidden = false; el.hidden = false; document.body.style.overflow = "hidden";
    requestAnimationFrame(function () { scrim.classList.add("is-open"); el.classList.add("is-open"); var f = el.querySelector("[data-autofocus]") || el; f.focus({ preventScroll: true }); });
  }
  function hideSheet(el) { el.classList.remove("is-open"); setTimeout(function () { if (!el.classList.contains("is-open")) el.hidden = true; }, 380); }
  function closeSheet() {
    if (!openSheet) return; hideSheet(openSheet); openSheet = null; scrim.classList.remove("is-open");
    setTimeout(function () { if (!openSheet) scrim.hidden = true; }, 380); document.body.style.overflow = "";
    if (/^#p-\d+$/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  /* ---------- product view ---------- */
  var pvEl = null, pvId = null;
  function openProduct(id) {
    var p = byId(id); if (!p) return;
    if (!pvEl) {
      pvEl = document.createElement("div"); pvEl.className = "sheet sheet--center"; pvEl.hidden = true; pvEl.tabIndex = -1;
      pvEl.setAttribute("role", "dialog"); pvEl.setAttribute("aria-modal", "true"); pvEl.setAttribute("aria-labelledby", "pvTitle");
      document.body.appendChild(pvEl);
      pvEl.addEventListener("click", pvClick);
    }
    pvId = p.id; var opts = hasOpts(p), firstOpt = opts ? (p.variants.filter(function (o) { return o.stock == null || o.stock > 0; })[0] || null) : null;
    var sel = firstOpt ? firstOpt.name : null;
    var q = 1, max = opts ? maxQty(p, sel) : maxQty(p), imgs = [p.image].concat(p.images || []).filter(Boolean);
    var specs = [["Category", catName(p.category)], ["Quality", p.quality], ["Material", p.material], ["Size", p.size],
      ["Colour / style", /random/i.test(p.description || "") ? "Random (we pick for you)" : null],
      ["Availability", p.stock == null ? "In stock" : p.stock <= 0 ? "Out of stock" : p.stock + " left" + (opts ? " in total" : "")]].filter(function (s) { return s[1]; });
    var feats = String(p.features || "").split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
    var fee = store && store.delivery_default_fils;
    pvEl.innerHTML = '<button class="icon-btn close-x" data-close aria-label="Close">' + ICON.x + '</button><div class="pv">' +
      '<div class="pv__media"><div class="pv__main"><img id="pvImg" src="' + esc(imgs[0]) + '" alt="' + esc(p.name) + '"></div>' +
      (imgs.length > 1 ? '<div class="pv__thumbs">' + imgs.map(function (s, i) { return '<button data-img="' + esc(s) + '" aria-current="' + (i === 0) + '" aria-label="Photo ' + (i + 1) + '"><img src="' + esc(s) + '" alt=""></button>'; }).join("") + "</div>" : "") + "</div>" +
      '<div class="pv__info"><span class="pv__cat">' + esc(catName(p.category)) + (isBest(p) ? ' <span class="best-tag">Best seller</span>' : "") + "</span>" +
      '<h2 id="pvTitle">' + esc(p.name) + '</h2><div class="card__meta">' + stars(p.rating, p.reviews) + (p.sold >= 5 ? '<span>· ' + p.sold + " sold</span>" : "") + "</div>" +
      '<div class="pv__price">' + bd(p.price_fils) + (onSale(p) ? ' <s class="was">' + bd(p.was_fils) + '</s> <span class="save">Save ' + salePct(p) + "%</span>" : "") + "</div>" +
      (opts ? '<div class="opts"><span class="opts__label">' + esc(p.variant_label || "Option") + ': <b id="pvOptName">' + esc(sel || "") + "</b></span><div class=\"opts__list\" role=\"radiogroup\" aria-label=\"" + esc(p.variant_label || "Option") + "\">" +
        p.variants.map(function (o) { var out = o.stock != null && o.stock <= 0; var oi = p.optImg && p.optImg[o.name]; return '<button type="button" class="opt' + (oi ? " opt--photo" : "") + '" role="radio" data-opt="' + esc(o.name) + '" aria-checked="' + (o.name === sel) + '"' + (out ? " disabled" : "") + ">" + (oi ? '<img src="' + esc(oi) + '" alt="" loading="lazy">' : "") + "<span>" + esc(o.name) + "</span><small>" + (out ? "Out of stock" : o.stock == null ? "" : o.stock + " left") + "</small></button>"; }).join("") + "</div></div>" : "") +
      (max > 0 ? '<div class="pv__buy"><div class="qty" aria-label="Quantity"><button data-q="-1" aria-label="Less">−</button><output id="pvQ">1</output><button data-q="1" aria-label="More">+</button></div>' +
        '<button class="btn btn--accent" data-add data-autofocus>' + ICON.bag + " Add to cart</button></div>"
        : '<button class="btn btn--block" disabled>Out of stock</button>') +
      (p.description ? '<p class="pv__desc">' + esc(p.description) + "</p>" : "") +
      (feats.length ? '<ul style="margin:0;padding-left:1.1rem;color:var(--color-ink-2)">' + feats.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>" : "") +
      '<dl class="specs">' + specs.map(function (s) { return "<dt>" + esc(s[0]) + "</dt><dd>" + esc(s[1]) + "</dd>"; }).join("") + "</dl>" +
      '<div class="pv__assure"><span><b>Delivery to your door</b> ' + "the next day" + (fee != null ? ", from " + bd(fee) + " depending on your block" : ", fee depends on your block") + ".</span>" +
      "<span><b>Pay with BenefitPay.</b> Upload the screenshot at checkout and it is confirmed in seconds.</span></div>" +
      '<section class="reviews" aria-label="Reviews"><h3>Reviews <button class="link" data-write>Write a review</button></h3><form id="rvForm" hidden style="display:grid;gap:10px"></form><div id="rvList"><div class="skel" style="aspect-ratio:auto;height:48px"></div></div></section>' +
      "</div></div>";
    var showImg = function (src) {
      var im = pvEl.querySelector("#pvImg"); if (!im || im.getAttribute("src") === src) return;
      im.classList.remove("is-swap"); void im.offsetWidth; im.src = src; im.classList.add("is-swap");
      pvEl.querySelectorAll("[data-img]").forEach(function (b) { b.setAttribute("aria-current", String(b.dataset.img === src)); });
    };
    pvEl._show = showImg;
    pvEl._opt = function () { return sel; };
    pvEl._setOpt = function (v, keepImg) { sel = v; max = maxQty(p, v); if (!keepImg && p.optImg && p.optImg[v]) showImg(p.optImg[v]); var nm = pvEl.querySelector("#pvOptName"); if (nm) nm.textContent = v; pvEl.querySelectorAll("[data-opt]").forEach(function (b) { b.setAttribute("aria-checked", String(b.dataset.opt === v)); }); setQ(q); };
    var setQ = function (n) { q = Math.max(1, Math.min(max, n)); var o = pvEl.querySelector("#pvQ"); if (o) o.textContent = q; var bs = pvEl.querySelectorAll("[data-q]"); if (bs.length) { bs[0].disabled = q <= 1; bs[1].disabled = q >= max; } };
    pvEl._q = function () { return q; }; pvEl._setQ = setQ; setQ(1);
    showSheet(pvEl); track("product", p.id);
    if (location.hash !== "#p-" + p.id) history.replaceState(null, "", "#p-" + p.id);
    loadReviews(p.id);
  }
  function pvClick(e) {
    var t = e.target;
    if (t.closest("[data-close]")) return closeSheet();
    var im = t.closest("[data-img]"); if (im) { pvEl._show(im.dataset.img); var pp = byId(pvId), on = pp && pp.optImg ? Object.keys(pp.optImg).filter(function (k) { return pp.optImg[k] === im.dataset.img; })[0] : null; var ob0 = on && pvEl.querySelector('[data-opt="' + on + '"]'); if (ob0 && !ob0.disabled) pvEl._setOpt(on, true); return; }
    var ob = t.closest("[data-opt]"); if (ob && !ob.disabled) return pvEl._setOpt(ob.dataset.opt);
    var qb = t.closest("[data-q]"); if (qb) return pvEl._setQ(pvEl._q() + +qb.dataset.q);
    if (t.closest("[data-add]")) { if (addToCart(pvId, pvEl._q(), pvEl._opt())) { var b = t.closest("[data-add]"); b.innerHTML = ICON.bag + " Added · " + inCartCount(pvId) + " in cart"; setTimeout(function () { b.innerHTML = ICON.bag + " Add to cart"; }, 1400); toast("Added to your cart"); } return; }
    if (t.closest("[data-buy]")) { if (addToCart(pvId, pvEl._q(), pvEl._opt()) || cart[pvId]) location.href = "checkout.html"; return; }
    if (t.closest("[data-write]")) return reviewForm();
    var sbtn = t.closest("[data-star]"); if (sbtn) { pvEl.querySelector("#rvForm")._r = +sbtn.dataset.star; pvEl.querySelectorAll("[data-star]").forEach(function (b) { b.setAttribute("aria-pressed", +b.dataset.star <= +sbtn.dataset.star); }); }
  }
  function loadReviews(id) {
    var box = function () { return pvEl && pvId === id ? pvEl.querySelector("#rvList") : null; };
    if (!sb) { if (box()) box().innerHTML = ""; return; }
    sb.rpc("po_get_reviews", { p_product: id }).then(function (r) {
      var el = box(); if (!el) return; var list = r.data || [];
      el.innerHTML = list.length ? list.map(function (x) {
        return '<div class="review"><span class="stars">' + new Array(x.rating + 1).join(ICON.star) + '</span><b>' + esc(x.name) + ' <span class="muted" style="font-weight:400">· ' + new Date(x.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) + "</span></b>" + (x.comment ? "<p>" + esc(x.comment) + "</p>" : "") + "</div>";
      }).join("") : '<p class="muted" style="font-size:var(--text-sm)">No reviews yet. Bought this? Your review helps other customers.</p>';
    });
  }
  function reviewForm() {
    var f = pvEl.querySelector("#rvForm"); f.hidden = !f.hidden; if (f.hidden) return;
    f._r = 0;
    f.innerHTML = '<p class="muted" style="font-size:var(--text-sm)">Only customers who bought this item can review it. Use the order code from your confirmation.</p>' +
      '<div class="rate-pick" role="group" aria-label="Your rating">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" data-star="' + n + '" aria-pressed="false" aria-label="' + n + ' star' + (n > 1 ? "s" : "") + '">' + ICON.star + "</button>"; }).join("") + "</div>" +
      '<div class="row2"><label class="field">Order code<input name="code" placeholder="DC-XXXXXX" autocapitalize="characters" required></label><label class="field">Phone used for the order<input name="phone" type="tel" inputmode="tel" required></label></div>' +
      '<label class="field"><span>Your review <small>(optional)</small></span><textarea name="comment" maxlength="600" rows="3"></textarea></label>' +
      '<p class="err" id="rvErr" role="alert"></p><button class="btn btn--sm" type="submit" style="justify-self:start">Post review</button>';
    f.onsubmit = function (e) {
      e.preventDefault(); var err = f.querySelector("#rvErr"); err.textContent = "";
      if (!f._r) { err.textContent = "Choose 1 to 5 stars."; return; }
      var btn = f.querySelector("[type=submit]"); btn.disabled = true;
      sb.rpc("po_add_review", { p_code: f.code.value, p_phone: f.phone.value, p_product: pvId, p_rating: f._r, p_comment: f.comment.value, p_name: null }).then(function (r) {
        btn.disabled = false;
        if (r.error || !r.data || !r.data.ok) { err.textContent = (r.data && r.data.message) || "Could not post your review. Try again."; return; }
        f.hidden = true; toast("Thanks for your review!"); loadReviews(pvId);
      });
    };
  }

  /* ---------- cart drawer ---------- */
  var cartEl = null;
  function openCart() {
    if (!cartEl) {
      cartEl = document.createElement("aside"); cartEl.className = "sheet sheet--side"; cartEl.hidden = true; cartEl.tabIndex = -1;
      cartEl.setAttribute("role", "dialog"); cartEl.setAttribute("aria-modal", "true"); cartEl.setAttribute("aria-label", "Your cart");
      document.body.appendChild(cartEl);
      cartEl.addEventListener("click", function (e) {
        if (e.target.closest("[data-close]")) return closeSheet();
        var b = e.target.closest("[data-cq]"); if (b) return setQty(b.dataset.id, (cart[b.dataset.id] || 0) + +b.dataset.cq);
        var r = e.target.closest("[data-rm]"); if (r) return setQty(r.dataset.rm, 0);
        var sg = e.target.closest("[data-sug]"); if (sg) { var sp = byId(sg.dataset.sug); if (sp && hasOpts(sp)) { closeSheet(); setTimeout(function () { openProduct(sp.id); }, 60); } else if (addToCart(+sg.dataset.sug, 1)) toast("Added " + (sp ? sp.name : "") + " to your cart"); return; }
        var o = e.target.closest("[data-open]"); if (o) { var id = o.dataset.open; closeSheet(); setTimeout(function () { openProduct(id); }, 60); }
      });
      cartFns.push(function () { if (cartEl.classList.contains("is-open")) drawCart(); });
    }
    drawCart(); showSheet(cartEl); track("cart");
  }
  // "You might also like": in-stock toys not in the cart yet, best sellers first, biggest sale next
  function suggestions(ls) {
    var inCart = {}; ls.forEach(function (l) { inCart[l.id] = 1; });
    var ps = products().filter(function (p) { return !inCart[p.id] && (hasOpts(p) ? p.variants.some(function (o) { return maxQty(p, o.name) > 0; }) : maxQty(p) > 0); })
      .sort(function (a, b) { return (isBest(b) - isBest(a)) || (salePct(b) - salePct(a)); }).slice(0, 3);
    if (!ps.length) return "";
    return '<section class="sugg" aria-label="You might also like"><h3 class="sugg__h">You might also like</h3><div class="sugg__list">' + ps.map(function (p) {
      return '<div class="sugg__item"><button class="sugg__img" data-open="' + p.id + '" aria-label="View ' + esc(p.name) + '"><img src="' + esc(p.image) + '" alt="" loading="lazy" width="64" height="64"></button>' +
        '<div class="sugg__txt"><span class="sugg__name">' + esc(p.name) + '</span><span class="sugg__price">' + bd(p.price_fils) + (onSale(p) ? ' <s class="was">' + bd(p.was_fils) + "</s>" : "") + "</span></div>" +
        '<button class="add" data-sug="' + p.id + '" aria-label="' + (hasOpts(p) ? "Choose a " + esc(String(p.variant_label || "option").toLowerCase()) + " for " : "Add ") + esc(p.name) + '">' + ICON.plus + "</button></div>";
    }).join("") + "</div></section>";
  }
  function drawCart() {
    var ls = lines(), sub = subtotal(), s = store || {}, free = s.free_delivery_over_fils;
    cartEl.innerHTML = '<div class="sheet__head"><h2>Your cart <span class="muted" style="font-family:var(--font-body);font-weight:500;font-size:var(--text-sm)">' + count() + " item" + (count() === 1 ? "" : "s") + '</span></h2><button class="icon-btn" data-close aria-label="Close cart" data-autofocus>' + ICON.x + "</button></div>" +
      '<div class="sheet__body">' + (ls.length ? '<div class="lines">' + ls.map(function (l) {
        var max = maxQty(byId(l.id), l.v);
        return '<div class="line"><button class="card__img" style="width:64px;height:64px;border-radius:var(--radius-sm)" data-open="' + l.id + '" aria-label="View ' + esc(l.p.name) + '"><img src="' + esc(l.p.image) + '" alt="" style="padding:4px"></button>' +
          '<div><div class="line__name">' + esc(l.p.name) + '</div><div class="line__sub"><div class="qty qty--sm"><button data-cq="-1" data-id="' + esc(l.key) + '" aria-label="Less"' + (l.qty <= 1 ? " disabled" : "") + '>−</button><output>' + l.qty + '</output><button data-cq="1" data-id="' + esc(l.key) + '" aria-label="More"' + (l.qty >= max ? " disabled" : "") + ">+</button></div>" +
          '<button class="line__rm" data-rm="' + esc(l.key) + '">Remove</button></div></div><span class="price">' + bd(l.p.price_fils * l.qty) + "</span></div>";
      }).join("") + "</div>" : '<div class="empty" style="margin:24px">Your cart is empty.<br><button class="link" data-close style="margin-top:8px">Keep shopping</button></div>') + suggestions(ls) + "</div>" +
      (ls.length ? '<div class="sheet__foot"><div class="sum"><div><span>Items</span><span>' + bd(sub) + "</span></div>" + (ls.reduce(function (a, l) { return a + saved(l.p, l.qty); }, 0) ? '<div class="sum__save"><span>You save with the Bahrain National Day sale</span><span>' + bd(ls.reduce(function (a, l) { return a + saved(l.p, l.qty); }, 0)) + "</span></div>" : "") + "<div><span>Delivery</span><span>" + (free && sub >= free ? "Free" : "By your block, at checkout") + "</span></div></div>" +
        (free && sub < free ? '<p class="muted" style="font-size:var(--text-sm)">Add ' + bd(free - sub) + " more for free delivery.</p>" : "") +
        (sub < minOrder() ? '<p class="min-note">Minimum order is ' + bd(minOrder()) + '. Add ' + bd(minOrder() - sub) + ' more to check out.</p><button class="btn btn--accent btn--block" disabled>Checkout · ' + bd(sub) + '</button>' : '<a class="btn btn--accent btn--block" href="checkout.html">Checkout · ' + bd(sub) + '</a>') + '<button class="btn btn--ghost btn--block" data-close>Keep shopping</button></div>' : "");
  }

  /* ---------- Questions shortcut (tap-to-answer FAQ on the home page; no typing, no AI) ---------- */
  function askUI() {
    if ($("#askBtn") || document.body.dataset.noAsk != null) return;
    var b = document.createElement("a"); b.className = "ask-btn"; b.id = "askBtn"; b.href = "index.html#faq";
    b.innerHTML = ICON.chat + "<span>Questions</span>"; document.body.appendChild(b);
  }

  /* ---------- sale band (moved below the intro; change SALE_BAND_POS to "header" to put it back under the header) ---------- */
  var SALE_BAND_POS = "after-intro";
  function saleBand(active) {
    var ps = products().filter(function (p) { return onSale(p) && !(p.stock != null && p.stock <= 0); }), bar = $("#bar"); if (!bar) return;
    var el = $("#saleBand");
    if (!ps.length) { if (el) el.remove(); return; }
    var max = ps.reduce(function (a, p) { return Math.max(a, salePct(p)); }, 0);
    if (!el) {
      el = document.createElement("section"); el.id = "saleBand"; el.className = "saleband"; el.setAttribute("aria-label", "National Day sale");
      // SALE_BAND_POS: "after-intro" = under the first block of the page (below the header and Track order icon); "header" = right under the header
      var first = SALE_BAND_POS === "after-intro" ? document.querySelector("main > section") : null;
      if (first) first.insertAdjacentElement("afterend", el); else bar.insertAdjacentElement("afterend", el);
    }
    el.innerHTML = '<div class="wrap saleband__in"><span><b>National Day sale.</b> Up to <em>' + max + '% off</em> everything left, while stock lasts.</span>' +
      (active === "shop" ? "" : '<a class="saleband__link" href="shop.html">Shop the sale</a>') + "</div>";
  }

  /* ---------- bundle: one of every toy in stock, for the sum of their prices ---------- */
  function bundleItems() {
    return products().map(function (p) {
      if (hasOpts(p)) { var o = p.variants.filter(function (x) { return maxQty(p, x.name) > 0; })[0]; return o ? { p: p, v: o.name } : null; }
      return maxQty(p) > 0 ? { p: p, v: null } : null;
    }).filter(Boolean);
  }
  function bundle(active) {
    var items = bundleItems(), el = $("#bundle");
    if (items.length < 2) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement("section"); el.id = "bundle"; el.className = "bundle"; el.setAttribute("aria-labelledby", "bundleTitle");
      var after = $("#saleBand") || document.querySelector("main > section");
      if (after) after.insertAdjacentElement("afterend", el); else return;
    }
    var price = items.reduce(function (a, x) { return a + x.p.price_fils; }, 0);
    var was = items.reduce(function (a, x) { return a + (onSale(x.p) ? x.p.was_fils : x.p.price_fils); }, 0);
    el.innerHTML = '<div class="wrap"><div class="bundle__card">' +
      '<div class="bundle__top"><div><h2 id="bundleTitle">The everything bundle</h2>' +
      '<p class="bundle__sub">One of every toy we have in stock: ' + items.length + ' toys in one go.</p></div>' +
      '<div class="bundle__price"><span class="price">' + bd(price) + '</span>' + (was > price ? ' <s class="was">' + bd(was) + '</s><span class="save">You save ' + bd(was - price) + '</span>' : '') + '</div></div>' +
      '<p class="bundle__lead">We have:</p><ul class="bundle__list">' + items.map(function (x, i) {
        var opts = hasOpts(x.p) ? x.p.variants.filter(function (o) { return maxQty(x.p, o.name) > 0; }) : [];
        return '<li><span class="bundle__name">' + esc(x.p.name) + '</span>' +
          (opts.length > 1 ? '<label class="bundle__opt"><span class="vh">' + esc(x.p.variant_label || "Option") + ' for ' + esc(x.p.name) + '</span><select data-bi="' + i + '">' + opts.map(function (o) { return '<option' + (o.name === x.v ? ' selected' : '') + '>' + esc(o.name) + '</option>'; }).join("") + '</select></label>'
            : (x.v ? '<span class="bundle__v">' + esc(x.v) + '</span>' : '')) +
          '<span class="bundle__each">' + bd(x.p.price_fils) + '</span></li>';
      }).join("") + '</ul>' + (function () {
        var gone = products().filter(function (p) { return !items.some(function (x) { return x.p.id === p.id; }); });
        return gone.length ? '<p class="bundle__gone"><b>Sold out, so not in the bundle:</b> ' + gone.map(function (p) { return '<span>' + esc(p.name) + '</span>'; }).join(", ") + '. The price above already leaves them out.</p>' : "";
      })() +
      '<div class="bundle__foot"><p class="muted">Same price as buying each toy on its own. Pick a colour or size where you see a choice.</p>' +
      '<button class="btn btn--accent btn--lg" type="button" id="bundleAdd">Add the bundle · ' + bd(price) + '</button></div></div></div>';
    el.querySelectorAll("select[data-bi]").forEach(function (sel) { sel.addEventListener("change", function () { items[+sel.dataset.bi].v = sel.value; }); });
    $("#bundleAdd").addEventListener("click", function () {
      var added = 0; items.forEach(function (x) { if (addToCart(x.p.id, 1, x.v)) added++; });
      track("bundle", items.length);
      if (added === items.length) { toast("Bundle added: " + added + " toys"); openCart(); }
      else if (added) { toast(added + " of " + items.length + " toys added. The rest are already at the most we can sell."); openCart(); }
    });
  }

  /* ---------- boot ---------- */
  function boot(active) {
    header(active); footer(); askUI(); track("view");
    if (["home", "shop", "about"].indexOf(active) > -1) onStore(function () { saleBand(active); if (active !== "about") bundle(active); });
    var hash = function () { var m = /^#p-(\d+)$/.exec(location.hash); if (!m) return; if (byId(m[1])) openProduct(m[1]); else fresh.then(function () { openProduct(m[1]); }); };
    window.addEventListener("hashchange", hash);
    hash();
  }

  window.DC = { suggestions: suggestions, sb: sb, cfg: cfg, esc: esc, bd: bd, ICON: ICON, CATS: CATS, catName: catName, stars: stars, stockText: stockText, isBest: isBest, minOrder: minOrder, onSale: onSale, saved: saved, salePct: salePct, priceHtml: priceHtml, toast: toast, track: track, vid: vid,
    onStore: onStore, fresh: fresh, get store() { return store; }, products: products, byId: byId, maxQty: maxQty,
    hasOpts: hasOpts, cart: { inCart: inCartCount, add: addToCart, set: setQty, lines: lines, count: count, subtotal: subtotal, clear: clearCart, onChange: function (f) { cartFns.push(f); }, get raw() { return cart; } },
    openProduct: openProduct, openCart: openCart, closeSheet: closeSheet, boot: boot, INSTAGRAM: INSTAGRAM, EMAIL: EMAIL };
})();
