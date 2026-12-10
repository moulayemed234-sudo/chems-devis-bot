// OpenAI API (pay-as-you-go, no ChatGPT subscription needed): voice transcription + devis parsing.
const API = "https://api.openai.com/v1";
const auth = () => ({ Authorization: `Bearer ${process.env.OPENAI_API_KEY}` });

async function ok(res, what) {
  if (!res.ok) throw new Error(`OpenAI ${what} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

// Voice note -> text. Hints help with Hassaniya and solar vocabulary.
export async function transcribe(audio) {
  const ext = audio.mime.includes("mpeg") ? "mp3" : audio.mime.includes("mp4") ? "m4a" : "ogg";
  const form = new FormData();
  form.append("model", process.env.OPENAI_STT_MODEL || "gpt-transcribe");
  form.append("file", new Blob([audio.data], { type: audio.mime }), `voice.${ext}`);
  form.append("prompt", "Message vocal d'un manager mauritanien (arabe hassaniya, arabe, français) pour un devis solaire : الواح، دوبل فيس، انفرتر، بطارية، ستركتير، كابلاج، Deye، panneaux, onduleur, batterie, prix en ouguiyas.");
  const r = await ok(await fetch(`${API}/audio/transcriptions`, {
    method: "POST", headers: auth(), body: form, signal: AbortSignal.timeout(30000)
  }), "transcription");
  return (r.text || "").trim();
}

// Pick the chat model: OPENAI_MODEL if set, else the first available from a preference list.
let chosen = null;
async function chatModel() {
  if (process.env.OPENAI_MODEL) return process.env.OPENAI_MODEL;
  if (chosen) return chosen;
  const prefs = ["gpt-5-mini", "gpt-5.1-mini", "gpt-5.2-mini", "gpt-4.1-mini", "gpt-4o-mini"];
  try {
    const { data } = await ok(await fetch(`${API}/models`, { headers: auth() }), "models");
    const ids = new Set(data.map(m => m.id));
    chosen = prefs.find(p => ids.has(p)) || data.map(m => m.id).find(id => /^gpt-.*mini$/.test(id)) || "gpt-4o-mini";
  } catch { chosen = "gpt-4o-mini"; }
  return chosen;
}

export async function chatJSON(system, user) {
  const model = await chatModel();
  const r = await ok(await fetch(`${API}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(40000),
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content: user }]
    })
  }), "chat");
  return JSON.parse(r.choices[0].message.content);
}

export const openaiInfo = async () => ({ chat: await chatModel(), stt: process.env.OPENAI_STT_MODEL || "gpt-transcribe" });
