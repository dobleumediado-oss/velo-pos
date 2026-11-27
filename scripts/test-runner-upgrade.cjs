'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'velo-upgrade-runner-'));
const DB=require('../database');
try{
 DB.initDB(dir);require('../versioning').initVersioning(DB.getDB(),dir);
 const file=DB.getDB().name;DB.getDB().close();
 const result=spawnSync(process.execPath,[path.join(__dirname,'test-suite-upgrade-safety.js'),file],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},stdio:'inherit'});
 if(result.error)throw result.error;process.exitCode=result.status??1;
}finally{try{DB.getDB().close();}catch{}fs.rmSync(dir,{recursive:true,force:true});}
