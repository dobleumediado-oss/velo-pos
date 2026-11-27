'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readPosSource } = require('./helpers/pos-sources');
const nodes = new Map();
function element(tag='div') {
  let html='';
  const listeners=new Map();
  return {
    tag,style:{},children:[],className:'',title:'',textContent:'',value:'',
    set innerHTML(value){html=String(value);this.children=[];},get innerHTML(){return html;},
    appendChild(child){this.children.push(child);child.parentElement=this;},
    insertAdjacentHTML(_,value){html+=value;},
    addEventListener(name,fn){listeners.set(name,fn);},removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name);},
    listeners,closest(){return this.parentElement;},
  };
}
const scroller=element();Object.assign(scroller,{scrollTop:1000,clientHeight:100,scrollHeight:1000});
for(const name of ['pos-grid','pos-cat','cart-wrap','inv-tabs'])nodes.set(name,element());
nodes.get('pos-grid').parentElement=scroller;
const context=vm.createContext({
  console,Date,Intl,setTimeout:()=>0,clearTimeout(){},
  svg:name=>`<svg>${name}</svg>`,toast(){},preventaCanAccess:()=>false,
  window:{api:{conduce:{create(){}}},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},_vertical:{id:'auto_parts'}},
  document:{getElementById:id=>nodes.get(id)||null,createElement:tag=>element(tag),addEventListener(){}},
});
for(const name of ['business-dates.js','pos/document-state.js','data.js','offer-allocation.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/js',name),'utf8'),context,{filename:name});
vm.runInContext(readPosSource()+`
  posScheduleWorkspaceSave=()=>{};
  this.c2={
    reset(spec={}){resetInvoices();Object.assign(currentInv(),spec);CFG.itbis=18;CFG.invoiceTaxToggleEnabled=true;CFG.module_conduce='1';CFG.module_conduce_roles='admin';user={id:1,role:'admin'};DB.settings={};DB.customers=[];},
    inv:()=>currentInv(),totals:()=>calcTotals(currentInv()),
    products:list=>{DB.products=list;},search:value=>{posRuntime.setSearch(value);},
    invoices:list=>{invoices=list;activeInvoice=0;},active:()=>activeInvoice,
    cashier(){user={id:2,role:'cajero'};DB.settings.pos_price_change_enabled='0';}
  };`,context,{filename:'POS real según index.html'});
const state=context.c2;
const observation={grid:[],cart:[],tabs:[]};
const plain=value=>JSON.parse(JSON.stringify(value));
const products=Array.from({length:125},(_,i)=>({id:i+1,code:`C2-${i}`,name:`Artículo ${i}`,brand:'Marca',model:'Modelo',category:i%2?'A':'B',active:1,stock:5,reserved_stock:1,stock_min:3,price:118,wholesale:100,taxable:1}));
products[0]={...products[0],serialized:1,stock:999,effective_stock:2};
state.reset({cart:[{pid:1,name:'En carrito',price:118,qty:2}]});state.products(products);state.search('');
context.renderPOSGrid();
const grid=nodes.get('pos-grid');
assert.equal((grid.innerHTML.match(/class="prod-card /g)||[]).length,60);
assert.ok(grid.innerHTML.includes('1 disponibles'));
assert.ok(grid.innerHTML.includes('En carrito: 2'));
scroller.listeners.get('scroll')();scroller.listeners.get('scroll')();
assert.equal((grid.innerHTML.match(/class="prod-card /g)||[]).length,125);
observation.grid.push(grid.innerHTML);
state.inv().pmode='wholesale';nodes.get('pos-cat').value='A';context.renderPOSGrid();
assert.ok(grid.innerHTML.includes('RD$100.00'));assert.ok(!grid.innerHTML.includes('id="pcard-1"'));
observation.grid.push(grid.innerHTML);
state.search('inexistente');context.renderPOSGrid();assert.ok(grid.innerHTML.includes('Sin resultados'));observation.grid.push(grid.innerHTML);
state.search('');nodes.get('pos-cat').value='';
const cases=[
  {},
  {cart:[{pid:1,name:'Primero <&>',price:118,qty:1,taxable:1,tax_pct:18},{pid:2,name:'Segundo',price:50,qty:2,taxable:0}]},
  {cart:[{pid:1,name:'Gravado',price:118,qty:2,taxable:1,tax_pct:18}],charges:[{description:'Instalación',amount:118}],disc:10},
  {itype:'cotizacion',cart:[{pid:1,name:'Cotización',price:118,qty:1}]},
  {itype:'conduce',cart:[{pid:1,name:'Entrega',price:118,qty:1}],charges:[{description:'Transporte',amount:50}]},
  {taxDisabled:true,cart:[{pid:1,name:'Sin impuesto',price:118,qty:1,taxable:1,tax_pct:18}]},
  {checkoutOrderId:7,checkoutOrderNumber:'ORD-QA',cart:[{pid:1,name:'Bloqueado',price:118,qty:1}]},
  {displayCurrency:'USD',displayExchangeRate:60,cart:[{pid:1,name:'USD',price:120,qty:1}]},
];
for(const spec of cases) {
  state.reset(plain(spec));
  const before=JSON.stringify(state.inv().cart);
  const totals=plain(state.totals());
  context.renderCart();
  const html=nodes.get('cart-wrap').innerHTML;
  assert.ok(html.includes(spec.itype === 'conduce' ? 'id="pos-conduce-btn"' : 'id="pos-charge-btn"'));
  assert.equal(JSON.stringify(state.inv().cart),before,'pintar no altera el orden ni los artículos');
  if(spec.cart?.length===2)assert.ok(html.indexOf('Segundo')<html.indexOf('Primero &lt;&amp;&gt;'));
  observation.cart.push({html,totals});
}
// Oferta real: renderizar no cambia el precio ni las marcas de las líneas.
state.reset({cart:[
  {pid:1,name:'Regalo C2',price:1050,qty:1,taxable:1,tax_pct:18,offer_is_gift:1},
  {pid:2,name:'Incluye regalo C2',price:2950,qty:1,taxable:1,tax_pct:18,offer_is_gift:0},
]});
const offeredBefore=JSON.stringify(state.inv().cart);
assert.equal(state.totals().total,2950);
context.renderCart();
assert.ok(nodes.get('cart-wrap').innerHTML.includes('<strong style="color:var(--green)">RD$0.00</strong>'));
assert.ok(nodes.get('cart-wrap').innerHTML.includes('value="2950.00"'));
assert.equal(JSON.stringify(state.inv().cart),offeredBefore);
state.reset({cart:[{pid:1,name:'Cajero',price:118,qty:1}]});state.cashier();context.renderCart();
assert.ok(!nodes.get('cart-wrap').innerHTML.includes('data-pos-price="on"'));observation.cart.push({html:nodes.get('cart-wrap').innerHTML});
// Caracteriza el recorrido visual incluso si el arreglo tiene huecos. Los totales
// se aíslan aquí: el caso protege índices y recorrido, no la aceptación fiscal de ese arreglo.
state.reset();const sparse=[];sparse[0]={name:'Índice cero',price:1,qty:1};sparse[3]={name:'Índice tres',price:1,qty:1};state.inv().cart=sparse;
const calculate=context.calcTotals;
context.calcTotals=()=>({subtotal:2,itbis:0,total:2,disc:0,discAmt:0,chargesTotal:0,grossSubtotal:2,offerPlan:null});
try {
  context.renderCart();const html=nodes.get('cart-wrap').innerHTML;
  assert.ok(html.indexOf('Índice tres')<html.indexOf('Índice cero'));
  assert.ok(html.includes('posQty(3,-1)')&&html.includes('posQty(0,-1)'));
  observation.cart.push({html});
} finally {context.calcTotals=calculate;}
state.reset();const first=plain(state.inv()),second={...plain(state.inv()),id:2,cliId:7,cliName:'Cliente <&>',itype:'cotizacion',cart:[]};
state.invoices([first,second]);context.renderInvTabs();
const tabs=nodes.get('inv-tabs');
assert.equal(tabs.children.length,4);
assert.ok(tabs.children[1].innerHTML.includes('Cliente &lt;&amp;&gt;'));
observation.tabs=tabs.children.map(n=>({tag:n.tag,title:n.title,className:n.className,html:n.innerHTML,text:n.textContent}));
tabs.children[1].listeners.get('click')();assert.equal(state.active(),1);
const baseline=process.env.VELO_C2_BASELINE;
if(baseline){if(process.env.VELO_C2_RECORD==='1')fs.writeFileSync(baseline,JSON.stringify(observation,null,2));else assert.deepEqual(observation,JSON.parse(fs.readFileSync(baseline,'utf8')));}
console.log('✓ C2 presentación: catálogo/paginación, pestañas y carrito con tipos, impuestos, cargos e índices preservados');
