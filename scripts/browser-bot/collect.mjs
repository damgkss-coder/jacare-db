import {readFile} from 'node:fs/promises';
import {browserSources,parseTecnoCard,parseAflixaCard,parsePremiumLatamCard,parseCuentasBoVariant,parseKousCard,parse1BoliviasPlan,parseLionVariant,BROWSER_COLLECTOR_AUDIENCE} from '../../src/browser-collector.mjs';

export const TECNO_CARD_SELECTOR='div.sc-jDfxep';
export async function inspectTecnoCards(page){
  return page.locator(TECNO_CARD_SELECTOR).evaluateAll(items=>items.map(card=>({
    title:[...card.querySelectorAll('img')].map(img=>img.alt).find(Boolean),text:card.innerText
  })));
}
export function normalizeTecnoTab(entries){
  if(!Array.isArray(entries)||entries.length>36)return [];
  const eligible=entries.filter(pair=>Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&
    /^[\w.:@/-]{1,180}$/.test(pair[0])&&!/password|passcode|credenciales|passwd|motdepasse|(^|[._-])(?:pin|otp|code_verifier)([._-]|$)/i.test(pair[0])&&
    typeof pair[1]==='string'&&pair[1].length>0&&pair[1].length<=18000);
  if(JSON.stringify(eligible).length>30000)return [];
  return eligible;
}
export async function collectTecno(browser,{storageState}={}){
  const source=browserSources.tecno;
  const {tabSession,...browserState}=storageState??{};
  const context=await browser.newContext({...(storageState?{storageState:browserState}:{}),serviceWorkers:'block',acceptDownloads:false});
  const entries=normalizeTecnoTab(tabSession);
  if(entries.length){
    await context.addInitScript(({origin,entries})=>{
      if(window!==window.top||location.origin!==origin)return;
      for(const [key,value] of entries)if(sessionStorage.getItem(key)===null)sessionStorage.setItem(key,value);
    },{origin:source.origin,entries});
  }
  await configureTecnoReader(context);
  try{
    return await readTecnoPage(await context.newPage(),{navigate:true});
  }finally{
    await context.close();
  }
}

export async function configureTecnoReader(context){
  const source=browserSources.tecno;
  // With the manual login completed, all subsequent traffic is read-only.
  await context.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url());
    if(req.method()!=='GET'||(req.isNavigationRequest()&&u.origin!==source.origin)||['image','media','font'].includes(req.resourceType()))return route.abort();
    return route.continue();
  });
}

export async function readTecnoPage(page,{navigate=false}={}){
  const source=browserSources.tecno;
  let status='read_error', rows=[], skipped=0, probe='navigation', visible=0;
  try{
    const response=navigate?await page.goto(source.catalog,{waitUntil:'domcontentloaded',timeout:18000}):null;
    if([403,429].includes(response?.status())){probe='access_denied';throw Error('Acceso rechazado');}
    if((navigate&&!response?.ok())||new URL(page.url()).origin!==source.origin)throw Error('No disponible');
    const cards=page.locator(TECNO_CARD_SELECTOR);
    probe='no_cards';
    try{await cards.first().waitFor({state:'visible',timeout:15000});}catch{
      if(await page.getByRole('textbox',{name:/correo|usuario/i}).first().isVisible()||/login|sign.?in/.test(new URL(page.url()).pathname)||
        await page.getByText(/ingresa tus credenciales|iniciar sesión/i).first().isVisible()){status='needs_access';probe='signed_out';}
      throw Error('Sin fichas visibles');
    }
    probe='unreadable_cards';
    const visited=new Set();
    for(let i=0;i<8;i++){
      const pageCards=await inspectTecnoCards(page);
      visible+=pageCards.length;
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
    if(rows.length)probe='read';
  }catch{if(rows.length)status='partial';}
  return {source:'tecno',checkedAt:new Date().toISOString(),status,rows:rows.slice(0,250),probe,visible};
}

async function collectPublicCards(browser,sourceId,readRows){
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
        const found=await readRows(page,await heading.innerText());
        if(found.length)rows.push(...found);else failures++;
      }catch{failures++;}
    }
  }finally{await context.close();}
  return {source:sourceId,checkedAt:new Date().toISOString(),status:rows.length?'partial':'read_error',rows:rows.slice(0,250)};
}
const readTextRows=parse=>async(page,title)=>[parse({title,text:await page.locator('body').innerText({timeout:3500})})].filter(Boolean);
export const collectAflixa=browser=>collectPublicCards(browser,'aflixa',readTextRows(parseAflixaCard));
export const collectPremiumLatam=browser=>collectPublicCards(browser,'premiumlatam',readTextRows(parsePremiumLatamCard));
export const collectCuentasBo=browser=>collectPublicCards(browser,'cuentasbo',async(page,title)=>{
  const form=page.locator('form.variations_form');
  if(await form.count()!==1)return [];
  const rows=await form.evaluate(el=>{
    const raw=el.getAttribute('data-product_variations');
    if(!raw||raw.length>250000)return [];
    let variants;
    try{variants=JSON.parse(raw);}catch{return [];}
    if(!Array.isArray(variants)||variants.length>40)return [];
    const selects=['attribute_pa_duracion','attribute_pa_dispositivos'].map(name=>el.querySelector('select[name="'+name+'"]'));
    if(selects.some(s=>!s))return [];
    return variants.flatMap(v=>{
      if(v?.variation_is_visible!==true||v?.variation_is_active!==true||!v.attributes||
         Object.keys(v.attributes).length!==2||!v.price_html?.includes('Bs.'))return [];
      const labels=selects.map(s=>[...s.options].find(o=>o.value&&o.value===v.attributes[s.name])?.text.trim());
      if(labels.some(x=>!x))return [];
      return [{labels,price:v.display_price,inStock:v.is_in_stock}];
    });
  });
  return rows.map(row=>parseCuentasBoVariant({title,...row})).filter(Boolean);
});
export async function collectKous(browser){
  const source=browserSources.kous,context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
  const rows=[];let probe='navigation',visible=0;
  try{
    await context.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      const axios=req.resourceType()==='script'&&u.href==='https://cdn.jsdelivr.net/npm/axios/dist/axios.min.js';
      if(req.method()!=='GET'||(u.origin!==source.origin&&!axios)||['image','media','font'].includes(req.resourceType()))return route.abort();
      return route.continue();
    });
    const page=await context.newPage();
    const response=await page.goto(source.catalog,{waitUntil:'domcontentloaded',timeout:18000});
    if(response?.ok()&&page.url()===source.catalog){
      const cards=page.locator('.product-card:visible');
      probe='no_cards';
      await cards.first().waitFor({state:'visible',timeout:14000});
      visible=await cards.count();probe='unreadable_cards';
      const parsed=(await cards.evaluateAll(els=>els.slice(0,80).map(card=>({
        title:card.querySelector('h3')?.innerText,text:card.innerText,
        prices:[...card.querySelectorAll('span.grad-text')].filter(e=>e.getClientRects().length).map(e=>e.innerText)
      })))).map(parseKousCard).filter(Boolean);
      rows.push(...parsed);if(rows.length)probe='read';
    }else if([403,429].includes(response?.status()))probe='access_denied';
  }catch{/* No retry or estimate from carts, login pages, or blocking responses. */}
  finally{await context.close();}
  return {source:'kous',checkedAt:new Date().toISOString(),status:rows.length?'partial':'read_error',rows,probe,visible};
}
async function collectListing(browser,id,selector,max,read){
  const source=browserSources[id],context=await browser.newContext({javaScriptEnabled:false,serviceWorkers:'block',acceptDownloads:false});
  let rows=[],probe='navigation',visible=0;
  try{
    await context.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(req.method()!=='GET'||u.origin!==source.origin||!req.isNavigationRequest())return route.abort();
      return route.continue();
    });
    const page=await context.newPage();
    const response=await page.goto(source.catalog,{waitUntil:'domcontentloaded',timeout:19000});
    if(response?.ok()&&page.url()===source.catalog){
      const list=page.locator(selector);
      visible=await list.count();probe=visible?'unreadable_cards':'no_cards';
      if(visible<=max)rows=await read(list);
      if(rows.length)probe='read';
    }else if(response)probe='http_'+response.status();
  }catch{/* Fail closed when the published listing is unavailable. */}
  finally{await context.close();}
  return {source:id,checkedAt:new Date().toISOString(),status:rows.length?'partial':'read_error',rows:rows.slice(0,250),probe,visible};
}

export const collect1Bolivias=browser=>collectListing(browser,'bolivias1','#planes .platform-column .compact-plan',30,async list=>{
  const raw=await list.evaluateAll(cards=>cards.map(card=>({
    platform:card.closest('.platform-column')?.querySelector('h3')?.textContent,
    level:card.querySelector('h4')?.textContent,displayPrice:card.querySelector('.compact-price-row strong')?.textContent,
    billing:card.querySelector('.compact-price-col > span')?.textContent,
    screens:card.querySelector('.device-toggle-btn.active span')?.textContent,
    capacity:card.querySelector('.capacity-note')?.textContent,
    soldOut:card.classList.contains('is-sold-out')
  })));
  return raw.map(parse1BoliviasPlan).filter(Boolean);
});

export const collectLion=browser=>collectListing(browser,'lion','.js-item-product[data-product-type="list"]',30,async list=>{
  const raw=await list.evaluateAll(cards=>cards.flatMap(card=>{
    const title=card.querySelector('.js-item-name')?.textContent.trim();
    const data=card.getAttribute('data-variants');
    if(!title||!data||data.length>100000)return [];
    try{const variants=JSON.parse(data);return Array.isArray(variants)&&variants.length<=40?variants.map(v=>({title,row:{
      id:v.id,is_visible:v.is_visible,available:v.available,contact:v.contact,stock:v.stock,
      price_short:v.price_short,price_number:v.price_number,option0:v.option0,option1:v.option1,option2:v.option2
    }})):[];}catch{return [];}
  }));
  return raw.map(parseLionVariant).filter(Boolean);
});

async function ship(payload){
  const oidc=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  oidc.searchParams.set('audience',BROWSER_COLLECTOR_AUDIENCE);
  const tokenRes=await fetch(oidc,{headers:{authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!tokenRes.ok)throw Error('No se obtuvo autorización de ejecución.');
  const {value}=await tokenRes.json();
  const {probe,visible,...report}=payload;
  const result=await fetch(BROWSER_COLLECTOR_AUDIENCE,{method:'POST',headers:{authorization:'Bearer '+value,'content-type':'application/json'},body:JSON.stringify(report),redirect:'error',signal:AbortSignal.timeout(70000)});
  if(!result.ok)throw Error('Jacare no aceptó el lote: '+result.status);
}
async function main(){
  const source=process.env.JACARE_BROWSER_SOURCE||'tecno';
  if(!Object.hasOwn(browserSources,source)||process.env['JACARE_WEB_'+source.toUpperCase()]!=='true')throw Error('Proveedor no habilitado para el bot.');
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
  try{
    const storageState=process.env.TECNO_BROWSER_STATE_FILE?JSON.parse(await readFile(process.env.TECNO_BROWSER_STATE_FILE,'utf8')):undefined;
    const report=source==='aflixa'?await collectAflixa(browser):source==='premiumlatam'?await collectPremiumLatam(browser):source==='cuentasbo'?await collectCuentasBo(browser):source==='kous'?await collectKous(browser):source==='bolivias1'?await collect1Bolivias(browser):source==='lion'?await collectLion(browser):await collectTecno(browser,{storageState});
    if(process.argv.includes('--submit'))await ship(report);
    console.log(JSON.stringify({source:report.source,status:report.status,rows:report.rows.length,...(['tecno','kous','bolivias1','lion'].includes(source)?{probe:report.probe,visible:report.visible}:{})}));
    if(!report.rows.length&&!(report.status==='needs_access'&&process.argv.includes('--expect-login')&&!process.argv.includes('--submit')))process.exitCode=1;
  }finally{await browser.close();}
}
if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('El recolector no pudo iniciar o enviar el lote.');process.exitCode=1;});
