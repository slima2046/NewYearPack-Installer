'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  install: (opts) => ipcRenderer.invoke('install', opts),
  openPath: (p) => ipcRenderer.invoke('open-path', p),
  win: (cmd) => ipcRenderer.send('win', cmd),
  onEvent: (cb) => {
    const handler = (_e, ev) => cb(ev);
    ipcRenderer.on('install-event', handler);
    return () => ipcRenderer.removeListener('install-event', handler);
  }
});
