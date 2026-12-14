import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {browserSources} from '../../src/browser-collector.mjs';
import {readTienda,catalogUrl,provider} from './tiendastream-reader.mjs';

const {origin,catalog}=browserSources[provider];
const endpoint='https://jacare-db.onrender.com/api/internal/tiendastream-local';
async function run(){
  if(process.platform!=='win32'||!stdin.isTTY)throw Error('Abrí PowerShell en Windows para vincular el lector.');
  const rl=createInterface({input:stdin,output:stdout});
  let browser;
  try{
    await rl.question('Copiá el código de Tienda Stream desde Jacare Central. No lo pegues aquí. Pulsá Enter cuando esté copiado. ');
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
    await rl.question('Iniciá sesión en el sitio oficial. Cuando veas el catálogo, volvés acá y pulsás Enter. ');
    if(new URL(page.url()).origin!==origin)throw Error('No se encontró una sesión en Tienda Stream.');
    // After manual sign-in, allow only catalog GET navigations. Block forms, cart requests,
    // redirects to other sites, analytics, and requests to account and wallet pages.
    await context.route('**/*',async route=>{
      const r=route.request();
      if(r.method()!=='GET'||r.resourceType()!=='document'||!catalogUrl(r.url()))return route.abort();
      try{
        const result=await route.fetch({maxRedirects:0,maxRetries:0,timeout:15000});
        if(result.status()>=300&&result.status()<400)return route.abort();
        await route.fulfill({response:result});
      }catch{await route.abort().catch(()=>{});}
    });
    rl.close();
    const stop=new AbortController();
    page.once('close',()=>stop.abort());
    for(;;){
      const batch=await readTienda(page);
      const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{authorization:'Bearer '+code,'content-type':'application/json'},body:JSON.stringify(batch)});
      if(response.status===401)throw Error('El código de Central venció o fue revocado.');
      if(!response.ok)throw Error('Central no aceptó el informe; el lector se detuvo.');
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
  const safe=['Abrí PowerShell','El portapapeles','No se encontró','Tienda Stream','No se pudo verificar','No se confirmaron','El código','Central','Se interrumpió'];
  console.error(safe.some(prefix=>text.startsWith(prefix))?text:'No se completó la lectura de Tienda Stream; no se reintentó ni se tocaron compras o saldo.');
  process.exitCode=1;
});
