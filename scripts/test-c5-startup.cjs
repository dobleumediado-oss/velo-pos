'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const Database = require('better-sqlite3');
const { runMigrations, initVersioning } = require('../versioning');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'velo-c5-startup-'));
const db=new Database(path.join(folder,'synthetic.db'));
let passed=0;
function test(label,run){run();passed++;console.log('PASS '+label);}
try {
  db.exec('CREATE TABLE db_migrations (version TEXT PRIMARY KEY,description TEXT); CREATE TABLE evidence (value TEXT);');
  let lastRan=false;
  const migrations=[
    { version:'synthetic-1',description:'First',run:db=>db.prepare('INSERT INTO evidence VALUES(?)').run('first') },
    { version:'synthetic-2',description:'Failure',run:db=>{db.prepare('INSERT INTO evidence VALUES(?)').run('rolled-back');throw Error('Synthetic injected failure');} },
    { version:'synthetic-3',description:'Last',run:()=>{lastRan=true;} },
  ];
  test('fallo de migración propaga estado y causa',()=>assert.throws(()=>runMigrations(db,migrations),error=>error.code==='MIGRATION_FAILED'&&error.migrationVersion==='synthetic-2'&&error.cause.message==='Synthetic injected failure'));
  test('rollback no registra versión fallida ni confirma escrituras parciales',()=>{
    assert.deepEqual(db.prepare('SELECT * FROM evidence').all(),[{value:'first'}]);
    assert.deepEqual(db.prepare('SELECT version FROM db_migrations').all(),[{version:'synthetic-1'}]);assert.equal(lastRan,false);
  });
  test('reintento conserva la aplicada y ejecuta solo pendientes',()=>{
    migrations[1].run=db=>db.prepare('INSERT INTO evidence VALUES(?)').run('second');
    assert.deepEqual(runMigrations(db,migrations),{ok:true,applied:2,pending:0});assert.equal(lastRan,true);
    assert.equal(db.prepare('SELECT COUNT(*) count FROM evidence').get().count,2);
    assert.deepEqual(runMigrations(db,migrations),{ok:true,applied:0,pending:0});
  });
  test('initVersioning no avanza app_version ni anuncia listo si falla un registro',()=>{
    db.exec("DELETE FROM db_migrations; CREATE TABLE app_info(key TEXT PRIMARY KEY,value TEXT); INSERT INTO app_info VALUES('app_version','previous-synthetic'); CREATE TRIGGER c5_reject_migration BEFORE INSERT ON db_migrations BEGIN SELECT RAISE(ABORT,'Synthetic migration marker failure'); END;");
    const messages=[],oldLog=console.log;console.log=(...args)=>messages.push(args.join(' '));
    try { assert.throws(()=>initVersioning(db,folder),error=>error.code==='MIGRATION_FAILED'); }
    finally { console.log=oldLog; }
    assert.equal(db.prepare("SELECT value FROM app_info WHERE key='app_version'").get().value,'previous-synthetic');
    assert(!messages.some(message=>message.includes('[VERSION]')&&message.includes('lista')));
  });
  test('rama de error solicita salida 1; headless sin diálogo',()=>{
    const source=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
    const start=source.indexOf("    logError('DB', 'Error al inicializar:");
    const end=source.indexOf('    return;',start)+'    return;'.length;
    assert(start>=0&&end>start);
    for(const headless of [true,false]){
      const exits=[],dialogs=[];
      vm.runInNewContext('(function(e){'+source.slice(start,end)+'})(new Error("Synthetic startup failure"))',{
        RUNTIME:{headless},logError:()=>{},console:{error:()=>{}},dialog:{showErrorBox:(...a)=>dialogs.push(a)},app:{exit:code=>exits.push(code)},
      });
      assert.deepEqual(exits,[1]);assert.equal(dialogs.length,headless?0:1);
    }
  });
  console.log('C5 arranque: '+passed+' escenarios aprobados; SQLite temporal sintético');
} finally { db.close();fs.rmSync(folder,{recursive:true,force:true}); }
