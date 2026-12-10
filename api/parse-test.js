// Protected check of the AI parsing only (no WhatsApp, no PDF): /api/parse-test?key=VERIFY_TOKEN&text=...
import { parseMessage } from "../lib/parse.js";

export async function GET(request) {
  const u = new URL(request.url);
  if (!process.env.VERIFY_TOKEN || u.searchParams.get("key") !== process.env.VERIFY_TOKEN)
    return new Response("forbidden", { status: 403 });
  if (u.searchParams.get("diag")) {
    const t0 = Date.now(); let g = null;
    if (u.searchParams.get("diag") === "2") { console.log("diag2 start");
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-flash-latest"}:generateContent`, {
          method: "POST", signal: AbortSignal.timeout(u.searchParams.get("diag") === "2" ? 25000 : 8000), headers: { "x-goog-api-key": process.env.GEMINI_API_KEY || "", "content-type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply with the word ok" }] }] }) });
        g = { status: res.status, body: (await res.text()).slice(0, 400) };
      } catch (e) { g = { fetchError: String(e), after: Date.now() - t0 }; }
    }
    return Response.json({ gemini: !!process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || null, ms: Date.now() - t0, g });
  }
  try {
    const r = await parseMessage(u.searchParams.get("text") || "", null);
    return Response.json(r);
  } catch (e) {
    console.error("parse-test", e); return Response.json({ error: String(e.message || e) });
  }
}
