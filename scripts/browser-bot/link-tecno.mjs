import {spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {chromium} from 'playwright';
import {collectTecno,inspectTecnoCards,TECNO_CARD_SELECTOR,normalizeTecnoTab} from './collect.mjs';
import {browserSources,parseTecnoCard} from '../../src/browser-collector.mjs';

const repository='damgkss-coder/jacare-db';
const environment='jacare-browser-readonly';
const gh=(args,input)=>spawnSync('gh',args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:20000,windowsHide:true,env:{...process.env,GH_HOST:'github.com',GH_PROMPT_DISABLED:'1',GH_DEBUG:''}});
const {origin,catalog}=browserSources.tecno;
const hostname=new URL(origin).hostname;

function checkEnvironment(){
  const endpoint='repos/'+repository+'/environments/'+environment;
  const get=path=>{
    const response=gh(['api','--hostname','github.com',path]);
    if(response.status!==0)throw Error('Iniciá sesión en GitHub CLI y configurá el entorno indicado en BOT-RECOLECTOR.md.');
    return JSON.parse(response.stdout);
  };
  const info=get(endpoint);
  const {branch_policies}=get(endpoint+'/deployment-branch-policies');
  if(!info.deployment_branch_policy?.custom_branch_policies||branch_policies?.length!==1||
    branch_policies[0].name!=='main'||branch_policies[0].type!=='branch')throw Error('El entorno debe permitir únicamente la rama main.');
}

const isYes=s=>/^(si|sí)$/i.test(s.trim().normalize('NFC'));
const failure={
  signed_out:'Tecno volvió a pedir acceso en la prueba del bot.',
  no_cards:'La prueba del bot no mostró fichas después de abrir el catálogo.',
  unreadable_cards:'El bot vio fichas, pero no pudo comprobar precio y disponibilidad.',
  access_denied:'Tecno rechazó o limitó el acceso de la prueba. No se reintentó.',
  navigation:'La prueba no pudo abrir el catálogo.'
};
async function main(){
  if(!stdin.isTTY)throw Error('Abrí una terminal local para realizar el inicio de sesión en privado.');
  checkEnvironment();
  const rl=createInterface({input:stdin,output:stdout});
  let browser;
  try{
    if(!isYes(await rl.question('Usá una cuenta dedicada y autorizada por Tecno. ¿Podés usarla para consultas automatizadas? Escribí SI: '))){console.log('Cancelado: no se guardó nada.');return;}
    browser=await chromium.launch({headless:false});
    const context=await browser.newContext({acceptDownloads:false});
    const page=await context.newPage();
    await page.goto(catalog,{waitUntil:'domcontentloaded',timeout:20000});
    let preview=[];
    for(let attempt=0; attempt<2; attempt++){
      await rl.question('Iniciá sesión en Tecno. Cuando veas fichas con precio y stock, volvé a la terminal y pulsá Enter. ');
      if(!page.isClosed()&&new URL(page.url()).origin===origin){
        try{
          await page.locator(TECNO_CARD_SELECTOR).first().waitFor({state:'visible',timeout:8000});
          preview=await inspectTecnoCards(page);
        }catch{}
      }
      if(preview.length)break;
      console.log('En la ventana original todavía no se detectan fichas. No cierres Tecno.');
    }
    if(!preview.length)throw Error('No se detectaron fichas en la ventana donde iniciaste sesión. No se guardó nada.');
    console.log('Ventana original: '+preview.length+' fichas; '+preview.filter(x=>parseTecnoCard(x)).length+' con datos legibles.');
    const state=await context.storageState({indexedDB:true});
    const limited={cookies:state.cookies.filter(c=>c.domain.replace(/^\./,'')===hostname),origins:state.origins.filter(o=>o.origin===origin)};
    if(!limited.cookies.length&&!limited.origins.length){
      // Only the top-level Tecno tab of this fresh, dedicated login can supply tab-local state.
      const tabState=await page.evaluate(origin=>{
        if(window!==window.top||location.origin!==origin||sessionStorage.length>36)return [];
        return Array.from({length:sessionStorage.length},(_,i)=>{
          const key=sessionStorage.key(i);
          if(!key||/password|passcode|credenciales|passwd|motdepasse|(^|[._-])(?:pin|otp|code_verifier)([._-]|$)/i.test(key))return null;
          return [key,sessionStorage.getItem(key)];
        }).filter(Boolean);
      },origin);
      const tabSession=normalizeTecnoTab(tabState);
      if(!tabSession.length)throw Error('La sesión tampoco está disponible en el almacenamiento de esa pestaña. No se guardó nada.');
      limited.tabSession=tabSession;
      console.log('Sesión de pestaña detectada. Verificando en una ventana nueva sin mostrar valores.');
    }
    const report=await collectTecno(browser,{storageState:limited});
    if(!report.rows.length)throw Error((failure[report.probe]??'El bot no pudo hacer la lectura.')+' No se guardó nada.');
    console.log('Lectura local confirmada: '+report.rows.length+' fichas. No se enviaron los productos.');
    if(!isYes(await rl.question('¿Guardar la sesión dedicada en el entorno protegido de GitHub? Escribí SI: '))){console.log('Cancelado: no se guardó nada.');return;}
    checkEnvironment();
    const body=JSON.stringify(limited);
    if(Buffer.byteLength(body)>48000)throw Error('La sesión supera el límite. No se guardó nada.');
    const saved=gh(['secret','set','TECNO_BROWSER_STATE','--env',environment,'--repo','github.com/'+repository],body);
    if(saved.status!==0)throw Error('GitHub no confirmó el guardado. Revisá los permisos y reintentá.');
    console.log('Sesión guardada en el entorno protegido. No se activó producción.');
  }finally{
    rl.close();
    await browser?.close();
  }
}
main().catch(error=>{
  const msg=String(error?.message??'');
  const known=['Abrí','Iniciá','El entorno','No se verificó','El bot','La sesión','GitHub no','Tecno','La prueba','No se detectaron'];
  console.error(known.some(prefix=>msg.startsWith(prefix))?msg:'No se pudo completar la vinculación. Revisá Chromium y la conexión.');
  process.exitCode=1;
});