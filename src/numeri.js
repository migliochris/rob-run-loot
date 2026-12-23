// Legge i numeri scritti dal gioco: la quantità nell'angolo di una casella e il valore in cima al contenitore.
// Funzioni pure su array (rgba), usate nella pagina e nelle prove. Le forme delle cifre stanno in cifre.js.
(function (G) {
  const U = 101.1; // tutto si misura come se una casella fosse larga 101,1 pixel (schermo 1440p)

  // Un pezzo di schermo portato a ow x oh, solo quanto è chiaro (0..1): le scritte sono quasi bianche, i fondi colorati no.
  function chiaro(rgba, W, H, x, y, w, h, ow, oh) {
    const out = new Float32Array(ow * oh), sx = w / ow, sy = h / oh, n = Math.max(1, Math.round(Math.max(sx, sy) * 1.5));
    const v = (X, Y) => { X = X < 0 ? 0 : X >= W ? W - 1 : X; Y = Y < 0 ? 0 : Y >= H ? H - 1 : Y; const o = (Y * W + X) * 4; return Math.min(rgba[o], rgba[o + 1], rgba[o + 2]); };
    for (let j = 0; j < oh; j++) for (let i = 0; i < ow; i++) {
      let s = 0;
      for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
        const X = x + (i + (a + .5) / n) * sx - .5, Y = y + (j + (b + .5) / n) * sy - .5, X0 = Math.floor(X), Y0 = Math.floor(Y), p = X - X0, q = Y - Y0;
        s += (v(X0, Y0) * (1 - p) + v(X0 + 1, Y0) * p) * (1 - q) + (v(X0, Y0 + 1) * (1 - p) + v(X0 + 1, Y0 + 1) * p) * q;
      }
      out[j * ow + i] = s / (n * n * 255);
    }
    return { w: ow, h: oh, d: out };
  }
  // Somiglianza (-1..1) tra una cifra e il pezzo che parte da x, y; luce = quanto la cifra è più chiara del suo fondo.
  function simile(im, c, x, y) {
    if (x < 0 || y < 0 || x + c.w > im.w || y + c.h > im.h) return { s: -1, luce: 0 };
    let a = 0, b = 0, aa = 0, bb = 0, ab = 0; const n = c.w * c.h;
    for (let j = 0; j < c.h; j++) for (let i = 0, o = (y + j) * im.w + x, q = j * c.w; i < c.w; i++, o++, q++) { const m = im.d[o], t = c.d[q]; a += m; b += t; aa += m * m; bb += t * t; ab += m * t; }
    const va = aa / n - (a / n) ** 2, vb = bb / n - (b / n) ** 2, cov = ab / n - a * b / (n * n);
    return { s: va < 1e-5 ? -1 : cov / Math.sqrt(va * vb), luce: cov / (vb / 99) }; // le forme vanno da 0 a 99
  }
  // Legge da destra a sinistra partendo da xd (bordo destro dell'ultima cifra). Ritorna { testo, s } oppure null.
  function riga(im, xd, y, cifre, { dx = 2, dy = 2, min = .74, luce = .3, max = 12 } = {}) {
    let testo = '', x = xd, yy = y, peggio = 1, somma = 0, tx = dx, ty = dy, forza = 0;
    while (testo.length < max) {
      let m = null;
      for (const c of cifre) for (let j = -ty; j <= ty; j++) for (let i = -tx; i <= tx; i++) { const r = simile(im, c, x - c.w + i, yy + j); if (r.luce >= Math.max(luce, forza * .6) && (!m || r.s > m.s)) m = { ...r, c, x: x - c.w + i, y: yy + j }; }
      if (!m || m.s < min) break;
      testo = m.c.k + testo; peggio = Math.min(peggio, m.s); somma += m.s; x = m.x; yy = m.y; tx = 1; ty = 1; forza ||= m.luce; if (m.c.k === '$') break;
    }
    return testo ? { testo, s: peggio, media: somma / testo.length } : null;
  }
  const cifre = () => G.Cifre || [];
  // La scritta può cadere tra un pixel e l'altro: si prova anche mezzo pixel più in là e vince la lettura più somigliante.
  function leggi(rgba, W, H, x, y, w, h, k, prova) {
    let m = null;
    for (const fy of [0, .5]) for (const fx of [0, .5]) { const r = prova(chiaro(rgba, W, H, x + fx * k, y + fy * k, w * k, h * k, w, h)); if (r && (!m || r.punti > m.punti)) m = r; }
    return m;
  }
  const media = (r, premio = 0) => r && { ...r, punti: r.media + premio };
  // Quantità di una pila (null = nessun numero, quindi un pezzo solo). cella = [x, y, w, h] sullo schermo, P = lato di una casella.
  function quantita(rgba, W, H, cella, P) {
    const k = P / U, solo = cifre().filter((c) => /\d/.test(c.k)), r = leggi(rgba, W, H, cella[0] + cella[2] - 60 * k, cella[1] + cella[3] - 32 * k, 60, 30, k, (im) => media(riga(im, 54, 3, solo, { max: 4 })));
    return r && +r.testo ? { n: +r.testo, s: r.s } : null;
  }
  const importo = (r) => (r && /^\$\d{1,3}(\.\d{3})*$/.test(r.testo) ? { n: +r.testo.replace(/\D/g, ''), s: r.s } : null);
  const conDollaro = (r) => media(r, r && /^\$\d{1,3}(\.\d{3})*$/.test(r.testo) ? 1 : 0);
  // Importo di un mazzo di soldi, scritto un filo più in alto.
  function soldi(rgba, W, H, cella, P) {
    const k = P / U; return importo(leggi(rgba, W, H, cella[0] + cella[2] - 90 * k, cella[1] + cella[3] - 38 * k, 90, 36, k, (im) => conDollaro(riga(im, 84, 9, cifre(), { dy: 5, max: 9, min: .66 }))));
  }
  // Valore scritto in cima al contenitore: x1 = bordo destro della griglia, y = centro della scritta.
  function valore(rgba, W, H, x1, y, P) {
    const k = P / U; return importo(leggi(rgba, W, H, x1 - 130 * k, y - 22 * k, 140, 44, k, (im) => conDollaro(riga(im, 131, 12, cifre(), { dx: 6, dy: 6, luce: .2, max: 11 }))));
  }
  Object.assign(G, { Numeri: { U, chiaro, simile, riga, quantita, soldi, valore } });
  if (typeof module !== 'undefined') module.exports = G.Numeri;
})(typeof self !== 'undefined' ? self : globalThis);
