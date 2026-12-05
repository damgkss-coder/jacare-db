// URLs derived from Telegram metadata, not from model-generated text.
export const CHANNEL=/^[A-Za-z][A-Za-z0-9_]{4,31}$/;
const messageId=/^[1-9][0-9]{0,15}$/;
export function telegramPost(username,id){
  return CHANNEL.test(username||'')&&messageId.test(String(id??''))?'https://t.me/'+username+'/'+id:'';
}
export function forwardedTelegramUrl(message){
  const o=message?.forward_origin;
  if(o?.type==='channel'&&o.chat?.type==='channel')return telegramPost(o.chat.username,o.message_id);
  if(o?.type==='user'&&o.sender_user?.is_bot===true&&CHANNEL.test(o.sender_user.username||''))return 'https://t.me/'+o.sender_user.username;
  return '';
}
// Explicit link entered in offer review. Never call these URLs from the server.
export function telegramLink(url){
  if(!url)return null;
  let u;try{u=new URL(url);}catch{return null;}
  if(u.origin!=='https://t.me'||u.hash||u.username||u.password)return null;
  const [peer,id,...rest]=u.pathname.slice(1).split('/');
  if(!CHANNEL.test(peer)||rest.length||/^(?:login|invoice|addlist|share|proxy|socks|joinchat|contact|giftcode|boost|confirmphone|setlanguage|addstickers|addemoji|bg|nft|auth|stars|passport|resolve|premium_offer)$/i.test(peer))return null;
  if(id&&messageId.test(id)&&!u.search)return {kind:'post',url:u.href};
  if(id!==undefined)return null;
  if(!u.search)return {kind:'profile',url:u.href};
  if(/bot$/i.test(peer)&&/^\?start=[A-Za-z0-9_-]{1,64}$/.test(u.search))return {kind:'product',url:u.href};
  return null;
}
