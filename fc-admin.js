/* FC 27 admin: bookings, add booking, settings, views. Runs only for the logged-in admin (database rules enforce this). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var sb = window.__fcSb || supabase.createClient(DC_CONFIG.supabaseUrl, DC_CONFIG.supabaseAnonKey);
  var S = null, rows = [], aSel = [], timer = null;
  var LBL = { booked: "Booked", checked_in: "Checked in", completed: "Finished", pending_payment: "Waiting for payment", expired: "Expired", cancelled: "Cancelled", no_show: "Didn't show" };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(m) { var t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600); }
  function bd(f) { return (f / 1000).toFixed(3) + " BD"; }
  /* Money actually received: a Benefit customer who sent more than the booking total counts at what they sent */
  function paidFils(b) {
    var a = b.amount_fils || 0, i = b.payment_info;
    if (b.paid && b.method === "benefit" && i && i.amount_bhd != null && !isNaN(Number(i.amount_bhd))) a = Math.max(a, Math.round(Number(i.amount_bhd) * 1000));
    return a;
  }
  function extraTxt(b) { var x = paidFils(b) - (b.amount_fils || 0); return x > 0 ? " (+" + bd(x) + " extra)" : ""; }
  function h12(t) { var p = t.split(":"), h = +p[0]; return (h % 12 || 12) + ":" + p[1] + " " + (h >= 12 ? "PM" : "AM"); }
  function bhNow() { var d = new Date(Date.now() + 3 * 3600e3); return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
  function mins(t) { var p = t.split(":"); return +p[0] * 60 + +p[1]; }
  function slotList() { var o = [], m = mins(S.start_time), e = mins(S.end_time); for (; m + S.slot_minutes <= e; m += S.slot_minutes) o.push(String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0")); return o; }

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
    ["now", "all", "add", "pay", "views", "settings"].forEach(function (k) { $("p_" + k).hidden = k !== b.dataset.tab; });
    if (b.dataset.tab === "views") loadViews(); if (b.dataset.tab === "pay") loadPayments();
  });

  function enter() { $("loginView").hidden = true; $("app").hidden = false; load(); clearInterval(timer); timer = setInterval(function () { if (!document.hidden) load(); }, 20000); }

  function load() {
    sb.rpc("fc_expire_holds").then(function () {});
    sb.from("fc_settings").select("*").eq("id", 1).single().then(function (r) {
      if (r.error) { toast("Could not load settings: " + r.error.message); return; }
      S = r.data; fillSettings(); drawAddSlots();
      sb.from("fc_bookings").select("*, fc_booking_slots(slot_date,slot_time,slot_status)").order("created_at", { ascending: false }).limit(1000).then(function (r2) {
        if (r2.error) { toast(r2.error.message); return; }
        rows = r2.data || []; drawNow(); drawAll();
      });
    });
  }
  function slotsOf(b) { return (b.fc_booking_slots || []).slice().sort(function (a, c) { return (a.slot_date + a.slot_time).localeCompare(c.slot_date + c.slot_time); }); }
  function active(b) { return b.status === "booked" || b.status === "checked_in" || b.status === "pending_payment"; }

  /* ---- actions ---- */
  function done(r, msg) { if (r.error) toast(r.error.message); else { toast(msg); load(); } }
  function byId(id) { return rows.filter(function (b) { return b.id === id; })[0]; }
  function finish(id) { sb.from("fc_bookings").update({ status: "completed", paid: true, paid_at: new Date().toISOString(), hold_expires_at: null }).eq("id", id).then(function (r) { done(r, "Finished and paid"); }); }
  function noShow(id) { sb.from("fc_bookings").update({ status: "no_show", hold_expires_at: null }).eq("id", id).then(function (r) { done(r, "Marked as didn't show"); }); }
  function swap(id) {
    var b = byId(id); if (!b) return;
    var name = prompt("New player's name (replaces " + b.name + "):"); if (!name || name.trim().length < 2) return;
    var phone = prompt("New player's phone number:"); if (!phone || phone.replace(/[^0-9]/g, "").length < 8) { toast("Enter a full phone number"); return; }
    var ph = phone.replace(/[^0-9+]/g, ""); if (ph.replace(/[^0-9]/g, "").length === 8) ph = "+973" + ph;
    sb.from("fc_bookings").update({ name: name.trim(), phone: ph, status: "booked", hold_expires_at: null, note: ((b.note ? b.note + " | " : "") + "Swapped from " + b.name + " " + b.phone).slice(0, 300) }).eq("id", id).then(function (r) { done(r, "Swapped to " + name.trim()); });
  }
  function removeShots(list) { var paths = list.filter(Boolean); if (paths.length) sb.storage.from("fc-payments").remove(paths).then(function () {}); }
  function del(id) {
    var b = byId(id); if (!b) return;
    if (!confirm("Delete " + b.name + "'s booking? The times become free and " + bd(b.paid ? paidFils(b) : b.amount_fils) + " is removed from the total. This cannot be undone.")) return;
    removeShots([b.screenshot_path]);
    sb.from("fc_bookings").delete().eq("id", id).then(function (r) { done(r, "Booking deleted"); });
  }
  function resetAll() {
    if (!confirm("Delete ALL " + rows.length + " bookings and reset the total money to 0? This cannot be undone.")) return;
    if (prompt("Type RESET to confirm") !== "RESET") { toast("Not reset"); return; }
    removeShots(rows.map(function (b) { return b.screenshot_path; }));
    sb.from("fc_bookings").delete().not("id", "is", null).then(function (r) { done(r, "Everything was reset"); });
  }
  $("resetBtn").addEventListener("click", resetAll);
  function slotAct(id, t, action) {
    var b = byId(id);
    sb.rpc("fc_admin_slot", { p_id: id, p_time: t, p_action: action }).then(function (r) {
      done(r, action === "no_show" ? "Marked " + h12(t) + " as didn't show — that time is free" : action === "early" ? h12(t) + " finished early — this time is free for someone else" : h12(t) + " finished");
    });
  }
  function slotButtons(b, t) {
    var a = ' data-id="' + b.id + '" data-t="' + t + '"';
    return '<button class="btn btn--sm" data-sact="finished"' + a + ">Finished</button> " +
      '<button class="btn btn--ghost btn--sm" data-sact="no_show"' + a + ">Didn't show</button> " +
      '<button class="btn btn--ghost btn--sm" data-sact="early"' + a + ">Finished early (free this time)</button> " +
      '<button class="btn btn--ghost btn--sm" data-act="swap" data-id="' + b.id + '">Swap person</button>' + shotBtn(b);
  }
  document.addEventListener("click", function (e) { var x = e.target.closest("[data-sact]"); if (x) slotAct(x.dataset.id, x.dataset.t, x.dataset.sact); });
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"); if (!b) return;
    ({ finish: finish, noshow: noShow, swap: swap, del: del })[b.dataset.act](b.dataset.id);
  });
  function shotBtn(b) { return b.screenshot_path ? ' <button class="btn btn--ghost btn--sm" data-shot="' + esc(b.screenshot_path) + '">Screenshot</button>' : ""; }
  function buttons(b) {
    var id = ' data-id="' + b.id + '"', o = "";
    if (b.status === "cancelled" || b.status === "expired") return '<button class="btn btn--ghost btn--sm" data-act="del"' + id + ' style="color:var(--color-pink)">Delete</button>';
    if (b.status !== "completed") o += '<button class="btn btn--sm"' + ' data-act="finish"' + id + ">Finished</button> ";
    if (b.status !== "no_show" && b.status !== "completed") o += '<button class="btn btn--ghost btn--sm" data-act="noshow"' + id + ">Didn't show</button> ";
    o += '<button class="btn btn--ghost btn--sm" data-act="swap"' + id + ">Swap person</button> ";
    o += '<button class="btn btn--ghost btn--sm" data-act="del"' + id + ' style="color:var(--color-pink)">Delete</button>';
    return o + shotBtn(b);
  }

  /* ---- Now / next ---- */
  function drawNow() {
    var n = bhNow(), today = rows.filter(function (b) { return b.status !== "cancelled" && b.status !== "expired"; });
    var sess = [];
    today.forEach(function (b) { slotsOf(b).forEach(function (s) { if (s.slot_date === S.event_date) sess.push({ b: b, t: s.slot_time, st: s.slot_status }); }); });
    sess.sort(function (a, c) { return a.t.localeCompare(c.t); });
    var money = today.filter(function (b) { return b.paid; }).reduce(function (a, b) { return a + paidFils(b); }, 0);
    var cx = rows.filter(function (b) { return b.cancelled_by === "customer"; }).sort(function (a, c) { return String(c.cancelled_at).localeCompare(String(a.cancelled_at)); });
    $("cancelList").innerHTML = cx.length ? '<div class="notice" style="background:var(--color-pink);margin-top:var(--space-md)"><b>Cancelled by customer (' + cx.length + ")</b>" + cx.slice(0, 10).map(function (b) {
      return "<div>" + esc(b.name) + " · " + esc(b.phone) + " · " + slotsOf(b).map(function (s) { return h12(s.slot_time); }).join(", ") + " · " + (b.method === "cash" ? "Cash" : "Benefit" + (b.paid ? " (paid)" : "")) + " · <small>" + new Date(b.cancelled_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + "</small> — spot is free now</div>";
    }).join("") + "</div>" : "";
    $("stats").innerHTML = stat(bd(money), "Total money") + stat(today.filter(active).length, "Waiting to play") + stat(rows.filter(function (b) { return b.status === "completed"; }).length, "Finished") + stat(rows.filter(function (b) { return b.status === "no_show"; }).length, "Didn't show") + stat(sess.length, "Matches booked");
    var live = sess.filter(function (x) { return !x.st && x.b.status !== "completed" && x.b.status !== "no_show" && (!n || S.event_date >= n.date) && (S.event_date > n.date || mins(x.t) + S.slot_minutes > n.min - 1); }).slice(0, 12);
    if (!live.length) { $("nowList").innerHTML = '<p class="muted">No upcoming sessions.</p>'; return; }
    $("nowList").innerHTML = live.map(function (x) {
      var late = S.event_date === n.date && x.b.status === "booked" && n.min > mins(x.t) + S.grace_minutes && n.min < mins(x.t) + S.slot_minutes;
      var isNow = S.event_date === n.date && n.min >= mins(x.t) && n.min < mins(x.t) + S.slot_minutes;
      return '<div class="form-card" style="margin-bottom:8px;display:flex;gap:12px;justify-content:space-between;flex-wrap:wrap;align-items:center;' + (late ? "background:var(--color-pink)" : isNow ? "background:var(--color-yellow)" : "") + '">' +
        "<div><b>" + h12(x.t) + "</b> · " + esc(x.b.name) + " · " + esc(x.b.phone) + "<br><small>" + esc(x.b.code) + " · " + (x.b.method === "cash" ? "Cash" : "Benefit") + (x.b.paid ? " · PAID" + extraTxt(x.b) : " · not paid") + " · " + LBL[x.b.status] + (late ? " · LATE (over " + S.grace_minutes + " min)" : isNow ? " · NOW" : "") + "</small></div><div>" + slotButtons(x.b, x.t) + "</div></div>";
    }).join("");
  }
  function stat(v, l) { return '<div class="stat"><b>' + v + "</b><span>" + l + "</span></div>"; }

  /* ---- All ---- */
  function drawAll() {
    var q = $("q").value.trim().toLowerCase(), st = $("fStatus").value;
    var list = rows.filter(function (b) { return (!st || b.status === st) && (!q || (b.name + b.phone + b.code).toLowerCase().indexOf(q) > -1); });
    $("allTable").innerHTML = "<tr><th>Phone</th><th>Name</th><th>Times</th><th>Pay</th><th>Status</th><th></th></tr>" + list.map(function (b) {
      return "<tr><td><b>" + esc(b.phone) + "</b></td><td>" + esc(b.name) + "<br><small>" + esc(b.code) + "</small></td><td>" + slotsOf(b).map(function (s) { return h12(s.slot_time) + (s.slot_status === "finished" ? " ✓" : s.slot_status === "early" ? " ✓ early" : s.slot_status === "no_show" ? " ✗" : ""); }).join(", ") + "</td><td>" + (b.method === "cash" ? "Cash" : "Benefit") + "<br><small>" + (b.paid ? bd(paidFils(b)) + " paid" + extraTxt(b) : bd(b.amount_fils)) + "</small></td><td>" + (b.cancelled_by === "customer" ? "Cancelled by customer" : LBL[b.status]) + "</td><td>" + buttons(b) + "</td></tr>";
    }).join("") || "<tr><td>No bookings yet.</td></tr>";
  }
  $("q").addEventListener("input", drawAll); $("fStatus").addEventListener("change", drawAll);

  /* ---- Add ---- */
  function drawAddSlots() {
    var taken = {}; rows.forEach(function (b) { if (active(b)) slotsOf(b).forEach(function (s) { if (s.slot_date === S.event_date) taken[s.slot_time] = (taken[s.slot_time] || 0) + 1; }); });
    $("aSlots").innerHTML = slotList().map(function (t) {
      var full = (taken[t] || 0) >= S.consoles, on = aSel.indexOf(t) > -1;
      return '<button type="button" class="fc-slot' + (on ? " is-on" : "") + (full ? " is-off" : "") + '" data-t="' + t + '"' + (full ? " disabled" : "") + "><b>" + h12(t).replace(" ", "</b><small>") + "</small></button>";
    }).join("");
  }
  $("aSlots").addEventListener("click", function (e) { var b = e.target.closest(".fc-slot"); if (!b) return; var t = b.dataset.t, i = aSel.indexOf(t); if (i > -1) aSel.splice(i, 1); else aSel.push(t); aSel.sort(); drawAddSlots(); });
  $("aBtn").addEventListener("click", function () {
    $("aErr").textContent = "";
    sb.rpc("fc_admin_add_booking", { p_name: $("aName").value.trim(), p_phone: $("aPhone").value.replace(/[^0-9]/g, ""), p_method: $("aMethod").value, p_slots: aSel, p_paid: $("aPaid").checked, p_note: $("aNote").value }).then(function (r) {
      if (r.error) { $("aErr").textContent = r.error.message; return; }
      toast("Booked " + (r.data && r.data.code ? r.data.code : "")); aSel = []; $("aName").value = ""; $("aPhone").value = ""; $("aNote").value = ""; $("aPaid").checked = false; load();
    });
  });

  /* ---- Payment screenshots ---- */
  function showShot(path) {
    sb.storage.from("fc-payments").createSignedUrl(path, 600).then(function (r) {
      if (!r.data) { toast("Screenshot not found"); return; }
      $("shotImg").src = r.data.signedUrl; $("shotView").hidden = false;
    });
  }
  $("shotClose").addEventListener("click", function () { $("shotView").hidden = true; $("shotImg").src = ""; });
  $("shotView").addEventListener("click", function (e) { if (e.target === $("shotView")) $("shotClose").click(); });
  document.addEventListener("click", function (e) { var x = e.target.closest("[data-shot]"); if (x) showShot(x.dataset.shot); });
  var WHY = { confirmation: "not a finished payment", genuine: "looks edited / photo of a screen", amount: "wrong amount", iban: "wrong IBAN", time: "date/time wrong or too old", unique: "already used", clarity: "hard to read", duplicate_image: "same picture used before" };
  function loadPayments() {
    $("payList").innerHTML = '<p class="muted">Loading…</p>';
    sb.from("fc_attempts").select("*, fc_bookings(name,phone,code,status,amount_fils,fc_booking_slots(slot_time))").not("screenshot_path", "is", null).order("at", { ascending: false }).limit(200).then(function (r) {
      var list = r.data || [];
      if (r.error) { $("payList").innerHTML = '<p class="err">' + esc(r.error.message) + "</p>"; return; }
      if (!list.length) { $("payList").innerHTML = '<p class="muted">No screenshots yet.</p>'; return; }
      sb.storage.from("fc-payments").createSignedUrls(list.map(function (a) { return a.screenshot_path; }), 3600).then(function (u) {
        var urls = {}; (u.data || []).forEach(function (x) { if (x.signedUrl) urls[x.path] = x.signedUrl; });
        $("payList").innerHTML = list.map(function (a) {
          var b = a.fc_bookings || {}, ex = a.extraction || {}, bad = (a.reasons || []).map(function (k) { var key = String(k).split(":")[0]; return WHY[key] || k; });
          var times = (b.fc_booking_slots || []).map(function (s) { return h12(s.slot_time); }).sort().join(", ");
          return '<div class="form-card" style="margin-bottom:10px;display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start">' +
            (urls[a.screenshot_path] ? '<img src="' + esc(urls[a.screenshot_path]) + '" data-shot="' + esc(a.screenshot_path) + '" alt="Screenshot" style="width:110px;max-height:200px;object-fit:cover;border:2px solid var(--color-ink);border-radius:10px;cursor:zoom-in">' : '<div class="muted" style="width:110px">No picture</div>') +
            '<div style="flex:1;min-width:200px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>' + esc(b.name || "?") + " · " + esc(b.phone || "") + '</b><span class="status ' + (a.passed ? "ready" : "cancelled") + '">' + (a.passed ? "Passed" : "Rejected") + "</span></div>" +
            "<small>" + new Date(a.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " · " + esc(times) + " · should pay " + bd(b.amount_fils || 0) + "</small>" +
            (ex && (ex.amount_bhd != null || ex.beneficiary_iban) ? "<p style=\"margin-top:6px\"><small>Checker read: <b>" + esc(ex.amount_bhd != null ? ex.amount_bhd + " " + (ex.currency || "") : "?") + "</b> to <b>" + esc(ex.beneficiary_iban || "?") + "</b> at " + esc(ex.transaction_datetime || "?") + (ex.sender_name ? " from " + esc(ex.sender_name) : "") + (ex.reference ? " · ref " + esc(ex.reference) : "") + "</small></p>" : "") +
            (!a.passed && bad.length ? '<p class="err" style="min-height:0;margin-top:4px">' + esc(bad.join(", ")) + "</p>" : "") + "</div></div>";
        }).join("");
      });
    });
  }

  /* ---- Views ---- */
  function loadViews() {
    var since = new Date(Date.now() - 30 * 864e5).toISOString();
    sb.from("page_views").select("visitor_id,path,device,at").gte("at", since).order("at", { ascending: false }).limit(5000).then(function (r) {
      var v = r.data || [], uniq = {}, days = {}, paths = {};
      v.forEach(function (x) { uniq[x.visitor_id] = 1; var d = x.at.slice(0, 10); days[d] = (days[d] || 0) + 1; paths[x.path] = (paths[x.path] || 0) + 1; });
      var today = new Date().toISOString().slice(0, 10);
      $("viewStats").innerHTML = stat(v.length, "Views (30 days)") + stat(Object.keys(uniq).length, "Visitors") + stat(days[today] || 0, "Views today") + stat(paths["/book.html"] || paths["/detention-club/book.html"] || 0, "Booking page views");
      $("viewTable").innerHTML = "<tr><th>Day</th><th>Views</th></tr>" + Object.keys(days).sort().reverse().map(function (d) { return "<tr><td>" + d + "</td><td>" + days[d] + "</td></tr>"; }).join("");
    });
  }

  /* ---- Settings ---- */
  function fillSettings() {
    if (document.activeElement && $("p_settings").contains(document.activeElement)) return;
    $("sDate").value = S.event_date; $("sStart").value = S.start_time; $("sEnd").value = S.end_time; $("sPrice").value = S.price_fils; $("sCons").value = S.consoles;
    $("sIban").value = S.iban; $("sAcc").value = S.account_name; $("sOpen").checked = S.bookings_open; $("sCash").checked = S.cash_enabled; $("sBen").checked = S.benefit_enabled;
    $("sTc").value = S.terms_cash; $("sTb").value = S.terms_benefit;
  }
  $("sBtn").addEventListener("click", function () {
    $("sErr").textContent = "";
    var iban = $("sIban").value.replace(/\s+/g, "").toUpperCase();
    if ($("sBen").checked && !/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(iban)) { $("sErr").textContent = "Enter a valid IBAN before allowing Benefit."; return; }
    sb.from("fc_settings").update({ event_date: $("sDate").value, start_time: $("sStart").value, end_time: $("sEnd").value, price_fils: +$("sPrice").value, consoles: +$("sCons").value, iban: iban, account_name: $("sAcc").value.trim(),
      bookings_open: $("sOpen").checked, cash_enabled: $("sCash").checked, benefit_enabled: $("sBen").checked, terms_cash: $("sTc").value, terms_benefit: $("sTb").value }).eq("id", 1).then(function (r) {
      if (r.error) $("sErr").textContent = r.error.message; else { toast("Saved"); load(); }
    });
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
        var s = Math.min(1, 1500 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = img.width * s; c.height = img.height * s; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        sb.functions.invoke("verify-payments", { body: { dry_run: true, image_base64: c.toDataURL("image/jpeg", .88).split(",")[1], media_type: "image/jpeg", expected_fils: S.price_fils } }).then(function (r) { $("tOut").textContent = JSON.stringify(r.data || r.error, null, 2); });
      }; img.src = rd.result;
    }; rd.readAsDataURL(f);
  });
})();
