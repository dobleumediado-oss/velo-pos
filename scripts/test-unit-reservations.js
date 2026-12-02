'use strict';
// Reservas de equipos por cliente: una sola activa, vencimiento, regla de venta y cancelación (datos ficticios).
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const R=require('../lib/unit-reservations'); const L=require('../lib/unit-lifecycle');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-reservations-')); let db;
(async()=>{ try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 assert.ok(db.prepare("SELECT 1 FROM db_migrations WHERE version='1.67.5-unit-reservations'").get());
 const u=db.prepare("SELECT id,name,role FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get(); const admin={id:u.id,name:u.name,role:'admin'};
 const clerk=Number(db.prepare("INSERT INTO users(name,email,password,role,active) VALUES('Vendedor ficticio','vend-rs@ejemplo.test','x','cajero',1)").run().lastInsertRowid);
 const cust=name=>{ const r=DB.customersRepo.create({name,phone:'8095550000'}); return Number(r.id||r.customerId||r); };
 const ana=cust('Ana Cliente'); const beto=cust('Beto Cliente');
 const p=Number(DB.productsRepo.create({code:'RS-1',name:'Equipo ficticio',cost:100,price:200,wholesale:200,stock:0,taxable:0,tax_pct:0,serialized:1})); DB.productUnitsRepo.setSerialized(p,true);
 const mk=imei=>Number(DB.productUnitsRepo.create({product_id:p,imei,status:'en_stock',unit_cost:100}));
 const status=id=>db.prepare('SELECT status FROM product_units WHERE id=?').get(id).status;
 const sell=(unit,customerId)=>DB.salesRepo.create({customer:{id:customerId},user:admin,type:'factura',session:null,payment:{method:'efectivo'},
   items:[{product_id:p,product_code:'RS-1',product_name:'Equipo ficticio',qty:1,unit_price:200,unit_cost:100,taxable:0,tax_pct:0,product_unit_id:unit}]});
 const u1=mk('700000000000001'), u2=mk('700000000000002'), u3=mk('700000000000003');

 // Reservar: validaciones.
 assert.throws(()=>R.reserve(db,{unitId:u1,customerId:1,userId:clerk}),/cliente registrado/);          // consumidor final
 assert.throws(()=>R.reserve(db,{unitId:u1,customerId:999999,userId:clerk}),/cliente registrado/);
 assert.throws(()=>R.reserve(db,{unitId:u1,customerId:ana,days:0,userId:clerk}),/de 1 a 30/); assert.throws(()=>R.reserve(db,{unitId:u1,customerId:ana,days:31,userId:clerk}),/de 1 a 30/);
 const r1=R.reserve(db,{unitId:u1,customerId:ana,days:2,notes:'Pasa a buscarlo el viernes',userId:clerk});
 assert.equal(r1.status,'activa'); assert.equal(r1.customer.toLowerCase(),'ana cliente'); assert.equal(status(u1),'reservado'); assert.equal(L.describe(db,u1).state,'reservado'); assert.deepEqual(L.describe(db,u1).allowed,[]);
 assert.ok(r1.hoursLeft>=46&&r1.hoursLeft<=48);
 assert.throws(()=>R.reserve(db,{unitId:u1,customerId:beto,userId:clerk}),/Solo se puede reservar un equipo disponible/);   // doble reserva
 assert.throws(()=>db.prepare("INSERT INTO unit_reservations(unit_id,customer_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run(u1,beto),/UNIQUE/);   // y la base lo impide aunque se salte la regla
 assert.throws(()=>L.transition(db,{unitId:u1,toState:'disponible',reason:'Intento manual',userId:admin.id}),/No se puede pasar/);   // «reservado» no se cambia a mano
 // Regla de venta: solo el cliente que reservó.
 assert.throws(()=>sell(u1,beto),/reservado para/); assert.throws(()=>sell(u1,1),/reservado para/); assert.equal(status(u1),'reservado');
 const sold=sell(u1,ana); assert.ok(sold.saleId); assert.equal(status(u1),'vendido'); const done=R.get(db,r1.id); assert.equal(done.status,'convertida'); assert.equal(done.saleId,sold.saleId);
 assert.equal(R.list(db,{status:'activa'}).length,0);
 // Anular la venta devuelve el equipo a disponible y se puede reservar de nuevo.
 DB.salesRepo.cancel(sold.saleId,'Anulación ficticia',admin.id,admin.name); assert.equal(status(u1),'en_stock');
 // Cancelar: motivo, y solo quien creó o un administrador.
 const r2=R.reserve(db,{unitId:u2,customerId:beto,userId:clerk});
 assert.throws(()=>R.cancel(db,{id:r2.id,reason:'ab',userId:clerk}),/motivo/);
 const otherClerk=Number(db.prepare("INSERT INTO users(name,email,password,role,active) VALUES('Otro vendedor','otro-rs@ejemplo.test','x','cajero',1)").run().lastInsertRowid);
 assert.throws(()=>R.cancel(db,{id:r2.id,reason:'Cliente desistió',userId:otherClerk}),/quien la creó o un administrador/);
 const canceled=R.cancel(db,{id:r2.id,reason:'Cliente desistió',userId:admin.id,canManageAll:true}); assert.equal(canceled.status,'cancelada'); assert.equal(status(u2),'en_stock');
 assert.throws(()=>R.cancel(db,{id:r2.id,reason:'Otra vez',userId:admin.id,canManageAll:true}),/ya no está activa/);
 assert.ok(sell(u2,ana).saleId); // liberado: cualquiera puede comprarlo
 // Vencimiento: se libera solo, con evento, y otro cliente puede reservar.
 const r3=R.reserve(db,{unitId:u3,customerId:ana,days:1,userId:clerk}); assert.equal(R.expiringSoon(db,{hours:24}).length,1);
 db.prepare("UPDATE unit_reservations SET expires_at=datetime('now','localtime','-1 minute') WHERE id=?").run(r3.id);
 assert.equal(R.list(db,{status:'activa'}).length,0); assert.equal(R.get(db,r3.id).status,'vencida'); assert.equal(status(u3),'en_stock');
 assert.ok(L.getTimeline(db,u3).some(e=>e.reason==='Reserva vencida'&&e.to_state==='disponible'));
 const r4=R.reserve(db,{unitId:u3,customerId:beto,userId:clerk}); assert.equal(r4.customer.length>0,true);
 // La venta también libera una reserva vencida sin esperar a nadie.
 db.prepare("UPDATE unit_reservations SET expires_at=datetime('now','localtime','-1 minute') WHERE id=?").run(r4.id);
 assert.ok(sell(u3,ana).saleId); assert.equal(R.get(db,r4.id).status,'vencida');
 // El POS ofrece el equipo reservado solo a su cliente.
 const u4=mk('700000000000004'); R.reserve(db,{unitId:u4,customerId:ana,userId:clerk});
 assert.deepEqual(R.reservedForCustomer(db,{productId:p,customerId:ana}).map(x=>x.id),[u4]); assert.deepEqual(R.reservedForCustomer(db,{productId:p,customerId:beto}),[]); assert.deepEqual(R.reservedForCustomer(db,{productId:p,customerId:1}),[]);
 // Equipos faltantes o vendidos no se reservan; la configuración cambia la duración por defecto.
 assert.throws(()=>R.reserve(db,{unitId:u3,customerId:ana,userId:clerk}),/disponible/);
 db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('inventory_reservation_days','5')").run(); const u5=mk('700000000000005'); const r5=R.reserve(db,{unitId:u5,customerId:beto,userId:clerk}); assert.ok(r5.hoursLeft>=118&&r5.hoursLeft<=120);
 // Ficha, recomendaciones y POS ven la reserva.
 const {getUnitProfile}=require('../lib/unit-profile'); const prof=getUnitProfile(db,{unitId:u4,canViewCosts:false});
 assert.equal(prof.unit.state,'reservado'); assert.equal(prof.unit.reservation.customerId,ana); assert.equal(prof.reservations.length,1);
 db.prepare("UPDATE unit_reservations SET expires_at=datetime('now','localtime','+3 hours') WHERE unit_id=? AND status='activa'").run(u4);
 const Recs=require('../lib/inventory-recommendations'); Recs.refresh(db,{}); const exp=Recs.list(db,{status:'abierta',canViewCosts:false}).find(r=>r.kind==='reservation_expiring');
 assert.ok(exp&&exp.severity==='high'&&exp.reason.toLowerCase().includes('ana cliente')&&exp.records[0].id===u4);
 const {registerCatalogReadHandlers}=require('../src/main/ipc/handlers/catalog-read'); const handlers={}; registerCatalogReadHandlers({ipcMain:{handle:(n,f)=>{handlers[n]=f;}},productsRepo:DB.productsRepo,productUnitsRepo:DB.productUnitsRepo,getDb:()=>db,canViewCosts:()=>true});
 const forAna=await handlers['productUnits:listForProduct']({}, {productId:p,status:'en_stock',customerId:ana,requestUserId:admin.id}); const forBeto=await handlers['productUnits:listForProduct']({}, {productId:p,status:'en_stock',customerId:beto,requestUserId:admin.id});
 assert.ok(forAna.data.some(x=>x.id===u4&&x.reserved_for_you===1)); assert.equal(forBeto.data.some(x=>x.id===u4),false); assert.ok(forBeto.data.some(x=>x.id===u5&&x.reserved_for_you===1)); assert.equal(forAna.data.some(x=>x.id===u5),false); // cada cliente ve solo lo suyo
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Reservas de equipos por cliente correctas');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); } })().catch(e=>{ console.error(e); process.exit(1); });
