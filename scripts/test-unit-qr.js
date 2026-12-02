'use strict';
// QR interno de equipos: código sin datos sensibles, firmado por instalación, resolución genérica y etiquetas sin costos.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const Q=require('../lib/unit-qr');
const dirA=fs.mkdtempSync(path.join(os.tmpdir(),'velo-qr-a-')), dirB=fs.mkdtempSync(path.join(os.tmpdir(),'velo-qr-b-')); let dbA;
try {
 dbA=DB.initDB(dirA); require('../versioning').initVersioning(dbA,dirA);
 const p=Number(DB.productsRepo.create({code:'QR-1',name:'Equipo ficticio',brand:'Marca',model:'M1',cost:555,price:1180,wholesale:900,stock:0,taxable:1,tax_pct:18,serialized:1})); DB.productUnitsRepo.setSerialized(p,true);
 const a=Number(DB.productUnitsRepo.create({product_id:p,imei:'800000000000001',condition:'usado',grade:'A',color:'Negro',capacity:'128 GB',battery_health:91,status:'en_stock',unit_cost:777}));
 const b=Number(DB.productUnitsRepo.create({product_id:p,imei:'800000000000002',status:'en_stock',unit_cost:777}));
 const code=Q.encode(dbA,a);
 // Formato y contenido: solo identificador y firma; ningún dato sensible.
 assert.match(code,/^VELO-U1-\d+-[0-9A-F]{8}$/); for (const secretValue of ['800000000000001','777','555','Negro','Equipo','Marca']) assert.equal(code.includes(secretValue),false,secretValue);
 assert.equal(Q.encode(dbA,a),code,'es estable'); assert.notEqual(Q.encode(dbA,b),code);
 assert.deepEqual(Q.resolve(dbA,code),{unitId:a}); assert.deepEqual(Q.resolve(dbA,' '+code.toLowerCase()+' '),{unitId:a}); // lector que añade espacios o minúsculas
 // Rechazos: alterado, de otra unidad, inventado, formato raro, inexistente. Siempre null (sin pistas).
 const parts=code.split('-'); const tamperedTag=`${parts[0]}-${parts[1]}-${parts[2]}-${(parts[3][0]==='A'?'B':'A')+parts[3].slice(1)}`;
 assert.equal(Q.resolve(dbA,tamperedTag),null); assert.equal(Q.resolve(dbA,`VELO-U1-${b}-${parts[3]}`),null); assert.equal(Q.resolve(dbA,'VELO-U1-999999-00000000'),null);
 for (const junk of ['',null,undefined,'350000000000001','VELO-U1-1','VELO-U2-1-AAAAAAAA',"VELO-U1-1-AAAAAAAA'; DROP TABLE x;--",'VELO-U1--1-AAAAAAAA']) assert.equal(Q.resolve(dbA,junk),null);
 // Aislamiento entre negocios: el mismo identificador firmado en otra instalación no se acepta.
 const dbB=DB.initDB(dirB); require('../versioning').initVersioning(dbB,dirB);
 const pB=Number(DB.productsRepo.create({code:'QR-1',name:'Equipo ficticio',cost:1,price:2,wholesale:2,stock:0,taxable:0,tax_pct:0,serialized:1})); DB.productUnitsRepo.setSerialized(pB,true);
 const aB=Number(DB.productUnitsRepo.create({product_id:pB,imei:'800000000000001',status:'en_stock',unit_cost:1}));
 const codeB=Q.encode(dbB,aB); assert.notEqual(codeB.split('-')[3],parts[3],'cada instalación firma distinto'); assert.equal(Q.resolve(dbB,code),null,'un QR de otro negocio no abre nada'); assert.deepEqual(Q.resolve(dbB,codeB),{unitId:aB});
 // Datos de etiqueta: sin costos, con precio de lista solo si se pide.
 const [label]=Q.labelData(dbA,[a,a,0,'x',999999]); assert.equal(Q.labelData(dbA,[a,a,b]).length,2);
 assert.deepEqual({name:label.name,variant:label.variant,condition:label.condition,battery:label.battery,imei:label.imei,sku:label.sku,price:label.price,qr:label.qr===code},{name:label.name,variant:'128 GB · Negro',condition:'usado · Grado A',battery:91,imei:'800000000000001',sku:label.sku,price:1180,qr:true});
 const json=JSON.stringify(Q.labelData(dbA,[a])); for (const hidden of ['777','555','cost','wholesale','900']) assert.equal(json.includes(hidden),false,hidden);
 assert.equal(Q.labelData(dbA,[a],{showPrice:false})[0].price,null); assert.equal(Q.labelData(dbA,Array.from({length:500},(_, i)=>i+1)).length<=200,true);
 assert.equal(dbA.pragma('integrity_check',{simple:true}),'ok'); console.log('QR interno de equipos correcto');
 dbB.close();
} finally { if(dbA) dbA.close(); const rm={recursive:true,force:true,maxRetries:10,retryDelay:200}; fs.rmSync(dirA,rm); fs.rmSync(dirB,rm); }   // Windows suelta el archivo de la base con un pequeño retraso
