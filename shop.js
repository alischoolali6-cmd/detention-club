/* Detention Club shared store code: config, products, cart, header/footer. */
(function () {
  "use strict";
  var cfg = window.DC_CONFIG || {};
  var EMAIL = "detentionclub0@gmail.com";
  var MODE = cfg.mode === "event" ? "event" : "store";
  var EVENT = MODE === "event";
  var INSTAGRAM = "https://www.instagram.com/detention_club67/";
  var IG_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>';
  var PREORDER_DAYS = "8-10";
  var ABROAD = "Not available in Bahrain. Shipped from abroad, which delays delivery by " + PREORDER_DAYS + " days.";

  var CATS = {
    squish: { label: "Squishies",  color: "var(--color-pink)" },
    fun:    { label: "Fun Stuff",  color: "var(--color-lime)" }
  };


  // Shown only if Supabase is not connected yet (preview mode).
  var FALLBACK = [
    { id: 1, name: "Mini Cube Squishy", category: "squish", price_fils: 500, allow_preorder: true, stock: 36, description: "Little jelly ice-cube squishy in a random colour. Squeeze it, throw it, collect them all.", image: "images/mini-cube-squishy.jpg" },
    { id: 2, name: "Yellow Cheese Squishy", category: "squish", price_fils: 1000, allow_preorder: true, stock: 36, description: "Chunky cheese-block squishy that slowly rises back after every squeeze.", image: "images/yellow-cheese-squishy.jpg" },
    { id: 3, name: "Watermelon Squishy", category: "squish", price_fils: 1000, allow_preorder: true, stock: 36, description: "Juicy watermelon-slice squishy, soft and slow-rising. Style is random.", image: "images/watermelon-squishy.jpg" },
    { id: 4, name: "Banana Squishy", category: "squish", price_fils: 1000, allow_preorder: true, stock: 36, description: "Realistic banana squishy, super soft. Style is random.", image: "images/banana-squishy.jpg" },
    { id: 5, name: "Butter Squishy", category: "squish", price_fils: 1500, allow_preorder: true, stock: 36, description: "Realistic butter-stick squishy, the satisfying one everyone wants to squeeze.", image: "images/butter-squishy.jpg" },
    { id: 6, name: "Carrot Squishy", category: "squish", price_fils: 2000, allow_preorder: true, stock: 36, description: "Big, ultra-soft carrot squishy.", image: "images/carrot-squishy.jpg" },
    { id: 7, name: "Peanut Squishy", category: "squish", price_fils: 2000, allow_preorder: true, stock: 36, description: "Giant peanut squishy with a soft, bumpy shell texture.", image: "images/peanut-squishy.jpg" },
    { id: 8, name: "Chocolate Squishy", category: "squish", price_fils: 2000, allow_preorder: true, stock: 36, description: "Chocolate-bar squishy that bends, squeezes and slowly rises back.", image: "images/chocolate-squishy.jpg" },
    { id: 9, name: "3D Printed Gradient Spinner", category: "fun", price_fils: 500, allow_preorder: true, stock: 36, description: "3D-printed spinning top with a gradient colour swirl. Colour is random.", image: "images/3d-printed-gradient-spinner.jpg" },
    { id: 10, name: "Silicone Phone Cup", category: "fun", price_fils: 500, allow_preorder: true, stock: 36, description: "Silicone suction-cup grip that sticks to the back of your phone. Colour is random.", image: "images/silicone-phone-cup.jpg" },
    { id: 11, name: "Cheer Megaphone", category: "fun", price_fils: 1000, allow_preorder: true, stock: 36, description: "Loud, colourful cheer horn for matches, Sports Day and celebrations.", image: "images/cheer-megaphone.jpg" },
    { id: 12, name: "Trend Glasses", category: "fun", price_fils: 1000, allow_preorder: true, stock: 36, description: "Pixel-style party glasses. Colour is random.", image: "images/trend-glasses.jpg" },
    { id: 13, name: "Teacher Stick", category: "fun", price_fils: 1000, allow_preorder: true, stock: 36, description: "Extendable pointer stick with a pointing-hand top. Colour is random.", image: "images/teacher-stick.jpg" }
  ];


  var sb = null;
  if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); }
  function money(fils) { fils = Number(fils) || 0; return fils >= 1000 ? (fils / 1000).toFixed(3) + " BD" : fils + " fils"; }
  function moneyFull(fils) { return (Number(fils) / 1000).toFixed(3) + " BD"; }

  /* ---------- products ---------- */
  var products = [];
  var live = false, loading = null;
  try { var pc = JSON.parse(sessionStorage.getItem("dc_products") || "null"); if (pc && pc.length) products = pc; } catch (e) {}
  function loadProducts() {
    if (loading) return loading;
    // The event catalog lives in FALLBACK, not the database, so never wait on the network for it.
    if (!sb || EVENT) { products = FALLBACK.slice(); live = false; loading = Promise.resolve(products); return loading; }
    function useFallback() { if (!products.length) products = FALLBACK.slice(); live = false; return products; }
    var query = sb.from("products").select("*").eq("active", true).order("sort").order("id").then(function (r) {
      if (r.error || !r.data || !r.data.length) return useFallback();
      products = r.data; live = true; try { sessionStorage.setItem("dc_products", JSON.stringify(products)); } catch (e) {} pruneCart();
      return products;
    }, useFallback);
    var timeout = new Promise(function (resolve) { setTimeout(function () { resolve(useFallback()); }, 5000); });
    loading = Promise.race([query, timeout]);
    return loading;
  }
  function byId(id) { for (var i = 0; i < products.length; i++) if (products[i].id === Number(id)) return products[i]; return null; }

  /* ---------- cart (saved in this browser) ---------- */
  var cart = {};
  try { cart = JSON.parse(localStorage.getItem("dc_cart") || "{}") || {}; } catch (e) { cart = {}; }
  var listeners = [];
  function saveCart() { try { localStorage.setItem("dc_cart", JSON.stringify(cart)); } catch (e) {} listeners.forEach(function (f) { f(); }); }
  function cartCount() { var n = 0; for (var k in cart) n += cart[k]; return n; }
  function cap(id, q) { var p = byId(id); var max = p && p.allow_preorder === false ? Math.max(0, p.stock) : 20; return Math.min(20, max, q); }
  function addToCart(id, n) { id = String(id); var q = cap(id, (cart[id] || 0) + (n || 1)); if (q <= 0) return false; cart[id] = q; saveCart(); return true; }
  function setQty(id, q) { id = String(id); q = cap(id, q); if (q <= 0) delete cart[id]; else cart[id] = q; saveCart(); }
  function clearCart() { cart = {}; saveCart(); }
  function pruneCart() {
    var changed = false;
    Object.keys(cart).forEach(function (k) { var p = byId(k); if (!p || (p.stock <= 0 && p.allow_preorder === false)) { delete cart[k]; changed = true; } else if (p.allow_preorder === false && cart[k] > p.stock) { cart[k] = p.stock; changed = true; } });
    if (changed) saveCart();
  }
  function suggest(excludeIds, n, preferCats) {
    var ex = {}; (excludeIds || []).forEach(function (i) { ex[String(i)] = 1; });
    var pref = {}; (preferCats || []).forEach(function (c) { pref[c] = 1; });
    var list = products.filter(function (p) { return !ex[String(p.id)] && !(p.stock <= 0 && p.allow_preorder === false); });
    list.sort(function (a, b) { return (pref[a.category] ? 0 : 1) - (pref[b.category] ? 0 : 1) || ((b.stock > 0) - (a.stock > 0)) || a.id - b.id; });
    return list.slice(0, n);
  }
  function cartLines() {
    var out = [];
    for (var k in cart) {
      var p = byId(k);
      if (!p) continue;
      var qty = cart[k];
      var pre = p.allow_preorder === false ? 0 : Math.max(0, qty - p.stock);
      out.push({ p: p, qty: qty, pre: pre, total: p.price_fils * qty });
    }
    return out;
  }
  function cartSubtotal() { return cartLines().reduce(function (s, l) { return s + l.total; }, 0); }

  /* ---------- header / footer / drawer ---------- */
  function mountChrome(active) {
    var base = document.getElementById("chrome-header");
    if (window.DC_CONFIG && DC_CONFIG.bookingEnabled) document.documentElement.setAttribute("data-booking", "on");
    if (base) {
      var links = EVENT
        ? '<li><a href="index.html">Home</a></li><li><a href="index.html#event">Event</a></li><li><a href="index.html#shop">Our Toys</a></li><li data-fc><a href="book.html">Book FC 27</a></li><li><a href="index.html#contact">Contact</a></li>'
        : '<li><a href="index.html">Home</a></li><li><a href="index.html#shop">Shop</a></li><li><a href="track.html">Track Order</a></li><li><a href="index.html#contact">Contact</a></li>';
      var mlinks = EVENT
        ? '<a href="index.html">Home</a><a href="index.html#event">Event</a><a href="index.html#shop">Our Toys</a><a data-fc href="book.html">Book FC 27</a><a href="index.html#contact">Contact</a><a href="' + INSTAGRAM + '" target="_blank" rel="noopener">Instagram</a>'
        : '<a href="index.html">Home</a><a href="index.html#shop">Shop</a><a href="track.html">Track Order</a><a href="index.html#contact">Contact</a><a href="' + INSTAGRAM + '" target="_blank" rel="noopener">Instagram</a>';
      var right = EVENT
        ? '<a class="btn btn--sm" href="' + INSTAGRAM + '" target="_blank" rel="noopener">' + IG_ICON + ' Follow us</a>'
        : '<button class="btn btn--sm cart-btn" id="cartBtn" aria-label="Open cart">Cart <span class="cart-count" id="cartCount" data-n="0">0</span></button>';
      base.outerHTML =
        '<div class="site-header"><header class="nav"><div class="wrap nav__inner">' +
        '<a href="index.html" class="wordmark" aria-label="Detention Club home">DETENTION<span class="dot">•</span>CLUB</a>' +
        '<nav aria-label="Primary"><ul class="nav__links">' + links + '</ul></nav>' +
        '<div class="nav__right">' + right +
        '<button class="hamburger" id="hamburgerBtn" aria-label="Open menu" aria-expanded="false" aria-controls="mobileMenu"><span></span></button></div>' +
        '</div><nav id="mobileMenu" class="wrap" aria-label="Mobile">' + mlinks + '</nav></header></div>';
    }
    var foot = document.getElementById("chrome-footer");
    if (foot) {
      foot.outerHTML =
        '<footer><div class="wrap">' +
        '<p class="foot-statement">SQUISH <span class="hl">•</span> STRETCH <span class="hl">•</span> POP <span class="hl">•</span> PLAY</p>' +
        '<p style="font-family:var(--font-display);font-weight:800;margin-top:var(--space-sm);">DETENTION CLUB</p>' +
        '<div class="foot-meta">' + (EVENT
          ? '<a href="index.html#event">Event</a><a href="index.html#shop">Our toys</a>'
          : '<a href="index.html#shop">Shop</a><a href="track.html">Track your order</a><a href="terms.html">Terms &amp; Privacy</a>') +
        '<a href="' + INSTAGRAM + '" target="_blank" rel="noopener">Instagram @detention_club67</a>' +
        '<a href="mailto:' + EMAIL + '">' + EMAIL + '</a><a href="admin.html">Admin</a>' +
        '<span>' + (EVENT ? 'Quest School · 15 December 2026' : 'Cash on delivery') + '</span></div>' +
        '</div></footer>';
    }
    var hb = document.getElementById("hamburgerBtn"), mm = document.getElementById("mobileMenu");
    if (hb) hb.addEventListener("click", function () { var o = mm.classList.toggle("open"); hb.setAttribute("aria-expanded", o ? "true" : "false"); });
    if (mm) mm.addEventListener("click", function (e) { if (e.target.closest("a")) { mm.classList.remove("open"); if (hb) hb.setAttribute("aria-expanded", "false"); } });
    window.addEventListener("hashchange", function () { if (mm) mm.classList.remove("open"); if (hb) hb.setAttribute("aria-expanded", "false"); });
    if (EVENT) return;   // the cart only exists in store mode

    if (!sb) {
      var bar = document.createElement("div");
      bar.className = "notice";
      bar.style.cssText = "text-align:center;border-radius:0;border-width:0 0 3px 0;margin-inline:calc(-1 * clamp(1rem,4vw,2rem));";
      bar.textContent = "Online ordering is opening soon. You can browse the shop now.";
      document.body.insertBefore(bar, document.body.firstChild);
    }
    var d = document.createElement("div");
    d.innerHTML =
      '<div class="drawer-scrim" id="drawerScrim"></div>' +
      '<aside class="drawer" id="drawer" aria-label="Your cart" aria-hidden="true">' +
      '<div class="drawer__head"><h2>Your cart</h2><button class="icon-btn" id="drawerClose" aria-label="Close cart">×</button></div>' +
      '<div class="drawer__body" id="drawerBody"></div><div class="drawer__foot" id="drawerFoot"></div></aside>';
    document.body.appendChild(d);
    document.getElementById("cartBtn").addEventListener("click", openDrawer);
    document.getElementById("drawerClose").addEventListener("click", closeDrawer);
    document.getElementById("drawerScrim").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeDrawer(); });
    document.getElementById("drawerBody").addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]"); if (!b) return;
      var id = b.getAttribute("data-id"), cur = cart[id] || 0, a = b.getAttribute("data-act");
      if (a === "inc") setQty(id, cur + 1); else if (a === "dec") setQty(id, cur - 1); else if (a === "rm") setQty(id, 0);
    });
    document.getElementById("drawerBody").addEventListener("click", function (e) {
      var a = e.target.closest("[data-sadd]"); if (!a) return;
      addToCart(a.getAttribute("data-sadd"));
    });
    listeners.push(renderDrawer);
    renderDrawer();
    loadProducts().then(renderDrawer);
  }
  function openDrawer() { if (!document.getElementById("drawer")) return; loadProducts().then(renderDrawer); document.getElementById("drawer").classList.add("open"); document.getElementById("drawerScrim").classList.add("open"); document.getElementById("drawer").setAttribute("aria-hidden", "false"); }
  function closeDrawer() { var d = document.getElementById("drawer"); if (!d) return; d.classList.remove("open"); document.getElementById("drawerScrim").classList.remove("open"); d.setAttribute("aria-hidden", "true"); }
  function renderDrawer() {
    var n = cartCount(), c = document.getElementById("cartCount");
    if (c) { c.textContent = n; c.setAttribute("data-n", n); }
    var body = document.getElementById("drawerBody"), foot = document.getElementById("drawerFoot");
    if (!body) return;
    var lines = cartLines();
    var inCart = lines.map(function (l) { return l.p.id; });
    var sugg = suggest(inCart, 4, lines.map(function (l) { return l.p.category; }));
    var suggHtml = sugg.length ? '<div class="sugg"><h3>You may like</h3><div class="sugg__grid">' + sugg.map(function (p) {
      var img = p.image ? '<img src="' + esc(p.image) + '" alt="" loading="lazy">' : '<div class="ph"></div>';
      return '<div class="sugg__item"><a href="product.html?id=' + p.id + '#' + p.id + '">' + img + '</a><a class="sugg__name" href="product.html?id=' + p.id + '#' + p.id + '">' + esc(p.name) + '</a><div class="sugg__row"><span class="price">' + money(p.price_fils) + '</span><button class="card__add" data-sadd="' + p.id + '">Add</button></div></div>';
    }).join("") + '</div></div>' : '';
    if (!lines.length) {
      body.innerHTML = '<p class="muted">Your cart is empty. Pick something fun below or from the shop.</p>' + suggHtml;
      foot.innerHTML = '<a class="btn btn--block" href="index.html#shop">Browse the shop</a>';
      return;
    }
    body.innerHTML = lines.map(function (l) {
      var img = l.p.image ? '<img src="' + esc(l.p.image) + '" alt="">' : '<div class="ph"></div>';
      return '<div class="line">' + img + '<div><b>' + esc(l.p.name) + '</b><span class="price">' + money(l.p.price_fils) + '</span>' +
        '<div class="qty"><button data-act="dec" data-id="' + l.p.id + '" aria-label="Fewer">−</button><span>' + l.qty + '</span><button data-act="inc" data-id="' + l.p.id + '" aria-label="More">+</button></div>' +
        (l.pre ? '<div class="stock-note pre">' + l.pre + ' not available in Bahrain · ships from abroad, +' + PREORDER_DAYS + ' days</div>' : '') + '</div>' +
        '<div style="text-align:right"><span class="price">' + money(l.total) + '</span><br><button class="link-btn" data-act="rm" data-id="' + l.p.id + '">Remove</button></div></div>';
    }).join("") + suggHtml;
    var hasPre = lines.some(function (l) { return l.pre > 0; });
    foot.innerHTML = '<div class="total-row"><span>Items</span><span class="price">' + money(cartSubtotal()) + '</span></div>' +
      '<p class="stock-note">Delivery fee is added at checkout by your block. Pay cash on delivery.</p>' +
      (hasPre ? '<p class="notice blue">Some items are not available in Bahrain. They are shipped from abroad, which delays delivery by ' + PREORDER_DAYS + ' days.</p>' : '') +
      '<a class="btn btn--block" href="checkout.html">Checkout</a>';
  }

  /* ---------- visit counter (anonymous) ---------- */
  function logView() {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
    var id;
    try { id = localStorage.getItem("dc_vid"); if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); localStorage.setItem("dc_vid", id); } } catch (e) { id = "anon-" + Math.random().toString(36).slice(2); }
    var ref = ""; try { ref = document.referrer ? new URL(document.referrer).hostname : ""; } catch (e) {}
    if (ref === location.hostname) ref = "";
    fetch(cfg.supabaseUrl + "/rest/v1/page_views", {
      method: "POST",
      headers: { apikey: cfg.supabaseAnonKey, Authorization: "Bearer " + cfg.supabaseAnonKey, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ visitor_id: id, path: location.pathname, referrer: ref, device: /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "mobile" : "desktop" }),
      keepalive: true
    }).catch(function () {});
  }

  window.DC = {
    MODE: MODE, EVENT: EVENT, INSTAGRAM: INSTAGRAM, IG_ICON: IG_ICON, ABROAD: ABROAD, soldOut: function (p) { return p.stock <= 0 && p.allow_preorder === false; },
    cfg: cfg, sb: sb, EMAIL: EMAIL, PREORDER_DAYS: PREORDER_DAYS, CATS: CATS,
    esc: esc, money: money, moneyFull: moneyFull,
    loadProducts: loadProducts, byId: byId, isLive: function () { return live; }, products: function () { return products; },
    cart: cart, addToCart: addToCart, setQty: setQty, clearCart: clearCart, cartLines: cartLines, cartSubtotal: cartSubtotal, cartCount: cartCount, suggest: suggest,
    openDrawer: openDrawer, mountChrome: mountChrome, onCart: function (f) { listeners.push(f); }, logView: logView
  };
})();
