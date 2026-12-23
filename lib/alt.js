// Alt sinistro da solo come tasto. Vale solo un tocco secco: Alt+Tab, Alt+F4 e simili non contano, e nemmeno Alt Gr.
const ALT = 0xA4, SUOI = new Set([0x12, 0xA4, 0xA5]), MASSIMO = 600;
// giu(vk) = tasto premuto?; vale() = si può usare adesso?; inizio() = appena premuto; tocco(valore di inizio) = lasciato, era un tocco; via(valore di inizio) = non era un tocco.
module.exports = ({ giu, vale, inizio, tocco, via, ora = Date.now }) => {
  let timer = null, premuto = null;
  const lascia = () => { if (premuto?.ok) { premuto.ok = false; via?.(premuto.dato); premuto.dato = null; } };
  function passo() {
    const g = giu(ALT);
    if (g && !premuto) { premuto = { ok: false, t: ora() }; if (!vale()) return; const gia = new Set(); for (let k = 1; k < 255; k++) if (!SUOI.has(k) && giu(k)) gia.add(k); premuto = { ok: true, t: ora(), gia, dato: inizio?.() }; return; }
    if (g && premuto.ok) { for (let k = 1; k < 255; k++) if (!SUOI.has(k) && giu(k)) { if (!premuto.gia.has(k)) return lascia(); } else premuto.gia.delete(k); if (ora() - premuto.t >= MASSIMO) lascia(); return; }
    if (!g && premuto) { const p = premuto; premuto = null; if (p.ok) tocco(p.dato); }
  }
  return { avvia() { premuto = giu(ALT) ? { ok: false, t: 0 } : null; timer ||= setInterval(passo, 6); return true; }, ferma() { clearInterval(timer); timer = null; lascia(); premuto = null; }, passo };
};
