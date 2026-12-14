import {spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {chromium} from 'playwright';
import {collectTecno} from './collect.mjs';
import {browserSources} from '../../src/browser-collector.mjs';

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

async function main(){
  if(!stdin.isTTY)throw Error('Abrí una terminal local para realizar el inicio de sesión en privado.');
  checkEnvironment();
  const rl=createInterface({input:stdin,output:stdout});
  let browser;
  try{
    if((await rl.question('Usá una cuenta dedicada y autorizada por Tecno. ¿Podés usarla para consultas automatizadas? Escribí SÍ: ')).trim().toLowerCase()!=='sí')return;
    browser=await chromium.launch({headless:false});
    const context=await browser.newContext({acceptDownloads:false});
    const page=await context.newPage();
    await page.goto(catalog,{waitUntil:'domcontentloaded',timeout:20000});
    await rl.question('Iniciá sesión solamente en el sitio oficial de Tecno, sin compartir la clave. Cuando veas el catálogo, volvé a la terminal y pulsá Enter. ');
    if(new URL(page.url()).origin!==origin)throw Error('No se verificó el catálogo en el dominio de Tecno.');
    const state=await context.storageState({indexedDB:true});
    const limited={cookies:state.cookies.filter(c=>c.domain.replace(/^\./,'')===hostname),origins:state.origins.filter(o=>o.origin===origin)};
    await context.close();
    const report=await collectTecno(browser,{storageState:limited});
    if(!report.rows.length)throw Error('El bot no pudo leer fichas con esa sesión. No se guardó nada.');
    console.log('Lectura local confirmada: '+report.rows.length+' fichas. No se enviaron los productos.');
    if((await rl.question('¿Guardar la sesión dedicada en el entorno protegido de GitHub? Escribí SÍ: ')).trim().toLowerCase()!=='sí')return;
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
  const known=['Abrí','Iniciá','El entorno','No se verificó','El bot','La sesión','GitHub no'];
  console.error(known.some(prefix=>msg.startsWith(prefix))?msg:'No se pudo completar la vinculación. Revisá Chromium y la conexión.');
  process.exitCode=1;
});