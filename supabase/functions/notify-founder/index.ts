// ============================================================
// Qalb Health — notify-founder (v6.2)
// Runs every 5 minutes (pg_cron). Sends ONE push to the founder's devices that summarises
// new sign-ups, first logs, logging streaks and lab report uploads since the last run.
// Secrets: VAPID_*, CRON_SECRET (same as send-scheduled-reminders)
// ============================================================
import { sb, json, sendPush } from "../_shared/common.ts";

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (secret && req.headers.get("x-cron-secret") !== secret) return json({ ok: false }, 401);

  const { data: events } = await sb.from("founder_events")
    .select("id,kind,detail").eq("pushed", false).order("created_at").limit(200);
  if (!events || events.length === 0) return json({ ok: true, sent: 0 });

  let title = "Qalb: new activity";
  let body: string;
  if (events.length === 1) {
    const e = events[0];
    title = e.kind === "signup" ? "New sign-up" : e.kind === "lab_upload" ? "New lab report" : e.kind === "streak" ? "Logging streak" : "First log";
    body = e.detail || "Open your dashboard";
  } else {
    const c: Record<string, number> = {};
    for (const e of events) c[e.kind] = (c[e.kind] || 0) + 1;
    const parts = [
      c.signup && `${c.signup} sign-up${c.signup > 1 ? "s" : ""}`,
      c.lab_upload && `${c.lab_upload} lab report${c.lab_upload > 1 ? "s" : ""}`,
      c.first_log && `${c.first_log} first log${c.first_log > 1 ? "s" : ""}`,
      c.streak && `${c.streak} streak${c.streak > 1 ? "s" : ""}`,
    ].filter(Boolean);
    body = parts.join(", ");
  }

  const { data: founders } = await sb.from("profiles").select("id").eq("role", "founder");
  for (const f of founders || []) await sendPush(f.id, title, body);

  await sb.from("founder_events").update({ pushed: true }).in("id", events.map((e) => e.id));
  return json({ ok: true, sent: events.length });
});
