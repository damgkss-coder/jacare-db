import test from 'node:test';
import assert from 'node:assert/strict';
import {createHQ} from '../src/hq.mjs';
const facts={providers:1,rows:1,fresh:1,available:1,latest:'2026-12-14T00:00:00Z',matching:[{product:'Netflix test',provider:'Proveedor de prueba',price:'20',currency:'BOB',stock:3,fresh:true}]};
function setup(askAI=async()=>{throw Error('AI not configured');}){
 const state={};const store={read:async()=>structuredClone(state),change:async(a,r,fn)=>fn(state)};
 return createHQ(store,{snapshot:async()=>facts,askAI});
}
test('team handoffs finish with real structured rule input and persistent results',async()=>{
 const hq=setup();await hq.command({action:'create',title:'Netflix',agent:'Equipo'});for(let i=0;i<5;i++)await hq.tick();
 const j=(await hq.read()).jobs[0];assert.equal(j.status,'done');assert.deepEqual(j.results.map(x=>x.agent),['Atlas','Maya','Jack','Sentinel','Tuki']);assert.match(j.results[0].text,/20 BOB/);
});
test('approval gate prevents any execution until authorized',async()=>{
 const hq=setup();const {id}=await hq.command({action:'create',title:'Netflix',agent:'Atlas',approval:true});await hq.tick();assert.equal((await hq.read()).jobs[0].status,'wait');await hq.command({action:'approve',id});await hq.tick();assert.equal((await hq.read()).jobs[0].status,'done');
});
test('AI failures are visible and require manual retry',async()=>{
 const hq=setup();const {id}=await hq.command({action:'create',title:'Netflix',agent:'Atlas',mode:'ai'});await hq.tick();assert.equal((await hq.read()).jobs[0].status,'error');assert.match((await hq.read()).jobs[0].error,/not configured/);await hq.command({action:'retry',id});assert.equal((await hq.read()).jobs[0].status,'pending');
});
test('denied work never runs',async()=>{
 const hq=setup();const {id}=await hq.command({action:'create',title:'Netflix',agent:'Atlas',approval:true});await hq.command({action:'deny',id});await hq.tick();assert.equal((await hq.read()).jobs[0].status,'denied');
});

test('agent memory is saved separately and restored from store on subsequent tasks',async()=>{
 const state={};const store={read:async()=>structuredClone(state),change:async(a,r,fn)=>fn(state)};
 let received;const hq=createHQ(store,{snapshot:async()=>facts,askAI:async(a,t,f,p,m)=>{received=m;return 'Gemini result';}});
 await hq.command({action:'create',title:'Netflix',agent:'Atlas'});await hq.tick();
 const restarted=createHQ(store,{snapshot:async()=>facts,askAI:async(a,t,f,p,m)=>{received=m;return 'Gemini result';}});
 await restarted.command({action:'create',title:'Netflix',agent:'Atlas',mode:'ai'});await restarted.tick();
 assert.equal(received.count,1);const m=(await restarted.read()).memory.Atlas;assert.equal(m.count,2);assert.match(m.lastText,/Gemini result/);
});

test('Tuki receives the task, delegates relevant agents and returns the final report',async()=>{
 const hq=setup();await hq.command({action:'create',title:'Comparar stock y rentabilidad de Netflix',agent:'TukiAuto',target:'auto'});
 let j=(await hq.read()).jobs[0];assert.deepEqual(j.steps,['Tuki','Atlas','Maya','Tuki']);for(let i=0;i<4;i++)await hq.tick();
 j=(await hq.read()).jobs[0];assert.equal(j.status,'done');assert.match(j.results[0].text,/Delego a Atlas, Maya/);assert.equal(j.results.at(-1).agent,'Tuki');
});
test('explicit specialist selection still routes through Tuki',async()=>{
 const hq=setup();await hq.command({action:'create',title:'Revisar campaña',agent:'TukiAuto',target:'Vega'});
 assert.deepEqual((await hq.read()).jobs[0].steps,['Tuki','Vega','Tuki']);
});

test('remote notification is sent once and decision persists',async()=>{
 const state={};let notices=0;const store={read:async()=>structuredClone(state),change:async(a,r,fn)=>fn(state)};
 const hq=createHQ(store,{snapshot:async()=>facts,notifyApproval:async()=>{notices++}});
 const {id}=await hq.command({action:'create',title:'Comprar Netflix',agent:'Atlas'});await hq.tick();await hq.tick();assert.equal(notices,1);assert.equal((await hq.read()).jobs[0].status,'wait');
 await hq.command({action:'approve',id,via:'telegram'});await assert.rejects(hq.command({action:'approve',id,via:'telegram'}));await hq.tick();const j=(await hq.read()).jobs[0];assert.equal(j.status,'done');assert.equal(j.decision.via,'telegram');
});
test('auto engine failure uses transparent rules fallback',async()=>{
 const state={};const store={read:async()=>structuredClone(state),change:async(a,r,fn)=>fn(state)};
 const hq=createHQ(store,{snapshot:async()=>facts,chooseEngine:()=> 'ai',askAI:async()=>{throw Error('quota');}});
 await hq.command({action:'create',title:'Netflix',agent:'Atlas',mode:'auto'});await hq.tick();const j=(await hq.read()).jobs[0];assert.equal(j.status,'done');assert.match(j.results[0].text,/Motor no disponible/);assert.match(j.results[0].source,/Reglas/);
});

test('Telegram messages deduplicate and return reports once',async()=>{
 const state={};let reports=0;const store={read:async()=>structuredClone(state),change:async(a,r,fn)=>fn(state)};
 const hq=createHQ(store,{snapshot:async()=>facts,notifyResult:async()=>{reports++;}});
 await hq.command({action:'telegramSettings',enabled:true});
 const b={action:'create',title:'Netflix',agent:'TukiAuto',mode:'rules',origin:'telegram',messageId:'123'};
 await hq.command(b);assert.equal((await hq.command(b)).duplicate,true);
 for(let i=0;i<5;i++)await hq.tick();assert.equal((await hq.read()).jobs.length,1);assert.equal(reports,1);
});
test('Telegram voice requires opt-in and transcription confirmation',async()=>{
 const state={};const store={read:async()=>structuredClone(state),change:async(a,r,fn)=>fn(state)};
 const hq=createHQ(store,{snapshot:async()=>facts,transcribeVoice:async()=> 'Revisar stock Netflix'});
 const b={action:'voice',fileId:'abc_123',messageId:'124'};
 await assert.rejects(hq.command(b));await hq.command({action:'telegramSettings',enabled:true,voice:true});
 await hq.command(b);await hq.tick();let j=(await hq.read()).jobs[0];
 assert.equal(j.status,'wait');assert.equal(j.title,'Revisar stock Netflix');assert.equal(j.voiceFileId,undefined);assert.equal(j.results.length,0);
 await hq.command({action:'approve',id:j.id,via:'telegram'});await hq.tick();assert.equal((await hq.read()).jobs[0].results.length,1);
});
