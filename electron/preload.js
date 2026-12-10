// Ponte segura entre a interface (www/) e o processo principal do Electron.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('NSABridge', {
  platform: 'electron',
  os: process.platform,
  canLogin: true,
  canBackground: true,
  login: (origin) => ipcRenderer.invoke('nsa:login', origin),
  http: (opts) => ipcRenderer.invoke('nsa:http', opts),
  logout: () => ipcRenderer.invoke('nsa:logout'),
  notify: (title, body) => ipcRenderer.invoke('notify', title, body),
  setAutostart: (on) => ipcRenderer.invoke('app:autostart', on),
  setTema: (tema) => ipcRenderer.invoke('app:tema', tema),
  storage: {
    get: (key) => ipcRenderer.invoke('store:get', key),
    set: (key, value) => ipcRenderer.invoke('store:set', key, value),
  },
  onSyncNow: (cb) => ipcRenderer.on('sync-now', () => cb()),
  onDadosExtensao: (cb) => ipcRenderer.on('dados-extensao', (_e, pacote) => cb(pacote)),
});
