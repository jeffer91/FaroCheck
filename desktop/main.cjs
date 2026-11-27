const {app,BrowserWindow,shell}=require('electron');
const base='https://jeffer91.github.io/FaroCheck/';
const allowed=url=>{try{const u=new URL(url);return u.origin===new URL(base).origin&&u.pathname.startsWith('/FaroCheck/')}catch{return false}};
app.whenReady().then(()=>{
 const win=new BrowserWindow({width:1150,height:800,minWidth:650,minHeight:500,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
 win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 win.webContents.on('will-navigate',(event,url)=>{if(!allowed(url)){event.preventDefault();}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.loadURL(base).catch(()=>win.loadURL('data:text/plain,FaroCheck%20no%20est%C3%A1%20disponible.%20Compruebe%20su%20conexi%C3%B3n.'));
});
app.on('window-all-closed',()=>app.quit());
// Preview shell only. OAuth must use a system-browser PKCE flow with secure callback before distribution.
