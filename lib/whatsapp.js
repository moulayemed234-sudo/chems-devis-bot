// WhatsApp Cloud API helpers.
const V = () => process.env.GRAPH_VERSION || "v23.0";
const base = () => `https://graph.facebook.com/${V()}/${process.env.WHATSAPP_PHONE_ID}`;
const auth = () => ({ Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` });

async function check(res, what) {
  if (!res.ok) throw new Error(`WhatsApp ${what} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

export async function sendText(to, body) {
  const res = await fetch(`${base()}/messages`, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: body.slice(0, 4000) } })
  });
  return check(res, "sendText");
}

export async function sendPdf(to, pdf, filename, caption) {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "application/pdf");
  form.append("file", new Blob([pdf], { type: "application/pdf" }), filename);
  const up = await check(await fetch(`${base()}/media`, { method: "POST", headers: auth(), body: form }), "upload");
  const res = await fetch(`${base()}/messages`, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", to, type: "document",
      document: { id: up.id, filename, caption: caption.slice(0, 1000) }
    })
  });
  return check(res, "sendDocument");
}
