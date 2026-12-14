import {readFile} from 'node:fs/promises';
import {browserSources,parseTecnoCard,parseAflixaCard,parsePremiumLatamCard,BROWSER_COLLECTOR_AUDIENCE} from '../../src/browser-collector.mjs';

export async function collectTecno(browser,{storageState}={}){
  const source=browserSources.tecno;
  const context=await browser.newContext({...(storageState?{storageState}:{}),serviceWorkers:'block',acceptDownloads:false});
  // This worker only reads. It does not submit logins, purchases, cart or balance actions.
  await context.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url());
    if(req.method()!=='GET'||(req.isNavigationRequest()&&u.origin!==source.origin)||['image','media','font'].includes(req.resourceType()))return route.abort();
    return route.continue();
  });
  const page=await context.newPage();
  let status='read_error', rows=[], skipped=0;
  try{
    const response=await page.goto(source.catalog,{waitUntil:'domcontentloaded',timeout:18000});
    if(!response?.ok()||new URL(page.url()).origin!==source.origin)throw Error('No disponible');
    const cards=page.locator('div.sc-jDfxep');
    try{await cards.first().waitFor({state:'visible',timeout:15000});}catch{
      if(await page.getByRole('textbox',{name:/correo|usuario/i}).count()||/login|sign.?in/.test(new URL(page.url()).pathname)||
        await page.getByText(/ingresa tus credenciales|iniciar sesión/i).first().isVisible())status='needs_access';
      throw Error('Sin fichas visibles');
    }
    const visited=new Set();
    for(let i=0;i<8;i++){
      const pageCards=await cards.evaluateAll(items=>items.map(card=>({
        title:[...card.querySelectorAll('img')].map(img=>img.alt).find(Boolean),text:card.innerText
      })));
      const key=JSON.stringify(pageCards);
      if(!pageCards.length||visited.has(key)){skipped++;break;}
      visited.add(key);
      const parsed=pageCards.map(parseTecnoCard);
      skipped+=parsed.filter(x=>!x).length;
      rows.push(...parsed.filter(Boolean));
      const next=page.getByRole('button',{name:'Sig.',exact:true});
      if(await next.count()!==1){skipped++;break;}
      if(!await next.isEnabled())break;
      if(i===7||rows.length>=230){skipped++;break;}
      await next.click({timeout:4000});
      await page.waitForFunction(({selector,key})=>{
        const found=[...document.querySelectorAll(selector)].map(card=>({
          title:[...card.querySelectorAll('img')].map(i=>i.alt).find(Boolean),text:card.innerText
        }));
        return found.length>0&&JSON.stringify(found)!==key;
      },{selector:'div.sc-jDfxep',key},{timeout:6000});
    }
    status=rows.length?(skipped?'partial':'success'):'read_error';
  }catch{if(rows.length)status='partial';}
  finally{await context.close();}
  return {source:'tecno',checkedAt:new Date().toISOString(),status,rows:rows.slice(0,250)};
}

async function collectPublicCards(browser,sourceId,parse){
  const source=browserSources[sourceId], context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
  await context.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url());
    if(req.method()!=='GET'||(req.isNavigationRequest()&&u.origin!==source.origin)||['image','media','font'].includes(req.resourceType()))return route.abort();
    return route.continue();
  });
  const rows=[];let failures=0;
  try{
    const page=await context.newPage();
    for(const path of source.pages){
      try{
        const response=await page.goto(source.origin+path,{waitUntil:'domcontentloaded',timeout:10000});
        if(response?.status()===403||response?.status()===429){failures++;break;}
        if(!response?.ok()||new URL(page.url()).origin!==source.origin||new URL(page.url()).pathname!==path)throw Error('Ficha no disponible');
        const heading=page.getByRole('heading',{level:1});
        if(await heading.count()!==1)throw Error('Ficha no disponible');
        const pageText=await page.locator('body').innerText({timeout:3500});
        const row=parse({title:await heading.innerText(),text:pageText});
        if(row)rows.push(row);else failures++;
      }catch{failures++;}
    }
  }finally{await context.close();}
  return {source:sourceId,checkedAt:new Date().toISOString(),status:rows.length?'partial':'read_error',rows};
}
export const collectAflixa=browser=>collectPublicCards(browser,'aflixa',parseAflixaCard);
export const collectPremiumLatam=browser=>collectPublicCards(browser,'premiumlatam',parsePremiumLatamCard);
async function ship(payload){
  const oidc=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  oidc.searchParams.set('audience',BROWSER_COLLECTOR_AUDIENCE);
  const tokenRes=await fetch(oidc,{headers:{authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!tokenRes.ok)throw Error('No se obtuvo autorización de ejecución.');
  const {value}=await tokenRes.json();
  const result=await fetch(BROWSER_COLLECTOR_AUDIENCE,{method:'POST',headers:{authorization:'Bearer '+value,'content-type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(70000)});
  if(!result.ok)throw Error('Jacare no aceptó el lote: '+result.status);
}
async function main(){
  const source=process.env.JACARE_BROWSER_SOURCE||'tecno';
  if(!Object.hasOwn(browserSources,source)||process.env['JACARE_WEB_'+source.toUpperCase()]!=='true')throw Error('Proveedor no habilitado para el bot.');
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
  try{
    const storageState=process.env.TECNO_BROWSER_STATE_FILE?JSON.parse(await readFile(process.env.TECNO_BROWSER_STATE_FILE,'utf8')):undefined;
    const report=source==='aflixa'?await collectAflixa(browser):source==='premiumlatam'?await collectPremiumLatam(browser):await collectTecno(browser,{storageState});
    if(process.argv.includes('--submit'))await ship(report);
    console.log(JSON.stringify({source:report.source,status:report.status,rows:report.rows.length}));
    if(!report.rows.length&&!(report.status==='needs_access'&&process.argv.includes('--expect-login')&&!process.argv.includes('--submit')))process.exitCode=1;
  }finally{await browser.close();}
}
if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('El recolector no pudo iniciar o enviar el lote.');process.exitCode=1;});
