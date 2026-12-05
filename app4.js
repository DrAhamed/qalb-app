// ============================================================
// Qalb Health — v6 app, part 2: Heart, Plan, Care, Me, Ask Qalb, install guide, tour, reminders
// ============================================================

// ---------------- reminders / push ----------------
async function v6EnablePush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { ok: false, msg: deviceOS() === "ios" && !isStandalone() ? "On iPhone, add Qalb to your Home Screen first, then open it from there." : "This browser does not support notifications." };
  }
  if (typeof VAPID_PUBLIC_KEY === "undefined" || !VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY.startsWith("YOUR_")) return { ok: false, msg: "Notifications are not set up yet." };
  try {
    const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (perm !== "granted") return { ok: false, msg: "Notifications are blocked. Allow them in your browser's site settings, then try again." };
    await navigator.serviceWorker.register("service-worker.js");
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
    const j = sub.toJSON();
    await sb.from("push_subscriptions").delete().eq("endpoint", j.endpoint).eq("user_id", currentProfile.id);
    const { error } = await sb.from("push_subscriptions").insert({ user_id: currentProfile.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
    if (error) return { ok: false, msg: "Could not save this device: " + error.message };
    await sb.from("health_profiles").update({ reminders_on: true }).eq("user_id", currentProfile.id);
    V6.health.reminders_on = true;
    return { ok: true, msg: "Reminders are on for this phone." };
  } catch (e) { console.error(e); return { ok: false, msg: "Could not turn on notifications: " + (e.message || e) }; }
}
ACT.enableReminders = async () => {
  if (deviceOS() === "ios" && !isStandalone()) { toast("On iPhone, add Qalb to your Home Screen first."); return ACT.installGuide(); }
  const r = await v6EnablePush(); toast(r.msg); renderTab();
};

// ============================================================
// HEART
// ============================================================
const REPORT_TYPES = [["lipid", "Lipid profile (cholesterol)"], ["hba1c", "HbA1c (blood sugar)"], ["creatinine", "Serum creatinine / eGFR (kidney)"], ["other", "Other report"]];
function reportStatus(type) {
  const have = type === "lipid" ? V6.labs?.total_cholesterol != null : type === "hba1c" ? V6.labs?.hba1c != null : V6.labs?.creatinine != null;
  if (have) return ["Added", "ok"];
  if (V6.docs.some((d) => d.report_type === type)) return ["With our team", "mid"];
  return ["Not yet", "low"];
}
const PART_HINT = { diet: "Do the weekly food check", activity: "Log a few days", nicotine: "", sleep: "Log a few nights", bmi: "", lipids: "Add your lipid report", glucose: "Add your HbA1c report", bp: "Add a blood pressure reading" };
function userAge() { const h = V6.health || {}; return h.birth_year ? new Date().getFullYear() - h.birth_year : h.age; }

function renderHeart() {
  const s = V6.hhs, r = V6.risk, settling = inSettlingPeriod();
  const trend = trendLine(V6.snaps, settling);
  const hero = `<div class="v6-card"><div class="v6-between"><div class="v6-small" style="font-weight:700">Heart Health Score</div>${s.count < 8 ? `<span class="v6-pill">${s.count} of 8 parts so far</span>` : ""}</div>
    <div class="v6-hhs">${s.hhs ?? "-"}<span style="font-size:22px;color:#5A6F77;font-weight:700"> / 100</span></div>
    <div style="font-size:18px;font-weight:700">${s.hhs == null ? "Log a few days to see your score" : hhsBandWord(s.hhs)}</div>
    <div class="v6-sub" style="margin-top:6px">${esc(trend)}</div>
    ${settling ? `<div class="v6-tint" style="margin-top:10px">Day ${dayNumber()} of ${SETTLING_DAYS}. We are learning your usual week, so your score will not move around yet.</div>` : ""}
    <div style="display:flex;flex-direction:column;gap:10px;margin-top:14px">
      ${[["Habits", s.habits], ["Numbers", s.numbers]].map(([l, v]) => `<div><div class="v6-between"><strong>${l}</strong><strong>${v ?? "-"}</strong></div><div class="v6-bar"><i style="width:${v ?? 0}%"></i></div></div>`).join("")}
    </div></div>`;
  const parts = `<div class="v6-card"><div class="v6-h2" style="margin-bottom:6px">What makes up your score</div>
    ${HHS_PARTS.map((p) => { const v = s.parts[p.key]; const open = V6.part === p.key;
      return `<button data-act="partOpen" data-v="${p.key}" style="width:100%;text-align:left;background:none;border:0;padding:8px 0;min-height:48px;cursor:pointer;font:inherit;color:inherit">
        <div class="v6-between"><span style="font-weight:700">${p.label}</span><span style="font-weight:800">${v ?? "<span class='v6-small'>" + esc(PART_HINT[p.key] || "Not yet") + "</span>"}</span></div>
        <div class="v6-bar" style="margin-top:4px"><i style="width:${v ?? 0}%"></i></div></button>
        ${open ? `<div class="v6-tint" style="margin-bottom:6px">${esc(partNote(p.key, v))}</div>` : ""}`; }).join("")}</div>`;
  return `<div class="v6-pad"><h1 class="v6-h1">Your heart</h1>${hero}${parts}${riskCard(r)}${reportsCard()}
    <button class="v6-btn ghost" data-act="howCalc" style="align-self:flex-start">How we calculate this</button></div>`;
}
ACT.toToday = () => { V6.tab = "today"; renderTabs(); renderTab(); };
ACT.partOpen = (el) => { V6.part = V6.part === el.dataset.v ? null : el.dataset.v; renderTab(); };
function riskCard(r) {
  const age = userAge();
  if (age != null && age > 79) return "";
  if (age != null && age < 30) return `<div class="v6-card"><div class="v6-h2">Next step</div><p class="v6-sub">Add your lab reports. They sharpen your Heart Health Score and show us the full picture.</p><button class="v6-btn sec" data-act="uploadOpen">Add a lab report</button></div>`;
  if (r.state === "specialist") return `<div class="v6-card"><div class="v6-h2">Heart Risk Score</div><p class="v6-sub">Because of your earlier heart event, a specialist is the right person to follow your heart. A score is not the best tool for you.</p><button class="v6-btn sec" data-act="askDoc">Talk to a doctor</button></div>`;
  if (r.state === "needs_bp") return `<div class="v6-card"><div class="v6-between"><div class="v6-h2">Heart Risk Score</div><span class="v6-pill">10-year estimate</span></div><p class="v6-sub" style="margin-top:6px">Your lab reports are in. One more thing: add a blood pressure reading on the Today tab (under "Add a blood pressure reading") and your Heart Risk Score will appear.</p><button class="v6-btn sec" data-act="toToday">Go to Today</button></div>`;
  if (r.state !== "ok") return `<div class="v6-card"><div class="v6-between"><div class="v6-h2">Heart Risk Score</div><span class="v6-pill">10-year estimate</span></div><p class="v6-sub" style="margin-top:6px">Your Heart Risk Score appears once your lab reports are in: lipid profile, HbA1c and serum creatinine.</p><button class="v6-btn sec" data-act="uploadOpen">Add a lab report</button></div>`;
  const idx = RISK_BANDS.findIndex((b) => b.key === r.band);
  const n = Math.round(r.pct);
  return `<div class="v6-card"><div class="v6-between"><div class="v6-small" style="font-weight:700">Heart Risk Score</div><span class="v6-pill">10-year estimate</span></div>
    <div style="font-size:30px;font-weight:800;letter-spacing:-.6px;margin-top:6px">${r.pct.toFixed(1)}% <span style="font-size:18px;color:#3F565E">${RISK_BANDS[idx].label}</span></div>
    <div class="v6-band">${RISK_BANDS.map((b, i) => `<i style="background:${b.color};${i === idx ? "box-shadow:0 0 0 3px #fff,0 0 0 5px #1E2D33" : ""}"></i>`).join("")}</div>
    <div class="v6-bandlab">${RISK_BANDS.map((b, i) => `<div style="${i === idx ? "color:#1E2D33" : ""}">${b.label}</div>`).join("")}</div>
    <div style="font-weight:700;margin-top:12px">${n < 1 ? "Out of 100 people like you, fewer than 1 may have a heart event in 10 years." : `Out of 100 people like you, about ${n} may have a heart event in 10 years.`}</div>
    <p class="v6-sub" style="margin-top:8px">Your estimate updates when your lab reports change, not day to day. Your habits move the Heart Health Score faster.</p></div>`;
}
function reportsCard() {
  return `<div class="v6-card" id="v6-reports" style="display:flex;flex-direction:column;gap:10px"><div class="v6-h2">Your reports</div>
    <p class="v6-sub">Upload a photo or PDF. Our team reads the values for you, so you never type them.</p>
    ${REPORT_TYPES.slice(0, 3).map(([k, l]) => { const [w, c] = reportStatus(k); return `<div class="v6-between"><span>${esc(l)}</span><span class="v6-status ${c}">${w}</span></div>`; }).join("")}
    <button class="v6-btn sec" data-act="uploadOpen">Add a report</button>
    ${V6.docs.length ? `<div class="v6-small">${V6.docs.length} uploaded. Your patient code: <strong>${esc(currentProfile.patient_code || "-")}</strong></div>` : ""}</div>`;
}
ACT.uploadOpen = () => {
  V6.up = V6.up || { type: "lipid" };
  openSheet(`<div class="v6-between"><h2 class="v6-h2">Add a report</h2><button class="v6-btn ghost" data-act="closeSheet">Close</button></div>
    <div><label class="v6-label">Which report?</label>${chips(REPORT_TYPES, V6.up.type, "upType")}</div>
    <div><label class="v6-label">Report date</label><input type="date" id="up-date" max="${todayStr()}"></div>
    <div><label class="v6-label">Report ID printed on the report</label><input type="text" id="up-id" placeholder="e.g. LAB-2026-004812"></div>
    <div><label class="v6-label">Photo or PDF</label><input type="file" id="up-file" accept="image/*,.pdf"></div>
    <div class="v6-tint">Your patient code is <strong>${esc(currentProfile.patient_code || "-")}</strong>. Keep it handy if a lab asks.</div>
    <button class="v6-btn" data-act="upSave">Upload</button><div id="up-status" class="v6-small"></div>`);
};
ACT.upType = (el) => { V6.up.type = el.dataset.v; const d = $("up-date")?.value, i = $("up-id")?.value; ACT.uploadOpen(); if (d) $("up-date").value = d; if (i) $("up-id").value = i; };
ACT.upSave = async (btn) => {
  const f = $("up-file").files[0], st = $("up-status");
  if (!f) { st.textContent = "Choose a photo or PDF first."; return; }
  if (f.size > 10 * 1024 * 1024) { st.textContent = "That file is over 10 MB. Please send a smaller photo."; return; }
  btn.disabled = true; st.textContent = "Uploading...";
  const safe = f.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${currentProfile.id}/${Date.now()}_${safe}`;
  const { error: ue } = await sb.storage.from("documents").upload(path, f);
  if (ue) { btn.disabled = false; st.textContent = "Upload failed: " + ue.message; return; }
  const { data: pub } = sb.storage.from("documents").getPublicUrl(path);
  const label = REPORT_TYPES.find((x) => x[0] === V6.up.type)[1];
  const { error } = await sb.from("documents").insert({ user_id: currentProfile.id, file_url: pub.publicUrl, label, needs_entry: true,
    report_type: V6.up.type, report_id: $("up-id").value.trim() || null, report_date: $("up-date").value || null });
  btn.disabled = false;
  if (error) { st.textContent = "Could not save: " + error.message; return; }
  closeSheet(); await loadAll(); renderTab(); toast("Received. Our team will add the values and your score will update.");
};
ACT.howCalc = () => openSheet(`<div class="v6-between"><h2 class="v6-h2">How we calculate this</h2><button class="v6-btn ghost" data-act="closeSheet">Close</button></div>
  <div><strong>Heart Health Score</strong><div class="v6-sub">Qalb's own score, version ${HHS_VERSION}. It averages eight parts, each scored 0 to 100: food, activity, smoking, sleep, weight, cholesterol, blood sugar and blood pressure. It is built on the widely published eight-part approach to heart health. Habits move it quickly, numbers move it when new lab reports arrive. If we ever change the method, we will say so here.</div></div>
  <div><strong>Heart Risk Score</strong><div class="v6-sub">A 10-year estimate of heart and blood-vessel events, using the PREVENT equations published by the American Heart Association. It needs your age, sex, blood pressure, cholesterol, kidney function, diabetes, smoking and medicine details. It is a screening estimate, not a diagnosis.</div></div>
  <p class="v6-small">Neither score is a diagnosis. Please talk to a doctor about your own health.</p>`);

// ============================================================
// PLAN
// ============================================================
const PL = { step: 0, d: {} };
const TIMES = { morning: ["Morning", "07:00"], afternoon: ["Afternoon", "15:30"], evening: ["Evening", "18:30"] };
function planTargets() {
  const p = V6.plan; if (!p) return null;
  const lighter = p.lighter_week_start && p.lighter_week_start > addDaysStr(todayStr(), -7);
  const f = lighter ? 0.5 : 1;
  return { week: Math.round(p.days_per_week * p.minutes_each * f / 5) * 5, daily: p.minutes_each, sleep: Number(p.sleep_target) || 7.5, lighter };
}
function statusFor(pct, daysLogged) {
  if (daysLogged < 3) return ["Getting started", "mid"];
  return pct >= 0.8 ? ["On track", "ok"] : pct >= 0.5 ? ["Behind", "mid"] : ["Needs help", "low"];
}
function barChart(vals, labels, target, maxv) {
  const m = Math.max(maxv, ...vals.map((v) => v || 0), 1), H = 80;
  return `<div class="v6-bars">${target ? `<div class="v6-target" style="bottom:${16 + Math.round((target / m) * H)}px"></div>` : ""}${vals.map((v, i) => `<div><span>${v ?? ""}</span><i style="height:${v ? Math.max(3, Math.round((v / m) * H)) : 3}px;${v ? "" : "opacity:.25"}"></i><span>${labels[i]}</span></div>`).join("")}</div>`;
}
function followCard(t, rowsNow, doneNow) {
  const today = todayStr();
  const prevDays = Array.from({ length: 7 }, (_, i) => addDaysStr(today, i - 13)).map((d) => logFor(d));
  const prevMin = prevDays.reduce((s, r) => s + (r ? r.activity_minutes || 0 : 0), 0);
  const prevLogged = prevDays.filter(Boolean).length;
  const nowPct = Math.round((doneNow / Math.max(1, t.week)) * 100), prevPct = Math.round((prevMin / Math.max(1, t.week)) * 100);
  let msg;
  if (V6.logs.length < 3) msg = "Log a few days and we will show how closely you are following your plan.";
  else if (nowPct >= 80) msg = `You are following your plan well: ${Math.min(nowPct, 999)}% of this week's activity target. Keep going.`;
  else if (prevLogged >= 3 && prevPct - nowPct >= 15) msg = `You are drifting a little from your plan: ${nowPct}% this week, ${prevPct}% last week. That is normal. A shorter session today gets you back, or change the plan to suit your week.`;
  else msg = `You are at ${nowPct}% of this week's activity target. A little more movement brings you back on plan, or adjust the plan to fit your week.`;
  return `<div class="v6-card" style="display:flex;flex-direction:column;gap:8px"><div class="v6-h2">How you are following your plan</div><div>${esc(msg)}</div>
    ${nowPct < 80 && V6.logs.length >= 3 ? `<button class="v6-btn sec" style="min-height:44px" data-act="planStart" data-v="${V6.plan.source}">Adjust my plan</button>` : ""}
    <div class="v6-small">Your Heart Health Score is checked again 1 month after you start; this first month is a trial. Your Heart Risk Score updates after your blood reports, about every 6 months.</div></div>`;
}
function renderPlan() {
  if (!V6.plan) {
    return `<div class="v6-pad"><h1 class="v6-h1">Your plan</h1>
      <div class="v6-card" style="display:flex;flex-direction:column;gap:12px"><p class="v6-sub">Two minutes, and you will have a simple weekly plan with reminders at the times that suit you.</p>
        <button class="v6-btn" data-act="planStart" data-v="qalb">Build my plan with Qalb</button>
        <button class="v6-btn sec" data-act="planStart" data-v="self">I'll set my own targets</button></div></div>`;
  }
  const p = V6.plan, t = planTargets(), today = todayStr();
  const days = Array.from({ length: 7 }, (_, i) => addDaysStr(today, i - 6));
  const rows = days.map((d) => logFor(d));
  const actVals = rows.map((r) => (r ? r.activity_minutes || 0 : null));
  const sleepVals = rows.map((r) => (r && r.sleep_hours != null ? r.sleep_hours : null));
  const doneMin = actVals.reduce((s, v) => s + (v || 0), 0);
  const loggedDays = rows.filter(Boolean).length;
  const sleepLogged = sleepVals.filter((v) => v != null);
  const sleepAvg = sleepLogged.length ? sleepLogged.reduce((a, b) => a + b, 0) / sleepLogged.length : null;
  const aSt = statusFor(doneMin / Math.max(1, t.week), loggedDays);
  const sSt = sleepAvg == null ? ["Getting started", "mid"] : statusFor(sleepAvg / t.sleep, sleepLogged.length);
  const lab = days.map((d) => DOW[fmtDay(d).getUTCDay()][0]);
  const weekN = Math.floor(daysSince(p.started_on) / 7) + 1;
  const onb = V6.health.onboarded_at ? new Date(V6.health.onboarded_at) : new Date();
  const ms = [["End of month 1: your first progress snapshot", 28], ["6 months: repeat your lab reports", 183], ["12 months: your new Heart Risk Score", 365]].map(([l, n]) => {
    const dt = new Date(onb.getTime() + n * 864e5); return [l, dt, dt.getTime() < Date.now()]; });
  const weak = weakestHabits(V6.hhs.parts, 1)[0];
  const tips = [];
  if (aSt[1] !== "ok" && aSt[0] !== "Getting started") tips.push("A 10-minute walk after dinner closes most of the gap. Short sessions count.");
  if (sSt[1] !== "ok" && sSt[0] !== "Getting started") tips.push("Lights out 30 minutes earlier tonight is the easiest sleep win.");
  const times = TIMES[p.best_time] ? TIMES[p.best_time][0].toLowerCase() : p.best_time;
  return `<div class="v6-pad"><h1 class="v6-h1">Your plan</h1>
    <div class="v6-card" style="display:flex;flex-direction:column;gap:8px">
      <div style="font-size:19px;line-height:27px;font-weight:700">Move ${p.days_per_week} days a week for ${p.minutes_each} minutes, in the ${times}.${p.bed_time ? ` Lights out by ${p.bed_time.slice(0, 5)}.` : ""}</div>
      ${t.lighter ? `<div class="v6-warm">Lighter week is on. Your target is halved until it ends. Rest is part of the plan.</div>` : ""}
      <div class="v6-small">Reminders: ${V6.health.reminders_on ? "on" : "off"}${V6.health.reminder_activity_time ? ` &middot; activity ${V6.health.reminder_activity_time.slice(0, 5)}` : ""}${V6.health.checkin_time ? ` &middot; daily log ${V6.health.checkin_time.slice(0, 5)}` : ""}</div>
      <div class="v6-row"><button class="v6-btn sec" style="min-height:44px" data-act="lighter">${t.lighter ? "End lighter week" : "Take a lighter week"}</button><button class="v6-btn sec" style="min-height:44px" data-act="planStart" data-v="${p.source}">Edit plan</button></div></div>
    <div class="v6-card"><div class="v6-between"><div class="v6-h2">Activity</div><span class="v6-status ${aSt[1]}">${aSt[0]}</span></div>
      <div class="v6-sub">${doneMin} of ${t.week} minutes in the last 7 days</div>${barChart(actVals, lab, t.lighter ? Math.round(t.daily / 2) : t.daily, 60)}</div>
    <div class="v6-card"><div class="v6-between"><div class="v6-h2">Sleep</div><span class="v6-status ${sSt[1]}">${sSt[0]}</span></div>
      <div class="v6-sub">${sleepAvg == null ? "No nights logged yet" : sleepAvg.toFixed(1) + " hours on average"} &middot; goal ${t.sleep} hours</div>${barChart(sleepVals, lab, t.sleep, 10)}</div>
    ${followCard(t, rows, doneMin)}
    ${tips.length ? `<div class="v6-tint">${tips.map(esc).join(" ")}<br><button class="v6-btn ghost" data-act="askPlanHelp">Talk to us</button></div>` : ""}
    ${weak ? `<div class="v6-card"><div class="v6-small" style="font-weight:700">This month's focus</div><div class="v6-h2">${esc(weak[0].toUpperCase() + weak.slice(1))}</div><p class="v6-sub">One thing at a time works best. We will keep it as your focus for four weeks.</p></div>` : ""}
    <div class="v6-card"><div class="v6-small">Week ${weekN} of 12</div>
      ${ms.map(([l, dt, past]) => `<div class="v6-between" style="min-height:44px;${past ? "color:#5A6F77" : ""}"><span>${past ? "✓ " : ""}${esc(l)}</span><span class="v6-small">${dt.toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span></div>`).join("")}</div></div>`;
}
ACT.lighter = async () => {
  const t = planTargets(); const val = t.lighter ? null : todayStr();
  await sb.from("weekly_plans").update({ lighter_week_start: val, updated_at: new Date().toISOString() }).eq("user_id", currentProfile.id);
  await loadAll(); renderTab(); toast(val ? "Lighter week is on. Take it easy." : "Back to your normal target.");
};
ACT.askPlanHelp = () => openChat("My plan is not going well. Can you help?");
ACT.planStart = (el) => {
  const h = V6.health, p = V6.plan, src = el.dataset.v;
  const usualDays = h.activity_days || 0;
  PL.step = p ? 1 : 0;
  PL.d = p ? { source: src, days: p.days_per_week, mins: p.minutes_each, time: p.best_time, bed: (p.bed_time || "22:30").slice(0, 5), wake: (p.wake_time || "06:30").slice(0, 5) }
    : { source: src, days: src === "qalb" ? Math.min(5, Math.max(3, usualDays + 1)) : null, mins: src === "qalb" ? Math.max(20, Math.min(45, h.activity_minutes_each || 30)) : null,
        time: src === "qalb" ? "evening" : null, bed: (h.bed_time || "22:30").slice(0, 5), wake: (h.wake_time || "06:30").slice(0, 5) };
  drawPlan();
};
function drawPlan() {
  const d = PL.d, steps = 5; let body = "", ok = true, label = "Next";
  if (PL.step === 0) { label = "Let's start"; body = `<h1 class="v6-h1">Your weekly plan</h1>
      <p class="v6-sub" style="font-size:17px">A plan is a simple weekly rhythm, so you always know what a good week looks like.</p>
      <div class="v6-card" style="display:flex;flex-direction:column;gap:12px">
        <div class="v6-step"><b>1</b><div><strong>How often and how long</strong><br><span class="v6-sub">Days a week you move, and minutes each time.</span></div></div>
        <div class="v6-step"><b>2</b><div><strong>When</strong><br><span class="v6-sub">Your best time of day, and your sleep times.</span></div></div>
        <div class="v6-step"><b>3</b><div><strong>A quick check</strong><br><span class="v6-sub">We show how your plan compares with the heart-health guideline, and you can adjust the numbers.</span></div></div></div>
      <p class="v6-small">About 2 minutes. You can change your plan any time.</p>`; }
  if (PL.step === 1) { ok = !!d.days; body = `<h1 class="v6-h1">How many days a week?</h1><p class="v6-sub">${d.source === "qalb" ? "We started you at a pace that fits your usual week. Change it if you like." : "Pick what feels realistic."}</p>${chips([2, 3, 4, 5, 6, 7].map((n) => [n, n + " days"]), d.days, "plDays")}`; }
  if (PL.step === 2) { ok = !!d.mins; body = `<h1 class="v6-h1">How long each time?</h1><p class="v6-sub">Breathing-harder movement. Short counts.</p>${chips([[15, "15 min"], [20, "20 min"], [30, "30 min"], [45, "45 min"], [60, "60 min"]], d.mins, "plMins")}`; }
  if (PL.step === 3) { ok = !!d.time; body = `<h1 class="v6-h1">Best time to be active?</h1><p class="v6-sub">We will remind you then, and only then.</p>${chips(Object.entries(TIMES).map(([k, v]) => [k, v[0]]), d.time, "plTime")}`; }
  if (PL.step === 4) { body = `<h1 class="v6-h1">Sleep times</h1><p class="v6-sub">We stay quiet while you sleep, and remind you a little before bedtime.</p>
      <div><label class="v6-label">Lights out</label><input type="time" id="pl-bed" value="${esc(d.bed)}"></div><div><label class="v6-label">Wake up</label><input type="time" id="pl-wake" value="${esc(d.wake)}"></div>`; }
  if (PL.step === 5) { label = "Save my plan"; body = planSummaryHTML(); }
  openFull(`<div class="v6-prog">${Array.from({ length: steps }, (_, i) => `<i class="${i < PL.step ? "on" : ""}"></i>`).join("")}</div>${body}
    <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px"><button class="v6-btn" data-act="plNext" ${ok ? "" : "disabled"}>${label}</button><button class="v6-btn ghost" style="align-self:center" data-act="plBack">${PL.step <= (V6.plan ? 1 : 0) ? "Cancel" : "Back"}</button></div>`);
}
function sleepWindow(d) { const [bh, bm] = d.bed.split(":").map(Number), [wh, wm] = d.wake.split(":").map(Number); let m = (wh * 60 + wm) - (bh * 60 + bm); if (m <= 0) m += 1440; return Math.round(m / 6) / 10; }
function planSummaryHTML() {
  const d = PL.d, total = d.days * d.mins, sw = sleepWindow(d);
  let act, tone = "ok";
  if (total >= 150) act = `Your plan adds up to <strong>${total} minutes a week</strong>. That meets the 150-minute weekly goal for heart health. Well planned.`;
  else if (total >= 75) { tone = "mid"; act = `Your plan adds up to <strong>${total} minutes a week</strong>. That is a good start. The heart-health goal is 150. You can move the numbers above to get there, or build up later.`; }
  else { tone = "mid"; act = `Your plan adds up to <strong>${total} minutes a week</strong>. Even this helps. The goal is 150, so consider moving the numbers above up a little. You can raise it any time.`; }
  const slp = sw >= 7 && sw <= 9 ? `Your sleep window is <strong>${sw} hours</strong>, inside the recommended 7 to 9. Good.` : sw < 7 ? `Your sleep window is <strong>${sw} hours</strong>. Most adults need 7 to 9, so an earlier bedtime would help.` : `Your sleep window is <strong>${sw} hours</strong>, a little long. 7 to 9 hours is usual.`;
  const stp = (k, label, val) => `<div class="v6-between" style="min-height:52px"><strong>${label}</strong><span class="v6-row"><button class="v6-chip" style="min-width:48px;font-size:20px" data-act="plAdj" data-v="${k}:-">-</button><strong style="min-width:56px;text-align:center">${val}</strong><button class="v6-chip" style="min-width:48px;font-size:20px" data-act="plAdj" data-v="${k}:+">+</button></span></div>`;
  return `<h1 class="v6-h1">Your plan check</h1>
    <div class="v6-card" style="display:flex;flex-direction:column;gap:4px">
      <div style="font-size:18px;line-height:27px;font-weight:700">Move ${d.days} days a week for ${d.mins} minutes, in the ${TIMES[d.time][0].toLowerCase()}. Lights out ${d.bed}, wake ${d.wake}.</div>
      ${stp("days", "Days a week", d.days)}${stp("mins", "Minutes each", d.mins)}</div>
    <div class="v6-${tone === "ok" ? "tint" : "warm"}">${act}</div>
    <div class="v6-tint">${slp}</div>
    <div class="v6-card" style="display:flex;flex-direction:column;gap:8px"><div class="v6-h2">What happens next</div>
      <div>This first month is a trial. No pressure, and nothing is marked down.</div>
      <div>Your <strong>Heart Health Score</strong> is checked again in 1 month, so small changes show up quickly.</div>
      <div>Your <strong>Heart Risk Score</strong> is worked out from your blood reports, so it updates about every 6 months.</div></div>
    <label class="v6-switch" style="background:#fff;border:1.5px solid #CFE0E3;border-radius:14px;padding:10px 14px"><span>Turn on reminders</span><input type="checkbox" id="pl-rem" checked></label>
    <p class="v6-small">At most about one message a day, at the times above. We will help you move toward a healthier week, step by step.</p>`;
}
ACT.plAdj = (el) => { const [k, dir] = el.dataset.v.split(":"); const d = PL.d, st = k === "days" ? 1 : 5;
  d[k] = Math.max(k === "days" ? 1 : 5, Math.min(k === "days" ? 7 : 120, d[k] + (dir === "+" ? st : -st))); const rem = $("pl-rem") ? $("pl-rem").checked : true; drawPlan(); $("pl-rem").checked = rem; };
ACT.plDays = (el) => { PL.d.days = Number(el.dataset.v); drawPlan(); };
ACT.plMins = (el) => { PL.d.mins = Number(el.dataset.v); drawPlan(); };
ACT.plTime = (el) => { PL.d.time = el.dataset.v; drawPlan(); };
ACT.plBack = () => { if (PL.step <= (V6.plan ? 1 : 0)) return closeFull(); PL.step--; drawPlan(); };
ACT.plNext = async (btn) => {
  if (PL.step === 4) { PL.d.bed = $("pl-bed").value || PL.d.bed; PL.d.wake = $("pl-wake").value || PL.d.wake; }
  if (PL.step < 5) { PL.step++; drawPlan(); return; }
  btn.disabled = true; const d = PL.d, uid = currentProfile.id, wantRem = $("pl-rem").checked;
  const weak = weakestHabits(V6.hhs.parts, 1)[0];
  const { error } = await sb.from("weekly_plans").upsert({ user_id: uid, source: d.source, days_per_week: d.days, minutes_each: d.mins, best_time: d.time, sleep_target: 7.5, bed_time: d.bed, wake_time: d.wake,
    focus: weak || null, focus_started: todayStr(), started_on: V6.plan?.started_on || todayStr(), updated_at: new Date().toISOString() });
  if (error) { btn.disabled = false; return toast("Could not save: " + error.message); }
  const [bh, bm] = d.bed.split(":").map(Number); const rm = ((bh * 60 + bm - 30) + 1440) % 1440;
  const sleepRem = String(Math.floor(rm / 60)).padStart(2, "0") + ":" + String(rm % 60).padStart(2, "0");
  await sb.from("health_profiles").update({ bed_time: d.bed, wake_time: d.wake, reminder_activity_time: TIMES[d.time][1], reminder_sleep_time: sleepRem, checkin_time: V6.health.checkin_time || "20:30" }).eq("user_id", uid);
  await sb.from("goals").insert([{ user_id: uid, metric: "activity_minutes", target_value: d.mins, set_by: d.source === "qalb" ? "qalb_suggested" : "self" }]);
  closeFull();
  if (wantRem) { const r = await v6EnablePush(); toast(r.ok ? "Plan saved. Reminders are on." : "Plan saved. " + r.msg, 4500); } else toast("Plan saved.");
  await loadAll(); renderTab();
};

// ============================================================
// CARE
// ============================================================
function careNote() {
  const s = V6.hhs, r = V6.risk, age = userAge();
  if (s.hhs == null) return "Once you log a few days, we can tell you what is holding your score back and what to do about it.";
  const weak = weakestHabits(s.parts, 2);
  let t;
  if (s.hhs >= 80) t = `Your Heart Health Score is ${s.hhs}. That is a strong place to be. The job now is to keep it steady, and add your lab reports so your numbers are counted too.`;
  else t = `Your Heart Health Score is ${s.hhs} right now. ${weak.length ? `It is held back mainly by your ${weak.join(" and ")}.` : "Small steady changes will lift it."} As your habits improve, your lab reports change over time, and ${age >= 30 ? "your Heart Risk Score follows" : "your numbers follow"}.`;
  t += " The same habits also help protect you against diabetes, stroke and some cancers. Qalb looks after your whole health, not only your heart.";
  if (r.state === "ok" && r.band === "high") t += " Your Heart Risk is in the High band, so we suggest talking to a doctor soon. We can help you book.";
  return t;
}
function renderCare() {
  return `<div class="v6-pad"><h1 class="v6-h1">Care</h1>
    <div class="v6-card" style="display:flex;flex-direction:column;gap:12px"><div class="v6-small" style="font-weight:700">Qalb Assistant</div>
      <div style="font-size:17px;line-height:26px">${esc(careNote())}</div>
      ${chips([["Why is my score held back?", "Why is my score held back?"], ["How do I raise my score?", "How do I raise it?"], ["__doc", "Talk to a doctor"]], "", "careChip")}
      <button class="v6-btn" data-act="chatOpen">Ask Qalb</button></div>
    <div class="v6-h2">When you need a person</div>
    ${[["checkup", "Book a check-up", "Blood pressure, blood tests and a proper look at your numbers."], ["doctor", "Talk to a doctor", "A conversation about your results and what to do next."], ["dietitian", "Find a dietitian", "Practical food help that fits how you eat."]].map(([k, t, d]) => `<div class="v6-card v6-between"><span><strong>${t}</strong><br><span class="v6-sub">${d}</span></span><button class="v6-btn sec" style="width:auto" data-act="svc" data-v="${k}">Request</button></div>`).join("")}</div>`;
}
ACT.careChip = (el) => { if (el.dataset.v === "__doc") return ACT.askDoc(); openChat(el.dataset.v); };
ACT.askDoc = () => ACT.svc({ dataset: { v: "doctor" } });
const SVC_TEXT = { checkup: "I would like to book a check-up.", doctor: "I would like to talk to a doctor.", dietitian: "I would like help finding a dietitian." };
ACT.svc = async (el) => {
  const { error } = await sb.from("messages").insert({ user_id: currentProfile.id, message: SVC_TEXT[el.dataset.v], requires_human_review: true });
  toast(error ? "Could not send. Please try again." : "Sent to our team. We will reach out to you.", 4000);
};

// ============================================================
// ASK QALB
// ============================================================
const CHAT_CHIPS = ["What does my score mean?", "How much should I walk?", "Why does sleep matter?", "What is LDL?"];
async function loadChat() {
  const since = addDaysStr(todayStr(), -1) + "T21:00:00Z";   // start of today in Qatar time
  const { data } = await sb.from("messages").select("*").eq("user_id", currentProfile.id).gte("created_at", since).order("created_at");
  V6.msgs = data || [];
}
function chatHTML() {
  const bubbles = V6.msgs.map((m) => `<div class="v6-bubble me" dir="auto">${esc(m.message)}</div>
    ${m.ai_response ? `<div class="v6-who">Qalb Assistant</div><div class="v6-bubble bot" dir="auto">${esc(m.ai_response)}</div>` : ""}
    ${m.human_response ? `<div class="v6-who">Qalb team</div><div class="v6-bubble team" dir="auto">${esc(m.human_response)}</div>` : ""}
    ${m.status === "pending_review" ? `<div class="v6-small" style="padding:0 4px">Our team is checking this and will reply soon.</div>` : ""}
    ${!m.ai_response && !m.human_response && m.status === "open" ? `<div class="v6-small" style="padding:0 4px">Received. We will reply soon.</div>` : ""}`).join("");
  const needAI = !V5.consents["ai_processing"];
  return `<div class="v6-between"><h1 class="v6-h1" style="margin:0">Ask Qalb</h1><button class="v6-btn ghost" data-act="closeFull">Close</button></div>
    <div class="v6-small">General guidance, not a diagnosis. In an emergency call 999. Chats are kept for 30 days and you see today's here.</div>
    <div style="display:flex;flex-direction:column;gap:8px;flex:1">${bubbles || `<div class="v6-bubble bot">Hi ${esc(firstName())}. Ask me anything about your heart health, your score or your plan.</div>`}</div>
    ${needAI ? `<div class="v6-warm">Would you like an AI helper to answer? Your name and contact details are removed first. If not, a person answers.<div class="v6-row" style="margin-top:8px"><button class="v6-btn" style="min-height:44px" data-act="aiYes">Yes, use the AI helper</button><button class="v6-btn sec" style="min-height:44px" data-act="aiNo">No, a person</button></div></div>` : ""}
    ${V6.msgs.length ? "" : chips(CHAT_CHIPS.map((c) => [c, c]), "", "chatChip")}
    <div class="v6-row" style="position:sticky;bottom:0;background:#F6F8F9;padding:8px 0"><input type="text" id="chat-in" dir="auto" placeholder="Type your question" maxlength="500"><button class="v6-btn" style="width:auto" data-act="chatSend">Send</button></div>
    <button class="v6-btn ghost" style="align-self:center" data-act="chatPerson">Ask a person instead</button>`;
}
async function openChat(prefill) {
  await loadChat(); openFull(chatHTML());
  if (prefill && !V6.msgs.length) { $("chat-in").value = prefill; }
  setTimeout(() => $("v6-full").scrollTo(0, 99999), 50);
}
ACT.chatOpen = () => openChat();
ACT.chatChip = (el) => { $("chat-in").value = el.dataset.v; ACT.chatSend(); };
ACT.askEasy = () => openChat("Why does easy movement not count toward my goal?");
ACT.aiYes = async () => { await sb.from("consents").insert({ user_id: currentProfile.id, consent_key: "ai_processing", granted: true, version: CONSENT_V6 }); await loadConsents(); openFull(chatHTML()); };
ACT.aiNo = async () => { await sb.from("consents").insert({ user_id: currentProfile.id, consent_key: "ai_processing", granted: false, version: CONSENT_V6 }); await loadConsents(); openFull(chatHTML()); };
async function sendChat(text, human) {
  const { data: row, error } = await sb.from("messages").insert({ user_id: currentProfile.id, message: text, requires_human_review: !!human }).select().single();
  if (error) return toast("Could not send. Please try again.");
  await loadChat(); openFull(chatHTML()); $("v6-full").scrollTo(0, 99999);
  const noAI = human || !consentGranted("ai_processing");
  try { await sb.functions.invoke("answer-message", { body: { messageId: row.id, noAI } }); } catch (e) { console.error(e); }
  for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, i ? 2500 : 1200)); await loadChat(); if ($("v6-full").classList.contains("open") && $("chat-in")) { const v = $("chat-in").value; openFull(chatHTML()); $("chat-in").value = v; } const m = V6.msgs.find((x) => x.id === row.id); if (m && (m.ai_response || m.human_response)) break; }
  $("v6-full").scrollTo(0, 99999);
}
ACT.chatSend = () => { const t = ($("chat-in").value || "").trim(); if (!t) return; if (!V5.consents["ai_processing"]) { toast("Please choose the AI helper option first."); return; } sendChat(t, false); };
ACT.chatPerson = () => { const t = ($("chat-in").value || "").trim() || "I would like to speak to a person."; sendChat(t, true); };

// ============================================================
// ME
// ============================================================
const ME_SECTIONS = {
  personal: { title: "Personal", fields: [["contact_number", "Mobile number", "tel"], ["birth_year", "Year of birth", "number"], ["sex", "Sex at birth", "chips", [[0, "Male"], [1, "Female"]]]] },
  body: { title: "Body", fields: [["height_cm", "Height (cm)", "number"], ["weight_kg", "Weight (kg)", "number"]] },
  health: { title: "Health and family", fields: [["conditions", "Conditions", "multi", COND_OPTS], ["prior_event", "Earlier heart attack, stroke or stent", "bool"], ["family_conditions", "Family history", "multi", FAM_OPTS], ["family_who", "Who in the family", "multi", FAM_WHO], ["meds", "Medicines", "multi", MED_OPTS], ["medicines", "Other medicines", "text"], ["systolic_bp", "Last top blood pressure", "number"]] },
  habits: { title: "Habits and reminders", fields: [["smoking_status", "Smoking or vaping", "chips", SMOKE_OPTS], ["activity_days", "Days a week breathing harder", "chips", [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)])], ["activity_minutes_each", "Minutes each time", "chips", [[10, "10"], [20, "20"], [30, "30"], [45, "45"], [60, "60+"]]], ["sleep_usual", "Usual sleep", "chips", [[4.5, "Under 5"], [5.5, "5"], [6.5, "6"], [7.5, "7"], [8.5, "8"], [9.5, "9+"]]], ["wake_time", "Wake time", "time"], ["bed_time", "Bedtime", "time"], ["reminder_activity_time", "Activity reminder", "time"], ["checkin_time", "Daily log reminder", "time"]] },
};
function meSummary(k) {
  const h = V6.health;
  if (k === "personal") return `${h.contact_number || "-"} &middot; born ${h.birth_year || "-"} &middot; ${h.sex === 1 ? "Female" : "Male"}`;
  if (k === "body") return `${h.height_cm || "-"} cm &middot; ${h.weight_kg || "-"} kg &middot; BMI ${h.bmi || "-"}`;
  if (k === "health") return `${(h.conditions || []).length ? (h.conditions || []).map((c) => (COND_OPTS.find((o) => o[0] === c) || [0, c])[1]).join(", ") : "No conditions listed"}`;
  return `Sleep ${h.bed_time ? h.bed_time.slice(0, 5) : "-"} to ${h.wake_time ? h.wake_time.slice(0, 5) : "-"} &middot; activity reminder ${h.reminder_activity_time ? h.reminder_activity_time.slice(0, 5) : "-"}`;
}
function renderMe() {
  const h = V6.health;
  const sw = (label, sub, act, on) => `<label class="v6-switch"><span><strong>${label}</strong><br><span class="v6-small">${sub}</span></span><input type="checkbox" data-act="${act}" ${on ? "checked" : ""}></label>`;
  return `<div class="v6-pad"><h1 class="v6-h1">${esc(firstName())}</h1>
    ${Object.entries(ME_SECTIONS).map(([k, s]) => `<div class="v6-card v6-between"><span><strong>${s.title}</strong><br><span class="v6-sub">${meSummary(k)}</span></span><button class="v6-btn sec" style="width:auto;min-height:44px" data-act="meEdit" data-v="${k}">Edit</button></div>`).join("")}
    <div class="v6-card v6-between"><span><strong>My reports</strong><br><span class="v6-sub">${V6.docs.length} uploaded</span></span><button class="v6-btn sec" style="width:auto;min-height:44px" data-act="reports">Open</button></div>
    <div class="v6-card">
      ${sw("Reminders", "A gentle nudge at your chosen times", "toggleRem", h.reminders_on)}
      ${sw("Show details on lock screen", "Off means reminders only say you have a Qalb reminder", "toggleDetail", (h.notification_detail || "details") === "details")}
      ${sw("AI helper in Ask Qalb", "Your name and contacts are removed first", "toggleAI", consentGranted("ai_processing"))}
      ${sw("Help improve Qalb (research)", "Fully de-identified data only. Off unless you switch it on", "toggleResearch", consentGranted("research_deidentified"))}</div>
    <div class="v6-card" style="display:flex;flex-direction:column;gap:4px">
      <button class="v6-btn ghost" style="text-align:left" data-act="showConsent">Terms and Privacy</button>
      ${isStandalone() ? "" : `<button class="v6-btn ghost" style="text-align:left" data-act="installGuide">Install the app</button>`}
      <button class="v6-btn ghost" style="text-align:left" data-act="startTour">Replay the quick tour</button>
      <button class="v6-btn ghost" style="text-align:left" data-act="faq">FAQ</button>
      <button class="v6-btn ghost" style="text-align:left" data-act="pw">Change password</button>
      <button class="v6-btn ghost" style="text-align:left" data-act="signout">Sign out</button></div>
    <p class="v6-small">Heart Health Score method ${HHS_VERSION}. Qalb is a screening and coaching tool, not a diagnosis.</p>
    <p class="v6-small" style="text-align:center">&copy; 2026 Qalb Health. All rights reserved.</p></div>`;
}
ACT.faq = () => { const b = $("faq-btn-2"); if (b) b.click(); };
ACT.pw = () => { const b = $("pw-btn"); if (b) b.click(); };
ACT.signout = () => { const b = $("signout-btn"); if (b) b.click(); };
ACT.toggleRem = async (el) => {
  if (el.checked) { const r = await v6EnablePush(); toast(r.msg); if (!r.ok) el.checked = false; }
  else { await sb.from("health_profiles").update({ reminders_on: false }).eq("user_id", currentProfile.id); V6.health.reminders_on = false; toast("Reminders are off."); }
};
ACT.toggleDetail = async (el) => { await sb.from("health_profiles").update({ notification_detail: el.checked ? "details" : "generic" }).eq("user_id", currentProfile.id); V6.health.notification_detail = el.checked ? "details" : "generic"; toast(el.checked ? "Reminder details will show on your lock screen." : "Lock screen shows a generic message."); };
async function setConsent(key, on) { await sb.from("consents").insert({ user_id: currentProfile.id, consent_key: key, granted: on, version: CONSENT_V6 }); await loadConsents(); }
ACT.toggleAI = async (el) => { await setConsent("ai_processing", el.checked); toast(el.checked ? "AI helper is on." : "A person will answer your questions."); };
ACT.toggleResearch = async (el) => { await setConsent("research_deidentified", el.checked); toast(el.checked ? "Thank you. Only de-identified data is used." : "Research use is off."); };

ACT.meEdit = (el) => {
  const k = el.dataset.v, sec = ME_SECTIONS[k], h = V6.health;
  ME.key = k; ME.v = {};
  sec.fields.forEach(([f, , type]) => {
    if (f === "meds") ME.v.meds = [h.bp_treatment ? "bp" : null, h.statin_use ? "chol" : null, h.diabetes ? "diab" : null].filter(Boolean);
    else ME.v[f] = type === "multi" ? [...(h[f] || [])] : (h[f] ?? (type === "bool" ? false : ""));
  });
  drawMeEdit();
};
const ME = { key: null, v: {} };
function drawMeEdit() {
  const sec = ME_SECTIONS[ME.key];
  openSheet(`<div class="v6-between"><h2 class="v6-h2">${sec.title}</h2><button class="v6-btn ghost" data-act="closeSheet">Cancel</button></div>
    ${sec.fields.map(([f, label, type, opts]) => {
      const v = ME.v[f]; let inp = "";
      if (type === "chips") inp = chips(opts, v, "meChip:" + f);
      else if (type === "multi") inp = chips(opts, v, "meMulti:" + f, true);
      else if (type === "bool") inp = chips([["y", "Yes"]], v ? "y" : "", "meBool:" + f);
      else inp = `<input type="${type}" data-me="${f}" value="${esc(type === "time" && v ? String(v).slice(0, 5) : v)}">`;
      return `<div><label class="v6-label">${label}</label>${inp}</div>`; }).join("")}
    <button class="v6-btn" data-act="meSave">Save</button>`);
}
document.addEventListener("click", (e) => {   // field-specific chip actions: meChip:field etc.
  const el = e.target.closest("[data-act^='meChip:'],[data-act^='meMulti:'],[data-act^='meBool:']"); if (!el) return;
  const [kind, f] = el.dataset.act.split(":"); const val = el.dataset.v;
  if (kind === "meChip") ME.v[f] = isNaN(Number(val)) ? val : Number(val);
  if (kind === "meMulti") toggleIn(ME.v[f], val);
  if (kind === "meBool") ME.v[f] = !ME.v[f];
  syncMeInputs(); drawMeEdit();
});
function syncMeInputs() { $("v6-sheet-in").querySelectorAll("[data-me]").forEach((i) => (ME.v[i.dataset.me] = i.value)); }
ACT.meSave = async () => {
  syncMeInputs(); const sec = ME_SECTIONS[ME.key], v = ME.v, p = {};
  sec.fields.forEach(([f, , type]) => {
    if (f === "meds") return;
    let x = v[f];
    if (type === "number") x = x === "" ? null : Number(x);
    if (type === "time") x = x || null;
    p[f] = x;
  });
  if (ME.key === "personal") { p.whatsapp_number = p.contact_number; if (p.birth_year) p.age = new Date().getFullYear() - p.birth_year; }
  if (ME.key === "body") { const b = bmiOf(p.weight_kg, p.height_cm); if (b) p.bmi = b; }
  if (ME.key === "health") {
    p.bp_treatment = v.meds.includes("bp"); p.statin_use = v.meds.includes("chol");
    p.diabetes = v.conditions.includes("diabetes") || v.meds.includes("diab");
    p.family_history = v.family_conditions.length > 0 && v.family_who.some((w) => w === "parent" || w === "sibling");
  }
  if (ME.key === "habits") p.smoker = v.smoking_status === "current" || v.smoking_status === "vaping";
  p.updated_at = new Date().toISOString();
  const { error } = await sb.from("health_profiles").update(p).eq("user_id", currentProfile.id);
  if (error) return toast("Could not save: " + error.message);
  closeSheet(); await loadAll(); renderTab(); toast("Saved.");
};

// ============================================================
// INSTALL GUIDE + TOUR
// ============================================================
const SVG = {
  share: '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#0B7A83" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v8h14v-8"/></svg>',
  add: '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#0B7A83" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
  menu: '<svg width="46" height="46" viewBox="0 0 24 24" fill="#0B7A83"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
  phone: '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#0B7A83" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/></svg>',
  globe: '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#0B7A83" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>',
};
function installSteps(os) {
  const S = os === "ios"
    ? [[SVG.globe, "Open Qalb in Safari", "It must be Safari, not another browser."], [SVG.share, "Tap the Share button", "The square with an arrow, at the bottom of the screen."], [SVG.add, "Choose Add to Home Screen", "Scroll down the list if you do not see it."], [SVG.phone, "Tap Add, then open Qalb from your Home Screen", "Reminders only work when you open Qalb from the Home Screen. They need iOS 16.4 or newer."]]
    : [[SVG.globe, "Open Qalb in Chrome", "Use the Chrome app."], [SVG.menu, "Tap the three dots, top right", "Then choose Install app (or Add to Home screen)."], [SVG.phone, "Tap Install", "Qalb appears on your home screen like any other app."]];
  return S.map(([ill, t, d], i) => `<div class="v6-step"><b>${i + 1}</b><div style="flex:1"><strong>${t}</strong><div class="v6-sub">${d}</div></div><div class="v6-ill" style="width:64px;flex:0 0 64px">${ill}</div></div>`).join("");
}
ACT.installGuide = () => {
  const os = V6.instOS || (deviceOS() === "android" ? "android" : "ios");
  openSheet(`<div class="v6-between"><h2 class="v6-h2">Get the Qalb app</h2><button class="v6-btn ghost" data-act="closeSheet">Close</button></div>
    ${chips([["ios", "iPhone"], ["android", "Android"]], os, "instOS")}
    ${os === "android" && V6.deferredInstall ? `<button class="v6-btn" data-act="instNow">Install now</button>` : ""}
    ${installSteps(os)}`);
};
ACT.instOS = (el) => { V6.instOS = el.dataset.v; ACT.installGuide(); };
ACT.instNow = async () => { const p = V6.deferredInstall; if (!p) return; p.prompt(); await p.userChoice; V6.deferredInstall = null; closeSheet(); };

const TOUR = [
  ["Today", "Log your sleep and activity in a minute. Tap any of the last 7 days to catch up."],
  ["Heart", "Your Heart Health Score and, once your lab reports are in, your Heart Risk Score."],
  ["Plan", "A simple weekly plan with reminders, and graphs of how you are doing."],
  ["Care", "Ask Qalb anything, or get a person when you need one."],
];
function startTour(i = 0) {
  const [t, b] = TOUR[i];
  openSheet(`<div class="v6-prog">${TOUR.map((_, k) => `<i class="${k <= i ? "on" : ""}"></i>`).join("")}</div><h2 class="v6-h1" style="margin:0">${t}</h2><p class="v6-sub" style="font-size:17px">${b}</p>
    <button class="v6-btn" data-act="tourNext" data-v="${i + 1}">${i === TOUR.length - 1 ? "Got it" : "Next"}</button>`);
}
ACT.startTour = () => startTour(0);
ACT.tourNext = async (el) => {
  const n = Number(el.dataset.v); if (n < TOUR.length) return startTour(n);
  closeSheet(); if (!V6.health.tour_done) { await sb.from("health_profiles").update({ tour_done: true }).eq("user_id", currentProfile.id); V6.health.tour_done = true; }
  if (!V6.plan && V6.tab === "today") toast("Next: log your first day. One tap is enough.");
};
