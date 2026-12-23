// Worker: ognuno tiene una parte delle icone e le cerca nello screenshot.
importScripts('motore.js');
const M = self.Motore;
let icone = [];                 // { id, img }
let schermo = null, fine = null, scalaFine = 0;
const modFine = new Map();      // id -> { scala, mod }

async function carica({ elenco }) {
  icone = []; modFine.clear();
  const cv = new OffscreenCanvas(8, 8), cx = cv.getContext('2d', { willReadFrequently: true });
  for (const { id, url } of elenco) {
    try {
      const bmp = await createImageBitmap(await (await fetch(url)).blob(), { premultiplyAlpha: 'none' });
      cv.width = bmp.width; cv.height = bmp.height; cx.drawImage(bmp, 0, 0);
      icone.push({ id, img: M.daIcona(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height) });
      bmp.close();
    } catch { /* icona mancante o rovinata: si salta */ }
  }
  return icone.length;
}

// Passaggio grezzo. Coordinate restituite: centro dell'icona in pixel dello screenshot.
let ferma = false;
const respiro = () => new Promise((r) => setTimeout(r)); // lascia arrivare un eventuale «ferma»
async function grezzo({ scala, soglia, massimo, una = 1, solo }) {
  if (solo && !icone.some((i) => solo.some((p) => i.id.startsWith(p)))) return [];
  const g = M.preparaGrezzo(schermo, scala), out = [];
  for (let i = 0, n = 0; i < icone.length; i += una) {
    if (++n % 12 === 0) { await respiro(); if (ferma) return []; }
    if (solo && !solo.some((p) => icone[i].id.startsWith(p))) continue;
    const mod = M.modello(icone[i].img, g.lato);
    if (!mod) continue;
    // Catenine, orecchini, chiavi: in piccolo si vede quasi solo lo sfondo, quindi soglia più bassa e posti riservati (scanner.js).
    const sottile = mod.n / (mod.w * mod.h) < .36;
    for (const [x, y, s] of M.cercaGrezzo(g, mod, sottile && soglia > .5 ? soglia - .15 : soglia, massimo)) out.push({ id: icone[i].id, sottile, cx: (x + mod.w / 2) / g.k, cy: (y + mod.h / 2) / g.k, w: mod.w / g.k, h: mod.h / g.k, s });
  }
  return out;
}

// Passaggio fine sui candidati: { id, cx, cy }. ritocco = piccola correzione della scala.
function rifinisci({ scala, candidati, ritocco = 1, raggio = 4 }) {
  const k = M.LATO_FINE / scala;
  if (!fine || scalaFine !== scala) { fine = M.ridimensiona(schermo, Math.round(schermo.w * k), Math.round(schermo.h * k)); scalaFine = scala; }
  const per = new Map(icone.map((i) => [i.id, i]));
  return candidati.map((c) => {
    let m = modFine.get(c.id);
    if (!m || m.ritocco !== ritocco) { m = { ritocco, mod: M.modello(per.get(c.id).img, M.LATO_FINE * ritocco) }; modFine.set(c.id, m); }
    const r = M.affina(fine, m.mod, c.cx * k, c.cy * k, raggio);
    return { id: c.id, s: r.s, x: r.x / k, y: r.y / k, w: m.mod.w / k, h: m.mod.h / k };
  });
}

self.onmessage = async ({ data: { n, cosa, dati } }) => {
  try {
    let r;
    if (cosa === 'ferma') { ferma = true; return; }
    if (cosa === 'carica') r = await carica(dati);
    else if (cosa === 'schermo') { ferma = false; schermo = { w: dati.w, h: dati.h, n: 3, d: dati.d }; fine = null; r = true; }
    else if (cosa === 'grezzo') r = await grezzo(dati);
    else if (cosa === 'rifinisci') r = rifinisci(dati);
    self.postMessage({ n, r });
  } catch (e) { self.postMessage({ n, errore: String(e && e.message || e) }); }
};
