// Lettura veloce: prima trova la griglia dalle righe tra le caselle (qualunque schermo), poi guarda solo dentro le caselle piene.
// Funzioni pure su array: si usa nei worker (lavoro.js) e nelle prove.
(function (G) {
  const M = G.Motore, CELLA = 151.2;   // passo della griglia in pixel dell'icona originale

  // Luce ridotta di un fattore intero (rgba 0..255).
  function luce(rgba, W, H, k) {
    const w = Math.floor(W / k), h = Math.floor(H / k), d = new Float32Array(w * h), z = 1 / (255 * 3 * k * k);
    for (let y = 0; y < h; y++) for (let j = 0; j < k; j++) { let i = ((y * k + j) * W) * 4, o = y * w; for (let x = 0; x < w; x++, o++) { let s = 0; for (let q = 0; q < k; q++, i += 4) s += rgba[i] + rgba[i + 1] + rgba[i + 2]; d[o] += s * z; } }
    return { w, h, d, k };
  }
  // Bordi dritti: gradiente con segno sommato lungo un tratto L. Un bordo di casella resta, il disordine del gioco si annulla.
  function bordi(l, L) {
    const { w, h, d } = l, v = new Float32Array(w * h), o = new Float32Array(w * h), r = L >> 1, col = new Float32Array(w), z = 1 / (2 * r + 1);
    const gx = (x, y) => (x > 0 && x < w - 1 ? d[y * w + x + 1] - d[y * w + x - 1] : 0);
    for (let y = 0; y < Math.min(h, r); y++) for (let x = 1; x < w - 1; x++) col[x] += gx(x, y);
    for (let y = 0; y < h; y++) {
      if (y + r < h) { const a = (y + r) * w; for (let x = 1; x < w - 1; x++) col[x] += d[a + x + 1] - d[a + x - 1]; }
      if (y - r - 1 >= 0) { const a = (y - r - 1) * w; for (let x = 1; x < w - 1; x++) col[x] -= d[a + x + 1] - d[a + x - 1]; }
      const a = y * w; for (let x = 0; x < w; x++) v[a + x] = Math.abs(col[x]) * z;
    }
    for (let y = 1; y < h - 1; y++) {
      let s = 0; const a = y * w;
      for (let x = 0; x < r; x++) s += d[a + w + x] - d[a - w + x];
      for (let x = 0; x < w; x++) { if (x + r < w) s += d[a + w + x + r] - d[a - w + x + r]; if (x - r - 1 >= 0) s -= d[a + w + x - r - 1] - d[a - w + x - r - 1]; o[a + x] = Math.abs(s) * z; }
    }
    // Un pixel di tolleranza, di lato rispetto al bordo.
    const v2 = new Float32Array(w * h), o2 = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) { v2[i] = Math.min(1, Math.max(v[i], v[i - 1], v[i + 1]) / PIENO); o2[i] = Math.min(1, Math.max(o[i], o[i - w], o[i + w]) / PIENO); }
    return { v: v2, o: o2 };
  }
  // Quanto bene un pannello largo COL caselle parte da ogni punto: frazione dei bordi di riga presenti (0..1).
  const COL = 6, PIENO = .016;
  function righe(l, b, P, col = COL) {
    const { w, h } = l, out = new Float32Array(w * h), dx = Array.from({ length: col + 1 }, (_, c) => Math.round(c * P)), mx = Array.from({ length: col }, (_, c) => Math.round((c + .5) * P));
    const my = Math.round(P / 2), giu = Math.round(P), z = 1 / (col + 1), z2 = 1 / (2 * col), fx = w - dx[col], fy = h - giu;
    for (let y = 0; y < fy; y++) {
      const a = y * w, m = (y + my) * w, g = (y + giu) * w;
      for (let x = 0; x < fx; x++) {
        if (b.v[m + x] + b.v[m + x + dx[col]] + b.v[m + x + dx[2]] < .7) continue;
        let s = 0; for (let c = 0; c <= col; c++) s += b.v[m + x + dx[c]]; if (s * z < .35) continue; // prima i verticali: quasi ovunque basta questo
        let t = 0; for (let c = 0; c < col; c++) t += b.o[a + x + mx[c]] + b.o[g + x + mx[c]];
        out[a + x] = (s * z + t * z2) / 2;
      }
    }
    return out;
  }
  // Pannelli di passo P: { P, x0, y0, righe, col, forza } in pixel dello schermo. min = quanto devono essere completi.
  function pannelli(l, b, P, min = .62, col = COL) {
    const { w, h, k } = l, R = righe(l, b, P, col), G = Math.round(P), cand = [], fuori = [];
    const due = (i) => (R[i] + (i + G * w < R.length ? R[i + G * w] : 0)) / 2;
    for (let i = 0; i < R.length; i++) if (R[i] > min * .8) { const v = due(i); if (v > min) cand.push([v, i]); }
    cand.sort((a, c) => c[0] - a[0]);
    for (const [v, i] of cand) {
      const x = i % w, y = (i - x) / w;
      if (fuori.some((q) => x > q.x - P * (col - .5) && x < q.x + P * (col - .5) && y > q.su - P * .7 && y < q.giu + P * .7)) continue;
      // Il centro del picco (i bordi hanno un pixel di tolleranza, quindi il massimo è un quadratino piatto).
      const centra = (x, y, f) => { let s = 0, sx = 0, sy = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const j = (y + dy) * w + x + dx; if (j < 0 || j >= R.length) continue; const q = Math.max(0, f(j) - v * .85); s += q; sx += q * (x + dx); sy += q * (y + dy); } return s ? [sx / s, sy / s] : [x, y]; };
      const [cx, cy] = centra(x, y, due), a = Math.round(cx), riga = (n) => { const Y = Math.round(cy + n * P); let m = 0; if (Y < 1 || Y > h - 2) return 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) m = Math.max(m, R[(Y + dy) * w + a + dx] || 0); return m; };
      let r0 = 0, r1 = 1; while (riga(r0 - 1) > min * .8) r0--; while (riga(r1 + 1) > min * .8) r1++;
      fuori.push({ x: cx, su: cy + r0 * P, giu: cy + (r1 + 1) * P, v, P: P * k, x0: (cx + .5) * k, y0: (cy + r0 * P + .5) * k, righe: r1 - r0 + 1, col });
    }
    return fuori;
  }
  // ---------- caselle ----------
  const LATO = .16, FINE = M.LATO_FINE;     // icone nel primo e nel secondo confronto (casella: 24 e 60 px)
  // Un pezzo dello schermo (rgba) portato alla misura delle icone: fattore = pixel d'uscita per pixel di schermo.
  function pezzo(rgba, W, H, x, y, w, h, fattore) {
    const x0 = Math.floor(x), y0 = Math.floor(y), a = Math.ceil(w) + 1, b = Math.ceil(h) + 1, d = new Float32Array(a * b * 3), z = 1 / 255;
    for (let j = 0; j < b; j++) { const Y = Math.min(H - 1, Math.max(0, y0 + j)); for (let i = 0, o = j * a * 3; i < a; i++, o += 3) { const q = (Y * W + Math.min(W - 1, Math.max(0, x0 + i))) * 4; d[o] = rgba[q] * z; d[o + 1] = rgba[q + 1] * z; d[o + 2] = rgba[q + 2] * z; } }
    const r = M.ridimensiona({ w: a, h: b, n: 3, d }, Math.round(a * fattore), Math.round(b * fattore));
    r.x0 = x0; r.y0 = y0; r.fx = r.w / a; r.fy = r.h / b; return r;
  }
  const moto = (rgba, W, H, x, y, P) => { // scarto della luce dentro una casella: vuota quasi zero
    let n = 0, a = 0, b = 0; const q = Math.max(1, Math.round(P / 34));
    for (let j = Math.round(y + P * .16); j < y + P * .84; j += q) for (let i = Math.round(x + P * .16); i < x + P * .84; i += q) { if (i < 0 || j < 0 || i >= W || j >= H) continue; const o = (j * W + i) * 4, l = (rgba[o] * .3 + rgba[o + 1] * .59 + rgba[o + 2] * .11) / 255; n++; a += l; b += l * l; }
    return n < 50 ? 0 : Math.sqrt(Math.max(0, b / n - (a / n) ** 2));
  };
  // molle = foto rimpicciolita o compressa (JPEG): le righe sono più deboli e attorno c'è rumore.
  const TOLL = { riga: 9, liscio: 12, largo: .55, fianco: .4 }, molle = (si) => { TOLL.riga = si ? 6 : 9; TOLL.liscio = si ? 24 : 12; TOLL.largo = si ? .8 : .55; TOLL.fianco = si ? .7 : .4; };
  // Tra due oggetti diversi c'è sempre la riga: ai lati il fondo è liscio e in mezzo cambia colore. Dentro un oggetto grande no.
  // Ritorna la parte di confine con la riga (0..1).
  function riga(rgba, W, H, x, y, P, giu, lungo = P) {
    const L = (X, Y) => { X = X < 0 ? 0 : X >= W ? W - 1 : X; Y = Y < 0 ? 0 : Y >= H ? H - 1 : Y; const o = (Y * W + X) * 4; return rgba[o] + rgba[o + 1] + rgba[o + 2]; };
    let best = 0; const q = Math.max(2, Math.round(P * .03)), q2 = q + Math.max(1, Math.round(P * .02)), passo = Math.max(1, Math.round(P / 40));
    for (let k = -2; k <= 2; k++) {
      let si = 0, n = 0;
      for (let t = lungo * .08; t < lungo * .92; t += passo) {
        const X = Math.round(giu ? x + t : x + k), Y = Math.round(giu ? y + k : y + t), c = L(X, Y); n++;
        const a = giu ? L(X, Y - q) : L(X - q, Y), b = giu ? L(X, Y + q) : L(X + q, Y); if (Math.abs(c - a) < TOLL.riga && Math.abs(c - b) < TOLL.riga) continue;
        const a2 = giu ? L(X, Y - q2) : L(X - q2, Y), b2 = giu ? L(X, Y + q2) : L(X + q2, Y); if (Math.abs(a - a2) < TOLL.liscio && Math.abs(b - b2) < TOLL.liscio) si++;
      }
      best = Math.max(best, si / n);
    }
    return best;
  }
  // Aggancia un pannello alle righe vere: altezza, passo esatto e quante file ci sono. null = non era un pannello.
  function aggancia(rgba, W, H, p, giri = 4) {
    const L = (X, Y) => { X = X < 0 ? 0 : X >= W ? W - 1 : X; Y = Y < 0 ? 0 : Y >= H ? H - 1 : Y; const o = (Y * W + X) * 4; return rgba[o] + rgba[o + 1] + rgba[o + 2]; };
    const P0 = p.P, q = Math.max(2, Math.round(P0 * .03)), q2 = q + Math.max(1, Math.round(P0 * .02)), N = 16;
    const passo = (X, Y, giu) => { const c = L(X, Y), a = giu ? L(X, Y - q) : L(X - q, Y), b = giu ? L(X, Y + q) : L(X + q, Y); if (Math.abs(c - a) < TOLL.riga && Math.abs(c - b) < TOLL.riga) return 0; return Math.abs(a - (giu ? L(X, Y - q2) : L(X - q2, Y))) < TOLL.liscio && Math.abs(b - (giu ? L(X, Y + q2) : L(X + q2, Y))) < TOLL.liscio ? 1 : 0; };
    // Prima i lati: la fase giusta è quella dove cadono più righe verticali.
    { const v = new Float32Array(Math.ceil(P0) + 2), ys = []; for (let y = Math.max(8, p.y0); y < Math.min(H - 8, p.y0 + p.righe * P0); y += Math.max(3, p.righe * P0 / 90)) ys.push(Math.round(y));
      const da = p.x0 - P0 / 2; for (let d = 0; d < v.length; d++) for (let c = 0; c <= p.col; c++) { const X = Math.round(da + d + c * P0); if (X > 8 && X < W - 8) for (const y of ys) v[d] += passo(X, y, false); }
      let m = 0, n = 0, z = 0; for (let d = 1; d < v.length - 1; d++) { const q = v[d] + Math.max(v[d - 1], v[d + 1]); if (q > m) m = q; } for (let d = 0; d < v.length; d++) if (v[d] > m * .4) { let o = d; if (n && d - z / n > P0 / 2) o -= P0; z += o * v[d]; n += v[d]; }
      if (!n) return null; p = { ...p, x0: da + z / n + .5 }; }
    const h = new Float32Array(H), xs = []; for (let c = 0; c < p.col; c++) for (let t = 0; t < N; t++) xs.push(Math.round(p.x0 + (c + .1 + .8 * t / (N - 1)) * P0));
    for (let y = 0; y < H; y++) { let s = 0; for (const x of xs) s += passo(x, y, true); h[y] = s / xs.length; }
    const val = (y) => { const a = Math.round(y - .5); return a < 0 || a >= H ? -1 : (h[a] + Math.max(h[a - 1] || 0, h[a + 1] || 0)) / 2; }; // la riga è larga almeno due pixel
    let best = { s: 0 };
    for (let g = 0; g <= giri * 2; g++) { const k = (g + 1 >> 1) * (g % 2 ? 1 : -1), P = P0 * (1 + k * .0015); for (let f = 0; f < P; f += .5) {
      let s = 0, da = 0; for (let r = 0, y = f; y <= H; r++, y += P) { const v = val(y) - .3; if (s <= 0) { s = 0; da = r; } s += v; if (s > best.s + .04 && r > da) best = { s, P, f, da, a: r }; }
    } }
    if (best.s < .6) return null;
    // Le file in cima e in fondo valgono solo se hanno anche i lati (le tapparelle dello sfondo hanno righe orizzontali perfette).
    const lati = (r) => { const y = best.f + r * best.P, f = []; for (let c = 0; c <= p.col; c++) { let m = 0; for (let d = -2; d <= 2; d++) { let s = 0; for (let t = 0; t < 12; t++) s += passo(Math.round(p.x0 + c * best.P - .5) + d, Math.round(y + (.1 + .8 * t / 11) * best.P), false); m = Math.max(m, s / 12); } f.push(m); } return f.filter((q) => q > .5).length / f.length; };
    while (best.a > best.da && lati(best.da) < .55) best.da++; while (best.a > best.da && lati(best.a - 1) < .55) best.a--; if (best.a === best.da) return null;
    // Sugli schermi piccoli il bordo del pannello copre la riga sotto l'ultima fila: se i lati ci sono tutti, la fila c'è.
    while (best.f + (best.a + 1) * best.P < H && lati(best.a) > .7) best.a++; while (best.f + (best.da - 1) * best.P > 0 && lati(best.da - 1) > .7) best.da--;
    const P = best.P, y0 = best.f + best.da * P, righe = best.a - best.da; let bx = { s: -1 };
    for (let d = -3; d <= 3; d += .5) { let s = 0; for (let c = 0; c <= p.col; c++) for (let r = 0; r < righe; r++) for (let t = 0; t < 8; t++) { const X = Math.round(p.x0 + d + c * P - .5), Y = Math.round(y0 + (r + .1 + .8 * t / 7) * P); s += passo(X, Y, false) + passo(X + (d % 1 ? 1 : 0), Y, false); } if (s > bx.s) bx = { s, d, n: 1 }; else if (s === bx.s) { bx.d = (bx.d * bx.n + d) / ++bx.n; } }
    const forzaX = bx.s / (2 * 8 * (p.col + 1) * righe);
    if (forzaX < .3) return null;
    // Colonne vere: ci si allarga (o si stringe) finché sopra e sotto le caselle ci sono le righe.
    const x0 = p.x0 + bx.d, colonna = (c) => { let s = 0; for (let r = 0; r <= righe; r++) for (let t = 0; t < 8; t++) { const X = Math.round(x0 + (c + .1 + .8 * t / 7) * P), Y = Math.round(y0 + r * P - .5); if (X < 0 || X >= W) return 0; s += Math.max(passo(X, Y, true), passo(X, Y + 1, true), passo(X, Y - 1, true)); } return s / (8 * (righe + 1)); };
    const fianco = (c) => { let m = 0; for (let d = -2; d <= 2; d++) { let s = 0; for (let r = 0; r < righe; r++) for (let t = 0; t < 8; t++) s += passo(Math.round(x0 + c * P - .5) + d, Math.round(y0 + (r + .1 + .8 * t / 7) * P), false); m = Math.max(m, s / (8 * righe)); } return m; };
    let c0 = 0, c1 = p.col - 1; const via = (c, lato) => { const v = colonna(c); return v < .4 && !(v > .15 && fianco(lato) > .6); }; // tanti oggetti alti = poche righe: se il bordo di fuori c'è, la colonna resta
    while (c0 < c1 && via(c0, c0)) c0++; while (c1 > c0 && via(c1, c1 + 1)) c1--; while (c0 > -8 && colonna(c0 - 1) > TOLL.largo && fianco(c0 - 1) > TOLL.fianco) c0--; while (c1 < 14 && colonna(c1 + 1) > TOLL.largo && fianco(c1 + 2) > TOLL.fianco) c1++;
    return { P, x0: x0 + c0 * P, y0, righe, col: c1 - c0 + 1, sy: best.s / (righe + 1) + .3, sx: forzaX };
  }
  // Blocchi di un pannello: caselle piene unite dove manca la riga. { c, r, nx, ny }
  function blocchi(rgba, W, H, p, soglia = .055) {
    const pieno = new Map(), at = (c, r) => pieno.get(`${c},${r}`), P = p.P;
    for (let r = 0; r < p.righe; r++) for (let c = 0; c < p.col; c++) { const x = p.x0 + c * P, y = p.y0 + r * P; if (y < -P * .1 || y + P > H + P * .1) continue; const m = moto(rgba, W, H, x, y, P); pieno.set(`${c},${r}`, { c, r, m, pieno: m > soglia, x, y }); }
    const out = [], preso = new Set(), aperto = (a, b, giu) => a && b && riga(rgba, W, H, giu ? a.x : b.x, giu ? b.y : a.y, P, giu) < .45;
    for (const q of pieno.values()) {
      if (preso.has(q)) continue;
      // Si parte da ogni casella e si allarga finché manca la riga; una casella quasi vuota (attorno a un disegno stretto) conta lo stesso.
      let nx = 1, ny = 1;
      while (q.c + nx < p.col && nx < 4 && !preso.has(at(q.c + nx, q.r)) && aperto(at(q.c + nx - 1, q.r), at(q.c + nx, q.r), false)) nx++;
      while (ny < 3 && !preso.has(at(q.c, q.r + ny)) && aperto(at(q.c, q.r + ny - 1), at(q.c, q.r + ny), true)) ny++;
      const b = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const z = at(q.c + i, q.r + j); if (z) b.push(z); }
      if (b.length !== nx * ny || !b.some((z) => z.pieno)) { if (q.pieno) { preso.add(q); out.push({ ...q, nx: 1, ny: 1 }); } continue; }
      b.forEach((z) => preso.add(z)); out.push({ c: q.c, r: q.r, x: q.x, y: q.y, nx, ny, m: Math.max(...b.map((z) => z.m)) });
    }
    return out;
  }
  // icone = [{ id, gruppo, w, h, img() }]. I modelli non dipendono dallo schermo, si preparano una volta sola.
  function prepara(icone) {
    return icone.map((i) => ({ id: i.id, gruppo: i.gruppo, img: i.img, w: i.w / CELLA, h: i.h / CELLA, piccolo: M.modello(i.img(), LATO), fini: new Map() })).filter((i) => i.piccolo);
  }
  const fine = (i, ritocco) => { let m = i.fini.get(ritocco); if (!m) i.fini.set(ritocco, m = M.modello(i.img(), FINE * ritocco)); return m; };
  // Chi c'è in un blocco? zona = { x, y, w, h } in pixel, u = pixel di schermo per pixel d'icona. Ritorna i migliori.
  function leggi(rgba, W, H, zona, u, icone, { quanti = zona.svelta ? 4 : 10, ritocchi = [1], margine = 2 } = {}) { // svelta = prima risposta, ricontrollata subito dopo
    const m = 6 * u, cx = zona.x + zona.w / 2, cy = zona.y + zona.h / 2, A = pezzo(rgba, W, H, zona.x - m, zona.y - m, zona.w + 2 * m, zona.h + 2 * m, LATO / u), pr = [];
    for (const i of icone) {
      if (i.w * CELLA * u > zona.w * 1.03 || i.h * CELLA * u > zona.h * 1.03) continue;
      const r = M.affina(A, i.piccolo, (cx - A.x0) * A.fx, (cy - A.y0) * A.fy, margine); if (r.s > .3) pr.push({ i, s: r.s });
    }
    pr.sort((a, b) => b.s - a.s); const B = pezzo(rgba, W, H, zona.x - m, zona.y - m, zona.w + 2 * m, zona.h + 2 * m, FINE / u), out = [];
    for (const { i, s } of pr.slice(0, quanti)) for (const q of ritocchi) { const mod = fine(i, q), r = M.affina(B, mod, (cx - B.x0) * B.fx, (cy - B.y0) * B.fy, 5); out.push({ id: i.id, s: r.s, s0: s, x: B.x0 + r.x / B.fx, y: B.y0 + r.y / B.fy, w: mod.w / B.fx, h: mod.h / B.fy }); }
    return out.sort((a, b) => b.s - a.s);
  }
  // ---------- tutto insieme ----------
  // Pannelli di uno schermo. attese = passi probabili in pixel; se non bastano e tutte = true si provano tutte le grandezze.
  // parte/parti: la ricerca di tutte le grandezze si divide tra i worker; ritorna { ps, f }.
  function griglie(rgba, W, H, attese, tutte, parte = 0, parti = 1, ritaglio = false) {
    const prova = (P, min, giri) => {
      const k = Math.max(1, Math.round(P / 50)), l = lucek(k), b = bordik(k, P), out = [];
      // Prima i pannelli larghi sei caselle; poi, solo se ce n'è almeno uno, eventuali contenitori più stretti (devono essere perfetti).
      const cand = pannelli(l, b, P / k, min).slice(0, 10); let stretti = giri > 4;
      for (let n = 0; ; n++) {
        if (n === cand.length) { if (stretti || !out.length) break; stretti = true; const e = pannelli(l, b, P / k, .93, 3).filter((c) => !out.some((q) => c.x0 + 2.6 * P > q.x0 && c.x0 < q.x0 + (q.col - .4) * q.P)).slice(0, 6); if (!e.length) break; cand.push(...e); }
        const c = cand[n], p = aggancia(rgba, W, H, c, giri); if (!p || p.col < 2 || p.col * p.righe < 4 || (c.col === 3 && (p.sx < .7 || p.sy < .7))) continue;
        if (!out.some((q) => p.x0 < q.x0 + q.col * q.P - P * .4 && p.x0 + p.col * p.P > q.x0 + P * .4 && p.y0 < q.y0 + q.righe * q.P - P * .4 && p.y0 + p.righe * p.P > q.y0 + P * .4)) out.push(p);
      }
      return out;
    };
    const L = new Map(), B = new Map(), lucek = (k) => { if (!L.has(k)) L.set(k, luce(rgba, W, H, k)); return L.get(k); }, bordik = (k, P) => { const t = Math.max(8, Math.round(P / k / 2 / 4) * 4), n = `${k},${t}`; if (!B.has(n)) B.set(n, bordi(lucek(k), t)); return B.get(n); };
    const forza = (ps) => ps.reduce((a, p) => a + p.col * p.righe * (p.sx + p.sy), 0);
    let best = [], f = 0;
    for (const P of attese) { const ps = prova(P, .62, 4), q = forza(ps); if (q > f) { f = q; best = ps; } if (f > 45) return best; } // 45 = almeno una trentina di caselle ben disegnate
    if (!tutte) return best;
    // A metà del passo vero una riga su due manca; al doppio ci sono tutte: a parità vince il passo più piccolo.
    const bonta = (ps) => ps.reduce((a, p) => a + p.col * p.righe * p.P ** 1.5 * (p.sx * p.sy) ** 2, 0); const giro = []; let n = 0; best = []; f = 0;
    for (let P = Math.max(26, H * .032); P < (ritaglio ? Math.min(H * .4, W * .17) : Math.min(H * .13, W * .075)); P *= 1.018) { if (n++ % parti !== parte) continue; const ps = prova(P, .75, 8), q = bonta(ps); if (q > f) { f = q; best = ps; } if (q) giro.push({ f: q, passo: ps[0].P }); }
    best.f = f; best.giro = giro.sort((a, b) => b.f - a.f).slice(0, 4); return best;
  }
  // Equipment e Pouch, a destra della borsa: posizioni in caselle rispetto al suo angolo. k = grandezza del disegno, solo = quali icone.
  const POSTI = [
    { cx: 8.059, cy: .854, w: 3.605, h: 1.733, k: 1, prove: [1, .96, .92, .89], gruppo: 'weapons' }, { cx: 8.059, cy: 2.741, w: 3.605, h: 1.733, k: 1, prove: [1, .96, .92, .89], gruppo: 'weapons' },
    { cx: 7.126, cy: 4.618, w: 1.738, h: 1.738, k: .8525, solo: 'vest' }, { cx: 8.983, cy: 4.618, w: 1.738, h: 1.738, k: .8525, solo: 'backpack' },
    { cx: 6.963, cy: 6.997, w: 1.422, h: 1.975, k: 1.147, solo: 'belt' },
    ...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => ({ cx: 8.38 + a, cy: 6.51 + b, w: 1, h: 1, k: .88 })),
  ];
  function posti(rgba, W, H, p) {
    const P = p.P, riquadro = (q, r) => { const x = p.x0 + (q.cx - q.w / 2) * P, y = p.y0 + (r + q.cy - q.h / 2) * P, w = q.w * P, h = q.h * P; if (x + w > W || y + h > H) return 0; return Math.min(riga(rgba, W, H, x, y, P, true, w), riga(rgba, W, H, x, y + h, P, true, w), riga(rgba, W, H, x, y, P, false, h), riga(rgba, W, H, x + w, y, P, false, h)); };
    if (p.col !== 6) return [];
    for (let r = 0; r < Math.min(4, p.righe); r++) if (POSTI.slice(0, 5).filter((q) => riquadro(q, r) > .4).length >= 3) return POSTI.map((q) => ({ ...q, x: p.x0 + (q.cx - q.w / 2) * P, y: p.y0 + (r + q.cy - q.h / 2) * P, w: q.w * P, h: q.h * P, u: P / CELLA * q.k, slot: true }));
    return [];
  }
  // Zone da leggere: { x, y, w, h, u, nx, ny, pan, slot, solo, gruppo }
  const zone = (rgba, W, H, attese, tutte) => zoneDi(rgba, W, H, griglie(rgba, W, H, attese, tutte));
  // Borsa e cassa occupano la stessa fascia di schermo. Se di una si vedono meno file (foto compresse, tanti oggetti larghi) si prova ad allungarla: qui bastano meno lati.
  function pareggia(rgba, W, H, ps) {
    const L = (X, Y) => { const o = (Y * W + Math.min(W - 1, Math.max(0, X))) * 4; return rgba[o] + rgba[o + 1] + rgba[o + 2]; };
    return ps.map((p) => {
      const { P } = p, m = ps.find((q) => q !== p && q.col === 6 && q.righe >= 8 && q.righe > p.righe && Math.abs(q.P / P - 1) < .01 && Math.abs(Math.abs(q.x0 - p.x0) / P - 6.67) < .3); if (p.col !== 6 || !m) return p;
      const q = Math.max(2, Math.round(P * .03)), su = m.y0 - P * .45, giu = m.y0 + (m.righe + .45) * P;
      const lati = (r) => { const y = p.y0 + r * P; if (y < su || y + P > giu || y < 0 || y + P > H) return 0; let n = 0; for (let c = 0; c <= 6; c++) { let b = 0; for (let d = -2; d <= 2; d++) { const X = Math.round(p.x0 + c * P - .5) + d; let s = 0; for (let t = 0; t < 12; t++) { const Y = Math.round(y + (.1 + .8 * t / 11) * P), v = L(X, Y); if (Math.abs(v - L(X - q, Y)) >= TOLL.riga || Math.abs(v - L(X + q, Y)) >= TOLL.riga) s++; } b = Math.max(b, s / 12); } if (b > .5) n++; } return n / 7; };
      let a = p.righe, da = 0; while (lati(a) > .4) a++; while (lati(da - 1) > .4) da--;
      return a - da === p.righe ? p : { ...p, y0: p.y0 + da * P, righe: a - da };
    });
  }
  // Quante delle righe verticali di un pannello ci sono (0..1). Restano anche mentre la lista scorre, e spariscono appena l'inventario si chiude. Costa poco: si fa a ogni immagine.
  function fili(rgba, W, H, { x0, P, col }, y0, y1) {
    const L = (o) => rgba[o] + rgba[o + 1] + rgba[o + 2], q = Math.max(2, Math.round(P * .03)), q2 = q + Math.max(1, Math.round(P * .02)), N = 72; let s = 0;
    for (let c = 0; c <= col; c++) { let b = 0; for (let d = -1; d <= 1; d++) { const X = Math.round(x0 + c * P - .5) + d; if (X < q2 || X >= W - q2) continue; let n = 0;
      for (let t = 0; t < N; t++) { const o = (Math.min(H - 1, Math.round(y0 + (t + .5) * (y1 - y0) / N)) * W + X) * 4, v = L(o), a = L(o - q * 4), e = L(o + q * 4); if ((Math.abs(v - a) >= TOLL.riga || Math.abs(v - e) >= TOLL.riga) && Math.abs(a - L(o - q2 * 4)) < TOLL.liscio && Math.abs(e - L(o + q2 * 4)) < TOLL.liscio) n++; } b = Math.max(b, n / N); } s += b; }
    return s / (col + 1);
  }
  function zoneDi(rgba, W, H, ps) {
    ps = pareggia(rgba, W, H, ps);
    const out = [];
    ps.forEach((p, pan) => {
      const pp = posti(rgba, W, H, p);
      for (const b of blocchi(rgba, W, H, p)) out.push({ x: b.x, y: b.y, w: b.nx * p.P, h: b.ny * p.P, nx: b.nx, ny: b.ny, u: p.P / CELLA, P: p.P, pan });
      for (const q of pp) if (moto(rgba, W, H, q.x + q.w / 2 - p.P / 2, q.y + q.h / 2 - p.P / 2, p.P) > .03) out.push({ ...q, P: p.P, pan, nx: 1, ny: 1 });
    });
    // I posti di Equipment e Pouch vincono su un'eventuale griglietta trovata nello stesso punto.
    const fissi = out.filter((z) => z.slot), sopra = (z) => fissi.some((q) => z.x < q.x + q.w - z.P * .3 && z.x + z.w > q.x + z.P * .3 && z.y < q.y + q.h - z.P * .3 && z.y + z.h > q.y + z.P * .3);
    return { pannelli: ps, zone: out.filter((z) => z.slot || !sopra(z)), forza: ps.reduce((a, p) => a + p.col * p.righe * p.sx * p.sy, 0) };
  }
  const BUONO = .78, FORSE = .72;
  // Più grande vince a parità di punti: una parte non batte il tutto.
  const peso = (v) => v.s + .03 * Math.min(2, Math.sqrt(v.w * v.h) / (124 * v.z.u));
  function migliore(rgba, W, H, z, icone, opz) {
    const adatte = z.solo ? icone.filter((i) => i.id.startsWith(z.solo)) : z.gruppo ? icone.filter((i) => i.gruppo === z.gruppo) : icone;
    return (z.prove || [1]).flatMap((k) => leggi(rgba, W, H, z, z.u * k, adatte, opz)).map((v) => ({ ...v, z, cella: [z.x, z.y, z.w, z.h] })).sort((a, b) => peso(b) - peso(a))[0] || null;
  }
  const parte = (z, i, j, nx, ny) => ({ ...z, x: z.x + i * z.P, y: z.y + j * z.P, w: nx * z.P, h: ny * z.P, nx, ny });
  // Un disegno molto più piccolo del blocco: forse sono più oggetti attaccati, o un blocco sbagliato.
  const lato = (v, z) => [Math.ceil(v.w / z.P - .04), Math.ceil(v.h / z.P - .04)], largo = (v, z) => { const [x, y] = lato(v, z); return x < z.nx - 1 || y < z.ny - 1; }; // due caselle vuote attorno al disegno: non succede mai
  function accetta(rgba, W, H, z, v, icone) {
    const [mx, my] = lato(v, z);
    if (!z.slot && (mx < z.nx || my < z.ny)) { const t = taglia(rgba, W, H, z, icone); if (t.length > 1 || (t.length && largo(v, z))) return { z, v, ok: t, resto: avanzi(rgba, W, H, z, t) }; if (largo(v, z)) return { z, v, ok: null }; }
    return { z, v, ok: [v] };
  }
  // Impronta di una casella: 14x14 punti a colori. Serve solo a scegliere in fretta quale oggetto già visto controllare.
  const LF = 14;
  function impronta(rgba, W, H, z) {
    const out = new Uint8Array(LF * LF * 3), d = Math.max(1, Math.round(z.P / 40)); let k = 0;
    for (let j = 0; j < LF; j++) for (let i = 0; i < LF; i++) {
      const X = Math.round(z.x + (.05 + .9 * (i + .5) / LF) * z.w), Y = Math.round(z.y + (.05 + .9 * (j + .5) / LF) * z.h); let r = 0, g = 0, b = 0, n = 0;
      for (const [q, t] of [[0, 0], [d, 0], [0, d], [d, d]]) { const x = X + q, y = Y + t; if (x < 0 || y < 0 || x >= W || y >= H) continue; const o = (y * W + x) * 4; r += rgba[o]; g += rgba[o + 1]; b += rgba[o + 2]; n++; }
      if (n) { out[k] = r / n; out[k + 1] = g / n; out[k + 2] = b / n; } k += 3;
    }
    return out;
  }
  // Distanza media tra due impronte; l'angolo in basso a destra non conta, lì c'è il numero della pila.
  function distanza(a, b, basta = 1e9) { let s = 0, n = 0; for (let j = 0; j < LF; j++) { for (let i = 0; i < LF; i++) { if (j > LF * .7 && i > LF * .5) continue; const o = (j * LF + i) * 3; s += Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]); n += 3; } if (s > basta * LF * LF * 3) return 1e9; } return s / n; }
  // A memoria: z.prima = { id, s } è quello che c'era lì l'ultima volta, basta controllare che ci sia ancora.
  function memoria(rgba, W, H, z, icone) {
    const i = icone.find((q) => q.id === z.prima.id), v = i && migliore(rgba, W, H, { ...z, solo: null, gruppo: null }, [i], { ritocchi: z.prima.s < .86 ? [1, .97, 1.03] : [1] });
    return { z, ok: v && v.s >= Math.max(.76, z.prima.s - .04) ? [v] : null };
  }
  // Primo giro: la zona così com'è.
  function primo(rgba, W, H, z, icone) {
    const v = migliore(rgba, W, H, z, icone); return v && v.s >= BUONO ? accetta(rgba, W, H, z, v, icone) : { z, v, ok: null };
  }
  // Per ogni zona, gli oggetti che l'ultima volta la riempivano esattamente. null = lì è cambiato qualcosa: si rilegge da zero.
  function ricorda(z, vecchi) {
    const m = z.P * .12, su = vecchi.filter((v) => !!v.z.slot === !!z.slot && v.cella[0] < z.x + z.w - m && v.cella[0] + v.cella[2] > z.x + m && v.cella[1] < z.y + z.h - m && v.cella[1] + v.cella[3] > z.y + m); if (!su.length) return null;
    const intere = (n) => Math.abs(n - Math.round(n)) < .08; let area = 0; const out = [];
    for (const v of su) {
      const i = (v.cella[0] - z.x) / z.P, j = (v.cella[1] - z.y) / z.P; area += v.cella[2] * v.cella[3];
      if (Math.abs(v.z.P - z.P) > 1 || !intere(i) || !intere(j) || i < -.1 || j < -.1 || v.cella[0] + v.cella[2] > z.x + z.w + m || v.cella[1] + v.cella[3] > z.y + z.h + m) return null;
      out.push({ ...z, x: z.x + Math.round(i) * z.P, y: z.y + Math.round(j) * z.P, w: v.cella[2], h: v.cella[3], nx: v.z.nx, ny: v.z.ny, prima: { id: v.id, s: v.s } });
    }
    return Math.abs(area / (z.w * z.h) - 1) < .05 ? out : null;
  }
  // Tutti i ritagli di un blocco: restano i migliori che non si pestano.
  function taglia(rgba, W, H, z, icone) {
    const pezzi = [], presi = new Set();
    for (let ny = 1; ny <= z.ny; ny++) for (let nx = 1; nx <= z.nx; nx++) if (nx < z.nx || ny < z.ny) for (let j = 0; j + ny <= z.ny; j++) for (let i = 0; i + nx <= z.nx; i++) { const e = migliore(rgba, W, H, parte(z, i, j, nx, ny), icone, { quanti: 6 }); if (e && e.s >= BUONO && !largo(e, e.z)) pezzi.push({ ...e, i, j }); }
    return pezzi.sort((a, b) => peso(b) - peso(a)).filter((e) => { const c = []; for (let j = 0; j < e.z.ny; j++) for (let i = 0; i < e.z.nx; i++) c.push(`${e.i + i},${e.j + j}`); if (c.some((k) => presi.has(k))) return false; c.forEach((k) => presi.add(k)); return true; });
  }
  // Le caselle piene del blocco rimaste fuori dai ritagli: potrebbero essere pezzi di oggetti vicini.
  function avanzi(rgba, W, H, z, t) {
    const out = []; for (let j = 0; j < z.ny; j++) for (let i = 0; i < z.nx; i++) if (!t.some((e) => i >= e.i && i < e.i + e.z.nx && j >= e.j && j < e.j + e.z.ny)) { const q = parte(z, i, j, 1, 1); if (moto(rgba, W, H, q.x, q.y, z.P) > .055) out.push(q); }
    return out;
  }
  // Secondo giro, solo per chi non ha convinto: più icone, grandezze un filo diverse, ritagli.
  function secondo(rgba, W, H, { z, v }, icone) {
    const w = [v, migliore(rgba, W, H, z, icone, { quanti: 40, ritocchi: [1, .97, 1.03] })].filter(Boolean).sort((a, b) => peso(b) - peso(a))[0] || null;
    if (w && w.s >= BUONO) return accetta(rgba, W, H, z, w, icone);
    if (z.nx * z.ny > 1 && !z.slot) { const t = taglia(rgba, W, H, z, icone); if (t.length) return { z, v: w, ok: t, resto: avanzi(rgba, W, H, z, t) }; }
    return { z, v: w, ok: null };
  }
  // Il regista. esegui(nome, lista) fa girare una delle funzioni qui sopra su ogni voce (nei worker, in parallelo).
  async function tutto({ pannelli: ps, zone: zs, sicuri = [] }, esegui, contorno) { // contorno(z) = quanto la zona è chiusa da righe vere
    let r = await esegui('primo', zs); const noti = ps.map(() => 0), conta = () => { noti.fill(0); for (const v of sicuri) noti[v.z.pan]++; for (const e of r) if (e.ok) noti[e.z.pan] += e.ok.length; }; conta();
    // Un pannello senza neanche un oggetto riconosciuto è un pezzo di interfaccia o di sfondo: non ci si perde tempo.
    const da = r.filter((e) => !e.ok && noti[e.z.pan]); if (da.length) { const n = await esegui('secondo', da); r = r.filter((e) => !da.includes(e)).concat(n); conta(); }
    let ok = sicuri.concat(r.flatMap((e) => e.ok || [])); const dubbi = [...r.filter((e) => !e.ok && !e.z.slot && noti[e.z.pan]), ...r.flatMap((e) => (e.resto || []).map((z) => ({ z, v: null })))];
    if (dubbi.length > 0) {
      const occupate = ok.map((v) => ({ pan: v.z.pan, c: v.cella })), libera = (q) => { const p = ps[q.pan], m = q.P * .3; return q.x > p.x0 - m && q.y > p.y0 - m && q.x + q.w < p.x0 + p.col * p.P + m && q.y + q.h < p.y0 + p.righe * p.P + m && !occupate.some(({ pan, c }) => pan === q.pan && c[0] < q.x + q.w - m && c[0] + c[2] > q.x + m && c[1] < q.y + q.h - m && c[1] + c[3] > q.y + m); };
      const liste = dubbi.map(({ z }) => { const l = []; for (let ny = 1; ny <= 3; ny++) for (let nx = 1; nx <= 4; nx++) for (let j = 1 - ny; j <= 0; j++) for (let i = 1 - nx; i <= 0; i++) { const q = parte(z, i, j, nx, ny); if (nx * ny > 1 && libera(q)) l.push(q); } return l; });
      const viste = new Map(); for (const q of liste.flat()) viste.set(`${q.pan}:${Math.round(q.x)},${Math.round(q.y)},${q.nx},${q.ny}`, q);
      const nuovi = (await esegui('primo', [...viste.values()].slice(0, 160))).flatMap((e) => (e.ok && e.ok.length === 1 ? e.ok : [])).sort((a, b) => peso(b) - peso(a));
      for (const v of nuovi) if (libera(v.z)) { ok.push(v); occupate.push({ pan: v.z.pan, c: v.cella }); }
      for (const { z, v } of dubbi) { if (!libera(z)) continue; if (v && v.s >= FORSE) ok.push(v); else if (ok.filter((e) => e.id && !e.z.slot && e.z.pan === z.pan).length >= 3 && contorno(z) > .4) ok.push({ id: null, s: 0, x: z.x + z.P * .04, y: z.y + z.P * .04, w: z.w - z.P * .08, h: z.h - z.P * .08, cella: [z.x, z.y, z.w, z.h], z, quasi: v && [v.id, v.s] }); }
    }
    return ok;
  }
  const contorno = (rgba, W, H, z) => Math.min(riga(rgba, W, H, z.x, z.y, z.P, true, z.w), riga(rgba, W, H, z.x, z.y + z.h, z.P, true, z.w), riga(rgba, W, H, z.x, z.y, z.P, false, z.h), riga(rgba, W, H, z.x + z.w, z.y, z.P, false, z.h));
  // Quanto è credibile una lettura: n = oggetti riconosciuti meno mezzo punto per ogni dubbio; sicura = quasi tutte le caselle piene, e bene.
  function giudizio(r, zone) {
    const si = r.filter((v) => v.id), media = si.reduce((a, v) => a + v.s, 0) / (si.length || 1), piene = zone.filter((z) => !z.slot).length;
    return { n: si.reduce((a, v) => a + v.s, 0) - (r.length - si.length) * .5, sicura: si.length >= 3 && media >= .85 && si.length >= piene * .8 };
  }
  const LAVORI = { memoria, primo, secondo };
  G.Veloce = { molle, riga, moto, CELLA, luce, bordi, pannelli, aggancia, pareggia, fili, blocchi, griglie, zone, prepara, leggi, contorno, giudizio, zoneDi, ricorda, impronta, distanza, LAVORI, tutto };
})(typeof self !== 'undefined' ? self : globalThis);
