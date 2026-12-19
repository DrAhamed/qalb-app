// ============================================================
// Qalb Health — v6 founder additions: metrics, learn cards (videos), targeted nudge rules
// ============================================================
const LEARN_TOPICS = [["cholesterol", "Cholesterol"], ["blood_pressure", "Blood pressure"], ["activity", "Activity"], ["sleep", "Sleep"], ["food", "Food"], ["smoking", "Smoking"], ["weight", "Weight"], ["sugar", "Blood sugar"], ["stress", "Stress"]];

function parseYouTube(url) {
  const out = { id: null, start: 0 };
  try {
    const u = new URL(url.trim());
    if (u.hostname.includes("youtu.be")) out.id = u.pathname.slice(1).split("/")[0];
    else if (u.searchParams.get("v")) out.id = u.searchParams.get("v");
    else { const m = u.pathname.match(/\/(shorts|embed|live)\/([\w-]{11})/); if (m) out.id = m[2]; }
    const t = u.searchParams.get("t") || u.searchParams.get("start");
    if (t) out.start = parseInt(t) || 0;
  } catch (e) { if (/^[\w-]{11}$/.test(url.trim())) out.id = url.trim(); }
  if (out.id && !/^[\w-]{11}$/.test(out.id)) out.id = null;
  return out;
}

window.initV6Founder = async function () {
  const view = document.getElementById("view-founder");
  if (!view || document.getElementById("v6-founder")) return;
  const host = document.createElement("div"); host.id = "v6-founder";
  host.innerHTML = `
    <div class="card"><h3>New activity <span id="vf-unseen" class="muted small"></span></h3>
      <p class="muted small">Sign-ups, first logs, logging streaks (3, 7, 14, 30 days in a row) and lab report uploads. Alerts reach your phone within about 5 minutes.</p>
      <div id="vf-feed" class="muted small">Loading...</div>
      <button class="btn-ghost" id="vf-seen" style="margin-top:6px">Mark all as seen</button>
      <button class="btn-secondary" id="vf-alerts" style="margin-top:6px">Turn on alerts on this device</button> <span id="vf-alerts-out" class="muted small"></span></div>
    <div class="card"><h3>Funnel</h3><div id="vf-funnel" class="muted small">Loading...</div></div>
    <div class="card"><h3>Retention and activation</h3><div id="vf-metrics" class="muted small">Loading...</div></div>
    <div class="card"><h3>Smart nudges</h3><p class="muted small">Rules find the right people. Enabled rules are sent automatically by the daily reminder engine (one message a day per person, at their time, never during sleep).</p><div id="vf-rules"></div></div>
    <div class="card"><h3>Learn videos</h3>
      <p class="muted small">Paste a YouTube link from a trusted source. Keep a few per topic. Review them every quarter.</p>
      <input type="text" id="vf-url" placeholder="Paste YouTube link" />
      <div class="grid-2" style="margin-top:6px"><select id="vf-topic">${LEARN_TOPICS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
        <input type="text" id="vf-title" placeholder="Short title, e.g. What is LDL?" /></div>
      <div class="grid-2" style="margin-top:6px"><input type="text" id="vf-source" placeholder="Credit, e.g. NHS" />
        <div class="grid-2"><input type="number" id="vf-start" placeholder="Start (sec)" /><input type="number" id="vf-end" placeholder="End (sec)" /></div></div>
      <button class="btn-primary" id="vf-add" style="margin-top:8px">Add video</button> <span id="vf-status" class="muted small"></span>
      <div id="vf-list" style="margin-top:10px"></div></div>`;
  view.prepend(host);
  document.getElementById("vf-add").onclick = addLearnCard;
  document.getElementById("vf-seen").onclick = markEventsSeen;
  document.getElementById("vf-alerts").onclick = founderEnableAlerts;
  await Promise.all([loadFeed(), loadFunnel(), loadMetrics(), loadRules(), loadLearnList()]);
};

// ---------------- v6.2: activity feed, funnel, alerts ----------------
const FEED_ICON = { signup: "New sign-up", first_log: "First log", streak: "Streak", lab_upload: "Lab report" };
function timeAgo(iso) {
  const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return m + " min ago"; const h = Math.round(m / 60); if (h < 24) return h + " h ago";
  return Math.round(h / 24) + " d ago";
}
async function loadFeed() {
  const el = document.getElementById("vf-feed"), un = document.getElementById("vf-unseen");
  const { data, error } = await sb.from("founder_events").select("id,kind,detail,seen,created_at").order("created_at", { ascending: false }).limit(30);
  if (error) { el.textContent = "Run v6_2_founder_alerts.sql first. " + error.message; return; }
  const unseen = (data || []).filter((e) => !e.seen).length;
  un.textContent = unseen ? "(" + unseen + " new)" : "";
  el.innerHTML = (data || []).map((e) => `<div class="list-item" style="${e.seen ? "opacity:.7" : "font-weight:600"}">
    <span class="muted small">${esc(FEED_ICON[e.kind] || e.kind)} &middot; ${esc(timeAgo(e.created_at))}</span><br>${esc(e.detail || "")}</div>`).join("") || "Nothing yet. New sign-ups and uploads will appear here.";
}
async function markEventsSeen() {
  await sb.from("founder_events").update({ seen: true }).eq("seen", false);
  loadFeed();
}
async function loadFunnel() {
  const el = document.getElementById("vf-funnel");
  const { data, error } = await sb.rpc("founder_funnel");
  if (error) { el.textContent = "Run v6_2_founder_alerts.sql first. " + error.message; return; }
  const step = (label, n, base) => `<div class="list-item">${label}: <strong>${n}</strong>${base > 0 ? " <span class=\"muted small\">(" + Math.round(n / base * 100) + "% of sign-ups)</span>" : ""}</div>`;
  el.innerHTML = step("Signed up", data.signed_up, 0) + step("Finished set-up", data.finished_setup, data.signed_up) +
    step("Made a first log", data.first_log, data.signed_up) + step("Logged on 3+ different days", data.three_log_days, data.signed_up) +
    step("Uploaded a lab report", data.uploaded_report, data.signed_up) +
    `<div class="list-item">Reports waiting for you to key in: <strong>${data.reports_waiting}</strong> &middot; New in last 7 days: <strong>${data.new_7d}</strong></div>
     <p class="muted small">Check that the numbers exclude your own and test accounts before you quote them to anyone.</p>`;
}
async function founderEnableAlerts() {
  const out = document.getElementById("vf-alerts-out");
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return (out.textContent = "This browser does not support notifications. On iPhone, add Qalb to the Home Screen first.");
    if (typeof VAPID_PUBLIC_KEY === "undefined" || !VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY.startsWith("YOUR_")) return (out.textContent = "Notifications are not set up yet.");
    const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (perm !== "granted") return (out.textContent = "Notifications are blocked. Allow them in the site settings, then try again.");
    await navigator.serviceWorker.register("service-worker.js");
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
    const j = sub.toJSON();
    await sb.from("push_subscriptions").delete().eq("endpoint", j.endpoint).eq("user_id", currentProfile.id);
    const { error } = await sb.from("push_subscriptions").insert({ user_id: currentProfile.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
    out.textContent = error ? "Could not save this device: " + error.message : "Alerts are on for this device.";
  } catch (e) { out.textContent = "Could not turn on alerts: " + (e.message || e); }
}

async function loadMetrics() {
  const el = document.getElementById("vf-metrics");
  const { data, error } = await sb.rpc("founder_metrics");
  if (error) { el.textContent = "Run v6_migration.sql first. " + error.message; return; }
  const pct = (o) => (o && o.eligible > 0 ? Math.round((o.kept ?? o.activated) / o.eligible * 100) + "% (" + (o.kept ?? o.activated) + " of " + o.eligible + ")" : "not enough data yet");
  el.innerHTML = `
    <div class="list-item">People: <strong>${data.individuals}</strong> &middot; Active in last 7 days: <strong>${data.weekly_active}</strong></div>
    <div class="list-item">Activation (3 logs in first 7 days): <strong>${pct(data.activation)}</strong></div>
    <div class="list-item">Still logging in week 2: <strong>${pct(data.d7)}</strong></div>
    <div class="list-item">Still logging around day 30: <strong>${pct(data.d30)}</strong></div>
    <div class="list-item">Still logging around day 90: <strong>${pct(data.d90)}</strong></div>
    <div class="list-item">Came back after a lapse (7 days): <strong>${data.returned_after_lapse}</strong> &middot; Quiet now (14+ days): <strong>${data.lapsed_now}</strong></div>
    <div class="list-item">Average Heart Health Score change since first score: <strong>${data.avg_hhs_change ?? "not enough data yet"}</strong></div>
    <p class="muted small">Also talk to about five users every week. Numbers tell you what, conversations tell you why.</p>`;
}

async function loadRules() {
  const el = document.getElementById("vf-rules");
  const { data } = await sb.from("nudge_rules").select("*").order("key");
  el.innerHTML = (data || []).map((r) => `
    <div class="list-item">
      <label class="checkbox" style="grid-column:auto"><input type="checkbox" data-rule-on="${r.key}" ${r.enabled ? "checked" : ""} /> <strong>${esc(r.label)}</strong></label>
      <textarea data-rule-msg="${r.key}" style="margin-top:4px">${esc(r.message)}</textarea>
      <button class="btn-ghost" data-rule-save="${r.key}">Save</button>
      <button class="btn-ghost" data-rule-count="${r.key}">Who matches now?</button>
      <button class="btn-secondary" data-rule-send="${r.key}">Send now</button>
      <span class="muted small" data-rule-out="${r.key}"></span>
    </div>`).join("");
  const out = (k, t) => { const s = el.querySelector(`[data-rule-out="${k}"]`); if (s) s.textContent = t; };
  el.querySelectorAll("[data-rule-save]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.ruleSave;
    const { error } = await sb.from("nudge_rules").update({ enabled: el.querySelector(`[data-rule-on="${k}"]`).checked, message: el.querySelector(`[data-rule-msg="${k}"]`).value.trim().slice(0, 300) }).eq("key", k);
    out(k, error ? error.message : "Saved");
  }));
  el.querySelectorAll("[data-rule-count]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.ruleCount; const { data: rows, error } = await sb.rpc("users_by_rule", { rule_key: k });
    out(k, error ? error.message : `${(rows || []).length} people match`);
  }));
  el.querySelectorAll("[data-rule-send]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.ruleSend; const { data: rows, error } = await sb.rpc("users_by_rule", { rule_key: k });
    if (error) return out(k, error.message);
    const ids = (rows || []).map((r) => r.user_id); if (!ids.length) return out(k, "No one matches");
    if (!confirm(`Send this to ${ids.length} people now?`)) return;
    const msg = el.querySelector(`[data-rule-msg="${k}"]`).value.trim();
    const { data: res, error: e2 } = await sb.functions.invoke("send-nudge", { body: { message: msg, mode: "users", user_ids: ids } });
    out(k, e2 ? "Could not send" : `Sent to ${res.count} (${res.pushed} phones)`);
  }));
}

async function addLearnCard() {
  const st = document.getElementById("vf-status"), p = parseYouTube(document.getElementById("vf-url").value);
  const title = document.getElementById("vf-title").value.trim(), source = document.getElementById("vf-source").value.trim();
  if (!p.id) return (st.textContent = "That does not look like a YouTube link.");
  if (!title || !source) return (st.textContent = "Add a title and a credit.");
  const start = parseInt(document.getElementById("vf-start").value) || p.start || 0;
  const end = parseInt(document.getElementById("vf-end").value) || start + 15;
  const { error } = await sb.from("learn_cards").insert({ topic: document.getElementById("vf-topic").value, title, youtube_id: p.id, source, start_s: start, end_s: end });
  st.textContent = error ? error.message : "Added. Check it plays on your phone.";
  if (!error) { ["vf-url", "vf-title", "vf-source", "vf-start", "vf-end"].forEach((i) => (document.getElementById(i).value = "")); await loadLearnList(); }
}
async function loadLearnList() {
  const el = document.getElementById("vf-list");
  const { data } = await sb.from("learn_cards").select("*").order("topic").order("sort");
  el.innerHTML = (data || []).map((c) => `<div class="list-item"><strong>${esc(c.title)}</strong> <span class="muted small">${esc(c.topic)} &middot; ${esc(c.source)} &middot; ${c.start_s}-${c.end_s || "end"}s ${c.active ? "" : "(hidden)"}</span><br>
    <a href="https://www.youtube.com/watch?v=${esc(c.youtube_id)}&t=${c.start_s}" target="_blank" rel="noopener">Preview</a>
    <button class="btn-ghost" data-lc-toggle="${c.id}" data-on="${c.active ? 1 : 0}">${c.active ? "Hide" : "Show"}</button>
    <button class="btn-ghost" data-lc-del="${c.id}">Delete</button></div>`).join("") || `<p class="muted small">No videos yet.</p>`;
  el.querySelectorAll("[data-lc-toggle]").forEach((b) => (b.onclick = async () => { await sb.from("learn_cards").update({ active: b.dataset.on !== "1" }).eq("id", b.dataset.lcToggle); loadLearnList(); }));
  el.querySelectorAll("[data-lc-del]").forEach((b) => (b.onclick = async () => { if (confirm("Delete this video?")) { await sb.from("learn_cards").delete().eq("id", b.dataset.lcDel); loadLearnList(); } }));
}

// ---------------- Pre-login story (first visit only) ----------------
const STORY = [
  ["Know your heart risk", "A few minutes of your details, and you see where your heart stands today."],
  ["Understand it", "Your Heart Health Score and your Heart Risk, in plain words."],
  ["Lower it", "A simple weekly plan with gentle reminders. Small steps that add up."],
  ["Stay on track", "About a minute a day. Progress you can see, and a real person when you need one."],
];
function drawStory(i) {
  const s = document.getElementById("v6-story"); s.classList.add("open");
  s.innerHTML = `<div class="v6-prog">${STORY.map((_, k) => `<i class="${k <= i ? "on" : ""}"></i>`).join("")}</div>
    <div><h2>${STORY[i][0]}</h2><p>${STORY[i][1]}</p></div>
    <div style="display:flex;flex-direction:column;gap:8px"><button class="v6-btn" data-act="storyNext" data-v="${i + 1}">${i === STORY.length - 1 ? "Get started" : "Next"}</button>
    <button class="v6-btn ghost" data-act="storyNext" data-v="99">Skip</button></div>`;
}
ACT.storyNext = (el) => {
  const n = Number(el.dataset.v);
  if (n < STORY.length) return drawStory(n);
  try { localStorage.setItem("qalb_story_seen", "1"); } catch (e) {}
  document.getElementById("v6-story").classList.remove("open");
};
window.addEventListener("DOMContentLoaded", async () => {
  setTimeout(async () => {
    try {
      const seen = localStorage.getItem("qalb_story_seen");
      if (seen || /type=recovery/.test(location.hash + location.search)) return;
      const { data: { session } } = await sb.auth.getSession();
      if (session) return;
      mountV6(); drawStory(0);
    } catch (e) {}
  }, 150);
});


// ---------------- Show / hide password (eye icon on every password box) ----------------
(function () {
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10.5 7 10.5 7a17 17 0 0 1-3.2 4"/><path d="M6.6 6.6A17 17 0 0 0 1.5 12S5.5 19 12 19c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function addEyes() {
    document.querySelectorAll('input[type="password"]:not([data-eye])').forEach((inp) => {
      inp.setAttribute("data-eye", "1");
      const wrap = document.createElement("span"); wrap.className = "pw-wrap";
      inp.parentNode.insertBefore(wrap, inp); wrap.appendChild(inp);
      const b = document.createElement("button"); b.type = "button"; b.className = "pw-eye";
      b.setAttribute("aria-label", "Show password"); b.innerHTML = EYE;
      b.addEventListener("click", () => {
        const show = inp.type === "password"; inp.type = show ? "text" : "password";
        b.innerHTML = show ? EYE_OFF : EYE; b.setAttribute("aria-label", show ? "Hide password" : "Show password");
        inp.focus();
      });
      wrap.appendChild(b);
    });
  }
  window.addEventListener("DOMContentLoaded", addEyes);
  if (document.readyState !== "loading") addEyes();
})();
