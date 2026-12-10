// Builds a Chems Elwatan Energie devis PDF on the company template.
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const TEMPLATE = path.join(process.cwd(), "assets", "template.pdf");

// template geometry (points, y measured from the top of the page)
const G = { rowBase0: 321.6, pitch: 11.9, barTop0: 313.5, barH: 9.1, tplRows: 5, maxRows: 25,
  xRef: 9.8, xDes: 72.4, xrQte: 378.5, xrPu: 440.9, xrMt: 557.2, desMax: 258 };

export const MAX_ROWS = G.maxRows;

export function fmt(v) {
  const [i, d] = Math.abs(v).toFixed(2).split(".");
  return (v < 0 ? "-" : "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + "," + d;
}

export function totalOf(d) {
  return d.lignes.reduce((s, l) => s + Number(l.qte) * Number(l.pu), 0);
}

export class DevisError extends Error {}

// Helvetica (WinAnsi) cannot draw Arabic or emoji: refuse clearly instead of crashing.
function checkText(s) {
  if (/[^\x00-\xff’–—€]/.test(s))
    throw new DevisError(`نص فيه حروف غير لاتينية: «${s}». اكتبه بالحروف اللاتينية.`);
  return s;
}

export async function buildDevisPdf(d) {
  if (!d.lignes?.length) throw new DevisError("الديفي ما فيه ولا سطر.");
  if (d.lignes.length > G.maxRows) throw new DevisError(`أكثر من ${G.maxRows} سطر.`);

  const doc = await PDFDocument.load(fs.readFileSync(TEMPLATE));
  const R = await doc.embedFont(StandardFonts.Helvetica);
  const B = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.getPage(0);
  const H = page.getHeight();
  const black = rgb(0, 0, 0);

  const T = (s, x, base, o = {}) => {
    s = checkText(String(s ?? ""));
    if (!s) return;
    const f = o.bold ? B : R, size = o.size || 9;
    const w = f.widthOfTextAtSize(s, size);
    page.drawText(s, { x: o.right ? x - w : x, y: H - base, size, font: f, color: black });
  };

  T(d.numero, 29.0, 161.4);
  T(d.date, 110.5, 161.4);
  T(d.telephone_client, 186.7, 161.4);
  T(d.reference, 32.0, 209.0);
  T(d.client || "N/A", 337.4, 142.44, { bold: true });
  (d.client_details || []).filter(Boolean).slice(0, 5).forEach((s, k) => T(s, 337.4, 156 + 12 * k));

  let total = 0;
  d.lignes.forEach((l, k) => {
    const base = G.rowBase0 + k * G.pitch;
    if (k >= G.tplRows) {
      const top = G.barTop0 + k * G.pitch, w = 592.9 - 6.9, h = G.barH, r = 3;
      page.drawSvgPath(
        `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`,
        { x: 6.9, y: H - top, color: rgb(217 / 255, 217 / 255, 217 / 255) });
    }
    const q = Number(l.qte), pu = Number(l.pu);
    if (!isFinite(q) || !isFinite(pu)) throw new DevisError(`كمية أو سعر غير صحيح في: ${l.designation}`);
    const m = q * pu;
    total += m;
    const des = checkText(String(l.designation || ""));
    let size = 9;
    while (size > 7.5 && R.widthOfTextAtSize(des, size) > G.desMax) size -= 0.5;
    if (R.widthOfTextAtSize(des, size) > G.desMax) throw new DevisError(`الوصف طويل بزاف: «${des}». اختصره.`);
    T(l.ref, G.xRef, base);
    T(des, G.xDes, base, { size });
    T(fmt(q), G.xrQte, base, { right: true });
    T(fmt(pu), G.xrPu, base, { right: true });
    T(fmt(m), G.xrMt, base, { right: true });
  });

  T(fmt(total), 269.2, 665.8, { right: true });
  T("0,00", 324.7, 665.8, { right: true });
  T(fmt(total), 456.8, 665.8, { right: true });
  T("0,00", 506.0, 665.8, { right: true });
  T(fmt(total), 587.9, 665.3, { right: true, bold: true });

  return { pdf: Buffer.from(await doc.save()), total };
}

export function fileName(d) {
  const c = (d.client || "NA").replace(/\//g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "NA";
  const n = String(d.numero || "").replace(/[^0-9A-Za-z-]/g, "");
  return `DEVIS_${c}${n ? "_" + n : ""}.pdf`;
}
