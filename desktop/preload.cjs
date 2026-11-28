'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const call=(name,...args)=>ipcRenderer.invoke('fc:'+name,...args);
contextBridge.exposeInMainWorld('faro',Object.freeze({status:()=>call('status'),login:(e,p)=>call('login',e,p),logout:()=>call('logout'),accounts:()=>call('accounts'),history:(a,p)=>call('history',a,p),select:a=>call('select',a),download:(a,r,f)=>call('download',a,r,f)}));
