// Scheda «Casse»: si fotografa una cassa a pezzi, scorrendo, e qui si vede tutto insieme: cosa c'è, quali collection sono pronte e cosa manca.
const Casse = (() => {
  let scelta = null, viva = null, vista = 'mappa', sospesa = null, detto = null, sfoglia = false, sicuro = null;
  const lista = () => S.casse, cassa = (id = scelta) => lista().find((c) => c.id === id) || null;
  const salva = () => api.salvaCasse(lista()), PAUSA = 3 * 60000;
  // Una cassa lasciata a metà non resta in corso per sempre: dopo un po' il tasto torna a mostrare i riquadri.
  const attiva = (id) => { if (!!id !== !!viva) api.cassa(!!id); viva = id; clearTimeout(attiva.t); if (id) attiva.t = setTimeout(() => { attiva(null); sospesa = null; detto = null; if (visibile()) disegna(); }, PAUSA); };
  const info = (id) => ({ arma: PER.get(id)?.gruppo === 'weapons' });
  const visibile = () => !$('#p-casse').hidden;
  const btn = (testo, fn, classe = 'btn') => { const b = el('button', classe, testo); b.onclick = fn; return b; };
  // I tasti che cancellano chiedono conferma sul tasto stesso.
  const conferma = (chiave, testo, fn) => btn(sicuro === chiave ? 'Sicuro? Premi ancora' : testo, () => { if (sicuro === chiave) { sicuro = null; clearTimeout(conferma.t); fn(); } else { sicuro = chiave; clearTimeout(conferma.t); conferma.t = setTimeout(() => { sicuro = null; if (visibile()) disegna(); }, 3500); disegna(); } }, `btn${sicuro === chiave ? ' rosso' : ''}`);

  // ---------- acquisizione ----------
  function nuova() {
    let n = 1; while (lista().some((c) => c.nome === `Cassa ${n}`)) n++;
    const c = Cassa.nuova(String(Date.now()), `Cassa ${n}`); lista().push(c); scelta = c.id; sospesa = null; detto = null; attiva(c.id); salva(); return c;
  }
  const NOTE = { ok: [[660, 0], [990, .09]], fine: [[660, 0], [880, .09], [1320, .18]] };
  function esito(tipo, testo) { detto = { tipo, testo }; if (S.config.suono && NOTE[tipo]) suona(NOTE[tipo]); if (visibile()) disegna(); }
  // Totale contato da noi, confrontabile con quello del gioco solo se di ogni oggetto si sa il prezzo.
  function totale(c) {
    const s = Cassa.somma([c]); let v = s.soldi, sicuro = !s.dubbi; for (const [id, n] of s.pezzi) { const p = PER.get(id)?.prezzo; if (p) v += p * n; else sicuro = false; }
    return { v, sicuro };
  }
  const intera = (c) => { if (!c.foto) return false; const t = totale(c); return (t.sicuro && c.valore != null && t.v === c.valore) || (!!c.righe && !Cassa.buchi(c).length); };
  function manca(c) {
    const b = Cassa.buchi(c); if (!b.length) return ''; const p = [];
    if (b[0][0] === 0) p.push('la parte in alto'); if (b.some(([a, z]) => a > 0 && z < c.righe - 1)) p.push('un pezzo in mezzo'); if (b[b.length - 1][1] === c.righe - 1) p.push('la parte in fondo');
    return p.length > 1 ? `${p.slice(0, -1).join(', ')} e ${p[p.length - 1]}` : p[0];
  }
  function aggiungi(dati, r) {
    const c = cassa(viva); if (!c) return; attiva(viva);
    const f = Cassa.foto(dati, r, info); if (!f) return esito('no', 'In questa foto non vedo una cassa aperta.');
    const e = Cassa.unisci(c, f); scelta = c.id;
    if (e.esito === 'diversa') { sospesa = f; return void esito('no', 'Questa foto non combacia con la cassa che stai fotografando.'); }
    if (e.esito === 'dove') return esito('no', 'Non capisco che punto della cassa è: lascia in vista almeno una fila già fotografata.');
    sospesa = null; salva();
    if (intera(c)) return esito('fine', 'Cassa completa!');
    const agg = e.esito === 'uguale' ? 'Questa parte l\'avevo già.' : `${e.nuovi} ${e.nuovi === 1 ? 'oggetto aggiunto' : 'oggetti aggiunti'}.`;
    if (!c.righe) return esito('ok', `${agg} Nella foto non si vede la barra di scorrimento, quindi non so se la cassa continua.`);
    esito(e.esito === 'uguale' ? 'gia' : 'ok', e.esito === 'uguale' ? `Questa parte l'avevo già. Manca ${manca(c)}.` : `${e.nuovi} ${e.nuovi === 1 ? 'oggetto aggiunto' : 'oggetti aggiunti'}. Manca ${manca(c)}: scorri e fai un'altra foto.`);
  }
  // Foto fatta col tasto mentre si fotografa una cassa. Se aggiunge qualcosa basta un suono e la foto si butta; se no torna true e si vedono i riquadri come sempre.
  async function arriva(s) {
    const c = cassa(viva); if (c && intera(c)) { finita(); return true; } // già completa: il tasto torna quello di sempre
    s.cassa = true; await leggi(s); s.cassa = false; const dati = s.dati; s.dati = null; if (s.attesa && !await s.attesa) return false;
    if (!s.r?.trovati.some((t) => t.id) || !dati) { if (pronto) api.sopra({ id: s.id, vuoto: true }); api.eliminaScatto(s.id); return false; }
    const prima = c && c.viste.length + c.oggetti.length, nome = c?.id; aggiungi(dati, s.r); const x = cassa(nome);
    if (!x || x.viste.length + x.oggetti.length === prima) return true;
    api.sopra({ id: s.id, vuoto: true }); api.eliminaScatto(s.id); if (intera(x)) finita(); return false;
  }
  // Riquadri dal vivo: mentre si scorre, ogni schermata ferma arriva qui da sola.
  function dalVivo(dati, r) {
    const c = cassa(viva); if (!c) return; if (intera(c)) return finita();
    const f = Cassa.foto(dati, r, info); if (!f || (f.borsa && !c.borsa)) return; // solo la borsa aperta: si aspetta la cassa
    // Un oggetto che c'era e ora non si vede: se la sua casella non è vuota è solo coperto (dal mouse, da un riquadro d'aiuto) e resta.
    const px = (o) => [f.x0 + o.c * f.P, f.y0 + (o.r - f.base) * f.P];
    if (f.sicura) for (const o of c.oggetti) {
      if (o.r < f.prima || o.r + o.h - 1 > f.ultima || f.oggetti.some((x) => x.c < o.c + o.w && o.c < x.c + x.w && x.r < o.r + o.h && o.r < x.r + x.h)) continue;
      const [x, y] = px(o); let pieno = false; for (let i = 0; i < o.w; i++) for (let j = 0; j < o.h; j++) pieno ||= Veloce.moto(dati.data, dati.width, dati.height, x + i * f.P, y + j * f.P, f.P) > .055; if (pieno) f.oggetti.push({ ...o });
    }
    const prima = c.viste.length + c.oggetti.length, e = Cassa.unisci(c, f);
    if (e.esito === 'diversa') { sospesa = f; detto = { tipo: 'no', testo: 'Quello che vedo non combacia con la cassa che stai contando.' }; if (visibile()) disegna(); return; }
    if (e.esito === 'dove') return; sospesa = null; salva(); scelta = c.id;
    if (intera(c)) { finita(); return esito('fine', 'Cassa completa!'); }
    attiva(viva); if (c.viste.length + c.oggetti.length > prima) esito('ok', `${e.nuovi} ${e.nuovi === 1 ? 'oggetto aggiunto' : 'oggetti aggiunti'}.${c.righe ? ` Manca ${manca(c)}.` : ''}`);
  }
  function finita() { attiva(null); sospesa = null; detto = null; sfoglia = false; if (visibile()) disegna(); }
  // Foto già fatta, incollata o aperta da un file.
  async function daFoto(s) {
    if (!cassa(viva)) nuova(); detto = { tipo: 'ok', testo: 'Leggo la foto…' }; disegna();
    try {
      const im = new Image(); im.src = `/scatti/${s.id}.png`; await im.decode(); s.w = im.naturalWidth; s.h = im.naturalHeight;
      if (!s.r) { s.cassa = true; await leggi(s, im); s.cassa = false; if (s.r) api.salvaRisultato(s.id, s.r); }
      const dati = s.dati || await pixel(s, im); s.dati = null; if (!S.storia.includes(s)) { S.storia.unshift(s); S.storia = S.storia.slice(0, 20); }
      if (s.r?.trovati.some((t) => t.id)) aggiungi(dati, s.r); else esito('no', 'In questa foto non vedo una cassa aperta.');
    } catch (e) { esito('no', `Non riesco a leggere questa foto: ${e.message}`); }
  }

  // ---------- pagina ----------
  const icona = (id, extra = '') => { const i = el('img', extra); i.src = PER.get(id)?.icona || ''; i.alt = ''; i.draggable = false; return i; };
  const accendi = (ids) => { const m = $('#mappa'); if (!m) return; m.classList.toggle('fuoco', !!ids); m.querySelectorAll('.ogg').forEach((o) => o.classList.toggle('su', !!ids && ids.includes(o.dataset.id))); };

  function mappa(c) {
    const m = el('div', 'mappa'), ultima = Math.max(-1, ...c.oggetti.map((o) => o.r + o.h - 1)), viste = new Set(c.viste), tutto = intera(c), fine = Math.max(ultima, tutto ? ultima : (c.righe || 1) - 1, 2);
    m.id = 'mappa'; m.style.setProperty('--file', fine + 1);
    if (!tutto) for (const [a, b] of Cassa.buchi(c)) { const d = el('div', 'ignota', b - a > 0 ? 'Non ancora vista' : ''); d.style.setProperty('--r', a); d.style.setProperty('--h', b - a + 1); m.append(d); }
    c.oggetti.forEach((o, i) => {
      const v = !o.id || !o.certo ? 'dubbio' : verdetto(o.id).v, d = el('button', `ogg ${v}`), p = PER.get(o.id); d.dataset.id = o.id || '';
      for (const [k, x] of [['--c0', o.c], ['--r', o.r], ['--w', o.w], ['--h', o.h]]) d.style.setProperty(k, x); d.style.setProperty('--rar', p?.colore || '#888');
      if (o.id) d.append(icona(o.id)); else d.append(el('span', 'boh', '?')); const n = o.soldi != null ? soldi(o.soldi) : o.q > 1 ? String(o.q) : ''; if (n) d.append(el('em', o.soldi != null ? 'cifra' : '', n));
      d.title = `${o.id ? nome(o.id) : 'Non lo riconosco'}${o.q > 1 ? ` ×${o.q}` : ''}${o.id ? ` · ${verdetto(o.id).perche}` : ''}`; d.setAttribute('aria-label', d.title); d.onclick = (e) => menu(e, c, i); m.append(d);
    });
    return m;
  }
  function elenco(casse) {
    const s = Cassa.somma(casse), l = el('div', 'elenco'), righe = [...s.pezzi].map(([id, n]) => ({ id, n, ...verdetto(id), tot: (PER.get(id)?.prezzo || 0) * n }));
    const peso = { tieni: 0, vendi: 1, altro: 2 }; righe.sort((a, b) => peso[a.v] - peso[b.v] || b.tot - a.tot); let ora = null;
    for (const x of righe) {
      if (x.v !== ora) { ora = x.v; l.append(el('h3', '', { tieni: 'Per le collection', vendi: 'Da vendere', altro: 'Altro' }[ora])); }
      const b = el('div', `voce ${x.v}`), ic = el('span', 'ico'), t = el('span'); b.style.setProperty('--rar', PER.get(x.id)?.colore || '#888'); ic.append(icona(x.id));
      const dove = casse.length > 1 ? casse.filter((c) => c.oggetti.some((o) => o.id === x.id && o.certo)).map((c) => c.nome).join(', ') : x.perche;
      t.append(el('b', '', `${nome(x.id)}${x.n > 1 ? ` ×${x.n}` : ''}`), el('small', '', dove)); b.append(ic, t, el('span', 'dx', x.tot ? soldi(x.tot) : '')); l.append(b);
    }
    if (s.soldi) { l.append(el('h3', '', 'Contanti'), el('div', 'contanti', soldi(s.soldi))); }
    if (!righe.length && !s.soldi) l.append(el('p', 'nulla', 'Qui non c\'è ancora niente.'));
    return l;
  }
  function pezzi(x, serve) { // i pezzi di una collection: accesi quelli che ci sono, spenti quelli che mancano
    const p = el('div', 'pz'); for (const q of x) { const d = el('div', `pezzo${q.ho >= q.q ? ' ho' : ' no'}`); d.style.setProperty('--rar', PER.get(q.id)?.colore || '#888'); d.title = `${q.nome}${q.ho >= q.q ? '' : ' (manca)'}`; d.append(icona(q.id)); if (q.q > 1) d.append(el('em', '', serve ? `${q.ho}/${q.q}` : `×${q.q}`)); p.append(d); } return p;
  }
  const lega = (d, c) => { const ids = c.pezzi.map((p) => p.id); d.onmouseenter = () => accendi(ids); d.onmouseleave = () => accendi(null); return d; };
  function collezioni(k) {
    const box = el('div', 'colz'), nomeC = (c) => `${c.nomeLista} ${c.n}`, titolo = (t, s) => { const h = el('h3', '', t); if (s) h.append(el('small', '', s)); box.append(h); };
    if (k.pronte.length) {
      titolo('Pronte da consegnare');
      for (const x of k.pronte) { const d = lega(el('div', 'cz piena'), x.c), t = el('div', 'nm'); t.append(el('b', '', nomeC(x.c) + (x.n > 1 ? ` ×${x.n}` : '')), el('small', '', x.n > 1 ? `${soldi(x.c.premio)} l'una` : 'Hai tutti i pezzi')); d.append(t, pezzi(x.c.pezzi.map((p) => ({ ...p, ho: p.q }))), el('strong', '', soldi(x.valore))); box.append(d); }
    }
    const una = k.altre.filter((x) => x.quanti === 1 && x.avanti > 0), meta = k.altre.filter((x) => x.quanti > 1 && x.avanti > 0), zero = k.altre.filter((x) => !x.avanti && !x.fatte);
    const riga = (x) => {
      const d = lega(el('div', 'cz'), x.c), t = el('div', 'nm'), m = x.mancano, nomi = m.map((p) => (p.q > 1 ? `${p.q - p.ho} ${p.nome}` : p.nome)).join(', ');
      t.append(el('b', '', x.quanti === 1 ? `Manca ${nomi}` : nomeC(x.c)), el('small', '', x.quanti === 1 ? `${x.fatte ? 'per farne un\'altra di' : 'per'} ${nomeC(x.c)}` : `Mancano ${nomi}`)); t.title = nomi;
      d.append(t, pezzi(x.pezzi, true), el('strong', '', soldi(x.c.premio))); return d;
    };
    if (una.length) { titolo('Manca un solo pezzo', 'le più vicine'); una.forEach((x) => box.append(riga(x))); }
    if (meta.length) { titolo('Iniziate'); meta.forEach((x) => box.append(riga(x))); }
    if (!k.pronte.length && !una.length && !meta.length) box.append(el('p', 'nulla', 'Qui dentro non c\'è nessun pezzo da collection.'));
    if (zero.length) { const d = el('details'), s = el('summary', '', zero.length === 1 ? '1 collection ancora da iniziare' : `${zero.length} collection ancora da iniziare`); d.append(s, ...zero.map(riga)); box.append(d); }
    if (S.config.spente.length) box.append(el('p', 'nota', `Non conto le ${S.config.spente.length} collection che hai spento nella pagina Collection.`));
    return box;
  }
  function tessere(casse, k) {
    const t = (classe, titolo, valore, sotto) => { const d = el('div', `tess ${classe}`); d.append(el('span', '', titolo), el('b', '', valore), el('small', '', sotto)); return d; };
    let vendi = 0; for (const [id, n] of k.pezzi) if (verdetto(id).v === 'vendi') vendi += (PER.get(id)?.prezzo || 0) * n;
    const gioco = casse.every((c) => c.valore != null) ? casse.reduce((a, c) => a + c.valore, 0) : null, conti = casse.map(totale), mio = conti.reduce((a, x) => a + x.v, 0), uguale = gioco != null && conti.every((x) => x.sicuro) && mio === gioco;
    const g = el('div', 'tessere');
    g.append(t(k.quante ? 'lime' : '', 'Collection pronte', soldi(k.valore), k.quante ? `${k.quante} da consegnare` : 'ancora nessuna'),
      t('', 'Oggetti', k.n.toLocaleString('en-US'), k.dubbi ? `più ${k.dubbi} da controllare` : k.soldi ? `più ${soldi(k.soldi)} in contanti` : `${k.pezzi.size} tipi diversi`),
      t('ros', 'Da vendere', soldi(vendi), 'non servono alle collection'),
      t(uguale ? 'ver' : '', 'Valore nel gioco', gioco == null ? '–' : soldi(gioco), uguale ? 'combacia: ho contato tutto' : gioco == null ? 'non l\'ho letto' : casse.every(intera) ? 'scritto in cima alla cassa' : `contati finora ${soldi(mio)}`));
    return g;
  }
  function acquisizione(c) {
    const d = el('div', 'acq'), t = el('div', 'acq-t'), tasto = nomeDi(S.config.tasto);
    t.append(el('b', '', c.foto ? 'Continua a scorrere' : 'Apri la cassa nel gioco'), el('p', '', S.config.vivo === true ? 'Scorri fino in fondo fermandoti un attimo a ogni schermata: conto da solo, l\'ordine non importa. Senti un suono quando aggiungo qualcosa.' : c.foto ? `Scorri un po' più in giù e ripremi ${tasto}. L'ordine non conta.` : `Premi ${tasto}, scorri e ripremilo, fino in fondo. Senti un suono per ogni foto aggiunta. Se una foto non aggiunge niente vedi i riquadri come sempre, e a cassa completa si chiude da sola.`));
    if (detto) t.append(el('p', `detto ${detto.tipo}`, detto.testo));
    if (sospesa) {
      const r = el('div', 'riga'), f = sospesa, metti = (x) => { Cassa.unisci(x, f); sospesa = null; detto = { tipo: 'ok', testo: `${x.oggetti.length} oggetti aggiunti.` }; salva(); disegna(); };
      r.append(btn('È un\'altra cassa', () => metti(nuova())), btn('È questa, ma ho spostato la roba', () => { Object.assign(c, { ...Cassa.nuova(c.id, c.nome), creata: c.creata }); metti(c); }), btn('Ignora la foto', () => { sospesa = null; detto = null; disegna(); })); t.append(r);
    }
    if (c.righe) { const b = el('div', 'avanza'), v = new Set(c.viste), tutto = intera(c); b.title = tutto ? 'Cassa completa' : `Manca ${manca(c)}`; for (let r = 0; r < c.righe; r++) b.append(el('i', v.has(r) || tutto ? 'si' : '')); t.append(b); }
    const lato = el('div', 'acq-b'); lato.append(btn('Ho finito', () => { attiva(null); sospesa = null; detto = null; sfoglia = false; if (!c.foto) togli(c); disegna(); }, 'btn nero'), btn(sfoglia ? 'Chiudi le foto' : 'Usa foto già fatte', () => { sfoglia = !sfoglia; disegna(); }));
    d.append(t, lato);
    if (sfoglia) { const s = el('div', 'gia'); s.append(...S.storia.map((x) => { const b = el('button', 'mini'); b.style.backgroundImage = `url(/scatti/${x.id}.png)`; b.title = new Date(x.quando).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); b.onclick = () => daFoto(x); return b; }), btn('Apri immagini', async () => { for (const x of await api.apriFile(true) || []) await daFoto(x); })); d.append(s); }
    return d;
  }
  function togli(c) { S.casse = lista().filter((x) => x !== c); if (viva === c.id) attiva(null); if (scelta === c.id) scelta = S.casse[S.casse.length - 1]?.id || null; salva(); }

  function disegna() {
    const p = $('#casse'); if (!CAT) return; const tutte = lista().filter((c) => c.foto);
    if (scelta === 'tutte' ? tutte.length < 2 : !cassa()) scelta = lista()[lista().length - 1]?.id || null;
    const alto = $('#p-casse').scrollTop, c = scelta === 'tutte' ? null : cassa(), quali = c ? [c] : tutte;
    if (!lista().length) {
      const v = el('div', 'vuoto'), r = el('div', 'riga'); r.append(btn('Nuova cassa', () => { nuova(); disegna(); }, 'btn nero'), btn('Usa foto già fatte', () => { nuova(); sfoglia = true; disegna(); }));
      v.append(el('h1', '', 'Conta una cassa intera'), el('p', '', `${S.config.vivo === true ? 'Scorri la cassa dall\'alto in basso: la conto mentre scorri' : 'Fai qualche foto scorrendo dall\'alto in basso: le unisco'} e ti dico quali collection hai pronte, quanto valgono e cosa ti manca.`), r); p.replaceChildren(v); return;
    }
    const su = el('div', 'casse-su'), chip = (id, t, s) => { const b = btn(t, () => { scelta = id; sicuro = null; disegna(); }, `chip${scelta === id ? ' on' : ''}`); if (s) b.append(el('small', '', s)); return b; };
    su.append(...(tutte.length > 1 ? [chip('tutte', 'Tutte insieme')] : []), ...lista().map((x) => chip(x.id, x.nome, x.id === viva ? 'in corso' : '')), btn('Nuova cassa', () => { if (cassa(viva) && !cassa(viva).foto) scelta = viva; else nuova(); disegna(); }, 'btn'));
    const fuori = [su];
    if (c) {
      const h = el('div', 'cassa-h'), n = el('input', 'nome'); n.value = c.nome; n.maxLength = 40; n.setAttribute('aria-label', 'Nome della cassa'); n.onchange = () => { c.nome = n.value.trim() || c.nome; salva(); disegna(); }; n.onkeydown = (e) => { if (e.key === 'Enter') n.blur(); };
      const d = el('div', 'dati'); d.append(n, el('small', '', c.foto ? `${S.config.vivo === true ? '' : `${c.foto} foto · `}${quando(c.quando)}${intera(c) ? ' · completa' : c.righe ? ` · manca ${manca(c)}` : ''}` : 'ancora vuota')); h.append(d);
      if (viva !== c.id) h.append(btn(intera(c) ? 'Riprendi' : 'Continua', () => { sospesa = null; detto = null; attiva(c.id); disegna(); }));
      if (c.foto) h.append(conferma(`rifai${c.id}`, 'Rifai da capo', () => { Object.assign(c, { ...Cassa.nuova(c.id, c.nome), creata: c.creata }); delete c.borsa; sospesa = null; detto = null; attiva(c.id); salva(); disegna(); }));
      h.append(conferma(`via${c.id}`, 'Elimina', () => { togli(c); disegna(); })); fuori.push(h);
      if (viva === c.id) fuori.push(acquisizione(c));
    }
    if (quali.some((x) => x.foto)) {
      const k = Cassa.conti(quali, accese()), corpo = el('div', 'cassa-corpo'), sin = el('div', 'sin'), sc = el('div', 'scelta'), qui = c ? vista : 'elenco';
      if (c) for (const [v, t] of [['mappa', 'Cassa'], ['elenco', 'Elenco']]) sc.append(btn(t, () => { vista = v; disegna(); }, `chip${qui === v ? ' on' : ''}`)); else sc.append(el('h3', '', 'Tutto quello che hai'));
      sin.append(sc, qui === 'mappa' ? mappa(c) : elenco(quali)); corpo.append(sin, collezioni(k)); fuori.push(tessere(quali, k), corpo);
    }
    p.replaceChildren(...fuori); $('#p-casse').scrollTop = alto;
  }

  // Correzioni a mano su un oggetto della cassa.
  function menu(e, c, i) {
    e.stopPropagation(); const o = c.oggetti[i], m = $('#menu'), capo = el('div', 'capo'), fatto = () => { o.mano = true; salva(); disegna(); };
    capo.append(el('b', '', o.id ? nome(o.id) : 'Non lo riconosco'), el('small', '', o.id ? [verdetto(o.id).perche, PER.get(o.id)?.prezzo && `vale ${soldi(PER.get(o.id).prezzo)}`].filter(Boolean).join(' · ') : 'Cerca qui sotto cos\'è'));
    const inp = el('input'), ris = el('div', 'ris'); inp.placeholder = o.id ? 'Non è questo? Cerca quello giusto' : 'Che oggetto è?'; inp.setAttribute('aria-label', 'Cerca l\'oggetto giusto');
    const posiziona = () => { m.style.left = `${Math.max(10, Math.min(innerWidth - m.offsetWidth - 10, e.clientX + 8))}px`; m.style.top = `${Math.max(60, Math.min(innerHeight - m.offsetHeight - 10, e.clientY + 8))}px`; };
    inp.oninput = () => { const q = inp.value.trim().toLowerCase(); ris.replaceChildren(...(q ? CAT.oggetti.filter((x) => x.nome.toLowerCase().includes(q)).slice(0, 12) : []).map((x) => { const b = el('button'); b.append(icona(x.id), x.nome); b.onclick = () => { o.id = x.id; o.certo = true; if (!/^cash/.test(x.id)) delete o.soldi; chiudiMenu(); fatto(); }; return b; })); posiziona(); };
    m.replaceChildren(capo);
    if (o.id && o.soldi == null) { const r = el('div', 'quanti'), n = el('b', '', `×${o.q}`), piu = (d) => () => { o.q = Math.max(1, o.q + d); n.textContent = `×${o.q}`; fatto(); }; r.append(el('span', '', 'Quantità'), btn('−', piu(-1), ''), n, btn('+', piu(1), '')); r.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-label', k ? 'Uno in più' : 'Uno in meno')); r.onclick = (x) => x.stopPropagation(); m.append(r); }
    m.append(inp, ris, btn('Togli dalla cassa', () => { c.oggetti.splice(c.oggetti.indexOf(o), 1); chiudiMenu(); salva(); disegna(); }, '')); m.hidden = false; posiziona();
  }
  return { disegna, arriva, dalVivo, daFoto, visibile, get viva() { return viva; }, prova: { nuova, aggiungi, scegli: (id) => { scelta = id; disegna(); }, vista: (v) => { vista = v; disegna(); }, finisci: () => { attiva(null); detto = null; disegna(); } } };
})();
