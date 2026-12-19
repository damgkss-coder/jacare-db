import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/gm,'');
const seller='06f564d7-c190-4a6f-bdb8-61ddc885fdab';
async function panel({initialScope='',search='',id='admin'}={}){
  const {window,document}=parseHTML(html),calls=[],saved=new Map();
  if(initialScope)saved.set('jacare.account-session.v1',initialScope);
  Object.defineProperty(window,'location',{value:{search},configurable:true});
  const context=vm.createContext({window,document,console,Intl,Date,URL,AbortSignal,crypto,
    setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,sessionStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)},
    fetch:async (url,opts={})=>{
      calls.push({url,headers:{...opts.headers},method:opts.method});
      if(url==='/api/login')return {ok:true,status:200,json:async()=>({user:{id}})};
      if(url.endsWith('/session-change'))return {ok:false,status:409,json:async()=>({code:'session_changed'})};
      return {ok:false,status:401,json:async()=>({error:'Inicia sesión para continuar.'})};
    }});
  vm.runInContext(source,context);
  await Promise.resolve();
  return {context,document,calls,saved};
}
test('Pestaña nueva de Otra cuenta no reutiliza la sesión mostrada y guarda solo el selector de la cuenta',async()=>{
  const {context,document,calls,saved}=await panel({initialScope:'admin',search:'?otra-cuenta=1',id:seller});
  assert.ok(document.querySelector('#login-form'));assert.equal(calls.length,0);
  await vm.runInContext("api('login',{username:'vendedor',password:'ejemplo-no-real'})",context);
  assert.equal(calls[0].headers['X-Jacare-Session'],'login');
  assert.equal(calls[0].headers['X-Jacare-Actor'],undefined);
  assert.equal(saved.get('jacare.account-session.v1'),seller);
  assert.doesNotMatch(JSON.stringify([...saved]),/ejemplo-no-real/);
  await assert.rejects(vm.runInContext("api('reseller-sales')",context),/Inicia sesión/);
  assert.equal(calls[1].headers['X-Jacare-Session'],seller);
  assert.equal(saved.has('jacare.account-session.v1'),false);
});
test('Vista de administrador anterior protege escritura con actor esperado y abandona la pantalla obsoleta',async()=>{
  const {context,document,calls}=await panel({search:'?otra-cuenta=1'});
  vm.runInContext("state={me:{id:'admin',role:'admin'}}",context);
  await assert.rejects(vm.runInContext("api('session-change',{providerId:'ejemplo'},'PATCH')",context),/La sesión cambió/);
  assert.equal(calls[0].headers['X-Jacare-Actor'],'admin');
  assert.equal(calls[0].headers['X-Jacare-Request'],'1');
  assert.equal(calls[0].method,'PATCH');
  assert.match(document.querySelector('#login-error').textContent,/cuenta correcta/);
});
