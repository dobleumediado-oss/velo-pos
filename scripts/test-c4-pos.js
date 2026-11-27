'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const nodes=new Map(),trace=[],results=[];
function element(id){const classes=new Set();return {id,value:'',innerHTML:'',textContent:'',title:'',className:'',style:{},dataset:{},classes,focus(){trace.push(['focus',id]);},addEventListener(){},querySelectorAll:()=>[],classList:{add:v=>classes.add(v),remove:v=>classes.delete(v),toggle(v,on){if(on)classes.add(v);else classes.delete(v);}}};}
for(const id of ['pos-customer-search','pos-customer-dd','pos-customer-state','pos-branch-bar','pv-customer-search','pv-customer-rnc','pv-customer-dd','pv-customer-selected','cbr-cli-dd','cbr-name','cbr-cedula','cbr-phone','cbr-phone-type','cbr-contact-selected','cbr-exchange-rate'])nodes.set(id,element(id));
class Clock extends Date{constructor(...args){super(...(args.length?args:[1800000000000]));}static now(){return 1800000000000;}}
const context=vm.createContext({console,svg:name=>`<svg>${name}</svg>`,Date:Clock,Intl,Math,AbortController,setTimeout:(fn,delay)=>{trace.push(['timeout',delay]);return 0;},clearTimeout(){},window:{_vertical:{id:'auto_parts',modules:{}},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},api:{banner:{getRates:async()=>{trace.push(['rates']);return {data:{usd:{venta:{value:60}}}};}},ecf:{}}},document:{getElementById:id=>nodes.get(id)||null,addEventListener(){},createElement:()=>element('created')}});
const sourceDir=path.join(__dirname,'../src');
for(const file of ['business-dates.js','pos/document-state.js','data.js','offer-allocation.js'])vm.runInContext(fs.readFileSync(path.join(sourceDir,'js',file),'utf8'),context,{filename:file});
const html=fs.readFileSync(path.join(sourceDir,'index.html'),'utf8');
for(const [,file]of html.matchAll(/<script[^>]*src="(js\/[^"]+)"/g))if(file==='js/pos.js'||file.startsWith('js/pos/'))vm.runInContext(fs.readFileSync(path.join(sourceDir,file),'utf8'),context,{filename:file});
vm.runInContext(`
posScheduleWorkspaceSave=()=>trace.push(['workspace']);
renderCart=()=>trace.push(['cart']);renderInvTabs=()=>trace.push(['tabs']);renderPOSGrid=()=>trace.push(['grid']);
toast=(...args)=>trace.push(['toast',...args]);openModal=(...args)=>trace.push(['modal',...args]);
cbrRefreshTotals=(...args)=>trace.push(['refresh',...args]);cbrDocHint=()=>trace.push(['hint']);
posRenderPrintOutput=async()=>trace.push(['print-options']);
this.test={reset(customers){resetInvoices();user={id:5,role:'admin'};DB.customers=customers;DB.products=[{id:100,price:118,wholesale:100}];DB.settings={};DB.financialAccounts=[];DB.salespeople=[];CFG.itbis=18;CFG.fiscalEnabled=false;CFG.module_vendedores='0';CFG.charges_taxable=false;},inv:()=>currentInv(),customers:list=>DB.customers=list,role:value=>user.role=value,config:value=>Object.assign(CFG,value)};
`,Object.assign(context,{trace}));
const state=context.test,plain=x=>JSON.parse(JSON.stringify(x));
const customers=[{id:1,name:'Consumidor Final'},{id:7,name:'Peña Filtro',active:1,phone:'809-555-0100',rnc:'000000007',preferred_price_mode:'retail'},
 {id:9,name:'Empresa C4',customer_type:'company',active:1,phone:'809-555-0200',rnc:'000000009',balance:100,preferred_price_mode:'wholesale',contacts:[{id:91,name:'Ana Pérez',role:'Compras',active:1,can_order:1},{id:92,name:'Inactivo',active:0,can_order:1},{id:93,name:'Bloqueado',active:1,can_order:0}],branches:[{id:901,name:'Norte',code:'N',address:'Dirección sintética',active:1},{id:902,name:'Inactiva',active:0}],phones:[{id:31,phone:'809-555-0300',phone_type:'flota',is_primary:1}]},
 {id:10,name:'Inactivo',active:0}];
async function check(label,run){for(const [id]of nodes)nodes.set(id,element(id));state.reset(plain(customers));trace.length=0;context.window._vertical.modules={};await run();await Promise.resolve();await Promise.resolve();results.push({label,invoice:plain(state.inv()),trace:plain(trace),nodes:[...nodes].map(([id,e])=>({id,value:e.value,html:e.innerHTML,text:e.textContent,title:e.title,className:e.className,style:plain(e.style),classes:[...e.classes]}))});}
async function main(){
 for(const query of ['','pena','80955503','ana perez','inactivo','bloqueado'])await check('options:'+query,()=>{const rows=plain(context.pvCustomerOptions(query));trace.push(['options',rows]);if(query==='ana perez')assert.equal(rows[0].contact.id,91);if(query==='bloqueado')assert.equal(rows.length,0);});
 await check('showAll límite',()=>{state.customers(Array.from({length:16},(_,i)=>({id:i+2,name:'Cliente '+i})));assert.equal(context.pvCustomerOptions('',true).length,10);});
 for(const fn of ['posFilterCustomers','pvFilterCustomers','cbrFilterCli'])for(const query of ['Empresa C4','Nuevo <&>'])await check(fn+':'+query,()=>{Object.assign(state.inv(),{cliId:9,cliContactId:91,cliBranchId:901,cliBranchName:'Norte'});context[fn](query);});
 for(const fn of ['posSelectCustomer','pvSelectCustomer','cbrSelectCli'])await check(fn,()=>{state.inv().cart=[{pid:100,price:118,unit_price:118,qty:1}];context[fn](9,91);assert.equal(state.inv().cliId,9);assert.equal(state.inv().cliContactId,91);assert.equal(state.inv().cart[0].price,fn==='pvSelectCustomer'?118:100);});
 await check('cliente/sucursal/limpiar',()=>{context.posSelectCustomer(9,91);context.posSelectBranch(901);assert.equal(state.inv().cliBranchId,901);context.posSelectCustomer(1);assert.equal(state.inv().cliBranchId,null);assert.equal(state.inv().cliContactId,null);});
 await check('orden bloqueada',()=>{state.inv().checkoutOrderId=4;context.posSelectCustomer(9);assert.equal(state.inv().cliId,1);});
 for(const spec of [{},{itype:'cotizacion'},{pmeth:'credito',charges:[{description:'Cargo',amount:118}]},{pmeth:'transferencia'},{taxDisabled:true},{checkoutOrderId:7,checkoutOrderNumber:'ORD-C4'}])await check('modal:'+JSON.stringify(spec),()=>{Object.assign(state.inv(),{cart:[{pid:100,name:'Producto C4',price:118,qty:1,taxable:1,tax_pct:18}],...spec});context.openCobroModal(state.inv());assert.ok(trace.some(t=>t[0]==='modal'));});
 const digests=results.map(row=>({label:row.label,sha256:crypto.createHash('sha256').update(JSON.stringify(row)).digest('hex')}));
 const fixture=path.join(__dirname,'fixtures/c4-pos-trace-hashes.json');
 if(process.env.VELO_C4_RECORD==='1'){fs.writeFileSync(fixture,JSON.stringify(digests,null,2)+'\n');fs.writeFileSync('/private/tmp/velo-c4/desktop-observations.json',JSON.stringify(results,null,2));}else assert.deepEqual(digests,JSON.parse(fs.readFileSync(fixture,'utf8')));
 const identity=value=>value;
 const factories={catalog:identity,scanner:identity,drafts:identity,customers:identity};
 const create=()=>context.window.VeloPOSModules.runtime({factories,catalog:{},scanner:{onQueryChanged(){}},drafts:{},customers:{}});
 const first=create(),second=create();first.scanner.onInput('consulta');first.setBaseTotals({total:118});
 assert.equal(first.getSearch(),'consulta');assert.equal(second.getSearch(),'');assert.equal(second.getBaseTotals(),undefined);
 assert.equal(context.window._cbrBaseTotals,undefined);
 // Los módulos nuevos operan sin DB/CFG/user/document globales.
 const isolated=vm.createContext({window:{}});
 for(const file of ['customer-selection.js','payment-modal-view.js'])vm.runInContext(fs.readFileSync(path.join(sourceDir,'js/pos',file),'utf8'),isolated,{filename:file});
 const invoice={cart:[],charges:[],cliId:1,pmeth:'efectivo',itype:'factura'};
 const selection=isolated.window.VeloPOSModules.customers({getCustomers:()=>[{id:7,name:'Siete',active:1}],getDocument:()=>({getElementById:()=>null}),currentInv:()=>invoice,searchNorm:v=>String(v||'').toLowerCase(),digitsOf:v=>String(v||'').replace(/\D/g,''),matchText:(v,q)=>String(v||'').toLowerCase().includes(q),posEscHtml:String,fmt:String,svg:()=>'',_setPosPmode:m=>invoice.pmode=m,renderInvTabs(){},renderCart(){},toast(){}});
 assert.equal(selection.pvCustomerOptions('Siete')[0].customer.id,7);selection.posSelectCustomer(7);assert.equal(invoice.cliId,7);
 const viewModel={inv:invoice,subtotal:0,itbis:0,total:0,discAmt:0,disc:0,grossSubtotal:0,chargesTotal:0,isQuote:false,tradeInAmount:0,amountDue:0,canSellCredit:true,billingType:'contado',userCreditLimit:0,cashierAutoCreditLimit:0,sellerModule:'0',salespeople:[],tradeInEnabled:false,fiscalEnabled:false,itbisRate:18,role:'admin',ncfLabels:{},bankAccounts:[]};
 const beforeView=JSON.stringify(invoice);
 const view=isolated.window.VeloPOSModules.paymentModal(viewModel,{posEscHtml:v=>String(v??''),fmt:String,svg:()=>'',today:()=> '2027-01-15',_cbrNeedsAccount:()=>false,posInvoiceTaxDisabled:()=>false,posQuoteActionLabel:()=>''});
 assert.ok(view.includes('cbr-name'));assert.equal(JSON.stringify(invoice),beforeView);
 console.log('PASS C4: '+results.length+' escenarios de clientes/modal, HTML/estado/callbacks y precios; fuentes en orden real');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
