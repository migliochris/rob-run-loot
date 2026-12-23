// Motore di riconoscimento: cerca le icone degli oggetti dentro lo screenshot, a qualunque risoluzione.
// Confronto normalizzato con maschera (lo sfondo colorato della cella non conta) in due passaggi:
//  1. grezzo su immagine piccola, tutte le posizioni insieme con la FFT;
//  2. fine su immagine più grande, solo attorno ai candidati.
// Funzioni pure su array: niente DOM, si usa nei worker (lavoro.js) e nelle prove.
/* eslint-disable no-bitwise */
(function (G) {
  const LATO_GREZZO = 0.115; // scala delle icone nel passaggio grezzo (cella da 124 px -> 14 px)
  const LATO_FINE = 0.40;    // nel passaggio fine (124 px -> 50 px)

  // ---------- ridimensionamento a media d'area; img = {w,h,n,d: Float32Array n canali intrecciati} ----------
  function pesi(da, a) {
    const k = da / a, out = new Array(a);
    for (let i = 0; i < a; i++) {
      let lo = i * k, hi = (i + 1) * k;
      if (k < 1) { const c = (lo + hi) / 2; lo = c - .5; hi = c + .5; } // ingrandendo: bilineare
      const p = Math.max(0, Math.floor(lo)), q = Math.min(da - 1, Math.ceil(hi) - 1), w = [];
      let s = 0;
      for (let j = p; j <= q; j++) { const v = Math.min(hi, j + 1) - Math.max(lo, j); w.push(v); s += v; }
      out[i] = { p, w: w.map((v) => v / s) };
    }
    return out;
  }
  function ridimensiona(img, w, h) {
    const { n } = img, px = pesi(img.w, w), py = pesi(img.h, h);
    const t = new Float32Array(w * img.h * n), d = new Float32Array(w * h * n);
    for (let y = 0; y < img.h; y++) for (let x = 0; x < w; x++) {
      const { p, w: pw } = px[x], o = (y * w + x) * n;
      for (let j = 0; j < pw.length; j++) { const s = (y * img.w + p + j) * n, v = pw[j]; for (let c = 0; c < n; c++) t[o + c] += img.d[s + c] * v; }
    }
    for (let y = 0; y < h; y++) {
      const { p, w: pw } = py[y];
      for (let j = 0; j < pw.length; j++) { const v = pw[j], s = (p + j) * w * n, o = y * w * n; for (let x = 0; x < w * n; x++) d[o + x] += t[s + x] * v; }
    }
    return { w, h, n, d };
  }
  // RGBA 0..255 -> 3 canali 0..1 (schermo) oppure 4 canali premoltiplicati (icona)
  function daSchermo(rgba, w, h) {
    const d = new Float32Array(w * h * 3);
    for (let i = 0, j = 0; j < d.length; i += 4) { d[j++] = rgba[i] / 255; d[j++] = rgba[i + 1] / 255; d[j++] = rgba[i + 2] / 255; }
    return { w, h, n: 3, d };
  }
  function daIcona(rgba, w, h) {
    const d = new Float32Array(w * h * 4);
    for (let i = 0; i < d.length; i += 4) { const a = rgba[i + 3] / 255; d[i] = rgba[i] / 255 * a; d[i + 1] = rgba[i + 1] / 255 * a; d[i + 2] = rgba[i + 2] / 255 * a; d[i + 3] = a; }
    return { w, h, n: 4, d };
  }

  // Modello pronto al confronto: colore meno la media, pesato dalla maschera.
  function modello(ico, scala) {
    const w = Math.max(3, Math.round(ico.w * scala)), h = Math.max(3, Math.round(ico.h * scala));
    const r = ridimensiona(ico, w, h), k = w * h;
    const m = new Float32Array(k), t = new Float32Array(k * 3), media = [0, 0, 0];
    let n = 0, en = 0;
    for (let i = 0; i < k; i++) {
      const a = r.d[i * 4 + 3], v = a < .5 ? 0 : a * a; // i bordi trasparenti pesano poco: lì si vede la cella
      m[i] = v; n += v;
      if (v) for (let c = 0; c < 3; c++) { t[i * 3 + c] = r.d[i * 4 + c] / a; media[c] += v * t[i * 3 + c]; }
    }
    if (n < 4) return null;
    for (let c = 0; c < 3; c++) media[c] /= n;
    for (let i = 0; i < k; i++) for (let c = 0; c < 3; c++) { const v = m[i] ? t[i * 3 + c] - media[c] : 0; en += m[i] * v * v; t[i * 3 + c] = v * m[i]; }
    return { w, h, m, t, n, en, media };
  }

  // ---------- FFT 2D (radice 2, parte reale e immaginaria separate) ----------
  function creaFFT(W, H) {
    const giri = (N) => {
      const c = new Float32Array(N / 2), s = new Float32Array(N / 2), r = new Uint32Array(N), b = Math.log2(N);
      for (let i = 0; i < N / 2; i++) { c[i] = Math.cos(2 * Math.PI * i / N); s[i] = -Math.sin(2 * Math.PI * i / N); }
      for (let i = 0; i < N; i++) { let v = 0; for (let j = 0; j < b; j++) if (i >> j & 1) v |= 1 << (b - 1 - j); r[i] = v; }
      return { c, s, r };
    };
    const gx = giri(W), gy = giri(H);
    function riga(re, im, o, segno) {
      const { c, s, r } = gx;
      for (let i = 0; i < W; i++) { const j = r[i]; if (j > i) { let t = re[o + i]; re[o + i] = re[o + j]; re[o + j] = t; t = im[o + i]; im[o + i] = im[o + j]; im[o + j] = t; } }
      for (let L = 1, passo = W / 2; L < W; L <<= 1, passo >>= 1) {
        for (let k = 0; k < L; k++) {
          const wr = c[k * passo], wi = segno * s[k * passo];
          for (let i = o + k, f = o + W; i < f; i += L * 2) {
            const j = i + L, xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
            re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
          }
        }
      }
    }
    const app = new Float32Array(W);
    function colonne(re, im, segno) { // tutte insieme, riga contro riga: molto più gentile con la cache
      const { c, s, r } = gy;
      for (let i = 0; i < H; i++) { const j = r[i]; if (j > i) for (const a of [re, im]) { app.set(a.subarray(i * W, i * W + W)); a.copyWithin(i * W, j * W, j * W + W); a.set(app, j * W); } }
      for (let L = 1, passo = H / 2; L < H; L <<= 1, passo >>= 1) for (let k = 0; k < L; k++) {
        const wr = c[k * passo], wi = segno * s[k * passo];
        for (let i = k; i < H; i += L * 2) {
          let a = i * W, b = (i + L) * W;
          for (const f = a + W; a < f; a++, b++) {
            const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
            re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          }
        }
      }
    }
    return {
      W, H,
      avanti(re, im, righe = H) { for (let y = 0; y < righe; y++) riga(re, im, y * W, 1); colonne(re, im, 1); },
      indietro(re, im, righe = H) { colonne(re, im, -1); for (let y = 0; y < righe; y++) riga(re, im, y * W, -1); },
    };
  }

  const pot2 = (n) => { let p = 1; while (p < n) p <<= 1; return p; };

  // Prepara lo screenshot per il passaggio grezzo a una certa scala delle icone.
  function preparaGrezzo(schermo, scala) {
    // Se per un pelo si sfora la potenza di 2 si rimpicciolisce un filo: la FFT costa la metà.
    let k = LATO_GREZZO / scala;
    for (const L of [schermo.w, schermo.h]) { const p = pot2(L * k) / 2; if (L * k > p && L * k < p * 1.09) k = Math.min(k, p / L); }
    const w = Math.round(schermo.w * k), h = Math.round(schermo.h * k);
    const r = ridimensiona(schermo, w, h), W = pot2(w), H = pot2(h), f = creaFFT(W, H), N = W * H;
    let m = 0; for (let i = 0; i < r.d.length; i++) m += r.d[i]; m /= r.d.length;
    const a = [new Float32Array(N), new Float32Array(N)], b = [new Float32Array(N), new Float32Array(N)];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 3, o = y * W + x, R = r.d[s] - m, V = r.d[s + 1] - m, B = r.d[s + 2] - m;
      a[0][o] = R; a[1][o] = V; b[0][o] = B; b[1][o] = R * R + V * V + B * B;
    }
    f.avanti(a[0], a[1], h); f.avanti(b[0], b[1], h);
    return { w, h, k, lato: k * scala, f, a, b, tmp: Array.from({ length: 10 }, () => new Float32Array(N)) };
  }

  // Mappa dei punteggi di un'icona su tutto lo schermo; ritorna i picchi [x, y, punteggio] in coordinate grezze.
  function cercaGrezzo(g, mod, soglia, massimo) {
    const { f, w, h } = g, { W, H } = f, N = W * H, [ar, ai, br, bi, pr, pi, qr, qi, sr, si] = g.tmp;
    ar.fill(0); ai.fill(0); br.fill(0); bi.fill(0);
    for (let y = 0; y < mod.h; y++) for (let x = 0; x < mod.w; x++) { const s = y * mod.w + x, o = y * W + x; ar[o] = mod.t[s * 3]; ai[o] = mod.t[s * 3 + 1]; br[o] = mod.t[s * 3 + 2]; bi[o] = mod.m[s]; }
    f.avanti(ar, ai, mod.h); f.avanti(br, bi, mod.h);
    const [Ar, Ai] = g.a, [Br, Bi] = g.b;
    for (let y = 0; y < H; y++) {
      const ny = ((H - y) & (H - 1)) * W;
      for (let x = 0; x < W; x++) {
        const i = y * W + x, j = ny + ((W - x) & (W - 1));
        // Due segnali reali per trasformata: si separano con la simmetria. (fattore 1/2 rimandato alla fine)
        const Rr = Ar[i] + Ar[j], Ri = Ai[i] - Ai[j], Vr = Ai[i] + Ai[j], Vi = Ar[j] - Ar[i];
        const Lr = Br[i] + Br[j], Li = Bi[i] - Bi[j], Er = Bi[i] + Bi[j], Ei = Br[j] - Br[i];
        const tr = ar[i] + ar[j], ti = ai[i] - ai[j], ur = ai[i] + ai[j], ui = ar[j] - ar[i];
        const vr = br[i] + br[j], vi = bi[i] - bi[j], mr = bi[i] + bi[j], mi = br[j] - br[i];
        // correlazione = schermo * coniugato(modello)
        const nr = Rr * tr + Ri * ti + Vr * ur + Vi * ui + Lr * vr + Li * vi, ni = Ri * tr - Rr * ti + Vi * ur - Vr * ui + Li * vr - Lr * vi;
        const er = Er * mr + Ei * mi, ei = Ei * mr - Er * mi;
        const r1 = Rr * mr + Ri * mi, i1 = Ri * mr - Rr * mi, r2 = Vr * mr + Vi * mi, i2 = Vi * mr - Vr * mi, r3 = Lr * mr + Li * mi, i3 = Li * mr - Lr * mi;
        pr[i] = nr - ei; pi[i] = ni + er; qr[i] = r1 - i2; qi[i] = i1 + r2; sr[i] = r3; si[i] = i3;
      }
    }
    const righe = h - mod.h + 1, col = w - mod.w + 1;
    if (righe < 3 || col < 3) return [];
    f.indietro(pr, pi, righe); f.indietro(qr, qi, righe); f.indietro(sr, si, righe);
    const z = 1 / (4 * N), minVar = .0012 * mod.n;
    for (let y = 0; y < righe; y++) for (let x = 0; x < col; x++) {
      const i = y * W + x, a = qr[i] * z, b = qi[i] * z, c = sr[i] * z, v = pi[i] * z - (a * a + b * b + c * c) / mod.n;
      pr[i] = v > minVar ? pr[i] * z / Math.sqrt(v * mod.en) : 0;
    }
    const picchi = [];
    for (let y = 0; y < righe; y++) for (let x = 0; x < col; x++) {
      const i = y * W + x, v = pr[i];
      if (v < soglia) continue;
      if ((x && pr[i - 1] > v) || (x < col - 1 && pr[i + 1] >= v) || (y && pr[i - W] > v) || (y < righe - 1 && pr[i + W] >= v)) continue;
      picchi.push([x, y, v]);
    }
    picchi.sort((p, q) => q[2] - p[2]);
    return picchi.slice(0, massimo);
  }

  // Punteggio fine: prova gli spostamenti attorno a (x, y) sull'immagine grande.
  function confronta(img, mod, x, y) {
    if (x < 0 || y < 0 || x + mod.w > img.w || y + mod.h > img.h) return 0;
    let num = 0, s2 = 0, a = 0, b = 0, c = 0;
    for (let j = 0; j < mod.h; j++) {
      let o = ((y + j) * img.w + x) * 3, k = j * mod.w, q = k * 3;
      for (let i = 0; i < mod.w; i++, o += 3, k++, q += 3) {
        const m = mod.m[k]; if (!m) continue;
        const R = img.d[o], V = img.d[o + 1], B = img.d[o + 2];
        num += R * mod.t[q] + V * mod.t[q + 1] + B * mod.t[q + 2];
        s2 += m * (R * R + V * V + B * B); a += m * R; b += m * V; c += m * B;
      }
    }
    const v = s2 - (a * a + b * b + c * c) / mod.n;
    if (v < .0012 * mod.n) return 0;
    // Il colore medio deve tornare: due bottiglie uguali ma di colore diverso non sono lo stesso oggetto.
    const dc = (Math.abs(a / mod.n - mod.media[0]) + Math.abs(b / mod.n - mod.media[1]) + Math.abs(c / mod.n - mod.media[2])) / 3;
    return num / Math.sqrt(v * mod.en) - Math.max(0, dc - .06) * .6;
  }
  function affina(img, mod, cx, cy, raggio) {
    let mx = Math.round(cx - mod.w / 2), my = Math.round(cy - mod.h / 2), best = -1;
    const x0 = mx, y0 = my, passo = raggio > 2 ? 2 : 1;
    for (let dy = -raggio; dy <= raggio; dy += passo) for (let dx = -raggio; dx <= raggio; dx += passo) { const s = confronta(img, mod, x0 + dx, y0 + dy); if (s > best) { best = s; mx = x0 + dx; my = y0 + dy; } }
    if (passo > 1) { const x1 = mx, y1 = my; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) { const s = confronta(img, mod, x1 + dx, y1 + dy); if (s > best) { best = s; mx = x1 + dx; my = y1 + dy; } } }
    return { s: best, x: mx, y: my };
  }

  // Toglie i doppioni: tiene i migliori, scarta chi si sovrappone. voci = {x,y,w,h,s,...}
  function senzaDoppioni(voci) {
    const ok = [];
    for (const v of [...voci].sort((a, b) => b.peso - a.peso)) {
      let libero = true;
      for (const o of ok) {
        const ix = Math.min(v.x + v.w, o.x + o.w) - Math.max(v.x, o.x), iy = Math.min(v.y + v.h, o.y + o.h) - Math.max(v.y, o.y);
        if (ix > 0 && iy > 0 && ix * iy > .25 * Math.min(v.w * v.h, o.w * o.h)) { libero = false; break; }
      }
      if (libero) ok.push(v);
    }
    return ok;
  }

  G.Motore = { LATO_GREZZO, LATO_FINE, ridimensiona, daSchermo, daIcona, modello, preparaGrezzo, cercaGrezzo, affina, senzaDoppioni };
})(typeof self !== 'undefined' ? self : globalThis);
