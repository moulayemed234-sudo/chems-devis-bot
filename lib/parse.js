import { transcribe, chatJSON } from "./openai.js";
// Turns a free-text WhatsApp message (Arabic / Hassaniya / French) into devis data with Claude.

const SYSTEM = `Tu prépares des devis pour Chems Elwatan Energie (installations solaires, Mauritanie).
Le manager t'écrit sur WhatsApp, souvent en arabe/hassaniya mêlé de français. Tu réponds en appelant l'outil "reponse".

Règles :
- N'INVENTE JAMAIS un chiffre (puissance, kW, prix, quantité) qui n'est pas dans le message ou le dernier devis. Un prix (ex. 6000) n'est jamais une puissance en W.
- Recopie EXACTEMENT les désignations ci-dessous, avec l'orthographe de la société (Pannaux, INVERTEURE, BATRY, STRICTURE, CABLLAGE), même si elle te semble fausse.
- Un prix donné à côté d'un article est le PRIX UNITAIRE (pu). La quantité multiplie.
- Si le message modifie le dernier devis (ex. "البطارية 60000", "زيد ستركتير", "بدل العميل"), pars du DERNIER DEVIS fourni, applique seulement le changement, garde tout le reste, nouveau=false.
- Si le message décrit un nouveau client ou un nouveau devis, nouveau=true et numero=null sauf si un numéro est donné.
- Date : null sauf si une date est donnée (format JJ/MM/AA).
- Tout ce qui va dans le PDF doit être en lettres LATINES (le modèle n'a pas de police arabe). Translittère les noms écrits en arabe (ex. "بوتيك اهل لحبيب" -> "Boutique Ehel Lehbib"). Client inconnu -> "N/A".
- Désignations courtes en MAJUSCULES, 45 caractères max, avec l'orthographe de la société :
  Panneaux: ref PA001, "Pannaux Solaire <W>W" (+ " DOUBLE FACE" si bifacial/دوبل فيس), ou "Pannaux Solaire DOUBLE FACE" si bifacial sans puissance, ou "Pannaux Solaire" si ni puissance ni bifacial ne sont dits.
  Onduleur 6.6 kW: SUN-6K, "INVERTEURE 6.6KW DEYE". Onduleur N kW: SUN-<N>K, "INVERTEURE <N>KW DEYE".
  Batterie N kWh: SE-G5_-1-1, "BATRY LITHIUM <N>KW DEYE".
  Structure: CMW001, "STRICTURE METALLIQUE". Installation/câblage: CMW002, "INSTALLATION ET CABLLAGE".
  Autre article : ref courte, désignation courte en majuscules.
- Ordre : panneaux, onduleur, batterie, structure, installation, puis le reste. Structure et installation : quantité 1 sauf indication.
- Mets UNIQUEMENT les articles cités dans le message (ou déjà dans le dernier devis si c'est une modification). N'ajoute jamais batterie, structure ou installation s'ils ne sont pas cités, et ne pose pas de question sur un article non cité.
- Un devis avec un seul article ou deux est normal : produis-le.
- S'il manque une quantité ou un prix indispensable POUR UN ARTICLE CITÉ, ou si le message n'a rien à voir avec un devis, action="question" avec une courte question/réponse en arabe dans message.
- Sinon action="devis". Dans message, en arabe et en une ou deux phrases, signale seulement ce qui doit être vérifié (prix ambigu, hypothèse). Sinon message vide.
- Le champ message est TOUJOURS en arabe (jamais en français), même si le manager écrit en français.
- Si le message est un MESSAGE VOCAL (audio joint) en arabe, hassaniya et/ou français : écoute-le en entier, écris dans "transcription" ce que tu as compris (en arabe, court, avec les chiffres en chiffres), puis traite-le comme un message écrit. Les nombres dits à voix haute ("ستة آلاف", "six mille", "ستّ ألاف") deviennent des chiffres (6000). Si un chiffre est inaudible ou ambigu, action="question".`;

const TOOL = {
  name: "reponse",
  description: "Réponse au manager : un devis à produire ou une question.",
  input_schema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["devis", "question"] },
      message: { type: "string" },
      devis: {
        type: "object",
        properties: {
          nouveau: { type: "boolean" },
          numero: { type: ["string", "null"] },
          date: { type: ["string", "null"] },
          client: { type: "string" },
          client_details: { type: "array", items: { type: "string" } },
          telephone_client: { type: "string" },
          reference: { type: "string" },
          lignes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                ref: { type: "string" },
                designation: { type: "string" },
                qte: { type: "number" },
                pu: { type: "number" }
              },
              required: ["ref", "designation", "qte", "pu"]
            }
          }
        },
        required: ["nouveau", "client", "lignes"]
      }
    },
    required: ["action", "message"]
  }
};

async function parseClaude(text, lastDevis) {
  const content = `DERNIER DEVIS (JSON, ou null) :\n${JSON.stringify(lastDevis)}\n\nMESSAGE DU MANAGER :\n${text}`;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.CLAUDE_MODEL || "claude-sonnet-5-5",
      max_tokens: 2000,
      system: SYSTEM,
      tools: [TOOL],
      tool_choice: { type: "tool", name: "reponse" },
      messages: [{ role: "user", content }]
    })
  });
  if (!res.ok) throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const block = data.content?.find(b => b.type === "tool_use");
  if (!block) throw new Error("Claude API: no tool_use in answer");
  return block.input;
}

// ---- Gemini (free tier) ----
const EXAMPLE = `Exemple — message : "بوتيك اهل لحبيب: 10 الواح 6000 انفرتر 6.6 30000"
réponse : {"action":"devis","message":"","transcription":"","devis":{"nouveau":true,"numero":"","date":"","client":"Boutique Ehel Lehbib","client_details":[],"telephone_client":"","reference":"","lignes":[{"ref":"PA001","designation":"Pannaux Solaire","qte":10,"pu":6000},{"ref":"SUN-6K","designation":"INVERTEURE 6.6KW DEYE","qte":1,"pu":30000}]}}`;

const JSON_SHAPE = `Réponds UNIQUEMENT avec un objet JSON, sans texte autour, de cette forme :
{"action":"devis"|"question","message":"...","transcription":"","devis":{"nouveau":true|false,"numero":"" ,"date":"","client":"","client_details":[],"telephone_client":"","reference":"","lignes":[{"ref":"","designation":"","qte":0,"pu":0}]}}
numero et date : chaîne vide si non donnés. Pour action="question", devis peut être omis.`;

const GEMINI_MODELS = () => (process.env.GEMINI_MODELS || "gemini-flash-lite-latest,gemini-flash-latest")
  .split(",").map(s => s.trim()).filter(Boolean);

// Free tier models are sometimes overloaded (503) or rate limited (429): try the next model.
async function geminiCall(payload) {
  let last = "";
  const deadline = Date.now() + 45000; // the webhook has 60 s in all
  for (const model of GEMINI_MODELS()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() > deadline - 5000) throw new Error("Gemini API timeout: " + last);
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST", signal: AbortSignal.timeout(Math.min(20000, deadline - Date.now())),
          headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "content-type": "application/json" },
          body: JSON.stringify(payload)
        });
        if (res.ok) return res.json();
        last = `${model} ${res.status}: ${(await res.text()).slice(0, 200)}`;
        if (![429, 500, 503, 504].includes(res.status)) break; // other errors: next model
      } catch (e) { last = `${model}: ${e}`; if (e.name === "TimeoutError") break; } // hung model: go to the next one
      await new Promise(r => setTimeout(r, 1500));
    }
  }
  throw new Error("Gemini API: " + last);
}

async function parseGemini(text, lastDevis, audio) {
  const content = `DERNIER DEVIS (JSON, ou null) :\n${JSON.stringify(lastDevis)}\n\n` +
    (audio ? "MESSAGE DU MANAGER : message vocal joint ci-dessous." : `MESSAGE DU MANAGER :\n${text}`);
  const parts = [{ text: content }];
  if (audio) parts.push({ inline_data: { mime_type: audio.mime, data: audio.data.toString("base64") } });
  const data = await geminiCall({
      systemInstruction: { parts: [{ text: SYSTEM.replace('Tu réponds en appelant l\'outil "reponse".', "") + "\n\n" + JSON_SHAPE + "\n\n" + EXAMPLE }] },
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 }
  });
  const out = (data.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || "").join("");
  let r;
  try { r = JSON.parse(out.replace(/^```(json)?\s*|\s*```$/g, "")); } catch { throw new Error("Gemini: bad JSON: " + out.slice(0, 200)); }
  if (r.devis) {
    const d = r.devis;
    d.numero = d.numero ? String(d.numero) : null;
    d.date = d.date || null;
    d.lignes = (d.lignes || []).map(l => ({ ref: String(l.ref || ""), designation: String(l.designation || ""), qte: Number(l.qte), pu: Number(l.pu) }));
  }
  r.message = r.message || "";
  r.transcription = r.transcription || "";
  if (r.devis) dropInventedWatts(r.devis, `${text} ${r.transcription} ${JSON.stringify(lastDevis || "")}`);
  return r;
}

// Small models sometimes turn a panel price (5500) into a wattage (550W). Remove any "<n>W"
// from a designation when <n> does not appear in the manager's message, transcription or last devis.
export function dropInventedWatts(devis, source) {
  const toLatin = x => x.replace(/[٠-٩]/g, c => "٠١٢٣٤٥٦٧٨٩".indexOf(c));
  const nums = new Set((toLatin(source).match(/\d+/g) || []));
  for (const l of devis.lignes || []) {
    l.designation = l.designation.replace(/\s*\b(\d+)\s*W\b/gi, (m, n) => (nums.has(n) ? m : "")).replace(/\s{2,}/g, " ").trim();
  }
}

async function parseOpenAI(text, lastDevis, audio) {
  let transcription = "";
  if (audio) { transcription = await transcribe(audio); text = transcription; }
  const content = `DERNIER DEVIS (JSON, ou null) :\n${JSON.stringify(lastDevis)}\n\nMESSAGE DU MANAGER${audio ? " (transcription d'un message vocal, peut contenir des erreurs d'écoute)" : ""} :\n${text}`;
  const r = await chatJSON(SYSTEM.replace('Tu réponds en appelant l\'outil "reponse".', "") + "\n\n" + JSON_SHAPE + "\n\n" + EXAMPLE, content);
  return normalize(r, text, lastDevis, transcription);
}

function normalize(r, text, lastDevis, transcription = "") {
  if (r.devis) {
    const d = r.devis;
    d.numero = d.numero ? String(d.numero) : null;
    d.date = d.date || null;
    d.lignes = (d.lignes || []).map(l => ({ ref: String(l.ref || ""), designation: String(l.designation || ""), qte: Number(l.qte), pu: Number(l.pu) }));
    dropInventedWatts(d, `${text} ${transcription} ${JSON.stringify(lastDevis || "")}`);
  }
  r.message = r.message || "";
  r.transcription = transcription || r.transcription || "";
  return r;
}

export async function parseMessage(text, lastDevis, audio = null) {
  if (process.env.OPENAI_API_KEY) return parseOpenAI(text, lastDevis, audio);
  if (process.env.GEMINI_API_KEY) return parseGemini(text, lastDevis, audio);
  if (audio) throw new Error("voice notes need GEMINI_API_KEY");
  return parseClaude(text, lastDevis);
}
