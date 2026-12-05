import { createHmac } from 'node:crypto';
// Metadatos separados de credenciales, saldos y existencias propias.
export function integrationFor(integrations,config,link){
  if(link.kind==='canboso'){
    const saved=integrations?.canboso;
    return saved?.secret?{name:'Canboso',version:saved.updatedAt||null,secret:saved.secret}
      :{name:'Canboso',version:config.canbosoApiKey?'render:'+createHmac('sha256',config.secret).update(config.canbosoApiKey).digest('hex'):null,secret:config.canbosoApiKey,fallback:true};
  }
  const saved=Object.hasOwn(integrations?.providers||{},link.id)?integrations.providers[link.id]:null;
  return {name:saved?.name||'API',version:saved?.updatedAt||null,secret:saved?.secret};
}

export function recordCatalog(provider,link,version,result){
  const previous=provider.apiConnection;
  const same=previous?.kind===link.kind&&previous.id===link.id;
  const checkedAt=new Date().toISOString();
  if(result.error){
    // Una prueba fallida de otra integración no reemplaza el enlace ni los datos existentes.
    if(same)provider.apiConnection={...previous,version,status:'error',checkedAt};
    return;
  }
  const {candidates,message,partial}=result;
  provider.apiConnection={...link,version,status:partial?'partial':'connected',checkedAt,lastSyncedAt:checkedAt,productCount:candidates.length};
  provider.scan={source:'api',status:'import',checkedAt,message,candidates};
}

export function publicConnections(providers,integrations,config,admin){
  return providers.map(({apiConnection,publicScan,...provider})=>{
    if(!admin)return provider;
    if(!apiConnection)return {...provider,publicScan};
    const {id,kind,version,status,checkedAt,lastSyncedAt,productCount}=apiConnection;
    const current=integrationFor(integrations,config,{id,kind});
    const currentStatus=!current.secret?'missing':current.version!==version?'authentication':status;
    return {...provider,publicScan,apiConnection:{id,kind,name:current.name,status:currentStatus,checkedAt,lastSyncedAt,productCount}};
  });
}
