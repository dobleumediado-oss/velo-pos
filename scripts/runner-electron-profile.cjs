'use strict';
module.exports=function configure(){
 const profile=process.env.VELO_RUNNER_PROFILE;
 if(!profile)return; // Compatibilidad con invocaciones antiguas fuera del runner.
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const parent=path.dirname(profile);
 if(path.dirname(parent)!==os.tmpdir()||!/^velo-runner-[a-z0-9]+$/i.test(path.basename(parent))||path.basename(profile)!=='electron-user-data')throw Error('Perfil Electron fuera del temporal propio');
 fs.mkdirSync(profile,{recursive:true,mode:0o700});
 const {app,session}=require('electron');
 app.setPath('userData',profile);app.setPath('sessionData',profile);
 app.commandLine.appendSwitch('disable-background-networking');
 const stats={blocked:0};
 const guard=s=>s.webRequest.onBeforeRequest((details,callback)=>{
  let allowed=false;
  try{const u=new URL(details.url);allowed=['file:','data:','blob:','about:','devtools:'].includes(u.protocol)||(['http:','https:','ws:','wss:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname));}catch{}
  if(!allowed)stats.blocked++;
  callback({cancel:!allowed});
 });
 app.on('session-created',guard);app.whenReady().then(()=>guard(session.defaultSession));
 return stats;
};
