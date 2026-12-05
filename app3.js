// ============================================================
// Qalb Health — v6 app, part 1: core, onboarding, Today
// Needs: app.js, app2.js ($, esc, iso, sb, currentProfile, loadConsents, V5, wireSOS), scores.js
// ============================================================
const CONSENT_V6 = "v2";
const V6 = {
  tab: "today", health: null, labs: null, logs: [], snaps: [], food: null, plan: null, docs: [], learn: [],
  msgs: [], selDay: null, draft: null, hhs: null, risk: null, deferredInstall: null, booted: false,
};
const ACT = {};
const todayStr = () => qatarToday();
const fmtDay = (s) => new Date(s + "T12:00:00Z");
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const firstName = () => (currentProfile?.full_name || "").split(" ")[0] || "there";
const dayNumber = () => V6.health?.onboarded_at ? daysSince(V6.health.onboarded_at) + 1 : 1;
const inSettlingPeriod = () => dayNumber() <= SETTLING_DAYS;
const isStandalone = () => window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
const deviceOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) ? "ios" : /Android/.test(navigator.userAgent) ? "android" : "other";

const ICON = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20C5 15 3 12 3 9a4.5 4.5 0 0 1 9-1.5A4.5 4.5 0 0 1 21 9c0 3-2 6-9 11z"/></svg>',
  plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>',
  care: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/><rect x="3" y="3" width="18" height="18" rx="5"/></svg>',
  me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
};

// ---------------- containers, sheets, toast, click delegation ----------------
function mountV6() {
  if (V6.booted) return;
  V6.booted = true;
  const host = document.createElement("div");
  host.innerHTML = `
    <div id="v6-story" class="v6-story"></div>
    <div id="v6-full" class="v6-full"><div class="v6-full-in" id="v6-full-in"></div></div>
    <div id="v6-sheet" class="v6-sheet"><div class="v6-sheet-in" id="v6-sheet-in"></div></div>
    <div id="v6-toast" class="v6-toast"></div>`;
  document.body.appendChild(host);
  const main = document.createElement("main");
  main.id = "view-v6";
  main.innerHTML = `<div id="v6-body"></div><nav class="v6-tabs"><div class="v6-tabs-in" id="v6-tabs"></div></nav>`;
  document.getElementById("app-shell").insertBefore(main, document.getElementById("view-individual"));
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (el && ACT[el.dataset.act]) { ACT[el.dataset.act](el, e); }
    if (e.target.id === "v6-sheet") closeSheet();
  });
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); V6.deferredInstall = e; });
}
function toast(msg, ms = 3200) {
  const t = $("v6-toast"); t.textContent = msg; t.style.display = "block";
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.style.display = "none"), ms);
}
function openSheet(html) { $("v6-sheet-in").innerHTML = html; $("v6-sheet").classList.add("open"); $("v6-sheet-in").scrollTop = 0; }
function closeSheet() { $("v6-sheet").classList.remove("open"); }
function openFull(html) { $("v6-full-in").innerHTML = html; $("v6-full").classList.add("open"); $("v6-full").scrollTop = 0; }
function closeFull() { $("v6-full").classList.remove("open"); }
ACT.closeSheet = closeSheet;
ACT.closeFull = closeFull;
const chips = (opts, sel, act, multi) => `<div class="v6-chips">${opts.map(([v, l]) => {
  const on = multi ? (sel || []).includes(v) : String(sel) === String(v);
  return `<button type="button" class="v6-chip ${on ? "on" : ""}" data-act="${act}" data-v="${esc(v)}">${esc(l)}</button>`; }).join("")}</div>`;
const toggleIn = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };

// ---------------- boot ----------------
window.initV6 = async function () {
  document.querySelector(".app-shell").classList.add("v6");
  mountV6();
  $("view-v6").style.display = "block";
  try { if (typeof wireSOS === "function") wireSOS(); } catch (e) {}
  await loadConsents();
  const { data: health } = await sb.from("health_profiles").select("*").eq("user_id", currentProfile.id).maybeSingle();
  V6.health = health; currentHealth = health;
  if (!health || !health.onboarded_at) {
    await runOnboarding(health);
  } else if (!v6ConsentOk()) {
    await new Promise((res) => openConsentCard(res));
  }
  await loadAll();
  renderTabs(); renderTab();
  if (!V6.health.tour_done) setTimeout(() => startTour(), 400);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && V6.booted) { loadAll().then(renderTab); } });
};

function v6ConsentOk() {
  return ["terms_privacy", "health_data"].every((k) => { const c = V5.consents[k]; return c && c.granted && c.version === CONSENT_V6; });
}

async function loadAll() {
  const uid = currentProfile.id;
  const since = addDaysStr(todayStr(), -90);
  const [h, labs, logs, snaps, food, plan, docs, learn, nudge] = await Promise.all([
    sb.from("health_profiles").select("*").eq("user_id", uid).maybeSingle(),
    sb.from("lab_results").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    sb.from("checkins").select("*").eq("user_id", uid).gte("log_date", since).order("log_date", { ascending: false }),
    sb.from("score_snapshots").select("*").eq("user_id", uid).order("snap_date", { ascending: true }).limit(120),
    sb.from("food_checks").select("*").eq("user_id", uid).order("week_start", { ascending: false }).limit(1).maybeSingle(),
    sb.from("weekly_plans").select("*").eq("user_id", uid).maybeSingle(),
    sb.from("documents").select("*").eq("user_id", uid).order("created_at", { ascending: false }),
    sb.from("learn_cards").select("*").eq("active", true).order("sort"),
    sb.from("nudges").select("message,created_at").eq("target_user", uid).gte("created_at", new Date(Date.now() - 2 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  V6.nudge = nudge.data || null;
  V6.health = h.data || V6.health; currentHealth = V6.health;
  V6.labs = labs.data || null; currentLabResult = V6.labs;
  V6.logs = logs.data || []; V6.snaps = snaps.data || []; V6.food = food.data || null;
  V6.plan = plan.data || null; V6.docs = docs.data || []; V6.learn = learn.data || [];
  recomputeScores();
}
function dataForScores() {
  return { health: V6.health, labs: V6.labs, logs: V6.logs, food: V6.food, startDate: V6.health?.onboarded_at ? V6.health.onboarded_at.slice(0, 10) : null };
}
function recomputeScores() {
  V6.hhs = computeHHS(dataForScores());
  V6.risk = computeRisk(dataForScores());
  persistSnapshot();
}
async function persistSnapshot() {
  const s = V6.hhs; if (!s || s.hhs == null) return;
  const key = `${s.hhs}|${V6.risk?.band || ""}|${s.count}`;
  if (persistSnapshot.last === key) return; persistSnapshot.last = key;
  const row = { user_id: currentProfile.id, snap_date: todayStr(), hhs: s.hhs, habits: s.habits, numbers: s.numbers, parts: s.parts, parts_count: s.count,
    risk_pct: V6.risk?.state === "ok" ? +V6.risk.pct.toFixed(2) : null, risk_band: V6.risk?.state === "ok" ? V6.risk.band : null, method_version: HHS_VERSION };
  const { error } = await sb.from("score_snapshots").upsert(row);
  if (!error) {
    const i = V6.snaps.findIndex((x) => x.snap_date === row.snap_date);
    if (i >= 0) V6.snaps[i] = row; else V6.snaps.push(row);
  }
  // keep the legacy band columns in step so reminders and the AI see the right band
  if (V6.risk?.state === "ok") {
    sb.from("health_profiles").update({ latest_risk_band: V6.risk.band, latest_risk_pct: V6.risk.pct, latest_risk_computed_at: new Date().toISOString() }).eq("user_id", currentProfile.id).then(() => {});
  }
}

// ---------------- tabs ----------------
function renderTabs() {
  const T = [["today", "Today"], ["heart", "Heart"], ["plan", "Plan"], ["care", "Care"], ["me", "Me"]];
  $("v6-tabs").innerHTML = T.map(([k, l]) => `<button class="v6-tab ${V6.tab === k ? "on" : ""}" data-act="tab" data-v="${k}">${ICON[k === "today" ? "today" : k]}${l}</button>`).join("");
}
ACT.tab = (el) => { V6.tab = el.dataset.v; renderTabs(); renderTab(); window.scrollTo(0, 0); };
function renderTab() {
  const fn = { today: renderToday, heart: renderHeart, plan: renderPlan, care: renderCare, me: renderMe }[V6.tab];
  $("v6-body").innerHTML = fn();
  if (V6.tab === "plan" && window.afterPlanRender) afterPlanRender();
}

// ============================================================
// ONBOARDING WIZARD
// ============================================================
const OB = { step: 0, d: {} };
const OB_STEPS = 6;
const COND_OPTS = [["high_bp", "High blood pressure"], ["high_chol", "High cholesterol"], ["diabetes", "Diabetes"], ["kidney", "Kidney disease"], ["thyroid", "Thyroid"], ["other", "Other"]];
const FAM_OPTS = [["heart_attack", "Heart attack or stent"], ["stroke", "Stroke"], ["diabetes", "Diabetes"], ["high_bp", "High blood pressure"], ["high_chol", "High cholesterol"], ["sudden", "Sudden early death"]];
const FAM_WHO = [["parent", "Parent"], ["sibling", "Brother or sister"], ["grandparent", "Grandparent"], ["aunt_uncle", "Aunt or uncle"]];
const MED_OPTS = [["bp", "Blood pressure tablets"], ["chol", "Cholesterol tablets"], ["diab", "Diabetes tablets or insulin"], ["thinner", "Blood thinner"]];
const SMOKE_OPTS = [["never", "Never smoked"], ["former_5plus", "Quit 5+ years ago"], ["former_1_5", "Quit 1 to 5 years ago"], ["former_lt1", "Quit under a year ago"], ["current", "I smoke"], ["vaping", "I vape"]];

function runOnboarding(existing) {
  const h = existing || {};
  OB.step = 0;
  OB.d = {
    birth_year: h.birth_year || "", sex: h.sex ?? null, height: h.height_cm || "", weight: h.weight_kg || "", mobile: h.contact_number || "",
    conds: h.conditions || [], condsOther: h.conditions_other || "", prior: !!h.prior_event, sbp: h.systolic_bp || "",
    fam: h.family_conditions || [], famWho: h.family_who || [], famOther: h.family_other || "",
    meds: [], medsOther: h.medicines || "",
    smoke: h.smoking_status || null, days: h.activity_days ?? null, dur: h.activity_minutes_each || null, sleep: h.sleep_usual || null,
    consent: false,
  };
  if (h.bp_treatment) OB.d.meds.push("bp"); if (h.statin_use) OB.d.meds.push("chol");
  if (h.diabetes && !OB.d.conds.includes("diabetes")) OB.d.conds.push("diabetes");
  return new Promise((resolve) => { OB.done = resolve; drawOB(); });
}
function obShell(inner, canNext = true, nextLabel = "Next") {
  const prog = `<div class="v6-prog">${Array.from({ length: OB_STEPS }, (_, i) => `<i class="${i <= OB.step ? "on" : ""}"></i>`).join("")}</div>`;
  return `${prog}${inner}
    <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px;padding-top:8px">
      <button class="v6-btn" data-act="obNext" ${canNext ? "" : "disabled"}>${nextLabel}</button>
      ${OB.step > 0 && OB.step < OB_STEPS - 1 ? `<button class="v6-btn ghost" style="align-self:center" data-act="obBack">Back</button>` : ""}
    </div>`;
}
function drawOB() {
  const d = OB.d; let html = "", ok = true, label = "Next";
  if (OB.step === 0) {
    html = `<h1 class="v6-h1">Hi ${esc(firstName())}. Here is what to expect.</h1>
      <p class="v6-sub">Qalb is built to fit into a normal day. Nothing here is a chore.</p>
      <div class="v6-card" style="display:flex;flex-direction:column;gap:12px">
        <div class="v6-step"><b>1</b><div><strong>5 minutes, once</strong><br><span class="v6-sub">Set-up. Four short steps, then you are in.</span></div></div>
        <div class="v6-step"><b>2</b><div><strong>1 minute a day</strong><br><span class="v6-sub">A quick log of sleep and activity.</span></div></div>
        <div class="v6-step"><b>3</b><div><strong>1 minute a week</strong><br><span class="v6-sub">A short food check.</span></div></div>
        <div class="v6-step"><b>4</b><div><strong>2 minutes, only if you like</strong><br><span class="v6-sub">Extra checks. Skip anything beyond the four set-up steps.</span></div></div>
      </div>
      <p class="v6-small">You can change any answer later in Me.</p>
      <button class="v6-btn ghost" style="align-self:center" data-act="signout">Not you? Sign out</button>`;
    label = "Let's start";
  } else if (OB.step === 1) {
    const yr = parseInt(d.birth_year);
    ok = yr >= 1920 && yr <= new Date().getFullYear() - 16 && d.sex !== null && parseFloat(d.height) > 100 && parseFloat(d.weight) > 25 && !!(d.mobile || "").trim();
    html = `<h1 class="v6-h1">About you</h1><p class="v6-sub">So we can work out your numbers properly.</p>
      <div><label class="v6-label">Mobile number (with country code)</label><input type="tel" id="w-mobile" value="${esc(d.mobile)}" placeholder="+974 5XXX XXXX" data-bind="mobile"></div>
      <div><label class="v6-label">Year of birth</label><input type="number" id="w-year" value="${esc(d.birth_year)}" placeholder="1985" data-bind="birth_year"></div>
      <div><label class="v6-label">Sex at birth</label>${chips([[0, "Male"], [1, "Female"]], d.sex, "obSex")}</div>
      <div class="v6-row"><div style="flex:1"><label class="v6-label">Height (cm)</label><input type="number" id="w-height" value="${esc(d.height)}" data-bind="height"></div>
      <div style="flex:1"><label class="v6-label">Weight (kg)</label><input type="number" id="w-weight" value="${esc(d.weight)}" data-bind="weight"></div></div>`;
  } else if (OB.step === 2) {
    html = `<h1 class="v6-h1">Your health</h1><p class="v6-sub">Tap anything that applies. Skip what does not.</p>
      <div><label class="v6-label">Do you have any of these?</label>${chips(COND_OPTS, d.conds, "obCond", true)}
        ${d.conds.includes("other") ? `<input type="text" id="w-condother" style="margin-top:8px" placeholder="Tell us briefly" value="${esc(d.condsOther)}" data-bind="condsOther">` : ""}</div>
      <div>${chips([["y", "I have had a heart attack, stroke or stent"]], d.prior ? "y" : "", "obPrior")}</div>
      <div><label class="v6-label">Heart problems in your family?</label>${chips(FAM_OPTS, d.fam, "obFam", true)}
        ${d.fam.length ? `<label class="v6-label">Who?</label>${chips(FAM_WHO, d.famWho, "obFamWho", true)}<input type="text" style="margin-top:8px" placeholder="Anything else to add (optional)" value="${esc(d.famOther)}" data-bind="famOther">` : ""}</div>
      <div><label class="v6-label">Medicines you take (optional)</label>${chips(MED_OPTS, d.meds, "obMed", true)}
        <input type="text" style="margin-top:8px" placeholder="Other medicines (optional)" value="${esc(d.medsOther)}" data-bind="medsOther"></div>
      <div><label class="v6-label">Last blood pressure you remember, top number (optional)</label><input type="number" value="${esc(d.sbp)}" placeholder="e.g. 128" data-bind="sbp"></div>`;
  } else if (OB.step === 3) {
    ok = d.smoke && d.days !== null && d.dur && d.sleep;
    html = `<h1 class="v6-h1">Your usual week</h1><p class="v6-sub">A rough picture is fine.</p>
      <div><label class="v6-label">Smoking or vaping</label>${chips(SMOKE_OPTS, d.smoke, "obSmoke")}</div>
      <div><label class="v6-label">Days a week you move enough to breathe harder (you can talk, but not sing)</label>${chips([0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]), d.days, "obDays")}</div>
      <div><label class="v6-label">About how long each time?</label>${chips([[10, "10 min"], [20, "20 min"], [30, "30 min"], [45, "45 min"], [60, "60+ min"]], d.dur, "obDur")}</div>
      <div><label class="v6-label">Hours of sleep on a usual night</label>${chips([[4.5, "Under 5"], [5.5, "5"], [6.5, "6"], [7.5, "7"], [8.5, "8"], [9.5, "9+"]], d.sleep, "obSleep")}</div>`;
  } else if (OB.step === 4) {
    ok = d.consent;
    html = `<h1 class="v6-h1">Before we begin</h1>
      <div class="v6-card" style="display:flex;flex-direction:column;gap:10px;font-size:16px">
        <div>Qalb helps you look after your heart. It does not diagnose or treat, and it is not an emergency service.</div>
        <div>We use the health details you share to work out your scores and coach you. Your data is stored securely on cloud servers in Japan.</div>
        <div>Only you and the Qalb team see your details. Your employer or insurer never does.</div>
      </div>
      <button class="v6-btn ghost" style="align-self:flex-start" data-act="showConsent">Read details</button>
      <label class="v6-switch" style="background:#fff;border:1.5px solid #CFE0E3;border-radius:14px;padding:10px 14px"><span>I agree to the Terms and Privacy Notice, and to Qalb using my health details as described.</span><input type="checkbox" id="w-consent" ${d.consent ? "checked" : ""} data-act="obConsent"></label>
      <p class="v6-small">You can ask us to delete your data at any time.</p>`;
    label = "Agree and continue";
  } else if (OB.step === 5) {
    const bmi = bmiOf(d.weight, d.height);
    html = `<h1 class="v6-h1">Your starting point</h1>
      <div class="v6-card"><div class="v6-small" style="font-weight:700">Body mass index (BMI)</div>
        <div style="font-size:44px;font-weight:800;letter-spacing:-1px">${bmi ?? "-"}</div>
        <div style="font-weight:700">${bmiWord(bmi)}</div>
        ${bmiScale(bmi)}
        <p class="v6-sub" style="margin-top:12px">BMI is a rough guide. Your Heart Health Score looks at it together with your habits and your lab numbers.</p></div>
      <p class="v6-sub">That is all for set-up. Next: a quick look around, then your first log.</p>`;
    label = "Finish set-up";
  }
  openFull(obShell(html, ok, label));
  $("v6-full-in").querySelectorAll("[data-bind]").forEach((inp) => inp.addEventListener("input", () => {
    OB.d[inp.dataset.bind] = inp.value;
    const btn = $("v6-full-in").querySelector('[data-act="obNext"]'); if (btn && (OB.step === 1)) { drawOBButtonOnly(); }
  }));
}
function drawOBButtonOnly() {
  const d = OB.d, yr = parseInt(d.birth_year);
  const ok = yr >= 1920 && yr <= new Date().getFullYear() - 16 && d.sex !== null && parseFloat(d.height) > 100 && parseFloat(d.weight) > 25 && !!(d.mobile || "").trim();
  const btn = $("v6-full-in").querySelector('[data-act="obNext"]'); if (btn) btn.disabled = !ok;
}
function bmiOf(w, h) { w = parseFloat(w); h = parseFloat(h); return w > 0 && h > 0 ? +(w / ((h / 100) ** 2)).toFixed(1) : null; }
function bmiWord(b) { return b == null ? "" : b < 18.5 ? "Below the usual range" : b < 23 ? "In the usual range" : b < 27.5 ? "Above the usual range" : "Well above the usual range"; }
function bmiScale(b) {   // neutral one-colour scale, no traffic lights
  const pos = b == null ? 0 : Math.max(0, Math.min(100, ((b - 15) / 25) * 100));
  return `<div style="position:relative;margin-top:14px"><div class="v6-bar" style="height:12px"><i style="width:100%;background:#9CC3C8"></i></div>
    <div style="position:absolute;top:-4px;left:calc(${pos}% - 10px);width:20px;height:20px;border-radius:50%;background:#1E2D33;border:3px solid #fff"></div></div>
    <div class="v6-between v6-small" style="margin-top:6px"><span>15</span><span>23</span><span>27.5</span><span>40</span></div>`;
}
ACT.obSex = (el) => { OB.d.sex = Number(el.dataset.v); drawOB(); };
ACT.obCond = (el) => { toggleIn(OB.d.conds, el.dataset.v); drawOB(); };
ACT.obPrior = () => { OB.d.prior = !OB.d.prior; drawOB(); };
ACT.obFam = (el) => { toggleIn(OB.d.fam, el.dataset.v); drawOB(); };
ACT.obFamWho = (el) => { toggleIn(OB.d.famWho, el.dataset.v); drawOB(); };
ACT.obMed = (el) => { toggleIn(OB.d.meds, el.dataset.v); drawOB(); };
ACT.obSmoke = (el) => { OB.d.smoke = el.dataset.v; drawOB(); };
ACT.obDays = (el) => { OB.d.days = Number(el.dataset.v); drawOB(); };
ACT.obDur = (el) => { OB.d.dur = Number(el.dataset.v); drawOB(); };
ACT.obSleep = (el) => { OB.d.sleep = Number(el.dataset.v); drawOB(); };
ACT.obConsent = (el) => { OB.d.consent = el.checked; const b = $("v6-full-in").querySelector('[data-act="obNext"]'); if (b) b.disabled = !el.checked; };
ACT.obBack = () => { OB.step = Math.max(0, OB.step - 1); drawOB(); };
ACT.obNext = async (el) => {
  if (OB.step < OB_STEPS - 1) { OB.step++; drawOB(); return; }
  el.disabled = true; el.textContent = "Saving...";
  const ok = await saveOnboarding();
  if (!ok) { el.disabled = false; el.textContent = "Finish set-up"; return; }
  closeFull(); const done = OB.done; OB.done = null; done && done();
};
async function saveOnboarding() {
  const d = OB.d, uid = currentProfile.id;
  const year = parseInt(d.birth_year), bmi = bmiOf(d.weight, d.height);
  const famPos = d.fam.length > 0 && d.famWho.some((w) => w === "parent" || w === "sibling");
  const payload = {
    user_id: uid, birth_year: year, age: new Date().getFullYear() - year, sex: d.sex, height_cm: parseFloat(d.height), weight_kg: parseFloat(d.weight), bmi,
    contact_number: d.mobile.trim(), whatsapp_number: d.mobile.trim(),
    smoking_status: d.smoke, smoker: d.smoke === "current" || d.smoke === "vaping",
    activity_days: d.days, activity_minutes_each: d.dur, sleep_usual: d.sleep,
    conditions: d.conds, conditions_other: d.conds.includes("other") ? d.condsOther : null,
    diabetes: d.conds.includes("diabetes") || d.meds.includes("diab"), bp_treatment: d.meds.includes("bp"), statin_use: d.meds.includes("chol"),
    prior_event: d.prior, family_conditions: d.fam, family_who: d.famWho, family_other: d.famOther || null, family_history: famPos,
    medicines: d.medsOther || null, systolic_bp: parseFloat(d.sbp) || null,
    onboarded_at: V6.health?.onboarded_at || new Date().toISOString(), updated_at: new Date().toISOString(),
  };
  const { error } = await sb.from("health_profiles").upsert(payload);
  if (error) { alert("Could not save: " + error.message); return false; }
  const rows = ["terms_privacy", "health_data"].map((k) => ({ user_id: uid, consent_key: k, granted: true, version: CONSENT_V6 }));
  const { error: ce } = await sb.from("consents").insert(rows);
  if (ce) { alert("Could not save your consent: " + ce.message); return false; }
  await loadConsents();
  V6.health = { ...(V6.health || {}), ...payload }; currentHealth = V6.health;
  return true;
}

// ---- consent details (full plain-language text) ----
const CONSENT_DETAIL = [
  ["What Qalb is", "Qalb is a heart-health coaching and screening tool. It gives you scores and everyday guidance. It does not diagnose or treat any condition, and it is not an emergency service. In an emergency call 999."],
  ["What we collect", "Details you give us: name, mobile number, year of birth, sex, height, weight, health conditions, family history, medicines, smoking, and your daily logs of sleep, activity and food. Blood pressure readings you enter. Lab reports you upload, and the values our team types in from them."],
  ["Why we use it", "To calculate your Heart Health Score and Heart Risk Score, to build and track your plan, to send reminders you choose, and to give you advice that fits you."],
  ["The AI helper", "If you choose, an AI service helps write answers in Ask Qalb. Before anything is sent, your name, contact details and ID are removed, and only the minimum needed is shared. If you say no, a person at Qalb answers instead. We ask you at the moment you first use it."],
  ["Who sees your data", "You, and the Qalb team members who look after your care. Your employer or insurer never sees your personal details, only combined trends from groups of five or more people."],
  ["Where it is stored", "Your data is stored securely on cloud servers in Japan."],
  ["How long we keep it", "Ask Qalb chats are deleted after 30 days. Your other details stay until you ask us to delete them."],
  ["Your choices", "You can see and change your answers in Me. You can ask us to delete your data at any time. Optional choices (AI helper, lock-screen reminder details, research) can be changed whenever you like."],
  ["Research (optional)", "You can allow your fully de-identified data to be used to improve Qalb and for research, never with your name or contact details. This is off unless you switch it on in Me."],
  ["Videos", "Short learning videos come from YouTube. A video only loads when you tap it, and we use YouTube's privacy-enhanced mode."],
  ["Contact", "ahamed@qalbhealth.com"],
];
ACT.showConsent = () => openSheet(`<div class="v6-between"><h2 class="v6-h2">Terms and Privacy</h2><button class="v6-btn ghost" data-act="closeSheet">Close</button></div>
  ${CONSENT_DETAIL.map(([t, b]) => `<div><strong>${esc(t)}</strong><div class="v6-sub">${esc(b)}</div></div>`).join("")}
  <p class="v6-small">Version ${CONSENT_V6}. Plain-language summary.</p>`);
function openConsentCard(resolve) {
  openFull(`<h1 class="v6-h1">One quick update</h1>
    <p class="v6-sub">We have a new, shorter privacy summary. Please read it and agree to keep using Qalb.</p>
    <button class="v6-btn sec" data-act="showConsent">Read details</button>
    <label class="v6-switch" style="background:#fff;border:1.5px solid #CFE0E3;border-radius:14px;padding:10px 14px"><span>I agree to the Terms and Privacy Notice, and to Qalb using my health details as described.</span><input type="checkbox" id="cc2" data-act="cc2"></label>
    <button class="v6-btn" id="cc2-btn" disabled data-act="cc2go">Continue</button>`);
  openConsentCard.res = resolve;
}
ACT.cc2 = (el) => { $("cc2-btn").disabled = !el.checked; };
ACT.cc2go = async () => {
  const rows = ["terms_privacy", "health_data"].map((k) => ({ user_id: currentProfile.id, consent_key: k, granted: true, version: CONSENT_V6 }));
  const { error } = await sb.from("consents").insert(rows); if (error) return alert("Could not save: " + error.message);
  await loadConsents(); closeFull(); openConsentCard.res && openConsentCard.res();
};

// ============================================================
// TODAY
// ============================================================
function logFor(date) { return V6.logs.find((l) => l.log_date === date) || null; }
function draftFromRow(row, date) {
  return { date, sleep_hours: row?.sleep_hours ?? null, sleep_quality: row?.sleep_quality ?? null, lights_out_ok: row?.lights_out_ok ?? null,
    entries: Array.isArray(row?.activity_log) ? row.activity_log.map((x) => ({ ...x })) : [], noAct: false, sys: row?.systolic_bp ?? "", dia: row?.diastolic_bp ?? "", eff: "hard", mins: 30, type: "Walk", dirty: false };
}
function currentDraft() {
  const day = V6.selDay || todayStr();
  if (!V6.draft || V6.draft.date !== day) V6.draft = draftFromRow(logFor(day), day);
  return V6.draft;
}
const EFFORTS = [["easy", "Easy"], ["hard", "Harder breathing"], ["very_hard", "Very hard"]];
const EFFORT_WORD = { easy: "Easy", hard: "Harder breathing", very_hard: "Very hard" };
const ACT_TYPES = ["Walk", "Run", "Gym", "Swim", "Cycle", "Sport", "Other"];

function gapMessage() {
  const logged = V6.logs.map((l) => l.log_date).sort();
  const last = logged[logged.length - 1];
  const t = todayStr();
  if (!last) return dayNumber() <= 3 ? `Day ${dayNumber()} of settling in. One quick log is enough.` : "";
  if (last === t) return "";
  const gap = Math.round((fmtDay(t) - fmtDay(last)) / 864e5);
  if (gap === 1) return "Yesterday slipped by. That happens. Today is what counts.";
  if (gap >= 3) return "Welcome back. No catching up needed, just log today.";
  return "";
}
function renderToday() {
  const t = todayStr(), sel = V6.selDay || t, d = currentDraft();
  const strip = Array.from({ length: 7 }, (_, i) => addDaysStr(t, i - 6)).map((ds) => {
    const dt = fmtDay(ds); const done = !!logFor(ds);
    return `<button class="v6-day ${ds === sel ? "on" : ""} ${done ? "done" : ""}" data-act="selDay" data-v="${ds}">${ds === t ? "Today" : DOW[dt.getUTCDay()]}<b>${dt.getUTCDate()}</b><span class="dot"></span></button>`;
  }).join("");
  const hasPlan = !!V6.plan;
  const trend = V6.hhs && V6.hhs.hhs != null ? trendLine(V6.snaps, inSettlingPeriod()) : "";
  const startHere = !V6.plan || !V6.labs || V6.docs.length === 0 ? startHereCard() : "";
  const gm = gapMessage();
  const cards = [];
  if (gm) cards.push(`<div class="v6-warm">${esc(gm)}</div>`);
  else if (V6.nudge) cards.push(`<div class="v6-tint"><span class="v6-small" style="font-weight:700">From Qalb</span><br>${esc(V6.nudge.message)}</div>`);
  if (!V6.health.reminders_on || (("Notification" in window) && Notification.permission !== "granted"))
    cards.push(`<div class="v6-tint v6-between"><span><strong>Reminders are off.</strong> A gentle nudge at your chosen time helps you keep going.</span><button class="v6-btn sec" style="width:auto;min-height:44px" data-act="enableReminders">Turn on</button></div>`);
  if (!isStandalone() && !localStorage.getItem("qalb_install_dismissed"))
    cards.push(`<div class="v6-tint v6-between"><span><strong>Get the Qalb app.</strong> Add it to your phone in 30 seconds.</span><span class="v6-row"><button class="v6-btn sec" style="width:auto;min-height:44px" data-act="installGuide">Show me</button><button class="v6-btn ghost" data-act="dismissInstall" aria-label="Dismiss">x</button></span></div>`);

  const sleepOpts = [[4.5, "Under 5"], [5.5, "5"], [6.5, "6"], [7.5, "7"], [8.5, "8"], [9.5, "9+"]];
  const faces = ["\u{1F61E}", "\u{1F615}", "\u{1F610}", "\u{1F642}", "\u{1F604}"];
  const counted = d.entries.filter((e) => e.effort !== "easy").reduce((s, e) => s + e.minutes, 0);
  const easy = d.entries.filter((e) => e.effort === "easy").reduce((s, e) => s + e.minutes, 0);

  return `<div class="v6-pad">
    <div><h1 class="v6-h1">${sel === t ? "Today" : "Log for " + DOW[fmtDay(sel).getUTCDay()] + " " + fmtDay(sel).getUTCDate()}</h1>
      <p class="v6-sub">${trend ? esc(trend) : "Hi " + esc(firstName()) + "."}${inSettlingPeriod() ? ` Day ${dayNumber()} of ${SETTLING_DAYS}.` : ""}</p></div>
    <div class="v6-strip">${strip}</div>
    ${cards.join("")}
    ${startHere}
    <div class="v6-card" style="display:flex;flex-direction:column;gap:14px">
      <div class="v6-h2">Sleep</div>
      <div><label class="v6-label">Hours slept</label>${chips(sleepOpts, d.sleep_hours, "dSleep")}</div>
      <div><label class="v6-label">How did it feel?</label><div class="v6-chips">${faces.map((f, i) => `<button type="button" class="v6-chip ${d.sleep_quality === i + 1 ? "on" : ""}" style="font-size:24px;min-width:52px" aria-label="${["Very poor", "Poor", "Okay", "Good", "Very good"][i]}" data-act="dQual" data-v="${i + 1}">${f}</button>`).join("")}</div></div>
      ${hasPlan ? `<div><label class="v6-label">Lights out on time?</label>${chips([["yes", "Yes"], ["no", "Not quite"]], d.lights_out_ok === null ? "" : d.lights_out_ok ? "yes" : "no", "dLights")}</div>` : ""}
    </div>
    <div class="v6-card" style="display:flex;flex-direction:column;gap:12px">
      <div class="v6-between"><div class="v6-h2">Activity</div>${V6.health.activity_days ? `<button class="v6-btn sec" style="width:auto;min-height:40px;font-size:14px" data-act="dUsual">I did my usual</button>` : ""}</div>
      <button class="v6-chip ${d.noAct && !d.entries.length ? "on" : ""}" style="align-self:flex-start" data-act="dNone">No activity today</button>
      ${d.noAct && !d.entries.length ? `<div class="v6-tint">Rest day noted. Rest is part of a healthy week.</div>` : ""}
      ${d.entries.length ? d.entries.map((e, i) => `<div class="v6-tint v6-between"><span><strong>${esc(e.type)}</strong> &middot; ${e.minutes} min &middot; ${EFFORT_WORD[e.effort]}</span><button class="v6-btn ghost" data-act="dDel" data-v="${i}">Remove</button></div>`).join("") : `<p class="v6-sub">Nothing added yet.</p>`}
      <div><label class="v6-label">How hard did it feel?</label>${chips(EFFORTS, d.eff, "dEff")}<div class="v6-small" style="margin-top:6px">Harder breathing means you can talk, but not sing.</div></div>
      <div><label class="v6-label">How long?</label>${chips([[10, "10"], [20, "20"], [30, "30"], [45, "45"], [60, "60"]], d.mins, "dMins")}</div>
      <div><label class="v6-label">What?</label>${chips(ACT_TYPES.map((x) => [x, x]), d.type, "dType")}</div>
      <button class="v6-btn sec" data-act="dAdd">Add this</button>
      ${counted || easy ? `<div class="v6-small">Counts toward your goal: <strong>${counted} min</strong>${easy ? ` &middot; Everyday movement: ${easy} min` : ""}${easy ? ` <button class="v6-btn ghost" style="min-height:28px" data-act="askEasy">Ask Qalb why</button>` : ""}</div>` : ""}
    </div>
    <details class="v6-card"><summary style="font-weight:700;cursor:pointer;min-height:32px">Add a blood pressure reading (optional)</summary>
      <div class="v6-row" style="margin-top:10px"><input type="number" id="d-sys" placeholder="Top, e.g. 124" value="${esc(d.sys)}"><input type="number" id="d-dia" placeholder="Bottom, e.g. 80" value="${esc(d.dia)}"></div>
      <button class="v6-btn ghost" data-act="sosOpen" style="margin-top:6px">Chest pain or feeling unwell?</button></details>
    <button class="v6-btn" data-act="saveLog">${sel === t ? "Save today" : "Save this day"}</button>
    ${optionalChecks()}
    ${learnStrip()}
    <button class="v6-btn ghost" data-act="sosOpen" style="align-self:center">Feeling unwell? Get help now</button>
  </div>`;
}
function startHereCard() {
  const items = [
    ["Your profile", true, ""],
    ["Add your lab reports", V6.docs.length > 0 || !!V6.labs, "reports"],
    ["Set your plan", !!V6.plan, "toPlan"],
  ];
  return `<div class="v6-card"><div class="v6-h2" style="margin-bottom:8px">Start here</div>${items.map(([l, done, act]) => `<div class="v6-between" style="min-height:44px"><span style="${done ? "color:#5A6F77;text-decoration:line-through" : "font-weight:700"}">${done ? "✓ " : "○ "}${esc(l)}</span>${!done && act ? `<button class="v6-btn ghost" data-act="${act}">Do it</button>` : ""}</div>`).join("")}</div>`;
}
function weekStart(dateStr) { const d = fmtDay(dateStr); const dow = (d.getUTCDay() + 6) % 7; return addDaysStr(dateStr, -dow); }
function optionalChecks() {
  const t = todayStr(); const doneThisWeek = V6.food && V6.food.week_start === weekStart(t);
  if (doneThisWeek) return "";
  return `<div class="v6-card v6-between"><span><strong>Weekly food check</strong><br><span class="v6-sub">1 minute. Six quick taps.</span></span><button class="v6-btn sec" style="width:auto" data-act="foodOpen">Start</button></div>`;
}
function learnStrip() {
  if (!V6.learn.length) return "";
  const weak = V6.hhs ? weakestHabits(V6.hhs.parts, 2) : [];
  const topicMap = { food: "food", activity: "activity", smoking: "smoking", sleep: "sleep" };
  const pick = V6.learn.filter((c) => weak.some((w) => topicMap[w] === c.topic || (w === "food" && c.topic === "food")));
  const list = (pick.length ? pick : V6.learn).slice(0, 4);
  return `<div><div class="v6-h2" style="margin-bottom:8px">Learn in 15 seconds</div><div class="v6-scroll">${list.map(videoCard).join("")}</div></div>`;
}
function videoCard(c) {
  return `<div class="v6-card" style="padding:10px"><div class="v6-video" id="vid-${c.id}"><button data-act="playVideo" data-v="${c.id}">▶ ${esc(c.title)}</button></div><div class="v6-small" style="margin-top:6px">${esc(c.source)}</div></div>`;
}
ACT.playVideo = (el) => {
  const c = V6.learn.find((x) => x.id === el.dataset.v); if (!c) return;
  const q = `autoplay=1&rel=0&playsinline=1&modestbranding=1&start=${c.start_s || 0}${c.end_s ? "&end=" + c.end_s : ""}`;
  $("vid-" + c.id).innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(c.youtube_id)}?${q}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="${esc(c.title)}"></iframe>`;
};
ACT.selDay = (el) => { V6.selDay = el.dataset.v; V6.draft = null; renderTab(); };
ACT.dSleep = (el) => { const d = currentDraft(); d.sleep_hours = Number(el.dataset.v); keepBP(); renderTab(); };
ACT.dQual = (el) => { const d = currentDraft(); d.sleep_quality = Number(el.dataset.v); keepBP(); renderTab(); };
ACT.dLights = (el) => { const d = currentDraft(); d.lights_out_ok = el.dataset.v === "yes"; keepBP(); renderTab(); };
ACT.dEff = (el) => { currentDraft().eff = el.dataset.v; keepBP(); renderTab(); };
ACT.dMins = (el) => { currentDraft().mins = Number(el.dataset.v); keepBP(); renderTab(); };
ACT.dType = (el) => { currentDraft().type = el.dataset.v; keepBP(); renderTab(); };
ACT.dNone = () => { const d = currentDraft(); d.entries = []; d.noAct = !d.noAct; keepBP(); renderTab(); };
ACT.dAdd = () => { const d = currentDraft(); d.noAct = false; d.entries.push({ effort: d.eff, minutes: d.mins, type: d.type }); keepBP(); renderTab(); };
ACT.dUsual = () => { const d = currentDraft(); d.noAct = false; d.entries.push({ effort: "hard", minutes: V6.health.activity_minutes_each || 30, type: "Usual" }); keepBP(); renderTab(); };
ACT.dDel = (el) => { currentDraft().entries.splice(Number(el.dataset.v), 1); keepBP(); renderTab(); };
function keepBP() { const d = V6.draft; if (!d) return; const s = $("d-sys"), a = $("d-dia"); if (s) d.sys = s.value; if (a) d.dia = a.value; }
ACT.dismissInstall = () => { try { localStorage.setItem("qalb_install_dismissed", "1"); } catch (e) {} renderTab(); };
ACT.sosOpen = () => { const b = $("sos-btn"); if (b) b.click(); };
ACT.toPlan = () => { V6.tab = "plan"; renderTabs(); renderTab(); };
ACT.reports = () => { V6.tab = "heart"; renderTabs(); renderTab(); setTimeout(() => $("v6-reports")?.scrollIntoView({ behavior: "smooth" }), 50); };

ACT.saveLog = async (btn) => {
  keepBP();
  const d = currentDraft();
  if (d.sleep_hours === null && d.entries.length === 0 && !d.sys && !d.noAct) return toast("Add sleep or activity first. Even one tap is enough.");
  btn.disabled = true;
  const sys = parseInt(d.sys) || null, dia = parseInt(d.dia) || null;
  if (sys && (sys < 60 || sys > 300)) { btn.disabled = false; return toast("Please check the top blood pressure number."); }
  if (dia && (dia < 30 || dia > 200)) { btn.disabled = false; return toast("Please check the bottom blood pressure number."); }
  const counted = d.entries.filter((e) => e.effort !== "easy").reduce((s, e) => s + e.minutes, 0);
  const easy = d.entries.filter((e) => e.effort === "easy").reduce((s, e) => s + e.minutes, 0);
  const payload = { user_id: currentProfile.id, log_date: d.date, sleep_hours: d.sleep_hours, sleep_quality: d.sleep_quality, lights_out_ok: d.lights_out_ok,
    activity_log: d.entries, activity_minutes: counted, easy_minutes: easy, systolic_bp: sys, diastolic_bp: dia };
  const existing = logFor(d.date);
  const firstEver = V6.logs.length === 0;
  const res = existing ? await sb.from("checkins").update(payload).eq("id", existing.id) : await sb.from("checkins").insert(payload);
  btn.disabled = false;
  if (res.error) return toast("Could not save: " + res.error.message);
  if ((sys && sys >= 180) || (dia && dia >= 120)) { openSheet(`<p style="font-size:17px">${HIGH_BP_TEXT}</p><button class="v6-btn" data-act="closeSheet">OK</button>`); }
  V6.draft = null;
  await loadAll(); renderTab();
  const wk = V6.logs.filter((l) => l.log_date > addDaysStr(todayStr(), -7)).length;
  toast(firstEver ? "First log done. The hardest one is behind you." : wk >= 2 ? `Logged. Day ${dayNumber()}. ${wk} of 7 this week.` : `Logged. Day ${dayNumber()}.`);
};

// food check
ACT.foodOpen = () => {
  const a = (V6.foodDraft = V6.foodDraft || {});
  openSheet(`<div class="v6-between"><h2 class="v6-h2">Weekly food check</h2><button class="v6-btn ghost" data-act="closeSheet">Close</button></div>
    <p class="v6-sub">Think about the last 7 days. No right answers.</p>
    ${FOOD_QUESTIONS.map((q) => `<div><label class="v6-label">${esc(q.q)}</label>${chips(q.opts.map((o, i) => [q.key + ":" + i, o]), a[q.key] !== undefined ? q.key + ":" + a[q.key] : "", "foodA")}</div>`).join("")}
    <button class="v6-btn" data-act="foodSave">Save</button>`);
};
ACT.foodA = (el) => { const [k, v] = el.dataset.v.split(":"); V6.foodDraft[k] = Number(v); const y = $("v6-sheet-in").scrollTop; ACT.foodOpen(); $("v6-sheet-in").scrollTop = y; };
ACT.foodSave = async () => {
  const a = V6.foodDraft || {}; const score = scoreFood(a);
  if (score === null) return toast("Please answer all six.");
  const { error } = await sb.from("food_checks").upsert({ user_id: currentProfile.id, week_start: weekStart(todayStr()), answers: a, score }, { onConflict: "user_id,week_start" });
  if (error) return toast("Could not save: " + error.message);
  V6.foodDraft = null; closeSheet(); await loadAll(); renderTab(); toast("Food check saved. That moves your Food part.");
};
