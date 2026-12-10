// Opens the chat with an allowed number by sending Meta's "hello_world" template from the bot's number.
//   /api/hello?key=VERIFY_TOKEN&to=222XXXXXXXX
const digits = s => String(s || "").replace(/\D/g, "");

export async function GET(request) {
  const u = new URL(request.url);
  if (!process.env.VERIFY_TOKEN || u.searchParams.get("key") !== process.env.VERIFY_TOKEN)
    return new Response("forbidden", { status: 403 });
  const base = `https://graph.facebook.com/${process.env.GRAPH_VERSION || "v23.0"}/${process.env.WHATSAPP_PHONE_ID}`;
  const auth = { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" };
  // one-time registration of the bot's number with Cloud API (6-digit two-step PIN)
  const pin = u.searchParams.get("register");
  if (pin) {
    if (!/^\d{6}$/.test(pin)) return Response.json({ error: "pin must be 6 digits" }, { status: 400 });
    const r = await fetch(`${base}/register`, { method: "POST", headers: auth, body: JSON.stringify({ messaging_product: "whatsapp", pin }) });
    return Response.json({ register: r.status, body: (await r.text()).slice(0, 500) });
  }
  const to = digits(u.searchParams.get("to"));
  const allowed = (process.env.ALLOWED_NUMBERS || "").split(",").map(digits);
  if (!allowed.includes(to)) return Response.json({ error: "number not allowed" }, { status: 400 });
  const res = await fetch(`https://graph.facebook.com/${process.env.GRAPH_VERSION || "v23.0"}/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name: "hello_world", language: { code: "en_US" } } })
  });
  return Response.json({ status: res.status, body: (await res.text()).slice(0, 500) });
}
