'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('aura', { on: (f) => ipcRenderer.on('aura', (_e, m) => f(m)) });
