// ============================================================
// Qalb Health — v5 additions (loaded after app.js)
// Consent, emergency flow, guided 1:1 discussion, 3/6/9-month plan,
// weekly dashboard, care & services, notification settings,
// founder alert queue and approvals.
// ============================================================

const CONSENT_VERSION = "v1";
// Edit this sentence if you move to a Qatar-hosted or other specific region.
const STORAGE_LOCATION_TEXT =
  "Your data is stored with our cloud infrastructure provider (Supabase). Those servers may be located outside Qatar.";

const CONSENT_ITEMS = [
  { key: "terms_privacy", required: true,
    text: "I have read and accept the Terms and Privacy Notice. Qalb is a screening and coaching tool. It does not diagnose or treat any condition and it is not an emergency service." },
  { key: "health_data", required: true,
    text: "I agree that Qalb may collect and process my health information (profile, blood pressure, lab results, daily check-ins) to calculate my heart risk estimate and coach me. " + STORAGE_LOCATION_TEXT + " I can ask for my data to be deleted at any time." },
  { key: "ai_processing", required: false,
    text: "Optional: I agree that an AI service may help write my coaching and answers. Before anything is sent, my name, contact details and ID are removed, and only the minimum facts needed are shared. If I say no, a person at Qalb will answer instead." },
  { key: "notification_details", required: false,
    text: "Optional: show reminder details (for example 'Evening walk: 30 minutes') on my phone's lock screen. Notifications pass through Apple, Google and email providers and can be seen by anyone who sees my screen. Scores and health values are never included." },
  { key: "research_deidentified", required: false,
    text: "Optional: allow my fully de-identified data to be used to improve Qalb and for research. Never with my name or contact details." },
];

const V5 = { band: null, pct: null, persisted: null, consents: {}, plan: null, items: [], guided: null, health: null };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const addMonths = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };

const EMERGENCY_TEXT =
  "What you describe can be serious. <strong>Please call <a href=\"tel:999\">999</a> now</strong> or go to the nearest emergency department. Do not drive yourself. We have alerted the Qalb team, but emergency care comes first.";
const HIGH_BP_TEXT =
  "That blood pressure reading is very high and needs prompt medical attention. If you also have chest pain, shortness of breath, a severe headache, weakness or vision changes, <strong>call <a href=\"tel:999\">999</a> now</strong>. Otherwise sit and rest for five minutes and measure again. If it stays this high, contact a doctor or urgent care today. We have alerted the Qalb team.";

function showBanner(html) {
  const el = $("emergency-banner");
  if (!el) return;
  el.innerHTML = html; el.style.display = "block";
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---------------- Consent ----------------
async function loadConsents() {
  const { data } = await sb.from("consents").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false });
  V5.consents = {};
  (data || []).forEach((r) => { if (!V5.consents[r.consent_key]) V5.consents[r.consent_key] = r; });
}
const consentGranted = (k) => V5.consents[k]?.granted === true;
function consentsComplete() {
  return CONSENT_ITEMS.filter((i) => i.required).every((i) => {
    const c = V5.consents[i.key];
    return c && c.granted && c.version === CONSENT_VERSION;
  });
}
function showConsentScreen() {
  return new Promise((resolve) => {
    $("consent-list").innerHTML = CONSENT_ITEMS.map((i) => `
      <label class="consent-item"><input type="checkbox" id="cons-${i.key}" ${consentGranted(i.key) ? "checked" : ""} />
      <span>${esc(i.text)} ${i.required ? "<strong>(required)</strong>" : ""}</span></label>`).join("");
    $("consent-error").style.display = "none";
    $("consent-screen").style.display = "flex";
    $("consent-save").onclick = async () => {
      const missing = CONSENT_ITEMS.some((i) => i.required && !$(`cons-${i.key}`).checked);
      if (missing) { $("consent-error").style.display = "block"; return; }
      const rows = CONSENT_ITEMS.map((i) => ({
        user_id: currentProfile.id, consent_key: i.key, granted: $(`cons-${i.key}`).checked, version: CONSENT_VERSION,
      }));
      const { error } = await sb.from("consents").insert(rows);
      if (error) { alert("Could not save your choices: " + error.message); return; }
      $("consent-screen").style.display = "none";
      await loadConsents();
      await syncNotificationPref();
      resolve();
    };
  });
}

// notification detail follows the consent choice until the user changes it themselves
async function syncNotificationPref() {
  const hp = V5.health || currentHealth;
  if (!hp || !hp.user_id) return;
  const c = V5.consents["notification_details"];
  if (c && c.granted === false && hp.notification_detail !== "generic" && !localStorage.getItem("qalb_notif_user_set")) {
    await sb.from("health_profiles").update({ notification_detail: "generic" }).eq("user_id", currentProfile.id);
    hp.notification_detail = "generic";
  }
  const t = $("notif-detail"); if (t) t.checked = (hp.notification_detail || "details") === "details";
}

// ---------------- Persist latest band ----------------
window.v5PersistRisk = async function (band, pct) {
  const changed = V5.band !== band;
  V5.band = band; V5.pct = pct;
  if (currentHealth && V5.persisted !== band) {
    V5.persisted = band;
    await sb.from("health_profiles").update({
      latest_risk_band: band, latest_risk_pct: pct, latest_risk_computed_at: new Date().toISOString(),
    }).eq("user_id", currentProfile.id);
  }
  await syncNotificationPref();
  if (changed) { await refreshGuided(); await refreshPlan(); await refreshWeekly(); }
};

// ---------------- Emergency / symptoms ----------------
async function raiseSymptomAlert(summary) {
  const { error } = await sb.from("alerts").insert({
    user_id: currentProfile.id, kind: "symptom_report", severity: "emergency", summary,
  });
  return !error;
}
function wireSOS() {
  $("sos-btn")?.addEventListener("click", () => { $("sos-status").textContent = ""; $("sos-modal").style.display = "flex"; });
  $("sos-close")?.addEventListener("click", () => { $("sos-modal").style.display = "none"; });
  $("sos-alert")?.addEventListener("click", async () => {
    const note = $("sos-note").value.trim().slice(0, 300);
    const ok = await raiseSymptomAlert('Tapped "Chest pain or feeling unwell". ' + (note ? `Note: ${note}` : ""));
    $("sos-status").innerHTML = ok
      ? "The Qalb team has been alerted. <strong>If your symptoms are severe, call 999 now.</strong>"
      : "We could not reach our team. <strong>Please call 999 if you are in danger.</strong>";
    $("sos-note").value = "";
  });
}
window.v5AfterCheckin = async function (payload, symptoms) {
  if (symptoms) {
    await raiseSymptomAlert("Reported chest pain, severe breathlessness or fainting in the daily check-in.");
    showBanner(EMERGENCY_TEXT);
  } else if ((payload.systolic_bp && payload.systolic_bp >= 180) || (payload.diastolic_bp && payload.diastolic_bp >= 120)) {
    showBanner(HIGH_BP_TEXT); // the database trigger raises the alert
  }
  await refreshWeekly();
};

// ---------------- Guided 1:1 discussion ----------------
async function refreshGuided() {
  const card = $("guided-card"), body = $("guided-body");
  if (!card || !V5.band) return;
  card.style.display = "block";
  const { data } = await sb.from("guided_sessions").select("*").eq("user_id", currentProfile.id)
    .order("created_at", { ascending: false }).limit(1);
  V5.guided = data && data[0] ? data[0] : null;
  const pendingFlag = localStorage.getItem("qalb_guided_pending") === currentProfile.id;

  if (V5.guided) {
    localStorage.removeItem("qalb_guided_pending");
    const secs = (V5.guided.content?.sections || []);
    body.innerHTML = secs.map((s) => `<div class="g-section"><h4>${esc(s.title)}</h4><p>${esc(s.body)}</p></div>`).join("") +
      (V5.guided.band !== V5.band ? `<button id="guided-refresh" class="btn-secondary">Update my discussion for my new result</button>` : "") +
      `<p class="muted small">This is general guidance from a screening tool, not a diagnosis. Speak to a doctor about your own health.</p>`;
    $("guided-refresh")?.addEventListener("click", startGuided);
  } else if (pendingFlag) {
    body.innerHTML = `<p class="big-text">Your result needs a quick review by our team first. Your personal discussion will appear here soon.</p>`;
  } else {
    body.innerHTML = `<p class="big-text">Let's talk through your result: what your level means, how you can lower it, activity, a cardiology visit, sleep and stress.</p>
      <button id="guided-start" class="btn-primary" style="width:100%;">Start my 1:1 discussion</button>`;
    $("guided-start")?.addEventListener("click", startGuided);
  }
}
async function startGuided() {
  const btn = $("guided-start") || $("guided-refresh");
  if (btn) { btn.disabled = true; btn.textContent = "Preparing..."; }
  try {
    const { data, error } = await sb.functions.invoke("guided-session", { body: { noAI: !consentGranted("ai_processing") } });
    if (error) throw error;
    if (data?.status === "pending_review") localStorage.setItem("qalb_guided_pending", currentProfile.id);
  } catch (e) { console.error("guided-session failed", e); alert("Could not prepare your discussion right now. Please try again."); }
  await refreshGuided(); await refreshPlan();
}

// ---------------- Plan (3 / 6 / 9 months) ----------------
const PLAN_OPTIONS = {
  3: { label: "3 months", blurb: "A focused start. Best if you want quick momentum.", ramp: 4 },
  6: { label: "6 months", blurb: "Steady and sustainable. Most people choose this.", ramp: 6 },
  9: { label: "9 months", blurb: "A gentle, thorough pace with more time to build habits.", ramp: 8 },
};
function planTargetNow(plan) {
  const t = plan.targets || {};
  const weeks = Math.max(0, Math.floor((Date.now() - new Date(plan.start_date).getTime()) / (7 * 864e5)));
  const f = Math.min(1, (weeks + 1) / (Number(t.ramp_weeks) || 6));
  const start = Number(t.activity_start ?? t.activity_minutes ?? 0), fin = Number(t.activity_minutes ?? start);
  return { activity: Math.round((start + (fin - start) * f) / 5) * 5, sleep: t.sleep_hours ? Number(t.sleep_hours) : null, stress: t.stress_level ? Number(t.stress_level) : null };
}
async function refreshPlan() {
  const card = $("plan-card"), body = $("plan-body");
  if (!card) return;
  if (!V5.guided) { card.style.display = "none"; return; }  // plan follows the discussion (and any human review)
  card.style.display = "block";
  const { data: plans } = await sb.from("plans").select("*").eq("user_id", currentProfile.id).eq("status", "active").order("created_at", { ascending: false }).limit(1);
  V5.plan = plans && plans[0] ? plans[0] : null;

  if (!V5.plan) { renderPlanPicker(body); return; }
  const plan = V5.plan;
  const total = Math.max(1, (new Date(plan.end_date) - new Date(plan.start_date)) / 864e5);
  const done = Math.min(total, Math.max(0, (Date.now() - new Date(plan.start_date)) / 864e5));
  const pct = Math.round((done / total) * 100);
  const tgt = planTargetNow(plan);
  const { data: items } = await sb.from("plan_items").select("*").eq("plan_id", plan.id).order("due_date");
  V5.items = items || [];
  body.innerHTML = `
    <p class="big-text"><strong>${plan.months}-month plan</strong> &middot; day ${Math.floor(done) + 1} of ${Math.round(total)}</p>
    <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
    <p class="big-text" style="margin-top:12px;">This week's targets: <strong>${tgt.activity} min activity a day</strong>${tgt.sleep ? `, <strong>${tgt.sleep} h sleep</strong>` : ""}${tgt.stress ? `, stress ${tgt.stress} or lower` : ""}.</p>
    <h4>Coming up</h4>
    ${V5.items.map((i) => `<div class="list-item" style="${i.status !== "pending" ? "opacity:.55" : ""}">
        ${esc(i.title)} <span class="muted small">(${esc(i.due_date)})</span>
        ${i.status === "pending" ? `<button class="btn-ghost" data-item="${i.id}" data-act="done">Done</button><button class="btn-ghost" data-item="${i.id}" data-act="skipped">Skip</button>` : `<span class="badge">${esc(i.status)}</span>`}
      </div>`).join("")}
    <p class="muted small">Your risk result will be updated after your repeat tests at the end of the plan. Until then, focus on today's actions.</p>
    <button id="plan-end" class="btn-ghost">End this plan</button>`;
  body.querySelectorAll("[data-item]").forEach((b) => b.addEventListener("click", async () => {
    await sb.from("plan_items").update({ status: b.dataset.act }).eq("id", b.dataset.item);
    await refreshPlan();
  }));
  $("plan-end")?.addEventListener("click", async () => {
    if (!confirm("End your plan? You can start a new one anytime.")) return;
    await sb.from("plans").update({ status: "cancelled" }).eq("id", plan.id);
    await refreshPlan(); await refreshWeekly();
  });
}
function renderPlanPicker(body) {
  let chosen = 6;
  const draw = () => {
    body.innerHTML = `
      <p class="big-text">Choose how long you want to commit. Your plan paces activities and appointments for you, starting gently and building up.</p>
      ${[3, 6, 9].map((m) => `<button type="button" class="plan-choice ${chosen === m ? "selected" : ""}" data-m="${m}"><strong>${PLAN_OPTIONS[m].label}</strong>${PLAN_OPTIONS[m].blurb}</button>`).join("")}
      <div class="grid-2">
        <div><label class="small">Activity goal (minutes a day)</label><input type="number" id="plan-act" value="30" min="10" max="90" step="5" /></div>
        <div><label class="small">Sleep goal (hours)</label><input type="number" id="plan-sleep" value="7.5" min="6" max="9" step="0.5" /></div>
      </div>
      <label class="checkbox" style="margin-top:10px;"><input type="checkbox" id="plan-commit" /> I commit to following this plan and logging my day.</label>
      <button id="plan-start" class="btn-primary" style="width:100%; margin-top:10px;">Start my plan</button>`;
    body.querySelectorAll(".plan-choice").forEach((b) => b.addEventListener("click", () => { chosen = Number(b.dataset.m); draw(); }));
    $("plan-start").addEventListener("click", () => createPlan(chosen));
  };
  draw();
}
async function createPlan(months) {
  if (!$("plan-commit").checked) return alert("Please tick the commitment box to start.");
  const act = Math.min(90, Math.max(10, parseInt($("plan-act").value) || 30));
  const sleep = Math.min(9, Math.max(6, parseFloat($("plan-sleep").value) || 7.5));
  const start = new Date();
  const end = addMonths(start, months);
  const targets = { activity_start: Math.min(10, act), activity_minutes: act, sleep_hours: sleep, stress_level: 3, ramp_weeks: PLAN_OPTIONS[months].ramp };
  const { data: plan, error } = await sb.from("plans").insert({
    user_id: currentProfile.id, months, start_date: iso(start), end_date: iso(end), targets,
  }).select().single();
  if (error) return alert("Could not start the plan: " + error.message);

  const band = (V5.band || "").toLowerCase();
  const items = [];
  const step = months / 3;
  for (let k = 1; k <= 2; k++) items.push({ kind: "review", title: "Progress review with Qalb", due_date: iso(addMonths(start, Math.round(step * k))) });
  if (band.startsWith("high")) items.push({ kind: "cardiology_visit", title: "Cardiology visit (see Care & services)", due_date: iso(addDays(start, 14)) });
  else if (band.startsWith("inter")) items.push({ kind: "cardiology_visit", title: "Cardiology visit (see Care & services)", due_date: iso(addDays(start, 30)) });
  items.push({ kind: "lab_retest", title: "Repeat your blood tests (updates your score)", due_date: iso(addDays(end, -7)) });
  await sb.from("plan_items").insert(items.map((i) => ({ ...i, plan_id: plan.id, user_id: currentProfile.id })));

  // keep the existing goal tiles in sync with the plan's final targets
  await sb.from("goals").insert([
    { user_id: currentProfile.id, metric: "activity_minutes", target_value: act, set_by: "qalb_suggested" },
    { user_id: currentProfile.id, metric: "sleep_hours", target_value: sleep, set_by: "qalb_suggested" },
    { user_id: currentProfile.id, metric: "stress_level", target_value: 3, set_by: "qalb_suggested" },
  ]);
  await refreshPlan(); await refreshWeekly(); if (typeof refreshGoal === "function") await refreshGoal();
}

// ---------------- Weekly dashboard ----------------
function windowStats(rows) {
  const avg = (k) => { const v = rows.map((r) => r[k]).filter((x) => typeof x === "number"); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const days = new Set(rows.map((r) => iso(r.created_at))).size;
  return { days, sleep: avg("sleep_hours"), act: avg("activity_minutes"), stress: avg("stress_level") };
}
const r1 = (x) => (x == null ? "—" : Math.round(x * 10) / 10);
async function refreshWeekly() {
  const card = $("weekly-card"), body = $("weekly-body");
  if (!card || !V5.band) return;
  const since = addDays(new Date(), -14).toISOString();
  const { data } = await sb.from("checkins").select("created_at,sleep_hours,activity_minutes,stress_level").eq("user_id", currentProfile.id).gte("created_at", since);
  const rows = data || [];
  const cutoff = addDays(new Date(), -7).getTime();
  const cur = windowStats(rows.filter((r) => new Date(r.created_at).getTime() >= cutoff));
  const prev = windowStats(rows.filter((r) => new Date(r.created_at).getTime() < cutoff));
  card.style.display = "block";
  const tgt = V5.plan ? planTargetNow(V5.plan) : { activity: null, sleep: null, stress: null };

  const bar = (label, unit, c, p, t, max) => `
    <div class="bar-row"><div class="bar-label"><span>${label}</span><span>${r1(c)}${c == null ? "" : " " + unit}${t ? ` <span class="muted">/ goal ${t}</span>` : ""}</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, ((c || 0) / max) * 100)}%"></div></div>
      <div class="bar-track" style="height:8px; margin-top:3px;"><div class="bar-fill prev" style="width:${Math.min(100, ((p || 0) / max) * 100)}%"></div></div>
      <div class="muted small">Last week: ${r1(p)}${p == null ? "" : " " + unit}</div></div>`;

  let note = "";
  if (cur.days === 0) note = "We did not see a check-in this week. Even one minute today restarts your streak, and your plan is ready when you are.";
  else {
    const parts = [];
    parts.push(cur.days >= 6 ? `Excellent consistency: you logged ${cur.days} of 7 days.` : `You logged ${cur.days} of 7 days. A few more days will give a clearer picture.`);
    if (tgt.activity && cur.act != null) {
      if (cur.act >= tgt.activity) parts.push(`You reached your activity target (about ${Math.round(cur.act)} min a day).`);
      else parts.push(`Activity averaged ${Math.round(cur.act)} min a day, ${Math.round(tgt.activity - cur.act)} below this week's target. A 10-minute walk after dinner closes most of that gap.`);
    } else if (prev.act != null && cur.act != null && cur.act > prev.act) parts.push(`Activity is up ${Math.round(cur.act - prev.act)} min a day on last week. Keep it going.`);
    if (tgt.sleep && cur.sleep != null && cur.sleep < tgt.sleep - 0.5) parts.push(`Sleep averaged ${r1(cur.sleep)} h. An earlier wind-down tonight would help you reach ${tgt.sleep} h.`);
    if (cur.stress != null && cur.stress >= 4) parts.push("Stress has been high. A few slow breaths or a short walk can help.");
    note = parts.join(" ");
  }
  body.innerHTML = `
    <p class="big-text">Check-ins this week: <strong>${cur.days} / 7</strong> <span class="muted small">(last week ${prev.days} / 7)</span></p>
    ${bar("Activity", "min/day", cur.act, prev.act, tgt.activity, 90)}
    ${bar("Sleep", "h", cur.sleep, prev.sleep, tgt.sleep, 10)}
    ${bar("Stress (lower is better)", "/5", cur.stress, prev.stress, null, 5)}
    <div class="week-note">${esc(note)}</div>
    <p class="muted small">Dark bar = this week, light bar = last week. Your risk score updates when your reports change, not day to day.</p>`;
}

// ---------------- Care & services (partners) ----------------
async function refreshPartners() {
  const el = $("partner-list"); if (!el) return;
  const [{ data: partners }, { data: offers }, { data: reqs }] = await Promise.all([
    sb.from("partner_orgs").select("*").eq("active", true),
    sb.from("partner_offerings").select("*").eq("active", true),
    sb.from("service_requests").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false }),
  ]);
  const pmap = {}; (partners || []).forEach((p) => (pmap[p.id] = p));
  const open = new Set((reqs || []).filter((r) => r.status === "requested" || r.status === "confirmed").map((r) => r.offering_id));
  el.innerHTML = (offers || []).filter((o) => pmap[o.partner_id]).map((o) => `
    <div class="list-item"><strong>${esc(o.title)}</strong> <span class="muted small">${esc(pmap[o.partner_id].name)}</span>
      <div class="muted small">${esc(o.description || pmap[o.partner_id].description || "")}</div>
      <button class="btn-secondary" data-offer="${o.id}" data-partner="${o.partner_id}" ${open.has(o.id) ? "disabled" : ""}>${open.has(o.id) ? "Requested" : "Request"}</button>
    </div>`).join("") || `<p class="muted small">New services are being added. Check back soon.</p>`;
  el.querySelectorAll("[data-offer]").forEach((b) => b.addEventListener("click", async () => {
    const { error } = await sb.from("service_requests").insert({ user_id: currentProfile.id, partner_id: b.dataset.partner, offering_id: b.dataset.offer, triggered_by: "manual" });
    if (error) return alert("Error: " + error.message);
    await refreshPartners();
  }));
  const rq = $("my-requests");
  if (rq) rq.innerHTML = (reqs || []).length ? `<h4>My requests</h4>` + reqs.map((r) => {
    const o = (offers || []).find((x) => x.id === r.offering_id);
    return `<div class="list-item">${esc(o?.title || "Service")} <span class="badge">${esc(r.status)}</span></div>`;
  }).join("") : "";
}

// ---------------- Messages (user) ----------------
async function refreshMessages() {
  const { data } = await sb.from("messages").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false });
  $("message-history").innerHTML = (data || []).map((m) => `
    <div class="list-item">${esc(m.message)}
    ${m.status === "pending_review" ? `<div class="muted small" style="margin-top:4px;">Our team is reviewing your question and will reply soon.</div>` : ""}
    ${m.ai_response ? `<div style="margin-top:6px;">${esc(m.ai_response)}</div>` : ""}
    ${m.human_response ? `<div style="margin-top:6px;"><strong>Reply from Qalb:</strong> ${esc(m.human_response)}</div>` : ""}
    ${(!m.ai_response && !m.human_response && m.status === "open") ? `<div class="muted small" style="margin-top:4px;">Received. We'll reply soon.</div>` : ""}</div>`).join("");
}

// ---------------- Reminders & privacy (user) ----------------
function wireNotificationSettings() {
  $("notif-detail")?.addEventListener("change", async (e) => {
    localStorage.setItem("qalb_notif_user_set", "1");
    await sb.from("health_profiles").update({ notification_detail: e.target.checked ? "details" : "generic" }).eq("user_id", currentProfile.id);
  });
  $("test-push-btn")?.addEventListener("click", async () => {
    const st = $("test-push-status"); st.textContent = "Sending...";
    try {
      const { data, error } = await sb.functions.invoke("test-push");
      if (error) throw error;
      st.textContent = data?.ok ? "Sent. It should arrive within a few seconds." : "No device is registered yet. Tap 'Enable reminder notifications' first" + (/iPhone|iPad|iPod/.test(navigator.userAgent) ? " (on iPhone, add Qalb to your Home Screen first)." : ".");
    } catch (e) { st.textContent = "Could not send the test. Please try again."; console.error(e); }
  });
  $("review-consents")?.addEventListener("click", async () => { await showConsentScreen(); });
  const hint = $("ios-install-hint");
  if (hint && /iPhone|iPad|iPod/.test(navigator.userAgent) && !window.navigator.standalone) {
    hint.style.display = "block";
    hint.innerHTML = "<strong>On iPhone:</strong> reminders only work after you add Qalb to your Home Screen. Tap the Share button, choose <em>Add to Home Screen</em>, then open Qalb from there and tap <em>Enable reminder notifications</em>.";
  }
}

// ---------------- Individual init ----------------
window.initV5Individual = async function () {
  wireSOS(); wireNotificationSettings();
  V5.health = currentHealth;
  V5.persisted = currentHealth?.latest_risk_band || null;
  await loadConsents();
  if (!consentsComplete()) await showConsentScreen();
  await syncNotificationPref();
  await refreshGuided(); await refreshPlan(); await refreshWeekly();
};

// ============================================================
// FOUNDER
// ============================================================
let alertTimer = null;
async function refreshFounderAlerts() {
  const el = $("founder-alerts"); if (!el) return;
  const { data } = await sb.from("alerts").select("*, profiles!alerts_user_id_fkey(full_name)").eq("status", "open").order("created_at", { ascending: false });
  const list = data || [];
  document.title = list.length ? `(${list.length}) Qalb Health` : "Qalb Health";
  el.innerHTML = list.map((a) => `
    <div class="alert-item ${a.severity === "normal" ? "normal" : ""}">
      <strong>${esc(a.severity.toUpperCase())}: ${esc(a.kind.replace(/_/g, " "))}</strong> &middot; ${esc(a.profiles?.full_name || "User")}
      <div>${esc(a.summary)}</div>
      <div class="muted small">${new Date(a.created_at).toLocaleString()} &middot; notified ${a.notify_count}x</div>
      <button class="btn-primary" data-ack="${a.id}">Acknowledge</button>
      <button class="btn-ghost" onclick="showIndividualDetail('${a.user_id}')">View user</button>
    </div>`).join("") || `<p class="muted small">No open alerts.</p>`;
  el.querySelectorAll("[data-ack]").forEach((b) => b.addEventListener("click", async () => {
    await sb.from("alerts").update({ status: "acknowledged", acknowledged_by: currentProfile.id, acknowledged_at: new Date().toISOString() }).eq("id", b.dataset.ack);
    await refreshFounderAlerts();
  }));
}

async function refreshFounderReviews() {
  const el = $("founder-reviews"); if (!el) return;
  const [{ data: gs }, { data: ms }] = await Promise.all([
    sb.from("guided_sessions").select("*, profiles!guided_sessions_user_id_fkey(full_name)").eq("status", "pending_review").order("created_at"),
    sb.from("messages").select("*, profiles!messages_user_id_fkey(full_name), message_drafts(draft)").eq("status", "pending_review").order("created_at"),
  ]);
  const gHtml = (gs || []).map((g) => `
    <div class="list-item"><strong>${esc(g.profiles?.full_name)}</strong> &middot; 1:1 discussion (${esc(g.band)} band, ${esc(g.source)})
      ${(g.content?.sections || []).map((s) => `<div class="small"><strong>${esc(s.title)}:</strong> ${esc(s.body)}</div>`).join("")}
      <button class="btn-primary" data-gs="${g.id}" data-act="approved">Approve</button>
      <button class="btn-ghost" data-gs="${g.id}" data-act="rejected">Reject</button></div>`).join("");
  const mHtml = (ms || []).map((m) => {
    const d = Array.isArray(m.message_drafts) ? m.message_drafts[0]?.draft : m.message_drafts?.draft;
    return `<div class="list-item"><strong>${esc(m.profiles?.full_name)}</strong>: ${esc(m.message)}
      <textarea id="draft-${m.id}" style="margin-top:6px;">${esc(d || "")}</textarea>
      <button class="btn-primary" data-ms="${m.id}">Approve &amp; send</button></div>`;
  }).join("");
  el.innerHTML = (gHtml + mHtml) || `<p class="muted small">Nothing waiting.</p>`;
  el.querySelectorAll("[data-gs]").forEach((b) => b.addEventListener("click", async () => {
    await sb.from("guided_sessions").update({ status: b.dataset.act, reviewed_by: currentProfile.id, reviewed_at: new Date().toISOString() }).eq("id", b.dataset.gs);
    await refreshFounderReviews();
  }));
  el.querySelectorAll("[data-ms]").forEach((b) => b.addEventListener("click", async () => {
    const text = $(`draft-${b.dataset.ms}`).value.trim(); if (!text) return;
    await sb.from("messages").update({ human_response: text, status: "answered", responded_by: currentProfile.id, responded_at: new Date().toISOString() }).eq("id", b.dataset.ms);
    await refreshFounderReviews(); await refreshFounderMessages();
  }));
}

async function refreshFounderRequests() {
  const el = $("founder-requests"); if (!el) return;
  const { data } = await sb.from("service_requests").select("*").order("created_at", { ascending: false }).limit(30);
  const reqs = data || [];
  const ids = [...new Set(reqs.map((r) => r.user_id))];
  const [{ data: profs }, { data: partners }, { data: offers }] = await Promise.all([
    ids.length ? sb.from("profiles").select("id,full_name").in("id", ids) : Promise.resolve({ data: [] }),
    sb.from("partner_orgs").select("id,name"), sb.from("partner_offerings").select("id,title"),
  ]);
  const nm = {}; (profs || []).forEach((p) => (nm[p.id] = p.full_name));
  const pn = {}; (partners || []).forEach((p) => (pn[p.id] = p.name));
  const on = {}; (offers || []).forEach((o) => (on[o.id] = o.title));
  el.innerHTML = reqs.map((r) => `
    <div class="list-item"><strong>${esc(nm[r.user_id])}</strong> &middot; ${esc(on[r.offering_id] || "")} <span class="muted small">(${esc(pn[r.partner_id] || "")})</span>
      <select data-req="${r.id}">${["requested", "confirmed", "fulfilled", "cancelled"].map((s) => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select></div>`).join("") || `<p class="muted small">No requests yet.</p>`;
  el.querySelectorAll("[data-req]").forEach((s) => s.addEventListener("change", async () => {
    await sb.from("service_requests").update({ status: s.value, updated_at: new Date().toISOString() }).eq("id", s.dataset.req);
  }));
}

async function refreshFounderPartners() {
  const { data } = await sb.from("partner_orgs").select("*").order("created_at", { ascending: false });
  const { data: offers } = await sb.from("partner_offerings").select("*");
  $("founder-partner-list").innerHTML = (data || []).map((p) => `
    <div class="list-item">${esc(p.name)} <span class="muted small">(${esc(p.category)})</span> ${p.active === false ? "<span class='badge'>hidden</span>" : ""}
      ${(offers || []).filter((o) => o.partner_id === p.id).map((o) => `<div class="muted small">&bull; ${esc(o.title)}</div>`).join("")}
      <button class="btn-ghost" data-toggle="${p.id}" data-active="${p.active === false ? "1" : "0"}">${p.active === false ? "Show" : "Hide"}</button></div>`).join("") || `<p class="muted small">No partners yet.</p>`;
  $("founder-partner-list").querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", async () => {
    await sb.from("partner_orgs").update({ active: b.dataset.active === "1" }).eq("id", b.dataset.toggle);
    await refreshFounderPartners();
  }));
  const sel = $("new-offer-partner");
  if (sel) sel.innerHTML = (data || []).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
}

async function refreshFounderMessages() {
  const { data } = await sb.from("messages").select("*, profiles!messages_user_id_fkey(full_name)").neq("status", "pending_review").order("created_at", { ascending: false }).limit(20);
  $("messages-list").innerHTML = (data || []).map((m) => `
    <div class="list-item">
      <span class="badge ${m.status}">${m.status}</span>${m.requires_human_review ? ` <span class="badge">needs human</span>` : ""}
      <strong>${esc(m.profiles?.full_name || "User")}:</strong> ${esc(m.message)}
      ${m.ai_response ? `<div class="muted small" style="margin-top:4px;">AI reply (audit): ${esc(m.ai_response)}</div>` : ""}
      ${m.status === "open" ? `
        <div style="margin-top:6px;"><input type="text" id="reply-${m.id}" placeholder="Reply..." style="margin-bottom:4px;" />
        <button class="btn-secondary" onclick="replyToMessage('${m.id}')">Send Reply</button></div>`
        : m.human_response ? `<div class="muted small" style="margin-top:4px;">Replied: ${esc(m.human_response)}</div>` : ""}
    </div>`).join("") || `<p class="muted small">No messages yet.</p>`;
}

function wireFounderV5() {
  $("add-partner")?.addEventListener("click", async () => {
    const name = $("new-partner-name").value.trim(); if (!name) return;
    const { error } = await sb.from("partner_orgs").insert({
      name, category: $("new-partner-type").value, description: $("new-partner-desc").value.trim() || null, integration_type: "manual",
    });
    if (error) return alert("Error: " + error.message);
    $("new-partner-name").value = ""; $("new-partner-desc").value = "";
    await refreshFounderPartners();
  });
  $("add-offering")?.addEventListener("click", async () => {
    const partner_id = $("new-offer-partner").value, title = $("new-offer-title").value.trim();
    if (!partner_id || !title) return;
    const { error } = await sb.from("partner_offerings").insert({ partner_id, title, description: $("new-offer-desc").value.trim() || null });
    if (error) return alert("Error: " + error.message);
    $("new-offer-title").value = ""; $("new-offer-desc").value = "";
    await refreshFounderPartners();
  });
}

window.initV5Founder = async function () {
  wireFounderV5();
  await Promise.all([refreshFounderAlerts(), refreshFounderReviews(), refreshFounderRequests()]);
  if (alertTimer) clearInterval(alertTimer);
  alertTimer = setInterval(() => { refreshFounderAlerts(); refreshFounderReviews(); }, 30000);
};

// Register the service worker on every load so the installed app can receive push.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("service-worker.js").catch(() => {}));
}

// ---------------- Change password (all roles) ----------------
window.addEventListener("DOMContentLoaded", () => {
  const st = (m, bad) => { const e = document.getElementById("pw-status"); e.textContent = m; e.style.color = bad ? "#B3261E" : "#0E7C7B"; };
  document.getElementById("pw-btn")?.addEventListener("click", () => { st(""); document.getElementById("pw-modal").style.display = "flex"; });
  document.getElementById("pw-close")?.addEventListener("click", () => { document.getElementById("pw-modal").style.display = "none"; });
  document.getElementById("pw-save")?.addEventListener("click", async () => {
    const a = document.getElementById("pw-new").value, b = document.getElementById("pw-confirm").value;
    if (a.length < 8) return st("Please use at least 8 characters.", true);
    if (a !== b) return st("The two passwords don't match.", true);
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) return st(error.message, true);
    document.getElementById("pw-new").value = ""; document.getElementById("pw-confirm").value = "";
    st("Password changed.");
  });
});

// ---------------- Push notifications (replaces the v4 opt-in; shows real errors) ----------------
async function setupPushOptIn() {
  const top = $("enable-push-btn"), second = $("enable-push-btn2"), status = $("push-status");
  const say = (m, bad) => { if (status) { status.textContent = m; status.style.color = bad ? "#B3261E" : ""; } };
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);

  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    say(ios && !window.navigator.standalone
      ? "On iPhone, add Qalb to your Home Screen first, then open it from there."
      : "This browser does not support notifications. Try Chrome on Android, or the installed app on iPhone.", true);
    if (second) second.style.display = "none";
    return;
  }
  if (typeof VAPID_PUBLIC_KEY === "undefined" || !VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY.startsWith("YOUR_")) {
    say("Notifications are not configured yet (missing key).", true); return;
  }

  async function ensureSubscription() {
    await navigator.serviceWorker.register("service-worker.js");
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
    const j = sub.toJSON();
    await sb.from("push_subscriptions").delete().eq("endpoint", j.endpoint).eq("user_id", currentProfile.id);
    const { error } = await sb.from("push_subscriptions").insert({ user_id: currentProfile.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
    if (error) throw new Error("Could not save this device: " + error.message);
  }
  async function enable() {
    try {
      say("Setting up...");
      const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (perm !== "granted") { say("Notifications are blocked. Open your browser's site settings for this app and allow notifications, then try again.", true); return; }
      await ensureSubscription();
      say("Done. This device will now receive your reminders. Tap 'Send me a test notification' to check.");
      if (top) top.style.display = "none";
    } catch (e) { console.error("Push setup failed:", e); say("Could not turn on notifications: " + (e.message || e), true); }
  }
  [top, second].forEach((b) => { if (b) b.onclick = enable; });

  if (Notification.permission === "granted") {
    // permission already given: quietly make sure this device is registered
    try { await ensureSubscription(); if (top) top.style.display = "none"; say("This device is registered for reminders."); }
    catch (e) { console.error(e); if (top) top.style.display = "block"; say("This device is not registered yet. " + (e.message || ""), true); }
  } else if (Notification.permission === "denied") {
    say("Notifications are blocked for this app. Allow them in your browser's site settings, then reload.", true);
  } else if (top) top.style.display = "block";
}

// ---------------- Founder nudges: save + push ----------------
async function refreshFounderOrgs() {
  const { data: orgs } = await sb.from("orgs").select("*").order("created_at", { ascending: false });
  $("org-list").innerHTML = (orgs || []).map((o) => `<div class="list-item">${esc(o.name)} <span class="muted small">(${esc(o.org_type)}) \u2014 code: <strong>${esc(o.join_code)}</strong></span></div>`).join("") || `<p class="muted small">No organisations yet.</p>`;
  $("founder-target-org").innerHTML = `<option value="__all__">Everyone (all individuals)</option>` + (orgs || []).map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join("");
}
window.addEventListener("DOMContentLoaded", () => {
  $("founder-send-nudge")?.addEventListener("click", async () => {
    const message = $("founder-nudge-msg").value.trim();
    const st = $("founder-nudge-status");
    if (!message) return;
    st.textContent = "Sending...";
    let body = { message };
    if (selectedSegment === "all") {
      const org = $("founder-target-org").value;
      body = org === "__all__" ? { message, mode: "all" } : { message, mode: "org", org_id: org };
    } else {
      const { data: rows, error } = await sb.rpc("get_segment_users", { segment: selectedSegment });
      if (error) { st.textContent = "Error: " + error.message; return; }
      body = { message, mode: "users", user_ids: (rows || []).map((r) => r.user_id) };
    }
    try {
      const { data, error } = await sb.functions.invoke("send-nudge", { body });
      if (error) throw error;
      st.textContent = data?.count ? `Sent to ${data.count} people (${data.pushed} phones notified).` : "No one matches that target.";
      if (data?.count) $("founder-nudge-msg").value = "";
    } catch (e) { console.error(e); st.textContent = "Could not send. Check the send-nudge function is deployed."; }
  });
});

// keep the user's nudge list fresh
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && typeof currentProfile !== "undefined" && currentProfile?.role === "individual" && typeof refreshNudgeFeed === "function") refreshNudgeFeed();
});
setInterval(() => {
  if (!document.hidden && typeof currentProfile !== "undefined" && currentProfile?.role === "individual" && typeof refreshNudgeFeed === "function") refreshNudgeFeed();
}, 60000);
