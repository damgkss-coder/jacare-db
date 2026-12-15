import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {stdin,stdout} from 'node:process';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {browserSources} from '../../src/browser-collector.mjs';
import {readTienda,catalogUrl,allowedRead,provider} from './tiendastream-reader.mjs';

const {origin,catalog}=browserSources[provider];
const endpoint='https://jacare-db.onrender.com/api/internal/tiendastream-local';
async function run(){
  if(process.platform!=='win32'||!stdin.isTTY)throw Error('Abrí PowerShell en Windows para vincular el lector.');
  let hidden=false;
  const output=new Writable({write(chunk,_encoding,done){if(!hidden)stdout.write(chunk);done();}});
  const rl=createInterface({input:stdin,output,terminal:true});
  let browser;
  try{
    stdout.write('Copiá el NUEVO código en Central. No lo pegues en PowerShell: pulsá Enter sin escribir nada. ');
    hidden=true;
    try{await rl.question('');}finally{hidden=false;stdout.write('\n');}
    const bin=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    const code=execFileSync(bin,['-NoProfile','-NonInteractive','-Command',
      "$v=(Get-Clipboard -Raw).Trim(); if($v -cmatch '^jts_[A-Za-z0-9_-]{43}$'){[Console]::Write($v)}"],
      {encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore'],timeout:8000}).trim();
    if(!/^jts_[A-Za-z0-9_-]{43}$/.test(code))throw Error('El portapapeles no contiene un código de Tienda Stream válido.');
    const {chromium}=await import('playwright');
    browser=await chromium.launch({headless:false});
    const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block'});
    const page=await context.newPage();
    await page.goto(catalog,{waitUntil:'domcontentloaded',timeout:20000});
    await rl.question('Iniciá sesión. En la ventana, entrá a Tienda y seleccioná USD (USA). Cuando veas los productos en la primera página, volvé acá y pulsá Enter. ');
    const current=catalogUrl(page.url());
    if(!current||new URL(current).pathname!=='/shop/')throw Error('Abrí la primera página desde el menú Tienda antes de pulsar Enter.');
    // Keep navigation in the original browser, with site assets needed for rendering.
    // There is no request substitution, login automation, cart action, or fallback.
    await context.route('**/*',route=>{
      const r=route.request();
      return allowedRead(r.url(),r.method(),r.resourceType())?route.continue():route.abort();
    });
    rl.close();
    const stop=new AbortController();
    page.once('close',()=>stop.abort());
    for(let first=true;;first=false){
      const batch=await readTienda(page,{reuse:first});
      console.log('Tienda Stream: '+batch.rows.length+' fichas leídas. Enviando a Central…');
      let response;try{response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{authorization:'Bearer '+code,'content-type':'application/json'},body:JSON.stringify(batch)});}catch{throw Error('Central no respondió al enviar las fichas. No se confirmó la recepción.');}
      if(response.status===401)throw Error('El código de Central venció o fue revocado.');
      if(!response.ok)throw Error('Central no aceptó el informe (HTTP '+response.status+'); el lector se detuvo.');
      const receipt=await response.json();
      if(!receipt.ok)throw Error('Central no confirmó el informe.');
      console.log('Central recibió '+receipt.count+' opciones de Tienda Stream.');
      if(process.argv.includes('--once'))return;
      console.log('Próxima lectura: '+new Date(Date.now()+3600000).toLocaleString()+'. Dejá el navegador y PowerShell abiertos.');
      try{await delay(3600000,null,{signal:stop.signal});}catch{if(stop.signal.aborted)return;throw Error('Se interrumpió la espera.');}
    }
  }finally{rl.close();await browser?.close();}
}
run().catch(error=>{
  const text=String(error?.message||'');
  const safe=['Abrí PowerShell','Abrí la primera','Abrí la opción','El portapapeles','No se encontró','Tienda Stream','No se pudo verificar','No se confirmaron','El código','Central','Se interrumpió'];
  console.error(safe.some(prefix=>text.startsWith(prefix))?text:'No se completó la lectura de Tienda Stream; no se reintentó ni se tocaron compras o saldo.');
  process.exitCode=1;
});
