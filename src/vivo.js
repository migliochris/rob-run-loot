// Riquadri dal vivo: si guarda di continuo l'immagine della finestra del gioco (come fa Discord quando la condividi) e si dice
// dove vanno i riquadri. A ogni cambiamento una lettura svelta, e intanto i riquadri seguono la lista che scorre; quando tutto sta fermo una lettura completa, che corregge.
const Vivo = (() => {
  const FPS = 60, CAMBIA = 5, CALMA = 250, AVANTI = 38;  // CAMBIA = scarto medio di luce (su 255) per dire che una casella è cambiata
  let giro = 0, flusso = null, st = null, visti = '', ultima = null, disegnati = [];
  const dorme = (n) => new Promise((r) => setTimeout(r, n)), chiave = (t) => `${t.id}@${t.cella.map((n) => Math.round(n / 6)).join()}`;
  const daCapo = () => ({ r: null, camp: null, mappa: null, letta: 0, dura: 0, ferma: 0, vera: '', dubbi: new Set(), lavoro: null, provata: 0, buf: [], k: 0, fili: [], corsa: [], adesso: null });
  const nota = (im) => S.config.misure[`${im.width}x${im.height}`] || null;

  // ---------- immagini ----------
  function tela(W, H) { // due tele a turno: su una si legge, sull'altra arriva l'immagine nuova
    const n = W * H * 4; st.k = st.lavoro ? (st.buf[0] === st.lavoro.im.rgba ? 1 : 0) : st.k ^ 1; let b = st.buf[st.k]; if (!b || b.byteLength !== n) b = st.buf[st.k] = Scanner.memoria(n);
    return { data: new Uint8Array(b), rgba: b, width: W, height: H };
  }
  // Un punto ogni otto: basta per capire se e dove qualcosa è cambiato. A sinistra non ci sono mai caselle.
  function campiona({ data: d, width: W, height: H }) {
    const q = Math.max(3, Math.round(H / 180)), x0 = Math.round(W * .2), w = Math.floor((W - x0) / q), h = Math.floor(H / q), v = new Uint8Array(w * h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const o = ((y * q + (q >> 1)) * W + x0 + x * q + (q >> 1)) * 4; v[i] = (d[o] + 2 * d[o + 1] + d[o + 2]) >> 2; }
    return { v, q, x0, w, h };
  }
  // La fascia di schermo dove scorre la lista di un pannello: nove file, di solito a metà schermo; se no dove sta il pannello più alto.
  function fascia(p, ps, H) {
    const m = ps.filter((q) => q.col === 6 && q.righe >= 9)[0] || p, c = H / 2 - 4.6 * p.P; if (p.righe < 8) return [Math.max(0, p.y0), Math.min(H, p.y0 + p.righe * p.P)];
    const su = Math.abs(m.y0 - c) < p.P * .6 ? c : m.y0; return [Math.max(0, su), Math.min(H, su + 9 * p.P)];
  }
  // Per ogni punto, in quale casella dei pannelli cade (0 = fuori).
  function mappa(c, ps, H) {
    const m = new Uint16Array(c.v.length); let n = 1;
    for (const p of ps) { // anche le file sopra e sotto quelle lette: lì può ricomparire qualcosa
      const r0 = p.col === 6 ? Math.min(0, Math.ceil((H / 2 - 4.7 * p.P - p.y0) / p.P)) : 0, righe = (p.col === 6 ? Math.max(p.righe, Math.floor((H / 2 + 4.6 * p.P - p.y0) / p.P)) : p.righe) - r0;
      for (let y = 0; y < c.h; y++) { const r = Math.floor((y * c.q + c.q / 2 - p.y0) / p.P) - r0; if (r < 0 || r >= righe) continue; for (let x = 0; x < c.w; x++) { const k = Math.floor((c.x0 + x * c.q + c.q / 2 - p.x0) / p.P); if (k >= 0 && k < p.col) m[y * c.w + x] = n + r * p.col + k; } } n += righe * p.col; }
    return { m, n };
  }
  function scarto(a, b, map) { // { dentro: una casella è cambiata, fuori: scarto medio del resto }
    if (!a || a.v.length !== b.v.length) return { dentro: true, fuori: 255 };
    const n = map ? map.n : 1, s = new Float64Array(n), k = new Uint32Array(n); for (let i = 0; i < a.v.length; i++) { const c = map ? map.m[i] : 0; s[c] += Math.abs(a.v[i] - b.v[i]); k[c]++; }
    let dentro = false; for (let i = 1; i < n; i++) if (k[i] && s[i] / k[i] > CAMBIA) { dentro = true; break; }
    return { dentro, fuori: k[0] ? s[0] / k[0] : 0 };
  }

  // ---------- l'inventario c'è ancora? ----------
  // A ogni immagine si guardano le righe verticali tra le colonne: spariscono appena si chiude, senza aspettare una lettura.
  const fili = (im, ps) => ps.map((p) => Veloce.fili(im.data, im.width, im.height, p, ...fascia(p, ps, im.height)));
  const inPannello = (t, p) => { const x = t.cella[0] + t.cella[2] / 2, y = t.cella[1] + t.cella[3] / 2; return x > p.x0 && x < p.x0 + p.col * p.P && y > p.y0 - 5 * p.P && y < p.y0 + (p.righe + 5) * p.P; };
  // Quello che resta di una lettura: null se non c'è più nessun pannello, senza gli oggetti dei pannelli spariti.
  function resta(im, r, base) {
    const ora = fili(im, r.pannelli), via = ora.map((v, i) => v < Math.max(.2, base[i] * .42)); if (!via.some(Boolean)) return r; if (via.every(Boolean)) return null;
    const trovati = r.trovati.filter((t) => !t.cella || !r.pannelli.some((p, i) => via[i] && inPannello(t, p))); return trovati.length === r.trovati.length ? r : { ...r, trovati };
  }
  function chiuso(c) {
    st.r = null; st.camp = c; st.mappa = st.base = st.prof = null; st.corsa = []; st.letta = 0; st.riposo = false; st.vera = '';
    if (st.lavoro) { st.lavoro.nulla = true; if (st.lavoro.intera && !st.lavoro.via) { st.lavoro.via = true; Scanner.ferma(); } } mostra(null);
  }

  // ---------- scorrimento ----------
  // Un profilo per colonna di ogni pannello, riga per riga: confrontando due profili si capisce di quanto è scorsa la lista (meno di 2 ms).
  function profili({ data: d, width: W, height: H }, ps) {
    return ps.map((p) => {
      [y0, y1] = fascia(p, ps, H).map(Math.round), h = y1 - y0, v = new Uint8Array(h * p.col);
      for (let c = 0; c < p.col; c++) { const xs = [.2, .32, .44, .56, .68, .8].map((q) => Math.min(W - 1, Math.round(p.x0 + (c + q) * p.P)) * 4); for (let y = 0; y < h; y++) { const a = (y0 + y) * W * 4; let t = 0; for (const x of xs) t += d[a + x] + 2 * d[a + x + 1] + d[a + x + 2]; v[y * p.col + c] = t / 24; } }
      return { v, y0, h, col: p.col, P: p.P, x0: p.x0 };
    });
  }
  function slitta(a, b) { // di quanti pixel b è spostato in giù rispetto ad a; 0 = fermo, o non si capisce
    if (!a || !b || a.h !== b.h || a.col !== b.col) return 0;
    const { h, col, v: A } = a, B = b.v, somma = (d, passo) => { let s = 0, n = 0; for (let y = Math.max(0, -d); y < Math.min(h, h - d); y += passo) { const i = y * col, j = (y + d) * col; for (let c = 0; c < col; c++) s += Math.abs(A[i + c] - B[j + c]); n += col; } return s / n; };
    const zero = somma(0, 3); if (zero < 3) return 0; const max = Math.round(Math.min(h * .55, a.P * 4)); let d = 0, m = zero;
    for (let k = -max; k <= max; k += 2) { const s = somma(k, 6); if (s < m) { m = s; d = k; } } const da = d; m = 1e9; for (let k = da - 2; k <= da + 2; k++) { const s = somma(k, 2); if (s < m) { m = s; d = k; } }
    return m < zero * .55 && m < 16 ? d : 0;
  }
  // La stessa lettura con i riquadri spostati di quanto è scorso ogni pannello. Chi esce dalla finestrella sparisce.
  function segui(r, da, a, corre = false) {
    if (!da || !a || da.length !== a.length) return r; const d = da.map((p, i) => slitta(p, a[i])); if (corre) { const v = anticipa(d); for (let i = 0; i < d.length; i++) d[i] += v[i]; } if (!d.some(Boolean)) return r;
    return { ...r, trovati: r.trovati.flatMap((t) => { if (!t.cella) return [t]; const x = t.cella[0] + t.cella[2] / 2, y = t.cella[1] + t.cella[3] / 2, i = da.findIndex((p) => x > p.x0 && x < p.x0 + p.col * p.P && y > p.y0 - p.P && y < p.y0 + p.h + p.P); if (i < 0 || !d[i]) return [t]; const c = [t.cella[0], t.cella[1] + d[i], t.cella[2], t.cella[3]]; const su = da[i].y0, giu = su + da[i].h; if (c[1] < su - 4) { c[3] -= su - c[1]; c[1] = su; } if (c[1] + c[3] > giu + 4) c[3] = giu - c[1]; return c[3] < da[i].P * .15 ? [] : [{ ...t, y: t.y + d[i], cella: c }]; }), corre: true };
  }
  // Tra l'immagine del gioco e i riquadri sullo schermo passa un attimo: se la lista corre da almeno due immagini, si va già dove sarà. Al primo scatto e da fermi no.
  function anticipa(d) {
    const t = performance.now(), l = st.corsa; l.push({ t, d: [...d] }); if (l.length > 3) l.shift(); if (l.length < 3 || l.some((x) => x.d.length !== d.length) || t - l[0].t > 160) return d.map(() => 0);
    return d.map((_, i) => { const a = (l[1].d[i] - l[0].d[i]) / Math.max(8, l[1].t - l[0].t), b = (l[2].d[i] - l[1].d[i]) / Math.max(8, l[2].t - l[1].t); return a * b > 0 ? Math.round(Math.sign(b) * Math.min(Math.abs(a) * 1.4, Math.abs(b)) * AVANTI) : 0; });
  }

  // ---------- puntatore ----------
  // Il mouse copre un pezzo di casella e l'oggetto sotto non si legge bene: resta quello che c'era, a meno che la casella sia vuota davvero.
  let mouse = null; api.suMouse((m) => { mouse = m; });
  function vuota({ data: d, width: W, height: H }, [x, y, w, h], m) { // come Veloce.moto, senza contare la zona del puntatore
    let n = 0, a = 0, b = 0; const q = Math.max(1, Math.round(H / 720));
    for (let j = Math.round(y + h * .14); j < y + h * .86; j += q) for (let i = Math.round(x + w * .14); i < x + w * .86; i += q) { if (i < 0 || j < 0 || i >= W || j >= H || (i > m[0] && i < m[2] && j > m[1] && j < m[3])) continue; const o = (j * W + i) * 4, l = (d[o] * .3 + d[o + 1] * .59 + d[o + 2] * .11) / 255; n++; a += l; b += l * l; }
    return n < 40 || Math.sqrt(Math.max(0, b / n - (a / n) ** 2)) < .05;
  }
  function sottoMouse(im, r, prima) {
    if (!r || !mouse) return r; const x = mouse.x * im.width, y = mouse.y * im.height, m = [x - 14, y - 14, x + 38, y + 42], su = ([a, b, w, h], c = m) => a < c[2] && a + w > c[0] && b < c[3] && b + h > c[1];
    const trovati = r.trovati.filter((t) => !t.cella || !su(t.cella) || (t.id && (t.s >= .86 || !vuota(im, t.cella, m)))).map((t) => (!t.certo && t.cella && su(t.cella) && t.s >= .7 ? { ...t, certo: true } : t)), voti = new Map();
    // Se nel frattempo si è scorso, le caselle di prima vanno spostate di altrettanto.
    for (const t of trovati) if (t.certo) for (const v of prima?.trovati || []) if (v.id === t.id && v.cella && t.cella && Math.abs(v.cella[0] - t.cella[0]) < 6) { const k = Math.round((t.cella[1] - v.cella[1]) / 4); voti.set(k, (voti.get(k) || 0) + 1); }
    const [k, n] = [...voti].sort((a, b) => b[1] - a[1])[0] || [0, 0]; if (n < 3 && k) return { ...r, trovati };
    for (const v of prima?.trovati || []) {
      if (!v.certo || !v.cella) continue; const dy = k * 4, c = [v.cella[0], v.cella[1] + dy, v.cella[2], v.cella[3]], dentro = [c[0] + 5, c[1] + 5, c[0] + c[2] - 5, c[1] + c[3] - 5];
      if (su(c) && !trovati.some((t) => t.certo && t.cella && su(t.cella, dentro)) && !vuota(im, c, m)) { for (let i = trovati.length; i--;) if (trovati[i].cella && su(trovati[i].cella, dentro)) trovati.splice(i, 1); trovati.push({ ...v, y: v.y + dy, cella: c }); }
    }
    return { ...r, trovati };
  }

  // ---------- risultati ----------
  // Quello che la lettura svelta non riconosce (di solito sta sotto un riquadro d'aiuto del gioco) non si segna: lo dice quella completa.
  function mostra(r, intera) {
    let box = null;
    if (r) {
      if (intera) st.dubbi = new Set(r.trovati.filter((t) => t.cella && !t.certo).map(chiave));
      const buoni = r.trovati.filter((t) => t.cella && (t.certo || intera || st.dubbi.has(chiave(t))));
      box = giudica({ trovati: buoni }).map((t) => { const [x, y, w, h] = casella(t).map((n) => Math.round(n * 10) / 10); return { x, y, w, h, v: t.v, id: t.id }; });
    }
    // Differenze di un pixel tra una lettura e l'altra non devono far tremare i riquadri.
    if (box) box = box.map((b) => (!r.corre && disegnati.find((o) => o.v === b.v && Math.abs(o.x - b.x) < 2.5 && Math.abs(o.y - b.y) < 2.5 && Math.abs(o.w - b.w) < 3 && Math.abs(o.h - b.h) < 3)) || b).sort((a, b) => a.y - b.y || a.x - b.x); disegnati = box || [];
    const d = box?.length ? { w: r.w, h: r.h, box } : null, f = JSON.stringify(d); if (f !== visti) { visti = f; api.riquadri(d); }
  }
  const firma = (r) => (r ? r.trovati.filter((t) => t.id && t.cella).map(chiave).sort().join('|') : '');
  // Finita una lettura. Intanto la lista può essere scorsa ancora: si mostra già spostata.
  function prendi(l, r) {
    const { im, c, intera } = l; if (l.nulla) return; const base = r ? fili(im, r.pannelli) : []; if (r && st.adesso && st.adesso !== im && st.adesso.width === im.width) r = resta(st.adesso, r, base); // letto quando c'era ancora, e intanto si è chiuso
    r = sottoMouse(im, r, st.r); const buona = !!r?.trovati.some((t) => t.id);
    st.uguale = firma(r) === firma(st.r); st.r = buona ? r : null; st.camp = c; st.mappa = buona ? mappa(c, r.pannelli, im.height) : null; st.letta = performance.now(); st.dura = intera ? st.dura : st.letta - l.t;
    if (buona) ultima = r; if (intera) st.vera = buona ? firma(r) : ''; const prima = l.prof, ora = st.prof; st.base = buona ? profili(im, r.pannelli) : null; st.prof = st.base; st.fili = base; st.corsa = [];
    mostra(buona && !intera ? segui(r, prima, ora) : st.r, intera);
    if (intera && buona) {
      const k = `${im.width}x${im.height}`; if (r.misurata && Math.abs((S.config.misure[k] || 0) / r.scala - 1) > .002) salva({ misure: { ...S.config.misure, [k]: r.scala } });
      if (Casse.viva) Casse.dalVivo(im, r);
    }
  }
  // Le letture girano per conto loro, una alla volta: intanto si continua a guardare.
  function leggiOra(im, c, intera) {
    const s = st, l = s.lavoro = { im, c, intera, prof: s.prof, t: performance.now() }; if (intera) s.provata = l.t;
    l.fine = (intera ? Scanner.scansiona(im, nota(im), null, false) : Scanner.svelta(im, nota(im))).then((r) => { if (s === st) prendi(l, r); }).catch((e) => { if (e.message !== 'fermato') console.warn('lettura', e.message); }).then(() => { s.lavoro = null; });
    return l.fine;
  }

  // ---------- giro ----------
  // Un'immagine nuova: decide se e come leggerla.
  function passo(im) {
    const ora = performance.now(), c = campiona(im), prima = st.prima, l = st.lavoro; st.prima = c; st.adesso = im;
    if (st.r) {
      const q = resta(im, st.r, st.fili); if (!q) return chiuso(c); if (q !== st.r) { st.r = q; mostra(q, false); }
      const d = scarto(st.camp, c, st.mappa), mosso = d.dentro || !!(prima && scarto(prima, c, st.mappa).dentro); if (mosso) st.ferma = ora; st.prof = d.dentro ? profili(im, st.r.pannelli) : st.base;
      if (d.dentro) { const q = segui(st.r, st.base, st.prof, true); if (q !== st.r) mostra(q, false); }
      if (l) { if (l.intera && !l.via && scarto(l.c, c, st.mappa).dentro) { l.via = true; Scanner.ferma(); } return; }
      // Se le ultime letture non hanno cambiato niente (lo sfondo che si muove, il mouse che passa) si rallenta.
      if (d.dentro ? ora - st.letta > (st.uguale ? Math.max(120, st.dura * 3) : 0) : d.fuori > CAMBIA && ora - st.letta > Math.max(400, st.dura * 5)) return void leggiOra(im, c, false);
      if (firma(st.r) !== st.vera && ora - st.ferma > CALMA) leggiOra(im, c, true);
      return;
    }
    // Inventario chiuso: ogni tanto si guarda se è comparso.
    st.prof = null; if (l) { if (l.intera && !l.via && scarto(l.c, c).fuori > 14) { l.via = true; Scanner.ferma(); } return; }
    const fermo = !!prima && scarto(prima, c).fuori < 2.5, nuova = fermo && !st.riposo; // appena tutto si ferma si riprova una volta: magari si stava ancora aprendo
    if ((nuova || scarto(st.camp, c).fuori > 1.5) && ora - st.letta > Math.max(180, st.dura * 4)) { st.riposo = fermo; st.ferma = ora; return void leggiOra(im, c, false); }
    if (fermo && ora - st.provata > (nota(im) ? 4000 : 1500) && scarto(st.cercata, c).fuori > 1.5) { st.cercata = c; leggiOra(im, c, true); } // disposizione mai vista
  }
  async function guarda(id) {
    const mio = ++giro; chiudi(); st ||= daCapo(); Scanner.daCapo();
    try {
      const f = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: `window:${id}:0`, maxFrameRate: FPS, maxWidth: 7680, maxHeight: 4320 } } });
      if (mio !== giro) { f.getTracks().forEach((t) => t.stop()); return; } flusso = f;
      const l = new MediaStreamTrackProcessor({ track: f.getVideoTracks()[0], maxBufferSize: 1 }).readable.getReader(); let attesa = null, im = null;
      while (mio === giro) {
        attesa ||= l.read(); const q = await Promise.race([attesa, dorme(200)]); if (mio !== giro) { attesa.then((x) => x.value?.close(), () => {}); break; }
        if (!pronto) { if (q) { attesa = null; q.value?.close(); } continue; }
        if (q) {
          attesa = null; if (q.done) throw new Error('fine'); const v = q.value, { width: W, height: H } = v.visibleRect;
          if (!st.r && !st.lavoro && performance.now() - st.letta < 170) { v.close(); continue; } // chiuso: non serve nemmeno copiarla
          im = tela(W, H); try { await v.copyTo(im.data, { format: 'RGBA' }); } finally { v.close(); }
          if (mio !== giro) break;
        } else if (!im) continue;
        passo(im);
      }
    } catch (e) { if (mio === giro && e.message !== 'fermato') { console.warn('ripresa', e.message); api.vivoCaduto(e.name === 'NotAllowedError' || e.name === 'NotReadableError' ? 'no' : ''); } }
  }
  function chiudi() { flusso?.getTracks().forEach((t) => t.stop()); flusso = null; }
  function basta() { giro++; chiudi(); if (st?.lavoro) Scanner.ferma(); st = null; mostra(null); }
  // La prima foto si fa mentre il tasto è ancora giù (i riquadri non ci sono ancora): così quando si lascia è già letta.
  async function anticipo({ px, w, h }) {
    basta(); const s = st = daCapo(); if (!pronto) return; const im = tela(w, h), da = new Uint32Array(px.buffer, px.byteOffset, px.length / 4), a = new Uint32Array(im.rgba);
    for (let i = 0; i < da.length; i++) { const v = da[i]; a[i] = 0xff000000 | (v & 0xff00) | ((v & 0xff) << 16) | ((v >>> 16) & 0xff); }
    await leggiOra(im, campiona(im), false); if (s === st) st.ferma = performance.now();
  }
  let coda = Promise.resolve();
  api.suVivo((m) => { if (m.px) coda = anticipo(m); else if (m.fonte) { const n = ++giro; coda.then(() => { if (n === giro) guarda(m.fonte); }); } else basta(); });
  // Cambiate le regole: i riquadri si ricolorano senza rileggere.
  return { get ultima() { return ultima; }, ridai: () => { if (st?.r) mostra(st.r, false); }, prova: { get st() { return st; }, scarto, campiona, mappa, profili, slitta } };
})();
