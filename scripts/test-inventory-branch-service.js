'use strict';
// Reservas y entrega de taller con inventario por sucursal (base temporal, datos ficticios).
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const {assignTerminalBranch}=require('../lib/inventory-terminal-branch');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-service-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const admin=db.prepare("SELECT id,name,role FROM users WHERE role IN ('admin','superadmin') ORDER BY id LIMIT 1").get();
 const part=Number(DB.productsRepo.create({code:'SV-PANT',name:'Pantalla ficticia',cost:10,price:20,stock:3,taxable:0,tax_pct:0}));
 const tech=DB.serviceOrdersRepo.saveTechnician({name:'Técnico ficticio',specialty:'Celulares',commission_pct:0});
 const order=DB.serviceOrdersRepo.create({customer_id:1,device_desc:'Equipo ficticio',problem:'Pantalla rota',intake_condition:'Golpe',
   accessories_received:[],intake_checklist:{power:'funciona',charge:'funciona',physical:[],authorizations:{diagnosis:true,disassembly:true,data_risk:true,no_password:true}},
   privacy_consent:true,notes:'',service_technician_id:tech},admin);
 for (const step of ['inspeccion','diagnostico']) DB.serviceOrdersRepo.advance(order.id,step,admin);
 DB.serviceOrdersRepo.update(order.id,{diagnosis:'Pantalla',service_technician_id:tech,items:[{kind:'parte',product_id:part,description:'Pantalla',qty:2,unit_price:20}]});
 for (const step of ['presupuesto','esperando_aprobacion']) DB.serviceOrdersRepo.advance(order.id,step,admin);

 const branch=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid);
 openBranchStock(db,branch);
 const TERM='SERVICE-TEST';
 assignTerminalBranch(db,{terminalId:TERM,branchId:branch,userId:admin.id});
 const qty=()=>db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(part,branch).quantity;
 // Sin identidad de terminal, la aprobación se revierte entera.
 assert.throws(()=>DB.serviceOrdersRepo.decideEstimate(order.id,{approved:true,method:'llamada',customer_name:'Cliente'},admin,{terminalId:'terminal-sin-sucursal'}),/sucursal activa asignada/);
 assert.equal(DB.serviceOrdersRepo.getById(order.id).workflow_status,'esperando_aprobacion');
 const approved=DB.serviceOrdersRepo.decideEstimate(order.id,{approved:true,method:'llamada',customer_name:'Cliente'},admin,{terminalId:TERM});
 assert.equal(approved.items[0].reservation_status,'reserved');
 const row=db.prepare("SELECT branch_id,consumed_quantity FROM inventory_branch_reservation WHERE kind='service'").get();
 assert.deepEqual({...row},{branch_id:branch,consumed_quantity:0});
 // Un mostrador no puede vender lo reservado por el taller.
 assert.throws(()=>DB.salesRepo.create({customer:{id:1},user:admin,type:'factura',session:{id:null,terminal_id:TERM},payment:{method:'efectivo'},
   items:[{product_id:part,product_name:'Pantalla',qty:2,unit_price:20,taxable:0,tax_pct:0}]}),/insuficiente|reservada/);
 for (const step of ['reparando','control_calidad']) DB.serviceOrdersRepo.advance(order.id,step,admin);
 DB.serviceOrdersRepo.saveQuality(order.id,{checklist:{encendido:true,funcion_reparada:true,carga:true,limpieza:true},notes:'ok'},admin);
 DB.serviceOrdersRepo.advance(order.id,'listo',admin);
 // Entrega cobrada en la caja de la terminal asignada.
 const cashId=DB.cashRepo.open({userId:admin.id,cajero:admin.name,openAmount:100,openBills:{},terminalId:TERM});
 const cash=db.prepare('SELECT * FROM cash_sessions WHERE id=?').get(cashId);
 const delivered=DB.serviceOrdersRepo.deliver(order.id,{method:'efectivo',pickupPersonName:'Cliente',pickupPersonDocument:'00112345678',pickupPersonPhone:'8095551212',pickupRelationship:'Titular',pickupAuthorizedBy:'Cliente',pickupConsent:true},admin,cash,{terminalId:TERM});
 assert.equal(delivered.order.workflow_status,'entregado');
 assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(part).stock,1); assert.equal(qty(),1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_branch_movement').get().n,1);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Reservas y entrega de taller por sucursal correctas');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
