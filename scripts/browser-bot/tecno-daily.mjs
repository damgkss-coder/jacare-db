import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserSources,validateBrowserBatch} from '../../src/browser-collector.mjs';
import {configureTecnoReader,readTecnoPage,TECNO_CARD_SELECTOR} from './collect.mjs';

const HOUR=60*60*1000;
const hourly=process.argv.includes('--hourly');
const interval=hourly?HOUR:24*HOUR;
const quietFolder=()=>join(process.env.LOCALAPPDATA||homedir(),'JacareBot','Tecno');
const single=process.argv.includes('--once');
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

async function main(){
  if(!stdin.isTTY)throw Error('Abrí PowerShell para iniciar sesión en privado.');
  const rl=createInterface({input:stdin,output:stdout});
  let browser;
  try{
    if(!isYes(await rl.question('¿Usás una cuenta dedicada y Tecno permite la lectura automatizada '+(hourly?'cada hora':'diaria')+'? Escribí SI: ')))return;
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
        if(report.probe==='access_denied')throw Error('Tecno rechazó la consulta. El bot se detuvo sin reintentar.');
        if(report.status==='needs_access')throw Error('Tecno volvió a pedir inicio de sesión. El bot se detuvo.');
        throw Error('No se pudo verificar el catálogo. El bot se detuvo sin tocar el último informe.');
      }
      const {file,batch}=await saveLocal(report);
      console.log('Lectura '+(batch.status==='partial'?'parcial':'completada')+': '+batch.rows.length+' ofertas. Informe local: '+file);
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
  const known=['Abrí PowerShell','No se encontró el catálogo','No aparecieron fichas','No se confirmaron fichas','Tecno rechazó','Tecno volvió','No se pudo verificar'];
  console.error(known.some(s=>msg.startsWith(s))?msg:'El bot de Tecno se detuvo antes de confirmar la lectura. Revisá que Chromium y Tecno estén disponibles.');
  process.exitCode=1;
});