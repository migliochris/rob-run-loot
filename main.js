// Rob Run Loot: un tasto, uno screenshot dell'inventario, e l'app dice cosa tenere per le collection e cosa vendere.
// Opzione, spenta di base: i riquadri dal vivo, una finestra trasparente sopra il gioco (un overlay) che lascia passare mouse e tasti.
// Dal gioco prende solo l'immagine, come Win+Stamp o Discord quando condividi una finestra: niente memoria, file o rete del gioco, niente tasti o clic simulati.
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer, screen, protocol, net, dialog, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { pathToFileURL } = require('url');
const datiLib = require('./lib/dati'), WIN = require('./lib/windows');
const ALT = 'AltSinistro';

const ROOT = __dirname, PROVA = !app.isPackaged && !!process.env.RRL_PROVA;
if (process.env.RRL_DATI) app.setPath('userData', path.resolve(process.env.RRL_DATI));
if (!app.requestSingleInstanceLock()) app.exit(0);
app.setAppUserModelId('com.robrunloot.app');
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer'); // foto e icone condivise tra i worker senza copiarle
for (const x of ['disable-accelerated-video-encode', 'disable-accelerated-video-decode']) app.commandLine.appendSwitch(x); // qui non ci sono video, e con certe schede la ripresa di una finestra li fa cadere
protocol.registerSchemesAsPrivileged([{ scheme: 'loot', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const DATI = path.join(app.getPath('userData'), 'dati'), SCATTI = path.join(DATI, 'scatti'), CONFIG = path.join(DATI, 'config.json'), IMPARATE = path.join(DATI, 'imparate'), CASSE = path.join(DATI, 'casse.json'), EXTRA = path.join(ROOT, 'assets', 'extra');
fs.mkdirSync(SCATTI, { recursive: true }); fs.mkdirSync(IMPARATE, { recursive: true });
const CAT = datiLib.crea(DATI);
const MAX_SCATTI = 20, ORE = 3 * 3600 * 1000;
const BASE = { tasto: WIN.ok ? ALT : 'F8', alt: true, vivo: false, schermo: 'auto', sopra: true, davanti: true, suono: true, doppioni: false, spente: [], regole: {}, misure: {} }; // vivo: riquadri dal vivo sopra il gioco; misure: grandezza delle icone per ogni schermo («scale», delle versioni vecchie, poteva essere sbagliata)

let win = null, vassoio = null, esci = false, tastoOk = false;
const scrivi = (f, d) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(d)); fs.renameSync(`${f}.tmp`, f); };
const config = (() => { try { return { ...BASE, ...JSON.parse(fs.readFileSync(CONFIG, 'utf8')) }; } catch { return { ...BASE }; } })();
// Fino alla 1.3 il tasto di base era F8: chi non l'aveva cambiato passa ad Alt sinistro, una volta sola.
try { if (WIN.ok && !JSON.parse(fs.readFileSync(CONFIG, 'utf8')).alt && config.tasto === 'F8') config.tasto = ALT; } catch { /* prima volta */ }
if (!WIN.ok && config.tasto === ALT) config.tasto = 'F8';
const nomeTasto = () => (config.tasto === ALT ? 'Alt sinistro' : config.tasto.replace('Control', 'Ctrl'));
const manda = (c, m) => { if (win && !win.isDestroyed()) win.webContents.send(c, m); };

// ---------- screenshot ----------
const idOk = (id) => /^\d{10,16}$/.test(String(id));
function storia() {
  return fs.readdirSync(SCATTI).filter((f) => /^\d+\.(png|jpg)$/.test(f)).map((f) => f.slice(0, -4)).sort((a, b) => b - a).map((id) => {
    let r = null; try { r = JSON.parse(fs.readFileSync(path.join(SCATTI, `${id}.json`), 'utf8')); } catch { /* non ancora letto */ }
    return { id, quando: +id, r };
  });
}
// Foto appena fatte: stanno in memoria (e si vedono subito), il file si scrive con calma dopo. Quelle dello schermo sono JPG, quelle incollate PNG.
const fresche = new Map();
function riponi(id) { const f = fresche.get(id); if (!f) return; fresche.delete(id); try { salva(f, id, 'jpg'); } catch { /* disco pieno: si perde solo dalla storia */ } }
function elimina(id) { fresche.delete(id); for (const e of ['png', 'jpg', 'json']) fs.rmSync(path.join(SCATTI, `${id}.${e}`), { force: true }); }
const fileScatto = (id) => ['png', 'jpg'].map((e) => path.join(SCATTI, `${id}.${e}`)).find((f) => fs.existsSync(f));
function salva(dati, id = String(Date.now()), tipo = 'png') {
  fs.writeFileSync(path.join(SCATTI, `${id}.${tipo}`), dati);
  storia().slice(MAX_SCATTI).forEach((s) => elimina(s.id));
  return { id, quando: +id, r: null };
}
let scattando = false, display = null;
const schermoGioco = () => screen.getAllDisplays().find((x) => String(x.id) === config.schermo) || screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
const nera = (px) => { for (let i = 0, passo = 4 * Math.max(1, Math.floor(px.length / 4 / 6007)); i < px.length; i += passo) if (px[i] > 5 || px[i + 1] > 5 || px[i + 2] > 5) return false; return true; };
// La via veloce (circa 30 ms). null = non va su questo PC, o il gioco è a schermo intero esclusivo: si usa quella lenta.
function istantanea() {
  const d = schermoGioco(), r = screen.dipToScreenRect(null, d.bounds), px = WIN.foto(r);
  return px && !nera(px) ? { d, px, w: r.width, h: r.height } : null;
}
async function lenta() {
  const d = schermoGioco(), size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
  const fonti = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  const f = fonti.find((x) => x.display_id === String(d.id)) || (fonti.length === 1 ? fonti[0] : null);
  if (!f || f.thumbnail.isEmpty()) throw new Error('Windows non mi ha dato lo schermo. Riprova, oppure usa Win+Stamp e incolla qui con Ctrl+V.');
  const px = f.thumbnail.toBitmap(), m = f.thumbnail.getSize(1);
  if (nera(px)) throw new Error('Lo screenshot è tutto nero: metti il gioco in «finestra senza bordi» nelle impostazioni video, oppure usa Win+Stamp e incolla qui con Ctrl+V.');
  return { d, px, w: m.width, h: m.height };
}
// attesa = il tasto è ancora giù: si comincia a leggere, ma non si mostra e non si salva finché non arriva la conferma.
function usa(f, zitto, attesa = false) {
  const id = String(Date.now()), s = { id, quando: +id, r: null, schermo: true, zitto, attesa, w: f.w, h: f.h };
  display = f.d; manda('scatto', { ...s, px: f.px }); // prima i pixel a chi legge, poi la foto da mostrare
  fresche.set(id, nativeImage.createFromBitmap(f.px, { width: f.w, height: f.h }).toJPEG(95)); setTimeout(riponi, 2500, id);
  return s;
}
// zitto = se non c'è un inventario non si mostra e non si salva niente.
async function scatta({ zitto = false } = {}) {
  if (scattando) return null;
  scattando = true;
  try {
    return usa(istantanea() || await lenta(), zitto);
  } catch (e) { manda('errore', e.message); return null; } finally { scattando = false; }
}
// ---------- riquadri sullo schermo ----------
// Una finestra normale, opaca e a schermo intero con la foto appena fatta: come lo Strumento di cattura di Windows.
// Non è trasparente, non resta sopra il gioco mentre si gioca e si chiude con lo stesso tasto, con Esc o cambiando finestra.
// La prossima finestra si prepara prima, nascosta e vuota: così al tasto compare subito.
let foglio = null, scorta = null, torna = false;
function chiudiSopra() { const f = foglio; foglio = null; if (f) manda('ferma'); if (f && !f.isDestroyed()) f.destroy(); if (f) setTimeout(preparaSopra, 50); if (torna) { torna = false; win?.showInactive(); } }
function preparaSopra() {
  if (esci || !config.sopra || (scorta && !scorta.isDestroyed())) return;
  const f = scorta = new BrowserWindow({ ...screen.getPrimaryDisplay().bounds, frame: false, show: false, resizable: false, thickFrame: false, backgroundColor: '#000000', title: 'Rob Run Loot', icon: path.join(ROOT, 'assets', 'icon.png'), webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  f.setMenu(null); f.esito = null; f.scatto = null;
  f.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); f.webContents.on('will-navigate', (e) => e.preventDefault());
  f.on('blur', () => perso(f));
  f.on('closed', () => { if (foglio === f) foglio = null; if (scorta === f) scorta = null; });
  f.carica = f.loadURL('loot://app/src/schermo.html').catch(() => {});
}
function apriSopra(s) {
  if (foglio) ricicla(foglio); // foto di una cassa fatte in fretta: conta l'ultima
  preparaSopra(); const f = foglio = scorta; scorta = null; f.scatto = s.id; f.zitta = s.zitto; f.attesa = s.attesa; f.setBounds(display.bounds);
  f.carica.then(() => { if (foglio === f) f.webContents.send('foto', { id: s.id, tasto: nomeTasto() }); });
}
// Con Alt la finestra compare solo se ha trovato un inventario: un Alt premuto per sbaglio in partita non deve coprire il gioco.
function scopri(f) {
  if (!f.pronta || f.attesa || f.isVisible() || (f.zitta && !f.esito)) return;
  f.setBounds(display.bounds); f.setFullScreen(true);
  if (PROVA) { f.setOpacity(0); f.setIgnoreMouseEvents(true); f.showInactive(); } else porta(f);
  setTimeout(preparaSopra, 300); // la prossima è già pronta quando questa si chiude
}
// Windows può rifiutare il primo piano (con Alt il tasto non arriva a noi) e il gioco può riprenderselo. Per farsi vedere però non serve:
// la finestra passa un attimo tra quelle «in primo piano» e torna subito normale, così resta sopra il gioco. Se arriva anche il fuoco, meglio.
function alza(f) { f.setAlwaysOnTop(true, 'screen-saver'); f.showInactive(); f.moveTop(); f.setAlwaysOnTop(false); }
function porta(f, n = 0, era = WIN.fronte()) {
  if (foglio !== f || f.isDestroyed()) return;
  if (!n) { f.mostrata = Date.now(); alza(f); }
  else if (!WIN.ok || WIN.davanti(f.getNativeWindowHandle())) { f.davanti = true; return; } // da qui ci pensa «blur»
  else if (n > 3) { alza(f); return bada(f, era); }
  f.focus(); setTimeout(porta, n ? 40 : 15, f, n + 1, era);
}
// Foto visibile ma con il fuoco ancora al gioco: «blur» non arriva mai, quindi si guarda qui se si passa a un'altra finestra.
function bada(f, era, via = 0) {
  if (foglio !== f || f.isDestroyed()) return;
  const ora = WIN.fronte();
  if (WIN.davanti(f.getNativeWindowHandle())) { f.davanti = true; return; } // ci ha cliccato sopra
  via = ora && ora !== era ? via + 1 : 0; if (via > 1) return chiudiSopra();
  setTimeout(bada, 80, f, era, via);
}
// Fuoco perso: si è cambiata finestra e la foto si chiude. Ma se appena comparsa se lo riprende il gioco, resta visibile senza fuoco.
function perso(f) {
  if (foglio !== f || !f.davanti || PROVA) return;
  if (Date.now() - f.mostrata > 1000) return chiudiSopra();
  f.davanti = false; setTimeout(() => { if (foglio !== f || f.isDestroyed()) return; if (!gioco()) return chiudiSopra(); alza(f); bada(f, WIN.fronte()); }, 30);
}
// Finestra mai mostrata: resta nascosta, buona per la prossima volta.
function ricicla(f) { foglio = null; Object.assign(f, { esito: null, scatto: null, pronta: false, attesa: false }); if (scorta && !scorta.isDestroyed()) f.destroy(); else scorta = f; }
ipcMain.on('sopraPronta', (e, id) => { const f = foglio; if (!f || e.sender !== f.webContents || id !== f.scatto) return; f.pronta = true; if (f.esito) f.webContents.send('sopra', f.esito); scopri(f); });
ipcMain.on('sopra', (_e, d) => {
  const f = foglio; if (!f || d?.id !== f.scatto) return;
  if (d.vuoto) return ricicla(f); // niente inventario
  f.esito = d; if (f.pronta) f.webContents.send('sopra', d); scopri(f);
});
ipcMain.on('trovato', () => { if (config.davanti) mostra(); else if (win && !win.isVisible()) win.showInactive(); }); // Alt con i riquadri sullo schermo spenti
ipcMain.on('chiudiSopra', chiudiSopra);

// Il tasto è un interruttore: mostra, togli, mostra, togli. Ogni volta che mostra rilegge lo schermo di quel momento.
// cassaViva = si sta fotografando una cassa a pezzi (scheda Casse): i riquadri compaiono solo se la foto non aggiunge niente alla cassa. Lo decide l'app.
let inArrivo = false, ripensato = false, cassaViva = false;
ipcMain.on('cassa', (_e, on) => { cassaViva = !!on; if (cassaViva) chiudiSopra(); sorveglia(); });
const vista = () => !!foglio && (!cassaViva || foglio.isVisible());
async function daTasto({ zitto = false } = {}) {
  if (vivo()) return acceso ? spegni() : accendi();
  if (vista()) return chiudiSopra();
  if (inArrivo) { ripensato = true; return; } // premuto di nuovo prima che la foto compaia: si lascia perdere
  inArrivo = true; ripensato = false;
  try {
    // Se l'app è in primo piano si toglie un attimo: si vuole fotografare il gioco, non lei.
    const mia = win?.isFocused();
    if (mia) { win.hide(); await new Promise((r) => setTimeout(r, 350)); }
    if (cassaViva) { const s = await scatta({ zitto: true }); if (mia) win.showInactive(); if (s && config.sopra) apriSopra(s); return; }
    const s = await scatta({ zitto });
    if (ripensato) { if (mia) win.showInactive(); return; }
    if (s && config.sopra) { torna = mia; apriSopra(s); return; }
    if (s && zitto) return; // decide l'app, a lettura finita
    if (config.davanti || !s) mostra(); else if (win && !win.isVisible()) win.showInactive();
  } finally { inArrivo = false; }
}
// ---------- riquadri dal vivo (opzione) ----------
// La pagina dell'app guarda la finestra del gioco e dice dove vanno i riquadri; qui si tiene la finestra trasparente che li disegna.
// Compare solo con il gioco davanti a tutto e qualcosa da mostrare. Mouse, rotella e tasti passano sotto, al gioco.
let velo = null, acceso = false, riquadri = null, cartello = null, guardia = null, fonte = null, dove = null, gioco = WIN.gioco;
const vivo = () => WIN.ok && config.vivo === true;
function preparaVelo() {
  if (esci || (velo && !velo.isDestroyed())) return;
  const f = velo = new BrowserWindow({ ...screen.getPrimaryDisplay().bounds, frame: false, show: false, transparent: true, resizable: false, thickFrame: false, hasShadow: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Rob Run Loot', icon: path.join(ROOT, 'assets', 'icon.png'), webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  f.setMenu(null); f.setAlwaysOnTop(true, 'screen-saver'); f.setIgnoreMouseEvents(true); if (PROVA) f.setOpacity(0);
  f.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); f.webContents.on('will-navigate', (e) => e.preventDefault());
  f.on('closed', () => { if (velo === f) velo = null; });
  f.loadURL('loot://app/src/velo.html').catch(() => {}); f.webContents.once('did-finish-load', disegnaVelo);
}
function disegnaVelo() {
  const si = !!fonte && ((acceso && !!riquadri) || !!cartello); if (!velo || velo.isDestroyed()) { if (si) preparaVelo(); return; }
  velo.webContents.send('riquadri', { riquadri: acceso ? riquadri : null, cartello });
  if (si && !velo.isVisible()) { velo.showInactive(); velo.moveTop(); } else if (!si && velo.isVisible()) velo.hide();
}
function avvisa(t) { cartello = t; clearTimeout(avvisa.t); avvisa.t = setTimeout(() => { cartello = null; disegnaVelo(); if (!acceso && !cassaViva) sorveglia(); }, 1500); }
// Gioco davanti: si guarda. Gioco dietro, chiuso o riquadri spenti: si smette del tutto.
function sorveglia() {
  const serve = vivo() && (acceso || cassaViva), g = (serve || cartello) ? gioco() : null;
  if (serve && !guardia) guardia = setInterval(sorveglia, 100); else if (!serve && !cartello && guardia) { clearInterval(guardia); guardia = null; }
  // Si controlla ogni volta la misura vera: Windows accorcia la finestra appena creata per far posto alla barra, e i riquadri verrebbero schiacciati.
  if (g) { preparaVelo(); const p = JSON.stringify(g.r), q = screen.screenToDipRect(null, g.r), b = velo.getBounds(); if (p !== dove || ['x', 'y', 'width', 'height'].some((k) => Math.abs(q[k] - b[k]) > 1)) { dove = p; velo.setBounds(q); } }
  // Il puntatore finisce nell'immagine e copre un pezzo di casella: chi legge deve sapere dov'è.
  if (g && serve) { const m = screen.dipToScreenPoint(screen.getCursorScreenPoint()), p = `${m.x},${m.y}`; if (p !== sorveglia.mouse) { sorveglia.mouse = p; manda('mouse', { x: (m.x - g.r.x) / g.r.width, y: (m.y - g.r.y) / g.r.height }); } }
  const nuova = g ? g.id : null, guarda = serve ? nuova : null;
  if (guarda !== sorveglia.guarda) { sorveglia.guarda = guarda; if (!guarda) riquadri = null; manda('vivo', guarda ? { fonte: guarda } : {}); }
  if (nuova !== fonte) { fonte = nuova; disegnaVelo(); }
}
function accendi() { acceso = true; avvisa('Riquadri accesi'); sorveglia(); disegnaVelo(); }
function spegni() { acceso = false; avvisa('Riquadri spenti'); sorveglia(); disegnaVelo(); }
// Appena si preme il tasto si legge già la prima immagine: quando si lascia i riquadri sono pronti.
function anticipaVivo() { const g = gioco(), px = g && WIN.foto(g.r); if (px && !nera(px)) manda('vivo', { px, w: g.r.width, h: g.r.height }); return 'accendi'; }
function rinuncia() { riquadri = null; manda('vivo', {}); }
ipcMain.on('riquadri', (_e, d) => { riquadri = d; if (acceso) disegnaVelo(); });
ipcMain.on('vivoCaduto', (_e, m) => { setTimeout(() => { sorveglia.guarda = null; }, 1500); riquadri = null; disegnaVelo(); if (m === 'no') manda('errore', 'Windows non mi lascia guardare la finestra del gioco: mettilo in «finestra senza bordi» nelle impostazioni video.'); }); // la guardia riprova da sola

// ---------- tasto ----------
// Alt sinistro si guarda solo quando davanti c'è il gioco (dal titolo della finestra) o la nostra foto. Si fotografa e si comincia a leggere appena si preme: quando si lascia è quasi tutto pronto.
function anticipa(f) { if (!f) return null; const s = usa(f, true, true); if (config.sopra) apriSopra(s); return s; }
function conferma(s) { manda('conferma', { id: s.id, ok: true }); if (foglio?.scatto === s.id) { foglio.attesa = false; scopri(foglio); } }
function annulla(s) { manda('conferma', { id: s.id, ok: false }); manda('ferma'); if (foglio?.scatto === s.id) ricicla(foglio); elimina(s.id); }
const alt = require('./lib/alt')({ giu: WIN.giu, vale: () => !!gioco() || (!!foglio && foglio.isVisible()),
  inizio: () => (vivo() ? (acceso ? 'spegni' : anticipaVivo()) : vista() ? 'togli' : inArrivo ? null : anticipa(istantanea())),
  tocco: (s) => (s === 'accendi' || s === 'spegni' ? daTasto() : s === 'togli' ? chiudiSopra() : s ? conferma(s) : daTasto({ zitto: true })),
  via: (s) => { if (s === 'accendi') rinuncia(); else if (s && s !== 'togli' && s !== 'spegni') annulla(s); } });
function registra(t) {
  globalShortcut.unregisterAll(); alt.ferma();
  if (t === ALT) return (tastoOk = WIN.ok && alt.avvia());
  try { tastoOk = globalShortcut.register(t, () => daTasto()); } catch { tastoOk = false; }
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
  versione: VER, imparate: imparate(), config, tastoOk, agg: statoAgg, catalogo: CAT.leggi(), storia: storia(), casse: casse(),
  schermi: screen.getAllDisplays().map((d, i) => ({ id: String(d.id), nome: `Schermo ${i + 1}`, dim: `${Math.round(d.size.width * d.scaleFactor)}×${Math.round(d.size.height * d.scaleFactor)}` })),
  avvio: app.isPackaged ? app.getLoginItemSettings().openAtLogin : null,
}));
ipcMain.handle('config', (_e, d) => {
  if ('avvio' in d) { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!d.avvio, args: ['--nascosto'] }); }
  for (const k of Object.keys(BASE)) if (k in d && k !== 'tasto') config[k] = d[k];
  scrivi(CONFIG, config); if ('sopra' in d) { if (d.sopra) preparaSopra(); else if (scorta && !scorta.isDestroyed()) scorta.destroy(); }
  if ('vivo' in d) { chiudiSopra(); if (vivo()) preparaVelo(); else { acceso = false; cartello = null; riquadri = null; } sorveglia(); if (!vivo() && velo && !velo.isDestroyed()) velo.destroy(); aggiornaVassoio(); }
  return config;
});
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
ipcMain.handle('apriFile', async (_e, tante) => {
  const r = await dialog.showOpenDialog(win, { title: 'Scegli uno screenshot', filters: [{ name: 'Immagini', extensions: ['png', 'jpg', 'jpeg'] }], properties: tante ? ['openFile', 'multiSelections'] : ['openFile'] });
  if (r.canceled) return null;
  if (tante) return r.filePaths.slice(0, 15).map((f) => { const p = immagine(fs.readFileSync(f)); return p && salva(p); }).filter(Boolean);
  const p = immagine(fs.readFileSync(r.filePaths[0])); return p ? salva(p) : null;
});
ipcMain.handle('salvaRisultato', (_e, id, r) => { if (idOk(id) && (fresche.has(id) || fileScatto(id))) scrivi(path.join(SCATTI, `${id}.json`), r); });
const casse = () => { try { const l = JSON.parse(fs.readFileSync(CASSE, 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; } };
ipcMain.handle('salvaCasse', (_e, l) => { if (Array.isArray(l)) scrivi(CASSE, l); });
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
  vassoio?.setToolTip(`Rob Run Loot · ${nomeTasto()} per i riquadri`);
  vassoio?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Apri Rob Run Loot', click: mostra }, { label: vivo() ? `Accendi o spegni i riquadri (${nomeTasto()})` : `Fai lo screenshot (${nomeTasto()})`, click: () => setTimeout(() => daTasto(), 400) },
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
    const viva = radice === SCATTI && fresche.get(resto.replace(/\.png$/, '')); if (viva) return new Response(viva, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
    let f = path.resolve(radice, resto); if (radice === SCATTI && /^\d+\.png$/.test(resto)) f = fileScatto(resto.slice(0, -4)) || f;
    if (!f.startsWith(path.resolve(radice) + path.sep) || (radice === ROOT && !/^(src|assets|fonts|prove)[\\/]/.test(path.relative(ROOT, f)))) return new Response('', { status: 403 });
    return net.fetch(pathToFileURL(f).toString()).catch(() => new Response('', { status: 404 }));
  });
  crea();
  win.webContents.on('did-finish-load', gentile); win.webContents.once('did-finish-load', () => { preparaSopra(); if (vivo()) preparaVelo(); });
  win.webContents.on('did-finish-load', () => { sorveglia.guarda = null; });
  if (PROVA) { require('./prove/avvia')({ win, app, CAT, aggiorna, registra, scatta, storia, elimina, daTasto, chiudiSopra, istantanea, lenta, anticipa, conferma, annulla, foglio: () => foglio, anticipaVivo, rinuncia, sorveglia, config, velo: () => velo, vivo: () => ({ acceso, riquadri, cartello, fonte, guardia: !!guardia }), fingi: (f) => { gioco = f; } }); return; }
  vassoio = new Tray(nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png')).resize({ width: 32, height: 32, quality: 'best' }));
  vassoio.on('click', mostra); aggiornaVassoio();
  registra(config.tasto); scrivi(CONFIG, config); aggiornamenti();
  win.webContents.once('did-finish-load', () => aggiorna());
  setInterval(aggiorna, ORE);
});
