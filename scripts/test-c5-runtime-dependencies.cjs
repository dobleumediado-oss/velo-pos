'use strict';
// Solo marcadores sintéticos y lógica del paquete instalado; ninguna solicitud externa.
const assert=require('node:assert/strict'),{createRequire}=require('node:module');
const updaterRequire=createRequire(require.resolve('electron-updater/package.json',{paths:[require('node:path').join(process.cwd(),'apps/bridge'),process.cwd()]}));
const {HttpExecutor}=updaterRequire('builder-util-runtime/out/httpExecutor');
let passed=0;
for(const name of ['authorization','Authorization','aUtHoRiZaTiOn','PRIVATE-TOKEN','private-token','pRiVaTe-ToKeN']){
 const source=()=>({protocol:'https:',hostname:'updates.example.test',port:443,path:'/latest.yml',headers:{[name]:'synthetic-test-only','X-QA-Trace':'safe'}});
 const same=HttpExecutor.prepareRedirectUrlOptions('https://updates.example.test/next.yml',source());
 assert.equal(same.headers[name],'synthetic-test-only','Mantener credenciales del mismo origen');
 for(const target of ['https://other.example.test/next.yml','https://updates.example.test:444/next.yml','http://updates.example.test/next.yml']){
  const changed=HttpExecutor.prepareRedirectUrlOptions(target,source());
  assert.equal(Object.keys(changed.headers).some(key=>key.toLowerCase()===name.toLowerCase()),false,'No reenviar '+name+' al cambiar origen');
  assert.equal(changed.headers['X-QA-Trace'],'safe');passed++;
 }
}
console.log('PASS seguridad runtime: '+passed+' redirecciones sensibles rechazadas; mismo origen conserva autenticación; sin tráfico');

const yaml=updaterRequire('js-yaml');
const emptyMerges='base: &base {}\nvalue:\n  <<: ['+Array(30).fill('*base').join(', ')+']\n';
assert.throws(()=>yaml.load(emptyMerges,{maxTotalMergeKeys:10}),/maxTotalMergeKeys/,'Limitar trabajo incluso para fuentes vacías');
assert.deepEqual(yaml.load('base: &base { x: 1 }\nvalue:\n  <<: *base\n  y: 2\n'),{base:{x:1},value:{x:1,y:2}});
console.log('PASS YAML: límite de trabajo para fuentes vacías y merge válido conservado');

const path=require('node:path');
const project=require(path.join(process.cwd(),'package.json')).name;
if(project==='velo-cloud'){
 const {SourceMapConsumer}=require(require.resolve('source-map-js',{paths:[process.cwd()]}));
 const map={version:3,sources:['synthetic.ts'],names:[],mappings:'AAAA'};
 assert.equal(new SourceMapConsumer(map).originalPositionFor({line:1,column:0}).source,'synthetic.ts');
 for(const field of ['line','column'])for(const value of [Infinity,-1,1.5,NaN])assert.throws(()=>new SourceMapConsumer({version:3,sections:[{offset:{line:0,column:0,[field]:value},map}]}),/offset/i);
 console.log('PASS source maps: mapa válido y8offsets malformados rechazados');
}else{
 for(const parent of ['glob','readdir-glob']){
 const globRequire=createRequire(require.resolve(parent+'/package.json',{paths:[process.cwd()]}));
 const mmPath=globRequire.resolve('minimatch'),mm=globRequire('minimatch'),match=typeof mm==='function'?mm:mm.minimatch;
 assert.equal(match('invoice-a.xlsx','invoice-{a,b}.xlsx'),true);assert.equal(match('invoice-c.xlsx','invoice-{a,b}.xlsx'),false);
 const expand=createRequire(mmPath)('brace-expansion');
 assert.deepEqual(expand('invoice-{a,b}.xlsx'),['invoice-a.xlsx','invoice-b.xlsx']);
 assert.deepEqual(expand('part-{1..3}'),['part-1','part-2','part-3']);
 }
 console.log('PASS patrones: expansión y filtrado válidos de archivos preservados');
}
