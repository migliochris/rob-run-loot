// La foto dello schermo con i riquadri sopra. È una finestra normale e opaca: sotto non si vede né si tocca niente del gioco.
const $ = (s) => document.querySelector(s);
const el = (tag, classe, testo) => { const e = document.createElement(tag); if (classe) e.className = classe; if (testo != null) e.textContent = testo; return e; };
const dati = new URLSearchParams(location.search); let id = null, tasto = 'Esc';
async function mostra(m) { ({ id, tasto } = m); $('#box').replaceChildren(); $('#box').classList.remove('calmo'); $('#targa').hidden = true; $('#pillola').textContent = 'Cerco gli oggetti…'; const f = $('#foto'); f.src = `/scatti/${id}.png`; try { await f.decode(); } catch { /* si chiude con un tasto */ } api.sopraPronta(m.id); }
api.suFoto(mostra); if (dati.get('id')) mostra({ id: dati.get('id'), tasto: dati.get('tasto') || 'Esc' });

api.suSopra((m) => {
  if (m.id !== id) return;
  const p = $('#pillola'), chiudi = el('small', '', `${tasto} per togliere`);
  if (m.errore) { p.replaceChildren(m.errore, chiudi); return; }
  const kx = innerWidth / m.w, ky = innerHeight / m.h, n = (v) => m.box.filter((b) => b.v === v).length;
  $('#box').classList.toggle('calmo', $('#box').childElementCount > 0); // ritocco di riquadri già mostrati: niente animazione
  $('#box').replaceChildren(...m.box.map((b) => {
    const e = el('div', `b ${b.v}`); e.style.cssText = `left:${b.x * kx}px;top:${b.y * ky}px;width:${b.w * kx}px;height:${b.h * ky}px`;
    e.onmouseenter = () => {
      const t = $('#targa'), r = e.getBoundingClientRect(); t.replaceChildren(el('b', '', b.nome), el('small', '', b.testo)); t.style.setProperty('--c', getComputedStyle(e).getPropertyValue('--c')); t.hidden = false;
      t.style.left = `${Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, r.left))}px`; t.style.top = `${r.top > t.offsetHeight + 14 ? r.top - t.offsetHeight - 8 : r.bottom + 8}px`;
    };
    e.onmouseleave = () => { $('#targa').hidden = true; };
    return e;
  }));
  const voce = (c, t, q) => { const s = el('span', c); s.append(el('i'), `${t} ${q}`); return s; };
  if (!m.box.length) p.replaceChildren('Nessun oggetto trovato: apri l\'inventario', chiudi);
  else p.replaceChildren(...[voce('t', 'Tieni', n('tieni')), voce('v', 'Vendi', n('vendi')), n('dubbio') && voce('f', 'Da controllare', n('dubbio')), chiudi].filter(Boolean));
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') api.chiudiSopra(); });
