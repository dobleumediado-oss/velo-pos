'use strict';
const fs=require('fs'), os=require('os'), path=require('path'), assert=require('assert/strict');
const Database=require('better-sqlite3'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-lock-')); const file=path.join(dir,'test.db');
const first=new Database(file), second=new Database(file,{timeout:1});
try {
 first.pragma('journal_mode=WAL'); first.exec("CREATE TABLE branches(id INTEGER PRIMARY KEY,active INTEGER); CREATE TABLE products(id INTEGER PRIMARY KEY,stock REAL,serialized INTEGER); CREATE TABLE product_units(id INTEGER PRIMARY KEY,product_id INTEGER,status TEXT); INSERT INTO branches VALUES(1,1); INSERT INTO products VALUES(1,4,0)");
 first.exec('BEGIN IMMEDIATE'); first.prepare('UPDATE products SET stock=3 WHERE id=1').run();
 assert.throws(()=>openBranchStock(second,1), error=>error.code==='SQLITE_BUSY');
 first.exec('COMMIT'); openBranchStock(second,1);
 assert.equal(second.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=1').get().quantity,3);
 assert.equal(second.pragma('integrity_check',{simple:true}),'ok'); console.log('Concurrencia de apertura correcta');
} finally { if(first.inTransaction) first.exec('ROLLBACK'); first.close(); second.close(); fs.rmSync(dir,{recursive:true,force:true}); }
