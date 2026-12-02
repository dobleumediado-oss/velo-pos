'use strict';
// Motor financiero y de rotación: cifras calculadas a mano sobre un inventario ficticio.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const F=require('../lib/inventory-finance');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-finance-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const u=db.prepare("SELECT id,name,role FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get(); const user={id:u.id,name:u.name,role:'admin'};
 const mk=(code,o)=>Number(DB.productsRepo.create({code,name:'Producto '+code,wholesale:1,taxable:0,tax_pct:0,...o}));
 const p1=mk('F1',{cost:50,price:118,taxable:1,tax_pct:18,stock:10});   // neto 100, margen 50 %, markup 100 %
 const p2=mk('F2',{cost:100,price:59,taxable:1,tax_pct:18,stock:2});    // neto 50 < costo: margen negativo
 const p3=mk('F3',{cost:0,price:100,stock:3});                           // costo incompleto
 const p4=mk('F4',{cost:10,price:0,stock:1});                            // sin precio
 const p5=mk('F5',{cost:100,price:100,stock:1});                         // sin margen
 const ph=mk('FP',{cost:0,price:1180,taxable:1,tax_pct:18,stock:0,serialized:1,brand:'Apple'}); DB.productUnitsRepo.setSerialized(ph,true);
 const a=Number(DB.productUnitsRepo.create({product_id:ph,imei:'420000000000001',status:'en_stock',unit_cost:600}));
 const b=Number(DB.productUnitsRepo.create({product_id:ph,imei:'420000000000002',status:'en_stock',unit_cost:800}));
 db.prepare("UPDATE product_units SET received_at=datetime('now','localtime','-5 days') WHERE id=?").run(a);
 db.prepare("UPDATE product_units SET received_at=datetime('now','localtime','-120 days') WHERE id=?").run(b);

 // Valoración: capital 2210, valor comercial neto 3500, beneficio potencial 1290.
 const v=F.getValuation(db,{canViewCosts:true});
 assert.equal(v.references,6); assert.equal(v.physicalUnits,19);   // 10+2+3+1+1+2 unidades; referencias ≠ unidades
 assert.equal(v.financial.capitalInvested,2210); assert.equal(v.financial.commercialValueNet,3500); assert.equal(v.financial.potentialProfit,1290);
 assert.equal(v.financial.marginPct,36.86); assert.equal(v.financial.markupPct,58.37); // margen y markup son distintos
 assert.equal(v.financial.byBrand[0].brand.toLowerCase(),'apple'); assert.equal(v.financial.byBrand[0].capital,1400); assert.equal(v.financial.byBrand[0].capitalSharePct,63.35);
 const names=l=>l.items.map(i=>i.code);
 assert.deepEqual(names(v.quality.costIncomplete),['F3']); assert.deepEqual(names(v.quality.noPrice),['F4']);
 assert.deepEqual(names(v.quality.negativeMargin),['F2']); assert.deepEqual(names(v.quality.noMargin),['F5']);
 assert.equal(v.quality.belowTarget.status,'insufficient');   // sin objetivo configurado no se inventa uno
 assert.deepEqual(names(F.getValuation(db,{canViewCosts:true,targetMarginPct:45}).quality.belowTarget).sort(),['F5','FP']); // F5 0 %, teléfonos 30 %; F1 (50 %) cumple; F3 sin costo no cuenta
 // Sin permiso: ni capital, ni margen, ni lista de márgenes salen del motor.
 const hidden=F.getValuation(db,{canViewCosts:false}); assert.deepEqual(hidden.financial,{visible:false});
 assert.equal(JSON.stringify(hidden).includes('capital'),false); assert.equal(hidden.references,6);

 // Antigüedad por equipo; los productos por cantidad se declaran sin información suficiente.
 const ag=F.getAging(db,{canViewCosts:true});
 assert.equal(ag.serialized.totalUnits,2); assert.equal(ag.serialized.averageDays,63);
 assert.deepEqual(ag.serialized.buckets.map(x=>[x.label,x.units,x.capital]),[['0 a 30 días',1,600],['31 a 60 días',0,0],['61 a 90 días',0,0],['91 a 180 días',1,800],['Más de 180 días',0,0]]);
 assert.equal(ag.fungible.status,'insufficient'); assert.equal('capital' in F.getAging(db,{canViewCosts:false}).serialized.buckets[0],false);

 // Rotación y ventas bajo costo con ventas reales.
 assert.equal(F.getRotation(db,{}).status,'insufficient'); // aún sin ventas
 const sell=(p,qty,price,cost)=>DB.salesRepo.create({customer:{id:1},user,type:'factura',session:null,payment:{method:'efectivo'},
   items:[{product_id:p,product_code:'X',product_name:'Producto',qty,unit_price:price,unit_cost:cost,taxable:1,tax_pct:18}]});
 sell(p1,4,118,50); sell(p2,1,59,100);
 const r=F.getRotation(db,{days:90,canViewCosts:true});
 assert.equal(r.period.partial,true); assert.equal(r.period.coveredDays,1);
 assert.equal(r.noRotation.count,4); assert.deepEqual(r.noRotation.items.map(i=>i.code).sort(),['F3','F4','F5','FP']);
 assert.deepEqual(r.highRotation.items.map(i=>i.code),['F1','F2']);
 assert.equal(r.abc.a,1); assert.equal(r.abc.b,1); assert.equal(r.abc.withoutSales,4); assert.equal(r.turnover.status,'insufficient');
 assert.deepEqual(r.lowCoverage.map(i=>[i.code,i.coverageDays]),[['F2',1],['F1',2]]); // F2: 1 en stock / 1 por día; F1: 6 / 4 por día
 assert.equal(F.getRotation(db,{canViewCosts:false}).cogs,undefined);
 const below=F.getBelowCostSales(db,{}); assert.equal(below.count,1); assert.equal(below.items[0].product,'Producto'); assert.equal(below.items[0].loss,50);
 // Una venta anulada no cuenta ni como rotación ni como venta bajo costo.
 const saleIds=db.prepare("SELECT id FROM sales WHERE type='factura' ORDER BY id").all().map(x=>x.id);
 DB.salesRepo.cancel(saleIds[1],'Anulación ficticia',user.id,user.name);
 assert.equal(F.getBelowCostSales(db,{}).count,0);
 assert.deepEqual(F.getRotation(db,{canViewCosts:true}).highRotation.items.map(i=>i.code),['F1']);
 const o=F.getOverview(db,{canViewCosts:false}); assert.deepEqual(o.belowCostSales,{visible:false}); assert.equal(o.valuation.financial.visible,false);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Motor financiero y de rotación correcto');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
