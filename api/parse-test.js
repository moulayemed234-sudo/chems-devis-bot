// Protected check of the AI parsing only (no WhatsApp, no PDF): /api/parse-test?key=VERIFY_TOKEN&text=...
import { parseMessage } from "../lib/parse.js";

export async function GET(request) {
  const u = new URL(request.url);
  if (!process.env.VERIFY_TOKEN || u.searchParams.get("key") !== process.env.VERIFY_TOKEN)
    return new Response("forbidden", { status: 403 });
  try {
    const r = await parseMessage(u.searchParams.get("text") || "", null);
    return Response.json(r);
  } catch (e) {
    console.error("parse-test", e); return Response.json({ error: String(e.message || e) });
  }
}
