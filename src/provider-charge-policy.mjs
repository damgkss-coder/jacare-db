// Reglas de pago aprobadas para las recargas de Jacaré; no son precios ni saldos del distribuidor.
const prepaid=(key,aliases,stableIds=[])=>({key,mode:'prepaid',currency:'USDT',aliases,stableIds});
const policies=[
  prepaid('discountzar',['DiscountZAR','Discount Star','Discount Stream / DiscountZAR'],['discount','discountzar']),
  prepaid('tecno',['Tecno','TecnoStream','Tecno Streaming','Streaming Tecno','TecnoPlataformas'],['tecno']),
  prepaid('optimus-prime',['Optimus Prime','Optimus Prime Shop','OptimusPrimeShop_bot']),
  prepaid('tod-gifts',['TOD GIFTS','TOD GIFT STORE','TOD GIFTS bot','Todo Gifs','Todgifts_bot']),
  prepaid('mega-stream',['Mega Stream','Mega Stream RD','StreamSupplyRD_bot']),
  prepaid('luffy',['Luffy','Lufi','Luffy Store','Luffy Stores','LuffyStores_bot']),
  prepaid('dodi',['Dodi','Dodi Store','DodiStore_bot']),
  prepaid('sonicapp',['SonicApp']),
  prepaid('sky-streaming',['Sky Streaming','SkyStream']),
  {key:'cygnus-stream',mode:'prepaid',currency:'PEN',aliases:['CygnusStream','Cygnus Stream','Cygnus Streaming'],stableIds:['cygnus-stream','cygnusstream','cygnus']},
  {key:'1bolivias',mode:'direct',currency:'BOB',aliases:['1Bolivias'],stableIds:['1bolivias','bolivias1']},
  {key:'streaming-club',mode:'direct',currency:'BOB',aliases:['Streaming Club','The Streaming Club'],stableIds:[]},
];
const normalize=value=>String(value??'').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'');
const indexed=policies.map(p=>({...p,names:new Set(p.aliases.map(normalize)),ids:new Set(p.stableIds.map(normalize))}));
const candidates=p=>{
  const name=normalize(p?.name),id=normalize(p?.id);
  // Formas distintas y parecidas no justifican asociar cuentas ni saldos.
  if([name,id].some(value=>/^(sonicacube|tivestreaming|lofi|loffy)/.test(value)||value==='ogt'))return [];
  return indexed.filter(rule=>rule.names.has(name)||rule.ids.has(id)||rule.names.has(id));
};

export function providerChargePolicies(providers=[]){
  const ready=new Map(),matches=new Map(),ambiguous=new Set();
  for(const p of providers){
    if(!p||p.archived||!p.id)continue;
    const found=candidates(p);
    if(found.length!==1){if(found.length>1)for(const rule of found)ambiguous.add(rule.key);continue;}
    const key=found[0].key;
    if(matches.has(key))ambiguous.add(key);
    else matches.set(key,p.id);
  }
  for(const {key,mode,currency} of indexed){
    if(matches.has(key)&&!ambiguous.has(key))ready.set(matches.get(key),{key,mode,currency});
  }
  // Un proveedor nuevo puede configurarse explícitamente como pago por compra
  // en moneda local. No sustituye las políticas conocidas ni sana alias ambiguos.
  for(const p of providers){
    if(p&&!p.archived&&p.id&&p.paymentMode==='directo_bob'&&!candidates(p).length&&!ready.has(p.id))
      ready.set(p.id,{key:'direct-bob:'+p.id,mode:'direct',currency:'BOB'});
  }
  return ready;
}

// Aunque haya fichas directas duplicadas, no se autoriza recargar una de ellas por error.
export function isDirectPurchaseProvider(provider){
  const name=normalize(provider?.name),id=normalize(provider?.id);
  return provider?.paymentMode==='directo_bob'||indexed.some(p=>p.mode==='direct'&&(p.names.has(name)||p.names.has(id)||p.ids.has(id)));
}

export function providerWalletPolicyAllowsDebit(providers,provider,walletCurrency){
  if(isDirectPurchaseProvider(provider))return false;
  const rule=providerChargePolicies(providers).get(provider?.id);
  return !rule||rule.currency===walletCurrency;
}

export function validateDirectedTransfer(state,intent,source,destination){
  const isBinance=w=>w.id==='binance'&&w.currency==='USDT'&&!w.providerId&&!w.archived&&!w.migratedTo;
  if(intent==='buy_usdt'){
    if(source.id!=='bank'||source.currency!=='BOB'||source.providerId||source.archived||source.migratedTo||!isBinance(destination))
      throw Error('La compra de USDT se registra de Banca Móvil (BOB) a Binance (USDT).');
    return;
  }
  if(intent!=='provider_recharge')throw Error('Tipo de transferencia no admitido.');
  if(!isBinance(source))throw Error('La recarga de distribuidor solo puede salir de Binance (USDT).');
  const provider=(state.providers||[]).find(p=>p.id===destination.providerId&&!p.archived);
  if(isDirectPurchaseProvider(provider))throw Error('Este distribuidor se paga directamente por compra; no se recarga.');
  const rule=providerChargePolicies(state.providers).get(provider?.id);
  if(!provider||rule?.mode!=='prepaid'||!['USDT','PEN'].includes(rule.currency)||provider.paymentMode!=='prepago'||
      provider.walletId!==destination.id||destination.currency!==rule.currency||destination.archived||destination.migratedTo)
    throw Error('Elige una billetera prepaga propia de un distribuidor verificado, en su moneda real.');
}

// Un pago directo significa anotar un gasto real del banco, nunca una recarga ni una llamada externa.
export function directBobPurchaseWallet(state,provider,explicit,currency,walletId='bank'){
  if(providerChargePolicies(state.providers).get(provider?.id)?.mode!=='direct'||explicit!==true)
    throw Error('Confirma la compra directa de este distribuidor desde Banca Móvil (BOB).');
  if(currency!=='BOB'||walletId!=='bank')throw Error('La compra directa se registra en Bs desde Banca Móvil.');
  const bank=(state.wallets||[]).find(w=>w.id==='bank'&&w.currency==='BOB'&&!w.providerId&&!w.archived&&!w.migratedTo);
  if(!bank)throw Error('Banca Móvil (BOB) no está disponible.');
  return bank;
}
