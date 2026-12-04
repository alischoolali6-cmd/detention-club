/* FC 27 booking page: pick match times (6-minute matches), pay cash or Benefit (screenshot checked by Claude on the server). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var KEY = "dc_fc_booking";
  var STATUS = { booked: "Booked", checked_in: "Checked in", completed: "Finished", pending_payment: "Waiting for payment", expired: "Expired", cancelled: "Cancelled", no_show: "Missed" };
  var cfg = null, avail = [], selected = [], hold = null, shot = null, timerT = null, pollT = null, busy = false;

  DC.mountChrome();
  DC.logView();

  function esc(s) { return DC.esc(s); }
  function bd(f) { return (Number(f) / 1000).toFixed(3) + " BD"; }
  function toast(m) { var t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600); }
  function hhmm(t) { var p = t.split(":"), h = +p[0], m = p[1]; return (h % 12 || 12) + ":" + m; }
  function ampm(t) { return +t.split(":")[0] >= 12 ? "PM" : "AM"; }
  function fmt12(t) { return hhmm(t) + " " + ampm(t); }
  function addMin(t, n) { var p = t.split(":"), x = (+p[0]) * 60 + (+p[1]) + n; return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0"); }
  function range(t) { return fmt12(t); }
  function longDate(d) { try { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); } catch (e) { return d; } }
  function errText(e) { return ((e && e.message) || "Something went wrong. Please try again.").replace(/^.*?:\s*/, ""); }
  function method() { var r = document.querySelector('input[name="method"]:checked'); return r ? r.value : null; }
  function amount() { return selected.length * cfg.price_fils; }
  function ibanPretty(s) { return String(s || "").replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim(); }

  /* ---------- start ---------- */
  function ready() { return !!(DC.sb && window.DC_CONFIG && DC_CONFIG.bookingEnabled); }

  function init() {
    $("notReady").hidden = true;
    if (!ready()) { showNotReady(); return Promise.resolve(); }
    return DC.sb.rpc("fc_get_config").then(function (r) {
      if (r.error || !r.data) { showNotReady(); return; }
      cfg = r.data;
      fillStatic();
      if (!cfg.bookings_open) { $("notReady").textContent = "Booking is closed right now. You can still walk up to the PlayStation corner."; $("notReady").hidden = false; return; }
      $("fCC").innerHTML = (window.DC_COUNTRIES || [["Bahrain", "+973"]]).map(function (c) { return '<option value="' + c[1] + '"' + (c[0] === "Bahrain" ? " selected" : "") + ">" + esc(c[0]) + " (" + c[1] + ")</option>"; }).join("");
      $("optCash").classList.toggle("is-off", !cfg.cash_enabled);
      $("optCash").querySelector("input").disabled = !cfg.cash_enabled;
      $("optBenefit").classList.toggle("is-off", !cfg.benefit_enabled);
      $("optBenefit").querySelector("input").disabled = !cfg.benefit_enabled;
      if (!cfg.benefit_enabled) $("optBenefit").querySelector("small").textContent = "Not available right now";
      $("holdInfo").textContent = "When you press the button, your times are held for " + cfg.hold_minutes + " minutes. You must send the money and upload the screenshot within " + cfg.hold_minutes + " minutes, or your booking will be cancelled."; $("cashText").textContent = cfg.terms_cash; $("benefitText").textContent = cfg.terms_benefit; $("agreeReminder").textContent = "By pressing OK you confirm your agreement: " + cfg.terms_benefit;
      $("ibanText").textContent = ibanPretty(cfg.iban); $("accName").textContent = cfg.account_name ? "Account name: " + cfg.account_name : "";
      $("formArea").hidden = false; $("findArea").hidden = false;
      return loadSlots().then(resume);
    }, showNotReady);
  }
  window.__fcInit = init;

  function showNotReady() { $("notReady").hidden = false; $("formArea").hidden = true; $("fcChips").innerHTML = ""; }

  function fillStatic() {
    var chips = [longDate(cfg.event_date), "6-minute matches", fmt12(cfg.start_time) + " – " + fmt12(cfg.end_time), bd(cfg.price_fils).replace(/^0\.5.*/, "500 fils") + " per match", "Quest School"];
    $("fcChips").innerHTML = chips.map(function (c) { return '<span class="fc-chip">' + esc(c) + "</span>"; }).join("");
    $("rulePrice").textContent = cfg.price_fils < 1000 ? cfg.price_fils + " fils" : bd(cfg.price_fils);
    $("ruleHours").textContent = fmt12(cfg.start_time) + " to " + fmt12(cfg.end_time); $("ruleDate").textContent = longDate(cfg.event_date);
    $("slotHelp").textContent = "Tap the times you want. You can pick up to " + cfg.max_slots_per_booking + " times.";
  }

  /* ---------- times ---------- */
  function loadSlots() {
    return DC.sb.rpc("fc_slot_availability").then(function (r) {
      if (r.error || !r.data) return;
      avail = r.data.slots || [];
      selected = selected.filter(function (t) { return avail.some(function (s) { return s.time === t && s.available; }); });
      renderSlots();
    });
  }
  function renderSlots() {
    var locked = !!hold;
    $("slotGrid").innerHTML = avail.map(function (s) {
      var on = selected.indexOf(s.time) > -1, off = !s.available && !on;
      return '<button type="button" class="fc-slot' + (on ? " is-on" : "") + (off ? " is-off" : "") + '" data-t="' + s.time + '" aria-pressed="' + on + '"' + (off || locked ? " disabled" : "") + ">" +
        "<b>" + hhmm(s.time) + "</b><small>" + ampm(s.time) + "</small></button>";
    }).join("");
    var n = selected.length;
    var sum = n ? "<b>" + n + " match" + (n > 1 ? "es" : "") + "</b> · " + selected.map(range).join(", ") + " · <b>" + bd(amount()) + "</b>" : "No time selected yet.";
    $("summary").innerHTML = sum; document.querySelectorAll("[data-sum]").forEach(function (x) { x.innerHTML = sum; });
    $("payAmount").textContent = bd(amount()); $("payAmount2").textContent = bd(hold ? hold.amount_fils : amount());
  }
  $("slotGrid").addEventListener("click", function (e) {
    var b = e.target.closest(".fc-slot"); if (!b || hold) return;
    var t = b.dataset.t, i = selected.indexOf(t);
    if (i > -1) selected.splice(i, 1);
    else { if (selected.length >= cfg.max_slots_per_booking) { toast("You can book up to " + cfg.max_slots_per_booking + " sessions at once."); return; } selected.push(t); selected.sort(); }
    renderSlots();
  });
  function startPolling() { clearInterval(pollT); pollT = setInterval(function () { if (!hold && $("doneArea").hidden && ready() && cfg) loadSlots(); }, 30000); }

  /* ---------- payment method ---------- */
  /* ---------- steps ---------- */
  function go(step) {
    document.querySelectorAll("#formArea [data-step]").forEach(function (x) { x.hidden = x.dataset.step !== String(step); });
    var n = step === "cash" || step === "benefit" ? 4 : +step;
    ["fcIntro", "fcChips", "fcGood"].forEach(function (id) { $(id).hidden = n !== 1; });
    document.querySelectorAll("#stepBar li").forEach(function (li) { var k = +li.dataset.s; li.className = k < n ? "is-done" : k === n ? "is-on" : ""; });
    $("formArea").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  $("next1").addEventListener("click", function () { if (!selected.length) { toast("Pick at least one time first."); return; } go(2); });
  $("next2").addEventListener("click", function () {
    $("err2").textContent = "";
    if ($("fName").value.trim().length < 2) { $("err2").textContent = "Please enter your name."; return; }
    if ($("fPhone").value.replace(/[^0-9]/g, "").length < 6) { $("err2").textContent = "Please enter your phone number."; return; }
    go(3);
  });
  document.querySelectorAll("[data-back]").forEach(function (b) { b.addEventListener("click", function () { if (!hold) go(b.dataset.back); }); });
  document.querySelectorAll('input[name="method"]').forEach(function (r) {
    r.addEventListener("click", function () {
      if (r.disabled) return;
      go(r.value);
      if (r.value === "benefit") $("payAmount").textContent = bd(amount());
    });
  });
  $("copyIban").addEventListener("click", function () {
    var t = String(cfg.iban).replace(/\s+/g, "");
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast("IBAN copied"); }, function () { toast("Press and hold the IBAN to copy it"); });
  });

  function phoneValue() { return $("fCC").value + $("fPhone").value.replace(/[^0-9]/g, ""); }
  function commonError() {
    if (!selected.length) return "Please pick at least one time.";
    if ($("fName").value.trim().length < 2) return "Please enter your name.";
    if ($("fPhone").value.replace(/[^0-9]/g, "").length < 6) return "Please enter your phone number.";
    return null;
  }

  /* ---------- cash ---------- */
  $("cashBtn").addEventListener("click", function () {
    var err = $("cashErr"); err.textContent = "";
    var c = commonError(); if (c) { err.textContent = c; return; }
    if (!$("cashAgree").checked) { err.textContent = "Please tick the agreement box."; return; }
    if (busy) return; busy = true; $("cashBtn").disabled = true; $("cashBtn").textContent = "Booking…";
    DC.sb.rpc("fc_create_booking", { p_name: $("fName").value.trim(), p_phone: phoneValue(), p_method: "cash", p_slots: selected, p_agree: true }).then(function (r) {
      busy = false; $("cashBtn").disabled = false; $("cashBtn").textContent = "Book my sessions";
      if (r.error) { err.textContent = errText(r.error); loadSlots(); return; }
      remember({ phone: phoneValue() });
      showDone({ phone: phoneValue(), method: "cash", amount_fils: r.data.amount_fils, slots: r.data.slots, date: r.data.date });
    });
  });

  /* ---------- Benefit: hold the times first ---------- */
  $("holdBtn").addEventListener("click", function () {
    var err = $("benefitErr"); err.textContent = "";
    var c = commonError(); if (c) { err.textContent = c; return; }
    if (!$("benefitAgree").checked) { err.textContent = "Please tick the agreement box."; return; }
    if (busy) return; busy = true; $("holdBtn").disabled = true; $("holdBtn").textContent = "Holding your times…";
    DC.sb.rpc("fc_create_booking", { p_name: $("fName").value.trim(), p_phone: phoneValue(), p_method: "benefit", p_slots: selected, p_agree: true }).then(function (r) {
      busy = false; $("holdBtn").disabled = false; $("holdBtn").textContent = "Hold my times and pay now";
      if (r.error) { err.textContent = errText(r.error); loadSlots(); return; }
      remember({ code: r.data.code, token: r.data.claim_token, phone: phoneValue() });
      enterPaying({ code: r.data.code, token: r.data.claim_token, amount_fils: r.data.amount_fils, hold_expires_at: r.data.hold_expires_at, slots: r.data.slots });
    });
  });

  function enterPaying(h) {
    hold = h; selected = h.slots.slice();
    $("formArea").hidden = false; $("doneArea").hidden = true;
    var r = document.querySelector('input[name="method"][value="benefit"]'); r.checked = true; go("benefit"); $("backBen").hidden = true;
    $("holdBtn").hidden = true; $("benefitAgree").checked = true; $("benefitAgree").disabled = true; $("benefitText").parentElement.hidden = true; $("holdInfo").hidden = true;
    $("uploadBox").hidden = false; lockForm(true); renderSlots(); tick(); clearInterval(timerT); timerT = setInterval(tick, 1000);
  }
  function lockForm(on) { ["fName", "fPhone", "fCC"].forEach(function (id) { $(id).disabled = on; }); document.querySelectorAll('input[name="method"]').forEach(function (x) { x.disabled = on || (x.value === "cash" ? !cfg.cash_enabled : !cfg.benefit_enabled); }); }
  function tick() {
    if (!hold) return;
    var left = Math.floor((new Date(hold.hold_expires_at).getTime() - Date.now()) / 1000);
    if (left <= 0) { expired(); return; }
    $("holdNotice").innerHTML = "You have <b class=\"fc-timer\">" + String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(left % 60).padStart(2, "0") + "</b> to send the money and upload the screenshot, or your booking will be cancelled.";
  }
  function expired() {
    clearInterval(timerT); try { localStorage.removeItem(KEY); } catch (e) {}
    hold = null; shot = null; lockForm(false); $("uploadBox").hidden = true; $("backBen").hidden = false; $("holdBtn").hidden = false; $("benefitAgree").disabled = false; $("benefitAgree").checked = false; $("benefitText").parentElement.hidden = false; $("holdInfo").hidden = false;
    $("benefitErr").textContent = "Your held times ran out. Please pick your times again."; $("shotFile").value = ""; $("shotPreview").hidden = true; $("okBtn").disabled = true;
    loadSlots();
  }

  /* ---------- screenshot ---------- */
  $("shotFile").addEventListener("change", function () {
    var f = this.files[0]; shot = null; $("okBtn").disabled = true; $("shotPreview").hidden = true; $("checkResult").innerHTML = "";
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { $("checkResult").innerHTML = '<p class="err">Please choose a PNG or JPG screenshot.</p>'; return; }
    var img = new Image(), url = URL.createObjectURL(f);
    img.onload = function () {
      var max = 1500, s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      var data = c.toDataURL("image/jpeg", 0.88);
      shot = { media_type: "image/jpeg", base64: data.split(",")[1] };
      $("shotPreview").src = data; $("shotPreview").hidden = false; $("okBtn").disabled = !hold;
    };
    img.onerror = function () { $("checkResult").innerHTML = '<p class="err">We could not open that image. Please try another screenshot.</p>'; };
    img.src = url;
  });

  $("okBtn").addEventListener("click", function () {
    if (!hold || !shot || busy) return;
    busy = true; $("okBtn").disabled = true; $("okBtn").textContent = "Checking your payment…";
    $("checkResult").innerHTML = '<div class="fc-checking" role="status"><span class="fc-spin" aria-hidden="true"></span><span><b>Confirming your payment…</b><br><small>Checking the amount, the IBAN and the time. Please wait and do not close this page.</small></span></div>';
    var back = function () { busy = false; $("okBtn").textContent = "OK, check my payment"; $("okBtn").disabled = !shot; };
    DC.sb.functions.invoke("verify-payments", { body: { code: hold.code, token: hold.token, image_base64: shot.base64, media_type: shot.media_type } }).then(function (r) {
      var d = r.data;
      if (r.error || !d) { $("checkResult").innerHTML = '<p class="err">We could not reach the payment checker. Check your internet and try again.</p>'; back(); return; }
      if (d.ok) { finishBenefit(); return; }
      if (d.error === "rejected") {
        $("checkResult").innerHTML = '<div class="notice" style="background:var(--color-paper-2)"><b>We could not confirm this payment.</b><ul style="margin:6px 0 0;padding-left:1.1rem">' +
          (d.reasons || []).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" + (d.attempts_left != null ? "<p style=\"margin-top:6px\">" + (d.attempts_left > 0 ? "You have " + d.attempts_left + " more " + (d.attempts_left === 1 ? "try" : "tries") + "." : "You have no tries left. Please see our staff at the stall.") + "</p>" : "") + "</div>";
        $("shotFile").value = ""; shot = null; $("shotPreview").hidden = true; busy = false; $("okBtn").textContent = "OK, check my payment"; $("okBtn").disabled = true; return;
      }
      if (d.error === "not_pending") { $("checkResult").innerHTML = '<p class="err">' + esc(d.message) + "</p>"; expired(); busy = false; $("okBtn").textContent = "OK, check my payment"; return; }
      $("checkResult").innerHTML = '<p class="err">' + esc(d.message || "Something went wrong. Please try again.") + "</p>"; back();
    }, function () { $("checkResult").innerHTML = '<p class="err">We could not reach the payment checker. Check your internet and try again.</p>'; back(); });
  });

  function finishBenefit() {
    DC.sb.rpc("fc_my_booking", { p_code: hold.code, p_token: hold.token }).then(function (r) {
      var b = r.data || {}; clearInterval(timerT);
      remember({ phone: phoneValue() }); var ph = phoneValue(); hold = null; lockForm(false); busy = false; $("okBtn").textContent = "OK, check my payment";
      showDone({ phone: ph, method: "benefit", amount_fils: b.amount_fils, slots: b.slots, date: b.date, checked: true });
    });
  }

  /* ---------- result ---------- */
  function showDone(b) {
    $("formArea").hidden = true; $("doneArea").hidden = false; $("findArea").hidden = false;
    ["fcIntro", "fcChips", "fcGood"].forEach(function (id) { $(id).hidden = true; });
    $("doneTitle").textContent = b.checked ? "You have been booked!" : "Your spots are booked!";
    $("doneLine").textContent = b.checked ? "Your payment was checked and confirmed. Thank you!" : "Pay " + bd(b.amount_fils) + " in cash at the PlayStation corner.";
    $("donePhone").textContent = "Booked under " + b.phone;
    $("doneSlots").innerHTML = (b.slots || []).map(function (t) { return "<li><span>" + esc(longDate(b.date)) + "</span><span><b>" + esc(range(t)) + "</b></span></li>"; }).join("");
    $("doneNote").textContent = b.checked
      ? "Tell us your phone number at the PlayStation corner. If you arrive later than your time while other people are playing, there is no refund."
      : "Tell us your phone number at the PlayStation corner. Please be on time: if you are more than 2 minutes late, other people can take your spot.";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  $("newBooking").addEventListener("click", function () {
    try { localStorage.removeItem(KEY); } catch (e) {}
    selected = []; hold = null; $("doneArea").hidden = true; $("formArea").hidden = false; $("backBen").hidden = false; go(1);
    $("cashAgree").checked = false; $("benefitAgree").checked = false; loadSlots();
  });

  function remember(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
  function resume() {
    var s = null; try { s = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
    startPolling();
    if (s && s.phone) $("findPhone").value = s.phone;
    if (!s || !s.code || !s.token) return;
    return DC.sb.rpc("fc_my_booking", { p_code: s.code, p_token: s.token }).then(function (r) {
      var b = r.data; if (!b) { try { localStorage.removeItem(KEY); } catch (e) {} return; }
      if (b.status === "pending_payment" && new Date(b.hold_expires_at) > new Date()) enterPaying({ code: b.code, token: s.token, amount_fils: b.amount_fils, hold_expires_at: b.hold_expires_at, slots: b.slots });
      else if (b.status === "booked" || b.status === "checked_in") showDone({ phone: s.phone || "your phone number", method: b.method, amount_fils: b.amount_fils, slots: b.slots, date: b.date, checked: b.method === "benefit" && b.paid });
      else { try { localStorage.removeItem(KEY); } catch (e) {} }
    });
  }

  /* ---------- find my booking ---------- */
  function findBookings() {
    $("findErr").textContent = ""; $("findResult").innerHTML = "";
    var phone = $("findPhone").value;
    return DC.sb.rpc("fc_lookup_phone", { p_phone: phone }).then(function (r) {
      var list = r.data || [];
      if (r.error || !list.length) { $("findErr").textContent = "We could not find a booking with that phone number."; return; }
      $("findResult").innerHTML = list.map(function (b) {
        var canCancel = b.method === "cash" && b.status === "booked" && !b.paid;
        return '<div class="form-card" style="max-width:30rem;margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><b>' + esc(b.name) + '</b><span class="status ' + (b.status === "booked" || b.status === "checked_in" ? "ready" : "received") + '">' + esc(STATUS[b.status] || b.status) + "</span></div><p>" + (b.method === "cash" ? "Cash" : "Benefit") + " · " + bd(b.amount_fils) + (b.paid ? " · paid" : "") + '</p><ul class="items-list">' +
          (b.slots || []).map(function (t) { return "<li><span>" + esc(longDate(b.date)) + "</span><span><b>" + esc(range(t)) + "</b></span></li>"; }).join("") + "</ul>" +
          (canCancel ? '<button type="button" class="btn btn--ghost btn--sm" data-cancel="' + esc(b.id) + '" data-paid="' + (b.paid ? 1 : 0) + '" style="margin-top:8px">Cancel this booking</button>' : (b.method === "benefit" && b.status === "booked" ? '<p class="stock-note" style="margin-top:8px">Benefit bookings cannot be cancelled (no refund).</p>' : "")) + "</div>";
      }).join("");
    });
  }
  $("findForm").addEventListener("submit", function (e) { e.preventDefault(); findBookings(); });
  $("findResult").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-cancel]"); if (!btn) return;
    if (!confirm("Cancel this booking? Your time will be given to someone else.")) return;
    var name = prompt("To confirm, type the name you booked with:"); if (!name) return;
    btn.disabled = true; btn.textContent = "Cancelling…";
    DC.sb.rpc("fc_cancel_booking", { p_id: btn.dataset.cancel, p_phone: $("findPhone").value, p_name: name }).then(function (r) {
      if (r.error) { btn.disabled = false; btn.textContent = "Cancel this booking"; toast(errText(r.error)); return; }
      toast("Your booking was cancelled"); try { localStorage.removeItem(KEY); } catch (e2) {} findBookings(); if (!$("formArea").hidden) loadSlots();
    });
  });

  init();
})();
