import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {stdin,stdout} from 'node:process';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {askWindowsLinkCode,readWindowsPairingClipboard} from './tecno-code-windows.mjs';
import {browserSources,validateBrowserBatch} from '../../src/browser-collector.mjs';
import {configureTecnoReader,readTecnoPage,TECNO_CARD_SELECTOR} from './collect.mjs';

const HOUR=60*60*1000;
const hourly=process.argv.includes('--hourly');
const interval=hourly?HOUR:24*HOUR;
const quietFolder=()=>join(process.env.LOCALAPPDATA||homedir(),'JacareBot','Tecno');
const single=process.argv.includes('--once');
const fromClipboard=process.argv.includes('--central-portapapeles');
const central=fromClipboard||process.argv.includes('--central');
const receiver='https://jacare-db.onrender.com/api/internal/tecno-local';
const isYes=input=>/^(si|sí)$/i.test(input.trim().normalize('NFC'));

function waitForNextRead(page,ms){
  return new Promise(resolve=>{
    const timer=setTimeout(()=>done(true),ms);
    function closed(){done(false);}
    function done(read){
      clearTimeout(timer);
      page.off('close',closed);
      resolve(read);
    }
    page.once('close',closed);
    if(page.isClosed())done(false);
  });
}

async function saveLocal(report){
  const batch=validateBrowserBatch(report);
  if(!batch.rows.length)throw Error('No se confirmaron fichas nuevas; los informes previos no se tocaron.');
  const folder=quietFolder();
  await mkdir(folder,{recursive:true,mode:0o700});
  const stamp=batch.checkedAt.replace(/[:.]/g,'-');
  const file=join(folder,'tecno-'+stamp+'.json');
  await writeFile(file,JSON.stringify({...batch,source:'tecno',visible:report.visible},null,2),{mode:0o600,flag:'wx'});
  return {file,batch};
}

async function publishLocal(report,code){
  const batch=validateBrowserBatch(report);
  const result=await fetch(receiver,{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),
    headers:{authorization:'Bearer '+code,'content-type':'application/json'},body:JSON.stringify(batch)});
  if(result.status===401)throw Error('El código de Central venció o fue revocado. Vincula el lector otra vez.');
  if(!result.ok)throw Error('Central no aceptó el informe.');
  const receipt=await result.json();
  if(receipt.ok!==true)throw Error('Central no confirmó la recepción.');
  return receipt;
}

async function main(){
  if(!stdin.isTTY)throw Error('Abrí PowerShell para iniciar sesión en privado.');
  let hidden=false,code=null;
  const output=new Writable({write(chunk,_encoding,done){if(!hidden)stdout.write(chunk);done();}});
  const rl=createInterface({input:stdin,output,terminal:!!stdout.isTTY});
  let browser;
  try{
    if(fromClipboard&&process.platform==='win32')stdout.write('Antes de escribir SI, copiá desde Central solo el código de vinculación. No lo pegues en la terminal.\n');
    if(!isYes(await rl.question('¿Usás una cuenta dedicada y Tecno permite la lectura automatizada '+(hourly?'cada hora':'diaria')+'? Escribí SI: ')))return;
    if(central){
      if(fromClipboard){
        if(process.platform!=='win32')throw Error('La opción portapapeles solo está disponible en Windows.');
        code=readWindowsPairingClipboard();
        if(!code)throw Error('El portapapeles no contiene un código válido de Central. Copiá solo el código y volvé a iniciar.');
        stdout.write('Código copiado recibido. Abriendo Tecno…\n');
      }else if(process.platform==='win32'){
        stdout.write('Abriendo la ventana privada para el codigo de Central…\n');
        code=askWindowsLinkCode();
        if(!code){stdout.write('Vinculacion cancelada. No se envio ningun dato.\n');return;}
      }else{
        stdout.write('Pegá el código de vinculación de Central (no se muestra) y pulsá Enter: ');
        hidden=true;
        try{code=(await rl.question('')).trim();}finally{hidden=false;stdout.write('\n');}
        if(!/^jct_[a-zA-Z0-9_-]{43}$/.test(code))throw Error('El código de Central no tiene el formato esperado.');
      }
    }
    browser=await chromium.launch({headless:false});
    const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
    const page=await context.newPage();
    await page.goto(browserSources.tecno.catalog,{waitUntil:'domcontentloaded',timeout:20000});
    await rl.question('Entrá en Tecno. Cuando veas fichas con precio y stock, dejá la pestaña abierta y pulsá Enter acá. ');
    if(new URL(page.url()).origin!==browserSources.tecno.origin)throw Error('No se encontró el catálogo en el sitio de Tecno.');
    try{await page.locator(TECNO_CARD_SELECTOR).first().waitFor({state:'visible',timeout:12000});}
    catch{throw Error('No aparecieron fichas en la pestaña. No se programó ninguna lectura.');}
    await configureTecnoReader(context);
    rl.close();
    for(let initial=true;;initial=false){
      // Reuse this one page. Later runs fetch a fresh catalog instead of re-dating the old DOM.
      const report=await readTecnoPage(page,{navigate:!initial});
      if(!report.rows.length){
        if(code)try{await publishLocal(report,code);}catch{}
        if(report.probe==='access_denied')throw Error('Tecno rechazó la consulta. El bot se detuvo sin reintentar.');
        if(report.status==='needs_access')throw Error('Tecno volvió a pedir inicio de sesión. El bot se detuvo.');
        throw Error('No se pudo verificar el catálogo. El bot se detuvo sin tocar el último informe.');
      }
      const {file,batch}=await saveLocal(report);
      console.log('Lectura '+(batch.status==='partial'?'parcial':'completada')+': '+batch.rows.length+' ofertas. Informe local: '+file);
      if(code){
        try{
          const receipt=await publishLocal(report,code);
          console.log(receipt.duplicate?'Central ya tenía esta lectura.':'Central recibió '+receipt.count+' opciones de Tecno.');
        }catch(error){
          if(String(error?.message).startsWith('El código de Central'))throw error;
          console.log('No se confirmó la entrega a Central. Se conservó el informe local.');
          if(single){process.exitCode=1;return;}
        }
      }
      if(single)return;
      console.log('Próxima lectura: '+new Date(Date.parse(batch.checkedAt)+interval).toLocaleString()+'. Dejá abiertos Tecno y PowerShell; no suspendas el PC.');
      if(!await waitForNextRead(page,Math.max(0,Date.parse(batch.checkedAt)+interval-Date.now())))return;
    }
  }finally{
    rl.close();
    await browser?.close();
  }
}
main().catch(error=>{
  const msg=String(error?.message??'');
  const known=['Abrí PowerShell','No se encontró el catálogo','No aparecieron fichas','No se confirmaron fichas','Tecno rechazó','Tecno volvió','No se pudo verificar','El código de Central','No se pudo abrir la ventana','No se pudo leer el código','El portapapeles no contiene','La opción portapapeles'];
  console.error(known.some(s=>msg.startsWith(s))?msg:'El bot de Tecno se detuvo antes de confirmar la lectura. Revisá que Chromium y Tecno estén disponibles.');
  process.exitCode=1;
});