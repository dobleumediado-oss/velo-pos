'use strict';
const fs=require('node:fs'),path=require('node:path'),{fileURLToPath}=require('node:url');
module.exports=function summarize(directory,root){
 const files=new Map();
 for(const name of fs.readdirSync(directory)){
  if(!name.endsWith('.json'))continue;
  let report;try{report=JSON.parse(fs.readFileSync(path.join(directory,name),'utf8'));}catch{continue;}
  for(const script of report.result||[]){
   if(!script.url.startsWith('file:'))continue;
   let file;try{file=fileURLToPath(script.url);}catch{continue;}
   const rel=path.relative(root,file);
   if(rel.startsWith('..')||rel.split(path.sep).some(part=>['node_modules','.next','dist','build','vendor'].includes(part))||(! /^(src|lib|apps|packages)[/\\]/.test(rel)&&!['main.js','database.js','versioning.js','preload.js','license.js','logger.js'].includes(rel)))continue;
   const observed=files.get(rel)||new Map();files.set(rel,observed);
   for(const fn of script.functions){const range=fn.ranges[0];if(!range)continue;const key=range.startOffset+':'+range.endOffset+':'+fn.functionName;observed.set(key,(observed.get(key)||false)||range.count>0);}
  }
 }
 const rows=[...files].map(([file,fns])=>({file,observedFunctions:fns.size,executedFunctions:[...fns.values()].filter(Boolean).length}));
 const result={method:'Native NODE_V8_COVERAGE; union of observed function ranges',limitations:'Only loaded/instrumented scripts; no source-map line or branch coverage; unloaded files excluded. Not total application coverage.',files:rows};
 fs.writeFileSync(path.join(directory,'..','coverage-summary.json'),JSON.stringify(result,null,2));return result;
};
