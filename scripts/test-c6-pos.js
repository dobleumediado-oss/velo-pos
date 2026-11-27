'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=path.join(__dirname,'../src'),characterize=process.argv.includes('--characterize');
class Clock extends Date { constructor(...args){super(...(args.length?args:['2026-11-27T12:00:00Z']));}static now(){return new Date('2026-11-27T12:00:00Z').getTime();} }
const context=vm.createContext({window:{addEventListener(){},localStorage:{getItem:()=>null}},console,Date:Clock,Intl,Math,setTimeout:()=>0,clearTimeout(){}});
const ownerFile=path.join(src,'js/pos/document-state.js');if(fs.existsSync(ownerFile))vm.runInContext(fs.readFileSync(ownerFile,'utf8'),context);
for(const name of ['business-dates.js','data.js'])vm.runInContext(fs.readFileSync(path.join(src,'js',name),'utf8'),context);
vm.runInContext(`this.api={current:currentInv,add:addInvoice,remove:removeInvoice,reset:resetInvoices,renumber:renumberInvoices,active:i=>activeInvoice=i,snapshot:()=>({invoices,activeInvoice,invCounter})};`,context);
const api=context.api,observed=[];const plain=v=>JSON.parse(JSON.stringify(v));const record=label=>observed.push({label,state:plain(api.snapshot())});
record('initial');api.current().cart.push({pid:2,price:118,qty:1});api.current().cliId=7;api.current().cliContactId=8;api.current().cliBranchId=9;record('first document');api.add();api.current().disc=10;record('second');api.remove(99);record('invalid remove');api.active(0);api.remove(0);record('remove first');api.remove(-1);record('single invalid resets as legacy');api.reset();record('reset');
const fixture=path.join(__dirname,'fixtures/c6-document-state.json');if(characterize)fs.writeFileSync(fixture,JSON.stringify(observed,null,2)+'\n');else assert.deepEqual(observed,JSON.parse(fs.readFileSync(fixture,'utf8')));
if(!characterize){
 const create=context.window.VeloPOSModules.documentState.createWorkspace;
 const make=()=>create({createInvoice:id=>({id,cart:[],charges:[],cliId:1,disc:0,creditLimitAuthToken:''})});
 const a=make(),b=make();a.current().cart.push({pid:10});a.current().cliId=99;a.setModalTotals({total:118});assert.equal(b.current().cart.length,0);assert.equal(b.current().cliId,1);assert.equal(b.getModalTotals(),undefined);
 a.add();assert.equal(a.getModalTotals(),undefined);a.activeInvoice=0;assert.equal(a.getModalTotals().total,118);assert.equal(b.invoices.length,1);
 a.reset();assert.equal(a.current().cart.length,0);assert.equal(a.current().creditLimitAuthToken,'');
 const isolated=vm.createContext({window:{}});vm.runInContext(fs.readFileSync(ownerFile,'utf8'),isolated);assert.equal(typeof isolated.window.VeloPOSModules.documentState.createWorkspace,'function');
 const html=fs.readFileSync(path.join(src,'index.html'),'utf8');assert.ok(html.indexOf('js/pos/document-state.js')<html.indexOf('js/data.js'));
 for(const name of ['document-state.js','payment-modal-controller.js']){const p=path.join(src,'js/pos',name);if(fs.existsSync(p))assert.ok(!/\b(?:DB|CFG|user)\b/.test(fs.readFileSync(p,'utf8')),'Sin estado de dominio global en '+name);}
}
console.log('PASS C6 POS: '+observed.length+' trazas de documento'+(characterize?' antes de extracción':', instancias aisladas y totales por documento'));
