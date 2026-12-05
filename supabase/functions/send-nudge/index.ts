// ============================================================
// Qalb Health — send-nudge (founder only)
// Saves a nudge for each recipient (so it shows in their app) AND
// sends a push notification to their devices.
// Body: { message, mode: "org" | "all" | "users", org_id?, user_ids? }
// ============================================================
import { sb, CORS, json, callerId, sendPush } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const uid = await callerId(req);
  if (!uid) return json({ ok: false, reason: "not signed in" }, 401);
  const { data: me } = await sb.from("profiles").select("role").eq("id", uid).maybeSingle();
  if (me?.role !== "founder") return json({ ok: false, reason: "founder only" }, 403);

  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false, reason: "bad body" }, 400); }
  const message = String(b.message || "").trim().slice(0, 300);
  if (!message) return json({ ok: false, reason: "empty message" }, 400);

  let ids: string[] = [];
  if (b.mode === "all") {
    const { data } = await sb.from("profiles").select("id").eq("role", "individual");
    ids = (data || []).map((r: any) => r.id);
  } else if (b.mode === "org" && b.org_id) {
    const { data } = await sb.from("profiles").select("id").eq("role", "individual").eq("org_id", b.org_id);
    ids = (data || []).map((r: any) => r.id);
  } else if (b.mode === "users" && Array.isArray(b.user_ids)) {
    ids = b.user_ids.filter((x: unknown) => typeof x === "string");
  }
  ids = [...new Set(ids)].slice(0, 1000);
  if (!ids.length) return json({ ok: true, count: 0, pushed: 0 });

  await sb.from("nudges").insert(ids.map((id) => ({ target_user: id, message, source: "human", created_by: uid })));

  const { data: prefs } = await sb.from("health_profiles").select("user_id,notification_detail").in("user_id", ids);
  const generic = new Set((prefs || []).filter((p: any) => p.notification_detail === "generic").map((p: any) => p.user_id));

  let pushed = 0;
  for (let i = 0; i < ids.length; i += 20) {
    await Promise.all(ids.slice(i, i + 20).map(async (id) => {
      try {
        await sendPush(id, "Qalb Health", generic.has(id) ? "You have a new message from Qalb." : message);
        pushed++;
      } catch (e) { console.error("push failed", id, e); }
    }));
  }
  return json({ ok: true, count: ids.length, pushed });
});
