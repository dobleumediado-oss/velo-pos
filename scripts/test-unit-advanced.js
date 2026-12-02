'use strict';
// Registro avanzado de equipos en la base: IMEI secundario único, atributos opcionales, edición, ficha y búsqueda.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const Q=require('../lib/inventory-query'); const {getUnitProfile}=require('../lib/unit-profile'); const L=require('../lib/unit-lifecycle');
const imeiOk=base=>{ let s=0; for(let i=0;i<14;i++){ let d=Number(base[13-i]); if(i%2===0){ d*=2; if(d>9) d-=9; } s+=d; } return base+String((10-(s%10))%10); };
const I1=imeiOk('49015420323751'), I2=imeiOk('35387923425263'), I3=imeiOk('35693803564380'), I4=imeiOk('35098112345678'), I5=imeiOk('35111111111111');
// Sin la migración, pedir el registro avanzado falla con un mensaje claro y no deja nada a medias.
const dirOld=fs.mkdtempSync(path.join(os.tmpdir(),'velo-adv-old-')); let dbOld=DB.initDB(dirOld);
try {
 const p0=Number(DB.productsRepo.create({code:'AV0',name:'Equipo ficticio',cost:1,price:2,wholesale:2,stock:0,taxable:0,tax_pct:0,serialized:1})); DB.productUnitsRepo.setSerialized(p0,true);
 assert.throws(()=>DB.productUnitsRepo.create({product_id:p0,imei:I1,imei2:I2,status:'en_stock'}),/no está disponible todavía/);
 assert.equal(dbOld.prepare('SELECT COUNT(*) n FROM product_units').get().n,0);
 assert.ok(DB.productUnitsRepo.create({product_id:p0,imei:I1,status:'en_stock'}),'el registro rápido sigue funcionando sin migración');
} finally { dbOld.close(); fs.rmSync(dirOld,{recursive:true,force:true}); }

const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-adv-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 assert.ok(db.prepare("SELECT 1 FROM db_migrations WHERE version='1.67.6-unit-advanced'").get());
 const u=db.prepare("SELECT id,name,role FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get(); const admin={id:u.id,name:u.name,role:'admin'};
 const p=Number(DB.productsRepo.create({code:'AV1',name:'Equipo ficticio',brand:'Marca',model:'M1',cost:100,price:200,wholesale:200,stock:0,taxable:0,tax_pct:0,serialized:1})); DB.productUnitsRepo.setSerialized(p,true);
 const row=id=>db.prepare('SELECT imei,imei2,extra_json,status,lifecycle_state FROM product_units WHERE id=?').get(id);
 // Crear con registro avanzado.
 const a=Number(DB.productUnitsRepo.create({product_id:p,imei:I1,imei2:I2,sim_type:'dual_sim',esim:'si',region:'República Dominicana',carrier:'Desbloqueado',location:'Vitrina 2',screen_state:'bueno',body_state:'regular',camera_state:'bueno',status:'en_stock',unit_cost:100}));
 assert.equal(row(a).imei2,I2); assert.deepEqual(JSON.parse(row(a).extra_json),{sim_type:'dual_sim',esim:'si',region:'República Dominicana',carrier:'Desbloqueado',location:'Vitrina 2',screen_state:'bueno',body_state:'regular',camera_state:'bueno'});
 // Registro rápido: sin columnas llenas y el JSON queda vacío (no se inventa nada).
 const q=Number(DB.productUnitsRepo.create({product_id:p,imei:I3,status:'en_stock',unit_cost:100})); assert.equal(row(q).imei2,null); assert.equal(row(q).extra_json,null);
 // Conflictos entre IMEI principal y secundario, y con seriales.
 assert.throws(()=>DB.productUnitsRepo.create({product_id:p,imei:I4,imei2:I2}),/IMEI secundario .* ya está registrado/);          // el secundario ya es secundario de otro
 assert.throws(()=>DB.productUnitsRepo.create({product_id:p,imei:I4,imei2:I1}),/IMEI secundario .* ya está registrado/);          // el secundario es el principal de otro
 assert.throws(()=>DB.productUnitsRepo.create({product_id:p,imei:I2}),/ya está registrado/);                                       // el principal nuevo es el secundario de otro
 assert.throws(()=>DB.productUnitsRepo.create({product_id:p,imei:I4,imei2:I4}),/igual al principal/);
 assert.throws(()=>DB.productUnitsRepo.create({product_id:p,imei:I4,imei2:'123'}),/IMEI secundario no válido/); assert.throws(()=>DB.productUnitsRepo.create({product_id:p,imei:I4,sim_type:'tres'}),/Tipo de SIM no válido/);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM product_units WHERE imei=?").get(I4).n,0,'un rechazo no deja unidades a medias');
 assert.equal(DB.productUnitsRepo.findByImei(I2).id,a,'se encuentra por IMEI secundario');
 // Lote: un secundario repetido dentro del mismo lote revierte todo.
 assert.throws(()=>DB.productUnitsRepo.createMany(p,[{imei:I4,imei2:I5},{imei:imeiOk('35222222222222'),imei2:I5}]),/ya está registrado/);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM product_units WHERE imei=?").get(I4).n,0);
 // «Requiere inspección»: el equipo no se vende hasta inspeccionarlo.
 const [ins]=DB.productUnitsRepo.createMany(p,[{imei:I4,imei2:I5,initial_state:'pendiente_inspeccion',screen_state:'regular',location:'Taller'}]);
 assert.equal(L.describe(db,ins).state,'pendiente_inspeccion'); assert.equal(row(ins).status,'servicio'); assert.equal(row(ins).imei2,I5);
 // Editar: mismo valor propio es válido; uno ajeno no; vaciar quita el dato; sin esos campos no se tocan.
 DB.productUnitsRepo.updateDetails(q,{color:'Rojo',imei2:imeiOk('35333333333333'),location:'Caja 1'}); assert.equal(row(q).imei2,imeiOk('35333333333333')); assert.equal(JSON.parse(row(q).extra_json).location,'Caja 1');
 DB.productUnitsRepo.updateDetails(q,{color:'Rojo',imei2:imeiOk('35333333333333'),location:'Caja 1'});                                     // volver a guardar lo mismo no choca consigo
 assert.throws(()=>DB.productUnitsRepo.updateDetails(q,{imei2:I2}),/ya está registrado/); assert.equal(row(q).imei2,imeiOk('35333333333333'));
 assert.throws(()=>DB.productUnitsRepo.updateDetails(q,{imei2:I3}),/igual al principal/);
 DB.productUnitsRepo.updateDetails(q,{color:'Azul'}); assert.equal(row(q).imei2,imeiOk('35333333333333'),'editar otros campos no borra el registro avanzado');
 DB.productUnitsRepo.updateDetails(q,{imei2:'',location:''}); assert.equal(row(q).imei2,null); assert.equal(row(q).extra_json,null);
 // Ficha y búsqueda.
 const prof=getUnitProfile(db,{unitId:a,canViewCosts:false}); assert.equal(prof.unit.imei2,I2); assert.deepEqual(prof.specs.advanced.map(x=>x.label+': '+x.value),['Tipo de SIM: Dual SIM','eSIM: Compatible con eSIM','Región o país de origen: República Dominicana','Operador o desbloqueo: Desbloqueado','Ubicación física: Vitrina 2','Estado de pantalla: Bueno','Estado de carcasa: Regular','Estado de cámaras: Bueno']);
 assert.deepEqual(getUnitProfile(db,{unitId:q,canViewCosts:false}).specs.advanced,[]);
 assert.deepEqual(Q.runQuery(db,{view:'equipos',search:I2.slice(0,10)},{canViewCosts:false}).rows.map(r=>r.id),[a]);
 assert.deepEqual(Q.runQuery(db,{view:'equipos',search:'vitrina 2'},{canViewCosts:false}).rows.map(r=>r.id),[a]);
 assert.equal(Q.runQuery(db,{view:'productos',search:I5},{canViewCosts:false}).total,1);   // el producto aparece al buscar el secundario de uno de sus equipos
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Registro avanzado de equipos correcto');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
