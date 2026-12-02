'use strict';
// Movimientos y auditoría del inventario: datos reales, filtros, paginación y ocultación de importes sin permiso.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const L=require('../lib/unit-lifecycle'); const {runLedger}=require('../lib/inventory-ledger');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-ledger-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const u=db.prepare("SELECT id,name,role FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get(); const user={id:u.id,name:u.name,role:'admin'};
 const p=Number(DB.productsRepo.create({code:'LG-1',name:'Producto ficticio',cost:5,price:10,wholesale:8,stock:10,taxable:0,tax_pct:0}));
 DB.productsRepo.adjustStock(p,5,'entrada','Compra ficticia',null,user.id);
 DB.productsRepo.adjustStock(p,-2,'perdida','Producto dañado en vitrina',null,user.id);
 DB.salesRepo.create({customer:{id:1},user,type:'factura',session:null,payment:{method:'efectivo'},items:[{product_id:p,product_code:'LG-1',product_name:'Producto ficticio',qty:3,unit_price:10,unit_cost:5,taxable:0,tax_pct:0}]});
 const ph=Number(DB.productsRepo.create({code:'LG-2',name:'Equipo ficticio',cost:0,price:200,wholesale:100,stock:0,taxable:0,tax_pct:0,serialized:1})); DB.productUnitsRepo.setSerialized(ph,true);
 const unit=Number(DB.productUnitsRepo.create({product_id:ph,imei:'600000000000001',status:'en_stock',unit_cost:100}));
 L.transition(db,{unitId:unit,toState:'en_diagnostico',reason:'Revisión de batería',userId:user.id});
 const run=(raw,costs=true)=>runLedger(db,raw,{canViewCosts:costs});

 // Movimientos: existencias y cambios de estado juntos, con usuario y motivo reales; lo más reciente primero.
 let r=run({kind:'movimientos'}); assert.ok(r.total>=5); assert.ok(r.rows.some(x=>x.type==='entrada'&&x.reason==='Compra ficticia'&&x.user===u.name));
 assert.ok(r.rows.some(x=>x.type==='perdida'&&x.qty===-2&&x.before===15&&x.after===13)); assert.ok(r.rows.some(x=>x.type==='salida'&&x.saleId));
 const state=r.rows.find(x=>x.type==='estado'&&x.reason==='Revisión de batería'); assert.ok(state); assert.equal(state.typeLabel,'Disponible → En diagnóstico'); assert.equal(state.imei,'600000000000001'); assert.equal(state.qty,null);
 assert.equal(run({kind:'movimientos',filters:{types:['estado']}}).rows.every(x=>x.type==='estado'),true);
 assert.deepEqual([...new Set(run({kind:'movimientos',filters:{types:['entrada','perdida']}}).rows.map(x=>x.type))].sort(),['entrada','perdida']);
 assert.equal(run({kind:'movimientos',search:'bateria 6000000'}).rows.length,1); // sin acentos, por motivo e IMEI
 const today=db.prepare("SELECT date('now','localtime') d").get().d; assert.ok(run({kind:'movimientos',filters:{from:today,to:today}}).total>=5); assert.equal(run({kind:'movimientos',filters:{from:'2999-01-01'}}).total,0);
 assert.equal(run({kind:'movimientos',filters:{from:'no-es-fecha'}}).total,r.total); // fechas inválidas se ignoran
 // Orden y paginación en el servidor.
 const asc=run({kind:'movimientos',sort:{key:'qty',dir:'asc'},pageSize:25}); assert.equal(asc.rows[asc.rows.length-1].qty===null,true);   // los equipos sin cantidad quedan al final
 const small=run({kind:'movimientos',pageSize:25}); assert.equal(small.pageSize,25); assert.equal(run({kind:'movimientos',pageSize:7}).pageSize,50);
 // Auditoría: acciones registradas; los importes y costos se ocultan sin permiso.
 db.prepare("INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail) VALUES(?,?,?,?,?,?)").run(user.id,user.name,'ajuste_inventario','products',p,'Tipo: perdida | Cantidad: -2 | Motivo: dañado');
 db.prepare("INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail) VALUES(?,?,?,?,?,?)").run(user.id,user.name,'conteo_inventario_aplicado','inventory_counts',1,'3 cambio(s); aumento RD$120.00; disminución RD$40.00; Conteo ficticio');
 db.prepare("INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail) VALUES(?,?,?,?,?,?)").run(user.id,user.name,'login','users',1,'inicio de sesión');
 let a=run({kind:'auditoria'}); assert.ok(a.rows.every(x=>x.actionLabel)); assert.equal(a.rows.some(x=>x.action==='login'),false); // solo acciones del inventario
 assert.ok(a.rows.find(x=>x.action==='conteo_inventario_aplicado').detail.includes('RD$120.00'));
 a=run({kind:'auditoria'},false); assert.equal(a.rows.find(x=>x.action==='conteo_inventario_aplicado').detail,'(oculto: incluye costos o importes)');
 assert.ok(a.rows.find(x=>x.action==='ajuste_inventario').detail.includes('Cantidad: -2')); // lo que no es sensible se conserva
 assert.equal(run({kind:'auditoria',filters:{actions:['ajuste_inventario']}}).rows.every(x=>x.action==='ajuste_inventario'),true);
 assert.equal(run({kind:'auditoria',search:'conteo ficticio'},true).rows.length,1); assert.equal(run({kind:'auditoria',search:'conteo ficticio'},false).rows.length,0); // no se puede deducir el texto oculto buscando
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Movimientos y auditoría del inventario correctos');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
