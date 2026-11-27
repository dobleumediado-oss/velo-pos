'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const nodes=new Map(),stored=new Map(),trace=[],observations=[];
const input={id:'pos-search',value:'',focus(){trace.push(['focus']);},addEventListener(){}};
nodes.set('pos-search',input);nodes.set('pos-cat',{value:'',addEventListener(){}});
class Clock extends Date {constructor(...args){super(...(args.length?args:[Clock.time]));}static now(){return Clock.time;}}
Clock.time=1800000000000;
const context=vm.createContext({console,Date:Clock,Math:Object.assign(Object.create(Math),{random:()=>0.125}),Intl,AbortController,setTimeout:()=>0,clearTimeout(){},
 window:{api:{conduce:{create(){}}},_vertical:{id:'auto_parts'},localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)}},
 document:{activeElement:null,getElementById:id=>nodes.get(id)||null,addEventListener(){},createElement:()=>({})},
});
for(const file of ['business-dates.js','pos/document-state.js','data.js','offer-allocation.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/js',file),'utf8'),context,{filename:file});
const html=fs.readFileSync(path.join(__dirname,'../src/index.html'),'utf8');
const files=[...html.matchAll(/<script[^>]*src="(js\/[^"]+)"/g)].map(m=>m[1]).filter(f=>f==='js/pos.js'||f.startsWith('js/pos/'));
for(const file of files)vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'),context,{filename:file});
for(const name of ['catalog-query','scanner','drafts-controller'])assert.ok(files.indexOf('js/pos/'+name+'.js')<files.indexOf('js/pos.js'));
vm.runInContext(`
posScheduleWorkspaceSave=()=>{};
toast=(...args)=>trace.push(['toast',...args]);
renderPOSGrid=()=>trace.push(['grid',posRuntime.getSearch()]);renderInvTabs=()=>trace.push(['tabs']);renderCart=()=>trace.push(['cart']);renderPOSCustomerSelection=()=>trace.push(['customer']);
posAddItem=id=>trace.push(['add',id]);openModal=(...args)=>trace.push(['modal',...args]);closeModal=()=>trace.push(['close']);
this.test={
 reset(){resetInvoices();user={id:7,role:'admin'};CFG.module_conduce='1';CFG.module_conduce_roles='admin';CFG.itbis=18;DB.settings={};DB.customers=[];posRuntime.setSearch('');},
 products:p=>DB.products=p,inv:()=>currentInv(),list:()=>invoices,active:()=>activeInvoice,
 newTab:()=>addInvoice(),role:r=>user.role=r,
 snapshot:()=>({invoices,activeInvoice,posSearch:posRuntime.getSearch()}),
};`,Object.assign(context,{trace}),{filename:'POS real C3'});
const state=context.test,plain=x=>JSON.parse(JSON.stringify(x));
for(const [name,length]of Object.entries({posSaveCurrentDraft:0,posCloseTabNow:1,posCloseTabWithoutSaving:1,posPromptCloseTab:1,posOpenDrafts:0,posRestoreDraft:1,posRemoveSavedDraft:1,posDiscardLinkedDraft:1}))assert.equal(context[name].length,length,'firma pública: '+name);
function check(label,body){stored.clear();trace.length=0;state.reset();input.value='';Clock.time=1800000000000;body();observations.push({label,trace:plain(trace),state:plain(state.snapshot()),stored:[...stored]});}
const products=[
 {id:1,code:'ABC',barcode:'00123',name:'Filtro aceite',brand:'MarcaUnica',model:'ModeloA',active:1},
 {id:2,code:'123',barcode:'B',name:'Filtro aire',model:'ModeloB',active:1},
 {id:3,code:'INACTIVO',name:'Inactivo',active:0},
 {id:4,code:'ABC',name:'Duplicado',active:1},
];
for(const query of ['',null,' ABC ','000123','aceite','Filtro','MarcaUnica','INACTIVO','ModeloA','desconocido'])check('scan:'+query,()=>{
 state.products(plain(products));context._posResolveScan(query);
 const adds=trace.filter(x=>x[0]==='add');
 if([' ABC ','000123','aceite','ModeloA'].includes(query))assert.equal(adds[0][1],query==='000123'?2:1);
 if(['','Filtro','MarcaUnica','INACTIVO','desconocido'].includes(query))assert.equal(adds.length,0);
});
check('scan foco',()=>{state.products(plain(products));context._posHandleScan('ABC');assert.deepEqual(trace.at(-1),['focus']);});
function key(key,scan,abort={abort(){trace.push(['abort']);}},extra={}){Clock.time+=10;context._posBarcodeKeydown({key,preventDefault(){trace.push(['prevent',key]);},stopPropagation(){trace.push(['stop',key]);},...extra},scan,abort);}
check('ráfaga en cantidad',()=>{state.products(plain(products));context.document.activeElement={id:'qty',tagName:'INPUT',dataset:{}};const s={buf:'',lastTs:0};for(const k of 'ABC')key(k,s);key('Enter',s);assert.equal(trace.filter(x=>x[0]==='add').length,1);assert.equal(s.buf,'');});
check('pausa/tecla especial/modificador',()=>{const s={buf:'',lastTs:0};context.document.activeElement=null;key('A',s);Clock.time+=31;key('B',s);key('Shift',s);key('C',s,undefined,{ctrlKey:true});key('Enter',s);assert.equal(trace.filter(x=>x[0]==='add').length,0);});
for(const field of [{id:'pos-discount-input',dataset:{}},{id:'price',dataset:{posPrice:'on'}}])check('manual:'+field.id,()=>{context.document.activeElement=field;const s={buf:'old',lastTs:12};key('1',s);assert.equal(s.buf,'');assert.equal(s.lastTs,0);assert.equal(trace.length,0);});
check('desmontado',()=>{nodes.delete('pos-search');key('A',{buf:'',lastTs:0});nodes.set('pos-search',input);assert.deepEqual(trace,[['abort']]);});
context.document.activeElement=null;
function fill(){state.inv().cart.push({pid:1,product_id:1,name:'Artículo C3',price:118,qty:1,taxable:1,tax_pct:18});}
check('guardar vacío',()=>{assert.equal(context.posSaveCurrentDraft(),false);});
check('guardar y actualizar',()=>{fill();assert.equal(context.posSaveCurrentDraft(),true);const id=state.inv().draftId;state.inv().cart[0].qty=2;context.posSaveCurrentDraft();assert.equal(context.posListDrafts().length,1);assert.equal(state.inv().draftId,id);});
check('guardar cerrar preserva borrador',()=>{fill();context.posSaveCurrentDraft(true);assert.equal(context.posListDrafts().length,1);assert.equal(state.inv().cart.length,0);});
check('restaurar sobre vacío',()=>{fill();context.posSaveCurrentDraft();const id=state.inv().draftId;context.posCloseTabNow(0);context.posRestoreDraft(id);assert.equal(state.inv().draftId,id);assert.equal(state.inv().cart.length,1);});
check('restaurar abierto',()=>{fill();context.posSaveCurrentDraft();context.posRestoreDraft(state.inv().draftId);assert.equal(state.list().length,1);});
check('restaurar añade pestaña',()=>{fill();context.posSaveCurrentDraft();const id=state.inv().draftId;context.posCloseTabNow(0);fill();context.posRestoreDraft(id);assert.equal(state.list().length,2);assert.equal(state.active(),1);});
check('límite20',()=>{fill();context.posSaveCurrentDraft();const id=state.inv().draftId;context.posCloseTabNow(0);for(let i=0;i<19;i++)state.newTab();fill();context.posRestoreDraft(id);assert.equal(state.list().length,20);assert.ok(trace.at(-1)[1].includes('Cierra una pestaña'));});
check('falta borrador',()=>{context.posRestoreDraft('ausente');assert.ok(trace[0][1].includes('no está disponible'));});
check('eliminar guardado',()=>{fill();context.posSaveCurrentDraft();context.posRemoveSavedDraft(state.inv().draftId);assert.equal(context.posListDrafts().length,0);assert.equal(state.inv().draftId,'');});
check('descartar vínculo',()=>{fill();context.posSaveCurrentDraft();assert.equal(context.posDiscardLinkedDraft(state.inv()),true);assert.equal(state.inv().draftId,'');assert.equal(state.inv().draftCreatedAt,0);assert.equal(context.posDiscardLinkedDraft(state.inv()),false);});
check('conduce no disponible',()=>{fill();state.inv().itype='conduce';context.posSaveCurrentDraft();const id=state.inv().draftId;context.posCloseTabNow(0);state.role('cajero');context.posRestoreDraft(id);assert.equal(state.inv().cart.length,0);context.posOpenDrafts();assert.ok(!trace.at(-1)[1].includes('posRestoreDraft('));});
check('preguntar cierre / eliminar',()=>{fill();context.posSaveCurrentDraft();context.posPromptCloseTab(0);assert.ok(trace.at(-1)[1].includes('Actualizar borrador y cerrar'));context.posCloseTabWithoutSaving(0,true);assert.equal(context.posListDrafts().length,0);});
check('borradores por usuario',()=>{fill();context.posSaveCurrentDraft();vm.runInContext('user={id:8,role:"admin"}',context);assert.equal(context.posListDrafts().length,0);});
const digests=observations.map(row=>({label:row.label,sha256:require('node:crypto').createHash('sha256').update(JSON.stringify(row)).digest('hex')}));
assert.deepEqual(digests,require('./fixtures/c3-pos-trace-hashes.json'),'las trazas completas deben conservar el contrato caracterizado');
const baseline=process.env.VELO_C3_BASELINE;
if(baseline){if(process.env.VELO_CAMPAIGN_RECORD==='1')fs.writeFileSync(baseline,JSON.stringify(observations,null,2));else assert.deepEqual(observations,JSON.parse(fs.readFileSync(baseline,'utf8')));}
console.log('PASS C3: '+observations.length+' escenarios reales de búsqueda, lector y borradores; trazas/estado/almacenamiento');

// Montajes repetidos no dejan dos capturas activas ni publican su AbortController.
if(context.window.VeloPOSScanner){
 const events=[],controllers=[],values=[];
 const field={value:'ABC',focus(){},addEventListener(name,fn){events.push({name,fn,target:'input'});}};
 const doc={getElementById:id=>id==='pos-search'?field:id==='pos-cat'?{addEventListener(name,fn){events.push({name,fn,target:'category'});}}:null,addEventListener(name,fn,options){events.push({name,fn,options,target:'document'});}};
 const scanner=context.window.VeloPOSScanner({getDocument:()=>doc,now:()=>0,createAbortController:()=>{const c=new AbortController();controllers.push(c);return c;},onInput:v=>values.push(v),onEnter:v=>values.push(v),onScan(){},onCategory:()=>values.push("category")});
 scanner.attach();scanner.attach();
 assert.equal(controllers[0].signal.aborted,true);assert.equal(controllers[1].signal.aborted,false);
 assert.equal(events.filter(e=>e.target==='document'&&!e.options.signal.aborted).length,1);
 events[0].fn({target:{value:'Filtro'}});assert.equal(values[0],'Filtro');events.find(e=>e.target==='category').fn();assert.equal(values.at(-1),'category');
 assert.equal(context.window._barcodeListenerAbort,undefined);
 console.log('PASS C3: montaje repetido cancela la captura anterior; estado del listener privado');
}
