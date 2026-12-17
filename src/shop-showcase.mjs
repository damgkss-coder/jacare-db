// Editorial allowlist, not a dump of distributor copy. Only canonical labels and
// bounded, interpreted plan attributes leave the server; no costs, links, IDs or notes.
import { retailPlans, retailServiceIds } from './shop-sale-prices.mjs';
export const zones=[
 ['video','Streaming','Cine, series y TV','01'],
 ['music','Música y audio','Tu sonido, a otro nivel','02'],
 ['ai','Inteligencia artificial','Crea, escribe y automatiza','03'],
 ['gaming','Gaming y recargas','Juegos, saldo y membresías','04'],
 ['creative','Diseño y edición','Da forma a tus ideas','05'],
 ['software','Software y productividad','Equipa tu espacio de trabajo','06'],
 ['learn','Educación y lectura','Aprende a tu ritmo','07'],
 ['security','Seguridad y VPN','Protege tu conexión','08'],
 ['social','Redes y comunicación','Conecta y colabora','09'],
 ['bundles','Combos','Varios servicios en un plan','10'],
 ['sports','Deportes','Canales, ligas y competencias','11'],
 ['wellness','Bienestar','Sueño, audios y actividad','12'],
].map(([id,name,tag,code])=>({id,name,tag,code}));
const brands={
 video:[
 ['netflix','Netflix','netflix','red','N'],['disney','Disney+','disney(?: plus|\\+)?','blue','D+'],
 ['max','HBO Max','hbo(?: max|\\+)?|(?:^|^plan )max(?= |$)','purple','MAX'],
 ['prime','Prime Video','(?:amazon )?prime videos?|amazon prime','blue','PV'],
 ['crunchyroll','Crunchyroll','crunchyroll','orange','CR'],['apple-tv','Apple TV+','apple tv(?: plus|\\+)?','silver','TV+'],
 ['paramount','Paramount+','paramount(?: plus|\\+)?','blue','P+'],['peacock','Peacock','peacock','silver','PK'],
 ['vix','ViX','vix','orange','VX'],['directv','DIRECTV GO','directv|direc tv|dgo','blue','DTV'],
 ['universal','Universal+','universal(?: plus|\\+)?','purple','U+'],['rakuten-viki','Rakuten Viki','(?:rakuten )?viki|viki rakuten','blue','V'],
 ['shahid','Shahid','shahid','green','SH'],['sonyliv','SonyLIV','sony ?liv','purple','SL'],
 ['zee5','ZEE5','zee ?5','purple','Z5'],['tele-latino','Tele Latino','tele ?latino','orange','TL'],
 ['flujo-tv','Flujo TV','flujo(?: tv)?','blue','F'],['oleada-tv','Oleada TV','oleada(?: tv)?','blue','O'],
 ['stella-tv','Stella TV','stella(?: tv)?','purple','ST'],['max-player','Max Player','max player','blue','MP'],
 ['iptv','IPTV','iptv','blue','IP'],['movistar','Movistar','movistar','blue','M'],
 ['nba','NBA League Pass','nba league pass','orange','NBA'],['mlb','MLB.TV','mlb(?:\\.tv| tv)?','red','MLB'],
 ['hulu','Hulu','hulu','green','H'],['espn','ESPN+','espn(?: plus|\\+)?','red','E+']
 ],
 music:[
 ['spotify','Spotify','spotify','green','S'],['apple-music','Apple Music','apple music','red','AM'],
 ['deezer','Deezer','deezer|dezzer','purple','DZ'],['tidal','TIDAL','tidal','silver','TD'],
 ['pocket-fm','Pocket FM','pocket ?fm','orange','PF'],['storytel','Storytel','storytel','orange','ST'],
 ['yt-music','YouTube Music','you ?tube music','red','YM']
 ],
 ai:[
 ['chatgpt','ChatGPT','chat ?gpt|chat ?gtp','green','GPT'],['gemini','Gemini','gemini','blue','G'],
 ['claude','Claude','claude','orange','C'],['grok','Grok','(?:super ?)?grok|super grock','silver','GX'],
 ['perplexity','Perplexity','perplexity','green','PX'],['copilot','Microsoft Copilot','(?:microsoft )?copilot','purple','CP'],
 ['cursor','Cursor','cursor','silver','CU'],['suno','Suno','suno','orange','SU'],['elevenlabs','ElevenLabs','eleven ?labs','silver','11'],
 ['elevenreader','ElevenReader','elevenreader','silver','ER'],['runway','Runway','runway','green','RW'],
 ['lovable','Lovable','lovable','purple','LV'],['replit','Replit','replit','orange','RE'],
 ['manus','Manus','manus','silver','MN'],['kling','Kling AI','kling','blue','KL'],
 ['heygen','HeyGen','heygen','purple','HG'],['leonardo','Leonardo AI','leonardo','purple','LA'],
 ['higgsfield','Higgsfield','higgsfield','purple','HF'],['gamma','Gamma','gamma','purple','GA'],
 ['veo','Veo','veo','blue','VE'],['bolt','Bolt.new','bolt(?:\\.new)?','blue','BT'],
 ['granola','Granola','granola','green','GR'],['pangram','Pangram','pangram','blue','PG'],
 ['chatprd','ChatPRD','chatprd','purple','PD'],['wispr','Wispr Flow','wispr flow|wisper flow','orange','WF'],
 ['magic-patterns','Magic Patterns','magic patterns','purple','MP'],['kimi','Kimi','kimi','silver','KI']
 ],
 gaming:[
 ['roblox','Roblox','roblox|robux','silver','RX'],['steam','Steam','steam','blue','ST'],
 ['free-fire','Free Fire','free fire','orange','FF'],['valorant','Valorant','valorant','red','VAL'],
 ['xbox','Xbox','xbox|game pass','green','XB'],['playstation','PlayStation','playstation|psn','blue','PS'],
 ['fortnite','Fortnite','fortnite|v[ -]?bucks','purple','FN'],['pubg','PUBG Mobile','pubg(?: mobile)?','orange','PM'],
 ['mobile-legends','Mobile Legends','mobile legends|mlbb','blue','ML'],['gta','Grand Theft Auto','gta|grand theft auto','green','GTA'],
 ['epic','Epic Games','epic games','silver','EP'],['nintendo','Nintendo','nintendo|eshop','red','NT']
 ],
 creative:[
 ['canva','Canva','canva','purple','CV'],['capcut','CapCut','capcut|cap cut','silver','CC'],
 ['adobe','Adobe','adobe','red','AD'],['figma','Figma','figma','orange','FG'],
 ['autodesk','Autodesk','autodesk|autocad','green','AU'],['coreldraw','CorelDRAW','corel ?draw','green','CD'],
 ['alight','Alight Motion','alight motion','green','AM'],['photoroom','Photoroom','photoroom','purple','PR'],
 ['picsart','Picsart','picsart','purple','PA'],['filmora','Wondershare Filmora','(?:wondershare )?filmora','green','FL'],
 ['meitu','Meitu','meitu','purple','MT'],['wink','Wink','wink','purple','WK'],
 ['framer','Framer','framer','blue','FR'],['mobbin','Mobbin','mobbin','silver','MB']
 ],
 software:[
 ['office','Microsoft 365 / Office','(?:microsoft )?(?:office|365)|microsoft family','red','365'],
 ['windows','Windows','windows','blue','W'],['notion','Notion','notion','silver','N'],
 ['miro','Miro','miro','orange','MI'],['grammarly','Grammarly','grammarly','green','GR'],
 ['ilovepdf','iLovePDF','i ?love ?pdf','red','PDF'],['airtable','Airtable','airtable','orange','AT'],
 ['google-one','Google One','google (?:one|storage)','blue','G1'],['linear','Linear','linear','purple','LN'],
 ['intercom','Intercom','intercom','blue','IC'],['jetbrains','JetBrains','jetbrains','purple','JB'],
 ['zoom','Zoom','zoom','blue','Z'],['tradingview','TradingView','trading ?view','blue','TV'],
 ['posthog','PostHog','posthog','orange','PH'],['resend','Resend','resend','silver','RE'],
 ['jam','Jam','jam','purple','JM'],['customer-io','Customer.io','customer\\.io','green','CI'],
 ['warp','Warp','warp build','purple','WP']
 ],
 learn:[
 ['duolingo','Duolingo','duolingo','green','DU'],['coursera','Coursera','coursera','blue','CO'],
 ['edx','edX','edx','purple','EX'],['udemy','Udemy','udemy','purple','U'],
 ['skillshare','Skillshare','skillshare','green','SK'],['kahoot','Kahoot!','kahoot','purple','KH'],
 ['quizlet','Quizlet','quizlet','blue','Q'],['scribd','Scribd','scribd','green','SC'],
 ['speechify','Speechify','speechify','blue','SP'],['readwise','Readwise','readwise','orange','R']
 ],
 security:[
 ['nord','NordVPN','nord ?vpn','blue','NV'],['surfshark','Surfshark','surf ?shark','green','SS'],
 ['express','ExpressVPN','express ?vpn','red','EV'],['proton','Proton','proton(?: vpn| unlimited)?','purple','PT'],
 ['hma','HMA VPN','hma','purple','HM'],['eset','ESET','eset','green','ES'],
 ['mcafee','McAfee','mcafee','red','MC'],['avira','Avira','avira','red','AV']
 ],
 social:[
 ['youtube','YouTube Premium','you ?tube(?: premium)?','red','YT'],['discord','Discord Nitro','discord|nitro discord','purple','DN'],
 ['telegram','Telegram Premium','telegram premium|telegram stars','blue','TG'],
 ['linkedin','LinkedIn','linked(?:in|ln)','blue','IN'],['vidiq','vidIQ','vidiq','green','IQ']
 ]
};
const additional={
 video:[['dramabox','DramaBox','drama ?box','purple','DB'],['xuper','Xuper TV','xuper ?tv','blue','X'],['ibo','IBO Player','ibo ?player','blue','IB'],['mubi','MUBI','mubi','blue','MU'],['plex','Plex','plex','orange','PX'],['clarovideo','Claro Video','claro video','red','CV']],
 sports:[['dazn','DAZN','dazn','silver','DZ'],['f1tv','F1 TV','f1 ?tv','red','F1']],
 wellness:[['calm','Calm','calm','blue','C'],['hallow','Hallow','hallow','purple','H'],['dailies','Dailies','dailies','orange','D'],['strava','Strava','strava','orange','ST']],
 music:[['brainfm','Brain.fm','brain[ .]?fm','purple','BF']],
 ai:[['jenny','Jenni AI','jenn[yi] ai','purple','JA'],['beautiful','Beautiful.ai','beautiful[ .]ai','purple','BA'],['arize','Arize','arize','orange','AR'],['muse','Muse AI','muse ai','purple','M']],
 gaming:[['clash-of-clans','Clash of Clans','clash of clans','orange','COC'],['clash-royale','Clash Royale','clash royale','blue','CR'],['brawl-stars','Brawl Stars','brawl stars','purple','BS']],
 creative:[['supercut','Supercut','supercut','purple','SC']],
 software:[['n8n','n8n','n8n','orange','n8n'],['nitro-pdf','Nitro PDF','nitro pdf','orange','NP'],['s10','S10 Presupuestos','s10 presupuestos','blue','S10']],
};
const sports=new Set(['directv','espn','nba','mlb']);
const registry=zones.flatMap(({id:zone})=>[...(brands[zone]||[]),...(additional[zone]||[])].map(([id,name,aliases,tone,mark])=>({
 id,name,zone:sports.has(id)?'sports':zone,tone,mark,pattern:new RegExp('(?:^|[^a-z0-9])(?:'+aliases+')(?=$|[^a-z0-9])','g'),
})));
const fold=value=>String(value??'').slice(0,300).normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase();
const excluded=/\b(?:cookies?|sessions?|otp|sms|bypass|adult|pornhub|onlyfans?|pre[ -]?made|ready[ -]?made|crack(?:ed)?|spam|olen|crack|cvv|card needed|stolen|rented number|lifetime method|autopay|groups? telegram|admin panel|panel (?:nuevo|admin|autodesk|canva)|proxy|gopay|upi|vcc|api tokens?|api keys?|api credits?|shared cookie|activation method|cracking|rent otp|config apk|vietnamese trial|telegram acc|clone facebook|business manager|test product|gmail|hotmail|outlook mail|free trial|sell groups)\b/;
function identify(text) {
 const hits=registry.flatMap(b=>[...text.matchAll(b.pattern)].map(m=>({b,start:m.index,end:m.index+m[0].length})));
 // A long alias wins at the same position (e.g. YouTube Music vs YouTube).
 hits.sort((a,b)=>a.start-b.start||b.end-a.end);
 const positions=[];
 for(const h of hits) if(!positions.some(other=>h.start<other.end&&h.end>other.start))positions.push(h);
 const unique=[...new Map(positions.map(({b})=>[b.id,b])).values()];
 if(unique.length===1)return unique[0];
 if(unique.length>1&&unique.every(b=>['video','music','sports'].includes(b.zone))&&/\b(?:combo|paquete|pack)\b/.test(text)){
   const list=unique.slice().sort((a,b)=>a.id.localeCompare(b.id));
   return {id:'combo-'+list.map(x=>x.id).join('-'),name:list.map(x=>x.name).join(' + '),mark:'＋',tone:'purple',zone:'bundles'};
 }
 return null;
}
const accountTypes=[
 ['Perfil',/\b(perfil(?:es)?|profiles?|slot)\b/],
 ['Cuenta completa',/\b(?:cuenta (?:completa|privada)|(?:complete|full|private) account|(?:cuenta )?completa)\b/],
 ['Cuenta individual',/\b(?:individual|personal account|cuenta personal)\b/],
 ['Plan familiar',/\b(?:familiar|family)\b/],
 ['Invitación',/\b(?:invitacion|invitation|invite|seat)\b/],
 ['Licencia',/\b(?:licencia|license|activation key|retail key|key)\b/],
 ['Tarjeta digital',/\b(?:gift ?cards?|tarjeta (?:regalo|digital)|redeem code)\b/],
 ['Recarga',/\b(?:recarga|top[ -]?up|saldo|robux|v[ -]?bucks|credits|creditos)\b/],
 ['Activación en tu correo',/\b(?:activacion (?:en|con|sobre) (?:tu|su|tus|sus) (?:propio )?(?:correo|email|cuenta)|(?:correo|email) (?:propio|personal)|(?:your|own|personal) (?:own )?(?:e-?mail|account) (?:activation|upgrade)|activation (?:on|to|with) (?:your|own|personal) (?:own )?(?:e-?mail|account)|use your own (?:e-?mail|account))\b/]
];
const tiers=[['Premium',/\bpremium\b/],['Plus',/\bplus\b/],['Pro',/\bpro\b/],['Ultra',/\bultra\b/],['Estándar',/\b(?:estandar|standard|standar)\b/],['Básico',/\b(?:basic(?:o)?)\b/],['Go',/\bchat\s?gpt\s+go\b/],['Platino',/\bplatino\b/],['Mega Fan',/\bmega fan\b/],['Fan',/\b(?:crunchyroll fan|plan fan)\b/],['Duo',/\bduo\b/],['Educación',/\b(?:edu|education|educacion)\b/],['Empresarial',/\b(?:business|empresarial)\b/],['Equipos',/\b(?:team|teams|equipos)\b/]];
const positive=(v,max)=>/^\d{1,4}$/.test(String(v??''))&&Number(v)>0&&Number(v)<=max?Number(v):null;
const accessDuration=/(\b\d{1,4})\s*(meses|mes|months?|mos?|mo|dias?|days?|d|anos?|years?|yrs?|y|m)(?=$|[^a-z0-9])/g;
const warrantyTime=/\b\d{1,4}\s*(?:dias?|days?|d|hours?|hrs?|horas?|h|mes(?:es)?|months?|mos?|mo|anos?|years?|yrs?|y|m)\s*(?:(?:full|de)\s+)?(?:warranty|garantia)\b|\b(?:warranty|garantia)\s*(?:de\s+)?[:=-]?\s*\d{1,4}\s*(?:dias?|days?|d|hours?|hrs?|horas?|h|mes(?:es)?|months?|mos?|mo|anos?|years?|yrs?|y|m)\b/g;
function duration(raw, label){
 let unit=raw.unit==='dias'?'d':raw.unit==='meses'?'m':null;
 let value=unit&&positive(raw.duration,unit==='d'?3650:120);
 if(value)return [value,unit];
 const s=(fold(raw.durationText)||label).replace(warrantyTime,' ');
 if(/\b(?:de por vida|lifetime)\b/.test(s))return [null,'life'];
 if(/\b\d+\s*[-–]\s*\d+\s*(?:d(?:ays?|ias?)?|m(?:o(?:nths?)?|es(?:es)?)?|y(?:ears?)?|anos?)\b/.test(s))return [null,null];
 const matches=[...s.matchAll(accessDuration)].map(([,n,u])=>{
   const year=/^(?:y|ano)/.test(u), days=/^d/.test(u);
   return [positive(Number(n)*(year?12:1),days?3650:120),days?'d':'m'];
 }).filter(([n])=>n);
 const options=[...new Set(matches.map(x=>x.join('-')))];
 return options.length===1?matches[0]:[null,null];
}
function ternary(negative,affirmative,label){
 if(negative.test(label))return affirmative.test(label.replace(negative,''))?'unknown':'no';
 return affirmative.test(label)?'yes':'unknown';
}
function warranty(label){
 if(/\b(?:sin garantia|no warranty|without warranty|no guarantee)\b/.test(label))
   return /\b(?:sin garantia|no warranty|without warranty|no guarantee)\b\s+(?:y|or|o)\b/.test(label)?'unknown':'no';
 return /\b(?:con garantia|garantia (?:total|completa)|full warra?n(?:t)?ty|full warranty|with warranty|\d+\s*(?:dias?|days?|d|h|hours?|mes(?:es)?|months?)\s*(?:de\s+)?(?:garantia|warranty)|(?:warranty|garantia)\s*[:=-]?\s*(?:de\s+)?\d+)\b/.test(label)?'yes':'unknown';
}
const activationOnly=/\b(?:(?:garantia|warranty) (?:de |solo |only |for )?(?:activacion|activation|login)|(?:solo|only|unicamente) (?:garantia (?:de )?)?(?:activacion|activation)|(?:activacion|activation) (?:only|solamente|unicamente))\b/;
const fullTerm=/\b(?:full[ -]?(?:term|period|time) warra?n?ty|full warranty|garantia (?:total|completa|full|durante todo|por todo)|warranty (?:for|during|over) (?:the )?(?:whole|full|entire))\b/;
const deviceCount=text=>{const m=fold(text).match(/\b(\d{1,2})\s*(?:dispositivos?|devices?|pantallas?|screens?)\b/);return m&&Number(m[1])>0?Number(m[1]):null;};
function plan(raw){
 const title=fold(raw.product), rawVariant=fold(raw.variant), label=(/^\s*(?:(?:canboso )?id\s+|por confirmar)/.test(rawVariant)||rawVariant===title?'':rawVariant)+' '+title;
 const matches=accountTypes.filter(([,p])=>p.test(label));
 const rowType=matches.length===1?matches[0][0]:'Por especificar';
 const [value,unit]=duration(raw,label);
 const scope=fold(raw.guarantee)+' '+label,declared=(/^(?:\d{1,4}\s*(?:dias?|days?|hours?|horas?|mes(?:es)?|months?)|total|completa)$/.test(fold(raw.guarantee).trim())?'yes':warranty(fold(raw.guarantee)+' '+label)),guaranteed=declared==='unknown'&&activationOnly.test(scope)?'yes':declared;
 const coverage=guaranteed==='yes'?(activationOnly.test(scope)?'activation':fullTerm.test(scope)?'full':null):null,devices=deviceCount(label);
 return {type:rowType,tier:tiers.find(([,p])=>p.test(label))?.[0]||null,value,unit,
  warranty:guaranteed,
  renewal:ternary(/\b(?:no renovable|non[ -]?renew(?:able|al)?|not renewable|sin renovacion)\b/g,/\b(?:renovable|renewable|se puede renovar)\b/,label),
  ...(coverage?{coverage}:{}),...(devices?{devices}:{})
 };
}
const supplement=['dramabox','xuper','ibo','clarovideo','dazn','f1tv','calm','hallow','dailies','strava','nitro-pdf','s10','n8n'];
const apkCard={
 id:'android-video-apps',name:'APK de video para Android',mark:'APK',zone:'software',tone:'silver',
 note:'Aplicación de terceros, no es una cuenta de Netflix ni una app oficial. Origen, permisos y disponibilidad por verificar. No hay descarga ni compra en esta vitrina.',
};
const noSupplierPlans=new Set(['netflix','flujo-tv']);
const referencePlan=(type,value,unit)=>({type,tier:null,value,unit,warranty:'unknown',renewal:'unknown'});
const pendingShortNetflix=[referencePlan('Perfil',15,'d'),referencePlan('Modalidad por confirmar',7,'d')];
const period=p=>p.value===30&&p.unit==='d'?'1m':p.value==null?(p.unit||''):`${p.value}${p.unit}`;
const samePlan=(a,b)=>a.type===b.type&&a.tier===b.tier&&period(a)===period(b);
// Only an explicitly published, uniquely matching retail listing can establish stock.
// Specialty plans require the exact editorial modality in the published listing.
function ownStockPlan(id, listing){
 const parsed=plan({product:listing.name,variant:listing.variant,durationText:listing.durationText});
 const modality=fold(listing.variant).replace(/\s+/g,' ');
 if(id==='flujo-tv'&&modality==='acceso para 3 dispositivos')return {...parsed,type:'Acceso para 3 dispositivos',tier:null};
 if(id==='directv'){
  if(modality==='perfil liga 1 max no exclusivo')return {...parsed,type:'Perfil',tier:'Liga 1 Max no exclusivo'};
  if(modality==='perfil liga 1 max exclusivo')return {...parsed,type:'Perfil',tier:'Liga 1 Max exclusivo'};
 }
 return parsed;
}
function stockFor(id, retail, listings){
 if(id==='android-video-apps'||!retail.value||!retail.priceBob)return {};
 const matches=listings.filter(l=>{
  if(l.currency!=='BOB'||Number(l.price)!==retail.priceBob||identify(fold(l.service||l.name))?.id!==id)return false;
  const projected=ownStockPlan(id,l);
  return samePlan(retail,projected);
 });
 if(matches.length!==1)return {};
 const l=matches[0];
 if(l.availability==='available'&&l.mode==='stock')return {availability:'available',delivery:'manual',units:Number.isInteger(l.units)&&l.units>0?Math.min(l.units,20):1};
 if(l.availability==='unavailable')return {availability:'unavailable'};
 return {};
}
export function shopShowcase({offers,providers,listings}={}, {showRetail=true,stockListings=[]}={}){
 const active=new Set((providers||[]).filter(x=>x&&!x.archived).map(x=>x.id));
 const found=new Map();
 const byListing=new Map((listings||[]).filter(x=>x?.offerId).map(x=>[x.offerId,x]));
 for(const o of offers||[]){
  if(!o||o.archived||!active.has(o.providerId))continue;
  const l=byListing.get(o.id);
  const text=fold(o.product)+' '+fold(l?.service&&l.service!==o.product?l.service:'');
  const v=fold(o.variant);
  if(/https?:|www\.|\bapk\b/.test(text)||excluded.test(text)||(!/^\s*(?:canboso )?id\s+/.test(v)&&(/\bapk\b/.test(v)||excluded.test(v))))continue;
  const brand=identify(text);if(!brand)continue;
  // Merge only structured editorial fields, never pass through supplier or listing text.
  const p=plan({...o,variant:l?.variant||o.variant,guarantee:l?.guarantee||o.guarantee,durationText:l?.durationText});
  if(!found.has(brand.id)){
   const {pattern,...card}=brand;
   found.set(brand.id,{...card,plans:new Map()});
  }
  found.get(brand.id).plans.set(JSON.stringify(p),p);
 }
 if(showRetail){
  for(const id of [...retailServiceIds,...supplement]){
   if(found.has(id))continue;
   const source=id===apkCard.id?apkCard:registry.find(x=>x.id===id);
   if(source){const {pattern,...card}=source;found.set(id,{...card,plans:new Map()});}
  }
 }
 const rank=Object.fromEntries(accountTypes.map(([v],i)=>[v,i]));
 const services=[...found.values()].map(c=>{
  const prices=showRetail?retailPlans(c.id).map(p=>({...p,...(deviceCount(p.type)?{devices:deviceCount(p.type)}:{}),...stockFor(c.id,p,stockListings)})):[];
  const references=showRetail&&noSupplierPlans.has(c.id)?[]:[...c.plans.values()].filter(p=>!prices.some(s=>samePlan(p,s))).sort((a,b)=>
  (rank[a.type]??999)-(rank[b.type]??999)||
  (a.value==null?Infinity:a.value*(a.unit==='m'?30:1))-(b.value==null?Infinity:b.value*(b.unit==='m'?30:1))||
  (a.tier||'').localeCompare(b.tier||'','es'));
  const pending=showRetail&&c.id==='netflix'?pendingShortNetflix:[];
  const plans=[...prices,...pending,...references].slice(0,160);
  return {...c,plans:plans.length?plans:[referencePlan('Acceso',null,null)]};
 })
 .sort((a,b)=>zones.findIndex(z=>z.id===a.zone)-zones.findIndex(z=>z.id===b.zone)||a.name.localeCompare(b.name,'es'));
 return {mode:'showcase',zones:zones.filter(z=>services.some(s=>s.zone===z.id)),services};
}

// Identifica una variante sin exponer nada interno: servicio + tipo + plan + periodo.
export const variantKey=(serviceId,p)=>[serviceId,p.type,p.tier||'',p.value??'',p.unit||''].join('|');
// Revisa en el servidor el precio y el stock propio de cada línea del carrito. No crea pedidos ni cobra.
export function quoteLines(catalog, lines){
  const out=[];let total=0,allOk=true;
  for(const raw of Array.isArray(lines)?lines.slice(0,20):[]){
    const service=catalog.services.find(s=>s.id===raw?.id);
    const plan=service?.plans.find(p=>variantKey(service.id,p)===variantKey(service.id,{type:raw.type,tier:raw.tier||'',value:raw.value??'',unit:raw.unit||''}));
    const qty=Number.isInteger(raw?.qty)&&raw.qty>0&&raw.qty<=20?raw.qty:null;
    const priced=typeof plan?.priceBob==='number'&&plan.priceBob>0;
    const maxQty=plan?.availability==='available'?(plan.units||1):0;
    const reason=!plan?'not_found':!priced?'no_price':plan.availability!=='available'?'not_available':!qty?'bad_quantity':qty>maxQty?'quantity_exceeds_stock':null;
    if(reason)allOk=false;else total+=Math.round(plan.priceBob*100)*qty;
    out.push({id:raw?.id??null,type:raw?.type??null,tier:raw?.tier||null,value:raw?.value??null,unit:raw?.unit||null,qty,ok:!reason,...(reason?{reason}:{}),...(priced?{priceBob:plan.priceBob}:{}),maxQty});
  }
  return {ok:allOk&&out.length>0,lines:out,totalBob:total/100};
}

// Banner editable (public/shop/promo.json): texto corto y, como máximo, un enlace interno o a Telegram/WhatsApp.
export function sanitizePromo(x){
  const text=typeof x?.text==='string'?x.text.trim().slice(0,140):'',label=typeof x?.label==='string'?x.label.trim().slice(0,30):'';
  const href=typeof x?.href==='string'&&/^(?:#[a-z0-9-]{1,40}|https:\/\/(?:t\.me|wa\.me)\/[A-Za-z0-9_\/+?=&.-]{1,80})$/.test(x.href)?x.href:'';
  return x?.active===true&&text?{text,...(label&&href?{label,href}:{})}:null;
}
