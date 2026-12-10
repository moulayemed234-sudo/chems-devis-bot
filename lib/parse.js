// Turns a free-text WhatsApp message (Arabic / Hassaniya / French) into devis data with Claude.

const SYSTEM = `Tu prépares des devis pour Chems Elwatan Energie (installations solaires, Mauritanie).
Le manager t'écrit sur WhatsApp, souvent en arabe/hassaniya mêlé de français. Tu réponds en appelant l'outil "reponse".

Règles :
- Un prix donné à côté d'un article est le PRIX UNITAIRE (pu). La quantité multiplie.
- Si le message modifie le dernier devis (ex. "البطارية 60000", "زيد ستركتير", "بدل العميل"), pars du DERNIER DEVIS fourni, applique seulement le changement, garde tout le reste, nouveau=false.
- Si le message décrit un nouveau client ou un nouveau devis, nouveau=true et numero=null sauf si un numéro est donné.
- Date : null sauf si une date est donnée (format JJ/MM/AA).
- Tout ce qui va dans le PDF doit être en lettres LATINES (le modèle n'a pas de police arabe). Translittère les noms écrits en arabe (ex. "بوتيك اهل لحبيب" -> "Boutique Ehel Lehbib"). Client inconnu -> "N/A".
- Désignations courtes en MAJUSCULES, 45 caractères max, avec l'orthographe de la société :
  Panneaux: ref PA001, "Pannaux Solaire <W>W" (+ " DOUBLE FACE" si bifacial/دوبل فيس), ou "Pannaux Solaire DOUBLE FACE" si la puissance n'est pas donnée.
  Onduleur 6.6 kW: SUN-6K, "INVERTEURE 6.6KW DEYE". Onduleur N kW: SUN-<N>K, "INVERTEURE <N>KW DEYE".
  Batterie N kWh: SE-G5_-1-1, "BATRY LITHIUM <N>KW DEYE".
  Structure: CMW001, "STRICTURE METALLIQUE". Installation/câblage: CMW002, "INSTALLATION ET CABLLAGE".
  Autre article : ref courte, désignation courte en majuscules.
- Ordre : panneaux, onduleur, batterie, structure, installation, puis le reste. Structure et installation : quantité 1 sauf indication.
- S'il manque une quantité ou un prix indispensable, ou si le message n'a rien à voir avec un devis, action="question" avec une courte question/réponse en arabe dans message.
- Sinon action="devis". Dans message, en arabe et en une ou deux phrases, signale seulement ce qui doit être vérifié (prix ambigu, hypothèse). Sinon message vide.`;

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
const JSON_SHAPE = `Réponds UNIQUEMENT avec un objet JSON, sans texte autour, de cette forme :
{"action":"devis"|"question","message":"...","devis":{"nouveau":true|false,"numero":"" ,"date":"","client":"","client_details":[],"telephone_client":"","reference":"","lignes":[{"ref":"","designation":"","qte":0,"pu":0}]}}
numero et date : chaîne vide si non donnés. Pour action="question", devis peut être omis.`;

async function parseGemini(text, lastDevis) {
  const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
  const content = `DERNIER DEVIS (JSON, ou null) :\n${JSON.stringify(lastDevis)}\n\nMESSAGE DU MANAGER :\n${text}`;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM.replace('Tu réponds en appelant l\'outil "reponse".', "") + "\n\n" + JSON_SHAPE }] },
      contents: [{ role: "user", parts: [{ text: content }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 }
    })
  });
  if (!res.ok) throw new Error(`Gemini API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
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
  return r;
}

export async function parseMessage(text, lastDevis) {
  return process.env.GEMINI_API_KEY ? parseGemini(text, lastDevis) : parseClaude(text, lastDevis);
}
