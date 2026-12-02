'use strict';
// Tabla inteligente: consulta de servidor (búsqueda, filtros, orden, paginación), permisos, vistas y exportación.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const Q=require('../lib/inventory-query'); const P=require('../lib/inventory-table-prefs');
const {buildExcelReport}=require('../src/main/excel-report');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-table-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 for (const v of ['1.67.4-inventory-table-prefs']) assert.ok(db.prepare('SELECT 1 FROM db_migrations WHERE version=?').get(v));
 const u=db.prepare("SELECT id,name,role FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get(); const user={id:u.id,name:u.name,role:'admin'};
 const other=Number(db.prepare("INSERT INTO users(name,email,password,role,active) VALUES('Otro ficticio','otro-tb@ejemplo.test','x','cajero',1)").run().lastInsertRowid);
 const mk=(code,o)=>Number(DB.productsRepo.create({code,name:'Producto '+code,wholesale:1,taxable:0,tax_pct:0,...o}));
 // 60 accesorios para probar paginación + casos puntuales.
 for (let i=1;i<=60;i++) mk('AC'+String(i).padStart(2,'0'),{name:'Accesorio '+String(i).padStart(2,'0'),cost:10,price:20,wholesale:15,stock:i,category:'Accesorios',brand:i%2?'Genérica':'Marca Z'});
 const tel=mk('TEL1',{name:'Teléfono Pro',brand:'Apple',model:'Pro 14',cost:0,price:1180,taxable:1,tax_pct:18,stock:0,serialized:1,category:'Celulares'}); DB.productUnitsRepo.setSerialized(tel,true);
 const mkU=(imei,o)=>Number(DB.productUnitsRepo.create({product_id:tel,imei,status:'en_stock',unit_cost:600,...o}));
 const a=mkU('500000000000001',{condition:'nuevo',color:'Morado',capacity:'256 GB',battery_health:100});
 const b=mkU('500000000000002',{condition:'usado',color:'Negro',capacity:'128 GB',battery_health:85,warranty_until:'2020-01-01'});
 const c=mkU('500000000000003',{condition:'usado',color:'Negro',capacity:'128 GB',battery_health:70,unit_cost:900});
 db.prepare("UPDATE product_units SET received_at=datetime('now','localtime','-200 days') WHERE id=?").run(c);
 const run=(p,costs=true)=>Q.runQuery(db,p,{canViewCosts:costs});

 // Paginación en el servidor: solo viaja una página.
 let r=run({view:'productos',pageSize:25,sort:{key:'name',dir:'asc'}}); assert.equal(r.total,61); assert.equal(r.rows.length,25); assert.equal(r.pages,3);
 assert.equal(run({view:'productos',pageSize:25,page:99}).page,3); assert.equal(run({pageSize:999}).pageSize,50); // tamaños no válidos vuelven al valor seguro
 // Búsqueda por varios atributos, sin acentos ni mayúsculas, y por IMEI aunque el producto sea otro.
 assert.deepEqual(run({search:'telefono pro'}).rows.map(x=>x.code),['TEL1']);
 assert.deepEqual(run({search:'TELÉFONO apple'}).rows.map(x=>x.code),['TEL1']);
 assert.deepEqual(run({search:'500000000000002'}).rows.map(x=>x.code),['TEL1']);   // IMEI de una unidad
 assert.equal(run({search:'accesorio 07'}).total,1); assert.equal(run({search:'accesorios marca z'}).total,30);
 // Filtros combinables de productos.
 assert.equal(run({filters:{statuses:['bajo']}}).total,6); assert.equal(run({filters:{lowStock:true}}).total,6); assert.equal(run({filters:{statuses:['agotado']}}).total,0); // AC01..AC05 y el teléfono (3 equipos) están en o bajo el mínimo
 assert.equal(run({filters:{brands:['apple']}}).total,1); assert.equal(run({filters:{type:'serializado'}}).total,1); assert.equal(run({filters:{priceMin:100}}).total,1);
 assert.equal(run({filters:{categories:['Accesorios'],brands:['Marca Z'],priceMax:25}}).total,30);
 assert.equal(run({filters:{noRotationDays:30}}).total,61); // todos tienen existencias y ninguna venta
 // Orden: por número, texto y vacíos siempre al final.
 assert.deepEqual(run({pageSize:25,sort:{key:'physical',dir:'desc'}}).rows.slice(0,2).map(x=>x.physical),[60,59]);
 assert.equal(run({sort:{key:'name',dir:'desc'}}).rows[0].name,'TELÉFONO PRO'); assert.equal(run({sort:{key:'name',dir:'asc'}}).rows[0].name,'ACCESORIO 01');
 // Equipos individuales: filtros por estado, batería, antigüedad, garantía, margen.
 r=run({view:'equipos'}); assert.equal(r.total,3);
 assert.deepEqual(run({view:'equipos',filters:{conditions:['usado'],batteryMin:80}}).rows.map(x=>x.imei),['500000000000002']);
 assert.deepEqual(run({view:'equipos',filters:{ageMin:100}}).rows.map(x=>x.imei),['500000000000003']);
 assert.deepEqual(run({view:'equipos',filters:{warranty:'vencida'}}).rows.map(x=>x.imei),['500000000000002']); assert.equal(run({view:'equipos',filters:{warranty:'sin'}}).total,2);
 assert.deepEqual(run({view:'equipos',filters:{marginMax:10}}).rows.map(x=>x.imei),['500000000000003']); // 900 de costo sobre 1000 neto = 10 %
 assert.deepEqual(run({view:'equipos',search:'morado 256'}).rows.map(x=>x.imei),['500000000000001']);
 const L=require('../lib/unit-lifecycle'); L.transition(db,{unitId:b,toState:'en_diagnostico',reason:'Revisión de pantalla',userId:user.id});
 assert.deepEqual(run({view:'equipos',filters:{states:['en_diagnostico']}}).rows.map(x=>x.imei),['500000000000002']);
 // Vista agrupada por modelo.
 const g=run({view:'agrupada',sort:{key:'capital',dir:'desc'}}); const apple=g.rows.find(x=>x.name.toLowerCase()==='apple · pro 14'); assert.ok(apple); assert.equal(apple.physical,2); assert.equal(apple.capital,1500); // 2 disponibles (una en diagnóstico), costo medio 750
 assert.equal(g.rows[0].capital,9300); assert.equal(g.rows.length,3); // Marca Z, Genérica y Apple

 // Costos: sin permiso no hay columnas, valores, filtros ni orden por costo.
 const hidden=run({view:'equipos',sort:{key:'cost',dir:'desc'},filters:{costMin:800,marginMax:10,negativeMargin:true}},false);
 assert.equal(hidden.total,3); assert.ok(hidden.rows.every(x=>!('cost' in x)&&!('profit' in x)&&!('margin' in x)));
 assert.ok(hidden.columns.every(x=>!['costo','beneficio','margen'].includes(x.id))); assert.notEqual(hidden.query.sort.key,'cost');
 assert.equal(run({view:'productos',filters:{costMin:5}},false).total,61); assert.ok(run({view:'productos'},false).rows.every(x=>!('cost' in x)));
 assert.ok(run({view:'productos'},true).rows[0].cost!=null);
 // Preferencias y vistas guardadas: por usuario, validadas y aisladas.
 const prefs=P.setPrefs(db,user.id,{view:'equipos',columns:{equipos:['imei','estado','columna_falsa']},density:'compacta',pageSize:100,sort:{key:'age',dir:'desc'},filters:{states:['disponible'],raro:'x'},search:'negro'});
 assert.deepEqual(prefs.columns.equipos,['imei','estado']); assert.equal(prefs.density,'compacta'); assert.equal('raro' in prefs.filters,false);
 assert.equal(P.getPrefs(db,other),null); assert.equal(P.getPrefs(db,user.id).pageSize,100);
 let views=P.saveView(db,user.id,{name:'Usados con batería baja',config:{view:'equipos',filters:{conditions:['usado'],batteryMax:80}}}); assert.equal(views.length,1);
 views=P.saveView(db,user.id,{name:'Usados con batería baja',config:{view:'equipos',filters:{conditions:['usado'],batteryMax:90}}}); assert.equal(views.length,1); assert.equal(views[0].config.filters.batteryMax,90); // mismo nombre = actualizar
 assert.throws(()=>P.saveView(db,user.id,{name:'x',config:{}}),/nombre de la vista/); assert.equal(P.listViews(db,other).length,0);
 assert.throws(()=>P.deleteView(db,other,views[0].id),/no encontrada/); assert.equal(P.deleteView(db,user.id,views[0].id).length,0);
 // Exportación: todas las filas del filtro, solo columnas permitidas y sin fórmulas ejecutables.
 db.prepare("UPDATE products SET name='=HYPERLINK(\"http://x\")' WHERE code='AC01'").run();
 const sheet=Q.buildExportSheet(db,{view:'productos',search:'accesorio',pageSize:25},{canViewCosts:false}); assert.equal(sheet.rows.length,60);
 assert.ok(!sheet.columns.some(x=>/costo|margen|beneficio/i.test(x.header)));
 const full=Q.buildExportSheet(db,{view:'productos',search:'accesorio'},{canViewCosts:true,columns:['producto','costo']}); assert.deepEqual(full.columns.map(x=>x.header),['Producto','Costo']);
 const wb=buildExcelReport({title:'Inventario',sheets:[Q.buildExportSheet(db,{view:'productos',search:'hyperlink'},{canViewCosts:false})]});
 const cell=wb.worksheets[0].getCell(8,1).value; assert.equal(typeof cell,'string'); assert.ok(String(cell).startsWith('=')); assert.equal(typeof cell==='object',false); // texto, no fórmula
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Tabla inteligente de inventario correcta');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
