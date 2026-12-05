// ============================================================
// Qalb Health — send-scheduled-reminders (v6, behaviour-science rules)
// Runs every 15 minutes (pg_cron). All times are Qatar time (UTC+3).
//
// Rules this engine enforces:
//  - Only people with reminders on.
//  - Quiet hours = the person's own sleep time (bedtime to wake time). Nothing is sent then.
//  - At most ONE message a day per person (and about 4 a week once they are engaged after day 14).
//  - Messages go out at times the person chose (daily-log time, activity time, wind-down time).
//  - Every message is useful and kind. No guilt, no streak shaming, no "you failed".
//  - A person who has gone quiet gets at most one welcome-back a week, four in total, then silence until they return.
//  - Moments: day 1 welcome, day 3 friendly hello, day 14 starting-score reveal, day 28 snapshot,
//    Sunday value summary, welcome-back after a lapse, positive "score improved".
//  - No AI and no personal data: messages are fixed templates. The founder can edit the
//    wording of the smart rules in the nudge_rules table.
//  - Respects notification_detail: 'generic' sends only "You have a Qalb reminder."
// Secrets: RESEND_API_KEY, VAPID_*, CRON_SECRET (optional)
// ============================================================
import { sb, json, sendEmail, sendPush } from "../_shared/common.ts";

const GENERIC = "You have a Qalb reminder. Tap to see it.";
const qatarNow = () => new Date(Date.now() + 3 * 3600_000);
const dstr = (d: Date) => d.toISOString().slice(0, 10);
const addD = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return dstr(d); };
const toMin = (t: string | null | undefined, dflt: number) => { if (!t) return dflt; const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };

type Cand = { kind: string; title: string; body: string };

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (secret && req.headers.get("x-cron-secret") !== secret) return json({ ok: false }, 401);

  const nowQ = qatarNow();
  const today = dstr(nowQ);
  const nowMin = nowQ.getUTCHours() * 60 + nowQ.getUTCMinutes();
  const slot = Math.floor(nowMin / 15);
  const dow = nowQ.getUTCDay(); // 0 = Sunday

  const { data: hps } = await sb.from("health_profiles")
    .select("user_id,reminders_on,checkin_time,reminder_activity_time,reminder_sleep_time,bed_time,wake_time,onboarded_at,notification_detail")
    .eq("reminders_on", true).not("onboarded_at", "is", null);
  const users = hps || [];
  if (!users.length) return json({ ok: true, sent: 0 });
  const ids = users.map((u: any) => u.user_id);

  const [{ data: profs }, { data: logsAll }, { data: events }, { data: plans }, { data: rules }, { data: snaps }, { data: authUsers }] = await Promise.all([
    sb.from("profiles").select("id,full_name,role").in("id", ids),
    sb.from("checkins").select("user_id,log_date,activity_minutes,sleep_hours").in("user_id", ids).gte("log_date", addD(today, -14)),
    sb.from("reminder_events").select("user_id,kind,sent_on").in("user_id", ids).gte("sent_on", addD(today, -30)),
    sb.from("weekly_plans").select("*").in("user_id", ids),
    sb.from("nudge_rules").select("*"),
    sb.from("score_snapshots").select("user_id,snap_date,hhs").in("user_id", ids).gte("snap_date", addD(today, -10)),
    sb.rpc("emails_for_users", { ids }).then((r: any) => r, () => ({ data: null })),
  ]);
  const rule = (k: string) => (rules || []).find((r: any) => r.key === k);
  const emailOf: Record<string, string> = {}; (authUsers || []).forEach((r: any) => (emailOf[r.id] = r.email));
  const role: Record<string, string> = {}; const name: Record<string, string> = {};
  (profs || []).forEach((p: any) => { role[p.id] = p.role; name[p.id] = p.full_name || ""; });

  let sent = 0;
  for (const h of users) {
    const uid = h.user_id;
    if (role[uid] !== "individual") continue;
    const bed = toMin(h.bed_time, 22 * 60 + 30), wake = toMin(h.wake_time, 6 * 60 + 30);
    const quiet = bed > wake ? (nowMin >= bed || nowMin < wake) : (nowMin >= bed && nowMin < wake);
    if (quiet) continue;

    const evs = (events || []).filter((e: any) => e.user_id === uid);
    if (evs.some((e: any) => e.sent_on === today)) continue;                      // one a day
    const logs = (logsAll || []).filter((l: any) => l.user_id === uid);
    const logged7 = logs.filter((l: any) => l.log_date > addD(today, -7)).length;
    const onb = dstr(new Date(new Date(h.onboarded_at).getTime() + 3 * 3600_000));
    const dayN = Math.round((new Date(today).getTime() - new Date(onb).getTime()) / 86400_000) + 1;
    const engaged = dayN > 14 && logged7 >= 4;
    if (engaged && evs.filter((e: any) => e.sent_on > addD(today, -7)).length >= 4) continue; // fewer when engaged

    const checkSlot = Math.floor(toMin(h.checkin_time, 20 * 60 + 30) / 15) === slot;
    const actSlot = Math.floor(toMin(h.reminder_activity_time, 18 * 60 + 30) / 15) === slot;
    const sleepSlot = Math.floor(toMin(h.reminder_sleep_time, 22 * 60) / 15) === slot;
    if (!checkSlot && !actSlot && !sleepSlot) continue;

    const loggedToday = logs.some((l: any) => l.log_date === today);
    const lastLog = logs.map((l: any) => l.log_date).sort().pop() || null;
    const gap = lastLog ? Math.round((new Date(today).getTime() - new Date(lastLog).getTime()) / 86400_000) : 99;
    const plan = (plans || []).find((p: any) => p.user_id === uid);
    const sentKind = (k: string, days = 365) => evs.some((e: any) => e.kind === k && e.sent_on > addD(today, -days));
    let c: Cand | null = null;

    if (checkSlot) {
      const mySnaps = (snaps || []).filter((s: any) => s.user_id === uid).sort((a: any, b: any) => (a.snap_date < b.snap_date ? -1 : 1));
      const todaySnap = mySnaps.find((s: any) => s.snap_date === today);
      const weekAgo = [...mySnaps].reverse().find((s: any) => s.snap_date <= addD(today, -7));
      if (dayN === 14 && !sentKind("reveal")) c = { kind: "reveal", title: "Your starting point is ready", body: "Your first Heart Health Score is ready. Open Qalb to see where you start." };
      else if (dayN === 28 && !sentKind("month1")) c = { kind: "month1", title: "Your first month", body: "One month in. Your progress snapshot is ready in Qalb." };
      else if (gap >= 3 && !sentKind("welcome_back", 7) && evs.filter((e: any) => e.kind === "welcome_back" && e.sent_on > addD(today, -35)).length < 4 && dayN > 3) c = { kind: "welcome_back", title: "Welcome back whenever you are ready", body: rule("no_log_3d")?.enabled !== false ? (rule("no_log_3d")?.message || "One tap logs today. No catching up needed.") : "One tap logs today. No catching up needed." };
      else if (dayN === 1 && !loggedToday && !sentKind("day1")) c = { kind: "day1", title: "Your first log", body: "Your first log takes about a minute. Tap to do it." };
      else if (dayN === 3 && lastLog === null && !sentKind("day3")) c = { kind: "day3", title: "A quick hello", body: "Day 3. One tap is enough. Even 'I walked' counts." };
      else if (dow === 0 && !sentKind("sunday", 6) && logged7 > 0) {
        const mins = logs.filter((l: any) => l.log_date > addD(today, -7)).reduce((s: number, l: any) => s + (l.activity_minutes || 0), 0);
        c = { kind: "sunday", title: "Your week in Qalb", body: `Your week: ${logged7} of 7 days logged, ${mins} minutes of activity. A fresh week starts today.` };
      } else if (rule("score_up")?.enabled && todaySnap?.hhs != null && weekAgo?.hhs != null && todaySnap.hhs >= weekAgo.hhs + 3 && !sentKind("score_up", 14)) c = { kind: "score_up", title: "Good news", body: rule("score_up").message };
      else if (!loggedToday && gap < 3) c = { kind: "daily_log", title: "Daily log", body: "One minute to log today." };
    } else if (actSlot && plan && !loggedToday) {
      const target = plan.days_per_week * plan.minutes_each * (plan.lighter_week_start && plan.lighter_week_start > addD(today, -7) ? 0.5 : 1);
      const done = logs.filter((l: any) => l.log_date > addD(today, -7)).reduce((s: number, l: any) => s + (l.activity_minutes || 0), 0);
      if (done < target * 0.8 && dayN > 3) c = { kind: "activity", title: "Activity", body: `Time for ${plan.minutes_each} minutes of movement? A short one counts.` };
    } else if (sleepSlot && plan) {
      const short = logs.filter((l: any) => l.log_date > addD(today, -7) && l.sleep_hours != null && l.sleep_hours < 6).length >= 5;
      c = { kind: "sleep", title: "Wind-down", body: short && rule("sleep_short")?.enabled ? rule("sleep_short").message : `Wind-down time. Lights out by ${String(h.bed_time || "22:30").slice(0, 5)}.` };
    }
    if (!c) continue;

    const detailed = (h.notification_detail || "details") === "details";
    const first = (name[uid] || "").split(" ")[0];
    const title = detailed ? c.title : "Qalb Health";
    const body = detailed ? (first && c.kind !== "sunday" ? `${first}, ${c.body.charAt(0).toLowerCase()}${c.body.slice(1)}` : c.body) : GENERIC;
    try {
      const { count } = await sb.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", uid);
      if (count) await sendPush(uid, title, body);
      else if (emailOf[uid]) await sendEmail(emailOf[uid], c.title, body);
      await sb.from("reminder_events").insert({ user_id: uid, kind: c.kind });
      await sb.from("nudges").insert({ target_user: uid, message: c.body, source: "rule_based" });
      sent++;
    } catch (e) { console.error("reminder failed", uid, e); }
  }
  return json({ ok: true, sent });
});
