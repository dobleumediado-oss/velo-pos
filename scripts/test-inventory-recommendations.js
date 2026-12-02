'use strict';
// Recomendaciones con estado y reposición sugerida sobre un inventario ficticio.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const R=require('../lib/inventory-recommendations'); const {getReplenishment}=require('../lib/inventory-replenishment');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-recs-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 assert.ok(db.prepare("SELECT 1 FROM db_migrations WHERE version='1.67.3-inventory-recommendations'").get());
 const u=db.prepare("SELECT id,name,role FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get(); const user={id:u.id,name:u.name,role:'admin'};
 const mk=(code,o)=>Number(DB.productsRepo.create({code,name:'Producto '+code,taxable:0,tax_pct:0,wholesale:(o.price||0)*0.9,...o}));
 const p1=mk('R1',{cost:100,price:50,stock:5,brand:'Marca B'});      // precio bajo el costo
 const p2=mk('R2',{cost:0,price:80,stock:4,brand:'Marca B'});        // costo incompleto
 const p3=mk('R3',{cost:10,price:0,stock:2,brand:'Marca B'});        // sin precio
 const p4=mk('R4',{cost:10,price:30,stock:10,wholesale:5,brand:'Marca B'}); // mayorista bajo el costo
 const p5=mk('R5',{cost:20,price:40,stock:2,brand:'Marca B'});       // se agotará con demanda
 const p6=mk('R6',{cost:20,price:40,stock:0,brand:'Marca B'});       // agotado SIN ventas: no se sugiere comprar
 const p7=mk('R7',{cost:20,price:40,stock:60,brand:'Marca B'});      // sobreinventario (sin ventas)
 const ph=mk('RP',{cost:0,price:1180,taxable:1,tax_pct:18,stock:0,serialized:1,brand:'Apple'}); DB.productUnitsRepo.setSerialized(ph,true);
 const imeiOk=base=>{ let sum=0; for(let i=0;i<14;i++){ let d=Number(base[13-i]); if(i%2===0){ d*=2; if(d>9) d-=9; } sum+=d; } return base+String((10-(sum%10))%10); };
 const unit=(imei,extra={})=>Number(DB.productUnitsRepo.create({product_id:ph,imei,status:'en_stock',unit_cost:700,...extra}));
 for (const base of ['49015420323751','35387923425263']) { const id=unit(imeiOk(base)); db.prepare("UPDATE product_units SET received_at=datetime('now','localtime','-200 days') WHERE id=?").run(id); } // válidos y antiguos → liquidación
 const bad=unit('123');                                                   // IMEI inconsistente
 const pend=unit(imeiOk('35693803564380'),{initial_state:'pendiente_inspeccion'}); // diagnóstico pendiente
 db.prepare("UPDATE product_unit_events SET created_at=datetime('now','localtime','-5 days') WHERE unit_id=?").run(pend);
 const sell=(p,qty)=>DB.salesRepo.create({customer:{id:1},user,type:'factura',session:null,payment:{method:'efectivo'},items:[{product_id:p,product_code:'X',product_name:'P',qty,unit_price:40,unit_cost:20,taxable:0,tax_pct:0}]});
 sell(p5,2);   // R5 queda en 0 con demanda comprobada

 // Generación: cada tipo aparece una vez con severidad, motivo, datos y registros afectados.
 const first=R.refresh(db,{}); assert.ok(first.created>=10);
 const all=R.list(db,{status:'abierta',canViewCosts:true}); const byKey=Object.fromEntries(all.map(r=>[r.kind+':'+(r.records[0]?.id??r.records[0]?.name??''),r]));
 const find=kind=>all.filter(r=>r.kind===kind);
 assert.equal(find('price_below_cost').length,1); assert.equal(find('price_below_cost')[0].severity,'high'); assert.equal(find('price_below_cost')[0].impact,250);
 assert.ok(find('price_below_cost')[0].reason.includes('50')&&find('price_below_cost')[0].records[0].code==='R1'&&find('price_below_cost')[0].action&&find('price_below_cost')[0].date);
 assert.equal(find('cost_incomplete').filter(r=>r.records[0].code==='R2').length,1); assert.equal(find('no_price')[0].records[0].code,'R3');
 assert.deepEqual(find('wholesale_below_cost').map(r=>r.records[0].code).sort(),['R1','R4']); // R1 también: su mayorista (45) está bajo su costo (100)
 assert.equal(find('restock')[0].severity,'high'); assert.equal(find('restock')[0].records[0].code,'R5');
 assert.equal(find('overstock').some(r=>r.records[0].code==='R7'),true); assert.equal(find('restock').some(r=>r.records[0].code==='R6'),false); // agotado sin ventas: no se recomienda comprar
 assert.equal(find('diagnosis_pending').length,1); assert.equal(find('imei_invalid').length,1); assert.equal(find('imei_invalid')[0].data.imei,'123');
 assert.equal(find('liquidation').length,1); assert.equal(find('capital_immobilized').length,1); assert.equal(find('brand_concentration').length,1);
 // Sin duplicados al regenerar.
 const rows=db.prepare('SELECT COUNT(*) n FROM inventory_recommendations').get().n; const second=R.refresh(db,{}); assert.equal(second.created,0); assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_recommendations').get().n,rows);
 // Permisos: sin costos no se ven ni se pueden tocar las recomendaciones financieras ni su impacto.
 const plain=R.list(db,{status:'abierta',canViewCosts:false}); assert.ok(plain.length<all.length); assert.ok(plain.every(r=>!['price_below_cost','cost_incomplete','wholesale_below_cost','capital_immobilized','brand_concentration','liquidation'].includes(r.kind)));
 assert.ok(plain.every(r=>!('impact' in r)));
 assert.throws(()=>R.setStatus(db,{id:find('price_below_cost')[0].id,status:'resuelta',userId:user.id,canViewCosts:false}),/no encontrada/);
 // Estados: descartar exige motivo y se respeta aunque la condición siga; posponer reabre al vencer; resolver reabre si persiste.
 const pc=find('price_below_cost')[0];
 assert.throws(()=>R.setStatus(db,{id:pc.id,status:'descartada',note:'x',userId:user.id,canViewCosts:true}),/por qué se descarta/);
 assert.equal(R.setStatus(db,{id:pc.id,status:'descartada',note:'Precio de liquidación',userId:user.id,canViewCosts:true}).status,'descartada');
 R.refresh(db,{}); assert.equal(R.list(db,{status:'descartada',canViewCosts:true}).length,1); assert.equal(find('price_below_cost').length,1); // sigue descartada; no se vuelve a abrir
 assert.equal(R.list(db,{status:'abierta',canViewCosts:true}).some(r=>r.kind==='price_below_cost'),false);
 const ow=find('overstock')[0]; R.setStatus(db,{id:ow.id,status:'pospuesta',snoozeDays:7,userId:user.id,canViewCosts:true});
 R.refresh(db,{}); assert.equal(R.list(db,{status:'pospuesta',canViewCosts:true}).length,1);
 db.prepare("UPDATE inventory_recommendations SET snoozed_until=datetime('now','localtime','-1 day') WHERE id=?").run(ow.id);
 R.refresh(db,{}); assert.equal(R.list(db,{status:'abierta',canViewCosts:true}).some(r=>r.id===ow.id),true);
 const np=find('no_price')[0]; R.setStatus(db,{id:np.id,status:'resuelta',userId:user.id,canViewCosts:true}); R.refresh(db,{});
 const reopened=R.list(db,{status:'abierta',canViewCosts:true}).find(r=>r.id===np.id); assert.ok(reopened&&reopened.note.includes('persiste')); // la condición seguía
 // Al corregir el dato, la recomendación se cierra sola.
 db.prepare('UPDATE products SET price=30 WHERE id=?').run(p3); R.refresh(db,{});
 const closed=R.list(db,{status:'resuelta',canViewCosts:true}).find(r=>r.id===np.id); assert.ok(closed&&closed.note.includes('ya no se cumple'));

 // Reposición: solo con demanda comprobada; compras pendientes descuentan; el agotado sin ventas no se sugiere.
 let rep=getReplenishment(db,{days:90,coverageDays:30}); const item=code=>rep.items.find(i=>i.code===code);
 assert.equal(rep.status,'ok'); assert.equal(item('R5').kind,'agotado_con_demanda'); assert.ok(item('R5').suggestedQty>0);
 assert.equal(item('R6').kind,'agotado_sin_ventas'); assert.equal(item('R6').suggestedQty,0);
 assert.equal(item('R7').kind,'sobreinventario'); assert.equal(item('R7').suggestedQty,0);
 assert.equal(rep.leadTime.status,'insufficient');
 const po=DB.purchasesRepo.create({supplierId:null,supplierName:'Proveedor ficticio',items:[{product_id:p5,product_code:'R5',product_name:'Producto R5',unit_cost:20,qty_ordered:500}],notes:'',userId:user.id,cajero:user.name});
 rep=getReplenishment(db,{days:90,coverageDays:30}); assert.equal(item('R5').incoming,500); assert.equal(item('R5').suggestedQty,0);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Recomendaciones y reposición correctas');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
