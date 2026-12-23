// Coordina i worker: trova la grandezza delle icone (solo la prima volta per ogni risoluzione) e poi gli oggetti.
(() => {
  // Pochi thread apposta: di solito il gioco è aperto e non deve scattare (main.js abbassa anche la priorità).
  const QUANTI = window.THREAD || Math.min(6, Math.max(2, Math.floor((navigator.hardwareConcurrency || 4) * .5)));
  const CERTO = .78, FORSE = .72;
  const CELLA = 151.2;            // passo della griglia dell'inventario, in pixel dell'icona originale
  const SCALA_1440 = .6698;       // grandezza delle icone misurata sul gioco vero a 1440p (cresce con l'altezza dello schermo)
  // Memoria condivisa tra i worker, così foto e icone non si copiano; se non c'è, una copia a testa.
  const memoria = (n) => (typeof SharedArrayBuffer === 'function' ? new SharedArrayBuffer(n) : new ArrayBuffer(n));
  let squadra = [], dove = new Map(), pronto = null;

  function nuovoWorker() {
    const w = new Worker('lavoro.js'), attesa = new Map(); let n = 0;
    w.onmessage = ({ data }) => { const p = attesa.get(data.n); attesa.delete(data.n); if (data.errore) p.no(new Error(data.errore)); else p.si(data.r); };
    w.onerror = (e) => { for (const p of attesa.values()) p.no(new Error(e.message)); attesa.clear(); };
    return { fai: (cosa, dati, passa) => new Promise((si, no) => { attesa.set(++n, { si, no }); w.postMessage({ n, cosa, dati }, passa || []); }), ferma: () => w.postMessage({ n: 0, cosa: 'ferma' }), chiudi: () => { w.terminate(); for (const p of attesa.values()) p.no(new Error('fermato')); attesa.clear(); } };
  }

  // oggetti = [{ id, icona }]; extra = [{ id, url }] immagini prese dal gioco (imparate, o diverse da quelle del sito)
  function carica(oggetti, extra = []) {
    pronto = (async () => {
      armi = new Set(oggetti.filter((o) => o.gruppo === 'weapons').map((o) => o.id)); squadra.forEach((w) => w.chiudi()); viste = []; ricordi.clear();
      squadra = Array.from({ length: QUANTI }, nuovoWorker); dove = new Map();
      const parti = squadra.map(() => []);
      oggetti.filter((o) => !o.gemelli || o.gemelli[0] === o.id).forEach((o, i) => { parti[i % QUANTI].push({ id: o.id, url: o.icona, gruppo: o.gruppo }); });
      const gruppi = new Map(oggetti.map((o) => [o.id, o.gruppo]));
      extra.forEach((o, i) => parti[i % QUANTI].push({ id: `${o.id}~${i}`, url: o.url, gruppo: gruppi.get(o.id) }));
      const tutte = (await Promise.all(squadra.map((w, i) => w.fai('decodifica', { elenco: parti[i] })))).flat();
      let da = 0; const indice = tutte.map(({ id, gruppo, w, h }) => { const v = { id, gruppo, w, h, da }; da += w * h * 4; return v; }), mem = memoria(da), u = new Uint8Array(mem);
      tutte.forEach((t, i) => { u.set(t.d, indice[i].da); dove.set(t.id, i % QUANTI); });
      const k = await Promise.all(squadra.map((w, i) => w.fai('carica', { mem, indice, parte: i, parti: QUANTI })));
      return k[0];
    })();
    return pronto;
  }

  let fermato = false;
  const controlla = () => { if (fermato) throw new Error('fermato'); };
  function ferma() { fermato = true; squadra.forEach((w) => w.ferma()); }
  const tutti = async (cosa, dati) => { const r = (await Promise.all(squadra.map((w) => w.fai(cosa, dati)))).flat(); controlla(); return r; };

  // Candidati vicini tra loro = stessa cella: si tengono solo le icone più promettenti di ognuna.
  function raggruppa(picchi, lato, quante) {
    const gruppi = [];
    for (const p of picchi.sort((a, b) => b.s - a.s)) {
      const g = gruppi.find((q) => Math.abs(q.cx - p.cx) < lato * .45 && Math.abs(q.cy - p.cy) < lato * .45);
      if (!g) { if (gruppi.length < 400) gruppi.push({ cx: p.cx, cy: p.cy, v: [p] }); } else if (g.v.filter((q) => q.sottile === p.sottile).length < quante && !g.v.some((q) => q.id === p.id)) g.v.push(p);
    }
    return gruppi;
  }
  async function rifinisci(cand, scala, ritocco, raggio) {
    controlla();
    const parti = squadra.map(() => []);
    for (const c of cand) parti[dove.get(c.id)].push(c);
    return (await Promise.all(squadra.map((w, i) => (parti[i].length ? w.fai('rifinisci', { scala, candidati: parti[i], ritocco, raggio }) : [])))).flat();
  }

  let deboli = []; // tutti i picchi dell'ultima lettura, anche quelli bassi: servono per le celle rimaste scoperte
  async function conScala(scala, una) {
    const tuttiPicchi = await tutti('grezzo', { scala, soglia: una > 1 ? .55 : .36, massimo: una > 1 ? 40 : 120, una });
    if (una === 1) deboli = tuttiPicchi;
    const picchi = tuttiPicchi.filter((p) => p.s >= (p.sottile ? .40 : .55));
    const g = raggruppa(picchi, 124 * scala, una > 1 ? 4 : 14);
    return g.flatMap((q) => q.v);
  }
  let armi = new Set();
  const conta = (r) => Motore.senzaDoppioni(r.filter((v) => v.s > .74).map((v) => ({ ...v, peso: v.s }))).reduce((a, v) => a + (v.s - .7) * Math.sqrt(v.w * v.h), 0);
  // Peso per scegliere tra risultati sovrapposti: a parità di punteggio vince l'icona più grande (una parte non batte il tutto).
  const pesa = (r, scala) => r.map((v) => ({ ...v, peso: v.s + .03 * Math.min(2, Math.sqrt(v.w * v.h) / (124 * scala)) }));

  // ---------- griglia ----------
  // Dagli oggetti certi si ricava la griglia di ogni pannello; ritorna le celle e quali sono già coperte.
  function griglie(certi, scala) {
    const P0 = CELLA * scala, P = P0, giro = (a) => a - Math.round(a), pan = [];
    for (const v of certi) {
      const nx = Math.max(1, Math.ceil(v.w / P - .04)), ny = Math.max(1, Math.ceil(v.h / P - .04));
      const q = { v, nx, ny, x: v.x + v.w / 2 - nx * P / 2, y: v.y + v.h / 2 - ny * P / 2 };
      const p = pan.find((g) => g.v.some((o) => Math.abs(giro((o.x - q.x) / P)) < .13 && Math.abs(giro((o.y - q.y) / P)) < .13 && Math.hypot(o.x - q.x, o.y - q.y) < P * 8));
      if (p) p.v.push(q); else pan.push({ v: [q] });
    }
    // Un disegno stretto può stare in una casella larga (un giubbotto occupa 2×2): il centro allora cade sul confine tra due celle.
    pan.sort((a, b) => b.v.length - a.v.length);
    for (let i = 1; i < pan.length; i++) pan[i].v = pan[i].v.filter((q) => {
      for (const g of pan.slice(0, i)) {
        if (g.v.length < 3) continue;
        const a = Math.min(...g.v.map((o) => o.x)), b = Math.max(...g.v.map((o) => o.x + o.nx * P));
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]]) {
          const x = q.x - dx * P / 2, y = q.y - dy * P / 2, nx = q.nx + dx, ny = q.ny + dy;
          if (Math.max(b, x + nx * P) - Math.min(a, x) > P * 6.3) continue; // i pannelli sono larghi sei celle
          if (!g.v.some((o) => Math.abs(giro((o.x - x) / P)) < .16 && Math.abs(giro((o.y - y) / P)) < .16 && Math.hypot(o.x - x, o.y - y) < P * 8)) continue;
          if (g.v.some((o) => Math.min(x + nx * P, o.x + o.nx * P) - Math.max(x, o.x) > P * .4 && Math.min(y + ny * P, o.y + o.ny * P) - Math.max(y, o.y) > P * .4)) continue;
          g.v.push({ ...q, x, y, nx, ny }); return false;
        }
      }
      return true;
    });
    // Un oggetto rimasto da solo, spostato di qualche pixel, va col pannello che gli torna meglio.
    for (const p of pan.filter((g) => g.v.length < 3)) for (const q of p.v) {
      const m = pan.filter((g) => g.v.length >= 3).map((g) => ({ g, d: Math.min(...g.v.map((o) => (Math.hypot(o.x - q.x, o.y - q.y) < P * 10 ? Math.hypot(giro((o.x - q.x) / P), giro((o.y - q.y) / P)) : 9))) })).sort((a, b) => a.d - b.d)[0];
      if (m && m.d < .25) m.g.v.push(q);
    }
    const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
    return pan.filter((p) => p.v.length >= 3).map((p) => {
      const o = p.v[0]; let x0 = o.x + P0 * med(p.v.map((q) => giro((q.x - o.x) / P0))), y0 = o.y + P0 * med(p.v.map((q) => giro((q.y - o.y) / P0)));
      // Passo e origine esatti con i minimi quadrati: così il bordo cade giusto anche sulle celle lontane.
      const n = p.v.length, m = (f) => p.v.reduce((a, q) => a + f(q), 0) / n; let P = P0;
      for (const q of p.v) { q.c = Math.round((q.x - x0) / P0); q.r = Math.round((q.y - y0) / P0); }
      const mc = m((q) => q.c), mr = m((q) => q.r), mx = m((q) => q.x), my = m((q) => q.y), den = n * m((q) => (q.c - mc) ** 2 + (q.r - mr) ** 2);
      if (den > 10) { const k = n * m((q) => (q.c - mc) * (q.x - mx) + (q.r - mr) * (q.y - my)) / den; if (Math.abs(k / P0 - 1) < .04) P = k; }
      x0 = mx - mc * P; y0 = my - mr * P;
      const g = { P, x0, y0, coperte: new Set(), c0: 1e9, r0: 1e9, c1: -1e9, r1: -1e9 };
      for (const q of p.v) {
        const { c, r } = q; q.v.cella = [x0 + c * P, y0 + r * P, q.nx * P, q.ny * P];
        for (let i = 0; i < q.nx; i++) for (let j = 0; j < q.ny; j++) g.coperte.add(`${c + i},${r + j}`);
        g.c0 = Math.min(g.c0, c); g.r0 = Math.min(g.r0, r); g.c1 = Math.max(g.c1, c + q.nx - 1); g.r1 = Math.max(g.r1, r + q.ny - 1);
      }
      return g;
    });
  }
  // La misura esatta viene dal passo della griglia: distanze tra oggetti lontani, divise per il numero di celle.
  function passoVero(certi, scala) {
    const P = CELLA * scala, stime = [];
    griglie(certi, scala);
    const q = certi.filter((v) => v.cella).map((v) => ({ x: v.x + v.w / 2 - v.cella[2] / 2, y: v.y + v.h / 2 - v.cella[3] / 2 }));
    for (let i = 0; i < q.length; i++) for (let j = 0; j < i; j++) for (const d of [Math.abs(q[i].x - q[j].x), Math.abs(q[i].y - q[j].y)]) {
      const n = Math.round(d / P); if (n >= 3 && n <= 9 && Math.abs(d / P - n) < .13) stime.push([d, n]);
    }
    // Minimi quadrati: le distanze lunghe contano di più, così gli errori di un pixel spariscono.
    return stime.length < 8 ? scala : stime.reduce((t, [d, n]) => t + d * n, 0) / stime.reduce((t, [, n]) => t + n * n, 0) / CELLA;
  }
  // La cella (o le celle) di ogni oggetto: sulla griglia se c'è, altrimenti attorno al centro del disegno.
  function mettiCelle(r, scala) {
    const gr = griglie(r.filter((v) => v.s >= CERTO), scala);
    for (const v of r) if (!v.cella) {
      const g = gr.find((q) => { const c = (v.x + v.w / 2 - q.x0) / q.P, k = (v.y + v.h / 2 - q.y0) / q.P; return c > q.c0 - 1 && c < q.c1 + 2 && k > q.r0 - 1 && k < q.r1 + 2; }), P = g ? g.P : CELLA * scala;
      let nx = Math.max(1, Math.ceil(v.w / P - .04)), ny = Math.max(1, Math.ceil(v.h / P - .04)), x = v.x + v.w / 2 - nx * P / 2, y = v.y + v.h / 2 - ny * P / 2;
      const mezzo = (d) => Math.abs(d / P - Math.round(d / P)) > .32; // centro sul confine: una cella in più
      if (g && mezzo(x - g.x0)) { nx++; x -= P / 2; } if (g && mezzo(y - g.y0)) { ny++; y -= P / 2; }
      if (g) { x = g.x0 + Math.round((x - g.x0) / P) * P; y = g.y0 + Math.round((y - g.y0) / P) * P; }
      v.cella = [x, y, nx * P, ny * P];
    }
  }
  // Quanto è mossa l'immagine dentro una cella: vuota quasi zero, con un oggetto molto di più.
  function contrasto(s, x, y, w, h, passo = 1) {
    let n = 0, a = 0, b = 0;
    for (let j = Math.max(0, Math.round(y + h * .16)); j < Math.min(s.h, y + h * .84); j += passo) for (let i = Math.max(0, Math.round(x + w * .16)); i < Math.min(s.w, x + w * .84); i += passo) {
      const o = (j * s.w + i) * 3, l = s.d[o] * .3 + s.d[o + 1] * .59 + s.d[o + 2] * .11; n++; a += l; b += l * l;
    }
    return n < 50 ? 0 : Math.sqrt(Math.max(0, b / n - (a / n) ** 2));
  }
  // Un oggetto grande passa sopra il confine tra due celle; tra due oggetti diversi il confine è una riga liscia.
  // liscio = scarto della riga di confine a destra (o sotto) la cella; quasi zero dove c'è la griglia.
  function liscio(s, x, y, P, giu, largo = 1) {
    let min = 9;
    for (let k = -largo; k <= largo; k++) {
      const v = [];
      for (let t = P * .1; t < P * .9; t++) { const X = Math.min(s.w - 1, Math.max(0, Math.round(giu ? x + t : x + P + k))), Y = Math.min(s.h - 1, Math.max(0, Math.round(giu ? y + P + k : y + t))), o = (Y * s.w + X) * 3; v.push((s.d[o] + s.d[o + 1] + s.d[o + 2]) / 3); }
      // Scarto dalla retta che passa meglio: la sfumatura della cella non conta.
      const n = v.length, mx = (n - 1) / 2, my = v.reduce((a, b) => a + b, 0) / n; let a = 0, b = 0, c = 0;
      v.forEach((q, i) => { a += (i - mx) * (q - my); b += (i - mx) ** 2; }); v.forEach((q, i) => { c += (q - my - a / b * (i - mx)) ** 2; });
      min = Math.min(min, Math.sqrt(c / n));
    }
    return min;
  }
  const unite = (s, x, y, P, giu) => liscio(s, x, y, P, giu) > .045;
  // Attorno a un oggetto dell'inventario ci sono quattro bordi dritti; attorno a una forma del mondo di gioco no.
  // stacco: i bordi devono anche separare due colori diversi (riquadri dell'equipaggiamento).
  function rettangolo(s, cx, cy, W, H, stacco = 0, passo = 1) {
    const lato = (x, y, giu) => { // giu: bordo orizzontale
      const L = giu ? W : H, riga = (k) => { const v = []; for (let t = L * .1; t < L * .9; t += passo) { const X = Math.round(giu ? x + t : x + k), Y = Math.round(giu ? y + k : y + t); if (X < 0 || Y < 0 || X >= s.w || Y >= s.h) return null; const o = (Y * s.w + X) * 3; v.push((s.d[o] + s.d[o + 1] + s.d[o + 2]) / 3); } return v; };
      let min = 9;
      for (let k = -4; k <= 4 && min > .012; k += passo > 1 ? 2 : 1) {
        const v = riga(k); if (!v) return false; const n = v.length, mx = (n - 1) / 2, my = v.reduce((a, b) => a + b, 0) / n; let a = 0, b = 0, c = 0;
        v.forEach((q, i) => { a += (i - mx) * (q - my); b += (i - mx) ** 2; }); v.forEach((q, i) => { c += (q - my - a / b * (i - mx)) ** 2; }); min = Math.min(min, Math.sqrt(c / n));
      }
      if (min > .02) return false; if (!stacco) return true;
      const p = riga(-6), q = riga(6); return !!p && !!q && p.reduce((a, v, i) => a + Math.abs(v - q[i]), 0) / p.length > stacco;
    };
    const x = cx - W / 2, y = cy - H / 2; return lato(x, y, true) && lato(x, y + H, true) && lato(x, y, false) && lato(x + W, y, false);
  }
  function inCella(s, v, P, passo = 1) {
    const cx = v.x + v.w / 2, cy = v.y + v.h / 2, nx = Math.max(1, Math.ceil(v.w / P - .04)), ny = Math.max(1, Math.ceil(v.h / P - .04));
    return [[0, 0], [1, 0], [0, 1], [1, 1]].some(([a, b]) => rettangolo(s, cx, cy, (nx + a) * P, (ny + b) * P, 0, passo));
  }
  // Pannello Equipment: lì il gioco disegna giubbotto, borsone e tasca a una grandezza diversa, dentro riquadri più grandi delle celle.
  const RIQUADRI = [{ solo: ['vest', 'backpack'], k: .8525, w: 262.8, h: 262.8 }, { solo: ['belt'], k: 1.147, w: 215, h: 298.6 }], RIQ_ARMA = [545, 261.3];
  async function equipaggiamento(scala) {
    const out = [];
    for (const q of RIQUADRI) {
      const sc = scala * q.k, c = await tutti('grezzo', { scala: sc, soglia: .45, massimo: 6, solo: q.solo }); if (!c.length) continue;
      for (const v of await rifinisci(c, sc, 1, 4)) if (v.s >= .82) { const W = q.w * scala, H = q.h * scala; out.push({ ...v, slot: true, cella: [v.x + v.w / 2 - W / 2, v.y + v.h / 2 - H / 2, W, H], peso: v.s + 1 }); }
    }
    return Motore.senzaDoppioni(out);
  }
  // Celle piene ma senza nome: prima si riprovano con i picchi deboli, e quel che resta torna come «non lo riconosco».
  async function celleScoperte(s, r, scala) {
    // largo: guarda anche appena fuori dagli oggetti trovati, ma solo per riconoscere; lì fuori non si segnalano celle ignote.
    const cerca = (lista, largo = 0) => griglie(lista.filter((v) => v.s >= CERTO), scala).flatMap((g) => {
      const out = [];
      for (let y = g.r0 - largo; y <= g.r1 + largo; y++) for (let x = Math.min(g.c0, Math.max(g.c0 - 5 * largo, g.c1 - 5)); x <= Math.max(g.c1, Math.min(g.c1 + 5 * largo, g.c0 + 5)); x++) if (!largo && (x < g.c0 || x > g.c1)) continue; else if (!g.coperte.has(`${x},${y}`)) {
        const X = g.x0 + x * g.P, Y = g.y0 + y * g.P, k = contrasto(s, X, Y, g.P, g.P);
        if (k > .055) out.push({ g, x, y, X, Y, k });
      }
      return out;
    });
    let vuoti = cerca(r, 1); const P = CELLA * scala;
    if (vuoti.length) {
      const cand = new Map();
      for (const c of vuoti.slice(0, 60)) deboli.filter((p) => Math.abs(p.cx - c.X - P / 2) < P * .62 && Math.abs(p.cy - c.Y - P / 2) < P * .62).sort((a, b) => b.s - a.s).slice(0, 120).forEach((p) => cand.set(`${p.id}@${Math.round(p.cx)},${Math.round(p.cy)}`, p));
      // Spesso è un'altra pila di qualcosa già trovato: si prova anche quello, al centro della cella.
      const visti = [...new Set(r.map((v) => v.id))], centro = vuoti.slice(0, 60).flatMap((c) => visti.flatMap((id) => [[0, 0], [P / 2, 0], [0, P / 2]].map(([a, b]) => ({ id, cx: c.X + P / 2 + a, cy: c.Y + P / 2 + b }))));
      // Qui i candidati sono pochi: si provano anche grandezze un filo diverse, che per le icone piccole contano.
      const altri = []; for (const k of [1, .97, 1.03]) altri.push(...(await rifinisci([...cand.values(), ...centro], scala, k, 4)).filter((v) => v.s >= FORSE));
      if (altri.length) { r = Motore.senzaDoppioni([...pesa(r, scala).map((v) => ({ ...v, peso: v.peso + 1 })), ...pesa(altri, scala)]); }
    }
    // Oggetti da soli in un pannello quasi vuoto: niente griglia da seguire, si riprovano i picchi deboli ma solo dove c'è una cella vera.
    {
      const g0 = griglie(r.filter((v) => v.s >= CERTO), scala), dentro = (p) => g0.some((g) => p.cx > g.x0 + g.c0 * g.P && p.cx < g.x0 + (g.c1 + 1) * g.P && p.cy > g.y0 + g.r0 * g.P && p.cy < g.y0 + (g.r1 + 1) * g.P);
      // Lo sfondo somiglia un po' a tutto: prima si tengono solo i punti pieni e dentro una cella, poi si confronta davvero.
      const pieno = new Map(), piena = (p) => { const k = `${Math.round(p.cx / 6)},${Math.round(p.cy / 6)}`; if (!pieno.has(k)) pieno.set(k, contrasto(s, p.cx - P / 2, p.cy - P / 2, P, P, 4) > .055); return pieno.get(k); };
      // I picchi stanno su pochi punti ripetuti per centinaia di icone: la stessa casella si controlla una volta sola.
      const viste = new Map(), inCasella = (p) => { const k = `${Math.round(p.cx / 5)},${Math.round(p.cy / 5)},${Math.ceil(p.w / P - .04)},${Math.ceil(p.h / P - .04)}`; if (!viste.has(k)) viste.set(k, inCella(s, { x: p.cx - p.w / 2, y: p.cy - p.h / 2, w: p.w, h: p.h }, P, 4)); return viste.get(k); };
      const cand = deboli.filter((p) => p.s >= .42 && !dentro(p) && piena(p) && inCasella(p)).sort((a, b) => b.s - a.s).slice(0, 2500), soli = [];
      const primo = await rifinisci(cand, scala, 1, 4), buoni = primo.filter((v) => v.s >= .6).sort((a, b) => b.s - a.s).slice(0, 200).map((v) => ({ id: v.id, cx: v.x + v.w / 2, cy: v.y + v.h / 2 }));
      soli.push(...primo.filter((v) => v.s >= .75)); if (buoni.length) for (const k of [.97, 1.03]) soli.push(...(await rifinisci(buoni, scala, k, 4)).filter((v) => v.s >= .75));
      for (let i = soli.length; i--;) if (!inCella(s, soli[i], P)) soli.splice(i, 1);
      if (soli.length) r = Motore.senzaDoppioni([...pesa(r, scala).map((v) => ({ ...v, peso: v.peso + (v.s >= CERTO ? 1 : 0) })), ...pesa(soli, scala).map((v) => ({ ...v, sola: true }))]);
    }
    vuoti = cerca(r);
    // Un «forse» sopra una cella vuota è solo un riflesso dello sfondo.
    const gr = griglie(r.filter((v) => v.s >= CERTO), scala);
    if (gr.length) r = r.filter((v) => v.s >= CERTO || v.sola || gr.some((g) => {
      const x = Math.floor((v.x + v.w / 2 - g.x0) / P), y = Math.floor((v.y + v.h / 2 - g.y0) / P);
      if (x < Math.min(g.c0, g.c1 - 5) || x > Math.max(g.c1, g.c0 + 5) || y < g.r0 - 1 || y > g.r1 + 1 || contrasto(s, g.x0 + x * P, g.y0 + y * P, P, P) < .055) return false;
      return (x >= g.c0 && x <= g.c1 && y >= g.r0 && y <= g.r1) || v.s >= .75; // appena fuori dagli oggetti certi serve qualcosa in più
    }));
    window.Scanner.spia?.({ griglie: griglie(r.filter((v) => v.s >= CERTO), scala).map((g) => ({ ...g, coperte: g.coperte.size })), vuoti: vuoti.map((c) => [c.x, c.y, +c.k.toFixed(3)]), r: r.map((v) => [v.id, Math.round(v.x), Math.round(v.y), +v.s.toFixed(3)]) });
    // Riconosciuto per un pelo e fuori da ogni pannello: meglio chiedere che dire «vendi».
    for (const v of r) v.fuori = v.s < .84 && !gr.some((g) => { const x = (v.x + v.w / 2 - g.x0) / P, y = (v.y + v.h / 2 - g.y0) / P; return x >= Math.min(g.c0, g.c1 - 5) && x < Math.max(g.c1, g.c0 + 5) + 1 && y >= g.r0 - 1 && y < g.r1 + 2; });
    for (const v of r) if (armi.has(v.id.split('~')[0]) && !gr.some((g) => v.cella && g.x0 !== undefined && v.x > g.x0 + g.c0 * g.P - P && v.x < g.x0 + (g.c1 + 1) * g.P)) { // arma impugnata: riquadro grande
      const [W, H] = RIQ_ARMA.map((q) => q * scala), cx = v.x + v.w / 2, cy = v.y + v.h / 2; if (rettangolo(s, cx, cy, W, H, .012)) { v.cella = [cx - W / 2, cy - H / 2, W, H]; v.slot = true; }
    }
    r = r.filter((v) => !v.fuori || v.slot || inCella(s, v, P)); for (const v of r) if (v.fuori) v.fuori = false; // quel che resta sta davvero in una cella
    const eq = await equipaggiamento(scala); if (eq.length) r = Motore.senzaDoppioni([...eq, ...pesa(r, scala)]);
    const presi = new Set(), ignoti = [];
    for (const c of vuoti) {
      if (presi.has(c)) continue; presi.add(c);
      const vic = (dx, dy) => vuoti.find((q) => q.g.x0 === c.g.x0 && q.g.y0 === c.g.y0 && q.x === c.x + dx && q.y === c.y + dy && !presi.has(q));
      let w = 1, h = 1, q;
      while ((q = vic(w, 0)) && unite(s, c.X + (w - 1) * P, c.Y, P, false)) { presi.add(q); w++; }
      while ((q = vic(0, h)) && unite(s, c.X, c.Y + (h - 1) * P, P, true)) { for (let i = 0; i < w; i++) { const z = vic(i, h); if (z) presi.add(z); } h++; }
      const X = c.X + P * .04, Y = c.Y + P * .04;
      // Se lì c'è già un «forse», basta quello.
      if (r.some((v) => v.x < X + w * P && v.x + v.w > X && v.y < Y + h * P && v.y + v.h > Y && v.s >= FORSE)) continue;
      ignoti.push({ id: null, x: X, y: Y, w: w * P - P * .08, h: h * P - P * .08, s: 0, cella: [c.X, c.Y, w * P, h * P], k: c.k });
    }
    return { r, ignoti };
  }

  // Prima un'icona su quattro su tutte le grandezze possibili, poi tutte le icone solo sulle quattro grandezze migliori.
  async function trovaScala(W, H, avanza, ampia) {
    const prove = [];
    for (let s = .24 * H / 1080; s <= 1.02 * H / 1080; s *= 1.07) prove.push(s);
    let fatte = 0; const tot = prove.length + 8;
    const vota = async (s, una) => {
      avanza?.(fatte / tot, 'Prima volta con questa risoluzione: misuro la grandezza delle icone…'); fatte += una > 1 ? 1 : 2;
      const r = await rifinisci(await conScala(s, una), s, 1, 4);
      return { s, v: conta(r) / s, n: Motore.senzaDoppioni(r.filter((q) => q.s > .8).map((q) => ({ ...q, peso: q.s }))).length };
    };
    // Di solito basta questo: le grandezze attese per lo schermo intero, o per un ritaglio preso a 1440p, 1080p o 4K.
    const attese = [...new Set((ampia ? [H, 1440, 1080, 2160, H * 4 / 3] : [H * 4 / 3, H, H * .9, H * 1.1]).map((h) => +(SCALA_1440 * h / 1440).toFixed(3)))].slice(0, 5), primi = [];
    for (const s of attese) { const v = await vota(s, 4); primi.push(v); if (v.n >= 5) return s; }
    const ok = primi.sort((x, y) => y.v - x.v)[0]; if (ok.n >= 3) return ok.s;
    if (!ampia) return 0; // schermo intero senza oggetti alla grandezza giusta: l'inventario non è aperto
    fatte = 0;
    const voti = []; for (const s of prove) voti.push(await vota(s, 4));
    const finali = []; for (const { s } of voti.sort((x, y) => y.v - x.v).slice(0, 4)) finali.push(await vota(s, 1));
    const m = finali.sort((x, y) => y.v - x.v)[0];
    return m && m.v > 0 ? m.s : 0;
  }
  async function ritocca(scala) {
    const c = (await rifinisci(await conScala(scala, 1), scala, 1, 4)).filter((v) => v.s > .7).map((v) => ({ id: v.id, cx: v.x + v.w / 2, cy: v.y + v.h / 2 }));
    if (!c.length) return scala;
    let best = { v: -1, k: 1 };
    for (const k of [.95, .965, .98, .99, 1, 1.01, 1.02, 1.035, 1.05]) { const v = conta(await rifinisci(c, scala, k, 2)); if (v > best.v) best = { v, k }; }
    return scala * best.k;
  }

  // Con pochi oggetti la misura balla dell'1%: se cade accanto a una grandezza che il gioco usa davvero, è quella.
  const vicina = (scala, H) => [H, 1440, 1080, 2160, H * 4 / 3].map((h) => SCALA_1440 * h / 1440).find((c) => Math.abs(scala / c - 1) < .012) || scala;

  // ---------- lettura veloce ----------
  // Trova la griglia e legge solo le caselle piene (veloce.js). null = qui non ci riesco, serve la lettura completa.
  const cercate = new Map();
  // Quello che si sapeva dall'ultima lettura di uno schermo grande così: dove stanno i pannelli e cosa c'è nelle caselle.
  const ricordi = new Map(), pausa = (n) => new Promise((r) => setTimeout(r, n));
  // Caselle già lette in qualunque inventario: impronta e cosa c'era. id null = lì non c'era niente da riconoscere.
  let viste = [];
  const tipo = (z) => (z.slot ? `s${z.solo || z.gruppo || ''}${Math.round(z.w / z.P * 10)}` : `${z.nx}x${z.ny}`);
  function giaVista(z) { const t = tipo(z); let m = null, d = 13; for (const v of viste) if (v.t === t) { const q = Veloce.distanza(z.imp, v.imp, d); if (q < d) { d = q; m = v; } } return m && (m.id || d < 5) ? m : null; }
  function segnaViste(nuove) { for (const v of nuove) { const i = viste.findIndex((q) => q.t === v.t && Veloce.distanza(q.imp, v.imp, 2.5) < 2.5); if (i >= 0) viste.splice(i, 1); viste.push(v); } viste = viste.slice(-500); }
  const firma = (r) => r.trovati.map((t) => `${t.id}@${(t.cella || [t.x, t.y]).map((n) => Math.round(n / 6)).join()}`).sort().join('|');
  // I pannelli tornano sempre nelle stesse colonne (la borsa sta attaccata a destra, il contenitore 6,67 caselle più a sinistra): basta riagganciarli.
  async function riprendi(W, H, nota, esegui, contorno) {
    const m = ricordi.get(`${W}x${H}`), P = m?.pannelli[0]?.P || (nota && nota * CELLA); if (!P) return null;
    const borse = [...(m?.pannelli || []).filter((p) => p.col === 6), { P, x0: W - 10.6 * P, y0: H / 2 - 4.5 * P, righe: 9, col: 6 }, { P, x0: W - 12.44 * P, y0: H / 2 - 4.5 * P, righe: 9, col: 6 }], cand = [];
    for (const b of borse) for (const d of [0, -6.67]) { const p = { ...b, x0: b.x0 + d * P }; if (p.x0 > 0 && p.x0 + 6 * P < W && !cand.some((q) => Math.abs(q.x0 - p.x0) < P * .3)) cand.push(p); }
    const trovati = (await Promise.all(cand.slice(0, 6).map((p, i) => squadra[i % QUANTI].fai('aggancia', { p })))).filter((p) => p && p.col >= 2 && p.col * p.righe >= 4).sort((a, b) => b.col * b.righe * b.sx * b.sy - a.col * a.righe * a.sx * a.sy), ps = []; controlla();
    for (const p of trovati) if (!ps.some((q) => p.x0 < q.x0 + q.col * q.P - P * .4 && p.x0 + p.col * p.P > q.x0 + P * .4)) ps.push(p);
    if (!ps.length) return null;
    const q = await squadra[0].fai('zoneDi', { ps }); controlla(); if (!q.zone.length) return null;
    const tutte = q.zone; q.sicuri = [];
    { // caselle uguali a prima, o già viste altrove: si controlla solo che l'oggetto ci sia ancora. Tutte le altre si leggono da zero.
      const noti = tutte.map((z) => (m ? Veloce.ricorda(z, m.trovati) : null)); tutte.forEach((z, n) => { if (!noti[n]) { const v = giaVista(z); if (v?.id) noti[n] = [{ ...z, prima: { id: v.id, s: v.s } }]; else if (v) z.niente = true; } });
      const visti = new Map((await esegui('memoria', noti.flatMap((l, n) => (l || []).map((z) => ({ ...z, n }))))).map((e) => [`${e.z.n}:${Math.round(e.z.x)},${Math.round(e.z.y)}`, e.ok]));
      q.zone = tutte.filter((z, n) => { if (z.niente) return false; z.svelta = true; const v = (noti[n] || []).map((z) => visti.get(`${n}:${Math.round(z.x)},${Math.round(z.y)}`)); if (!v.length || v.some((o) => !o)) return true; q.sicuri.push(...v.flat()); return false; });
    }
    const r = await Veloce.tutto(q, esegui, contorno), g = Veloce.giudizio(r, tutte);
    return r.some((v) => v.id) && g.n > 0 ? { r, P: ps[0].P, ps: q.pannelli } : null;
  }
  // Gli attrezzi per leggere una foto: la dà ai worker e divide il lavoro tra loro.
  function banco({ data, width: W, height: H, rgba: gia }) {
    const t0 = performance.now(), rgba = gia || memoria(data.length); if (!gia) new Uint8Array(rgba).set(data);
    for (const w of squadra) w.fai('foto', { rgba, W, H }); // i messaggi arrivano in ordine: non serve aspettare
    // Le caselle grandi per prime, e chi finisce prende le prossime: nessuno resta ad aspettare.
    const esegui = async (nome, lista) => {
      const area = (e) => { const z = e.z || e; return z.w * z.h; }, ord = lista.map((_e, i) => i).sort((a, b) => area(lista[b]) - area(lista[a])), out = new Array(lista.length), n = Math.max(1, Math.floor(lista.length / QUANTI / (nome === 'memoria' ? 2 : 5))); let k = 0;
      await Promise.all(squadra.map(async (w) => { while (k < ord.length && !fermato) { const q = ord.slice(k, k += n), r = await w.fai('caselle', { nome, lista: q.map((i) => lista[i]) }); q.forEach((i, j) => { out[i] = r[j]; }); } })); controlla(); return out;
    };
    const esito = (lista, passo, sicuro, ps) => {
      const uguali = (v) => lista.filter((c) => c.id === v.id && c.s >= CERTO).length;
      return {
        w: W, h: H, scala: passo / CELLA, pannelli: ps, misurata: sicuro && lista.filter((v) => v.id).length >= 3, ms: Math.round(performance.now() - t0), veloce: true,
        trovati: lista.map((v) => ({ id: v.id && v.id.split('~')[0], x: v.x, y: v.y, w: v.w, h: v.h, s: +v.s.toFixed(3), certo: !!v.id && (v.s >= CERTO || (v.s >= .74 && uguali(v) >= 2)), cella: v.cella })).sort((a, b) => a.y - b.y || a.x - b.x),
      };
    };
    return { esegui, esito, contorno: (z) => Veloce.contorno(data, W, H, z) };
  }
  // Solo a memoria, per i riquadri dal vivo: 20-100 ms. null = qui l'inventario non c'è (o non l'ho mai visto a questa misura).
  async function svelta(im, nota) {
    await pronto; fermato = false; const b = banco(im), a = await riprendi(im.width, im.height, nota, b.esegui, b.contorno); return a && b.esito(a.r, a.P, false, a.ps);
  }
  async function veloce(im, nota, avanza, ampia, anticipo) {
    const { data, width: W, height: H } = im, { esegui, esito, contorno } = banco(im), prova = async (q) => (q.zone.length ? Veloce.tutto(q, esegui, contorno) : []);
    // Prima si prova a memoria e si mostra subito; poi, con calma, si rilegge tutto da zero e se qualcosa non torna si corregge.
    let subito = null;
    if (!ampia && anticipo) { const a = await riprendi(W, H, nota, esegui, contorno); if (a) { subito = esito(a.r, a.P, false, a.ps); anticipo(subito); await pausa(120); controlla(); } }
    // Il gioco misura le caselle un po' sulla larghezza e un po' sull'altezza (70/30, visto a 16:9 e 4:3); le altre sono riserve.
    // Un'immagine non larga può essere uno schermo 4:3 ma anche un ritaglio, che viene da uno schermo qualunque.
    const intero = !ampia || W / H > 1.5, alte = [(W * 9 / 16) ** .7 * H ** .3, H, W * 9 / 16, ...(intero ? [] : [1440, 1080, 2160])], passi = [...new Set([...(nota ? [nota] : []), ...alte.map((h) => SCALA_1440 * h / 1440)].map((s) => +(s * CELLA).toFixed(1)))];
    let trovati = [], pannelli = [], zoneLette = [], P = 0, meglio = 0;
    // Tra più grandezze vince quella che riconosce di più. Ritorna true se il risultato è sicuro.
    // Le immagini incollate possono essere compresse: ogni misura si prova anche cercando righe più deboli.
    const provaPassi = async (lista) => {
      const giri = lista.flatMap((passo) => (ampia ? [false, true] : [false]).map((molle) => ({ passo, molle })));
      const q = (await Promise.all(giri.map((d, i) => squadra[i % QUANTI].fai('zone', d)))).filter((z) => z.zone.length).sort((a, b) => b.forza - a.forza); controlla(); let sicura = false;
      for (const z of q.slice(0, 8)) {
        Veloce.molle(z.molle); let r; try { r = await prova(z); } finally { Veloce.molle(false); }
        const g = Veloce.giudizio(r, z.zone); if (g.n > meglio) { meglio = g.n; trovati = r; pannelli = z.pannelli; zoneLette = z.zone; P = z.pannelli[0].P; sicura = g.sicura; } if (g.sicura && !ampia) break;
      }
      return sicura;
    };
    let sicura = await provaPassi(nota ? passi.slice(0, 1) : passi); if (!sicura && nota && (!meglio || ampia) && passi.length > 1) sicura = await provaPassi(passi.slice(1));
    const misura = `${W}x${H}`, volte = cercate.get(misura) || 0; // due tentativi a vuoto bastano: vuol dire che l'inventario è chiuso
    if (!sicura && (ampia || (!nota && !meglio && volte < 2))) { // misura mai vista: si provano tutte le grandezze, una volta sola
      avanza?.(.4, 'Prima volta con questa misura: cerco le caselle…');
      const m = (await Promise.all(squadra.map((w, i) => w.fai('misura', { parte: i, parti: QUANTI, ritaglio: !intero })))).flat().sort((a, b) => b.f - a.f); controlla();
      const vari = []; for (const { passo } of m) if (!vari.some((v) => Math.abs(v / passo - 1) < .012)) vari.push(passo);
      if (vari.length) await provaPassi(vari.slice(0, 5)); if (!meglio) cercate.set(misura, volte + 1);
    }
    const ok = meglio > 0;
    if (!ok && ampia) return null;
    if (ok && !ampia) { // impronte per la prossima volta
      const buoni = trovati.filter((v) => v.id && v.s >= CERTO), vuote = zoneLette.filter((z) => !trovati.some((v) => v.cella[0] < z.x + z.w - 4 && v.cella[0] + v.cella[2] > z.x + 4 && v.cella[1] < z.y + z.h - 4 && v.cella[1] + v.cella[3] > z.y + 4));
      const zone = [...buoni.map((v) => ({ ...v.z, x: v.cella[0], y: v.cella[1], w: v.cella[2], h: v.cella[3] })), ...vuote], imp = await squadra[0].fai('impronte', { zone }); controlla();
      segnaViste(zone.map((z, i) => ({ t: tipo(z), id: buoni[i]?.id || null, s: buoni[i]?.s || 0, imp: imp[i] })));
    }
    if (ok && !ampia) ricordi.set(`${W}x${H}`, { pannelli, trovati: trovati.filter((v) => v.id) });
    const fine = esito(trovati, ok ? P : (nota || SCALA_1440 * H / 1440) * CELLA, ok, ok ? pannelli : []); if (subito) { fine.uguale = firma(fine) === firma(subito); fine.intero = fine.ms; fine.ms = subito.ms; }
    return fine;
  }

  // ampia: prova tutte le grandezze possibili (immagini importate); per lo schermo intero la grandezza si sa già.
  // immagine: ImageData. nota: scala già conosciuta per questa risoluzione (o null).
  // Una lettura alla volta: i worker tengono una foto sola.
  let fila = Promise.resolve(); const infila = (fn) => (...a) => { const r = fila.then(() => fn(...a)); fila = r.catch(() => {}); return r; };
  async function scansiona(immagine, nota, avanza, ampia = true, anticipo = null) {
    await pronto; fermato = false;
    const svelta = await veloce(immagine, nota, avanza, ampia, anticipo); if (svelta) return svelta;
    const t0 = performance.now(), { width: W, height: H } = immagine;
    const s = Motore.daSchermo(immagine.data, W, H);
    await Promise.all(squadra.map((w) => { const d = s.d.slice(); return w.fai('schermo', { w: W, h: H, d }, [d.buffer]); }));
    const leggi = async (scala) => Motore.senzaDoppioni(pesa((await rifinisci(await conScala(scala, 1), scala, 1, 4)).filter((v) => v.s >= FORSE), scala));
    const intero = [1080, 1440, 2160].includes(H) && W / H > 1.5; // immagine incollata, ma grande come uno schermo intero
    let scala = nota ? vicina(nota, H) : (ampia && !intero ? null : SCALA_1440 * H / 1440), r = []; // schermo intero: si parte dalla grandezza attesa, senza misurare
    if (scala) { avanza?.(.5, 'Cerco gli oggetti…'); r = await leggi(scala); }
    const buoni = () => r.filter((v) => v.s >= CERTO).length;
    let misurata = false;
    // Alla grandezza sbagliata qualcosa si trova lo stesso, ma sparso a caso: quelli veri stanno in fila su una griglia.
    const inFila = () => { const c = r.filter((v) => v.s >= CERTO).map((v) => ({ ...v })); return c.length >= 3 && griglie(c, scala).length > 0 && c.filter((v) => v.cella).length >= c.length * .6; };
    let fatto = null;
    if (nota ? ampia && buoni() < 2 : scala) {
      if (inFila()) misurata = true;
      else { const t = await celleScoperte(s, r, scala); if (t.r.some((v) => v.slot && v.s >= .85) || t.r.filter((v) => v.sola).length >= 2) { fatto = t; misurata = true; } } // pochi oggetti, ma nei riquadri giusti
    }
    if (!misurata && (!nota || (ampia && buoni() < 2))) {
      const nuova = await trovaScala(W, H, avanza, ampia);
      if (nuova) { const fina = vicina(await ritocca(nuova), H), r2 = await leggi(fina); if (r2.length && (r2.filter((v) => v.s >= CERTO).length >= buoni() || !inFila())) { r = r2; scala = fina; misurata = true; } }
    }
    if (misurata && !(scala === SCALA_1440 * H / 1440 || [1440, 1080, 2160, H * 4 / 3].some((h) => scala === SCALA_1440 * h / 1440))) {
      const vera = passoVero(r.filter((v) => v.s >= CERTO), scala);
      if (Math.abs(vera / scala - 1) > .002 && Math.abs(vera / scala - 1) < .05) { const r3 = await leggi(vera); if (r3.filter((v) => v.s >= CERTO).length >= buoni()) { r = r3; scala = vera; } }
    }
    let ignoti = [];
    if (fatto) ({ r, ignoti } = fatto); else if (scala) ({ r, ignoti } = await celleScoperte(s, r, scala));
    // Un "forse" vale solo se sta in mezzo agli altri oggetti: nel mondo di gioco dietro ci sono tante forme a caso.
    const certi = r.filter((v) => v.s >= CERTO), lato = 124 * (scala || 1);
    const ok = r.filter((v) => v.s >= CERTO || v.sola || certi.some((c) => Math.abs(c.x + c.w / 2 - v.x - v.w / 2) < lato * 2.2 && Math.abs(c.y + c.h / 2 - v.y - v.h / 2) < lato * 2.2));
    if (scala) mettiCelle(ok, scala);
    // Un «forse» uguale ad almeno due oggetti già sicuri è un'altra pila della stessa cosa.
    const sicuro = (v) => !v.fuori && (v.s >= CERTO || (v.s >= .74 && certi.filter((c) => c.id === v.id).length >= 2));
    return {
      w: W, h: H, scala, misurata: misurata && certi.length >= 2, ms: Math.round(performance.now() - t0),
      trovati: [...ok, ...ignoti].map((v) => ({ id: v.id && v.id.split('~')[0], x: v.x, y: v.y, w: v.w, h: v.h, s: +v.s.toFixed(3), certo: sicuro(v), cella: v.cella || null })).sort((a, b) => a.y - b.y || a.x - b.x),
    };
  }
  window.Scanner = { spia: null, ferma, carica, scansiona: infila(scansiona), svelta: infila(svelta), daCapo: () => cercate.clear(), memoria, QUANTI };
})();
