'use strict';
// Registro avanzado de equipos: validación de atributos opcionales y su guardado, búsqueda y duplicados (datos ficticios).
const assert=require('assert/strict'); const A=require('../lib/unit-attributes');
const imeiOk=base=>{ let s=0; for(let i=0;i<14;i++){ let d=Number(base[13-i]); if(i%2===0){ d*=2; if(d>9) d-=9; } s+=d; } return base+String((10-(s%10))%10); };
const I1=imeiOk('49015420323751'), I2=imeiOk('35387923425263');
// Todo es opcional: vacío no inventa nada.
assert.deepEqual(A.normalize({}),{imei2:null,attrs:{}}); assert.equal(A.hasAny({}),false); assert.equal(A.hasAny({location:'Vitrina 2'}),true); assert.equal(A.hasAny({imei2:I2}),true);
// IMEI secundario: válido, distinto del principal, con espacios o guiones tolerados.
assert.equal(A.normalize({imei2:I2},{imei:I1}).imei2,I2); assert.equal(A.normalize({imei2:I2.slice(0,7)+' '+I2.slice(7)},{imei:I1}).imei2,I2);
assert.throws(()=>A.normalize({imei2:I1},{imei:I1}),/igual al principal/); assert.throws(()=>A.normalize({imei2:'123'}),/IMEI secundario no válido/); assert.throws(()=>A.normalize({imei2:I2.slice(0,14)+String((Number(I2[14])+1)%10)}),/IMEI secundario no válido/);
// Valores permitidos y límites.
const ok=A.normalize({sim_type:'dual_sim',esim:'si',region:'  República Dominicana ',carrier:'Desbloqueado',location:'Vitrina 3',screen_state:'bueno',body_state:'regular',camera_state:'danado'});
assert.deepEqual(ok.attrs,{sim_type:'dual_sim',esim:'si',region:'República Dominicana',carrier:'Desbloqueado',location:'Vitrina 3',screen_state:'bueno',body_state:'regular',camera_state:'danado'});
for (const bad of [{sim_type:'tres_sims'},{esim:'quizas'},{screen_state:'roto'},{region:'x'.repeat(41)},{location:'y'.repeat(61)}]) assert.throws(()=>A.normalize(bad),/no válido|máximo/);
assert.deepEqual(A.normalize({region:'Hola\u0000mundo'}).attrs,{region:'Hola mundo'});   // sin caracteres de control
// Lectura segura del JSON guardado y descripción para la ficha: solo claves conocidas.
assert.deepEqual(A.parse('{"sim_type":"nano_sim","hack":"x","location":"Caja 1"}'),{sim_type:'nano_sim',location:'Caja 1'}); assert.deepEqual(A.parse('no es json'),{}); assert.deepEqual(A.parse(null),{}); assert.deepEqual(A.parse('[1,2]'),{});
assert.deepEqual(A.describe({sim_type:'nano_esim',esim:'si',screen_state:'danado'}).map(x=>[x.label,x.value]),[['Tipo de SIM','Nano SIM + eSIM'],['eSIM','Compatible con eSIM'],['Estado de pantalla','Dañado']]);
console.log('Atributos del registro avanzado correctos');
