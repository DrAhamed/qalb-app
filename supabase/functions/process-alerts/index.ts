// ============================================================
// Qalb Health — process-alerts
// Runs every minute (pg_cron). For every OPEN alert:
//   emergency/high -> email + push to the founder(s), repeated every
//                     REPEAT_MINUTES until acknowledged in the app
//   normal         -> notified once
// Also creates the "14 days without a check-in" alerts.
// Secrets: ALERT_EMAIL (default ulasafras@gmail.com), CRON_SECRET,
//          RESEND_API_KEY, VAPID_*  (same as the reminders function)
// Deploy normally (JWT check on): supabase functions deploy NAME
// The cron job sends the anon key as Authorization plus the x-cron-secret header.
// ============================================================
import { sb, json, sendEmail, sendPush, raiseAlert } from "../_shared/common.ts";

const REPEAT_MINUTES = 5;
const ALERT_EMAIL = Deno.env.get("ALERT_EMAIL") || "ulasafras@gmail.com";

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (secret && req.headers.get("x-cron-secret") !== secret) return json({ ok: false }, 401);

  // 1. 14-day silence alerts
  const { data: silent } = await sb.rpc("due_for_no_checkin_alert");
  for (const s of silent || []) {
    const when = s.last_checkin ? new Date(s.last_checkin).toISOString().slice(0, 10) : "never";
    await raiseAlert(s.user_id, "no_checkin_14d", "normal", `No check-in for 14+ days (last: ${when}).`);
  }

  // 2. Notify open alerts
  const { data: founders } = await sb.from("profiles").select("id").eq("role", "founder");
  const { data: open } = await sb.from("alerts").select("*").eq("status", "open").order("created_at");
  const now = Date.now();
  let notified = 0;

  for (const a of open || []) {
    const last = a.last_notified_at ? new Date(a.last_notified_at).getTime() : 0;
    const urgent = a.severity === "emergency" || a.severity === "high";
    if (!urgent && a.notify_count >= 1) continue;
    if (urgent && now - last < REPEAT_MINUTES * 60_000) continue;

    const { data: p } = await sb.from("profiles").select("full_name").eq("id", a.user_id).maybeSingle();
    const label = urgent ? "URGENT" : "Qalb";
    const title = `${label}: ${a.kind.replace(/_/g, " ")}`;
    const body = `${p?.full_name || "A user"} — ${a.summary}\nOpen the Qalb founder view and tap Acknowledge to stop these alerts.`;

    await sendEmail(ALERT_EMAIL, `[${label}] ${title} — ${p?.full_name || ""}`, body);
    for (const f of founders || []) await sendPush(f.id, title, body);

    await sb.from("alerts").update({ notify_count: a.notify_count + 1, last_notified_at: new Date().toISOString() }).eq("id", a.id);
    notified++;
  }
  return json({ ok: true, notified, silent: (silent || []).length });
});
