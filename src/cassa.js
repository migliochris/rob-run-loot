// Una cassa intera da più foto. La barra di scorrimento dice a che altezza è ogni foto, così gli oggetti finiscono
// ognuno alla sua riga vera e non si contano due volte. Qui ci sono solo conti: niente pagina, niente file.
(function (G) {
  const CELLA = 151.2, COL = 6;
  const ordina = (a, b) => a.r - b.r || a.c - b.c;

  // Il cursore della barra: una striscia chiara e grigia alta almeno mezza casella, subito a destra della griglia.
  function barra(d, W, H, x, y0, y1, P) {
    const L = (X, Y) => { const o = (Y * W + X) * 4; return (d[o] + d[o + 1] + d[o + 2]) / 3; }, lato = Math.max(3, Math.round(P * .075)); let best = null;
    for (let X = Math.round(x - P * .02); X <= x + P * .2; X++) {
      if (X - lato < 0 || X + lato >= W) continue; let da = -1, buchi = 0, ultimo = -1;
      for (let Y = Math.max(0, Math.round(y0 - P * .1)), fine = Math.min(H - 1, Math.round(y1 + P * .1)); Y <= fine + 1; Y++) {
        const v = Y <= fine ? L(X, Y) : 0, o = (Math.min(Y, H - 1) * W + X) * 4, grigio = Math.max(d[o], d[o + 1], d[o + 2]) - Math.min(d[o], d[o + 1], d[o + 2]) < 34;
        if (Y <= fine && grigio && v > 96 && v - L(X - lato, Y) > 26 && v - L(X + lato, Y) > 26) { if (da < 0) da = Y; ultimo = Y; buchi = 0; }
        else if (da >= 0 && (++buchi > P * .04 || Y > fine)) { if (ultimo - da > P * .5 && (!best || ultimo - da > best.b - best.a)) best = { a: da, b: ultimo, x: X }; da = -1; buchi = 0; }
      }
    }
    return best;
  }
  // Schede in cima (TRUNK / CARGO dei veicoli): quella scelta è verde lime. Con le schede la griglia ha una fila in meno.
  function schede(d, W, H, x0, y, P) {
    let n = 0, t = 0; for (let X = Math.round(x0 + P * .1); X < x0 + P * 5.9; X += 2) { const o = (Math.round(y) * W + Math.min(W - 1, X)) * 4; t++; if (d[o] > 130 && d[o + 1] > 180 && d[o + 2] < 90 && d[o + 1] - d[o + 2] > 110) n++; }
    return n / t > .12;
  }

  // Da una foto già letta (trovati, scala) a quello che serve: oggetti con colonna, riga e quantità. null = nessuna cassa e nessuna borsa.
  function foto({ data, width: W, height: H }, r, info = () => ({})) {
    const N = G.Numeri, P = r.scala * CELLA, con = r.trovati.filter((t) => t.cella && t.cella[2] > P * .8 && t.cella[3] > P * .8); if (!con.length || !P) return null;
    // Il contenitore sta 17,28 caselle prima del bordo destro, la borsa 10,6. Nelle immagini ritagliate si parte dal primo oggetto a sinistra.
    const colonna = (x0) => con.filter((t) => { const c = (t.cella[0] - x0) / P; return c > -.3 && c + t.cella[2] / P < COL + .3 && Math.abs(c - Math.round(c)) < .2; });
    let x0 = W - 17.28 * P, miei = colonna(x0), borsa = false, intera = true;
    if (!miei.length) { x0 = W - 10.6 * P; miei = colonna(x0); borsa = miei.length > 0; }
    const alto = H / P > 11 && H / P < 21;
    if (!miei.length || !alto) { x0 = Math.min(...con.map((t) => t.cella[0])); miei = colonna(x0); intera = false; borsa = false; }
    if (!miei.length) return null;
    const mediana = (v) => v.sort((a, b) => a - b)[v.length >> 1]; x0 += mediana(miei.map((t) => { const c = (t.cella[0] - x0) / P; return (c - Math.round(c)) * P; }));

    let file = 9, y0 = H / 2 - 4.6 * P, righe = null, su = null, valore = null;
    if (intera) {
      if (schede(data, W, H, x0, H / 2 - 4.25 * P, P)) { file = 8; y0 += P; }
      const b = barra(data, W, H, x0 + COL * P, y0, y0 + file * P, P);
      if (b) { const T = (file - .05) * P, lungo = b.b - b.a + 1 + P * .047; righe = Math.max(file, Math.round(file * T / lungo)); su = righe === file ? 0 : Math.max(0, Math.min(righe - file, (b.a - P * .023 - y0 - P * .035) / T * righe)); }
      valore = N.valore(data, W, H, x0 + COL * P, H / 2 - 4.945 * P, P)?.n ?? null;
    } else { y0 = Math.min(...miei.map((t) => t.cella[1])); file = Math.max(1, Math.round((Math.max(...miei.map((t) => t.cella[1] + t.cella[3])) - y0) / P)); }
    if (borsa || (intera && su == null)) { su = 0; righe = file; }
    // Le caselle dicono la frazione esatta di riga, la barra quale riga è.
    const posto = (t) => (t.cella[1] - y0) / P, f = mediana(miei.map((t) => { const q = posto(t); return Math.round(q) - q; })), base = su == null ? f : Math.round(su - f) + f;
    const prima = Math.ceil(base - .15), ultima = Math.floor(base + file + .15) - 1;
    const oggetti = miei.map((t) => {
      const i = info(t.id) || {}, w = Math.max(1, Math.round(t.cella[2] / P)), h = Math.max(1, Math.round(t.cella[3] / P)), o = { id: t.id || null, certo: !!t.certo, c: Math.round((t.cella[0] - x0) / P), r: Math.round(posto(t) + base), w, h, q: 1 };
      if (/^cash/.test(t.id || '')) o.soldi = N.soldi(data, W, H, t.cella, P)?.n || 0;
      else if (!i.arma) o.q = N.quantita(data, W, H, t.cella, P)?.n || 1;
      return o;
    }).filter((o) => o.c >= 0 && o.c + o.w <= COL && o.r >= 0 && (o.certo || (o.r >= prima && o.r + o.h - 1 <= ultima))).sort(ordina);
    return { righe: su == null ? null : righe, sicura: su != null, prima: Math.max(0, prima), ultima, valore, borsa, oggetti, x0, y0, P, base };
  }

  const chi = (o) => `${o.id}@${o.c},${o.r}`, dentro = (o, a, b) => o.r >= a && o.r + o.h - 1 <= b;
  const tocca = (a, b) => a.c < b.c + b.w && b.c < a.c + a.w && a.r < b.r + b.h && b.r < a.r + a.h;
  const nuova = (id, nome) => ({ id, nome, creata: +id || Date.now(), quando: +id || Date.now(), righe: null, valore: null, viste: [], foto: 0, oggetti: [] });

  // Foto senza barra (ritagliata): si cerca di quante righe va spostata perché gli oggetti in comune combacino.
  function accosta(cassa, f) {
    const voti = new Map(); for (const a of cassa.oggetti) for (const b of f.oggetti) if (a.id && a.id === b.id && a.c === b.c && a.w === b.w && a.h === b.h) voti.set(a.r - b.r, (voti.get(a.r - b.r) || 0) + 1);
    const v = [...voti].sort((a, b) => b[1] - a[1]); if (!v.length || v[0][1] < Math.min(3, f.oggetti.length) || (v[1] && v[1][1] >= v[0][1])) return null;
    const d = v[0][0]; return { ...f, prima: f.prima + d, ultima: f.ultima + d, oggetti: f.oggetti.map((o) => ({ ...o, r: o.r + d })) };
  }
  // Aggiunge una foto alla cassa. Ritorna { esito: 'ok' | 'uguale' | 'diversa' | 'dove', nuovi }: con 'diversa' e 'dove' la cassa non si tocca.
  function unisci(cassa, f) {
    if (cassa.foto && !f.sicura) { f = accosta(cassa, f); if (!f) return { esito: 'dove', nuovi: 0 }; }
    const viste = new Set(cassa.viste), comuni = []; for (let r = f.prima; r <= f.ultima; r++) if (viste.has(r)) comuni.push(r);
    if (cassa.foto) {
      if (cassa.righe && f.righe && f.sicura && cassa.righe !== f.righe) return { esito: 'diversa', nuovi: 0 };
      if (comuni.length) {
        const a = comuni[0], b = comuni[comuni.length - 1], A = cassa.oggetti.filter((o) => dentro(o, a, b)), B = f.oggetti.filter((o) => dentro(o, a, b)), ha = new Set(A.filter((o) => !o.mano).map(chi)), uguali = B.filter((o) => ha.has(chi(o))).length + A.filter((o) => o.mano).length, tot = Math.max(A.length, B.length);
        if (tot > 1 && uguali / tot < .66) return { esito: 'diversa', nuovi: 0 };
      } else if (cassa.valore != null && f.valore != null && cassa.valore !== f.valore) return { esito: 'diversa', nuovi: 0 };
    }
    const prima = new Set(cassa.oggetti.map(chi)), restano = cassa.oggetti.filter((o) => o.mano || !dentro(o, f.prima, f.ultima)), entrano = [];
    for (const o of f.oggetti) {
      const sotto = restano.filter((x) => tocca(x, o)); if (sotto.some((x) => x.mano || (x.certo && !o.certo))) continue;
      for (const x of sotto) restano.splice(restano.indexOf(x), 1); entrano.push(o);
    }
    for (let r = f.prima; r <= f.ultima; r++) viste.add(r);
    const nuovi = entrano.filter((o) => !prima.has(chi(o))).length, righeNuove = viste.size - cassa.viste.length;
    Object.assign(cassa, { oggetti: [...restano, ...entrano].sort(ordina), viste: [...viste].sort((a, b) => a - b), righe: f.righe || cassa.righe, valore: f.valore ?? cassa.valore, foto: cassa.foto + 1, quando: Date.now(), borsa: f.borsa || undefined });
    return { esito: nuovi || righeNuove ? 'ok' : 'uguale', nuovi };
  }
  // Pezzi di cassa non ancora fotografati: [[da, a], ...] in righe.
  function buchi(cassa) {
    const out = [], v = new Set(cassa.viste); for (let r = 0; r < (cassa.righe || 0); r++) if (!v.has(r)) { const u = out[out.length - 1]; if (u && u[1] === r - 1) u[1] = r; else out.push([r, r]); }
    return out;
  }

  // ---------- conti ----------
  function somma(casse) {
    const pezzi = new Map(); let soldi = 0, dubbi = 0, n = 0;
    for (const c of casse) for (const o of c.oggetti) { if (!o.id || !o.certo) { dubbi++; continue; } if (o.soldi != null) { soldi += o.soldi; continue; } pezzi.set(o.id, (pezzi.get(o.id) || 0) + o.q); n += o.q; }
    return { pezzi, soldi, dubbi, n };
  }
  // Quante collection si possono fare insieme. Alcune usano gli stessi pezzi: in quel caso si sceglie la combinazione che vale di più.
  function pronte(pezzi, collection) {
    const resto = new Map(pezzi), fatte = new Map(), quante = (c) => Math.min(...c.pezzi.map((p) => Math.floor((resto.get(p.id) || 0) / p.q))), usa = (c, n) => c.pezzi.forEach((p) => resto.set(p.id, (resto.get(p.id) || 0) - p.q * n));
    const gruppi = []; for (const c of collection) { const con = gruppi.filter((g) => g.some((x) => x.pezzi.some((p) => c.pezzi.some((q) => q.id === p.id)))); for (const g of con) gruppi.splice(gruppi.indexOf(g), 1); gruppi.push([...con.flat(), c]); }
    for (const g of gruppi) {
      let best = { v: -1, n: [] }; const prova = (i, v, n) => { if (i === g.length) { if (v > best.v) best = { v, n: [...n] }; return; } for (let k = quante(g[i]); k >= 0; k--) { usa(g[i], k); n.push(k); prova(i + 1, v + k * g[i].premio, n); n.pop(); usa(g[i], -k); } };
      const possibili = g.filter((c) => quante(c) > 0); if (possibili.length > 4) possibili.sort((a, b) => b.premio - a.premio).forEach((c) => { const k = quante(c); usa(c, k); fatte.set(c.id, k); });
      else { g.splice(0, g.length, ...possibili); prova(0, 0, []); g.forEach((c, i) => { usa(c, best.n[i]); if (best.n[i]) fatte.set(c.id, best.n[i]); }); }
    }
    return { fatte, resto };
  }
  // Tutto quello che la scheda mostra: collection pronte, valore, e le altre dalla più vicina alla più lontana (con i pezzi che restano).
  function conti(casse, collection) {
    const s = somma(casse), { fatte, resto } = pronte(s.pezzi, collection);
    const fatti = collection.filter((c) => fatte.get(c.id)).map((c) => ({ c, n: fatte.get(c.id), valore: c.premio * fatte.get(c.id) })).sort((a, b) => b.valore - a.valore);
    const altre = collection.map((c) => {
      const pezzi = c.pezzi.map((p) => ({ ...p, ho: Math.min(p.q, resto.get(p.id) || 0) })), mancano = pezzi.filter((p) => p.ho < p.q);
      return { c, pezzi, mancano, quanti: mancano.reduce((a, p) => a + p.q - p.ho, 0), fatte: fatte.get(c.id) || 0, avanti: pezzi.reduce((a, p) => a + p.ho / p.q, 0) / pezzi.length };
    }).sort((a, b) => a.quanti - b.quanti || b.avanti - a.avanti || b.c.premio - a.c.premio);
    return { ...s, resto, pronte: fatti, valore: fatti.reduce((a, x) => a + x.valore, 0), quante: fatti.reduce((a, x) => a + x.n, 0), altre };
  }
  G.Cassa = { COL, foto, unisci, buchi, nuova, somma, pronte, conti, barra };
  if (typeof module !== 'undefined') module.exports = G.Cassa;
})(typeof self !== 'undefined' ? self : globalThis);
