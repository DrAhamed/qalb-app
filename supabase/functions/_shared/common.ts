// Shared helpers for Qalb Edge Functions.
import { createClient } from "npm:@supabase/supabase-js@2";

export const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
export const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Verify the caller's JWT and return their user id (or null).
export async function callerId(req: Request): Promise<string | null> {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user.id;
}

// ---------------- Red-flag (emergency) detection ----------------
// Deliberately over-sensitive: a false alarm costs a phone call, a miss costs far more.
const CARDIAC = [
  /chest\s*(pain|pressure|tightness|discomfort|heaviness)/i,
  /(pain|pressure|tightness|squeez\w*|crushing)\s+(in|across|on)\s+(my\s+|the\s+)?chest/i,
  /heart\s*attack/i,
  /pain\s+(spreading|radiating|going)\s+(to|down)\s+(my\s+|the\s+)?(left\s+)?(arm|jaw|neck)/i,
  /(short(ness)?\s+of\s+breath|can'?t\s+breathe|cannot\s+breathe|struggling\s+to\s+breathe|hard\s+to\s+breathe)/i,
  /(faint(ed|ing)?|passed\s+out|blacked\s+out|collaps\w+)/i,
  /(cold\s+sweat|sweating).{0,60}(chest|exert|breath|pain|dizz)/i,
  /(chest|exert|breath|pain|dizz).{0,60}(cold\s+sweat|sweating)/i,
  /(face\s+droop\w*|slurred\s+speech|weakness\s+on\s+one\s+side|sudden\s+(numbness|confusion|loss\s+of\s+vision))/i,
  /(palpitations?).{0,40}(dizz|faint|chest)/i,
  // Arabic
  /(ألم|وجع|ضغط|ثقل|انقباض|ضيق)\s*(في|بال)?\s*(ال)?صدر/,
  /الصدر.{0,20}(ألم|وجع|ضغط|ثقل)/,
  /(نوبة|جلطة|أزمة|سكتة)\s*(ال)?(قلب|دماغ)(ية)?/,
  /(ضيق|صعوبة)\s*(في)?\s*(ال)?(تنفس|نفس)/,
  /(إغماء|أغمي علي|فقدت الوعي|فقدان الوعي|انهرت)/,
  /عرق بارد/,
  /(تلعثم|ثقل في الكلام|ضعف في (جانب|نصف)|التواء في الوجه)/,
];
const SELF_HARM = [
  /(kill\s+myself|end\s+my\s+life|want\s+to\s+die|suicid\w+|hurt\s+myself|self[-\s]?harm)/i,
  /(أقتل نفسي|انتحار|أنتحر|أريد أن أموت|أؤذي نفسي|إيذاء النفس|أنهي حياتي)/,
];
export function detectRedFlag(text: string): "cardiac" | "self_harm" | null {
  if (SELF_HARM.some((r) => r.test(text))) return "self_harm";
  if (CARDIAC.some((r) => r.test(text))) return "cardiac";
  return null;
}
export const EMERGENCY_MESSAGE_CARDIAC =
  "What you describe can be serious. Please call 999 now or go to the nearest emergency department. Do not wait for a reply from us and do not drive yourself. Our founder has been alerted and will follow up, but emergency care comes first.\n\nما تصفه قد يكون خطيراً. يرجى الاتصال بالرقم 999 الآن أو التوجه إلى أقرب قسم طوارئ.";
export const EMERGENCY_MESSAGE_SELF_HARM =
  "I'm really sorry you're going through this. Your safety matters most. Please call 999 now, or go to the nearest emergency department, or tell someone near you right away so you are not alone. Our founder has been alerted and will reach out personally.\n\nسلامتك أهم شيء. يرجى الاتصال بالرقم 999 الآن أو إخبار شخص قريب منك فوراً.";

// ---------------- De-identification before any AI call ----------------
export function scrubText(text: string, names: string[] = []): string {
  let t = text || "";
  t = t.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]");
  t = t.replace(/\+?\d[\d\s\-().]{6,}\d/g, "[number]");
  t = t.replace(/\b[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{8}\b/g, (m) => (/\d/.test(m) && /[A-Z]/.test(m) ? "[code]" : m));
  for (const n of names) {
    for (const part of n.split(/\s+/).filter((p) => p.length > 2)) {
      t = t.replace(new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "[name]");
    }
  }
  return t;
}

// ---------------- Notifications ----------------
export async function sendEmail(to: string, subject: string, body: string) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ from: "Qalb Health <reminders@qalbhealth.com>", to, subject, text: body }),
    });
  } catch (e) { console.error("email failed", e); }
}

let webpushMod: any = null;
async function getWebpush() {
  if (webpushMod) return webpushMod;
  const m = await import("npm:web-push@3");
  webpushMod = m.default;
  webpushMod.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT")!, Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!,
  );
  return webpushMod;
}
export async function sendPush(userId: string, title: string, body: string) {
  const wp = await getWebpush();
  const { data: subs } = await sb.from("push_subscriptions").select("*").eq("user_id", userId);
  for (const sub of subs || []) {
    try {
      await wp.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({ title, body }),
      );
    } catch (e) {
      await sb.from("push_subscriptions").delete().eq("id", sub.id);
    }
  }
}

// Create an alert row (the process-alerts loop does the notifying).
export async function raiseAlert(userId: string, kind: string, severity: string, summary: string) {
  await sb.from("alerts").insert({ user_id: userId, kind, severity, summary });
}

// ---------------- OpenAI with cost cap ----------------
export async function aiAllowed(userId: string): Promise<boolean> {
  const { data, error } = await sb.rpc("ai_use_slot", { p_user: userId });
  if (error) { console.error("ai_use_slot", error); return false; }
  return data === true;
}
export async function callAI(system: string, user: string, maxTokens = 300): Promise<string | null> {
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return null;
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "gpt-5.6-luna",
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      max_completion_tokens: maxTokens,
    }),
  });
  if (!res.ok) { console.error("OpenAI failed", res.status, await res.text()); return null; }
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || null;
}
