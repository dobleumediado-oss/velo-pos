const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module');
const root=path.resolve(__dirname,'..');let count=0;
function check(file){new vm.Script(Module.wrap(fs.readFileSync(file,'utf8')),{filename:file});count++;}
function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,e.name);if(e.isDirectory())walk(file);else if(e.name.endsWith('.js'))check(file);}}
for(const name of fs.readdirSync(root))if(name.endsWith('.js'))check(path.join(root,name));
for(const dir of ['src','lib'])walk(path.join(root,dir));console.log('PASS sintaxis de '+count+' JS; parser V8 sin ejecutar código; no sustituye lint semántico ni typecheck');
