// ============================================================
// Qalb Health — App Logic v3
// ============================================================

// Must be read BEFORE the Supabase client starts, because the client consumes and clears the link.
const RECOVERY_LINK = /type=recovery/.test(window.location.hash) || /type=recovery/.test(window.location.search);
let recoveryMode = RECOVERY_LINK;
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
sb.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") {
    recoveryMode = true;
    const shell = document.getElementById("app-shell"); if (shell) shell.style.display = "none";
    if (typeof showScreen === "function") showScreen("reset-screen");
  }
});
let currentProfile = null;
let currentHealth = null;
let currentCheckins = [];
let currentLabResult = null;
let editingProfile = false;

const FAQ = [
  ["What does Qalb actually do?", "Qalb tracks everyday signals like sleep, activity and stress, and combines them with your health history to give you an early, plain-language signal about cardiovascular risk — built on the same validated science doctors use."],
  ["Does Qalb diagnose me?", "No. Qalb is a screening and prevention tool. It never diagnoses or treats any condition. Always speak to a doctor for medical decisions."],
  ["What is a 'risk band'?", "A simple category (Low, Borderline, Intermediate, High) showing your estimated 10-year cardiovascular risk, based on the American Heart Association's PREVENT equations. It's a screening indicator, not a final or conclusive result."],
  ["Who can see my data?", "Only you and Qalb's founder/admin team can see your individual data. Your employer or insurer only ever sees anonymised, aggregate trends across everyone — never your personal information."],
  ["What if I have a personal health question?", "Our in-app help can answer general questions about how Qalb works. For anything about your personal health, please speak with a doctor."],
  ["Can I delete my data?", "Yes — contact us and we'll process your deletion request in line with our data retention policy."],
];

// ---------------- Tips (sleep/activity data-triggered, nutrition general rotation) ----------------
const SLEEP_TIPS = [
  "Sleep is not just rest \u2014 it's the brain's nightly reset for stress.",
  "A good night's sleep helps calm the body's stress response and restore emotional balance.",
  "When you sleep well, your brain gets time to process stress and regulate emotions.",
  "Sleep doesn't make stress disappear, but it can make your mind and body better equipped to handle it.",
  "Better sleep, better stress regulation, better resilience.",
  "Sleep is one of the simplest ways to give your stress system a chance to recover.",
  "Tonight's sleep can influence tomorrow's ability to cope with stress.",
  "Rest your body. Reset your mind. Reduce the burden of stress."
];
const ACTIVITY_TIPS = [
  "Movement is medicine \u2014 even 10 minutes counts.",
  "A short walk today is a small deposit in tomorrow's heart health.",
  "Sitting less is just as powerful as exercising more.",
  "Consistency beats intensity \u2014 a little, often, wins.",
  "Ten minutes of movement can shift your whole day."
];
const NUTRITION_TIPS = [
  "What you eat today is quietly shaping tomorrow's heart.",
  "Small swaps, like less salt, add up to a stronger heart over time.",
  "Color on your plate often means more protection for your arteries.",
  "Hydration is heart health too \u2014 water first, always.",
  "Balance beats restriction \u2014 every meal is a fresh chance to choose well."
];
const NUDGE_TEMPLATES = [
  ["Sleep", "Short on sleep lately? Try winding down 30 minutes earlier tonight."],
  ["Activity/sedentary", "Long stretches at a desk? Try standing up every hour."],
  ["Overwork", "Remember to actually disconnect after hours \u2014 it's recovery, not laziness."],
  ["Diet", "Small swaps today \u2014 less salt, more color on the plate."],
  ["Hydration", "Heat and long hours mean your body needs more water than you think."],
  ["Smoking (general)", "Thinking about cutting back? A pharmacist can talk you through nicotine replacement options."],
  ["Engagement", "Haven't checked in for a few days \u2014 a 30-second update helps us help you."]
];

function pickTip(list, seed) { return list[Math.abs(seed) % list.length]; }

window.addEventListener("DOMContentLoaded", async () => {
  wireAuth(); wireForgotPassword(); wireFAQ();
  wireIndividualEvents(); wireCorporateEvents(); wireLabEvents(); wireFounderEvents();
  renderNudgeTemplates();

  if (typeof TURNSTILE_SITE_KEY === "string" && TURNSTILE_SITE_KEY && !TURNSTILE_SITE_KEY.startsWith("YOUR_")) {
    document.getElementById("turnstile-widget").setAttribute("data-sitekey", TURNSTILE_SITE_KEY);
  }

  // Detect password-recovery link
  const { data: { session } } = await sb.auth.getSession();
  if (recoveryMode) {
    showScreen("reset-screen");
  } else if (session) {
    await enterApp(session.user.id);
  }
});

function showScreen(id) {
  ["auth-screen","forgot-screen","reset-screen","faq-screen"].forEach(s => document.getElementById(s).style.display = "none");
  document.getElementById(id).style.display = "flex";
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
}

async function setupPushOptIn() {
  const btn = document.getElementById("enable-push-btn");
  if (!btn || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
  if (!VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY.startsWith("YOUR_")) return; // not configured yet

  if (Notification.permission === "granted") return; // already enabled, nothing to show
  btn.style.display = "block";
  btn.onclick = async () => {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return;
      const reg = await navigator.serviceWorker.register("service-worker.js");
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
      const subJson = sub.toJSON();
      await sb.from("push_subscriptions").insert({
        user_id: currentProfile.id, endpoint: subJson.endpoint,
        p256dh: subJson.keys.p256dh, auth: subJson.keys.auth
      });
      btn.style.display = "none";
    } catch (e) { console.error("Push setup failed:", e); }
  };
}

// ---------------- FAQ ----------------
function wireFAQ() {
  const list = document.getElementById("faq-list");
  list.innerHTML = FAQ.map(([q, a]) => `<details class="list-item"><summary style="cursor:pointer;font-weight:500;">${q}</summary><p class="muted small">${a}</p></details>`).join("");
  document.getElementById("faq-btn").onclick = () => showScreen("faq-screen");
  const faqBtn2 = document.getElementById("faq-btn-2");
  if (faqBtn2) faqBtn2.onclick = () => document.getElementById("faq-screen").style.display = "flex";
  document.getElementById("faq-back").onclick = () => {
    document.getElementById("faq-screen").style.display = "none";
    if (!currentProfile) showScreen("auth-screen");
  };
  document.getElementById("faq-contact").onclick = () => window.location.href = "mailto:ahamed@qalbhealth.com?subject=Qalb Health - Question";
}

// ---------------- Forgot / reset password ----------------
function wireForgotPassword() {
  document.getElementById("forgot-link").onclick = () => showScreen("forgot-screen");
  document.getElementById("forgot-back").onclick = () => showScreen("auth-screen");

  document.getElementById("forgot-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("forgot-email").value;
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
    document.getElementById("forgot-status").textContent = error ? "Error: " + error.message : "Check your email for a reset link.";
  });

  document.getElementById("reset-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const password = document.getElementById("reset-password").value;
    const { error } = await sb.auth.updateUser({ password });
    if (error) { document.getElementById("reset-status").textContent = "Error: " + error.message; return; }
    document.getElementById("reset-status").textContent = "Password updated. Signing you in...";
    recoveryMode = false;
    setTimeout(() => { window.location.href = window.location.origin + window.location.pathname; }, 1200);
  });
}

// ---------------- Auth ----------------
function wireAuth() {
  document.getElementById("signin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("signin-email").value;
    const password = document.getElementById("signin-password").value;
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return showAuthError(error.message);
    await enterApp(data.user.id);
  });

  document.getElementById("signup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const full_name = document.getElementById("signup-name").value;
    const email = document.getElementById("signup-email").value;
    const password = document.getElementById("signup-password").value;
    const role = document.getElementById("signup-role").value;
    const code = document.getElementById("signup-code").value.trim().toUpperCase();

    if (!role) return showAuthError("Please choose how you are joining.");
    let org = null;
    if (code) {
      const { data, error: orgErr } = await sb.from("orgs").select("id, name").eq("join_code", code).maybeSingle();
      if (orgErr || !data) return showAuthError("That organisation code wasn't recognised. Please check it, or leave it blank if you don't have one.");
      org = data;
    } else if (role === "individual") {
      const { data } = await sb.from("orgs").select("id, name").eq("is_unassigned", true).limit(1).maybeSingle();
      if (!data) return showAuthError("Sign-up is not available right now. Please contact us.");
      org = data;
    } else {
      return showAuthError("Corporate contacts need the organisation code we gave you.");
    }

    // The details travel with the account, so the profile can be created on first sign-in
    // even when email confirmation is switched on (no session exists until they confirm).
    const { data: signUpData, error: signUpError } = await sb.auth.signUp({
      email, password,
      options: { data: { full_name, role, org_id: org.id }, emailRedirectTo: window.location.origin + window.location.pathname }
    });
    if (signUpError) return showAuthError(signUpError.message);

    if (!signUpData.session) {
      showAuthError("Almost done: we sent a confirmation link to " + email + ". Open it, then come back and sign in.");
      document.getElementById("auth-error").style.color = "#0E7C7B";
      return;
    }
    const { error: profileErr } = await sb.from("profiles").insert({ id: signUpData.user.id, full_name, role, org_id: org.id });
    if (profileErr) return showAuthError("Could not create profile: " + profileErr.message);

    await logAudit("signup", signUpData.user.id, { role, org: org.name });
    await enterApp(signUpData.user.id);
  });

  document.getElementById("signout-btn").addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); });
}

function showAuthError(msg) {
  const el = document.getElementById("auth-error");
  el.textContent = msg; el.style.display = "block";
}
async function logAudit(action, target_user, detail) {
  try { await sb.from("audit_log").insert({ actor_id: currentProfile?.id || target_user, action, target_user, detail }); } catch (e) {}
}

// ---------------- Enter app ----------------
async function enterApp(userId) {
  let { data: profile, error } = await sb.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!profile) {
    // first sign-in after email confirmation: create the profile from the details given at sign-up
    const { data: u } = await sb.auth.getUser();
    const m = u?.user?.user_metadata || {};
    if (m.full_name && m.role && m.org_id) {
      const ins = await sb.from("profiles").insert({ id: userId, full_name: m.full_name, role: m.role, org_id: m.org_id }).select().single();
      profile = ins.data; error = ins.error;
      if (profile) await logAudit("signup", userId, { role: m.role });
    }
  }
  if (error || !profile) { showAuthError("Could not load your profile."); return; }
  currentProfile = profile;

  document.getElementById("auth-screen").style.display = "none";
  document.getElementById("faq-screen").style.display = "none";
  document.getElementById("app-shell").style.display = "block";
  const firstName = profile.full_name.split(" ")[0];

  if (profile.role === "individual") {
    if (window.initV6) { await initV6(); }
    else { document.getElementById("welcome-name").textContent = `Welcome, ${firstName}!`; await showIndividualView(); }
  }
  if (profile.role === "corporate") { document.getElementById("welcome-name-corp").textContent = `Welcome, ${firstName}!`; await showCorporateView(); }
  if (profile.role === "lab") { document.getElementById("welcome-name-lab").textContent = `Welcome, ${firstName}!`; document.getElementById("view-lab").style.display = "block"; await refreshAssignedDocuments(); }
  if (profile.role === "founder") { document.getElementById("welcome-name-founder").textContent = `Welcome, ${firstName}!`; await showFounderView(); }
}

// ============================================================
// INDIVIDUAL VIEW
// ============================================================
async function showIndividualView() {
  document.getElementById("view-individual").style.display = "block";
  document.getElementById("patient-code-display").textContent = currentProfile.patient_code || "—";
  setupPushOptIn();

  const { data: health } = await sb.from("health_profiles").select("*").eq("user_id", currentProfile.id).maybeSingle();
  currentHealth = health;
  if (!health) {
    document.getElementById("onboarding-panel").style.display = "block";
  } else {
    document.getElementById("profile-panel").style.display = "block";
    renderProfileSummary();
  }

  const { data: lab } = await sb.from("lab_results").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  currentLabResult = lab;

  await refreshCheckins();
  computeAndDisplayRisk();
  renderWeeklySnapshot();
  await maybeShowWho5();
  await refreshGoal();
  await refreshLabList();
  await refreshDocs();
  await refreshChecklist();
  await refreshNudgeFeed();
  await refreshPartners();
  await refreshMessages();
  if (window.initV5Individual) await initV5Individual();
}

function renderProfileSummary() {
  const h = currentHealth;
  const el = document.getElementById("profile-summary");
  el.innerHTML = `
    <div class="row"><span>Age</span><span>${h.age ?? "—"}</span></div>
    <div class="row"><span>Sex</span><span>${h.sex === 1 ? "Female" : "Male"}</span></div>
    <div class="row"><span>Height / Weight</span><span>${h.height_cm ?? "—"}cm / ${h.weight_kg ?? "—"}kg</span></div>
    <div class="row"><span>Systolic BP</span><span>${h.systolic_bp ?? "—"}</span></div>
    <div class="row"><span>Contact</span><span>${h.contact_number ?? "—"}</span></div>
    <div class="row"><span>WhatsApp</span><span>${h.whatsapp_number ?? "—"}</span></div>
    <div class="row"><span>Country of origin</span><span>${h.country_of_origin ?? "—"}</span></div>
    <div class="row"><span>Country of residence</span><span>${h.country_of_residence ?? "—"}</span></div>
    <div class="row"><span>Smoker</span><span>${h.smoker ? "Yes" : "No"}</span></div>
    <div class="row"><span>Diabetes</span><span>${h.diabetes ? "Yes" : "No"}</span></div>
    <div class="row"><span>BP medication</span><span>${h.bp_treatment ? "Yes" : "No"}</span></div>
    <div class="row"><span>Statin</span><span>${h.statin_use ? "Yes" : "No"}</span></div>
    <div class="row"><span>Family history</span><span>${h.family_history ? "Yes" : "No"}</span></div>
  `;
}

function wireIndividualEvents() {
  document.getElementById("in-activity")?.addEventListener("input", (e) => document.getElementById("activity-val").textContent = e.target.value);
  document.getElementById("in-stress")?.addEventListener("input", (e) => document.getElementById("stress-val").textContent = e.target.value);
  ["in-bedtime","in-waketime"].forEach(id => document.getElementById(id)?.addEventListener("input", updateSleepDurationDisplay));
  updateSleepDurationDisplay();

  document.getElementById("tile-sleep")?.addEventListener("click", () => showMetricChart("sleep_hours", "Sleep (hrs)"));
  document.getElementById("tile-activity")?.addEventListener("click", () => showMetricChart("activity_minutes", "Activity (min)"));

  document.getElementById("save-onboarding")?.addEventListener("click", async () => {
    const payload = buildHealthPayload("ob");
    const { error } = await sb.from("health_profiles").upsert(payload);
    if (error) return alert("Error saving baseline: " + error.message);
    currentHealth = payload;
    document.getElementById("onboarding-panel").style.display = "none";
    document.getElementById("profile-panel").style.display = "block";
    renderProfileSummary();
    computeAndDisplayRisk();
  });

  document.getElementById("toggle-edit-profile")?.addEventListener("click", () => {
    editingProfile = !editingProfile;
    document.getElementById("edit-profile-form").style.display = editingProfile ? "block" : "none";
    document.getElementById("toggle-edit-profile").textContent = editingProfile ? "Cancel" : "Edit my answers";
    if (editingProfile) prefillEditForm();
  });

  document.getElementById("save-edit-profile")?.addEventListener("click", async () => {
    const payload = buildHealthPayload("ep");
    const { error } = await sb.from("health_profiles").upsert(payload);
    if (error) return alert("Error: " + error.message);
    currentHealth = payload;
    renderProfileSummary();
    editingProfile = false;
    document.getElementById("edit-profile-form").style.display = "none";
    document.getElementById("toggle-edit-profile").textContent = "Edit my answers";
    computeAndDisplayRisk();
  });

  document.getElementById("log-checkin")?.addEventListener("click", async () => {
    const sleepHours = calcSleepHours();
    const payload = {
      user_id: currentProfile.id, sleep_hours: sleepHours,
      activity_minutes: parseInt(document.getElementById("in-activity").value),
      stress_level: parseInt(document.getElementById("in-stress").value),
    };
    const sys = parseInt(document.getElementById("in-sys")?.value), dia = parseInt(document.getElementById("in-dia")?.value);
    if (sys) { if (sys < 60 || sys > 300) return alert("Please check the top blood pressure number."); payload.systolic_bp = sys; }
    if (dia) { if (dia < 30 || dia > 200) return alert("Please check the bottom blood pressure number."); payload.diastolic_bp = dia; }
    const symptoms = !!document.getElementById("in-symptoms")?.checked;
    if (symptoms) payload.symptom_note = "cardiac_symptoms_reported";
    const { error } = await sb.from("checkins").insert(payload);
    if (error) return alert("Error: " + error.message);
    if (window.v5AfterCheckin) await v5AfterCheckin(payload, symptoms);
    ["in-sys","in-dia"].forEach(id => { const e = document.getElementById(id); if (e) e.value = ""; });
    const sc = document.getElementById("in-symptoms"); if (sc) sc.checked = false;
    await refreshCheckins();
    renderWeeklySnapshot();
    await maybeAutoNudge(payload);
    showDailyTip(payload);
  });

  document.getElementById("explain-band-btn")?.addEventListener("click", () => {
    const el = document.getElementById("band-explain-detail");
    el.style.display = el.style.display === "none" ? "block" : "none";
  });

  document.getElementById("save-who5")?.addEventListener("click", async () => {
    const vals = [1,2,3,4,5].map(i => parseInt(document.getElementById(`who5-q${i}`).value));
    const score_pct = Math.round((vals.reduce((a,b)=>a+b,0) / 25) * 100);
    const { error } = await sb.from("wellbeing_checkins").insert({
      user_id: currentProfile.id, q1_cheerful: vals[0], q2_calm: vals[1], q3_active: vals[2], q4_rested: vals[3], q5_interested: vals[4], score_pct
    });
    if (error) return alert("Error: " + error.message);
    document.getElementById("who5-panel").style.display = "none";
    const resultEl = document.getElementById("who5-result");
    resultEl.style.display = "block";
    resultEl.textContent = score_pct < 50
      ? `Your wellbeing score is ${score_pct}%. If things feel heavy lately, consider talking to someone you trust or a professional.`
      : `Your wellbeing score is ${score_pct}%. Thanks for checking in.`;
  });

  document.getElementById("set-goal")?.addEventListener("click", async () => {
    const metric = document.getElementById("goal-metric").value;
    const target_value = parseFloat(document.getElementById("goal-target").value);
    if (!target_value) return;
    const { error } = await sb.from("goals").insert({ user_id: currentProfile.id, metric, target_value, set_by: "self" });
    if (error) return alert("Error: " + error.message);
    await refreshGoal();
  });

  document.getElementById("doc-upload-btn")?.addEventListener("click", async () => {
    const file = document.getElementById("doc-upload-input").files[0];
    const label = document.getElementById("doc-label").value;
    const needs_entry = document.getElementById("doc-needs-entry").checked;
    if (!file) return alert("Choose a file first.");
    const path = `${currentProfile.id}/${Date.now()}_${file.name}`;
    const { error: upErr } = await sb.storage.from("documents").upload(path, file);
    if (upErr) return alert("Upload error: " + upErr.message);
    const { data: pub } = sb.storage.from("documents").getPublicUrl(path);
    const { error } = await sb.from("documents").insert({ user_id: currentProfile.id, file_url: pub.publicUrl, label, needs_entry });
    if (error) return alert("Error: " + error.message);
    document.getElementById("doc-label").value = "";
    document.getElementById("doc-needs-entry").checked = false;
    await refreshDocs();
  });

  document.getElementById("save-checklist")?.addEventListener("click", async () => {
    const payload = {
      user_id: currentProfile.id,
      met_doctor: document.getElementById("cc-met").checked,
      medication_started: document.getElementById("cc-med").checked,
      followup_scheduled: document.getElementById("cc-followup").checked,
      tests_completed: document.getElementById("cc-tests").value,
      updated_at: new Date().toISOString()
    };
    const { error } = await sb.from("cardio_checklist").upsert(payload, { onConflict: "user_id" });
    if (error) return alert("Error: " + error.message);
    alert("Saved.");
  });

  document.getElementById("send-message")?.addEventListener("click", async () => {
    const message = document.getElementById("message-text").value.trim();
    if (!message) return;
    const { data: inserted, error } = await sb.from("messages").insert({ user_id: currentProfile.id, message }).select().single();
    if (error) return alert("Error: " + error.message);
    document.getElementById("message-text").value = "";
    await refreshMessages();
    // Ask the Edge Function for a (safely scoped) AI first response; if it's not
    // deployed/configured yet, this fails silently and the message just waits
    // for a human reply, which is the correct fallback either way.
    try {
      await sb.functions.invoke("answer-message", { body: { messageId: inserted.id, noAI: !(typeof consentGranted === "function" && consentGranted("ai_processing")) } });
    } catch (e) {
      console.error("answer-message call failed:", e); // visible in browser console if this ever fails again
    }
    await refreshMessages();
  });
}

function buildHealthPayload(prefix) {
  const height = parseFloat(document.getElementById(`${prefix}-height`).value) || null;
  const weight = parseFloat(document.getElementById(`${prefix}-weight`).value) || null;
  const bmi = (height && weight) ? +(weight / ((height/100) ** 2)).toFixed(1) : (currentHealth?.bmi ?? null);
  const reminderActivityEl = document.getElementById(`${prefix}-reminder-activity`);
  const reminderSleepEl = document.getElementById(`${prefix}-reminder-sleep`);
  return {
    user_id: currentProfile.id,
    age: parseInt(document.getElementById(`${prefix}-age`).value) || null,
    sex: parseInt(document.getElementById(`${prefix}-sex`).value),
    height_cm: height, weight_kg: weight, bmi,
    systolic_bp: parseFloat(document.getElementById(`${prefix}-sbp`).value) || null,
    contact_number: document.getElementById(`${prefix}-contact`).value.trim() || null,
    whatsapp_number: document.getElementById(`${prefix}-whatsapp`).value.trim()
      || document.getElementById(`${prefix}-contact`).value.trim() || null, // defaults to contact number if left blank
    country_of_origin: document.getElementById(`${prefix}-origin`).value || null,
    country_of_residence: document.getElementById(`${prefix}-residence`).value || null,
    smoker: document.getElementById(`${prefix}-smoker`).checked,
    diabetes: document.getElementById(`${prefix}-diabetes`).checked,
    bp_treatment: document.getElementById(`${prefix}-bptreat`).checked,
    statin_use: document.getElementById(`${prefix}-statin`).checked,
    family_history: document.getElementById(`${prefix}-family`).checked,
    reminder_activity_time: (reminderActivityEl && reminderActivityEl.value) || currentHealth?.reminder_activity_time || "17:00",
    reminder_sleep_time: (reminderSleepEl && reminderSleepEl.value) || currentHealth?.reminder_sleep_time || "22:00",
  };
}
function prefillEditForm() {
  const h = currentHealth;
  document.getElementById("ep-age").value = h.age ?? "";
  document.getElementById("ep-sex").value = h.sex ?? 0;
  document.getElementById("ep-height").value = h.height_cm ?? "";
  document.getElementById("ep-weight").value = h.weight_kg ?? "";
  document.getElementById("ep-sbp").value = h.systolic_bp ?? "";
  document.getElementById("ep-contact").value = h.contact_number ?? "";
  document.getElementById("ep-whatsapp").value = (h.whatsapp_number && h.whatsapp_number !== h.contact_number) ? h.whatsapp_number : "";
  document.getElementById("ep-origin").value = h.country_of_origin ?? "";
  document.getElementById("ep-residence").value = h.country_of_residence ?? "";
  document.getElementById("ep-smoker").checked = !!h.smoker;
  document.getElementById("ep-diabetes").checked = !!h.diabetes;
  document.getElementById("ep-bptreat").checked = !!h.bp_treatment;
  document.getElementById("ep-statin").checked = !!h.statin_use;
  document.getElementById("ep-family").checked = !!h.family_history;
  document.getElementById("ep-reminder-activity").value = (h.reminder_activity_time || "17:00").slice(0,5);
  document.getElementById("ep-reminder-sleep").value = (h.reminder_sleep_time || "22:00").slice(0,5);
}

function calcSleepHours() {
  const bed = document.getElementById("in-bedtime").value;
  const wake = document.getElementById("in-waketime").value;
  if (!bed || !wake) return null;
  const [bh, bm] = bed.split(":").map(Number);
  const [wh, wm] = wake.split(":").map(Number);
  let bedMins = bh * 60 + bm;
  let wakeMins = wh * 60 + wm;
  if (wakeMins <= bedMins) wakeMins += 24 * 60; // crossed midnight
  return +((wakeMins - bedMins) / 60).toFixed(1);
}
function updateSleepDurationDisplay() {
  const h = calcSleepHours();
  const el = document.getElementById("sleep-duration-display");
  if (el) el.textContent = h != null ? `= ${h} hours` : "";
}

async function refreshCheckins() {
  const { data } = await sb.from("checkins").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false }).limit(14);
  currentCheckins = data || [];
  const latest = currentCheckins[0];
  document.getElementById("tile-sleep-val").textContent = latest ? `${latest.sleep_hours}h` : "—";
  document.getElementById("tile-activity-val").textContent = latest ? `${latest.activity_minutes}min` : "—";
  if (currentCheckins.length >= 2) {
    tagTrend("sleep-compare", currentCheckins[0].sleep_hours, currentCheckins[1].sleep_hours);
    tagTrend("activity-compare", currentCheckins[0].activity_minutes, currentCheckins[1].activity_minutes);
  }
}
function tagTrend(elId, latest, prev) {
  const el = document.getElementById(elId);
  if (!el || latest == null || prev == null) return;
  if (latest > prev) { el.textContent = "\u2191 more"; el.className = "trend-tag up"; }
  else if (latest < prev) { el.textContent = "\u2193 less"; el.className = "trend-tag down"; }
  else { el.textContent = "same"; el.className = "trend-tag"; }
}

function showMetricChart(field, label) {
  const data = currentCheckins.slice(0, 7).reverse();
  const panel = document.getElementById("metric-chart-panel");
  panel.style.display = "block";
  document.getElementById("metric-chart-title").textContent = label + " — last 7 entries";
  const max = Math.max(...data.map(d => d[field] || 0), 1);
  document.getElementById("metric-chart").innerHTML = data.map(d => {
    const v = d[field] || 0;
    const pct = Math.max((v / max) * 100, 4);
    return `<div class="chart-bar" style="height:${pct}%;"><span class="v">${v}</span></div>`;
  }).join("");
  document.getElementById("metric-chart-labels").innerHTML = data.map(d => `<span>${new Date(d.created_at).toLocaleDateString(undefined,{month:"numeric",day:"numeric"})}</span>`).join("");
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderWeeklySnapshot() {
  const weekData = currentCheckins.filter(c => new Date(c.created_at) > new Date(Date.now() - 7*24*60*60*1000));
  const avg = (field) => weekData.length ? (weekData.reduce((s,c)=>s+(c[field]||0),0) / weekData.length).toFixed(1) : "—";
  document.getElementById("weekly-snapshot").innerHTML = `
    <div class="stat-card"><div class="stat-num">${avg("sleep_hours")}</div><div class="stat-label">Avg sleep (hrs)</div></div>
    <div class="stat-card"><div class="stat-num">${avg("activity_minutes")}</div><div class="stat-label">Avg activity (min)</div></div>
    <div class="stat-card"><div class="stat-num">${avg("stress_level")}</div><div class="stat-label">Avg stress</div></div>
  `;
}

function showDailyTip(entry) {
  const el = document.getElementById("daily-tip");
  let tip = null, cls = "";
  if (entry.sleep_hours != null && entry.sleep_hours < 6) { tip = pickTip(SLEEP_TIPS, entry.sleep_hours*10|0); cls = "teal"; }
  else if (entry.activity_minutes === 0) { tip = pickTip(ACTIVITY_TIPS, Date.now()|0); cls = "green"; }
  else { tip = pickTip(NUTRITION_TIPS, Date.now()|0); }
  el.className = "tip-callout " + cls;
  el.textContent = tip;
  el.style.display = "block";
}

// ---- WHO-5 gating: show if no entry in the last 14 days ----
async function maybeShowWho5() {
  const { data } = await sb.from("wellbeing_checkins").select("created_at").eq("user_id", currentProfile.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const overdue = !data || (new Date() - new Date(data.created_at)) > 14*24*60*60*1000;
  if (overdue) {
    document.getElementById("who5-panel").style.display = "block";
    const qs = ["I have felt cheerful and in good spirits","I have felt calm and relaxed","I have felt active and vigorous","I woke up feeling fresh and rested","My daily life has been filled with things that interest me"];
    document.getElementById("who5-questions").innerHTML = qs.map((q,i) => `
      <label class="small" style="display:block;margin-top:8px;">${q}</label>
      <input type="range" min="0" max="5" step="1" value="3" id="who5-q${i+1}" />
    `).join("");
  }
}

// ---- Risk computation ----
function buildPreventInput() {
  if (!currentHealth) return null;
  const h = currentHealth;
  const lab = currentLabResult;
  if (!lab) return null;
  const egfr = calcEGFR({ creatinineMgDl: lab.creatinine, age: h.age, sex: h.sex });
  return {
    sex: h.sex, age: h.age, tc: lab.total_cholesterol, hdl: lab.hdl,
    sbp: h.systolic_bp, dm: h.diabetes ? 1 : 0, smoking: h.smoker ? 1 : 0,
    bmi: lab.bmi_measured || h.bmi, egfr, bptreat: h.bp_treatment ? 1 : 0,
    statin: h.statin_use ? 1 : 0, hba1c: lab.hba1c || null
  };
}
function diagnosePreventInput(input) {
  const problems = [];
  if (input.age == null) problems.push("Age is missing");
  else if (input.age < 30 || input.age > 79) problems.push(`Age (${input.age}) must be between 30-79 for this model`);
  if (input.tc == null) problems.push("Total Cholesterol is missing");
  else if (input.tc < 130 || input.tc > 320) problems.push(`Total Cholesterol (${input.tc}) is outside 130-320 mg/dL`);
  if (input.hdl == null) problems.push("HDL is missing");
  else if (input.hdl < 20 || input.hdl > 100) problems.push(`HDL (${input.hdl}) is outside 20-100 mg/dL`);
  if (input.sbp == null) problems.push("Systolic BP is missing");
  else if (input.sbp < 90 || input.sbp > 200) problems.push(`Systolic BP (${input.sbp}) is outside 90-200 mmHg`);
  if (input.egfr == null || input.egfr <= 0) problems.push("eGFR could not be calculated \u2014 check Creatinine");
  return problems;
}
function tier1Band() {
  if (!currentHealth) return null;
  const h = currentHealth;
  const latest = currentCheckins[0];
  let flags = 0; const reasons = [];
  if (h.diabetes) { flags++; reasons.push("Diagnosed diabetes"); }
  if (h.smoker) { flags++; reasons.push("Current smoker"); }
  if (h.family_history) { flags++; reasons.push("Family history (parent/sibling)"); }
  if (latest) {
    if (latest.sleep_hours < 6) { flags++; reasons.push("Sleep under 6 hours"); }
    if (latest.activity_minutes === 0) { flags++; reasons.push("No activity logged"); }
    if (latest.stress_level >= 4) { flags++; reasons.push("High stress level"); }
  }
  let band = "low";
  if (flags >= 4) band = "high"; else if (flags === 3) band = "intermediate"; else if (flags >= 1) band = "borderline";
  return { band, reasons };
}

const HEALTHY_TARGETS = { sbp: 120, tc: 190, hdlMale: 50, hdlFemale: 55, bmi: 23, hba1c: 7.0 };

function buildFactorBreakdown(input, baseResult) {
  const factors = [];
  const runWhatIf = (overrides) => {
    const modified = { ...input, ...overrides };
    return (modified.hba1c != null) ? preventHbA1c(modified) : preventBase(modified);
  };

  if (input.smoking === 1) {
    const r = runWhatIf({ smoking: 0 });
    factors.push({ label: "Smoking", current: "Current smoker", modifiable: true, delta: baseResult.tenYearASCVD - r.tenYearASCVD, whatIfPct: r.tenYearASCVD, note: "Quitting has one of the largest, fastest effects on this score." });
  }
  if (input.sbp > 120) {
    const r = runWhatIf({ sbp: HEALTHY_TARGETS.sbp });
    factors.push({ label: "Blood pressure", current: `${input.sbp} mmHg`, modifiable: true, delta: baseResult.tenYearASCVD - r.tenYearASCVD, whatIfPct: r.tenYearASCVD, note: "Often needs a clinician's help to bring down, alongside lifestyle changes." });
  }
  if (input.tc > 200) {
    const r = runWhatIf({ tc: HEALTHY_TARGETS.tc });
    factors.push({ label: "Total cholesterol", current: `${input.tc} mg/dL`, modifiable: true, delta: baseResult.tenYearASCVD - r.tenYearASCVD, whatIfPct: r.tenYearASCVD, note: "Diet helps; a clinician may also discuss medication if this stays high." });
  }
  const hdlTarget = input.sex === 1 ? HEALTHY_TARGETS.hdlFemale : HEALTHY_TARGETS.hdlMale;
  if (input.hdl < hdlTarget) {
    const r = runWhatIf({ hdl: hdlTarget });
    factors.push({ label: "HDL (\u201Cgood\u201D cholesterol)", current: `${input.hdl} mg/dL`, modifiable: true, delta: baseResult.tenYearASCVD - r.tenYearASCVD, whatIfPct: r.tenYearASCVD, note: "Activity is one of the more reliable ways to raise this." });
  }
  if (input.bmi != null && input.bmi >= 25) {
    const r = runWhatIf({ bmi: HEALTHY_TARGETS.bmi });
    factors.push({ label: "BMI", current: `${input.bmi}`, modifiable: true, delta: baseResult.tenYearASCVD - r.tenYearASCVD, whatIfPct: r.tenYearASCVD, note: "Gradual, sustained change matters more than fast results here." });
  }
  if (input.hba1c != null && input.hba1c > 7) {
    const r = runWhatIf({ hba1c: HEALTHY_TARGETS.hba1c });
    factors.push({ label: "HbA1c (blood sugar control)", current: `${input.hba1c}%`, modifiable: true, delta: baseResult.tenYearASCVD - r.tenYearASCVD, whatIfPct: r.tenYearASCVD, note: "Best managed together with your doctor \u2014 this is often the single biggest lever for a diabetic profile." });
  }
  if (input.age >= 55) {
    factors.push({ label: "Age", current: `${input.age}`, modifiable: false, note: "Not something anyone can change \u2014 shown for context, not action." });
  }
  if (input.egfr != null && input.egfr < 60) {
    factors.push({ label: "Kidney function (eGFR)", current: `${input.egfr.toFixed(0)}`, modifiable: false, note: "Worth discussing with a doctor \u2014 not something lifestyle nudges directly target." });
  }

  factors.sort((a,b) => (b.delta||0) - (a.delta||0));
  return factors;
}

function renderTier2Explanation(input, result) {
  const factors = buildFactorBreakdown(input, result);
  const modifiable = factors.filter(f => f.modifiable);
  const fixed = factors.filter(f => !f.modifiable);

  let html = `<p>This is a screening indicator based on your lab results and baseline \u2014 not final or conclusive. Always confirm with a doctor.</p>`;
  html += `<p>10yr Total CVD: ${result.tenYearCVD?.toFixed(1)}% \u00b7 10yr Heart Failure: ${result.tenYearHF?.toFixed(1)}% \u00b7 30yr ASCVD: ${result.thirtyYearASCVD != null ? result.thirtyYearASCVD.toFixed(1)+"%" : "n/a for this age"}.</p>`;

  if (modifiable.length > 0) {
    html += `<p style="margin-top:10px;"><strong>What's likely driving your score, ranked by impact:</strong></p>`;
    html += modifiable.map(f => `
      <div style="margin:8px 0; padding:8px 10px; background:rgba(255,255,255,0.06); border-radius:8px;">
        <strong>${f.label}</strong> \u2014 currently ${f.current}<br/>
        <span class="small">If this were in a healthy range, your 10-yr ASCVD estimate would move from <strong>${result.tenYearASCVD.toFixed(1)}%</strong> toward roughly <strong>${f.whatIfPct.toFixed(1)}%</strong>.</span><br/>
        <span class="small" style="opacity:0.8;">${f.note}</span>
      </div>`).join("");
  }
  if (fixed.length > 0) {
    html += `<p style="margin-top:8px;"><strong>Also part of the picture, but not modifiable:</strong> ${fixed.map(f=>f.label).join(", ")}.</p>`;
  }
  html += `<p style="margin-top:10px;"><strong>How Qalb helps from here:</strong> we'll nudge you specifically on the factors above, and given this result, we'd recommend using the Cardiologist referral below \u2014 a real conversation with a doctor is the most reliable next step, especially where medication may be part of the picture.</p>`;
  html += `<p class="small" style="opacity:0.75; margin-top:6px;">These are modelled estimates from the validated equation, holding everything else constant \u2014 not a guarantee, and not a substitute for a doctor's assessment.</p>`;
  return html;
}

function computeAndDisplayRisk() {
  const pillEl = document.getElementById("band-pill");
  const numEl = document.getElementById("band-number");
  const detailEl = document.getElementById("band-explain-detail");
  const headerEl = document.querySelector(".band-header");
  const input = buildPreventInput();

  if (input) {
    const result = (input.hba1c != null) ? preventHbA1c(input) : preventBase(input);
    const band = ascvdBand(result.tenYearASCVD);
    headerEl.className = "band-header " + (band || "");
    pillEl.className = "band-pill " + (band || "");
    pillEl.textContent = band ? band.toUpperCase() : "—";
    if (result.tenYearASCVD != null) {
      numEl.innerHTML = `${result.tenYearASCVD.toFixed(1)}% <span>10-yr ASCVD risk</span>`;
      detailEl.innerHTML = renderTier2Explanation(input, result);
    } else {
      const problems = diagnosePreventInput(input);
      numEl.innerHTML = `<span style="font-size:15px;">Could not calculate</span>`;
      detailEl.innerHTML = `<p>${problems.join("; ")}.</p>`;
    }
    window._lastPreventInput = input; window._lastPreventResult = result;
    if (result.tenYearASCVD != null && band && window.v5PersistRisk) window.v5PersistRisk(band, result.tenYearASCVD);
  } else {
    const t1 = tier1Band();
    if (!t1) { headerEl.className = "band-header"; pillEl.textContent = "—"; numEl.textContent = "Complete your baseline to see a risk indicator."; return; }
    headerEl.className = "band-header " + t1.band;
    pillEl.className = "band-pill " + t1.band;
    pillEl.textContent = t1.band.toUpperCase();
    numEl.innerHTML = `<span style="font-size:14px;">Screening estimate \u2014 lifestyle data only</span>`;
    detailEl.innerHTML = `<p><strong>Contributing factors:</strong> ${t1.reasons.length ? t1.reasons.join(", ") : "None \u2014 this is a good sign."}</p><p>Add lab results for a precise, validated percentage.</p>`;
    window._lastPreventInput = null;
    if (window.v5PersistRisk) window.v5PersistRisk(t1.band, null);
  }
}

const GOAL_LABELS = { sleep_hours: "Sleep", activity_minutes: "Activity", stress_level: "Stress" };
async function refreshGoal() {
  const { data } = await sb.from("goals").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false });
  const el = document.getElementById("goals-display");
  if (!data || data.length === 0) { el.innerHTML = `<span class="muted small">No goals set yet.</span>`; return; }

  // latest goal per metric
  const latestByMetric = {};
  data.forEach(g => { if (!latestByMetric[g.metric]) latestByMetric[g.metric] = g; });

  const latestCheckin = currentCheckins[0];
  el.innerHTML = Object.values(latestByMetric).map(goal => {
    const current = latestCheckin ? latestCheckin[goal.metric] : null;
    let pct = 0, todayText = "No check-in logged today yet";
    if (current != null) {
      pct = goal.metric === "stress_level"
        ? Math.max(0, Math.min(100, 100 - (current/goal.target_value)*100))
        : Math.max(0, Math.min(100, (current/goal.target_value)*100));
      todayText = `Today: ${current} / ${goal.target_value} (${Math.round(pct)}%)`;
    }
    return `
      <div style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;font-size:13px;">
          <strong>${GOAL_LABELS[goal.metric]} goal: ${goal.target_value}</strong>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${Math.round(pct)}%;"></div></div>
        <p class="muted small" style="margin:2px 0 0;">${todayText}</p>
      </div>`;
  }).join("");
}

async function refreshLabList() {
  const { data } = await sb.from("lab_results").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false });
  document.getElementById("lab-results-list").innerHTML = (data || []).map(l =>
    `<div class="list-item">${new Date(l.created_at).toLocaleDateString()} \u2014 TC ${l.total_cholesterol}, HDL ${l.hdl}, Creatinine ${l.creatinine}${l.hba1c ? ", HbA1c "+l.hba1c : ""}</div>`
  ).join("") || `<p class="muted small">No lab results yet.</p>`;
}
async function refreshDocs() {
  const { data } = await sb.from("documents").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false });
  document.getElementById("doc-list").innerHTML = (data || []).map(d =>
    `<div class="doc-item">${ICONS.file} <span>${d.label || "Document"} <span class="muted small">(${new Date(d.created_at).toLocaleDateString()})</span></span></div>`
  ).join("");
}
async function refreshChecklist() {
  const { data } = await sb.from("cardio_checklist").select("*").eq("user_id", currentProfile.id).maybeSingle();
  if (data) {
    document.getElementById("cc-met").checked = data.met_doctor;
    document.getElementById("cc-med").checked = data.medication_started;
    document.getElementById("cc-followup").checked = data.followup_scheduled;
    document.getElementById("cc-tests").value = data.tests_completed || "";
  }
}
async function refreshNudgeFeed() {
  const { data } = await sb.from("nudges").select("*").or(`target_user.eq.${currentProfile.id},target_org.eq.${currentProfile.org_id}`).order("created_at", { ascending: false }).limit(10);
  document.getElementById("nudge-feed").innerHTML = (data || []).map(n =>
    `<div class="list-item">${new Date(n.created_at).toLocaleDateString()} \u2014 ${n.message}</div>`
  ).join("") || `<p class="muted small">No nudges yet.</p>`;
}
async function refreshPartners() {
  const { data } = await sb.from("partners").select("*").order("is_featured", { ascending: false });
  document.getElementById("partner-list").innerHTML = (data || []).map(p => `
    <button class="referral-btn">${p.partner_type === "gym" ? ICONS.run : ICONS.stethoscope}<p>${p.name}<span class="d">${p.description || ""}</span></p></button>
  `).join("") || `<p class="muted small">No partners listed yet.</p>`;
}
async function refreshMessages() {
  const { data } = await sb.from("messages").select("*").eq("user_id", currentProfile.id).order("created_at", { ascending: false });
  document.getElementById("message-history").innerHTML = (data || []).map(m => `
    <div class="list-item"><span class="badge ${m.status}">${m.status}</span> ${m.message}
    ${m.ai_response ? `<div class="muted small" style="margin-top:4px;">${m.ai_response}</div>` : ""}
    ${m.human_response ? `<div class="muted small" style="margin-top:4px;">Reply: ${m.human_response}</div>` : ""}</div>
  `).join("");
}
async function maybeAutoNudge(entry) {
  let message = null;
  if (entry.activity_minutes === 0) message = "No activity logged today \u2014 even a 10-minute walk helps.";
  else if (entry.sleep_hours < 6) message = "Short sleep last night \u2014 try winding down a little earlier tonight.";
  else if (entry.stress_level >= 4) message = "Stress is looking high \u2014 a few minutes of slow breathing can help reset.";
  if (message) {
    await sb.from("nudges").insert({ target_user: currentProfile.id, message, source: "rule_based", created_by: currentProfile.id });
    await refreshNudgeFeed();
  }
}

// ============================================================
// CORPORATE VIEW
// ============================================================
function wireCorporateEvents() {
  document.getElementById("corp-send-nudge")?.addEventListener("click", async () => {
    const message = document.getElementById("corp-nudge-msg").value.trim();
    if (!message) return;
    const { error } = await sb.from("nudges").insert({ target_org: currentProfile.org_id, message, created_by: currentProfile.id });
    document.getElementById("corp-nudge-status").textContent = error ? "Error: " + error.message : "Sent to your whole team.";
    if (!error) document.getElementById("corp-nudge-msg").value = "";
  });
}
async function showCorporateView() {
  document.getElementById("view-corporate").style.display = "block";
  const { data: org } = await sb.from("orgs").select("name").eq("id", currentProfile.org_id).maybeSingle();
  document.getElementById("corp-org-name").innerHTML = `${ICONS.building} ${org ? org.name : "Workforce Overview"}`;
  const { data: aggRows } = await sb.rpc("get_org_aggregate", { requested_org: currentProfile.org_id });
  const agg = aggRows && aggRows[0];
  document.getElementById("stat-active").textContent = agg?.active_users ?? "0";
  document.getElementById("stat-sleep").textContent = agg?.avg_sleep_hours ?? "—";
  document.getElementById("stat-stress").textContent = agg?.avg_stress_level ?? "—";
}

// ============================================================
// LAB VIEW
// ============================================================
const LAB_UNIT_STATE = { tc: "mgdl", hdl: "mgdl", cr: "mgdl" };
function convertToMgDl(field, value) {
  if (value == null || isNaN(value)) return null;
  const unit = LAB_UNIT_STATE[field];
  if (field === "cr") return unit === "umoll" ? +(value / 88.4).toFixed(3) : value;
  return unit === "mmoll" ? +(value / 0.02586).toFixed(1) : value;
}
function wireLabEvents() {
  document.querySelectorAll(".unit-toggle button").forEach(btn => {
    btn.addEventListener("click", () => {
      const field = btn.dataset.field, unit = btn.dataset.unit;
      LAB_UNIT_STATE[field] = unit;
      document.querySelectorAll(`.unit-toggle button[data-field="${field}"]`).forEach(b => b.classList.toggle("u-active", b === btn));
    });
  });

  document.getElementById("lab-submit")?.addEventListener("click", async () => {
    const code = document.getElementById("lab-patient-code").value.trim().toUpperCase();
    const statusEl = document.getElementById("lab-status");
    if (!code) { statusEl.textContent = "Enter a patient code first."; return; }
    const { data: patientId, error: lookupErr } = await sb.rpc("lookup_patient_by_code", { code });
    if (lookupErr || !patientId) { statusEl.textContent = "Patient code not found."; return; }

    let attachment_url = null;
    const file = document.getElementById("lab-attachment").files[0];
    if (file) {
      const path = `${patientId}/${Date.now()}_${file.name}`;
      const { error: upErr } = await sb.storage.from("lab-attachments").upload(path, file);
      if (!upErr) { const { data: pub } = sb.storage.from("lab-attachments").getPublicUrl(path); attachment_url = pub.publicUrl; }
    }

    const payload = {
      user_id: patientId, submitted_by: currentProfile.id,
      total_cholesterol: convertToMgDl("tc", parseFloat(document.getElementById("lab-tc").value)),
      hdl: convertToMgDl("hdl", parseFloat(document.getElementById("lab-hdl").value)),
      creatinine: convertToMgDl("cr", parseFloat(document.getElementById("lab-creatinine").value)),
      hba1c: parseFloat(document.getElementById("lab-hba1c").value) || null,
      bmi_measured: parseFloat(document.getElementById("lab-bmi").value) || null,
      attachment_url
    };
    const { error } = await sb.from("lab_results").insert(payload);
    if (error) { statusEl.textContent = "Error: " + error.message; return; }
    await logAudit("lab_result_uploaded", patientId, { by_lab: currentProfile.full_name });
    statusEl.textContent = "Results submitted successfully.";
    ["lab-patient-code","lab-tc","lab-hdl","lab-creatinine","lab-hba1c","lab-bmi"].forEach(id => document.getElementById(id).value = "");
  });
}

// ============================================================
// Shared lab-entry-field helpers (used by both the founder's and
// the lab's document-entry forms, so unit handling and alternate
// test-name hints stay consistent in one place, not duplicated.)
// ============================================================
const docUnitState = {}; // key: "prefix-docId-field" -> "mgdl" | "mmoll" | "umoll"
function getDocUnit(key, defaultUnit) { return docUnitState[key] || defaultUnit; }

function labEntryFieldsHTML(prefix, docId) {
  const mk = (field, label, altNames, altUnit, altLabel, step) => `
    <div style="margin-bottom:8px;">
      <label class="small">${label} <span class="unit-toggle" data-key="${prefix}-${docId}-${field}">
        <button type="button" class="u-active" data-unit="mgdl">mg/dL</button>
        <button type="button" data-unit="${altUnit}">${altLabel}</button>
      </span></label>
      <input type="number" id="${prefix}-${field}-${docId}" step="${step}" />
      <p class="muted small" style="margin:2px 0 0;">Also printed as: ${altNames}</p>
    </div>`;
  return `
    <div class="grid-2">
      ${mk("tc", "Total Cholesterol", "Cholesterol Total, T. Chol, TC", "mmoll", "mmol/L", "0.1")}
      ${mk("hdl", "HDL", "HDL-C, HDL Cholesterol", "mmoll", "mmol/L", "0.1")}
      ${mk("cr", "Creatinine", "Creat, S. Creatinine, SCr", "umoll", "\u00b5mol/L", "0.01")}
      <div><label class="small">HbA1c % (optional)</label><input type="number" id="${prefix}-hba1c-${docId}" step="0.1" /><p class="muted small" style="margin:2px 0 0;">Also: Glycated Hemoglobin, A1C</p></div>
      <div><label class="small">BMI (optional)</label><input type="number" id="${prefix}-bmi-${docId}" step="0.1" /></div>
    </div>`;
}

function wireUnitToggles(container) {
  container.querySelectorAll(".unit-toggle button").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.parentElement.dataset.key;
      docUnitState[key] = btn.dataset.unit;
      btn.parentElement.querySelectorAll("button").forEach(b => b.classList.toggle("u-active", b === btn));
    });
  });
}

function convertDocField(prefix, docId, field, rawValue) {
  if (rawValue == null || isNaN(rawValue)) return null;
  const key = `${prefix}-${docId}-${field}`;
  const unit = getDocUnit(key, "mgdl");
  if (field === "cr") return unit === "umoll" ? +(rawValue / 88.4).toFixed(3) : rawValue;
  return unit === "mmoll" ? +(rawValue / 0.02586).toFixed(1) : rawValue;
}

function readLabEntryValues(prefix, docId) {
  const tcRaw = parseFloat(document.getElementById(`${prefix}-tc-${docId}`).value);
  const hdlRaw = parseFloat(document.getElementById(`${prefix}-hdl-${docId}`).value);
  const crRaw = parseFloat(document.getElementById(`${prefix}-cr-${docId}`).value);
  return {
    total_cholesterol: convertDocField(prefix, docId, "tc", tcRaw),
    hdl: convertDocField(prefix, docId, "hdl", hdlRaw),
    creatinine: convertDocField(prefix, docId, "cr", crRaw),
    hba1c: parseFloat(document.getElementById(`${prefix}-hba1c-${docId}`).value) || null,
    bmi_measured: parseFloat(document.getElementById(`${prefix}-bmi-${docId}`).value) || null,
  };
}

// ============================================================
// LAB — Assigned Documents Queue
// ============================================================
async function refreshAssignedDocuments() {
  const { data } = await sb.from("documents")
    .select("*, profiles!documents_user_id_fkey(patient_code)")
    .eq("assigned_lab_id", currentProfile.id).eq("entered", false)
    .order("created_at", { ascending: true });

  const el = document.getElementById("assigned-documents-list");
  if (!data || data.length === 0) { el.innerHTML = `<p class="muted small">Nothing assigned to you right now.</p>`; return; }

  el.innerHTML = data.map(d => `
    <div class="card" style="background:var(--amber-tint); margin-bottom:10px;">
      <p style="margin:0 0 4px;"><strong style="font-size:16px; color:var(--navy);">${d.profiles?.patient_code || "\u2014"}</strong></p>
      <p class="muted small" style="margin:0 0 8px;">${d.label || "Untitled"} \u2014 uploaded ${new Date(d.created_at).toLocaleDateString()}</p>
      <a href="${d.file_url}" target="_blank" class="btn-ghost" style="display:inline-block; margin-bottom:8px;">View document</a>
      ${labEntryFieldsHTML("ad", d.id)}
      <button class="btn-primary" style="margin-top:8px;" onclick="submitAssignedDocEntry('${d.id}','${d.user_id}')">Save Results & Mark Entered</button>
    </div>
  `).join("");
  wireUnitToggles(el);
}

window.submitAssignedDocEntry = async function(docId, patientUserId) {
  const payload = { user_id: patientUserId, submitted_by: currentProfile.id, ...readLabEntryValues("ad", docId) };
  const { error: labErr } = await sb.from("lab_results").insert(payload);
  if (labErr) return alert("Error saving lab results: " + labErr.message);
  await logAudit("lab_result_uploaded_from_assigned_document", patientUserId, { document_id: docId, by_lab: currentProfile.full_name });
  const { error } = await sb.from("documents").update({ entered: true }).eq("id", docId);
  if (error) return alert("Error: " + error.message);
  await refreshAssignedDocuments();
};

// ============================================================
// FOUNDER VIEW
// ============================================================
let selectedSegment = "all";
function renderNudgeTemplates() {
  const el = document.getElementById("nudge-templates");
  if (!el) return;
  el.innerHTML = NUDGE_TEMPLATES.map(([label, msg]) => `<button type="button" class="template-chip" data-msg="${msg.replace(/"/g,'&quot;')}">${label}</button>`).join("");
  el.querySelectorAll(".template-chip").forEach(btn => btn.addEventListener("click", () => {
    document.getElementById("founder-nudge-msg").value = btn.dataset.msg;
  }));
  const segEl = document.getElementById("segment-chips");
  const segments = [["all","All"],["smokers","Smokers"],["low_sleep","Low sleep (7d)"],["high_stress","High stress (7d)"],["diabetics","Diabetics"]];
  segEl.innerHTML = segments.map(([v,l]) => `<button type="button" class="segment-chip ${v==='all'?'active':''}" data-seg="${v}">${l}</button>`).join("");
  segEl.querySelectorAll(".segment-chip").forEach(btn => btn.addEventListener("click", () => {
    selectedSegment = btn.dataset.seg;
    segEl.querySelectorAll(".segment-chip").forEach(b => b.classList.toggle("active", b === btn));
  }));
}

function wireFounderEvents() {
  document.getElementById("create-org")?.addEventListener("click", async () => {
    const name = document.getElementById("new-org-name").value.trim();
    const org_type = document.getElementById("new-org-type").value;
    if (!name) return;
    const { error } = await sb.from("orgs").insert({ name, org_type });
    if (error) return alert("Error: " + error.message);
    document.getElementById("new-org-name").value = "";
    await refreshFounderOrgs();
  });

}

async function showFounderView() {
  document.getElementById("view-founder").style.display = "block";
  await refreshFounderOrgs();
  await refreshRecentSignups();
  await refreshIndividualList();
  await refreshFounderPartners();
  await refreshFounderMessages();
  wirePendingDocFilters();
  await loadAutoAssignSetting();
  await refreshPendingDocuments(false);
  if (window.initV5Founder) await initV5Founder();
  if (window.initV6Founder) await initV6Founder();
}

async function loadAutoAssignSetting() {
  const { data: labAccounts } = await sb.from("profiles").select("id, full_name").eq("role", "lab");
  const { data: setting } = await sb.from("app_settings").select("value").eq("key", "default_assign_lab_id").maybeSingle();
  const sel = document.getElementById("auto-assign-lab");
  sel.innerHTML = `<option value="">None (review each one myself)</option>` +
    (labAccounts || []).map(l => `<option value="${l.id}" ${setting?.value === l.id ? "selected" : ""}>${l.full_name}</option>`).join("");
}

window.saveAutoAssignSetting = async function() {
  const labId = document.getElementById("auto-assign-lab").value;
  const { error } = await sb.from("app_settings").upsert({ key: "default_assign_lab_id", value: labId || null });
  if (error) return alert("Error: " + error.message);
  alert(labId ? "New flagged uploads will now go straight to that lab account." : "Auto-assign turned off \u2014 you'll review each upload yourself again.");
};

let showingEnteredDocs = false;
function wirePendingDocFilters() {
  document.getElementById("doc-filter-pending")?.addEventListener("click", async () => {
    showingEnteredDocs = false;
    document.getElementById("doc-filter-pending").classList.add("active");
    document.getElementById("doc-filter-entered").classList.remove("active");
    await refreshPendingDocuments(false);
  });
  document.getElementById("doc-filter-entered")?.addEventListener("click", async () => {
    showingEnteredDocs = true;
    document.getElementById("doc-filter-entered").classList.add("active");
    document.getElementById("doc-filter-pending").classList.remove("active");
    await refreshPendingDocuments(true);
  });
}

async function refreshPendingDocuments(showEntered) {
  const { data } = await sb.from("documents")
    .select("*, profiles!documents_user_id_fkey(full_name, patient_code)")
    .eq("needs_entry", true).eq("entered", showEntered)
    .order("created_at", { ascending: true });

  const { data: labAccounts } = await sb.from("profiles").select("id, full_name").eq("role", "lab");
  const labOptions = (labAccounts || []).map(l => `<option value="${l.id}">${l.full_name}</option>`).join("");

  const el = document.getElementById("pending-documents-list");
  if (!data || data.length === 0) {
    el.innerHTML = `<p class="muted small">${showEntered ? "No entered documents yet." : "Nothing pending \u2014 all caught up."}</p>`;
    return;
  }

  if (!showEntered) {
    el.innerHTML = `
      <div class="card" style="background:var(--tint,#EAF4F3); margin-bottom:12px;">
        <label class="checkbox" style="grid-column:auto;"><input type="checkbox" id="select-all-docs" /> Select all</label>
        <div class="grid-2" style="margin-top:8px;">
          <select id="bulk-assign-lab"><option value="">Assign selected to...</option>${labOptions}</select>
          <button class="btn-primary" onclick="bulkAssignDocs()">Assign Selected</button>
        </div>
      </div>
    ` + data.map(d => docCardHTML(d, showEntered, labOptions)).join("");
    document.getElementById("select-all-docs").addEventListener("change", (e) => {
      document.querySelectorAll(".doc-select-cb").forEach(cb => cb.checked = e.target.checked);
    });
  } else {
    el.innerHTML = data.map(d => docCardHTML(d, showEntered, labOptions)).join("");
  }
  wireUnitToggles(el);
}

function docCardHTML(d, showEntered, labOptions) {
  return `
    <div class="card" style="background:${showEntered ? "var(--green-tint)" : "var(--amber-tint)"}; margin-bottom:10px;">
      ${!showEntered ? `<label class="checkbox" style="grid-column:auto; margin-bottom:6px;"><input type="checkbox" class="doc-select-cb" data-id="${d.id}" /> Select</label>` : ""}
      <p style="margin:0 0 4px;"><strong style="font-size:16px; color:var(--navy);">${d.profiles?.patient_code || "\u2014"}</strong> <span class="muted small">${d.profiles?.full_name || "Unknown"}</span></p>
      <p class="muted small" style="margin:0 0 8px;">${d.label || "Untitled"} \u2014 uploaded ${new Date(d.created_at).toLocaleDateString()}</p>
      <a href="${d.file_url}" target="_blank" class="btn-ghost" style="display:inline-block; margin-bottom:8px;">View document</a>
      ${!showEntered ? `
        ${d.assigned_lab_id ? `<p class="muted small" style="margin-bottom:8px;">\u2192 Assigned for entry</p>` : `
        <div class="grid-2" style="margin-bottom:8px;">
          <select id="assign-${d.id}"><option value="">Assign to lab account...</option>${labOptions}</select>
          <button class="btn-secondary" onclick="assignDocToLab('${d.id}')">Assign</button>
        </div>`}
        <p class="muted small" style="margin:8px 0 4px;">Or enter it yourself now:</p>
        ${labEntryFieldsHTML("pd", d.id)}
        <button class="btn-primary" style="margin-top:8px;" onclick="submitPendingDocEntry('${d.id}','${d.user_id}')">Save Results & Mark Entered</button>
        <button class="btn-ghost" style="margin-left:8px;" onclick="markDocEntered('${d.id}')">Just mark as entered (no values)</button>
      ` : `<p class="muted small">\u2713 Entered</p>`}
    </div>`;
}

window.bulkAssignDocs = async function() {
  const labId = document.getElementById("bulk-assign-lab").value;
  if (!labId) return alert("Choose a lab account first.");
  const selected = [...document.querySelectorAll(".doc-select-cb:checked")].map(cb => cb.dataset.id);
  if (selected.length === 0) return alert("Select at least one document first.");
  const { error } = await sb.from("documents").update({ assigned_lab_id: labId }).in("id", selected);
  if (error) return alert("Error: " + error.message);
  await refreshPendingDocuments(false);
};

window.assignDocToLab = async function(docId) {
  const labId = document.getElementById(`assign-${docId}`).value;
  if (!labId) return alert("Choose a lab account first.");
  const { error } = await sb.from("documents").update({ assigned_lab_id: labId }).eq("id", docId);
  if (error) return alert("Error: " + error.message);
  await refreshPendingDocuments(false);
};

window.submitPendingDocEntry = async function(docId, patientUserId) {
  const payload = { user_id: patientUserId, submitted_by: currentProfile.id, ...readLabEntryValues("pd", docId) };
  const { error: labErr } = await sb.from("lab_results").insert(payload);
  if (labErr) return alert("Error saving lab results: " + labErr.message);
  await logAudit("lab_result_uploaded_from_document", patientUserId, { document_id: docId, by: currentProfile.full_name });
  await markDocEntered(docId);
};

window.markDocEntered = async function(docId) {
  const { error } = await sb.from("documents").update({ entered: true }).eq("id", docId);
  if (error) return alert("Error: " + error.message);
  await refreshPendingDocuments(showingEnteredDocs);
};
async function refreshRecentSignups() {
  const { data } = await sb.from("profiles").select("full_name, role, created_at").order("created_at", { ascending: false }).limit(10);
  document.getElementById("recent-signups").innerHTML = (data || []).map(p => `<div class="list-item">${new Date(p.created_at).toLocaleString()} \u2014 ${p.full_name} (${p.role})</div>`).join("");
}
async function refreshFounderOrgs() {
  const { data: orgs } = await sb.from("orgs").select("*").order("created_at", { ascending: false });
  document.getElementById("org-list").innerHTML = (orgs || []).map(o => `<div class="list-item">${o.name} <span class="muted small">(${o.org_type}) \u2014 code: <strong>${o.join_code}</strong></span></div>`).join("") || `<p class="muted small">No organisations yet.</p>`;
  document.getElementById("founder-target-org").innerHTML = (orgs || []).map(o => `<option value="${o.id}">${o.name}</option>`).join("");
}
async function refreshIndividualList() {
  const { data } = await sb.from("profiles").select("id, full_name, role, org_id, orgs(name)").eq("role", "individual").order("created_at", { ascending: false });
  document.getElementById("individual-list").innerHTML = (data || []).map(p => `<div class="list-item clickable" onclick="showIndividualDetail('${p.id}')">${p.full_name} <span class="muted small">@ ${p.orgs?.name || "—"}</span></div>`).join("") || `<p class="muted small">No individuals yet.</p>`;
}
window.showIndividualDetail = async function(userId) {
  const [{ data: profile }, { data: health }, { data: checkins }, { data: labs }, { data: checklist }] = await Promise.all([
    sb.from("profiles").select("*").eq("id", userId).single(),
    sb.from("health_profiles").select("*").eq("user_id", userId).maybeSingle(),
    sb.from("checkins").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(10),
    sb.from("lab_results").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    sb.from("cardio_checklist").select("*").eq("user_id", userId).maybeSingle()
  ]);
  const el = document.getElementById("individual-detail");
  el.style.display = "block";
  el.innerHTML = `<hr/><h4>${profile.full_name}</h4><p class="muted small">Patient code: ${profile.patient_code}</p>
    <p><strong>Baseline:</strong> ${health ? `Age ${health.age}, ${health.sex===1?"Female":"Male"}, BMI ${health.bmi}, Smoker: ${health.smoker}, Diabetes: ${health.diabetes}` : "Not completed"}</p>
    <p><strong>Recent check-ins:</strong> ${(checkins||[]).map(c=>`${c.sleep_hours}h/${c.activity_minutes}min/${c.stress_level}`).join(", ") || "None"}</p>
    <p><strong>Lab results:</strong> ${(labs||[]).map(l=>`TC ${l.total_cholesterol}, HDL ${l.hdl}`).join(" | ") || "None"}</p>
    <p><strong>Cardio checklist:</strong> ${checklist ? `Met doctor: ${checklist.met_doctor}, Medication: ${checklist.medication_started}, Follow-up: ${checklist.followup_scheduled}` : "Not started"}</p>`;
};
async function refreshFounderPartners() {
  const { data } = await sb.from("partners").select("*").order("created_at", { ascending: false });
  document.getElementById("founder-partner-list").innerHTML = (data || []).map(p => `<div class="list-item">${p.name} (${p.partner_type}) \u2014 ${p.description||""}</div>`).join("") || `<p class="muted small">No partners yet.</p>`;
}
async function refreshFounderMessages() {
  const { data } = await sb.from("messages").select("*, profiles!messages_user_id_fkey(full_name)").order("created_at", { ascending: false }).limit(20);
  document.getElementById("messages-list").innerHTML = (data || []).map(m => `
    <div class="list-item">
      <span class="badge ${m.status}">${m.status}</span>
      <strong>${m.profiles?.full_name || "User"}:</strong> ${m.message}
      ${m.status === "open" ? `
        <div style="margin-top:6px;">
          <input type="text" id="reply-${m.id}" placeholder="Reply..." style="margin-bottom:4px;" />
          <button class="btn-secondary" onclick="replyToMessage('${m.id}')">Send Reply</button>
        </div>` : `<div class="muted small" style="margin-top:4px;">Replied: ${m.human_response}</div>`}
    </div>
  `).join("") || `<p class="muted small">No messages yet.</p>`;
}
window.replyToMessage = async function(id) {
  const text = document.getElementById(`reply-${id}`).value.trim();
  if (!text) return;
  const { error } = await sb.from("messages").update({ human_response: text, status: "answered", responded_by: currentProfile.id, responded_at: new Date().toISOString() }).eq("id", id);
  if (error) return alert("Error: " + error.message);
  await refreshFounderMessages();
};
