// Quel poco di Windows che serve, in sola lettura: una foto dello schermo, quali tasti sono premuti, titolo e posizione della finestra davanti.
// Non apre il gioco, non ne legge la memoria e non gli manda niente.
let W = null;
try {
  const koffi = require('koffi'), u = koffi.load('user32.dll'), g = koffi.load('gdi32.dll'), m = koffi.load('dwmapi.dll');
  W = { koffi,
    GetDC: u.func('void* __stdcall GetDC(void*)'), ReleaseDC: u.func('int __stdcall ReleaseDC(void*, void*)'),
    GetAsyncKeyState: u.func('int16 __stdcall GetAsyncKeyState(int)'), GetForegroundWindow: u.func('void* __stdcall GetForegroundWindow()'), GetWindowTextW: u.func('int __stdcall GetWindowTextW(void*, void*, int)'), DwmGetWindowAttribute: m.func('long __stdcall DwmGetWindowAttribute(intptr_t, uint32, void*, uint32)'),
    CreateCompatibleDC: g.func('void* __stdcall CreateCompatibleDC(void*)'), CreateCompatibleBitmap: g.func('void* __stdcall CreateCompatibleBitmap(void*, int, int)'), SelectObject: g.func('void* __stdcall SelectObject(void*, void*)'),
    BitBlt: g.func('bool __stdcall BitBlt(void*, int, int, int, int, void*, int, int, uint32)'), GetDIBits: g.func('int __stdcall GetDIBits(void*, void*, uint32, uint32, void*, void*, uint32)'),
    DeleteObject: g.func('bool __stdcall DeleteObject(void*)'), DeleteDC: g.func('bool __stdcall DeleteDC(void*)'),
  };
} catch { W = null; }

// Foto di un rettangolo dello schermo in pixel veri: BGRA, dall'alto in basso. null = non riuscita.
function foto({ x, y, width: w, height: h }) {
  if (!W) return null;
  const s = W.GetDC(null); if (!s) return null;
  const m = W.CreateCompatibleDC(s), b = W.CreateCompatibleBitmap(s, w, h), prima = W.SelectObject(m, b);
  try {
    if (!W.BitBlt(m, 0, 0, w, h, s, x, y, 0x00CC0020)) return null; // SRCCOPY
    W.SelectObject(m, prima);
    const i = Buffer.alloc(40); i.writeInt32LE(40, 0); i.writeInt32LE(w, 4); i.writeInt32LE(-h, 8); i.writeInt16LE(1, 12); i.writeInt16LE(32, 14);
    const px = Buffer.allocUnsafeSlow(w * h * 4); return W.GetDIBits(m, b, 0, h, px, i, 0) === h ? px : null;
  } catch { return null; } finally { W.DeleteObject(b); W.DeleteDC(m); W.ReleaseDC(null, s); }
}
const giu = (vk) => !!W && (W.GetAsyncKeyState(vk) & 0x8000) !== 0;
// La finestra (handle dato da Electron) è quella davanti a tutte?
const davanti = (h) => !!W && W.koffi.address(W.GetForegroundWindow()) === (h.length === 8 ? h.readBigUInt64LE() : BigInt(h.readUInt32LE()));
// Quale finestra è davanti adesso (0n = nessuna).
const fronte = () => { const h = W && W.GetForegroundWindow(); return h ? BigInt(W.koffi.address(h)) : 0n; };
// Dove sta una finestra, in pixel veri (9 = bordi visibili, senza l'ombra).
function posto(id) { const b = Buffer.alloc(16); if (!W || W.DwmGetWindowAttribute(BigInt(id), 9, b, 16) !== 0) return null; const [x, y, x1, y1] = [0, 4, 8, 12].map((o) => b.readInt32LE(o)); return x1 - x > 300 && y1 - y > 200 ? { x, y, width: x1 - x, height: y1 - y } : null; }
// Il gioco, se è la finestra davanti a tutte: { id, r }. Si riconosce solo dal titolo.
function gioco() {
  if (!W) return null; const h = W.GetForegroundWindow(); if (!h) return null;
  const b = Buffer.alloc(256), n = W.GetWindowTextW(h, b, 127); if (!/^rob ?run$/i.test(b.toString('utf16le', 0, n * 2).trim())) return null;
  const id = String(W.koffi.address(h)), r = posto(id); return r && { id, r };
}

module.exports = { get ok() { return !!W; }, foto, giu, davanti, fronte, gioco, posto };
