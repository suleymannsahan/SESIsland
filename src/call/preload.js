'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('call', {
  do: (fn, arg) => ipcRenderer.invoke('call:do', { fn, arg }),
  pcm: (buf) => ipcRenderer.send('call:pcm', buf),
  on: (fn) => ipcRenderer.on('call:event', (_e, m) => fn(m)),
});
