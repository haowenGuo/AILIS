'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const chip={};
for (const name of ['list','expand','begin','end','ask','cancel','close','ready']) {
    chip[name]=(...args)=>ipcRenderer.invoke('ailis-live:'+name,...args);
}
chip.audio=(id,data)=>ipcRenderer.send('ailis-live:audio',id,data);
chip.onWords=fn=>ipcRenderer.on('ailis-live:words',(_,id,data)=>fn(id,data));
chip.onEnd=fn=>ipcRenderer.on('ailis-live:ended',(_,id,text)=>fn(id,text));
contextBridge.exposeInMainWorld('chip',chip);
