// Small persistent state in Vercel Blob: last devis per sender, devis counter, processed message ids.
import { put, list } from "@vercel/blob";

const stamp = () => String(Date.now()).padStart(15, "0");

async function latest(prefix) {
  const { blobs } = await list({ prefix, limit: 1000 });
  if (!blobs.length) return null;
  blobs.sort((a, b) => (a.pathname < b.pathname ? 1 : -1));
  return blobs[0];
}

export async function getLastDevis(phone) {
  const b = await latest(`state/${phone}/`);
  if (!b) return null;
  const res = await fetch(b.url, { cache: "no-store" });
  return res.ok ? res.json() : null;
}

export async function saveLastDevis(phone, devis) {
  await put(`state/${phone}/${stamp()}.json`, JSON.stringify(devis), {
    access: "public", addRandomSuffix: true, contentType: "application/json"
  });
}

// Counter: pathnames counter/<number padded>-<suffix>.json ; the highest number is the last used.
export async function nextNumero() {
  const { blobs } = await list({ prefix: "counter/", limit: 1000 });
  const used = blobs.map(b => parseInt(b.pathname.slice(8), 10)).filter(Number.isFinite);
  const start = parseInt(process.env.START_NUMBER || "1", 10);
  return used.length ? Math.max(Math.max(...used) + 1, start) : start;
}

export async function recordNumero(n) {
  const v = parseInt(n, 10);
  if (!Number.isFinite(v)) return;
  await put(`counter/${String(v).padStart(9, "0")}.json`, "{}", {
    access: "public", addRandomSuffix: true, contentType: "application/json"
  });
}

// Meta can deliver the same message twice: remember ids we already handled.
export async function alreadySeen(id) {
  const { blobs } = await list({ prefix: `seen/${id}`, limit: 1 });
  if (blobs.length) return true;
  await put(`seen/${id}.json`, "{}", { access: "public", addRandomSuffix: true, contentType: "application/json" });
  return false;
}
