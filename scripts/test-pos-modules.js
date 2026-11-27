'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readPosSource } = require('./helpers/pos-sources');
const plain = value => JSON.parse(JSON.stringify(value));
async function run() {
  const nodes = new Map();
  const events = new Map();
  const stored = new Map();
  let printerReads = 0;
  const context = vm.createContext({
    console,
    window:{innerWidth:1200,localStorage:{getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)}},
    document:{getElementById:id=>nodes.get(id)||null,addEventListener:(name,fn)=>events.set(name,fn)},
    DB:{settings:{barcode_printer:'Etiquetas',print_template:'hoja'}},
    PLANTILLAS:[{id:'hoja',tipo:'carta',nombre:'Hoja'},{id:'termica_80_clasica',tipo:'80mm',nombre:'Ticket & copia'},{id:'label',tipo:'etiqueta',nombre:'Etiqueta'}],
    detectLabelPrinter:p=>({confidence:p.name==='Zebra'?'high':'low'}),
    printerMonitorRefresh:async()=>{printerReads++;return [{name:'Documento'},{name:'Etiquetas'},{name:'Zebra'}];},
    svg:()=>'<svg></svg>',
    _getCategoryConfig:()=>({printer:'No disponible',template:'hoja',copies:1}),
  });
  // Este arnés aislado omite data.js; utiliza el dueño real del documento.
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/js/pos/document-state.js'), 'utf8'), context);
  context.posDocumentState = context.window.VeloPOSModules.documentState.createWorkspace({ createInvoice: id => ({ id, cart: [] }) });
  vm.runInContext(readPosSource(),context,{filename:'POS según index.html'});
  const wrap={clientWidth:1200,getBoundingClientRect:()=>({right:1200})};
  const side={style:{}};
  assert.deepEqual(plain(context._posCartWidthBounds(wrap)),{min:300,max:720});
  assert.equal(context._posApplyCartWidth(wrap,side,9999),720);
  assert.equal(side.style.width,'720px');
  assert.equal(context._posApplyCartWidth({clientWidth:400},side,382),300);
  const keyboard=new Map();
  const dragging=new Set();
  const handle={addEventListener:(name,fn)=>keyboard.set(name,fn),classList:{add:k=>dragging.add(k),remove:k=>dragging.delete(k),contains:k=>dragging.has(k)}};
  context._posSetupCartResize(wrap,side,handle);
  keyboard.get('keydown')({key:'ArrowLeft',preventDefault(){}});
  assert.equal(side.style.width,'402px');
  assert.equal(stored.get('velo.pos.cartWidthPx'),'402');
  keyboard.get('keydown')({key:'Home',preventDefault(){}});
  assert.equal(side.style.width,'382px');
  keyboard.get('pointerdown')({clientX:500,preventDefault(){}});
  keyboard.get('pointerup')({});
  assert.equal(side.style.width,'700px');
  assert.equal(stored.get('velo.pos.cartWidthPx'),'700');
  context.window.localStorage.getItem=()=>{throw new Error('Almacenamiento no disponible');};
  assert.equal(context._posStoredCartWidth(),382);

  assert.deepEqual(plain(await context._posLoadPrinters()),[{name:'Documento'}]);
  assert.deepEqual(plain(context._posTemplatesForPrinter('Documento')).map(p=>p.id),['termica_80_clasica']);
  assert.equal(context._posDefaultTemplateForPrinter(''),'hoja');
  assert.ok(context._posTemplateOptions('Documento').includes('Ticket &amp; copia'));
  const output={innerHTML:''};
  nodes.set('cbr-print-output',output);
  nodes.set('cbr-print-summary',{innerHTML:''});
  nodes.set('cbr-print-options',{style:{display:'none'}});
  nodes.set('cbr-print-change',{textContent:''});
  const invoice={};
  await context.posRenderPrintOutput(invoice,false);
  assert.ok(output.innerHTML.includes('no está disponible'));
  assert.ok(output.innerHTML.includes('Guardar sin abrir documento'));
  assert.ok(!output.innerHTML.includes('Imprimir automáticamente'));
  assert.ok(!output.innerHTML.includes('value="Zebra"'));
  context.posTogglePrintOptions();
  assert.equal(nodes.get('cbr-print-options').style.display,'block');
  context.posTogglePrintOptions(false);
  assert.equal(nodes.get('cbr-print-options').style.display,'none');
  for(const [id,value] of [['cbr-print-action','none'],['cbr-printer','Documento'],['cbr-template','termica_80_clasica'],['cbr-print-copies','2']])nodes.set(id,{value});
  context._posCapturePrintOutput(invoice);
  assert.equal(invoice.printAction,'none');
  assert.equal(invoice.printCopies,2);
  const before=printerReads;
  events.get('velo:printers-changed')({detail:{printers:[{name:'Documento'}]}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(printerReads,before+1,'el evento conserva el refresco de opciones');
  assert.ok(nodes.get('cbr-print-summary').innerHTML.includes('Guardar solamente'));
  context.printerMonitorRefresh=async()=>{throw new Error('Sin impresoras');};
  assert.deepEqual(plain(await context._posLoadPrinters()),[]);
  const result={width:side.style.width,stored:[...stored],invoice:plain(invoice),output:output.innerHTML,summary:nodes.get('cbr-print-summary').innerHTML};
  const file=process.env.VELO_POS_BASELINE;
  if(file){
    if(process.env.VELO_CAMPAIGN_RECORD==='1')fs.writeFileSync(file,JSON.stringify(result,null,2));
    else assert.deepEqual(result,JSON.parse(fs.readFileSync(file,'utf8')));
  }
  console.log('✓ POS: ancho/persistencia/puntero/teclado, plantillas, etiquetadoras, salida y evento ejecutados');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
