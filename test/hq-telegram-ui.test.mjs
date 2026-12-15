import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboard,jobCard} from '../src/hq-telegram-ui.mjs';
const origin='https://example.com';
const job={id:'01234567-1234-1234-1234-123456789012',title:'Revisar <b>Netflix</b>',status:'wait',steps:['Tuki','Atlas'],index:0,results:[]};
test('menu includes requested sections without separate audio or AI buttons',()=>{
 const m=dashboard('home',{jobs:[job]},origin);
 const text=m.reply_markup.inline_keyboard.flat().map(x=>x.text).join(' ');
 for(const label of ['Hablar con Tuki','Mis agentes','Operaciones','Finanzas','Proveedores','Autorizaciones','Informes','Configuración'])assert.ok(text.includes(label));
 assert.ok(!text.includes('Enviar audio')&&!text.includes('Inteligencias'));
});
test('job card escapes text and offers bounded callbacks',()=>{
 const card=jobCard(job,origin);assert.match(card.text,/&lt;b&gt;Netflix&lt;\/b&gt;/);
 assert.ok(card.reply_markup.inline_keyboard.flat().some(x=>x.callback_data==='hq:a:'+job.id));
 for(const b of card.reply_markup.inline_keyboard.flat())if(b.callback_data)assert.ok(Buffer.byteLength(b.callback_data)<=64);
});
test('finance does not fabricate unavailable data',()=>{
 assert.match(dashboard('finance',{jobs:[]},origin).text,/no disponibles/);
 const m=dashboard('finance',{jobs:[]},origin,{finance:{incomeUSDT:'42',costUSDT:'20',feesUSDT:'1',profitUSDT:'21',saleCount:3}});
 assert.match(m.text,/42,00/);
});
test('pagination and agent status use persisted jobs',()=>{
 const m=dashboard('agents',{jobs:[job]},origin);assert.match(m.text,/Por autorizar/);
 assert.match(dashboard('ops:1',{jobs:Array.from({length:6},()=>job)},origin).text,/Página 2/);
});