'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('butterPrompt', {
    receive: callback => ipcRenderer.once('butter:show', (_, options) => callback(options)),
    ready: height => ipcRenderer.send('butter:ready', height),
    answer: index => ipcRenderer.send('butter:answer', index)
});
