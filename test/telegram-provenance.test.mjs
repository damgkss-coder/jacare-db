import test from 'node:test';
import assert from 'node:assert/strict';
import {forwardedTelegramUrl,telegramLink,telegramPost} from '../src/telegram-provenance.mjs';
import {extractChannelOffers,parseChannel} from '../src/importer.mjs';
import {linkView,mergeOfferLinks} from '../src/offer-links.mjs';

test('usa identificador original público y nunca deduce uno privado o el ID de copia',()=>{
  const origin={type:'channel',chat:{type:'channel',username:'DemoCanal'},message_id:725};
  assert.equal(forwardedTelegramUrl({message_id:41,forward_origin:origin}),'https://t.me/DemoCanal/725');
  assert.equal(forwardedTelegramUrl({message_id:41,forward_origin:{...origin,chat:{type:'channel',id:-1001234}}}),'');
  assert.equal(forwardedTelegramUrl({forward_origin:{type:'user',sender_user:{is_bot:true,username:'DemoShopBot'}}}),'https://t.me/DemoShopBot');
  assert.equal(forwardedTelegramUrl({forward_origin:{type:'user',sender_user:{is_bot:false,username:'DemoUser'}}}),'');
  assert.equal(telegramPost('DemoCanal','0'),'');
  const foreign='<div class="tgme_widget_message_wrap"><div data-post="OtraCuenta/7"><div class="tgme_widget_message_text">Oferta disponible</div></div></div>';
  assert.equal(parseChannel(foreign,'DemoCanal')[0].id,null);
});

test('el enlace de una oferta requiere cita literal única en su publicación y no acepta URLs del modelo',async()=>{
  const messages=[{id:'71',text:'Netflix perfil Bs 35'}, {id:'72',text:'Netflix cuenta Bs 120\nAudio un mes 20'}];
  const answer=[
    {product:'Netflix',variant:'Perfil',ref:1,evidencia:'Netflix perfil Bs 35',url:'https://evil.test'},
    {product:'Netflix',variant:'Sin respaldo',ref:2,evidencia:'Netflix perfil Bs 35'},
    {product:'Audio',variant:'Mes',ref:2,evidencia:'Audio un mes 20'},
    {product:'Netflix',variant:'Sin cita',ref:2,url:'https://t.me/FalsoCanal/95'}
  ];
  const fetcher=async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(answer)}]}}]}),{status:200});
  const config={apiKey:'fake',model:'gemini-3-flash'};
  const rows=await extractChannelOffers(config,'DemoCanal',messages,'Prueba',fetcher);
  assert.deepEqual(rows.map(r=>r.url),['https://t.me/DemoCanal/71',undefined,'https://t.me/DemoCanal/72',undefined]);
  const ambiguous=await extractChannelOffers(config,'DemoCanal',[...messages,{id:'73',text:'Netflix perfil Bs 35'}],'Prueba',fetcher);
  assert.equal(ambiguous[0].url,undefined);
});

test('distingue publicación, bot y enlace específico; conserva origen y no lo consulta por HEAD',()=>{
  const post='https://t.me/DemoCanal/725',profile='https://t.me/DemoShopBot',deep=profile+'?start=item_20';
  assert.equal(telegramLink(post).kind,'post');
  assert.equal(telegramLink(profile).kind,'profile');
  assert.equal(telegramLink(deep).kind,'product');
  for(const url of ['https://t.me/invoice','https://t.me/login','https://t.me.evil.test/DemoCanal/725',profile+'?token=abc',deep+'&foo=bar'])
    assert.equal(telegramLink(url),null);
  const existing=mergeOfferLinks({url:post},{purchaseUrl:deep},'https://shop.example/');
  assert.equal(mergeOfferLinks(existing,{url:profile,purchaseUrl:'https://shop.example/p/2'},'https://shop.example/',{imported:true}).url,post);
  assert.equal(mergeOfferLinks(existing,{url:profile,purchaseUrl:'https://shop.example/p/2'},'https://shop.example/',{imported:true}).purchaseUrl,deep);
  const view=linkView(existing,'https://shop.example/');
  assert.equal(view.telegram.url,deep);
  assert.equal(view.sourceUrl,post);
  assert.equal(view.canCheck,false);
  assert.equal(linkView({url:profile}).telegram.kind,'profile');
});
