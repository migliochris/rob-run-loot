// Interfaccia: screenshot -> riconoscimento -> box verdi (tieni) e rossi (vendi).
const $ = (s) => document.querySelector(s);
const el = (tag, classe, testo) => { const e = document.createElement(tag); if (classe) e.className = classe; if (testo != null) e.textContent = testo; return e; };
const soldi = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
let S = null, CAT = null, PER = new Map(), DOVE = new Map(); // stato, catalogo, id -> oggetto, id -> [collection]
let aperto = null, filtro = null, interoOn = false, pronto = false;

function avviso(t, err) { const x = $('#toast'); x.textContent = t; x.classList.toggle('err', !!err); x.classList.add('show'); clearTimeout(avviso.t); avviso.t = setTimeout(() => x.classList.remove('show'), err ? 7000 : 3200); }
const salva = async (d) => { S.config = await api.config(d); Vivo.ridai(); };

// ---------- cosa fare di ogni oggetto ----------
const accese = () => CAT.collection.filter((c) => !S.config.spente.includes(c.id));
function verdetto(id) {
  const o = PER.get(id), regola = S.config.regole[id];
  if (!o) return { v: 'altro', perche: 'Oggetto non più in elenco' };
  const set = [...new Set((o.gemelli || [id]).flatMap((i) => DOVE.get(i) || []))].filter((c) => !S.config.spente.includes(c.id));
  if (regola) return { v: regola, perche: regola === 'tieni' ? 'Deciso da te: tieni sempre' : 'Deciso da te: vendi sempre', set };
  if (set.length) return { v: 'tieni', perche: set.map((c) => `${c.nomeLista} ${c.n}`).join(', '), set };
  const g = (o.gemelli || [id]).map((i) => PER.get(i)).filter(Boolean);
  // Si vende solo la merce: armi, chiavi, attrezzi e consumabili non sono «da vendere», decide chi gioca.
  if (g.every((x) => x.tipo === 'For sale' && x.gruppo === 'valuables')) return { v: 'vendi', perche: DOVE.has(id) ? 'La sua collection è spenta' : 'Non serve a nessuna collection', set };
  return { v: 'altro', perche: o.gruppo === 'tools' ? 'Attrezzo: può servirti' : { weapons: 'Arma', ammo: 'Munizioni', gear: 'Equipaggiamento', vehicles: 'Per i veicoli', base: 'Per la base' }[o.gruppo] || 'Da usare', set };
}
const nome = (id) => { const o = PER.get(id); return o ? [...new Set((o.gemelli || [id]).map((i) => PER.get(i)).filter((x) => x && x.nome !== x.id).map((x) => x.nome))].slice(0, 2).join(' / ') || o.nome : 'Non lo riconosco'; };
function giudica(r) {
  const visti = new Map();
  return r.trovati.map((t, i) => {
    const d = { ...t, i, ...verdetto(t.id) };
    if (!t.id) return { ...d, v: 'dubbio', perche: 'Dimmi cos\'è e lo imparo' };
    if (!t.certo) return { ...d, v: 'dubbio', perche: 'Non sono sicuro: clicca per confermare' };
    // Doppioni: solo per gli oggetti che servono in un pezzo solo (la quantità di una pila non si legge dall'immagine).
    if (S.config.doppioni && d.v === 'tieni' && !S.config.regole[t.id] && d.set.every((c) => (c.pezzi.find((p) => p.id === t.id)?.q ?? 1) === 1)) {
      const n = (visti.get(t.id) || 0) + 1; visti.set(t.id, n);
      if (n > d.set.length) return { ...d, v: 'vendi', perche: `Doppione: ${d.set.length === 1 ? 'te ne basta uno' : `te ne bastano ${d.set.length}`}` };
    }
    return d;
  });
}

// Il pezzetto di screenshot con un oggetto, e la stessa cosa pulita dallo sfondo: è così che l'app impara un'immagine nuova.
function ritaglio(t) {
  try { const c = document.createElement('canvas'); c.width = Math.round(t.w); c.height = Math.round(t.h); c.getContext('2d').drawImage($('#scatto'), t.x, t.y, t.w, t.h, 0, 0, c.width, c.height); return c.toDataURL(); } catch { return ''; }
}
async function pulito(t, scala, id) {
  const soldi1 = /^cash/.test(id || ''); // sui soldi la cifra è lunga quanto la cella
  if (!t.cella || !scala) return null;
  const [x, y, w, h] = t.cella, P = 151.2, W = Math.round(w / scala), H = Math.round(h / scala), cv = new OffscreenCanvas(W, H), c = cv.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high'; c.drawImage($('#scatto'), x, y, w, h, 0, 0, W, H);
  const im = c.getImageData(0, 0, W, H), d = im.data; let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0;
  for (let j = 0; j < H; j++) {
    // Lo sfondo della cella cambia solo dall'alto in basso: su ogni riga si prende il colore vicino ai bordi.
    const lati = []; for (let i = Math.round(P * .06); i < P * .11; i++) for (const q of [i, W - 1 - i]) lati.push((j * W + q) * 4);
    const f = [0, 1, 2].map((k) => lati.map((o) => d[o + k]).sort((a, b) => a - b)[lati.length >> 1]);
    for (let i = 0; i < W; i++) {
      const o = (j * W + i) * 4, bordo = i < P * .06 || j < P * .06 || i > W - P * .06 || j > H - P * .06;
      const numero = i > W - P * (soldi1 ? 1 : .46) && j > H - P * (soldi1 ? .31 : .3), lente = i < P * .26 && j > H - P * .26; // la quantità e la lente non fanno parte dell'oggetto
      const via = bordo || numero || lente || Math.hypot(d[o] - f[0], d[o + 1] - f[1], d[o + 2] - f[2]) < 26;
      d[o + 3] = via ? 0 : 255; if (!via) { n++; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
    }
  }
  if (n < W * H * .04) return null;
  c.putImageData(im, 0, 0); const o = new OffscreenCanvas(x1 - x0 + 1, y1 - y0 + 1); o.getContext('2d').drawImage(cv, -x0, -y0);
  return (await o.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

// Il quadrato dell'inventario che contiene l'oggetto (un filo più stretto, così due box vicini non si toccano).
function casella(t) {
  if (!t.cella) { const m = Math.max(4, t.w * .05); return [t.x - m, t.y - m, t.w + m * 2, t.h + m * 2]; }
  const [x, y, w, h] = t.cella, m = 1.5; return [x + m, y + m, w - m * 2, h - m * 2];
}

// Manda i riquadri alla foto a schermo intero, se è aperta (main.js).
function sulloSchermo(s, errore) {
  if (!S.config.sopra) return;
  api.sopra(errore ? { id: s.id, errore } : { id: s.id, w: s.w, h: s.h, box: giudica(s.r).map((t) => { const [x, y, w, h] = casella(t), p = PER.get(t.id)?.prezzo; return { x, y, w, h, v: t.v, nome: nome(t.id), testo: [t.id ? t.perche : 'Aprilo nell\'app e dimmi cos\'è', p && `vale ${soldi(p)}`].filter(Boolean).join(' · ') }; }) });
}

// ---------- risultato ----------
function disegna() {
  $('#vuoto').hidden = !!aperto; $('#esito').hidden = !aperto; document.body.classList.toggle('lavora', !!aperto || $('#p-scan').hidden);
  $('#storia').replaceChildren(...S.storia.map((s) => {
    const b = el('button', `mini${aperto?.id === s.id ? ' on' : ''}`); b.style.backgroundImage = `url(/scatti/${s.id}.png)`;
    b.title = `${new Date(s.quando).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · tasto destro per eliminare`;
    b.onclick = () => apri(s);
    b.oncontextmenu = async () => { await api.eliminaScatto(s.id); S.storia = S.storia.filter((x) => x !== s); if (aperto === s) { aperto = null; if (S.storia[0]) return apri(S.storia[0]); } disegna(); };
    return b;
  }));
  if (!aperto?.r) { for (const q of ['#box', '#somme', '#lista']) $(q).replaceChildren(); $('#complete').hidden = true; return; }
  const v = giudica(aperto.r), box = $('#box');
  box.replaceChildren(...v.map((t) => {
    const b = el('div', `b ${t.v}`), [x, y, w, h] = casella(t);
    b.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;--d:${Math.min(600, t.i * 14)}ms`; b.dataset.i = t.i; b.title = nome(t.id);
    b.onmouseenter = () => evidenzia([t.i]); b.onmouseleave = () => evidenzia([]); b.onclick = (e) => apriMenu(e, t);
    return b;
  }));
  const di = (k) => v.filter((t) => t.v === k), prezzo = (t) => PER.get(t.id)?.prezzo || 0, valore = di('vendi').reduce((a, t) => a + prezzo(t), 0);
  const somma = (k, titolo, sotto) => { const b = el('button', `somma ${k === 'vendi' ? 'v' : 't'}${filtro === k ? ' on' : ''}`); b.append(el('span', '', titolo), el('b', '', di(k).length), el('small', '', sotto)); b.setAttribute('aria-pressed', filtro === k); b.onclick = () => { filtro = filtro === k ? null : k; disegna(); }; return b; };
  $('#somme').replaceChildren(somma('tieni', 'Tieni', 'per le collection'), somma('vendi', 'Vendi', valore ? `almeno ${soldi(valore)}` : 'al ricettatore'));
  // Collection complete, e quelle a cui manca un pezzo solo.
  const ho = new Set(v.filter((t) => t.v !== 'dubbio').map((t) => t.id)), righe = [];
  for (const c of accese()) {
    const manca = c.pezzi.filter((p) => !ho.has(p.id)); if (manca.length > 1) continue;
    const q = el('div', `q${manca.length ? '' : ' piena'}`), im = el('img'), d = el('div'); im.src = PER.get((manca[0] || c.pezzi[0]).id)?.icona || ''; im.alt = '';
    d.append(el('b', '', manca.length ? `Manca solo ${manca[0].nome}` : `${c.nomeLista} ${c.n} completa`), el('small', '', manca.length ? `per ${c.nomeLista} ${c.n}` : c.pezzi.some((p) => p.q > 1) ? 'Controlla di avere le quantità' : 'Portala al tavolo delle collection'));
    q.append(im, d, el('strong', '', soldi(c.premio))); righe.push({ q, peso: (manca.length ? 0 : 1e9) + c.premio });
  }
  $('#complete').replaceChildren(...righe.sort((x, y) => y.peso - x.peso).slice(0, 2).map((x) => x.q)); $('#complete').hidden = !righe.length;
  const lista = $('#lista'); lista.replaceChildren();
  for (const [k, t] of [['dubbio', 'Da controllare'], ['tieni', 'Da tenere'], ['vendi', 'Da vendere'], ['altro', 'Non servono alle collection']]) {
    if (filtro && filtro !== k) continue;
    const gruppi = new Map(); for (const x of di(k)) { const q = x.id ? x.id + x.perche : `?${x.i}`; gruppi.set(q, [...(gruppi.get(q) || []), x]); }
    if (!gruppi.size) continue;
    lista.append(el('h3', '', t));
    const premio = (g) => Math.max(0, ...(g[0].set || []).map((c) => c.premio)), tot = (g) => prezzo(g[0]) * g.length;
    for (const g of [...gruppi.values()].sort((a, b) => (k === 'vendi' ? tot(b) - tot(a) : k === 'tieni' ? premio(b) - premio(a) : 0))) {
      const o = PER.get(g[0].id), b = el('button', `voce ${k}`), ic = el('span', 'ico'), im = el('img'), testo = el('span'); im.src = o?.icona || ritaglio(g[0]); im.alt = ''; ic.append(im); b.style.setProperty('--rar', o?.colore || '#888');
      testo.append(el('b', '', nome(g[0].id) + (g.length > 1 ? ` ×${g.length}` : '')), el('small', '', g[0].perche)); testo.title = `${nome(g[0].id)}: ${g[0].perche}`;
      b.append(ic, testo, el('span', 'dx', k === 'vendi' && tot(g) ? soldi(tot(g)) : ''));
      b.dataset.i = g.map((x) => x.i).join(','); b.onmouseenter = () => evidenzia(g.map((x) => x.i)); b.onmouseleave = () => evidenzia([]); b.onclick = (e) => apriMenu(e, g[0]);
      lista.append(b);
    }
  }
  if (!v.length) { const n = el('div', 'nulla'); n.append(el('b', '', 'Nessun oggetto trovato'), 'Controlla che nello screenshot si veda l\'inventario aperto e intero, poi riprova.'); lista.append(n); }
}
function evidenzia(ii) {
  $('#tela').classList.toggle('fuoco', ii.length > 0);
  document.querySelectorAll('.b').forEach((b) => b.classList.toggle('su', ii.includes(+b.dataset.i)));
  document.querySelectorAll('.voce').forEach((b) => b.classList.toggle('su', b.dataset.i.split(',').some((i) => ii.includes(+i))));
}
const vista = { k: 1, min: .1, x: 0, y: 0 };
function metti() { const t = $('#tela'); t.style.setProperty('--iz', 1 / vista.k); t.style.transform = `translate(${vista.x}px, ${vista.y}px) scale(${vista.k})`; }
// Rotella = zoom sul puntatore, trascina = sposta, doppio clic = torna com'era.
function zoom(e) {
  if (!aperto) return; e.preventDefault();
  const r = $('#foto').getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, k = Math.min(5, Math.max(vista.min, vista.k * Math.exp(-e.deltaY * .0016)));
  vista.x = mx - (mx - vista.x) * k / vista.k; vista.y = my - (my - vista.y) * k / vista.k; vista.k = k;
  $('#tela').classList.add('subito'); $('#foto').classList.add('zoom'); metti(); chiudiMenu();
}
let trascinato = false;
function sposta(e) {
  if (e.button || !aperto) return; const x0 = e.clientX - vista.x, y0 = e.clientY - vista.y, px = e.clientX, py = e.clientY; trascinato = false;
  const mv = (q) => { if (!trascinato && Math.hypot(q.clientX - px, q.clientY - py) < 5) return; trascinato = true; vista.x = q.clientX - x0; vista.y = q.clientY - y0; $('#tela').classList.add('subito'); metti(); };
  const su = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', su); }; addEventListener('mousemove', mv); addEventListener('mouseup', su);
}
// Inquadra la parte con gli oggetti (o tutto lo schermo).
function inquadra(subito) {
  if (!aperto?.w) return;
  const f = $('#foto'), t = $('#tela'), W = f.clientWidth, H = f.clientHeight, r = (aperto.r?.trovati || []).map((t) => { const [x, y, w, h] = casella(t); return { x, y, w, h }; });
  let x = 0, y = 0, w = aperto.w, h = aperto.h;
  if (r.length && !interoOn) {
    const m = Math.min(...r.map((q) => q.w)) * .6; x = Math.max(0, Math.min(...r.map((q) => q.x)) - m); y = Math.max(0, Math.min(...r.map((q) => q.y)) - m);
    w = Math.min(aperto.w, Math.max(...r.map((q) => q.x + q.w)) + m) - x; h = Math.min(aperto.h, Math.max(...r.map((q) => q.y + q.h)) + m) - y;
  }
  const k = Math.min(W / w, H / h, 2.2);
  Object.assign(vista, { k, min: Math.min(W / aperto.w, H / aperto.h) * .9, x: W / 2 - (x + w / 2) * k, y: H / 2 - (y + h / 2) * k });
  t.classList.toggle('subito', !!subito); t.style.width = `${aperto.w}px`; t.style.height = `${aperto.h}px`; metti(); f.classList.remove('zoom');
  $('#intero').textContent = interoOn ? 'Solo inventario' : 'Schermo intero'; $('#intero').hidden = !r.length;
}

// Le foto lette da un lettore più vecchio si rileggono quando si aprono, tranne quelle corrette a mano.
const dalVivo = () => S.config.vivo === true, LETTORE = 2, vecchia = (r) => r && r.lettore !== LETTORE && !r.mano && !r.trovati.some((t) => t.certo && t.s < .74);
let giro = 0;
async function apri(s) {
  const mio = ++giro; aperto = s; filtro = null; chiudiMenu(); vai('scan');
  if (!S.storia.includes(s)) S.storia.unshift(s);
  S.storia = S.storia.slice(0, 20);
  // Foto appena fatta: si legge subito dai pixel, senza aspettare che l'immagine compaia nell'app.
  const subito = !s.r && s.schermo && s.w ? leggi(s) : null;
  const im = $('#scatto'); im.src = `/scatti/${s.id}.png`; $('#lavoro').hidden = !!s.r; document.body.classList.toggle('scansiona', !s.r);
  try { await im.decode(); } catch { if (mio === giro) { avviso('Questa immagine non si apre più.', true); $('#lavoro').hidden = true; document.body.classList.remove('scansiona'); } return; }
  if (mio !== giro) return;
  s.w = im.naturalWidth; s.h = im.naturalHeight; disegna(); inquadra(true);
  if (subito) await subito; else if (!s.r) await leggi(s, im);
}
const freschi = new Map(); // pixel della foto appena fatta, arrivati dal programma principale (BGRA)
async function pixel(s, im) {
  const b = freschi.get(s.id); freschi.delete(s.id);
  if (b && b.length === s.w * s.h * 4) { const m = Scanner.memoria(b.length), da = new Uint32Array(b.buffer, b.byteOffset, b.length / 4), a = new Uint32Array(m); for (let i = 0; i < da.length; i++) { const v = da[i]; a[i] = 0xff000000 | (v & 0xff00) | ((v & 0xff) << 16) | ((v >>> 16) & 0xff); } return { data: new Uint8Array(m), rgba: m, width: s.w, height: s.h }; }
  if (!im) { im = new Image(); im.src = `/scatti/${s.id}.png`; await im.decode(); }
  const cv = new OffscreenCanvas(s.w, s.h), c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(im, 0, 0); return c.getImageData(0, 0, s.w, s.h);
}
let coda = Promise.resolve(), ultima = null; // ultima = la foto dello schermo più recente
const leggi = (s, im) => (coda = coda.then(async () => {
  if (s.schermo && !s.cassa && ultima !== s && aperto !== s) { freschi.delete(s.id); return; } // nel frattempo ne è arrivata una più nuova
  if (s.r || !pronto) { if (!pronto) { sulloSchermo(s, 'Sto ancora scaricando le icone, riprova tra poco'); avviso('Sto ancora scaricando le icone: leggo lo screenshot appena finisco.'); } return; }
  const avanza = (p, t) => { if (aperto === s) { $('#lav-barra').style.width = `${Math.round(p * 100)}%`; $('#lav-testo').textContent = t; } };
  avanza(.1, 'Cerco gli oggetti…');
  // Letta mentre il tasto era ancora giù: finché non viene lasciato non si sa se serviva davvero.
  const serve = async () => !s.attesa || await s.attesa;
  const tieni = (r) => { s.r = { trovati: r.trovati, ms: r.ms, scala: r.scala, lettore: LETTORE }; };
  try {
    const chiave = `${s.w}x${s.h}`, dati = await pixel(s, im), r = await Scanner.scansiona(dati, S.config.misure[chiave] || null, avanza, !s.schermo || !!S.rimisura, (p) => { tieni(p); if (!s.cassa) sulloSchermo(s); }); S.rimisura = false; if (s.cassa) s.dati = dati;
    if (!s.r?.mano) { tieni(r); if (!s.cassa && !r.uguale && !(s.zitto && !r.trovati.some((t) => t.id))) sulloSchermo(s); }
    if (r.misurata && Math.abs((S.config.misure[chiave] || 0) / r.scala - 1) > .002) await salva({ misure: { ...S.config.misure, [chiave]: r.scala } });
    if (!await serve()) return;
    if (aperto === s) { disegna(); inquadra(); } if (S.config.suono && !s.cassa && s.r.trovati.some((t) => t.id)) suona();
  } catch (e) {
    if (e.message === 'fermato') { if (!s.r && aperto === s) { aperto = null; document.body.classList.remove('scansiona'); disegna(); } if (aperto === s) { disegna(); inquadra(); } } // tolto dallo schermo prima della fine: si tiene quello che si è già letto
    else if (await serve()) { sulloSchermo(s, 'Non sono riuscito a leggere lo schermo'); avviso(`Non riesco a leggere lo screenshot: ${e.message}`, true); }
  }
  if (!await serve()) return;
  if (s.r && !s.cassa && !(s.zitto && !s.r.trovati.some((t) => t.id))) api.salvaRisultato(s.id, s.r);
  if (aperto === s) { $('#lavoro').hidden = true; document.body.classList.remove('scansiona'); }
}));
const conferme = new Map(); api.suConferma(({ id, ok }) => { conferme.get(id)?.(ok); conferme.delete(id); });
// Foto dello schermo appena fatta. Con Alt (zitto) l'app si muove solo se nella foto c'era davvero un inventario.
async function arriva({ px, ...s }) {
  const cassa = !!Casse.viva;
  if (s.attesa) s.attesa = new Promise((r) => conferme.set(s.id, r));
  if (Casse.viva) { freschi.set(s.id, px); if (!await Casse.arriva(s)) return; } // non aggiunge niente alla cassa: riquadri come sempre
  ultima = s; freschi.clear(); freschi.set(s.id, px);
  if (!s.zitto) return apri(s);
  if (s.r) { sulloSchermo(s); api.salvaRisultato(s.id, s.r); if (S.config.suono) suona(); } else await leggi(s);
  if (s.attesa && !await s.attesa) return; // era Alt+Tab o simili: main.js ha già buttato la foto
  if (!s.r || !s.r.trovati.some((t) => t.id)) { if (pronto) api.sopra({ id: s.id, vuoto: true }); api.eliminaScatto(s.id); return; }
  if (!S.config.sopra && ultima === s) api.trovato();
  // Uguale alla foto di prima (mostra, togli, mostra): nella storia ne basta una.
  const p = S.storia[0], f = (r) => r.trovati.map((t) => `${t.id}${Math.round(t.x / 8)},${Math.round(t.y / 8)}`).sort().join(); if (p?.schermo && p.r && !p.r.mano && f(p.r) === f(s.r)) { S.storia.shift(); api.eliminaScatto(p.id); }
  if (ultima === s && !(cassa && Casse.viva)) apri(s); else S.storia.unshift(s); // con una cassa in corso si resta sulla sua pagina
}
function suona(note = [[660, 0], [990, .09]]) {
  const a = suona.a ||= new AudioContext(), t = a.currentTime;
  for (const [f, d] of note) { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.06, t + d + .01); g.gain.exponentialRampToValueAtTime(.0001, t + d + .22); o.connect(g).connect(a.destination); o.start(t + d); o.stop(t + d + .25); }
}

// ---------- menu su un oggetto ----------
function chiudiMenu() { $('#menu').hidden = true; }
function apriMenu(e, t) {
  e.stopPropagation(); if (trascinato) return;
  const m = $('#menu'), o = PER.get(t.id), regola = S.config.regole[t.id] || null, d = t.id ? verdetto(t.id) : {}, capo = el('div', 'capo');
  capo.append(el('b', '', nome(t.id)), el('small', '', [!t.id ? 'Cerca qui sotto cos\'è e lo imparo' : t.v === 'dubbio' ? 'Non sono sicuro che sia questo' : t.perche, d.set?.length ? `premio ${soldi(Math.max(...d.set.map((c) => c.premio)))}` : '', o?.prezzo ? `vale ${soldi(o.prezzo)}` : ''].filter(Boolean).join(' · ')));
  const voce = (testo, colore, on, fn) => { const b = el('button', on ? 'on' : ''), i = el('i'); i.style.setProperty('--c', colore); b.append(i, testo); b.onclick = fn; return b; };
  const imposta = (r) => async () => { const g = { ...S.config.regole }; if (r) g[t.id] = r; else delete g[t.id]; await salva({ regole: g }); chiudiMenu(); disegna(); };
  const cambia = async (id) => {
    const x = aperto.r.trovati[t.i], s = aperto;
    pulito(x, s.r.scala, id).then(async (png) => { if (!png) return; S.imparate = await api.impara(id, png); await Scanner.carica(CAT.oggetti, S.imparate); avviso(`Imparato: la prossima volta riconosco ${nome(id)} da solo.`); }).catch(() => {});
    x.id = id; x.certo = true; aperto.r.mano = true; api.salvaRisultato(aperto.id, aperto.r); chiudiMenu(); disegna(); };
  const togli = async () => { aperto.r.trovati.splice(t.i, 1); aperto.r.mano = true; api.salvaRisultato(aperto.id, aperto.r); chiudiMenu(); disegna(); };
  m.replaceChildren(capo);
  if (t.id && !t.certo) m.append(voce('Sì, è lui', '#3ddc68', false, () => cambia(t.id)));
  if (t.id) m.append(voce('Decidi tu in automatico', '#8b8e92', !regola, imposta(null)), voce('Tieni sempre', '#3ddc68', regola === 'tieni', imposta('tieni')), voce('Vendi sempre', '#ff4238', regola === 'vendi', imposta('vendi')));
  const inp = el('input'), ris = el('div', 'ris'); inp.placeholder = t.id ? 'Non è questo? Cerca quello giusto' : 'Che oggetto è?'; inp.setAttribute('aria-label', 'Cerca l\'oggetto giusto');
  inp.oninput = () => { const q = inp.value.trim().toLowerCase(); ris.replaceChildren(...(q ? CAT.oggetti.filter((x) => x.nome.toLowerCase().includes(q)).slice(0, 12) : []).map((x) => { const b = el('button'), i = el('img'); i.src = x.icona; i.alt = ''; b.append(i, x.nome); b.onclick = () => cambia(x.id); return b; })); posiziona(); };
  m.append(inp, ris, voce('Qui non c\'è niente, togli il box', '#f4f4ef', false, togli)); m.hidden = false;
  const ax = e.clientX, ay = e.clientY, posiziona = () => { m.style.left = `${Math.max(10, Math.min(innerWidth - m.offsetWidth - 10, ax + 8))}px`; m.style.top = `${Math.max(60, Math.min(innerHeight - m.offsetHeight - 10, ay + 8))}px`; };
  posiziona();
}
document.addEventListener('click', (e) => { if (!e.target.closest('#menu')) chiudiMenu(); });

// ---------- collection ----------
function interruttore(on, etichetta, fn) { const b = el('button', `interr${on ? ' on' : ''}`); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); b.setAttribute('aria-label', etichetta); b.onclick = fn; return b; }
function disegnaCollection() {
  const vista = (dalVivo() && Vivo.ultima) || aperto?.r, ho = new Set(vista ? giudica(vista).filter((t) => t.v !== 'dubbio').map((t) => t.id) : []), liste = [...new Set(CAT.collection.map((c) => c.lista))];
  const cambia = async (ids, on) => { const s = new Set(S.config.spente); ids.forEach((i) => (on ? s.delete(i) : s.add(i))); await salva({ spente: [...s] }); disegnaCollection(); disegna(); };
  $('#coll').replaceChildren(...liste.map((l) => {
    const c = CAT.collection.filter((x) => x.lista === l), on = c.filter((x) => !S.config.spente.includes(x.id)), g = el('div', 'gruppo'), h = el('header'), gr = el('div', 'griglia');
    h.append(el('h2', '', c[0].nomeLista), el('small', '', `${on.length} di ${c.length} attive · ${soldi(c[0].premio)} l'una`), interruttore(on.length > 0, `Tutte le ${c[0].nomeLista}`, () => cambia(c.map((x) => x.id), !on.length)));
    gr.append(...c.map((x) => {
      const att = on.includes(x), s = el('div', `set${att ? '' : ' off'}`), su = el('div', 'su'), t = el('div'), p = el('div', 'pezzi'), n = x.pezzi.filter((q) => ho.has(q.id)).length;
      t.append(el('b', '', `${x.nomeLista} ${x.n}`), el('small', '', n ? `${n} di ${x.pezzi.length} nell'ultimo ${dalVivo() ? 'inventario' : 'screenshot'}` : soldi(x.premio)));
      su.append(t, interruttore(att, `${x.nomeLista} ${x.n}`, () => cambia([x.id], !att)));
      p.append(...x.pezzi.map((q) => { const d = el('div', `pezzo${ho.has(q.id) ? ' ho' : ''}`), i = el('img'); i.src = PER.get(q.id)?.icona || ''; i.alt = q.nome; i.loading = 'lazy'; d.style.setProperty('--rar', PER.get(q.id)?.colore || '#888'); d.title = `${q.nome}${q.q > 1 ? ` ×${q.q}` : ''}`; d.append(i); if (q.q > 1) d.append(el('em', '', `×${q.q}`)); return d; }));
      s.append(su, p); return s;
    }));
    g.append(h, gr); return g;
  }));
}

// ---------- impostazioni ----------
function disegnaImpostazioni() {
  const riga = (t, p, c) => { const r = el('div', 'imp'), d = el('div'); d.append(el('b', '', t), el('p', '', p)); r.append(d, c); return r; };
  const si = (k, t, p) => riga(t, p, interruttore(S.config[k], t, async () => { await salva({ [k]: !S.config[k] }); disegnaImpostazioni(); disegna(); }));
  const tasto = el('button', 'btn', nomeDi(S.config.tasto)); tasto.onclick = () => ascolta(tasto);
  const sel = el('select'); sel.setAttribute('aria-label', 'Schermo del gioco'); for (const [v, t] of [['auto', 'Automatico (dov\'è il mouse)'], ...S.schermi.map((d) => [d.id, `${d.nome} · ${d.dim}`])]) { const o = el('option', '', t); o.value = v; sel.append(o); }
  sel.value = S.config.schermo; if (!sel.value) sel.value = 'auto'; sel.onchange = () => salva({ schermo: sel.value });
  const agg = el('button', 'btn', 'Aggiorna i dati'); agg.onclick = () => api.aggiorna();
  const v = S.versione, ver = el('button', v.stato === 'pronto' ? 'btn nero' : 'btn', v.stato === 'pronto' ? 'Aggiorna' : 'Cerca aggiornamenti'); ver.disabled = !v.attivo || ['controllo', 'scarico'].includes(v.stato); ver.onclick = () => (S.versione.stato === 'pronto' ? api.installa() : api.cercaVersione());
  const tara = el('button', 'btn', 'Rifai la misura'); tara.onclick = async () => { await salva({ misure: {} }); S.rimisura = true; avviso('Fatto: al prossimo screenshot misuro di nuovo la grandezza delle icone.'); };
  $('#imp').replaceChildren(
    riga(`Versione ${v.versione}`, testoVersione(), ver),
    riga(dalVivo() ? 'Tasto dei riquadri' : 'Tasto per lo screenshot', !S.tastoOk ? 'Questo tasto lo sta già usando un altro programma: scegline un altro.' : dalVivo() ? `Accende e spegne i riquadri${S.config.tasto === ALT ? '. Funziona solo dentro il gioco.' : '.'}` : S.config.tasto === ALT ? 'Un tocco mostra i riquadri, un altro li toglie. Funziona solo dentro il gioco e con l\'inventario aperto.' : 'Funziona anche mentre sei nel gioco.', tasto),
    riga('Riquadri dal vivo (overlay)', dalVivo() ? 'Accesi: stanno sopra il gioco e seguono gli oggetti, senza screenshot. Usali a tuo rischio; spegnili per tornare allo screenshot.' : 'Al posto dello screenshot, i riquadri stanno sopra il gioco e seguono gli oggetti mentre scorri e li sposti. A tuo rischio.', interruttore(dalVivo(), 'Riquadri dal vivo', async () => { if (!dalVivo()) return patto(); await salva({ vivo: false }); testi(); disegnaImpostazioni(); })),
    ...(dalVivo() ? [] : [
      riga('Schermo del gioco', 'Quale schermo fotografare.', sel),
      si('sopra', 'Riquadri direttamente sullo schermo', 'Premi il tasto e i riquadri compaiono sullo schermo, sopra lo screenshot. Lo ripremi e spariscono.'),
      ...(S.config.sopra ? [] : [si('davanti', 'Mostra subito il risultato', 'Dopo lo screenshot questa finestra passa davanti al gioco. Se hai due schermi puoi spegnerlo e tenerla sull\'altro.')]),
    ]),
    si('doppioni', 'Vendi i doppioni', 'Se un pezzo da collection ce l\'hai più volte, ne tieni quanti ne servono e gli altri diventano rossi.'),
    si('suono', dalVivo() ? 'Suono delle casse' : 'Suono a lettura finita', dalVivo() ? 'Un piccolo segnale quando aggiungo qualcosa a una cassa.' : 'Un piccolo segnale quando i box sono pronti.'),
    ...(S.avvio == null ? [] : [riga('Avvia con Windows', 'Parte nascosto vicino all\'orologio.', interruttore(S.avvio, 'Avvia con Windows', async () => { S.avvio = !S.avvio; await api.config({ avvio: S.avvio }); disegnaImpostazioni(); }))]),
    riga('Oggetti e collection', S.agg.errore ? `${S.agg.errore}. Uso i dati che ho già.` : CAT ? `${CAT.oggetti.length} oggetti e ${CAT.collection.length} collection, aggiornati ${quando(CAT.aggiornato)}. Si ricontrolla da solo ogni 3 ore.` : 'Li sto scaricando.', agg),
    riga('Riconoscimento', 'Se dopo un aggiornamento del gioco sbaglia tutto, rifai la misura delle icone.', tara),
  );
}
// I riquadri dal vivo sono un overlay: si accendono solo dopo averlo letto e scelto.
function patto() {
  const p = $('#patto'), d = el('div'), r = el('div', 'riga'), scegli = (v) => async () => { p.hidden = true; if (!v) return; await salva({ vivo: true }); testi(); disegnaImpostazioni(); };
  const si = el('button', 'btn nero', 'Accendi a mio rischio'), no = el('button', 'btn', 'No, resto agli screenshot'); si.onclick = scegli(true); no.onclick = scegli(false); r.append(si, no);
  const attento = el('p', 'rischio'); attento.append(el('b', '', 'Usalo a tuo rischio (use at your own risk).'), ' È un overlay. L\'app guarda solo l\'immagine del gioco e non tocca nient\'altro, ma Kefir scrive che gli overlay che danno un vantaggio scorretto possono portare al ban. Che non succeda non te lo può garantire nessuno: se lo accendi, la responsabilità è tua.');
  d.append(el('h2', '', 'Accendere i riquadri dal vivo?'), el('p', '', 'Verde da tenere, rosso da vendere, direttamente sull\'inventario. Seguono gli oggetti quando scorri o li sposti, e mouse e tasti continuano ad andare al gioco.'), attento, r);
  d.setAttribute('role', 'dialog'); p.replaceChildren(d); p.hidden = false; no.focus();
}
function testi() {
  nomiTasto(); $('#spiega').textContent = dalVivo() ? 'I riquadri compaiono sopra il gioco: verde da tenere per le collection, rosso da vendere. Ripremi il tasto per toglierli.' : 'Faccio uno screenshot e ti dico cosa tenere per le collection e cosa vendere.';
}
const quando = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'adesso' : m < 60 ? `${m} min fa` : m < 1440 ? `${Math.round(m / 60)} ore fa` : new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }); };
function ascolta(b) {
  b.classList.add('ascolta'); b.textContent = 'Premi un tasto…';
  let solo = false; // Alt sinistro premuto e lasciato da solo
  const fine = () => { removeEventListener('keydown', su, true); removeEventListener('keyup', giu, true); removeEventListener('mousedown', via, true); disegnaImpostazioni(); };
  const via = (e) => { if (e.target !== b) fine(); };
  const scegli = async (t) => { const r = await api.tasto(t); S.config.tasto = r.tasto; S.tastoOk = r.ok || S.tastoOk; avviso(r.ok ? `Da ora il tasto è ${nomeDi(r.tasto)}` : 'Questo tasto non è disponibile: resta quello di prima.', !r.ok); testi(); fine(); };
  const giu = (e) => { if (e.code === 'AltLeft' && solo) { e.preventDefault(); scegli(ALT); } };
  const su = async (e) => {
    e.preventDefault(); e.stopPropagation(); solo = e.code === 'AltLeft' && !e.ctrlKey && !e.shiftKey;
    if (e.key === 'Escape') return fine();
    if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return;
    const mod = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean), c = e.code;
    const t = /^F\d+$/.test(c) ? c : /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^Numpad\d$/.test(c) ? `num${c.slice(6)}` : { Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Pause: null }[c];
    if (!t) { avviso('Questo tasto non si può usare: prova un F, oppure Ctrl o Alt con una lettera.', true); return; }
    if (!mod.length && /^[A-Z\d]$/.test(t)) { avviso('Una lettera da sola non funzionerebbe più nel gioco: aggiungi Ctrl o Alt.', true); return; }
    await scegli([...mod, t].join('+'));
  };
  addEventListener('keydown', su, true); addEventListener('keyup', giu, true); addEventListener('mousedown', via, true);
}
const nomiTasto = () => document.querySelectorAll('.tasto-nome').forEach((k) => { k.textContent = nomeDi(S.config.tasto); });
const ALT = 'AltSinistro', nomeDi = (t) => (t === ALT ? 'Alt sinistro' : t.replace('Control', 'Ctrl'));

// ---------- pagine, aggiornamento, comandi ----------
function vai(p) {
  for (const x of ['scan', 'casse', 'coll', 'imp']) $(`#p-${x}`).hidden = x !== p;
  document.querySelectorAll('#nav .seg').forEach((b) => { const on = b.dataset.pag === p; b.classList.toggle('attivo', on); b.setAttribute('aria-selected', on); });
  document.body.classList.toggle('lavora', p !== 'scan' || !!aperto);
  if (p === 'casse') Casse.disegna(); if (p === 'coll' && CAT) disegnaCollection(); if (p === 'imp') disegnaImpostazioni(); if (p === 'scan') inquadra(true);
}
function statoDati(t) {
  const a = $('#agg'); a.classList.toggle('gira', S.agg.inCorso); a.classList.toggle('err', !!S.agg.errore);
  $('#agg-testo').textContent = t || (S.agg.errore ? 'Dati non aggiornati' : CAT ? `Dati di ${quando(CAT.aggiornato)}` : 'Scarico i dati…');
}
// Versione dell'app: il tasto in alto compare solo quando ce n'è una nuova.
function statoVersione() {
  const v = S.versione, b = $('#nuova'), pronta = v.stato === 'pronto'; b.hidden = !pronta && v.stato !== 'scarico';
  b.disabled = !pronta; b.textContent = pronta ? `Aggiorna alla ${v.nuova}` : `Scarico la ${v.nuova} · ${v.pct}%`;
}
const testoVersione = () => { const v = S.versione; return !v.attivo ? 'Gli aggiornamenti funzionano solo nell\'app installata.' : { controllo: 'Controllo se ce n\'è una nuova…', ultima: 'Hai l\'ultima versione.', scarico: `Sto scaricando la ${v.nuova}: ${v.pct}%.`, pronto: `La ${v.nuova} è pronta: premi Aggiorna e l'app si riapre da sola già aggiornata.`, errore: 'Non riesco a controllare: guarda la connessione e riprova.' }[v.stato] || 'Controllo da solo ogni 3 ore.'; };
async function usa(cat, ricarica) {
  if (!cat) return;
  CAT = cat; for (const o of CAT.oggetti) o.icona = `/icone/${o.id}.webp?${encodeURIComponent((o.tag || '').replace(/\W/g, ''))}`;
  PER = new Map(CAT.oggetti.map((o) => [o.id, o])); DOVE = new Map();
  for (const c of CAT.collection) for (const p of c.pezzi) DOVE.set(p.id, [...(DOVE.get(p.id) || []), c]);
  statoDati(); if (ricarica || !pronto) { await Scanner.carica(CAT.oggetti, S.imparate); pronto = true; }
  disegna(); if (!$('#p-coll').hidden) disegnaCollection(); if (Casse.visibile()) Casse.disegna();
  if (aperto && !aperto.r) apri(aperto);
}
async function immagine(blob) { const s = await api.importa(await blob.arrayBuffer()); if (s) return Casse.visibile() ? Casse.daFoto(s) : void apri(s); else avviso('Questo file non è un\'immagine che so leggere.', true); }

document.querySelectorAll('[data-win]').forEach((b) => { b.onclick = () => api.finestra(b.dataset.win); });
document.querySelectorAll('#nav .seg').forEach((b) => { b.onclick = () => vai(b.dataset.pag); });
document.querySelectorAll('[data-fai]').forEach((b) => { b.onclick = async (e) => { if (b.dataset.fai === 'scatta') { FX.scoppio(e.clientX, e.clientY); api.scatta(); } else { const s = await api.apriFile(); if (s) apri(s); } }; });
$('#foto').addEventListener('wheel', zoom, { passive: false }); $('#foto').addEventListener('mousedown', sposta); $('#foto').ondblclick = () => inquadra();
$('#intero').onclick = () => { interoOn = !interoOn; inquadra(); };
$('#agg').onclick = () => api.aggiorna(); $('#nuova').onclick = () => api.installa();
api.suVersione((v) => { const prima = S?.versione.stato; if (!S) return; S.versione = v; statoVersione(); if (!$('#p-imp').hidden) disegnaImpostazioni(); if (v.stato === 'pronto' && prima !== 'pronto') avviso(`È pronta la versione ${v.nuova}: premi Aggiorna in alto.`); });
addEventListener('resize', () => { inquadra(true); chiudiMenu(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') chiudiMenu(); });
addEventListener('paste', (e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) immagine(f); else if (e.target.tagName !== 'INPUT') avviso('Negli appunti non c\'è un\'immagine.', true); });
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('trascina'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('trascina'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('trascina'); const f = [...e.dataTransfer.files]; if (Casse.visibile()) (async () => { for (const x of f.slice(0, 15)) await immagine(x); })(); else if (f[0]) immagine(f[0]); });
api.suScatto(arriva); api.suFerma(() => { if (!Casse.viva) Scanner.ferma(); });
api.suErrore((t) => avviso(t, true));
api.suAvanza(({ t }) => { S.agg.inCorso = true; statoDati(t); });
api.suCatalogo(async (m) => {
  S.agg = m.agg;
  if (m.cambiato || !CAT) await usa(m.catalogo, true); else if (m.catalogo) CAT.aggiornato = m.catalogo.aggiornato;
  statoDati(); if (!$('#p-imp').hidden) disegnaImpostazioni();
  if (m.nuovi.length) avviso(`Nuovi oggetti nel gioco: ${m.nuovi.slice(0, 4).join(', ')}${m.nuovi.length > 4 ? ` e altri ${m.nuovi.length - 4}` : ''}`);
});
setInterval(() => S && !S.agg.inCorso && statoDati(), 60000);
window.avvio = (async () => { S = await api.stato(); for (const s of S.storia) if (vecchia(s.r)) s.r = null; testi(); statoDati(); statoVersione(); await document.fonts.ready; vai('scan'); disegna(); if (!S.tastoOk) S.tastoOk = (await api.stato()).tastoOk; await usa(S.catalogo); statoDati(); })();
