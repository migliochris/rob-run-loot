// La finestra trasparente sopra il gioco: disegna solo i riquadri. Mouse e tasti non arrivano qui, passano al gioco.
const box = document.querySelector('#box'), cartello = document.querySelector('#cartello');
api.suRiquadri(({ riquadri: m, cartello: t }) => {
  cartello.textContent = t || cartello.textContent; cartello.classList.toggle('su', !!t);
  const l = m?.box || [], kx = m ? innerWidth / m.w : 1, ky = m ? innerHeight / m.h : 1;
  // I riquadri si riusano: così quelli fermi non lampeggiano quando cambia il resto.
  while (box.childElementCount > l.length) box.lastChild.remove(); while (box.childElementCount < l.length) box.append(document.createElement('div'));
  l.forEach((b, i) => { const e = box.children[i], c = `b ${b.v}`; if (e.className !== c) e.className = c; e.style.cssText = `left:${b.x * kx}px;top:${b.y * ky}px;width:${b.w * kx}px;height:${b.h * ky}px`; });
});
