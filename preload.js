const { contextBridge, ipcRenderer, webUtils } = require('electron');
const su = (canale) => (fn) => ipcRenderer.on(canale, (_e, m) => fn(m));
contextBridge.exposeInMainWorld('api', {
  stato: () => ipcRenderer.invoke('stato'),
  finestra: (cosa) => ipcRenderer.send('finestra', cosa),
  config: (d) => ipcRenderer.invoke('config', d),
  tasto: (t) => ipcRenderer.invoke('tasto', t),
  scatta: () => ipcRenderer.invoke('scatta'),
  suFoto: su('foto'),
  importa: (buf) => ipcRenderer.invoke('importa', buf),
  apriFile: (tante) => ipcRenderer.invoke('apriFile', !!tante),
  salvaRisultato: (id, r) => ipcRenderer.invoke('salvaRisultato', id, r),
  eliminaScatto: (id) => ipcRenderer.invoke('eliminaScatto', id),
  impara: (id, png) => ipcRenderer.invoke('impara', id, png),
  suVivo: su('vivo'), suMouse: su('mouse'), riquadri: (d) => ipcRenderer.send('riquadri', d), suRiquadri: su('riquadri'), vivoCaduto: (m) => ipcRenderer.send('vivoCaduto', m),
  sopra: (d) => ipcRenderer.send('sopra', d), sopraPronta: (id) => ipcRenderer.send('sopraPronta', id), trovato: () => ipcRenderer.send('trovato'), chiudiSopra: () => ipcRenderer.send('chiudiSopra'), suSopra: su('sopra'), suFerma: su('ferma'),
  cercaVersione: () => ipcRenderer.send('cercaVersione'), installa: () => ipcRenderer.send('installa'), suVersione: su('versione'),
  cassa: (on) => ipcRenderer.send('cassa', on), salvaCasse: (l) => ipcRenderer.invoke('salvaCasse', l),
  aggiorna: () => ipcRenderer.invoke('aggiorna'),
  suScatto: su('scatto'), suConferma: su('conferma'), suCatalogo: su('catalogo'), suAvanza: su('avanza'), suErrore: su('errore'),
  percorso: (f) => webUtils.getPathForFile(f),
});
