// WhatsApp webhook: the manager sends the devis details, the bot answers with the PDF.
import crypto from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { buildDevisPdf, fileName, fmt, DevisError } from "../lib/devis.js";
import { parseMessage, VoiceError } from "../lib/parse.js";
import { sendText, sendPdf, downloadMedia } from "../lib/whatsapp.js";
import * as store from "../lib/store.js";

const digits = s => String(s || "").replace(/\D/g, "");
const allowed = () => (process.env.ALLOWED_NUMBERS || "").split(",").map(digits).filter(Boolean);

function today() {
  const d = new Date(); // Mauritania is UTC+0
  const p = n => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${String(d.getUTCFullYear()).slice(2)}`;
}

// Meta checks the webhook URL with a GET.
export function GET(request) {
  const u = new URL(request.url);
  if (u.searchParams.get("hub.mode") === "subscribe") {
    if (process.env.VERIFY_TOKEN && u.searchParams.get("hub.verify_token") === process.env.VERIFY_TOKEN)
      return new Response(u.searchParams.get("hub.challenge") || "", { status: 200 });
    return new Response("forbidden", { status: 403 });
  }
  return new Response("Chems Elwatan devis bot: ok", { status: 200 });
}

export async function POST(request) {
  const raw = await request.text();
  if (process.env.APP_SECRET) {
    const sig = request.headers.get("x-hub-signature-256") || "";
    const want = "sha256=" + crypto.createHmac("sha256", process.env.APP_SECRET).update(raw).digest("hex");
    if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)))
      return new Response("bad signature", { status: 401 });
  }
  let body;
  try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }

  const msgs = [];
  for (const e of body.entry || []) for (const c of e.changes || []) for (const m of c.value?.messages || []) msgs.push(m);
  // answer Meta at once, do the work after
  if (msgs.length) waitUntil(Promise.all(msgs.map(m => handle(m).catch(err => console.error("handle", err)))));
  return new Response("ok", { status: 200 });
}

export async function handle(m) {
  const from = digits(m.from);
  if (!allowed().includes(from)) { console.warn("ignored message from", from); return; }
  if (await store.alreadySeen(m.id)) return;
  if (m.type !== "text" && m.type !== "audio") {
    await sendText(from, "أرسل معلومات الديفي برسالة نصية أو برسالة صوتية من فضلك."); return;
  }

  const text = m.type === "text" ? m.text.body.trim() : "";
  try {
    const last = await store.getLastDevis(from);
    const audio = m.type === "audio" ? await downloadMedia(m.audio.id) : null;
    const r = await parseMessage(text, last, audio);
    const heard = audio && r.transcription ? `🎙️ فهمت: ${r.transcription}` : "";
    if (r.action !== "devis" || !r.devis) {
      await sendText(from, [heard, r.message || "ما فهمت، أعد إرسال معلومات الديفي."].filter(Boolean).join("\n\n")); return;
    }

    const d = r.devis;
    if (!d.nouveau && last) d.numero = d.numero || last.numero;
    if (!d.numero) d.numero = String(await store.nextNumero());
    d.date = d.date || (!d.nouveau && last?.date) || today();

    const { pdf, total } = await buildDevisPdf(d);
    const name = fileName(d);
    const lines = d.lignes.map(l => `• ${l.designation}: ${fmt(l.qte).replace(",00", "")} × ${fmt(l.pu)} = ${fmt(l.qte * l.pu)}`);
    const caption = [heard, `✅ ديفي رقم ${d.numero} — ${d.client || "N/A"}`, ...lines, `💰 المبلغ الإجمالي: ${fmt(total)}`, r.message || ""]
      .filter(Boolean).join("\n");
    await sendPdf(from, pdf, name, caption);
    await store.saveLastDevis(from, d);
    if (d.nouveau || !last) await store.recordNumero(d.numero);
  } catch (err) {
    console.error(err);
    const msg = err instanceof DevisError ? err.message
      : err instanceof VoiceError ? "ما قدرت أسمع الرسالة الصوتية الحين. أرسل نفس المعلومات برسالة نصية، أو عاود الصوت بعد شوية."
      : "صار خطأ وما قدرت أسوي الديفي. جرّب مرة ثانية بعد شوية.";
    await sendText(from, msg).catch(() => {});
  }
}
