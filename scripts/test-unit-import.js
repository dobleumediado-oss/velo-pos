'use strict';
// Importación de equipos desde CSV/Excel: lectura, validación por fila, duplicados, permisos, atomicidad y plantilla.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const I=require('../lib/unit-import'); const {buildExcelReport}=require('../src/main/excel-report');
const {openBranchStock}=require('../lib/inventory-branch-opening');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-import-')); let db;
(async()=>{ try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const user=db.prepare("SELECT id FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get().id; const repos={productsRepo:DB.productsRepo,productUnitsRepo:DB.productUnitsRepo};
 const imeiOk=base=>{ let s=0; for(let i=0;i<14;i++){ let d=Number(base[13-i]); if(i%2===0){ d*=2; if(d>9) d-=9; } s+=d; } return base+String((10-(s%10))%10); };
 const I1=imeiOk('49015420323751'), I2=imeiOk('35387923425263'), I3=imeiOk('35693803564380'), I4=imeiOk('35098112345678'), IBAD=I1.slice(0,14)+String((Number(I1[14])+1)%10);

 // ── CSV ──
 const csv='﻿Marca;Modelo;IMEI;Notas\r\n"Apple";"iPhone, 14";'+I1+';"dice ""hola""\r\nsegunda línea"\r\n';
 const parsed=I.parseCsv(csv); assert.deepEqual(parsed[0],['Marca','Modelo','IMEI','Notas']); assert.equal(parsed[1][1],'iPhone, 14'); assert.equal(parsed[1][3],'dice "hola"\nsegunda línea'); assert.equal(parsed.length,2);
 assert.deepEqual(I.parseCsv('a,b\n\n1,2\n'),[['a','b'],['1','2']]);
 // ── Excel: la plantilla vuelve a leerse y trae encabezados por encima del título ──
 const sheets=I.templateSheets({canViewCosts:true}); const wb=buildExcelReport({title:'Plantilla',sheets}); const buf=Buffer.from(await wb.xlsx.writeBuffer());
 const fromXlsx=await I.readTable(buf,'.xlsx'); assert.ok(fromXlsx.headers.includes('Marca')&&fromXlsx.headers.includes('IMEI')&&fromXlsx.headers.includes('Costo')); assert.equal(fromXlsx.rows.length,1); assert.equal(fromXlsx.rows[0][1],'iPhone 14 Pro');
 assert.equal(I.templateSheets({canViewCosts:false})[0].columns.some(c=>/costo/i.test(c.header)),false,'la plantilla sin permiso no pide costos');
 await assert.rejects(()=>I.readTable(Buffer.from('x'),'.pdf'),/\.csv o \.xlsx/); await assert.rejects(()=>I.readTable(Buffer.alloc(0),'.csv'),/vacío/); await assert.rejects(()=>I.readTable(Buffer.from('a,b\n1,2'),'.csv'),/encabezados/);

 // ── Validación ──
 const base=DB.productsRepo.create({code:'IP13',name:'Apple · iPhone 13',brand:'Apple',model:'iPhone 13',cost:0,price:900,wholesale:800,stock:0,taxable:1,tax_pct:18,serialized:1}); DB.productUnitsRepo.setSerialized(Number(base),true);
 DB.productUnitsRepo.create({product_id:Number(base),imei:I4,status:'en_stock',unit_cost:500});   // ya registrado
 db.prepare("INSERT INTO suppliers(name,status) VALUES('Proveedor Uno','activo')").run();
 const H=['Marca','Modelo','IMEI','Serial','Capacidad','Color','Condición','Grado','Batería %','Costo','Precio de venta','Garantía hasta','Proveedor','Estado inicial','Notas'];
 const rows=[
  ['Apple','iPhone 13',I1,'','128 GB','Negro','usado','A','91','500','999','30/06/2027','Proveedor Uno','',''],          // 2 ok (modelo existente; precio ignorado → aviso)
  ['Apple','iPhone 16',I2,'','256 GB','Azul','nuevo','','','650','1500','2027-01-31','Proveedor Dos','','nota'],        // 3 modelo nuevo con precio; proveedor desconocido → aviso
  ['Apple','iPhone 16',I3,'','512 GB','Azul','nuevo','','','700','1400','','','pendiente_inspeccion',''],              // 4 mismo modelo nuevo, otro precio → aviso
  ['Samsung','Galaxy S',imeiOk('35111111111111'),'','','','nuevo','','','','','','','',''],                                // 5 modelo inexistente sin precio → error
  ['Apple','iPhone 13',IBAD,'','','','usado','','','','','','','',''],                                                     // 6 IMEI con dígito verificador malo
  ['Apple','iPhone 13',I1,'','','','usado','','','','','','','',''],                                                       // 7 repetido en el archivo
  ['Apple','iPhone 13',I4,'','','','usado','','','','','','','',''],                                                       // 8 ya registrado en el sistema
  ['Apple','iPhone 13','','AB12','','','roto','Z','120','abc','','2027-02-30','','espera',''],                            // 9 varios errores
  ['','','','','','','','','','','','','','',''],                                                                          // vacía: se ignora
  ['Apple','iPhone 13','','','','','nuevo','','','','','','','',''],                                                       // 11 sin IMEI ni serial
 ];
 const findUnit=id=>DB.productUnitsRepo.findByImei(id);
 const pv=I.validate(db,{headers:H,rows},{createModels:true,canViewCosts:true,findUnit});
 const byLine=n=>pv.rows.find(r=>r.line===n);
 assert.equal(pv.rows.length,9); assert.deepEqual(pv.counts,{total:9,ok:0,warning:3,error:6,newModels:1});
 assert.equal(byLine(2).status,'warning'); assert.ok(byLine(2).warnings.some(w=>w.includes('se ignora'))); assert.equal(byLine(2).product.isNew,false); assert.equal(byLine(2).data.garantiaDate,'2027-06-30');
 assert.equal(byLine(3).product.isNew,true); assert.ok(byLine(3).warnings.some(w=>w.includes('Proveedor Dos')));
 assert.ok(byLine(4).warnings.some(w=>w.includes('primera fila'))); assert.equal(byLine(4).data.estado,'pendiente_inspeccion');
 assert.ok(byLine(5).errors.some(e=>e.includes('falta un precio'))); assert.ok(byLine(6).errors.some(e=>e.includes('IMEI no válido'))); assert.ok(byLine(7).errors.some(e=>e.includes('repetido en el archivo (fila 2)')));
 assert.ok(byLine(8).errors.some(e=>e.includes('ya está registrado'))); const e9=byLine(9).errors.join('|'); for (const part of ['Condición no válida','Grado no válido','batería','Costo no válido','Esa fecha no existe','Estado inicial no válido']) assert.ok(e9.toLowerCase().includes(part.toLowerCase()),part);
 assert.ok(byLine(11).errors.some(e=>e.includes('IMEI o serial')));
 // Sin crear modelos: el modelo nuevo es error. Sin permiso de costos: la columna se ignora y se avisa.
 assert.ok(I.validate(db,{headers:H,rows:[rows[1]]},{createModels:false,canViewCosts:true,findUnit}).rows[0].errors.some(e=>e.includes('no existe')));
 const noCost=I.validate(db,{headers:H,rows:[rows[0]]},{createModels:false,canViewCosts:false,findUnit}); assert.ok(noCost.columns.notes[0].includes('costo')); assert.equal(noCost.columns.recognized.includes('costo'),false);
 assert.throws(()=>I.validate(db,{headers:['Modelo','IMEI'],rows:[['x',I1]]},{findUnit}),/Faltan columnas obligatorias: Marca/);
 assert.throws(()=>I.validate(db,{headers:H,rows:[]},{findUnit}),/no tiene filas/); assert.throws(()=>I.validate(db,{headers:H,rows:Array.from({length:2001},()=>rows[0])},{findUnit}),/supera 2000/);

 // ── Ejecución ──
 const before=()=>({units:db.prepare('SELECT COUNT(*) n FROM product_units').get().n,products:db.prepare('SELECT COUNT(*) n FROM products').get().n});
 const snap=before(); assert.throws(()=>I.execute(db,pv,{repos,userId:user,onErrors:'cancelar',canViewCosts:true}),/6 fila\(s\) con errores/); assert.deepEqual(before(),snap,'con errores y «cancelar» no se escribe nada');
 const done=I.execute(db,pv,{repos,userId:user,onErrors:'omitir',canViewCosts:true});
 assert.deepEqual({created:done.created,modelsCreated:done.modelsCreated,skipped:done.skipped},{created:3,modelsCreated:1,skipped:6});
 const unit=imei=>db.prepare('SELECT * FROM product_units WHERE imei=?').get(imei);
 const u1=unit(I1), u2=unit(I2), u3=unit(I3);
 assert.equal(u1.condition,'usado'); assert.equal(u1.grade,'A'); assert.equal(u1.battery_health,91); assert.equal(u1.unit_cost,500); assert.equal(u1.supplier_warranty_until,'2027-06-30'); assert.ok(u1.supplier_id); assert.equal(u1.status,'en_stock'); assert.equal(u1.product_id,Number(base));
 assert.equal(db.prepare('SELECT price FROM products WHERE id=?').get(Number(base)).price,900,'un modelo existente nunca cambia de precio');
 const model=db.prepare("SELECT * FROM products WHERE UPPER(brand)='APPLE' AND UPPER(model)='IPHONE 16'").get(); assert.equal(model.price,1500); assert.equal(model.serialized,1); assert.ok(model.code&&model.barcode); assert.equal(u2.product_id,model.id); assert.equal(u3.product_id,model.id);   // un solo modelo para dos filas
 assert.equal(u3.status,'servicio'); assert.equal(u3.lifecycle_state,'pendiente_inspeccion'); assert.equal(u2.supplier_id,null);
 assert.ok(db.prepare("SELECT 1 FROM product_unit_events WHERE unit_id=? AND to_state='disponible'").get(u1.id)); assert.ok(db.prepare("SELECT 1 FROM product_unit_events WHERE unit_id=? AND to_state='pendiente_inspeccion'").get(u3.id));
 // Repetir el mismo archivo: todo son duplicados, nada cambia.
 const again=I.validate(db,{headers:H,rows:[rows[0],rows[1]]},{createModels:true,canViewCosts:true,findUnit}); assert.equal(again.counts.error,2); const s2=before(); assert.throws(()=>I.execute(db,again,{repos,userId:user,onErrors:'omitir',canViewCosts:true}),/No hay filas válidas/); assert.deepEqual(before(),s2);
 // Sin permiso de costos el costo no se guarda.
 const iNoCost=imeiOk('35222222222222'); const pc=I.validate(db,{headers:H,rows:[['Apple','iPhone 13',iNoCost,'','','','nuevo','','','777','','','','','']]},{canViewCosts:false,findUnit}); I.execute(db,pc,{repos,userId:user,canViewCosts:false}); assert.equal(unit(iNoCost).unit_cost,0);
 // El modelo lo crea otra persona entre la vista previa y la confirmación: se reutiliza, no se duplica.
 const iRace=imeiOk('35333333333333'); const pr=I.validate(db,{headers:H,rows:[['Google','Pixel 9',iRace,'','','','nuevo','','','','800','','','','']]},{createModels:true,canViewCosts:false,findUnit}); assert.equal(pr.rows[0].product.isNew,true);
 const other=Number(DB.productsRepo.create({code:'PX9',name:'Google · Pixel 9',brand:'Google',model:'Pixel 9',cost:0,price:850,wholesale:850,stock:0,taxable:1,tax_pct:18,serialized:1})); DB.productUnitsRepo.setSerialized(other,true);
 const rr=I.execute(db,pr,{repos,userId:user}); assert.equal(rr.modelsCreated,0); assert.equal(unit(iRace).product_id,other); assert.equal(db.prepare("SELECT COUNT(*) n FROM products WHERE UPPER(brand)='GOOGLE'").get().n,1);
 // Inventario por sucursal: sin sucursal, la importación completa se revierte (incluido el modelo nuevo).
 const branch=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid); openBranchStock(db,branch);
 const iBr=imeiOk('35444444444444'); const pb=I.validate(db,{headers:H,rows:[['Nothing','Phone 2',iBr,'','','','nuevo','','','','500','','','','']]},{createModels:true,findUnit}); const s3=before();
 assert.throws(()=>I.execute(db,pb,{repos,userId:user,branchOptions:{}}),/sucursal de inventario asignada/); assert.deepEqual(before(),s3,'todo o nada, también el modelo nuevo');
 I.execute(db,pb,{repos,userId:user,branchOptions:{branchId:branch}}); assert.equal(db.prepare('SELECT branch_id FROM inventory_branch_opening_unit WHERE unit_id=?').get(unit(iBr).id).branch_id,branch);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Importación de equipos correcta');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); } })().catch(e=>{ console.error(e); process.exit(1); });
