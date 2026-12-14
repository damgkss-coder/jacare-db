import test from 'node:test';
import assert from 'node:assert/strict';
import {readTecnoPage} from '../scripts/browser-bot/collect.mjs';

function visibleCatalog({status=200}={}){
  const calls=[];
  const title='Perfil Ejemplo';
  const cards={
    first:()=>({waitFor:async()=>{calls.push('visible');}}),
    evaluateAll:async()=>[{title,text:[title,'🟢 14 uds','Autoentrega','Proveedor test','$ 1.65'].join('\n')}],
  };
  return {calls,page:{
    url:()=> 'https://tecnoplataformas.com/home',
    goto:async(url)=>{calls.push('open:same-page:'+url);return {ok:()=>status===200,status:()=>status};},
    locator:()=>cards,
    getByRole:()=>({count:async()=>1,isEnabled:async()=>false}),
  }};
}
test('daily reader starts in the manually signed-in page without navigating',async()=>{
  const {page,calls}=visibleCatalog();
  const result=await readTecnoPage(page);
  assert.deepEqual(calls,['visible']);
  assert.equal(result.rows[0].stock,14);
  assert.equal(result.status,'success');
});
test('daily reader opens a fresh catalog in the same tab and does not read stale cards on refusal',async()=>{
  const clean=visibleCatalog();
  assert.equal((await readTecnoPage(clean.page,{navigate:true})).rows.length,1);
  assert.deepEqual(clean.calls,['open:same-page:https://tecnoplataformas.com/home','visible']);
  const denied=visibleCatalog({status:429});
  const result=await readTecnoPage(denied.page,{navigate:true});
  assert.equal(result.rows.length,0);
  assert.equal(result.probe,'access_denied');
  assert.equal(denied.calls.length,1);
});
