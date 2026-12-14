import {createHash} from 'node:crypto';
import {telegramPost} from './telegram-provenance.mjs';

export function telegramRestockSource(chatId,providerId) {
  if(!/^-100[0-9]{6,15}$/.test(chatId||'')||!providerId)return null;
  return {chatId,providerId};
}

function one(lines,re) {
  const matches=lines.flatMap(line=>{const m=line.match(re);return m?[m]:[];});
  return matches.length===1?matches[0]:null;
}
const clean=s=>String(s||'').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();

export function parseRestock(text) {
  if(typeof text!=='string'||text.length>4096)return null;
  const lines=text.normalize('NFKC').split(/\r?\n/).map(s=>s.trim());
  // The prefixed stock alert is a distinct template. A bare dollar sign is not a currency code.
  if(lines.some(line=>/^(?:📢\s*)?STOCK UPDATE$/iu.test(line))){
    const field=(key,pattern)=>{
      const candidates=lines.map(line=>line.replace(/^[💎➕📦💵]\s*/u,'')).filter(line=>key.test(line));
      return candidates.length===1?candidates[0].match(pattern):null;
    };
    const product=field(/^Product\s*:/iu,/^Product\s*:\s*(.{3,150})$/iu)?.[1]?.trim();
    const added=field(/^Added\s*:/iu,/^Added\s*:\s*([1-9][0-9]{0,5})$/iu);
    const stock=field(/^Current stock\s*:/iu,/^Current stock\s*:\s*(0|[1-9][0-9]{0,5})$/iu);
    const quoted=field(/^Price\s*:/iu,/^Price\s*:\s*(USD|USDT|BOB|Bs\.?|\$)\s*([0-9]{1,6}(?:[.,][0-9]{1,4})?)$/iu);
    if(!product||!added||!stock||!quoted||Number(quoted[2].replace(',','.'))<=0)return null;
    const currency=quoted[1]==='$'?null:/^bs\.?$/iu.test(quoted[1])?'BOB':quoted[1].toUpperCase();
    return {product,price:quoted[2].replace(',','.'),currency,unitsAdded:Number(added[1]),announcedStock:Number(stock[1])};
  }
  // Accept one explicit product, currency and replenishment quantity. Never treat remaining stock or sales as additions.
  const product=one(lines,/^(?:producto|product)\s*:\s*([^\r\n]{3,150})$/iu)?.[1]?.trim();
  const price=one(lines,/^(?:precio|price)\s*:\s*(USD|USDT|BOB|Bs\.?)\s*([0-9]{1,6}(?:[.,][0-9]{1,4})?)$/iu);
  const units=one(lines,/^(?:se\s+)?(?:agregaron|se añadieron|añadieron|agregamos|added|reposición\s*:)\s*([1-9][0-9]{0,5})\s*(?:ítems|items|unidades|units)(?:\s+(?:al|en)\s+stock)?\.?$/iu);
  if(!product||!price||!units||Number(price[2].replace(',','.'))<=0)return null;
  return {product,price:price[2].replace(',','.'),currency:/^bs\.?$/i.test(price[1])?'BOB':price[1].toUpperCase(),unitsAdded:Number(units[1])};
}

export async function receiveTelegramRestock(store,source,message,now=Date.now()){
  if(!source||message?.chat?.type!=='channel'||String(message.chat.id)!==source.chatId||
    !Number.isSafeInteger(message.message_id)||message.message_id<1||!Number.isSafeInteger(message.date)||
    message.date*1000<now-48*3600_000||message.date*1000>now+5*60_000)return;
  const notice=parseRestock(message.text||message.caption);
  if(!notice)return;
  const hash=createHash('sha256').update(source.chatId+':'+message.message_id).digest('hex');
  const url=telegramPost(message.chat.username,message.message_id);
  await store.change('telegram:restock',null,s=>{
    const provider=s.providers.find(p=>p.id===source.providerId&&!p.archived);
    if(!provider||s.settings?.telegramRestockSeen?.[hash])return {duplicate:true};
    const offers=(s.offers||[]).filter(o=>{
      if(o.providerId!==provider.id||o.archived)return false;
      const unit=({dias:'días',meses:'meses',anos:'años'})[o.unit]||o.unit;
      const duration=o.duration&&unit?(o.duration==1?({días:'día',meses:'mes',años:'año'})[unit]||unit:unit):'';
      const exact=[o.product,o.variant,o.duration&&duration?o.duration+' '+duration:''].filter(Boolean).join(' ');
      return clean(exact)===clean(notice.product);
    });
    const settings=s.settings||(s.settings={});
    const seen=settings.telegramRestockSeen||{};
    settings.telegramRestockSeen=Object.fromEntries(Object.entries(seen).filter(([,t])=>t>now-49*3600_000).slice(-4999));
    settings.telegramRestockSeen[hash]=now;
    s.inbox=s.inbox||[];
    s.inbox.unshift({id:'tg-restock-'+hash,receivedAt:new Date(now).toISOString(),source:'telegram',
      title:'Reposición · '+provider.name,url,text:notice.product,status:'observado',candidates:[],providerId:provider.id,
      restock:{...notice,postedAt:new Date(message.date*1000).toISOString(),offerId:offers.length===1?offers[0].id:null}});
    if(s.inbox.length>30)s.inbox.length=30;
  });
}
