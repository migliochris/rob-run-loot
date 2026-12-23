// Sabbia portata dal vento sul deserto, e schegge a ogni clic importante (FX.scoppio). Ferma quando la finestra non è in primo piano.
(() => {
  const cv = document.getElementById('fx'), c = cv.getContext('2d'), calmo = matchMedia('(prefers-reduced-motion: reduce)');
  const caso = (a, b) => a + Math.random() * (b - a);
  let W = 0, H = 0, P = [], B = [], prima = 0, t = 0;
  const grano = (x) => { const z = Math.random() ** 2; return { x: x ?? caso(0, W), y: caso(H * .3, H), z, r: .5 + z * 1.6, v: 40 + z * 190, f: caso(0, 7), a: .1 + z * .4 }; };
  function misura() { const q = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * q; cv.height = H * q; c.setTransform(q, 0, 0, q, 0, 0); P = Array.from({ length: Math.min(110, Math.round(W * H / 9500)) }, () => grano()); }
  function disegna(dt) {
    t += dt; c.clearRect(0, 0, W, H);
    const folata = .7 + .5 * Math.sin(t * .35) + .25 * Math.sin(t * 1.1);
    for (const p of P) {
      p.x += p.v * folata * dt; p.y += Math.sin(t * 1.4 + p.f) * 9 * dt;
      if (p.x > W + 20) Object.assign(p, grano(-10));
      c.fillStyle = `rgba(255,205,150,${p.a})`; c.fillRect(p.x, p.y, p.r * (2 + folata * 2.4), p.r);
    }
    for (const b of B) { b.vy += 760 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vita -= dt; c.globalAlpha = Math.max(0, b.vita * 1.8); c.fillStyle = b.c; c.save(); c.translate(b.x, b.y); c.transform(1, 0, -.35, 1, 0, 0); c.fillRect(-b.r, -b.r * .45, b.r * 2, b.r * .9); c.restore(); }
    c.globalAlpha = 1; B = B.filter((b) => b.vita > 0);
  }
  function giro(ora) {
    requestAnimationFrame(giro);
    if (ora - prima < 30) return; // 30 fotogrammi bastano: il gioco ha la precedenza
    const dt = Math.min(.06, (ora - prima) / 1000); prima = ora;
    if (!document.hidden && !calmo.matches && (document.hasFocus() || B.length)) disegna(dt);
  }
  addEventListener('resize', misura); misura(); if (!calmo.matches) disegna(.016); requestAnimationFrame(giro);
  window.FX = { scoppio(x, y) { if (!calmo.matches) for (let i = 0; i < 26; i++) { const a = caso(0, 6.28), v = caso(120, 520); B.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 160, r: caso(2, 6), vita: caso(.4, .9), c: ['#c4f82a', '#f4f4ef', '#e0b070'][i % 3] }); } } };
})();
