/* Detention Club admin */
(function () {
  "use strict";
  var cfg = window.DC_CONFIG || {};
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function bd(f) { return (Number(f || 0) / 1000).toFixed(3) + " BD"; }
  function bdShort(f) { var v = Number(f || 0) / 1000; return (v >= 100 ? v.toFixed(0) : v % 1 ? v.toFixed(3).replace(/0+$/, "") : v.toFixed(0)) + " BD"; }
  function toast(m) { var t = $("toast"); t.textContent = m; t.classList.add("is-on"); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove("is-on"); }, 2600); }
  function when(t) { return t ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bahrain" }) : ""; }
  var H3 = 3 * 3600e3;   // Bahrain is UTC+3 all year
  function dayKey(t) { return new Date(new Date(t).getTime() + H3).toISOString().slice(0, 10); }
  function hourOf(t) { return new Date(new Date(t).getTime() + H3).getUTCHours(); }
  function todayKey() { return dayKey(Date.now()); }
  function dayLabel(k) { var d = new Date(k + "T00:00:00Z"); return d.getUTCDate() + " " + d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" }); }
  function pct(a, b) { return b ? Math.round(a / b * 100) + "%" : "–"; }
  function last8(p) { return String(p || "").replace(/[^0-9]/g, "").slice(-8); }
  function wa(phone, text) { var d = String(phone || "").replace(/[^0-9]/g, ""); if (d.length === 8) d = "973" + d; return "https://wa.me/" + d + (text ? "?text=" + encodeURIComponent(text) : ""); }
  function got(o) { return o.paid ? (o.paid_fils || o.amount_fils || 0) : 0; }
  function done(r, msg, then) { if (r.error) { toast(r.error.message); return false; } toast(msg); if (then) then(); return true; }

  var S = {}, items = [], rows = [], ev = [], blocks = [], reviews = [], chats = [], attempts = [], promos = [];
  var range = 30, view = "overview", oSt = "todo";

  /* ---------- sign in ---------- */
  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault(); $("lErr").textContent = ""; $("lBtn").disabled = true;
    var u = $("lUser").value.trim();
    sb.auth.signInWithPassword({ email: u.indexOf("@") > -1 ? u : u.toLowerCase() + "@detentionclub.app", password: $("lPass").value }).then(function (r) {
      $("lBtn").disabled = false;
      if (r.error) { $("lErr").textContent = "Wrong username or password."; return; }
      enter(r.data.session);
    });
  });
  sb.auth.getSession().then(function (r) { if (r.data.session) enter(r.data.session); });
  $("logout").addEventListener("click", function () { sb.auth.signOut().then(function () { location.reload(); }); });
  function enter(s) {
    $("loginView").hidden = true; $("app").hidden = false;
    $("who").textContent = "Signed in as " + String(s.user.email || "").split("@")[0];
    var h = location.hash.slice(1); if (h && document.querySelector('[data-view="' + h + '"]')) go(h);
    loadAll();
    setInterval(function () { if (!document.hidden) loadOrders(); }, 30000);
  }

  /* ---------- navigation ---------- */
  function go(v) {
    view = v; history.replaceState(null, "", "#" + v);
    document.querySelectorAll("[data-view]").forEach(function (s) { s.hidden = s.dataset.view !== v; });
    document.querySelectorAll("#nav .side__a").forEach(function (b) { if (b.dataset.v === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    draw(); window.scrollTo(0, 0);
  }
  $("nav").addEventListener("click", function (e) { var b = e.target.closest("[data-v]"); if (b) go(b.dataset.v); });
  document.addEventListener("click", function (e) { var b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });
  function setRange(d) {
    range = d;
    document.querySelectorAll("#range button, #range2 button").forEach(function (b) { b.setAttribute("aria-pressed", String(+b.dataset.d === d)); });
    draw();
  }
  ["range", "range2"].forEach(function (id) { $(id).addEventListener("click", function (e) { var b = e.target.closest("[data-d]"); if (b) setRange(+b.dataset.d); }); });

  /* ---------- data ---------- */
  function all(make, cap) {   // read past the 1000-row limit
    var out = [], size = 1000;
    function page(from) {
      return make().range(from, from + size - 1).then(function (r) {
        if (r.error) { toast(r.error.message); return out; }
        out = out.concat(r.data || []);
        return (r.data || []).length === size && out.length < (cap || 50000) ? page(from + size) : out;
      });
    }
    return page(0);
  }
  function loadOrders() {
    sb.rpc("po_expire").then(function () {});
    return all(function () { return sb.from("po_orders").select("*").order("created_at", { ascending: false }); }, 20000).then(function (d) { rows = d; draw(); });
  }
  function loadAll() {
    var since = new Date(Date.now() - 91 * 864e5).toISOString();
    Promise.all([
      sb.from("po_settings").select("*").eq("id", 1).single().then(function (r) { S = r.data || {}; }),
      sb.from("po_products").select("*").order("sort").order("id").then(function (r) { items = r.data || []; }),
      sb.from("po_blocks").select("*").order("block").then(function (r) { blocks = r.data || []; }),
      sb.from("po_reviews").select("*").order("created_at", { ascending: false }).limit(1000).then(function (r) { reviews = r.data || []; }),
      sb.from("po_promos").select("*").order("created_at", { ascending: false }).then(function (r) { promos = r.data || []; }),
      sb.from("po_chats").select("*").order("at", { ascending: false }).limit(400).then(function (r) { chats = r.data || []; }),
      sb.from("po_attempts").select("*, po_orders(name, code, amount_fils)").order("at", { ascending: false }).limit(300).then(function (r) { attempts = r.data || []; }),
      all(function () { return sb.from("po_events").select("visitor_id,type,product_id,ref,device,q,at").gte("at", since).order("at", { ascending: false }); }, 60000).then(function (d) { ev = d; }),
      all(function () { return sb.from("po_orders").select("*").order("created_at", { ascending: false }); }, 20000).then(function (d) { rows = d; })
    ]).then(function () { fillForms(); draw(); });
  }
  function pname(id) { var p = items.filter(function (x) { return x.id === +id; })[0]; return p ? p.name : "Item " + id; }

  /* ---------- range helpers ---------- */
  function keysFor(d) {   // day keys, oldest first
    var out = [], t = Date.now();
    for (var i = d - 1; i >= 0; i--) out.push(dayKey(t - i * 864e5));
    return out;
  }
  function inRange(t, d) { return dayKey(t) >= keysFor(d)[0]; }
  function paidIn(d) { return rows.filter(function (o) { return o.paid && inRange(o.paid_at || o.created_at, d); }); }
  function evIn(d) { return ev.filter(function (e) { return inRange(e.at, d); }); }
  function uniq(list) { var u = {}; list.forEach(function (e) { if (e.visitor_id) u[e.visitor_id] = 1; }); return Object.keys(u).length; }

  /* ---------- charts (inline SVG, one series each) ---------- */
  function niceMax(m) { if (m <= 0) return 4; var p = Math.pow(10, Math.floor(Math.log10(m))), s = [1, 2, 2.5, 5, 10]; for (var i = 0; i < s.length; i++) if (m / (s[i] * p) <= 4) return s[i] * p * 4; return 40 * p; }
  function frame(el, labels, values, fmt) {
    var W = 480, Hh = 210, L = 40, R = 8, T = 12, B = 26, max = niceMax(Math.max.apply(null, values.concat([0]))), iw = W - L - R, ih = Hh - T - B;
    var g = "";
    for (var k = 0; k <= 4; k++) { var y = T + ih - ih * k / 4; g += '<line class="gl" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/><text class="ax" x="' + (L - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + esc(fmt.axis(max * k / 4)) + "</text>"; }
    var every = Math.ceil(labels.length / 8);
    labels.forEach(function (l, i) { if (i % every === 0 || i === labels.length - 1 && labels.length < 9) g += '<text class="ax" x="' + (L + iw * (i + 0.5) / labels.length) + '" y="' + (Hh - 6) + '" text-anchor="middle">' + esc(l) + "</text>"; });
    return { W: W, H: Hh, L: L, T: T, iw: iw, ih: ih, max: max, grid: g };
  }
  function table(labels, values, fmt, head) {
    return '<details class="tv"><summary>Show as table</summary><table class="tbl-mini"><tr><th>' + esc(head[0]) + "</th><th>" + esc(head[1]) + "</th></tr>" +
      labels.map(function (l, i) { return "<tr><td>" + esc(l) + "</td><td>" + esc(fmt.tip(values[i])) + "</td></tr>"; }).join("") + "</table></details>";
  }
  function tipAt(el, x, y, f, html) { var t = el.querySelector(".tip"); t.hidden = false; t.style.left = (x / f.W * 100) + "%"; t.style.top = (y / f.H * 100) + "%"; t.innerHTML = html; }
  function barChart(el, labels, values, fmt, head) {
    var f = frame(el, labels, values, fmt), bw = f.iw / labels.length, gap = Math.min(6, Math.max(2, bw * 0.25)), base = f.T + f.ih, b = "", hit = "";
    values.forEach(function (v, i) {
      var h = f.ih * v / f.max, x = f.L + i * bw + gap / 2, w = bw - gap, y = base - h, r = Math.min(4, w / 2, h);
      if (h > 0) b += '<path class="cbar" data-i="' + i + '" d="M' + x + "," + base + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y + "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + base + 'Z"/>';
      hit += '<rect data-i="' + i + '" x="' + (f.L + i * bw) + '" y="' + f.T + '" width="' + bw + '" height="' + f.ih + '" fill="transparent"/>';
    });
    el.innerHTML = '<svg viewBox="0 0 ' + f.W + " " + f.H + '" role="img" aria-label="' + esc(head[1] + " by " + head[0]) + '">' + f.grid + b + hit + '</svg><div class="tip" hidden></div>' + table(labels, values, fmt, head);
    var svg = el.querySelector("svg");
    svg.addEventListener("mouseover", function (e) {
      var i = e.target.getAttribute("data-i"); if (i == null) return; i = +i;
      svg.querySelectorAll(".cbar").forEach(function (p) { p.classList.toggle("is-on", +p.dataset.i === i); });
      tipAt(el, f.L + (i + 0.5) * bw, base - f.ih * values[i] / f.max, f, esc(labels[i]) + "<br><b>" + esc(fmt.tip(values[i])) + "</b>");
    });
    svg.addEventListener("mouseleave", function () { el.querySelector(".tip").hidden = true; svg.querySelectorAll(".cbar").forEach(function (p) { p.classList.remove("is-on"); }); });
  }
  function lineChart(el, labels, values, fmt, head) {
    var f = frame(el, labels, values, fmt), base = f.T + f.ih, pts = values.map(function (v, i) { return [f.L + f.iw * (i + 0.5) / labels.length, base - f.ih * v / f.max]; });
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1); }).join("");
    var area = d + "L" + pts[pts.length - 1][0] + "," + base + "L" + pts[0][0] + "," + base + "Z";
    el.innerHTML = '<svg viewBox="0 0 ' + f.W + " " + f.H + '" role="img" aria-label="' + esc(head[1] + " by " + head[0]) + '">' + f.grid + '<path class="ar" d="' + area + '"/><path class="ln" d="' + d + '"/>' +
      '<line class="xh" y1="' + f.T + '" y2="' + base + '" visibility="hidden"/><circle class="dot" r="5" visibility="hidden"/><rect x="' + f.L + '" y="' + f.T + '" width="' + f.iw + '" height="' + f.ih + '" fill="transparent"/></svg><div class="tip" hidden></div>' + table(labels, values, fmt, head);
    var svg = el.querySelector("svg"), xh = svg.querySelector(".xh"), dot = svg.querySelector(".dot");
    svg.addEventListener("mousemove", function (e) {
      var r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * f.W, i = Math.max(0, Math.min(labels.length - 1, Math.floor((x - f.L) / f.iw * labels.length)));
      xh.setAttribute("x1", pts[i][0]); xh.setAttribute("x2", pts[i][0]); xh.setAttribute("visibility", "visible");
      dot.setAttribute("cx", pts[i][0]); dot.setAttribute("cy", pts[i][1]); dot.setAttribute("visibility", "visible");
      tipAt(el, pts[i][0], pts[i][1], f, esc(labels[i]) + "<br><b>" + esc(fmt.tip(values[i])) + "</b>");
    });
    svg.addEventListener("mouseleave", function () { el.querySelector(".tip").hidden = true; xh.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); });
  }
  function hbars(el, list, empty, accent) {
    if (!list.length) { el.innerHTML = '<p class="muted" style="margin:0;font-size:var(--text-sm)">' + esc(empty) + "</p>"; return; }
    var max = Math.max.apply(null, list.map(function (x) { return x.v; })) || 1;
    el.innerHTML = list.map(function (x) {
      return '<div class="hb' + (accent ? " hb--accent" : "") + '"><span class="hb__t">' + esc(x.t) + '</span><span class="hb__v">' + esc(x.label != null ? x.label : x.v) + '</span><div class="hb__track"><div class="hb__fill" style="width:' + Math.max(1, x.v / max * 100) + '%"></div></div></div>';
    }).join("");
  }
  var nFmt = { axis: function (v) { return Math.round(v * 10) / 10; }, tip: function (v) { return v + (v === 1 ? " visitor" : " visitors"); } };
  var mFmt = { axis: function (v) { return v ? (v / 1000).toFixed(v < 4000 ? 1 : 0) : "0"; }, tip: function (v) { return bd(v); } };
  function series(d, list, tkey, valFn) {
    if (d === 1) {
      var hrs = []; for (var h = 0; h < 24; h++) hrs.push([]);
      list.forEach(function (x) { hrs[hourOf(x[tkey])].push(x); });
      return { labels: hrs.map(function (_, h) { return (h < 10 ? "0" : "") + h + ":00"; }), values: hrs.map(valFn) };
    }
    var keys = keysFor(d), by = {}; keys.forEach(function (k) { by[k] = []; });
    list.forEach(function (x) { var k = dayKey(x[tkey]); if (by[k]) by[k].push(x); });
    return { labels: keys.map(dayLabel), values: keys.map(function (k) { return valFn(by[k]); }) };
  }

  /* ---------- draw ---------- */
  var STATUS = { pending_payment: ["Waiting payment", ""], paid: ["To deliver", "pill--paid"], out_for_delivery: ["On the way", "pill--out"], delivered: ["Delivered", "pill--delivered"], cancelled: ["Cancelled", "pill--bad"], expired: ["Not paid", "pill--bad"], cash_due: ["Cash · to deliver", "pill--paid"] };
  function cashDue(o) { return o.pay_method === "cash" && !o.paid && o.status === "pending_payment"; }
  function toDo(o) { return o.status === "paid" || cashDue(o); }
  function stOf(o) { return cashDue(o) ? "cash_due" : o.status; }
  function pill(s) { var x = STATUS[s] || [s, ""]; return '<span class="pill ' + x[1] + '">' + esc(x[0]) + "</span>"; }
  function itemsText(o) { return (o.items || []).map(function (l) { return l.qty + "× " + l.name + (l.free ? " (gift)" : ""); }).join(", "); }
  function draw() {
    var todo = rows.filter(toDo).length;
    $("nNew").hidden = !todo; $("nNew").textContent = todo;
    ({ overview: drawOverview, orders: drawOrders, customers: drawCustomers, payments: drawPayments, products: drawProducts, delivery: drawDelivery, promos: drawPromos, reviews: drawReviews, analytics: drawAnalytics, chats: drawChats, settings: function () {} })[view]();
  }

  function kpi(label, value, sub) { return '<div class="kpi"><span>' + esc(label) + "</span><b>" + esc(value) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>"; }
  function drawOverview() {
    var d = range, paid = paidIn(d), money = paid.reduce(function (a, o) { return a + got(o); }, 0), fees = paid.reduce(function (a, o) { return a + (o.delivery_fils || 0); }, 0);
    var evs = evIn(d), vis = uniq(evs.filter(function (e) { return e.type === "view"; })), today = uniq(ev.filter(function (e) { return e.type === "view" && dayKey(e.at) === todayKey(); }));
    var lbl = d === 1 ? "today" : "last " + d + " days";
    $("kpis").innerHTML = kpi("Sales", bd(money), lbl) + kpi("Paid orders", paid.length, lbl) + kpi("Average order", paid.length ? bd(money / paid.length) : "–", "including delivery") +
      kpi("Delivery fees", bd(fees), "collected " + lbl) + kpi("Visitors", vis, today + " today") + kpi("Conversion", pct(paid.length, vis), "visitors who paid");
    drawCarts(d);
    var todo = rows.filter(toDo), wait = rows.filter(function (o) { return o.status === "pending_payment" && !cashDue(o); });
    $("todo").hidden = !todo.length && !wait.length;
    $("todo").innerHTML = (todo.length ? "<b>" + todo.length + " " + (todo.length === 1 ? "order is" : "orders are") + " waiting to be delivered.</b> " : "") + (wait.length ? wait.length + " waiting for payment. " : "") + '<button class="link" data-go="orders">Open orders</button>';
    var vs = series(d, evs.filter(function (e) { return e.type === "view"; }), "at", function (l) { return uniq(l); });
    barChart($("cVis"), vs.labels, vs.values, nFmt, [d === 1 ? "Hour" : "Day", "Visitors"]);
    $("visSum").textContent = vis + " unique";
    var rs = series(d, paid.map(function (o) { return { t: o.paid_at || o.created_at, v: got(o) }; }), "t", function (l) { return l.reduce(function (a, x) { return a + x.v; }, 0); });
    lineChart($("cRev"), rs.labels, rs.values, mFmt, [d === 1 ? "Hour" : "Day", "Sales"]);
    $("revSum").textContent = bd(money);
    var q = {}; paid.forEach(function (o) { (o.items || []).forEach(function (l) { if (!l.free) q[l.name] = (q[l.name] || 0) + l.qty; }); });
    hbars($("topProd"), Object.keys(q).sort(function (a, b) { return q[b] - q[a]; }).slice(0, 8).map(function (k) { return { t: k, v: q[k] }; }), "No paid orders in this period yet.");
    var st = function (t) { return uniq(evs.filter(function (e) { return e.type === t; })); };
    var fl = [["Visited the shop", st("view")], ["Opened a product", st("product")], ["Added to cart", st("add")], ["Started checkout", st("checkout")], ["Paid", st("order")]];
    hbars($("funnel"), fl[0][1] ? fl.map(function (x) { return { t: x[0], v: x[1], label: x[1] + " · " + pct(x[1], fl[0][1]) }; }) : [], "No visitors recorded in this period yet.", true);
    var bl = {}; paid.forEach(function (o) { if (o.block) bl[o.block] = (bl[o.block] || 0) + 1; });
    hbars($("byBlock"), Object.keys(bl).sort(function (a, b) { return bl[b] - bl[a]; }).slice(0, 8).map(function (k) { var b = blocks.filter(function (x) { return x.block === +k; })[0]; return { t: "Block " + k + (b && b.area ? " · " + b.area : ""), v: bl[k] }; }), "No delivery orders in this period yet.");
    var lt = rows.slice(0, 6);
    $("latest").innerHTML = lt.length ? '<table class="tbl">' + lt.map(function (o) { return '<tr class="is-click" data-o="' + o.id + '"><td><b>' + esc(o.name) + '</b><br><span class="muted mono" style="font-size:var(--text-xs)">' + esc(o.code) + '</span></td><td>' + pill(stOf(o)) + '</td><td class="r">' + bd(o.amount_fils) + "</td></tr>"; }).join("") + "</table>" : '<p class="muted" style="margin:0">No orders yet.</p>';
  }

  /* ---------- carts not ordered: visitors whose last "add to cart" came after their last paid order ---------- */
  function openCarts(d) {
    var by = {};
    ev.slice().reverse().forEach(function (e) {   // oldest first
      if (!e.visitor_id) return;
      var v = by[e.visitor_id] || (by[e.visitor_id] = { adds: {}, last: null, lastAdd: null, checkout: false, device: e.device });
      v.last = e.at; if (e.device) v.device = e.device;
      if (e.type === "add") { v.lastAdd = e.at; if (e.product_id) v.adds[e.product_id] = (v.adds[e.product_id] || 0) + 1; }
      else if (e.type === "checkout" && v.lastAdd) v.checkout = true;
      else if (e.type === "order") { v.adds = {}; v.lastAdd = null; v.checkout = false; }   // they ordered: cart starts again
    });
    return Object.keys(by).map(function (k) { return by[k]; }).filter(function (v) { return v.lastAdd && inRange(v.lastAdd, d); })
      .sort(function (a, b) { return a.last < b.last ? 1 : -1; });
  }
  function agoText(t) {
    var m = Math.round((Date.now() - new Date(t)) / 6e4);
    return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago";
  }
  function drawCarts(d) {
    var list = openCarts(d), now = list.filter(function (v) { return Date.now() - new Date(v.last) < 864e5; }).length;
    $("cartSum").textContent = list.length + (list.length === 1 ? " person" : " people") + " · " + now + " in the last 24 h";
    $("carts").innerHTML = list.length ? '<table class="tbl"><thead><tr><th>Toys added</th><th>Got to checkout</th><th>Phone or computer</th><th class="r">Last seen</th></tr></thead><tbody>' + list.slice(0, 40).map(function (v) {
      return "<tr><td>" + esc(Object.keys(v.adds).map(function (id) { return pname(id) + (v.adds[id] > 1 ? " ×" + v.adds[id] : ""); }).join(", ") || "Toys") + "</td><td>" + (v.checkout ? "Yes" : "No") + "</td><td>" + (v.device === "mobile" ? "Phone" : v.device === "desktop" ? "Computer" : "–") +
        '</td><td class="r" title="' + esc(when(v.last)) + '">' + esc(agoText(v.last)) + "</td></tr>";
    }).join("") + "</tbody></table>" : '<p class="muted" style="margin:0">Nobody has left toys in their cart in this period.</p>';
  }

  /* ---------- orders ---------- */
  function filtered() {
    var q = $("oQ").value.trim().toLowerCase();
    return rows.filter(function (o) {
      if (oSt === "todo" && !toDo(o)) return false;
      if (oSt === "closed" && !(o.status === "cancelled" || o.status === "expired")) return false;
      if (["out_for_delivery", "delivered", "pending_payment"].indexOf(oSt) > -1 && (o.status !== oSt || (oSt === "pending_payment" && cashDue(o)))) return false;
      return !q || [o.name, o.phone, o.code, o.block, o.area, o.road].join(" ").toLowerCase().indexOf(q) > -1;
    });
  }
  function drawOrders() {
    var list = filtered();
    if (oSt === "todo" && list.length) {
      var need = {}; list.forEach(function (o) { (o.items || []).forEach(function (l) { need[l.name] = (need[l.name] || 0) + l.qty; }); });
      $("pack").hidden = false; $("pack").innerHTML = "<b>To pack:</b> " + Object.keys(need).sort(function (a, b) { return need[b] - need[a]; }).map(function (k) { return esc(need[k] + " × " + k); }).join(" · ");
    } else $("pack").hidden = true;
    $("oList").innerHTML = list.length ? list.slice(0, 500).map(function (o) {
      return '<tr class="is-click" data-o="' + o.id + '"><td><span class="mono" style="font-size:var(--text-xs)">' + esc(o.code) + "</span></td><td><b>" + esc(o.name) + '</b><br><span class="muted">' + esc(o.phone || "") + "</span></td><td>" + esc(o.block || "–") + (o.area ? '<br><span class="muted">' + esc(o.area) + "</span>" : "") +
        '</td><td style="max-width:260px">' + esc(itemsText(o)) + '</td><td class="r">' + (o.block ? (o.delivery_fils ? bd(o.delivery_fils) : "Free") : "–") + '</td><td class="r"><b>' + bd(o.amount_fils) + "</b></td><td>" + pill(stOf(o)) + '</td><td style="white-space:nowrap">' + when(o.created_at) + "</td></tr>";
    }).join("") : '<tr><td colspan="8" class="muted" style="text-align:center;padding:40px">No orders here.</td></tr>';
  }
  $("oSt").addEventListener("click", function (e) { var b = e.target.closest("[data-s]"); if (!b) return; oSt = b.dataset.s; this.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); drawOrders(); });
  $("oQ").addEventListener("input", drawOrders);
  $("csv").addEventListener("click", function () {
    var head = ["code", "status", "placed", "paid_at", "name", "phone", "area", "block", "road", "house", "flat", "note", "items", "promo", "discount_bd", "delivery_bd", "total_bd"];
    var lines = [head.join(",")].concat(filtered().map(function (o) {
      return [o.code, o.status, o.created_at, o.paid_at, o.name, o.phone, o.area, o.block, o.road, o.house, o.flat, o.address_note, itemsText(o), o.promo_code, (o.discount_fils || 0) / 1000, (o.delivery_fils || 0) / 1000, o.amount_fils / 1000]
        .map(function (v) { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",");
    }));
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" })); a.download = "detention-club-orders-" + todayKey() + ".csv"; a.click();
  });

  /* ---------- drawer ---------- */
  var lastFocus = null;
  function openDrawer(title, html) {
    lastFocus = document.activeElement; $("drT").textContent = title; $("drB").innerHTML = html;
    $("scrim").hidden = false; requestAnimationFrame(function () { $("scrim").classList.add("is-open"); $("drawer").classList.add("is-open"); });
    $("drawer").setAttribute("tabindex", "-1"); $("drawer").focus();
  }
  function closeDrawer() { $("scrim").classList.remove("is-open"); $("drawer").classList.remove("is-open"); setTimeout(function () { $("scrim").hidden = true; }, 250); if (lastFocus) lastFocus.focus(); }
  $("scrim").hidden = true;
  $("drX").addEventListener("click", closeDrawer); $("scrim").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $("drawer").classList.contains("is-open")) closeDrawer(); });

  function orderById(id) { return rows.filter(function (o) { return o.id === id; })[0]; }
  document.addEventListener("click", function (e) { var r = e.target.closest("[data-o]"); if (r && !e.target.closest("a,button")) openOrder(r.dataset.o); });
  function openOrder(id) {
    var o = orderById(id); if (!o) return;
    var gifts = (o.items || []).filter(function (l) { return l.free; }).reduce(function (a, l) { return a + l.price_fils * l.qty; }, 0);
    var first = String(o.name || "").split(" ")[0];
    var acts = [];
    var cash = o.pay_method === "cash" && !o.paid;
    var flow = !!o.email, open = cashDue(o) || o.status === "paid";
    if (flow && open && !(o.pickup && o.ready_at)) acts.push('<button class="btn btn--sm" data-flow="ready">' + (o.pickup ? "Ready to collect · email customer" : "Ready · book driver + email customer") + "</button>");
    if (flow && (o.status === "out_for_delivery" || (o.pickup && o.ready_at && open))) acts.push('<button class="btn btn--sm" data-flow="delivered">' + (o.pickup ? "Collected" : "Delivered") + (cash ? " · cash received" : "") + " · send thank-you</button>");
    if (!flow && cashDue(o)) acts.push('<button class="btn btn--sm" data-act="out">Mark as on the way</button>', '<button class="btn btn--ghost btn--sm" data-act="delivered">Cash received · Delivered</button>');
    if (!flow && o.status === "paid") acts.push('<button class="btn btn--sm" data-act="out">Mark as on the way</button>', '<button class="btn btn--ghost btn--sm" data-act="delivered">Mark as delivered</button>');
    if (!flow && o.status === "out_for_delivery") acts.push('<button class="btn btn--sm" data-act="delivered">' + (cash ? "Cash received · Delivered" : "Mark as delivered") + "</button>");
    if (o.status === "out_for_delivery") acts.push('<button class="btn btn--ghost btn--sm" data-act="back">Back to To deliver</button>');
    if (o.status === "delivered") acts.push('<button class="btn btn--ghost btn--sm" data-act="back">Back to To deliver</button>');
    if (o.status === "pending_payment") acts.push('<button class="btn btn--ghost btn--sm" data-act="cancel">Cancel order</button>');
    if (!o.paid) acts.push('<button class="btn btn--ghost btn--sm" data-act="delete" style="color:var(--color-bad)">Delete</button>');
    openDrawer("Order " + o.code,
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' + pill(stOf(o)) + '<span class="muted" style="font-size:var(--text-sm)">Placed ' + esc(when(o.created_at)) + (o.paid_at ? " · Paid " + esc(when(o.paid_at)) : "") + " · " + (o.pay_method === "cash" ? "<b>Cash on delivery</b>" + (o.paid ? "" : ": collect " + bd(o.amount_fils)) : "Benefit") + "</span></div>" +
      '<div class="dr__acts">' + acts.join("") + "</div>" +
      "<h3 style=\"font-size:var(--text-md)\">Customer</h3><dl><dt>Name</dt><dd>" + esc(o.name) + "</dd><dt>Phone</dt><dd>" + esc(o.phone || "–") + (o.phone ? ' · <a class="link" target="_blank" rel="noopener" href="' + wa(o.phone, "Hi " + first + ", this is Detention Club about your order " + o.code + ".") + '">WhatsApp</a> · <a class="link" href="tel:' + esc(o.phone) + '">Call</a>' : "") + "</dd>" +
      (o.email ? '<dt>Email</dt><dd><a class="link" href="mailto:' + esc(o.email) + '">' + esc(o.email) + "</a>" + '<br><span class="muted" style="font-size:var(--text-xs)">Sent: ' + ([o.mail_confirm_at && "confirmation", o.mail_out_at && (o.pickup ? "ready to collect" : "on the way"), o.mail_thanks_at && "thank-you"].filter(Boolean).join(", ") || "nothing yet") + (o.parcel_id ? " · Parcel " + esc(o.parcel_id) : "") + "</span></dd>" : "") + (o.subject ? "<dt>Teaches</dt><dd>" + esc(o.subject) + "</dd>" : "") + (o.class_year ? "<dt>Class</dt><dd>" + esc(o.class_year) + "</dd>" : "") + "</dl>" +
      (o.block ? "<h3 style=\"font-size:var(--text-md)\">Deliver to</h3><dl>" + (o.area ? "<dt>Area</dt><dd>" + esc(o.area) + "</dd>" : "") + "<dt>Block</dt><dd>" + esc(o.block) + "</dd><dt>Road</dt><dd>" + esc(o.road || "–") + "</dd><dt>House</dt><dd>" + esc(o.house || "–") + "</dd>" +
        (o.flat ? "<dt>Flat</dt><dd>" + esc(o.flat) + "</dd>" : "") + (o.address_note ? "<dt>Note</dt><dd>" + esc(o.address_note) + "</dd>" : "") + '</dl><a class="link" style="font-size:var(--text-sm)" target="_blank" rel="noopener" href="https://www.google.com/maps/search/' + encodeURIComponent("Block " + o.block + " Road " + (o.road || "") + " Bahrain") + '">Find block on Google Maps</a>' : o.pickup ? '<p class="note"><b>Friend pickup</b> (code used): no delivery, they collect it from you.' + (o.ready_at ? " Marked ready " + esc(when(o.ready_at)) + "." : "") + "</p>" : '<p class="note">Old pick-up order (no address).</p>') +
      "<h3 style=\"font-size:var(--text-md)\">Items</h3><div class=\"sum\" style=\"border-top:0;padding-top:0\">" + (o.items || []).map(function (l) { return "<div><span>" + esc(l.qty + " × " + l.name) + (l.free ? " (gift)" : "") + "</span><span>" + (l.free ? "Free" : bd(l.price_fils * l.qty)) + "</span></div>"; }).join("") +
      (o.discount_fils ? '<div class="sum__save"><span>Promo ' + esc(o.promo_code || "") + "</span><span>−" + bd(o.discount_fils - gifts) + "</span></div>" : "") + (o.block ? "<div><span>Delivery</span><span>" + (o.delivery_fils ? bd(o.delivery_fils) : "Free") + "</span></div>" : "") +
      '<div class="sum__total"><span>Total</span><span>' + bd(o.amount_fils) + "</span></div></div>" +
      (o.paid ? "<h3 style=\"font-size:var(--text-md)\">Payment</h3><dl><dt>Received</dt><dd>" + bd(o.paid_fils || o.amount_fils) + "</dd>" + (o.payment_ref ? "<dt>Benefit ref</dt><dd class=\"mono\">" + esc(o.payment_ref) + "</dd>" : "") + "</dl>" +
        (o.screenshot_path ? '<button class="btn btn--ghost btn--sm" data-shot="' + esc(o.screenshot_path) + '" style="justify-self:start">View payment screenshot</button>' : "") : ""));
    $("drB").dataset.order = o.id;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-flow]"); if (!b) return;
    var o = orderById($("drB").dataset.order); if (!o || b.disabled) return;
    var what = b.dataset.flow === "ready" ? (o.pickup ? "Mark " + o.code + " ready to collect and email the customer?" : "Is " + o.code + " packed? This books the driver, shows 'On the way' on tracking and emails the customer.") : "Mark " + o.code + " as " + (o.pickup ? "collected" : "delivered") + (o.pay_method === "cash" && !o.paid ? ", cash " + bd(o.amount_fils) + " received," : "") + " and send the thank-you email?";
    if (!confirm(what)) return;
    b.disabled = true; var t = b.textContent; b.textContent = "Working…";
    sb.functions.invoke("order-flow", { body: { action: b.dataset.flow, code: o.code } }).then(function (r) {
      var d = r.data || {}, err = r.error && (d.error || r.error.message);
      if (r.error && r.error.context && r.error.context.json) return r.error.context.json().then(function (j) { b.disabled = false; b.textContent = t; toast(j.error || "Something went wrong"); });
      if (err) { b.disabled = false; b.textContent = t; toast(err); return; }
      var p = d.parcel || {};
      toast(b.dataset.flow === "ready" ? (p.id ? "Driver booked" + (p.mode === "test" ? " (test mode)" : "") + ", customer emailed" : p.skipped ? "Customer emailed. Book the driver yourself (Parcel not set up)" : "Customer emailed") : "Done, thank-you email sent");
      closeDrawer(); loadOrders();
    });
  });
  function upd(id, patch, msg) { return sb.from("po_orders").update(patch).eq("id", id).then(function (r) { if (done(r, msg)) { closeDrawer(); loadOrders(); } }); }
  $("drB").addEventListener("click", function (e) {
    var s = e.target.closest("[data-shot]");
    if (s) return sb.storage.from("fc-payments").createSignedUrl(s.dataset.shot, 300).then(function (r) { if (r.data) window.open(r.data.signedUrl, "_blank"); else toast("Screenshot not found"); });
    var b = e.target.closest("[data-act]"); if (!b) return; var id = $("drB").dataset.order, now = new Date().toISOString();
    if (b.dataset.act === "out") upd(id, { status: "out_for_delivery", out_at: now }, "Marked as on the way");
    var ord = orderById(id) || {}, cashUnpaid = ord.pay_method === "cash" && !ord.paid;
    if (b.dataset.act === "delivered") upd(id, cashUnpaid ? { status: "delivered", delivered_at: now, paid: true, paid_at: now, paid_fils: ord.amount_fils } : { status: "delivered", delivered_at: now }, cashUnpaid ? "Cash received, marked as delivered" : "Marked as delivered");
    if (b.dataset.act === "back") upd(id, { status: cashUnpaid ? "pending_payment" : "paid", out_at: null, delivered_at: null }, "Moved back to To deliver");
    if (b.dataset.act === "cancel" && confirm("Cancel this order? Only do this if the customer did not pay or does not want it.")) upd(id, { status: "cancelled", hold_expires_at: null }, "Order cancelled");
    if (b.dataset.act === "delete" && confirm("Delete this unpaid order for good? This can't be undone.")) sb.from("po_orders").delete().eq("id", id).then(function (r) { if (done(r, "Order deleted")) { closeDrawer(); loadOrders(); } });
  });

  /* ---------- customers ---------- */
  function drawCustomers() {
    var g = {}, q = $("cQ").value.trim().toLowerCase();
    rows.filter(function (o) { return o.paid; }).forEach(function (o) {
      var k = last8(o.phone) || o.name; var c = g[k] || (g[k] = { name: o.name, phone: o.phone, block: o.block, n: 0, spent: 0, last: o.created_at });
      c.n++; c.spent += got(o); if (o.created_at >= c.last) { c.last = o.created_at; c.name = o.name; c.block = o.block || c.block; }
    });
    var list = Object.keys(g).map(function (k) { return g[k]; }).filter(function (c) { return !q || (c.name + " " + c.phone + " " + c.block).toLowerCase().indexOf(q) > -1; }).sort(function (a, b) { return b.spent - a.spent; });
    $("cList").innerHTML = list.length ? list.map(function (c) {
      return "<tr><td><b>" + esc(c.name) + "</b>" + (c.n > 1 ? ' <span class="pill pill--delivered">Returning</span>' : "") + "</td><td>" + esc(c.phone || "–") + "</td><td>" + esc(c.block || "–") + '</td><td class="r">' + c.n + '</td><td class="r"><b>' + bd(c.spent) + "</b></td><td>" + esc(when(c.last)) + "</td><td>" + (c.phone ? '<a class="link" target="_blank" rel="noopener" href="' + wa(c.phone) + '">WhatsApp</a>' : "") + "</td></tr>";
    }).join("") : '<tr><td colspan="7" class="muted" style="text-align:center;padding:40px">No paying customers yet.</td></tr>';
  }
  $("cQ").addEventListener("input", drawCustomers);

  /* ---------- payments ---------- */
  function drawPayments() {
    var pass = attempts.filter(function (a) { return a.passed; }).length;
    $("payK").innerHTML = kpi("Screenshots checked", attempts.length) + kpi("Approved", pass) + kpi("Rejected", attempts.length - pass) + kpi("Approval rate", pct(pass, attempts.length));
    $("payList").innerHTML = attempts.length ? attempts.map(function (a) {
      var o = a.po_orders || {}, x = a.extraction || {};
      var read = ["amount", "amount_bhd", "amount_fils", "date", "time", "reference", "ref", "to_iban", "iban", "beneficiary"].filter(function (k) { return x[k] != null && x[k] !== ""; }).map(function (k) { return k + ": " + x[k]; }).join(" · ");
      return "<tr><td style=\"white-space:nowrap\">" + esc(when(a.at)) + "</td><td><b>" + esc(o.name || "–") + '</b><br><span class="mono muted" style="font-size:var(--text-xs)">' + esc(o.code || "") + "</span> " + (o.amount_fils ? bd(o.amount_fils) : "") + "</td><td>" +
        (a.passed ? '<span class="pill pill--delivered">Approved</span>' : '<span class="pill pill--bad">Rejected</span><br><span class="muted" style="font-size:var(--text-xs)">' + esc((a.reasons || []).join("; ")) + "</span>") +
        '</td><td style="font-size:var(--text-xs);max-width:320px">' + esc(read || (a.ai_called ? "" : "Not sent to AI")) + "</td><td>" + (a.screenshot_path ? '<button class="link" data-shot="' + esc(a.screenshot_path) + '">Screenshot</button>' : "") + "</td></tr>";
    }).join("") : '<tr><td colspan="5" class="muted" style="text-align:center;padding:40px">No payments checked yet.</td></tr>';
  }
  $("payList").addEventListener("click", function (e) { var s = e.target.closest("[data-shot]"); if (s) sb.storage.from("fc-payments").createSignedUrl(s.dataset.shot, 300).then(function (r) { if (r.data) window.open(r.data.signedUrl, "_blank"); else toast("Screenshot not found"); }); });

  /* ---------- products ---------- */
  var CATS = { squish: "Squishies", fidget: "Fidgets & desk", fun: "Fun & party" };
  function soldOf(id) { var n = 0; rows.forEach(function (o) { if (o.paid) (o.items || []).forEach(function (l) { if (l.id === id && !l.free) n += l.qty; }); }); return n; }
  function drawProducts() {
    var live = items.filter(function (p) { return p.active && p.stock != null; }), pcs = live.reduce(function (a, p) { return a + Math.max(0, p.stock); }, 0),
        worth = live.reduce(function (a, p) { return a + Math.max(0, p.stock) * p.price_fils; }, 0), unc = items.filter(function (p) { return p.active && p.stock == null; });
    if ($("pSum")) $("pSum").innerHTML = "<b>" + pcs + " pieces in stock</b>, worth <b>" + bd(worth) + "</b> at today's shop prices." + (unc.length ? ' <span class="muted">Not counted: ' + unc.map(function (p) { return esc(p.name); }).join(", ") + ".</span>" : "");
    var views = {}; evIn(30).forEach(function (e) { if (e.type === "product" && e.product_id) views[e.product_id] = (views[e.product_id] || 0) + 1; });
    $("pList").innerHTML = items.map(function (p) {
      var rv = reviews.filter(function (r) { return r.product_id === p.id && r.approved; }), avg = rv.length ? (rv.reduce(function (a, r) { return a + r.rating; }, 0) / rv.length).toFixed(1) : null;
      return '<tr class="is-click" data-p="' + p.id + '"><td><div style="display:flex;gap:10px;align-items:center"><img src="' + esc(p.image || "") + '" alt="" style="width:40px;height:40px;object-fit:contain;border:var(--rule);border-radius:var(--radius-sm);background:var(--color-paper)"><span><b>' + esc(p.name) + "</b>" + (p.featured ? ' <span class="pill">Best seller</span>' : "") + "</span></div></td><td>" + esc(CATS[p.category] || p.category || "–") +
        '</td><td class="r">' + bd(p.price_fils) + '</td><td class="r">' + (p.stock == null ? '<span class="muted">Not counted</span>' : p.stock === 0 ? '<span style="color:var(--color-bad);font-weight:650">Out of stock</span>' : p.stock) +
        ((p.variants || []).length ? '<br><span class="muted" style="font-size:var(--text-xs)">' + p.variants.map(function (o) { return esc(o.name) + " " + (o.stock == null ? "–" : o.stock); }).join(" · ") + "</span>" : "") + '</td><td class="r">' + soldOf(p.id) + '</td><td class="r">' + (views[p.id] || 0) +
        "</td><td>" + (avg ? "★ " + avg + " (" + rv.length + ")" : '<span class="muted">–</span>') + "</td><td>" + (p.active ? "Yes" : '<span class="muted">Hidden</span>') + "</td></tr>";
    }).join("");
  }
  $("pList").addEventListener("click", function (e) { var r = e.target.closest("[data-p]"); if (r) openProduct(+r.dataset.p); });
  $("pNew").addEventListener("click", function () { openProduct(null); });
  function openProduct(id) {
    var p = id == null ? { id: null, name: "", price_fils: 1000, category: "squish", active: true, featured: false, sort: items.length + 1 } : items.filter(function (x) { return x.id === id; })[0];
    var v = function (k) { return esc(p[k] == null ? "" : p[k]); };
    openDrawer(id == null ? "New product" : p.name,
      '<form id="pf" class="formgrid">' +
      '<label class="field full">Name<input name="name" required maxlength="80" value="' + v("name") + '"></label>' +
      '<label class="field">Price (BD)<input name="price" type="number" min="0" step="0.1" required value="' + (p.price_fils / 1000) + '"></label>' +
      '<label class="field">Stock <small>empty = not counted. With options, it is the total of the options.</small><input name="stock" type="number" min="0" step="1" value="' + v("stock") + '"></label>' +
      '<label class="field">Options<select name="vlabel"><option value="">None</option>' + ["Colour", "Size"].map(function (k) { return '<option' + (p.variant_label === k ? " selected" : "") + ">" + k + "</option>"; }).join("") + "</select></label>" +
      '<label class="field full">Option list <small>one per line, name: how many. e.g. Pink: 5</small><textarea name="variants" placeholder="Pink: 5&#10;Orange: 6">' + esc((p.variants || []).map(function (o) { return o.name + ": " + (o.stock == null ? "" : o.stock); }).join("\n")) + "</textarea></label>" +
      '<label class="field">Category<select name="category">' + Object.keys(CATS).map(function (k) { return '<option value="' + k + '"' + (p.category === k ? " selected" : "") + ">" + CATS[k] + "</option>"; }).join("") + "</select></label>" +
      '<label class="field">Order on the shop<input name="sort" type="number" step="1" value="' + v("sort") + '"></label>' +
      '<label class="field">Quality<input name="quality" maxlength="80" placeholder="e.g. Slow-rising, very soft" value="' + v("quality") + '"></label>' +
      '<label class="field">Material<input name="material" maxlength="80" placeholder="e.g. PU foam" value="' + v("material") + '"></label>' +
      '<label class="field full">Size<input name="size" maxlength="80" placeholder="e.g. About 12 cm" value="' + v("size") + '"></label>' +
      '<label class="field full">Description<textarea name="description" maxlength="600">' + v("description") + "</textarea></label>" +
      '<label class="field full">Features <small>one per line</small><textarea name="features" maxlength="1000">' + v("features") + "</textarea></label>" +
      '<label class="field full">Main photo <small>path, e.g. images/butter-squishy.jpg</small><input name="image" maxlength="200" value="' + v("image") + '"></label>' +
      '<label class="field full">More photos <small>one path per line</small><textarea name="images">' + esc((p.images || []).join("\n")) + "</textarea></label>" +
      '<label class="check"><input type="checkbox" name="featured"' + (p.featured ? " checked" : "") + "><span>Best seller (shown first in the shop with a Best seller tag)</span></label>" +
      '<label class="check"><input type="checkbox" name="active"' + (p.active ? " checked" : "") + "><span>Shown in the shop</span></label>" +
      '<p class="err full" id="pfErr" role="alert"></p><div class="full" style="display:flex;gap:8px"><button class="btn btn--sm">Save product</button><button type="button" class="btn btn--ghost btn--sm" id="pfX">Cancel</button></div></form>');
    $("pfX").addEventListener("click", closeDrawer);
    $("pf").addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target, val = function (n) { return f.elements[n].value.trim(); };
      var row = { name: val("name"), price_fils: Math.round(+val("price") * 1000), stock: val("stock") === "" ? null : Math.max(0, Math.round(+val("stock"))), category: val("category"), sort: Math.round(+val("sort") || 0),
        quality: val("quality") || null, material: val("material") || null, size: val("size") || null, description: val("description") || null, features: val("features") || null, image: val("image") || null,
        images: val("images") ? val("images").split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean) : [], featured: f.elements.featured.checked, active: f.elements.active.checked };
      if (!row.name || !(row.price_fils >= 0)) { $("pfErr").textContent = "Enter a name and price."; return; }
      var vl = val("vlabel"), bad = null;
      var vs = vl ? val("variants").split(/\n+/).map(function (ln) { ln = ln.trim(); if (!ln) return null; var m = /^(.+?)\s*:\s*(\d*)\s*$/.exec(ln); if (!m) { bad = ln; return null; } return { name: m[1].trim().slice(0, 40), stock: m[2] === "" ? null : +m[2] }; }).filter(Boolean) : [];
      if (bad) { $("pfErr").textContent = 'Write each option as "Name: number". This line is not right: ' + bad; return; }
      if (vl && !vs.length) { $("pfErr").textContent = "Add at least one option, or set Options to None."; return; }
      row.variant_label = vl || null; row.variants = vs;
      if (vs.length && vs.every(function (o) { return o.stock != null; })) row.stock = vs.reduce(function (a, o) { return a + o.stock; }, 0);
      var q = id == null ? sb.from("po_products").insert(Object.assign({ id: items.reduce(function (a, x) { return Math.max(a, x.id); }, 0) + 1 }, row)) : sb.from("po_products").update(row).eq("id", id);
      q.then(function (r) { if (r.error) { $("pfErr").textContent = r.error.message; return; } toast("Product saved"); closeDrawer(); sb.from("po_products").select("*").order("sort").order("id").then(function (r2) { items = r2.data || items; draw(); }); });
    });
  }

  /* ---------- delivery ---------- */
  function loadBlocks() { return sb.from("po_blocks").select("*").order("block").then(function (r) { blocks = r.data || []; draw(); }); }
  function drawDelivery() {
    var n = {}; rows.forEach(function (o) { if (o.paid && o.block) n[o.block] = (n[o.block] || 0) + 1; });
    $("blkCount").textContent = blocks.length + (blocks.length === 1 ? " block" : " blocks");
    $("bList").innerHTML = blocks.length ? blocks.map(function (b) {
      return "<tr><td><b>" + b.block + "</b></td><td>" + esc(b.area || "") + '</td><td class="r"><input type="number" min="0" step="0.1" value="' + b.fee_fils / 1000 + '" data-fee="' + b.block + '" aria-label="Fee for block ' + b.block + '"' + (b.active ? "" : " disabled") + '></td><td><label class="check"><input type="checkbox" data-on="' + b.block + '"' + (b.active ? " checked" : "") + "><span>" + (b.active ? "Yes" : "No") + '</span></label></td><td class="r">' + (n[b.block] || 0) + '</td><td><button class="link" data-del="' + b.block + '">Remove</button></td></tr>';
    }).join("") : '<tr><td colspan="6" class="muted" style="text-align:center;padding:28px">No blocks yet. Every block pays the default fee.</td></tr>';
    var fees = rows.filter(function (o) { return o.paid && o.block; }), month = todayKey().slice(0, 7), sum = function (l) { return l.reduce(function (a, o) { return a + (o.delivery_fils || 0); }, 0); };
    $("feeK").innerHTML = kpi("All time", bd(sum(fees))) + kpi("This month", bd(sum(fees.filter(function (o) { return dayKey(o.paid_at || o.created_at).slice(0, 7) === month; })))) + kpi("Deliveries", fees.length) + kpi("Average fee", fees.length ? bd(sum(fees) / fees.length) : "–");
  }
  function blockRange() {
    var a = Math.round(+$("bFrom").value), b = $("bTo").value ? Math.round(+$("bTo").value) : a;
    if (!(a >= 1 && a <= 9999 && b >= a && b <= 9999)) { $("bErr").textContent = "Enter a block number (1 to 9999). For a range, the second must be bigger."; return null; }
    if (b - a > 999) { $("bErr").textContent = "Up to 1000 blocks at a time."; return null; }
    var out = []; for (var i = a; i <= b; i++) out.push(i); return out;
  }
  function saveBlocks(active) {
    $("bErr").textContent = ""; var list = blockRange(); if (!list) return;
    var fee = Math.round(+$("bFee").value * 1000); if (active && !(fee >= 0 && fee <= 20000)) { $("bErr").textContent = "Fee must be between 0 and 20 BD."; return; }
    var area = $("bArea").value.trim() || null;
    sb.from("po_blocks").upsert(list.map(function (b) { return { block: b, fee_fils: active ? fee : 0, active: active, area: area, updated_at: new Date().toISOString() }; })).then(function (r) {
      if (done(r, (active ? "Fee saved for " : "Delivery stopped to ") + list.length + (list.length === 1 ? " block" : " blocks"))) { $("bFrom").value = $("bTo").value = ""; loadBlocks(); }
    });
  }
  $("bAdd").addEventListener("click", function () { saveBlocks(true); });
  $("bOff").addEventListener("click", function () { saveBlocks(false); });
  $("bList").addEventListener("change", function (e) {
    var f = e.target.closest("[data-fee]"), c = e.target.closest("[data-on]");
    if (f) sb.from("po_blocks").update({ fee_fils: Math.round(+f.value * 1000), updated_at: new Date().toISOString() }).eq("block", +f.dataset.fee).then(function (r) { done(r, "Fee saved", loadBlocks); });
    if (c) sb.from("po_blocks").update({ active: c.checked, updated_at: new Date().toISOString() }).eq("block", +c.dataset.on).then(function (r) { done(r, c.checked ? "Delivering again" : "Delivery stopped", loadBlocks); });
  });
  $("bList").addEventListener("click", function (e) { var d = e.target.closest("[data-del]"); if (d) sb.from("po_blocks").delete().eq("block", +d.dataset.del).then(function (r) { done(r, "Block removed, it uses the default fee now", loadBlocks); }); });
  $("dSave").addEventListener("click", function () {
    $("dErr").textContent = "";
    var num = function (id) { return $(id).value === "" ? null : Math.round(+$(id).value * 1000); };
    var patch = { delivery_default_fils: num("dDef"), free_delivery_over_fils: num("dFree"), delivery_days: $("dDays").value.trim() || "1 to 2 days", delivery_text: $("dText").value.trim() || S.delivery_text, whatsapp: $("dWa").value.trim() };
    if (patch.delivery_default_fils != null && patch.delivery_default_fils > 20000) { $("dErr").textContent = "Default fee looks too high."; return; }
    sb.from("po_settings").update(patch).eq("id", 1).then(function (r) { if (done(r, "Delivery settings saved")) Object.assign(S, patch); });
  });

  /* ---------- promo codes ---------- */
  function describe(p) {
    var parts = [];
    dealsOf(p).forEach(function (d) { parts.push((d.pct === 100 ? "free" : d.pct + "% off") + " " + (d.qty ? d.qty + " × " : "all ") + (d.ids && d.ids.length ? d.ids.map(pname).join(" / ") : "any item (cheapest first)")); });
    if (p.pct_off) parts.push(p.pct_off + "% off the order");
    if (p.fils_off) parts.push(bd(p.fils_off) + " off");
    if (p.gifts && p.gifts.length) parts.push("free gift: " + p.gifts.map(function (g) { return g.qty + " × " + pname(g.id); }).join(", "));
    if (p.free_delivery) parts.push("free delivery");
    return parts.join(" + ") || "nothing yet";
  }
  function dealsOf(p) { return p.item_deals || (p.item_pct ? [{ ids: p.product_ids || [], pct: p.item_pct, qty: p.item_qty }] : []); }
  function rulesOf(p) {
    return [p.for_type ? p.for_type + "s only" : "", p.once_per_phone ? "once per phone" : "", p.min_fils ? "over " + bd(p.min_fils) : "", p.max_uses ? "max " + p.max_uses + " orders" : "",
      p.expires_at ? "ends " + new Date(p.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""].filter(Boolean).join(", ") || "none";
  }
  function dealRow() {
    var d = document.createElement("div"); d.className = "pm-deal";
    d.innerHTML = '<div class="pm-deal__top"><label class="field">% off<input type="number" class="pm-deal__pct" min="1" max="100" step="1" value="50"></label><label class="field">Pieces <small>empty = all</small><input type="number" class="pm-deal__qty" min="1" step="1"></label>' +
      '<button type="button" class="btn btn--ghost btn--sm pm-deal__rm" aria-label="Remove this deal">✕</button></div><span class="muted" style="font-size:var(--text-xs)">Which items? Tick none for any item, cheapest first.</span><div class="pm-pick">' +
      items.map(function (p) { return '<label class="check"><input type="checkbox" value="' + p.id + '"><span>' + esc(p.name) + "</span></label>"; }).join("") + "</div>";
    d.querySelector(".pm-deal__rm").addEventListener("click", function () { d.remove(); preview(); });
    $("pmDeals").appendChild(d);
  }
  function giftRow() {
    var d = document.createElement("div"); d.className = "pm-gift";
    d.innerHTML = "<select aria-label=\"Gift item\">" + items.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + "</option>"; }).join("") + '</select><input type="number" min="1" value="1" aria-label="How many"><button type="button" class="btn btn--ghost btn--sm" aria-label="Remove gift">✕</button>';
    d.querySelector("button").addEventListener("click", function () { d.remove(); preview(); });
    $("pmGifts").appendChild(d);
  }
  function formPromo() {
    var row = { pct_off: null, fils_off: null, item_pct: null, product_ids: null, item_qty: null, gifts: null };
    if ($("pmUsePct").checked) row.pct_off = Math.round(+$("pmPct").value);
    if ($("pmUseFix").checked) row.fils_off = Math.round(+$("pmFix").value * 1000);
    if ($("pmUseItem").checked) {
      var deals = [].slice.call(document.querySelectorAll("#pmDeals .pm-deal")).map(function (d) {
        var q = +d.querySelector(".pm-deal__qty").value;
        return { ids: [].slice.call(d.querySelectorAll(".pm-pick input:checked")).map(function (c) { return +c.value; }), pct: Math.round(+d.querySelector(".pm-deal__pct").value), qty: q ? Math.round(q) : null };
      });
      if (deals.length) row.item_deals = deals;
    }
    if ($("pmUseGift").checked) {
      row.gifts = [].slice.call(document.querySelectorAll("#pmGifts .pm-gift")).map(function (g) { return { id: +g.querySelector("select").value, qty: Math.max(1, Math.round(+g.querySelector("input").value || 1)) }; });
      if (!row.gifts.length) row.gifts = null;
    }
    if ($("pmUseShip").checked) row.free_delivery = true;   // only sent when ticked, so old databases still accept new codes
    row.for_type = null; row.once_per_phone = $("pmOnce").checked;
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
  ["pmUsePct", "pmUseFix", "pmUseItem", "pmUseGift", "pmUseShip"].forEach(function (id) { $(id).addEventListener("change", setKind); });
  $("p_promos").addEventListener("input", preview); $("p_promos").addEventListener("change", preview);
  $("pmAddGift").addEventListener("click", function () { giftRow(); preview(); });
  $("pmAddDeal").addEventListener("click", function () { dealRow(); preview(); });
  $("pmRand").addEventListener("click", function () { var a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", c = "DC"; for (var i = 0; i < 6; i++) c += a[Math.floor(Math.random() * a.length)]; $("pmCode").value = c; });
  function loadPromos() { return sb.from("po_promos").select("*").order("created_at", { ascending: false }).then(function (r) { promos = r.data || []; draw(); }); }
  function drawPromos() {
    preview();
    var used = {}, saved = {};
    rows.forEach(function (o) { if (o.promo_code && o.paid) { used[o.promo_code] = (used[o.promo_code] || 0) + 1; saved[o.promo_code] = (saved[o.promo_code] || 0) + (o.discount_fils || 0); } });
    $("promoTable").innerHTML = "<thead><tr><th>Code</th><th>Gives</th><th>Rules</th><th class=\"r\">Used</th><th>On</th><th></th></tr></thead><tbody>" + promos.map(function (p) {
      return "<tr><td><b class=\"mono\">" + esc(p.code) + "</b></td><td>" + esc(describe(p)) + "</td><td>" + esc(rulesOf(p)) + '</td><td class="r">' + (used[p.code] || 0) + (saved[p.code] ? '<br><span class="muted">−' + bd(saved[p.code]) + "</span>" : "") +
        '</td><td><input type="checkbox" data-pmon="' + esc(p.code) + '"' + (p.active ? " checked" : "") + ' aria-label="Code on"></td><td style="white-space:nowrap"><button class="link" data-pmletter="' + esc(p.code) + '">' + (p.letter ? "Edit letter" : "Add letter") + '</button> · <button class="link" data-pmdel="' + esc(p.code) + '" style="color:var(--color-bad)">Delete</button></td></tr>';
    }).join("") + (promos.length ? "" : '<tr><td colspan="6" class="muted" style="text-align:center;padding:28px">No promo codes yet.</td></tr>') + "</tbody>";
  }
  $("pmBtn").addEventListener("click", function () {
    $("pmErr").textContent = "";
    var code = $("pmCode").value.trim().toUpperCase().replace(/\s+/g, ""), row = formPromo();
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) { $("pmErr").textContent = "Code: use 3 to 20 letters or numbers, no spaces."; return; }
    if (row.pct_off == null && row.fils_off == null && !row.item_deals && !row.gifts && !row.free_delivery) { $("pmErr").textContent = "Tick at least one thing the code gives."; return; }
    if ((row.item_deals || []).some(function (d) { return !(d.pct >= 1 && d.pct <= 100); }) || (row.pct_off != null && !(row.pct_off >= 1 && row.pct_off <= 100))) { $("pmErr").textContent = "Percent must be between 1 and 100."; return; }
    if (row.fils_off != null && !(row.fils_off >= 100)) { $("pmErr").textContent = "BD off must be at least 0.100."; return; }
    row.code = code;
    sb.from("po_promos").insert(row).then(function (r) {
      if (r.error) { $("pmErr").textContent = r.error.code === "23505" ? "That code already exists." : r.error.message; return; }
      toast("Promo code " + code + " added");
      ["pmCode", "pmMin", "pmMax", "pmEnd", "pmLetter"].forEach(function (id) { $(id).value = ""; }); $("pmOnce").checked = false; $("pmGifts").innerHTML = ""; $("pmDeals").innerHTML = "";
      ["pmUsePct", "pmUseFix", "pmUseItem", "pmUseGift", "pmUseShip"].forEach(function (id) { $(id).checked = false; }); setKind();
      loadPromos();
    });
  });
  $("promoTable").addEventListener("change", function (e) {
    var c = e.target.closest("[data-pmon]"); if (!c) return;
    sb.from("po_promos").update({ active: c.checked }).eq("code", c.dataset.pmon).then(function (r) { done(r, c.checked ? "Code turned on" : "Code turned off", loadPromos); });
  });
  var letterCode = null;
  $("pmLetterText").addEventListener("input", function () { $("pmLetterCount").textContent = this.value.length; });
  $("pmLetterDlg").addEventListener("close", function () {
    if ($("pmLetterDlg").returnValue !== "save" || !letterCode) return;
    var text = $("pmLetterText").value.trim() || null, code = letterCode;
    sb.from("po_promos").update({ letter: text }).eq("code", code).then(function (r) { done(r, text ? "Letter saved for " + code : "Letter removed", loadPromos); });
  });
  $("promoTable").addEventListener("click", function (e) {
    var l = e.target.closest("[data-pmletter]");
    if (l) {
      letterCode = l.dataset.pmletter; var p = promos.filter(function (x) { return x.code === letterCode; })[0] || {};
      $("pmLetterTitle").textContent = "Letter for " + letterCode; $("pmLetterText").value = p.letter || ""; $("pmLetterCount").textContent = (p.letter || "").length;
      $("pmLetterDlg").returnValue = ""; $("pmLetterDlg").showModal(); return;
    }
    var b = e.target.closest("[data-pmdel]"); if (!b) return;
    if (!confirm("Delete promo code " + b.dataset.pmdel + "? Orders that already used it keep their discount.")) return;
    sb.from("po_promos").delete().eq("code", b.dataset.pmdel).then(function (r) { done(r, "Promo code deleted", loadPromos); });
  });

  /* ---------- reviews ---------- */
  function drawReviews() {
    $("rList").innerHTML = reviews.length ? reviews.map(function (r) {
      return "<tr><td>" + esc(pname(r.product_id)) + "</td><td style=\"white-space:nowrap;color:var(--color-star)\">" + "★★★★★".slice(0, r.rating) + '<span style="color:var(--color-line-strong)">' + "★★★★★".slice(r.rating) + "</span></td><td style=\"max-width:360px\">" + esc(r.comment || "") + "</td><td>" + esc(r.name) + '<br><span class="muted mono" style="font-size:var(--text-xs)">' + esc(r.order_code) + " · " + esc(when(r.created_at)) +
        '</span></td><td><input type="checkbox" data-rv="' + r.id + '"' + (r.approved ? " checked" : "") + ' aria-label="Show on shop"></td><td><button class="link" data-rdel="' + r.id + '" style="color:var(--color-bad)">Delete</button></td></tr>';
    }).join("") : '<tr><td colspan="6" class="muted" style="text-align:center;padding:40px">No reviews yet. Customers can review an item after they pay, using their order code.</td></tr>';
  }
  function loadReviews() { return sb.from("po_reviews").select("*").order("created_at", { ascending: false }).limit(1000).then(function (r) { reviews = r.data || []; draw(); }); }
  $("rList").addEventListener("change", function (e) { var c = e.target.closest("[data-rv]"); if (c) sb.from("po_reviews").update({ approved: c.checked }).eq("id", +c.dataset.rv).then(function (r) { done(r, c.checked ? "Review shown" : "Review hidden", loadReviews); }); });
  $("rList").addEventListener("click", function (e) { var d = e.target.closest("[data-rdel]"); if (d && confirm("Delete this review for good?")) sb.from("po_reviews").delete().eq("id", +d.dataset.rdel).then(function (r) { done(r, "Review deleted", loadReviews); }); });

  /* ---------- analytics ---------- */
  function host(r) { try { var h = new URL(r).hostname.replace(/^www\./, ""); if (/instagram/.test(h)) return "Instagram"; if (/google/.test(h)) return "Google"; if (/whatsapp|wa\.me/.test(h)) return "WhatsApp"; if (/tiktok/.test(h)) return "TikTok"; if (/facebook|fb\./.test(h)) return "Facebook"; return h; } catch (e) { return "Other"; } }
  function count(list, fn) { var m = {}; list.forEach(function (x) { var k = fn(x); if (k) m[k] = (m[k] || 0) + 1; }); return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; }).map(function (k) { return { t: k, v: m[k] }; }); }
  function drawAnalytics() {
    var d = range, evs = evIn(d), views = evs.filter(function (e) { return e.type === "view"; }), vis = uniq(views);
    var mob = uniq(views.filter(function (e) { return e.device === "mobile"; }));
    var paid = paidIn(d).length;
    $("aK").innerHTML = kpi("Unique visitors", vis) + kpi("Page views", views.length) + kpi("Pages per visitor", vis ? (views.length / vis).toFixed(1) : "–") + kpi("On mobile", pct(mob, vis)) + kpi("Visitors who paid", pct(paid, vis)) + kpi("Questions to AI", evs.filter(function (e) { return e.type === "chat"; }).length);
    var vs = series(d, views, "at", function (l) { return uniq(l); });
    barChart($("cVis2"), vs.labels, vs.values, nFmt, [d === 1 ? "Hour" : "Day", "Visitors"]);
    var adds = {}; evs.forEach(function (e) { if (e.type === "add" && e.product_id) adds[e.product_id] = (adds[e.product_id] || 0) + 1; });
    hbars($("aViews"), count(evs.filter(function (e) { return e.type === "product"; }), function (e) { return e.product_id; }).slice(0, 8).map(function (x) { return { t: pname(x.t), v: x.v, label: x.v + " · " + (adds[x.t] || 0) + " added" }; }), "No product views yet.");
    hbars($("aSearch"), count(evs.filter(function (e) { return e.type === "search" && e.q; }), function (e) { return e.q.toLowerCase().trim(); }).slice(0, 8), "No searches yet.", true);
    hbars($("aRef"), count(views, function (e) { return e.ref ? host(e.ref) : "Direct or app link"; }).slice(0, 8), "No visits yet.");
    hbars($("aDev"), count(views, function (e) { return e.device === "mobile" ? "Mobile" : e.device === "desktop" ? "Computer" : "Unknown"; }).map(function (x) { return { t: x.t, v: x.v, label: pct(x.v, views.length) }; }), "No visits yet.");
    var hrs = []; for (var h = 0; h < 24; h++) hrs.push(0); views.forEach(function (e) { hrs[hourOf(e.at)]++; });
    barChart($("cHour"), hrs.map(function (_, h) { return (h < 10 ? "0" : "") + h; }), hrs, { axis: nFmt.axis, tip: function (v) { return v + " page views"; } }, ["Hour", "Page views"]);
  }

  /* ---------- chats ---------- */
  function drawChats() {
    var m = chats.filter(function (c) { return inRange(c.at, 30); });
    var u = uniq(m); $("chatSum").textContent = m.length + (m.length === 1 ? " question" : " questions") + " in the last 30 days · " + u + (u === 1 ? " person" : " people");
    $("chatList").innerHTML = chats.length ? chats.map(function (c) {
      return '<div class="chatq"><span class="muted" style="font-size:var(--text-xs)">' + esc(when(c.at)) + " · visitor " + esc(String(c.visitor_id || "").slice(0, 6)) + "</span><b>" + esc(c.question) + "</b><p>" + esc(c.answer || "(no answer)") + "</p></div>";
    }).join("") : '<p class="muted" style="margin:0">No questions yet. Customers see an "Ask us anything" button on the shop.</p>';
  }

  /* ---------- settings ---------- */
  function fillForms() {
    $("sOpen").checked = !!S.orders_open; $("sIban").value = S.iban || ""; $("sAcc").value = S.account_name || ""; $("sMax").value = S.max_qty_per_item || 10; $("sHold").value = S.hold_minutes || 30;
    $("dDef").value = S.delivery_default_fils == null ? "" : S.delivery_default_fils / 1000; $("dFree").value = S.free_delivery_over_fils == null ? "" : S.free_delivery_over_fils / 1000;
    $("dDays").value = S.delivery_days || ""; $("dText").value = S.delivery_text || ""; $("dWa").value = S.whatsapp || "";
  }
  $("sBtn").addEventListener("click", function () {
    $("sErr").textContent = "";
    var iban = $("sIban").value.replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(iban)) { $("sErr").textContent = "Enter a valid IBAN."; return; }
    var patch = { orders_open: $("sOpen").checked, iban: iban, account_name: $("sAcc").value.trim(), max_qty_per_item: Math.min(100, Math.max(1, Math.round(+$("sMax").value || 10))), hold_minutes: Math.min(120, Math.max(5, Math.round(+$("sHold").value || 30))) };
    sb.from("po_settings").update(patch).eq("id", 1).then(function (r) { if (r.error) $("sErr").textContent = r.error.message; else { Object.assign(S, patch); toast("Settings saved"); } });
  });
  $("pwBtn").addEventListener("click", function () {
    var v = $("pw1").value; $("pwErr").textContent = "";
    if (v.length < 6) { $("pwErr").textContent = "Use at least 6 characters."; return; }
    sb.auth.updateUser({ password: v }).then(function (r) { if (r.error) $("pwErr").textContent = r.error.message; else { $("pw1").value = ""; toast("Password changed"); } });
  });
  $("tBtn").addEventListener("click", function () {
    var f = $("tFile").files[0]; if (!f) { toast("Choose a screenshot first"); return; }
    var out = $("tOut"); out.hidden = false; out.textContent = "Checking…";
    var img = new Image(), url = URL.createObjectURL(f);
    img.onload = function () {
      var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      sb.functions.invoke("verify-payments", { body: { kind: "preorder", dry_run: true, image_base64: c.toDataURL("image/jpeg", 0.9).split(",")[1], media_type: "image/jpeg", expected_fils: Math.round(+$("tAmt").value * 1000) || 500 } })
        .then(function (r) { out.textContent = JSON.stringify(r.data || r.error, null, 2); });
    };
    img.src = url;
  });
})();
