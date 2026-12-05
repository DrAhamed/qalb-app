// ============================================================
// Qalb Health — guided-session
// Builds the "1:1 discussion" shown after the risk score:
//   explain level, how to lower it, activity, cardiology, sleep, stress.
// Facts sent to the AI are structured and de-identified (band + yes/no
// risk factors + weekly averages). No name, no contact details, no history.
// Falls back to a fixed template if AI is off, capped, or fails.
// High band -> saved as pending_review; founder approves before user sees it.
// ============================================================
import { sb, CORS, json, callerId, aiAllowed, callAI, raiseAlert } from "../_shared/common.ts";

type Section = { key: string; title: string; body: string };

const BAND_TEXT: Record<string, string> = {
  low: "Your estimated 10-year heart risk is in the Low range (under 3%). That is good news, and the aim is to keep it there.",
  borderline: "Your estimated 10-year heart risk is in the Borderline range (3–5%). This is the best time to act, because small, steady changes make the biggest difference now.",
  intermediate: "Your estimated 10-year heart risk is in the Intermediate range (5–10%). This is a screening estimate, not a diagnosis, and it is very responsive to lifestyle changes and, where needed, medical care.",
  high: "Your estimated 10-year heart risk is in the High range (10% or more). This is a screening estimate, not a diagnosis. It means a conversation with a cardiologist is worthwhile, and our team will be following your progress closely.",
};

function bandKey(b: string): string {
  const s = (b || "").toLowerCase();
  if (s.startsWith("high")) return "high";
  if (s.startsWith("inter")) return "intermediate";
  if (s.startsWith("border")) return "borderline";
  return "low";
}

function templateSections(band: string, f: any): Section[] {
  const lower: string[] = [];
  if (f.smoker) lower.push("stopping smoking is the single biggest step you can take");
  if (f.diabetes) lower.push("keeping blood sugar well controlled with your doctor");
  if (f.bp_treatment || f.high_bp) lower.push("keeping blood pressure under control");
  if (f.high_bmi) lower.push("a gradual move toward a healthier weight");
  lower.push("regular movement, a balanced plate with less fried and sugary food, and regular check-ups");
  const sec: Section[] = [
    { key: "level", title: "What your level means", body: BAND_TEXT[band] },
    { key: "lower", title: "How you can lower it", body: "The things that matter most for you: " + lower.join("; ") + ". Your plan will pace these step by step, so you are never asked to change everything at once." },
    { key: "activity", title: "Activity", body: "Aim to build towards 150 minutes of moderate activity a week (brisk walking counts). Start with what feels easy and add 5–10 minutes each week. In Qatar's heat, early morning, evening or indoor walking works well." },
    { key: "cardiology", title: "Seeing a cardiologist", body: band === "high" || band === "intermediate"
        ? "We recommend a cardiology visit as part of your plan. We are arranging introductory options with partner clinics — look under Care & services."
        : "A cardiology visit is not urgent for you right now. Keep it in mind if your numbers or symptoms change, and we will prompt you at your plan review." },
    { key: "sleep", title: "Sleep", body: "Aim for 7–8 hours with a regular bedtime. We will remind you at the time you choose, and a short wind-down helps: dim lights, no screens for the last 30 minutes, and avoid heavy meals close to bed." },
    { key: "stress", title: "Stress", body: "Stress affects blood pressure and sleep. Try a few slow breaths, a short walk, or talking to someone you trust. Log how you feel in your daily check-in so we can spot patterns early." },
  ];
  return sec;
}

const SYSTEM = `You write a short, warm, personal "1:1 discussion" for a preventive heart health app (Qalb). 
Return ONLY valid JSON: {"sections":[{"key":"level","title":"...","body":"..."},{"key":"lower",...},{"key":"activity",...},{"key":"cardiology",...},{"key":"sleep",...},{"key":"stress",...}]}
Each body: 2-4 plain sentences, encouraging, specific to the facts given. 
Rules: never diagnose; never recommend starting/stopping/changing medication; say risk is a screening estimate; do not invent facts; for Intermediate/High recommend a cardiology visit, for Low/Borderline say it is optional; mention Qatar heat for activity; no markdown.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const uid = await callerId(req);
  if (!uid) return json({ ok: false, reason: "not signed in" }, 401);
  let noAI = false;
  try { noAI = !!(await req.json()).noAI; } catch (_) { /* no body */ }

  // Reuse a very recent session instead of generating again
  const { data: recent } = await sb.from("guided_sessions").select("id,created_at")
    .eq("user_id", uid).gt("created_at", new Date(Date.now() - 3600_000).toISOString()).limit(1);
  if (recent && recent.length) return json({ ok: true, reused: true });

  const { data: hp } = await sb.from("health_profiles").select("*").eq("user_id", uid).maybeSingle();
  if (!hp || !hp.latest_risk_band) return json({ ok: false, reason: "no score yet" }, 400);
  const band = bandKey(hp.latest_risk_band);

  const since = new Date(Date.now() - 14 * 86400_000).toISOString();
  const { data: ci } = await sb.from("checkins").select("sleep_hours,activity_minutes,stress_level").eq("user_id", uid).gte("created_at", since);
  const avg = (k: string) => {
    const v = (ci || []).map((r: any) => r[k]).filter((x: any) => typeof x === "number");
    return v.length ? Math.round((v.reduce((a: number, b: number) => a + b, 0) / v.length) * 10) / 10 : null;
  };
  const facts = {
    band,
    smoker: !!hp.smoker, diabetes: !!hp.diabetes, family_history: !!hp.family_history,
    bp_treatment: !!hp.bp_treatment, statin_use: !!hp.statin_use,
    high_bp: typeof hp.systolic_bp === "number" && hp.systolic_bp >= 130,
    high_bmi: typeof hp.bmi === "number" && hp.bmi >= 27,
    age_decade: hp.age ? Math.floor(hp.age / 10) * 10 : null,
    avg_sleep_hours_14d: avg("sleep_hours"), avg_activity_min_14d: avg("activity_minutes"), avg_stress_14d: avg("stress_level"),
  };

  let sections = templateSections(band, facts);
  let source: "ai" | "template" = "template";
  if (!noAI && await aiAllowed(uid)) {
    const out = await callAI(SYSTEM, JSON.stringify(facts), 900);
    if (out) {
      try {
        const parsed = JSON.parse(out.replace(/^```json\s*|```$/g, "").trim());
        if (Array.isArray(parsed.sections) && parsed.sections.length >= 5 &&
            parsed.sections.every((s: any) => s.key && s.title && s.body)) {
          sections = parsed.sections.map((s: any) => ({ key: String(s.key), title: String(s.title), body: String(s.body) }));
          source = "ai";
        }
      } catch (_) { /* keep template */ }
    }
  }

  const status = band === "high" ? "pending_review" : "auto";
  const { data: ins, error } = await sb.from("guided_sessions")
    .insert({ user_id: uid, band, content: { sections }, source, status }).select("id").single();
  if (error) return json({ ok: false, reason: error.message }, 500);
  if (status === "pending_review") await raiseAlert(uid, "review_needed", "normal", "High-band guided session is waiting for your approval.");
  return json({ ok: true, id: ins.id, status, source });
});
