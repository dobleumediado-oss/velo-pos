'use strict';
// Documento sintético: sin abrir la BD, contactar feeds ni enviar a impresoras.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
if(!process.env.VELO_RUNNER_PROFILE)process.env.VELO_RUNNER_PROFILE=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'velo-runner-')),'electron-user-data');
require('./runner-electron-profile.cjs')();
const {app,BrowserWindow,screen}=require('electron');
// Estabiliza el render sintético en runners sin aceleración gráfica garantizada.
app.commandLine.appendSwitch('disable-gpu');
const {buildPdfOptions,validatePdfBuffer}=require('../src/main/pdf-document');
const {renderThermalBitmap,escposRaster,printableWidthMm}=require('../lib/print-engines');
let failed=false;
app.whenReady().then(async()=>{
 // Mantener una ventana durante toda la prueba evita la salida del default-app entre documentos.
 const anchor=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 assert.ok(!anchor.isDestroyed());
 const observations={versions:process.versions,platform:process.platform,arch:process.arch,displayScale:screen.getPrimaryDisplay().scaleFactor,pdf:[],thermal:[]};
 for(const paper of ['A4','58mm auto','80mm auto']){
  const html=`<!doctype html><meta charset="utf-8"><style>@page{size:${paper};margin:0}body{margin:0;color:black;background:white;font:14px sans-serif}</style><body>Documento sintético Ñ Á RD$118.00</body>`;
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  try{
   await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
   assert.equal(await win.webContents.executeJavaScript('typeof require'),'undefined');
   const pdf=await win.webContents.printToPDF(buildPdfOptions(html,{contentHeightPx:160}).options);
   validatePdfBuffer(pdf);
   const box=pdf.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
   assert.ok(box,'Dimensiones PDF presentes');
   const width=Number(box[1]),expected=paper==='A4'?210:parseInt(paper,10);
   assert.ok(Math.abs(width/72*25.4-expected)<1,'Ancho físico PDF estable');
   observations.pdf.push({paper,widthPoints:width,heightPoints:Number(box[2]),bytes:pdf.length});
  }finally{win.destroy();}
 }
 for(const paper of [58,80])for(const dpi of [203,300]){
  const html=`<!doctype html><style>body{margin:0;background:white;color:black;font:14px monospace}</style><body><div style="height:40px;width:80px;background:black"></div>PRUEBA Ñ Á 118.00</body>`;
  const bitmap=await renderThermalBitmap(html,{paper,dpi});
  const width=Math.round(printableWidthMm(paper)*dpi/25.4/8)*8;
  assert.equal(bitmap.width,width);assert.equal(bitmap.data.length,width/8*bitmap.height);assert.ok(bitmap.height>10&&bitmap.height<500);assert.ok(bitmap.data.some(x=>x!==0));
  assert.ok(escposRaster(bitmap).length>bitmap.data.length);
  observations.thermal.push({paper,dpi,width,height:bitmap.height,blackBytes:bitmap.data.filter(x=>x!==0).length});
 }
 const {autoUpdater}=require('electron-updater');
 assert.equal(typeof autoUpdater.checkForUpdates,'function');assert.equal(typeof autoUpdater.quitAndInstall,'function');
 observations.updater='API cargada; sin contactar feed ni instalar';
 console.log(JSON.stringify(observations));
 console.log('PASS C5 runtime: renderer aislado, PDF A4/58/80, raster térmico 203/300 DPI y carga updater; sin impresión física');
}).catch(error=>{console.error(error);failed=true;}).finally(()=>app.exit(failed?1:0));
