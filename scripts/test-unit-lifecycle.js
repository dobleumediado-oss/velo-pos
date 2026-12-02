'use strict';
// Ciclo de vida de equipos: transiciones válidas, proyección al estado antiguo (no vendible), eventos y permisos.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const L=require('../lib/unit-lifecycle');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-unit-lifecycle-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 assert.ok(db.prepare("SELECT 1 FROM db_migrations WHERE version='1.67.2-unit-lifecycle'").get());
 const adminRow=db.prepare("SELECT id,name FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get();
 const admin={id:adminRow.id,name:adminRow.name,role:'admin'};
 const staff=Number(db.prepare("INSERT INTO users(name,email,password,role,active,can_manage_inventory) VALUES('Encargado ficticio','enc-lc@ejemplo.test','x','cajero',1,1)").run().lastInsertRowid);
 const product=Number(DB.productsRepo.create({code:'LC-1',name:'Equipo ficticio',cost:100,price:200,wholesale:200,stock:0,taxable:0,tax_pct:0,serialized:1}));
 DB.productUnitsRepo.setSerialized(product,true);
 const mk=(imei,extra={})=>Number(DB.productUnitsRepo.create({product_id:product,imei,status:'en_stock',unit_cost:100,...extra}));
 const status=id=>db.prepare('SELECT status,lifecycle_state,sale_id FROM product_units WHERE id=?').get(id);
 const sell=id=>DB.salesRepo.create({customer:{id:1},user:admin,type:'factura',session:null,payment:{method:'efectivo'},
   items:[{product_id:product,product_code:'LC-1',product_name:'Equipo ficticio',qty:1,unit_price:200,unit_cost:100,taxable:0,tax_pct:0,product_unit_id:id}]});
 const t=(id,to,reason='Motivo de prueba',userId=admin.id)=>L.transition(db,{unitId:id,toState:to,reason,userId});

 // Los equipos existentes no se reclasifican: su estado sale del estado antiguo.
 const a=mk('400000000000001');
 assert.equal(status(a).lifecycle_state,null); assert.equal(L.describe(db,a).state,'disponible');
 assert.equal(db.prepare('SELECT to_state FROM product_unit_events WHERE unit_id=?').get(a).to_state,'disponible'); // ingreso registrado
 // Ingreso avanzado: pendiente de inspección, no vendible.
 const inspect=mk('400000000000002',{initial_state:'pendiente_inspeccion'});
 assert.equal(L.describe(db,inspect).state,'pendiente_inspeccion'); assert.equal(status(inspect).status,'servicio');
 assert.throws(()=>sell(inspect),/ya no está disponible/); assert.equal(status(inspect).status,'servicio');
 // Flujo completo hasta venderlo; en diagnóstico no se puede vender.
 t(inspect,'en_diagnostico'); assert.equal(L.describe(db,inspect).label,'En diagnóstico');
 assert.throws(()=>sell(inspect),/ya no está disponible/);
 t(inspect,'en_acondicionamiento'); t(inspect,'disponible','Inspección aprobada');
 assert.equal(status(inspect).status,'en_stock'); const sold=sell(inspect); assert.ok(sold.saleId);
 assert.equal(L.describe(db,inspect).state,'vendido');
 // Transiciones inválidas y estados que solo producen otros procesos.
 assert.throws(()=>t(a,'vendido'),/No se puede pasar/); assert.throws(()=>t(a,'reservado'),/No se puede pasar/);
 assert.throws(()=>t(inspect,'disponible','Intento sin factura anulada'),/No se puede pasar/); // vendido → disponible solo anulando la venta
 assert.throws(()=>t(a,'en_diagnostico','ab'),/motivo/); assert.throws(()=>t(a,'inventado'),/Estado no válido/);
 // Garantía de un equipo vendido y su regreso.
 t(inspect,'en_garantia','Cliente reclama garantía'); assert.equal(L.describe(db,inspect).state,'en_garantia'); assert.equal(status(inspect).status,'vendido');
 t(inspect,'vendido','Reclamación resuelta'); assert.equal(L.describe(db,inspect).state,'vendido');
 // Anular la venta lo devuelve a disponible y deja evento; no duplica la unidad.
 DB.salesRepo.cancel(sold.saleId,'Anulación ficticia',admin.id,admin.name);
 assert.equal(L.describe(db,inspect).state,'disponible'); assert.equal(db.prepare('SELECT COUNT(*) n FROM product_units WHERE imei=?').get('400000000000002').n,1);
 // Permisos: dar de baja solo administrador; volver a disponible un equipo ya vendido exige admin y motivo largo.
 assert.throws(()=>t(a,'dado_de_baja','Equipo irrecuperable',staff),/administrador/);
 t(a,'dado_de_baja','Equipo irrecuperable'); assert.equal(L.describe(db,a).state,'dado_de_baja'); assert.deepEqual(L.describe(db,a).allowed,[]);
 assert.throws(()=>t(a,'disponible','Intento de revivirlo'),/No se puede pasar/);
 const b=mk('400000000000003'); const soldB=sell(b); t(b,'en_garantia','Reclamación de garantía'); t(b,'en_diagnostico','Revisión técnica');
 assert.throws(()=>t(b,'disponible','Listo',staff),/administrador/); assert.throws(()=>t(b,'disponible','corto'),/Explica con más detalle|No se puede pasar/);
 // Concurrencia: dos cambios sobre el mismo estado leído, solo uno gana.
 const c=mk('400000000000004'); const snapshot=db.prepare('SELECT id,status,lifecycle_state FROM product_units WHERE id=?').get(c);
 t(c,'en_diagnostico');
 const stale=db.prepare("UPDATE product_units SET status='servicio',lifecycle_state='no_comercializable' WHERE id=? AND status=? AND COALESCE(lifecycle_state,'')=COALESCE(?,'')").run(c,snapshot.status,snapshot.lifecycle_state).changes;
 assert.equal(stale,0);
 // Un equipo con orden de servicio abierta no se cambia a mano.
 const d=mk('400000000000005');
 const tech=DB.serviceOrdersRepo.saveTechnician({name:'Técnico ficticio',specialty:'Celulares',commission_pct:0});
 const order=DB.serviceOrdersRepo.create({customer_id:1,product_unit_id:d,device_desc:'Equipo ficticio',imei:'400000000000005',problem:'Pantalla',intake_condition:'ok',accessories_received:[],
   intake_checklist:{power:'funciona',charge:'funciona',physical:[],authorizations:{diagnosis:true,disassembly:true,data_risk:true,no_password:true}},privacy_consent:true,notes:'',service_technician_id:tech},admin);
 assert.ok(order.id); assert.equal(L.describe(db,d).state,'en_reparacion'); assert.ok(L.describe(db,d).blockedBy);
 assert.throws(()=>t(d,'disponible'),/orden de servicio/);
 // Línea de tiempo legible.
 const timeline=L.getTimeline(db,inspect); assert.ok(timeline.length>=6); assert.ok(timeline.every(e=>e.to_label));
 assert.equal(timeline[0].to_state,'disponible'); assert.ok(timeline.some(e=>e.to_state==='en_garantia'&&e.user_name===adminRow.name));
 // Los equipos fuera de «disponible» no entran al conteo de existencias.
 assert.equal(DB.productUnitsRepo.countInStock(product),db.prepare("SELECT COUNT(*) n FROM product_units WHERE product_id=? AND status='en_stock'").get(product).n);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Ciclo de vida de equipos correcto');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
