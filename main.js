// Rob Run Loot: un tasto, uno screenshot dell'inventario, e l'app dice cosa tenere per le collection e cosa vendere.
// Con il gioco non parla mai: niente overlay, niente lettura di memoria o file, niente tasti o clic simulati.
// Usa solo la cattura schermo di Windows (come Win+Stamp) e una scorciatoia globale registrata in Windows.
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer, screen, protocol, net, dialog, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { pathToFileURL } = require('url');
const datiLib = require('./lib/dati');

const ROOT = __dirname, PROVA = !app.isPackaged && !!process.env.RRL_PROVA;
if (process.env.RRL_DATI) app.setPath('userData', path.resolve(process.env.RRL_DATI));
if (!app.requestSingleInstanceLock()) app.exit(0);
app.setAppUserModelId('com.robrunloot.app');
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer'); // foto e icone condivise tra i worker senza copiarle
protocol.registerSchemesAsPrivileged([{ scheme: 'loot', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const DATI = path.join(app.getPath('userData'), 'dati'), SCATTI = path.join(DATI, 'scatti'), CONFIG = path.join(DATI, 'config.json'), IMPARATE = path.join(DATI, 'imparate'), EXTRA = path.join(ROOT, 'assets', 'extra');
fs.mkdirSync(SCATTI, { recursive: true }); fs.mkdirSync(IMPARATE, { recursive: true });
const CAT = datiLib.crea(DATI);
const MAX_SCATTI = 20, ORE = 3 * 3600 * 1000;
const BASE = { tasto: 'F8', schermo: 'auto', sopra: true, davanti: true, suono: true, doppioni: false, spente: [], regole: {}, misure: {} }; // misure: grandezza delle icone per ogni schermo («scale», delle versioni vecchie, poteva essere sbagliata)

let win = null, vassoio = null, esci = false, tastoOk = false;
const scrivi = (f, d) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(d)); fs.renameSync(`${f}.tmp`, f); };
const config = (() => { try { return { ...BASE, ...JSON.parse(fs.readFileSync(CONFIG, 'utf8')) }; } catch { return { ...BASE }; } })();
const manda = (c, m) => { if (win && !win.isDestroyed()) win.webContents.send(c, m); };

// ---------- screenshot ----------
const idOk = (id) => /^\d{10,16}$/.test(String(id));
function storia() {
  return fs.readdirSync(SCATTI).filter((f) => /^\d+\.png$/.test(f)).map((f) => f.slice(0, -4)).sort((a, b) => b - a).map((id) => {
    let r = null; try { r = JSON.parse(fs.readFileSync(path.join(SCATTI, `${id}.json`), 'utf8')); } catch { /* non ancora letto */ }
    return { id, quando: +id, r };
  });
}
// Foto appena fatte: stanno in memoria (e si vedono subito), il PNG si scrive con calma dopo, quando non serve più fretta.
const fresche = new Map();
function riponi(id) { const f = fresche.get(id); if (!f) return; fresche.delete(id); try { salva(f.img.toPNG(), id); } catch { /* disco pieno: si perde solo dalla storia */ } }
function elimina(id) { fresche.delete(id); for (const e of ['png', 'json']) fs.rmSync(path.join(SCATTI, `${id}.${e}`), { force: true }); }
function salva(png, id = String(Date.now())) {
  fs.writeFileSync(path.join(SCATTI, `${id}.png`), png);
  storia().slice(MAX_SCATTI).forEach((s) => elimina(s.id));
  return { id, quando: +id, r: null };
}
let scattando = false, display = null;
async function scatta() {
  if (scattando) return null;
  scattando = true;
  try {
    const tutti = screen.getAllDisplays();
    const d = tutti.find((x) => String(x.id) === config.schermo) || screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const fonti = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const f = fonti.find((x) => x.display_id === String(d.id)) || (fonti.length === 1 ? fonti[0] : null);
    if (!f || f.thumbnail.isEmpty()) throw new Error('Windows non mi ha dato lo schermo. Riprova, oppure usa Win+Stamp e incolla qui con Ctrl+V.');
    const b = f.thumbnail.resize({ width: 32, height: 18 }).toBitmap(); let luce = 0;
    for (let i = 0; i < b.length; i++) if (i % 4 !== 3) luce = Math.max(luce, b[i]);
    if (luce < 6) throw new Error('Lo screenshot è tutto nero: metti il gioco in «finestra senza bordi» nelle impostazioni video, oppure usa Win+Stamp e incolla qui con Ctrl+V.');
    const img = f.thumbnail, id = String(Date.now()), m = img.getSize(1), s = { id, quando: +id, r: null, schermo: true, w: m.width, h: m.height };
    fresche.set(id, { img, jpg: img.toJPEG(95) }); setTimeout(riponi, 2500, id); display = d;
    manda('scatto', s);
    return s;
  } catch (e) { manda('errore', e.message); return null; } finally { scattando = false; }
}
// ---------- riquadri sullo schermo ----------
// Una finestra normale, opaca e a schermo intero con la foto appena fatta: come lo Strumento di cattura di Windows.
// Non è trasparente, non resta sopra il gioco mentre si gioca e si chiude con lo stesso tasto, con Esc o cambiando finestra.
// La prossima finestra si prepara prima, nascosta e vuota: così al tasto compare subito.
let foglio = null, scorta = null, torna = false;
function chiudiSopra() { const f = foglio; foglio = null; if (f && !f.esito) manda('ferma'); if (f && !f.isDestroyed()) f.destroy(); if (f) setTimeout(preparaSopra, 50); if (torna) { torna = false; win?.showInactive(); } }
function preparaSopra() {
  if (esci || !config.sopra || (scorta && !scorta.isDestroyed())) return;
  const f = scorta = new BrowserWindow({ ...screen.getPrimaryDisplay().bounds, frame: false, show: false, resizable: false, thickFrame: false, backgroundColor: '#000000', title: 'Rob Run Loot', icon: path.join(ROOT, 'assets', 'icon.png'), webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  f.setMenu(null); f.esito = null; f.scatto = null;
  f.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); f.webContents.on('will-navigate', (e) => e.preventDefault());
  f.on('blur', () => { if (foglio === f && !PROVA) chiudiSopra(); });
  f.on('closed', () => { if (foglio === f) foglio = null; if (scorta === f) scorta = null; });
  f.carica = f.loadURL('loot://app/src/schermo.html').catch(() => {});
}
function apriSopra(s) {
  preparaSopra(); const f = foglio = scorta; scorta = null; f.scatto = s.id; f.setBounds(display.bounds);
  f.carica.then(() => { if (foglio === f) f.webContents.send('foto', { id: s.id, tasto: config.tasto.replace('Control', 'Ctrl') }); });
}
ipcMain.on('sopraPronta', (e) => { const f = foglio; if (!f || e.sender !== f.webContents) return; f.pronta = true; f.setBounds(display.bounds); f.setFullScreen(true); if (PROVA) { f.setOpacity(0); f.setIgnoreMouseEvents(true); f.showInactive(); } else { f.show(); f.focus(); } if (f.esito) f.webContents.send('sopra', f.esito); });
ipcMain.on('sopra', (_e, d) => { if (!foglio || d?.id !== foglio.scatto) return; foglio.esito = d; if (foglio.pronta) foglio.webContents.send('sopra', d); });
ipcMain.on('chiudiSopra', chiudiSopra);

// Il tasto è un interruttore: mostra, togli, mostra, togli. Ogni volta che mostra rilegge lo schermo di quel momento.
let inArrivo = false, ripensato = false;
async function daTasto() {
  if (foglio) return chiudiSopra();
  if (inArrivo) { ripensato = true; return; } // premuto di nuovo prima che la foto compaia: si lascia perdere
  inArrivo = true; ripensato = false;
  try {
    // Se l'app è in primo piano si toglie un attimo: si vuole fotografare il gioco, non lei.
    const mia = win?.isFocused();
    if (mia) { win.hide(); await new Promise((r) => setTimeout(r, 350)); }
    const s = await scatta();
    if (ripensato) { if (mia) win.showInactive(); return; }
    if (s && config.sopra) { torna = mia; apriSopra(s); return; }
    if (config.davanti || !s) mostra(); else if (win && !win.isVisible()) win.showInactive();
  } finally { inArrivo = false; }
}
function registra(t) {
  globalShortcut.unregisterAll();
  try { tastoOk = globalShortcut.register(t, daTasto); } catch { tastoOk = false; }
  return tastoOk;
}

// ---------- immagini prese dal gioco ----------
// Alcuni oggetti in gioco hanno un disegno diverso da quello del sito: EXTRA arriva con l'app, IMPARATE dalle correzioni di chi gioca (max 3 a oggetto).
const nomeFile = /^([a-z0-9_]{2,60})~\d+\.png$/;
function imparate() {
  const leggi = (d, u) => { try { return fs.readdirSync(d).filter((f) => nomeFile.test(f)).sort().map((f) => ({ id: f.match(nomeFile)[1], url: `${u}/${f}` })); } catch { return []; } };
  return [...leggi(EXTRA, '/assets/extra'), ...leggi(IMPARATE, '/imparate')];
}
ipcMain.handle('impara', (_e, id, buf) => {
  const p = /^[a-z0-9_]{2,60}$/.test(String(id)) && immagine(buf);
  if (p) {
    fs.writeFileSync(path.join(IMPARATE, `${id}~${Date.now()}.png`), p);
    fs.readdirSync(IMPARATE).filter((f) => f.startsWith(`${id}~`)).sort().slice(0, -3).forEach((f) => fs.rmSync(path.join(IMPARATE, f), { force: true }));
  }
  return imparate();
});

// ---------- catalogo ----------
let statoAgg = { inCorso: false, errore: null };
async function aggiorna() {
  if (statoAgg.inCorso) return;
  statoAgg = { inCorso: true, errore: null }; manda('avanza', { p: 0, t: 'Controllo aggiornamenti…' });
  try {
    const r = await CAT.aggiorna((p, t) => manda('avanza', { p, t }));
    statoAgg = { inCorso: false, errore: null };
    manda('catalogo', { catalogo: r.cat, cambiato: r.cambiato, nuovi: r.nuovi, agg: statoAgg });
  } catch (e) {
    statoAgg = { inCorso: false, errore: e.name === 'TimeoutError' || /fetch failed/.test(e.message) ? 'Niente connessione con il sito dei dati' : e.message };
    manda('catalogo', { catalogo: CAT.leggi(), cambiato: false, nuovi: [], agg: statoAgg });
  }
}

// ---------- aggiornamenti dell'app ----------
// L'app installata guarda le Release su GitHub, scarica da sola la versione nuova e aspetta il tasto «Aggiorna» (o la chiusura).
const VER = { versione: app.getVersion(), attivo: false, stato: 'fermo', nuova: null, pct: 0 };
let aggiornatore = null;
const versione = (d) => { Object.assign(VER, d); manda('versione', VER); if (d.stato === 'pronto') aggiornaVassoio(); };
const cercaVersione = () => { if (aggiornatore && !['controllo', 'scarico', 'pronto'].includes(VER.stato)) aggiornatore.checkForUpdates().catch(() => {}); };
function aggiornamenti() {
  if (!app.isPackaged || !fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  try { aggiornatore = require('electron-updater').autoUpdater; } catch { return; }
  VER.attivo = true; aggiornatore.autoDownload = true; aggiornatore.autoInstallOnAppQuit = true;
  aggiornatore.on('checking-for-update', () => versione({ stato: 'controllo' }));
  aggiornatore.on('update-not-available', () => versione({ stato: 'ultima' }));
  aggiornatore.on('update-available', (i) => versione({ stato: 'scarico', nuova: i.version, pct: 0 }));
  aggiornatore.on('download-progress', (p) => { const pct = Math.round(p.percent || 0); if (pct !== VER.pct) versione({ stato: 'scarico', pct }); });
  aggiornatore.on('update-downloaded', (i) => versione({ stato: 'pronto', nuova: i.version, pct: 100 }));
  aggiornatore.on('error', () => versione({ stato: 'errore' })); // niente rete: si riprova più tardi
  setTimeout(cercaVersione, 5000); setInterval(cercaVersione, ORE);
}
function installa() { if (VER.stato !== 'pronto') return; esci = true; setImmediate(() => aggiornatore.quitAndInstall(true, true)); }
ipcMain.on('cercaVersione', cercaVersione);
ipcMain.on('installa', installa);

// ---------- IPC ----------
ipcMain.handle('stato', () => ({
  versione: VER, imparate: imparate(), config, tastoOk, agg: statoAgg, catalogo: CAT.leggi(), storia: storia(),
  schermi: screen.getAllDisplays().map((d, i) => ({ id: String(d.id), nome: `Schermo ${i + 1}`, dim: `${Math.round(d.size.width * d.scaleFactor)}×${Math.round(d.size.height * d.scaleFactor)}` })),
  avvio: app.isPackaged ? app.getLoginItemSettings().openAtLogin : null,
}));
ipcMain.handle('config', (_e, d) => {
  if ('avvio' in d) { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!d.avvio, args: ['--nascosto'] }); }
  for (const k of Object.keys(BASE)) if (k in d && k !== 'tasto') config[k] = d[k];
  scrivi(CONFIG, config); if ('sopra' in d) { if (d.sopra) preparaSopra(); else if (scorta && !scorta.isDestroyed()) scorta.destroy(); } return config;
});
ipcMain.handle('pixel', (_e, id) => fresche.get(id)?.img.toBitmap() || null); // BGRA, senza passare dal file
ipcMain.handle('tasto', (_e, t) => {
  const prima = config.tasto;
  if (registra(t)) { config.tasto = t; scrivi(CONFIG, config); aggiornaVassoio(); return { ok: true, tasto: t }; }
  registra(prima); return { ok: false, tasto: prima };
});
ipcMain.handle('scatta', async () => { // dal pulsante: l'app si toglie di mezzo, poi torna
  win.hide(); await new Promise((r) => setTimeout(r, 450));
  const s = await scatta(); mostra(); return s;
});
const immagine = (buf) => { const i = nativeImage.createFromBuffer(Buffer.from(buf)); return i.isEmpty() ? null : i.toPNG(); };
ipcMain.handle('importa', (_e, buf) => { const p = immagine(buf); return p ? salva(p) : null; });
ipcMain.handle('apriFile', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Scegli uno screenshot', filters: [{ name: 'Immagini', extensions: ['png', 'jpg', 'jpeg'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  const p = immagine(fs.readFileSync(r.filePaths[0])); return p ? salva(p) : null;
});
ipcMain.handle('salvaRisultato', (_e, id, r) => { if (idOk(id) && (fresche.has(id) || fs.existsSync(path.join(SCATTI, `${id}.png`)))) scrivi(path.join(SCATTI, `${id}.json`), r); });
ipcMain.handle('eliminaScatto', (_e, id) => { if (idOk(id)) elimina(id); });
ipcMain.handle('aggiorna', () => { aggiorna(); });
ipcMain.on('finestra', (_e, c) => { if (!win) return; if (c === 'min') win.minimize(); else if (c === 'max') (win.isMaximized() ? win.unmaximize() : win.maximize()); else win.close(); });

// ---------- finestra e vassoio ----------
function mostra() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function crea() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 980, minHeight: 640, frame: false, show: false, backgroundColor: '#131415', title: 'Rob Run Loot',
    icon: path.join(ROOT, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadURL('loot://app/src/index.html');
  win.once('ready-to-show', () => { if (!PROVA && !process.argv.includes('--nascosto')) win.show(); });
  win.on('close', (e) => { if (!esci && vassoio) { e.preventDefault(); win.hide(); } });
}
function aggiornaVassoio() {
  vassoio?.setToolTip(`Rob Run Loot · ${config.tasto} per lo screenshot`);
  vassoio?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Apri Rob Run Loot', click: mostra }, { label: `Fai lo screenshot (${config.tasto})`, click: () => setTimeout(daTasto, 400) },
    ...(VER.stato === 'pronto' ? [{ label: `Aggiorna alla ${VER.nuova}`, click: installa }] : []),
    { type: 'separator' }, { label: 'Esci', click: () => { esci = true; app.quit(); } },
  ]));
}
// Il gioco viene prima: il riconoscimento gira a priorità bassa (nelle prove la minima).
function gentile() { try { os.setPriority(win.webContents.getOSProcessId(), PROVA ? os.constants.priority.PRIORITY_LOW : os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* pazienza */ } }
app.on('second-instance', mostra);
app.on('before-quit', () => { esci = true; [...fresche.keys()].forEach(riponi); });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
  // loot://app/... = file dell'app; loot://app/icone e /scatti = cartella dei dati. Nient'altro è raggiungibile.
  protocol.handle('loot', (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    const [radice, resto] = p.startsWith('/icone/') ? [CAT.ICONE, p.slice(7)] : p.startsWith('/imparate/') ? [IMPARATE, p.slice(10)] : p.startsWith('/scatti/') ? [SCATTI, p.slice(8)] : [ROOT, p.slice(1)];
    const viva = radice === SCATTI && fresche.get(resto.replace(/\.png$/, '')); if (viva) return new Response(viva.jpg, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
    const f = path.resolve(radice, resto);
    if (!f.startsWith(path.resolve(radice) + path.sep) || (radice === ROOT && !/^(src|assets|fonts|prove)[\\/]/.test(path.relative(ROOT, f)))) return new Response('', { status: 403 });
    return net.fetch(pathToFileURL(f).toString()).catch(() => new Response('', { status: 404 }));
  });
  crea();
  win.webContents.on('did-finish-load', gentile); win.webContents.once('did-finish-load', preparaSopra);
  if (PROVA) { require('./prove/avvia')({ win, app, CAT, aggiorna, registra, scatta, storia, elimina, daTasto, chiudiSopra, foglio: () => foglio }); return; }
  vassoio = new Tray(nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png')).resize({ width: 32, height: 32, quality: 'best' }));
  vassoio.on('click', mostra); aggiornaVassoio();
  registra(config.tasto); aggiornamenti();
  win.webContents.once('did-finish-load', () => aggiorna());
  setInterval(aggiorna, ORE);
});
