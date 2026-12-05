// Sends a test push notification to the signed-in user's own devices.
import { CORS, json, callerId, sendPush, sb } from "../_shared/common.ts";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const uid = await callerId(req);
  if (!uid) return json({ ok: false, reason: "not signed in" }, 401);
  const { count } = await sb.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", uid);
  if (!count) return json({ ok: false, reason: "no device registered" });
  await sendPush(uid, "Qalb Health", "Test notification: your reminders are working.");
  return json({ ok: true, devices: count });
});
