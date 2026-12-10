// Protected check of the AI parsing only (no WhatsApp, no PDF).
//   /api/parse-test?key=VERIFY_TOKEN&id=abc&text=...   starts a test in the background
//   /api/parse-test?key=VERIFY_TOKEN&result=abc        reads its result
import { waitUntil } from "@vercel/functions";
import { put, list } from "@vercel/blob";
import { parseMessage } from "../lib/parse.js";

export async function GET(request) {
  const u = new URL(request.url);
  if (!process.env.VERIFY_TOKEN || u.searchParams.get("key") !== process.env.VERIFY_TOKEN)
    return new Response("forbidden", { status: 403 });

  const rid = u.searchParams.get("result");
  if (rid) {
    const { blobs } = await list({ prefix: `tests/${rid}` });
    if (!blobs.length) return Response.json({ status: "pending" });
    return new Response(await (await fetch(blobs[0].url, { cache: "no-store" })).text(),
      { headers: { "content-type": "application/json" } });
  }

  const id = (u.searchParams.get("id") || String(Date.now())).replace(/[^\w-]/g, "");
  const text = u.searchParams.get("text") || "";
  waitUntil((async () => {
    const t0 = Date.now();
    let out;
    try { out = { ok: true, ms: Date.now() - t0, result: await parseMessage(text, null) }; out.ms = Date.now() - t0; }
    catch (e) { out = { ok: false, ms: Date.now() - t0, error: String(e.message || e) }; }
    await put(`tests/${id}.json`, JSON.stringify(out), { access: "public", addRandomSuffix: true, contentType: "application/json" });
  })());
  return Response.json({ started: id });
}
