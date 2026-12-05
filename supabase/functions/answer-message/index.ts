// ============================================================
// Qalb Health — answer-message (v5)
// - verifies the caller owns the message (no trusting userId from the browser)
// - emergency/red-flag wording -> fixed "call 999" reply + emergency alert, NO AI
// - per-user daily + monthly AI cost cap -> falls back to human
// - high-risk-band users: AI only DRAFTS; founder approves before the user sees anything
// - everything sent to OpenAI is de-identified (no names, phones, emails, codes)
// ============================================================
import {
  sb, CORS, json, callerId, detectRedFlag, EMERGENCY_MESSAGE_CARDIAC, EMERGENCY_MESSAGE_SELF_HARM,
  scrubText, raiseAlert, aiAllowed, callAI,
} from "../_shared/common.ts";

const SAFETY_PREAMBLE = `You are Qalb Assistant, a friendly guide inside Qalb, a preventive heart-health app used by adults in the Gulf. Write plain, warm English at about a 12-year-old reading level, in at most 120 words, no headings, no emojis.

About Qalb: it has two scores. The Heart Health Score (0 to 100, higher is better) is Qalb's own score. It averages up to eight parts: food, activity, smoking, sleep, weight, cholesterol, blood sugar and blood pressure. Habits move it quickly; the numbers part moves when new lab reports arrive. The Heart Risk Score is a 10-year estimate with bands Low (under 3%), Borderline (3 to 5%), Medium (5 to 10%) and High (10% and above). It uses lab reports and updates only when they change. Neither is a diagnosis.

Answer in three levels:
LEVEL 1, answer fully: how Qalb and its scores work; what BMI, LDL, HDL, total cholesterol, triglycerides, HbA1c, blood glucose, creatinine, eGFR and blood pressure are, and ALL the usual general reference ranges for them. When a person shares a value from their report, help them read it: say which general range it falls in (for example normal, borderline, high) in neutral words, explain what the test measures, and suggest they discuss what it means for them with their doctor. This is explaining a report, not diagnosing; why sleep, activity, food and not smoking matter; how to use the app.
LEVEL 2, guided basics: general food, activity, sleep and stress guidance (for example 150 minutes a week of movement that makes you breathe harder, 7 to 9 hours of sleep, more vegetables and fish, less salt and sweet drinks). Keep it general. Do NOT give calorie targets, diets, supplements, medicine advice or plans for a named condition. End with one short follow-up question offering a next step.
LEVEL 3, a person is needed: anything asking whether they need treatment or are in danger ("do I need medication", "should I stop my tablets", "is this serious"), any medicine or dose, any symptom, pregnancy, or a named condition needing a plan. For these reply with EXACTLY "ESCALATE_TO_HUMAN" and nothing else.

Never diagnose or name a disease the person has. Never advise starting, stopping or changing medicine. Never invent facts about the person.

Language: reply in the language the person writes in, English or Arabic. If Arabic, use clear Modern Standard Arabic.`;

const DRAFT_PREAMBLE = `You draft a reply for a human reviewer (a physician-founder) at Qalb, a preventive cardiovascular app. The reviewer will edit and approve it before the user sees anything.
Write a warm, plain-language reply of at most 120 words. Offer general, safe lifestyle guidance and suggest discussing specifics with their doctor or the cardiology visit. Do not diagnose, do not mention medication doses, do not state the user's numbers. If the question needs clinical judgement, say so in the first line prefixed with "[Needs clinical judgement]".`;

const DISCLAIMER = "\n\nGeneral information, not personal medical advice.";
const FALLBACK = "That one is best answered by a person. I have sent it to the Qalb team and they will reply here.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const uid = await callerId(req);
  if (!uid) return json({ ok: false, reason: "not signed in" }, 401);

  let messageId: string; let noAI = false;
  try { const b = await req.json(); messageId = b.messageId; noAI = !!b.noAI; } catch { return json({ ok: false, reason: "bad body" }, 400); }
  if (!messageId) return json({ ok: false, reason: "missing messageId" }, 400);

  const { data: row } = await sb.from("messages").select("id,user_id,message,status").eq("id", messageId).maybeSingle();
  if (!row || row.user_id !== uid) return json({ ok: false, reason: "not found" }, 404);
  if (row.status !== "open") return json({ ok: true, skipped: true });

  const text: string = row.message;

  // 1. Emergency wording: never AI, always fixed message + loud alert
  const flag = detectRedFlag(text);
  if (flag) {
    await sb.from("messages").update({
      ai_response: flag === "self_harm" ? EMERGENCY_MESSAGE_SELF_HARM : EMERGENCY_MESSAGE_CARDIAC,
      status: "open", requires_human_review: true,
    }).eq("id", messageId);
    await raiseAlert(uid, "red_flag_message", "emergency",
      `${flag === "self_harm" ? "Self-harm wording" : "Possible cardiac red flag"} in a message: "${text.slice(0, 200)}"`);
    return json({ ok: true, emergency: true });
  }

  // No AI consent: leave for a human (the red-flag check above still always runs)
  if (noAI) {
    await sb.from("messages").update({ requires_human_review: true }).eq("id", messageId);
    return json({ ok: true, human_only: true });
  }

  // 2. Context (band only, never numbers or identity)
  const { data: prof } = await sb.from("profiles").select("full_name").eq("id", uid).maybeSingle();
  const { data: hp } = await sb.from("health_profiles").select("latest_risk_band").eq("user_id", uid).maybeSingle();
  const band = (hp?.latest_risk_band || "").toLowerCase();
  const isHigh = band.startsWith("high");
  const clean = scrubText(text, [prof?.full_name || ""]);

  // 3. Cost cap
  if (!(await aiAllowed(uid))) {
    await sb.from("messages").update({ ai_response: FALLBACK, status: "open", requires_human_review: true }).eq("id", messageId);
    return json({ ok: true, escalated: true, capped: true });
  }

  // 4. High band: AI drafts, human approves
  if (isHigh) {
    const draft = await callAI(DRAFT_PREAMBLE, `User message (de-identified): ${clean}`, 300);
    if (draft) await sb.from("message_drafts").upsert({ message_id: messageId, draft, reason: "high_band" });
    await sb.from("messages").update({ status: "pending_review", requires_human_review: true }).eq("id", messageId);
    await raiseAlert(uid, "review_needed", "normal", "High-band user message waiting for your approval.");
    return json({ ok: true, pending_review: true });
  }

  // 5. Low / borderline / intermediate: instant AI, audited later
  const content = await callAI(SAFETY_PREAMBLE, clean, 260);
  if (content && content !== "ESCALATE_TO_HUMAN") {
    await sb.from("messages").update({
      ai_response: content + DISCLAIMER, status: "answered", responded_at: new Date().toISOString(),
    }).eq("id", messageId);
    return json({ ok: true, escalated: false });
  }
  await sb.from("messages").update({ ai_response: FALLBACK, status: "open", requires_human_review: true }).eq("id", messageId);
  return json({ ok: true, escalated: true });
});
