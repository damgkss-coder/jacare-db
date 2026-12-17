import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { applyOperation,completeHistoricalSalePrice } from './ledger.mjs';
export const seed = JSON.parse(await readFile(new URL('./seed.json',import.meta.url),'utf8'));
export const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
// Estado tras restablecer: saldos en cero y sin movimientos; clientes, cuentas y catálogo intactos.
export function resetCapitalState(s){
  for(const w of s.wallets){w.balance='0.000000';if(w.currency==='CREDIT'||w.basisUSDT!==undefined)w.basisUSDT='0.000000';}
  s.loans=[];s.inventory=[];s.financeBaseline=null;
  if(Array.isArray(s.settings?.rateHistory))s.settings.rateHistory=s.settings.rateHistory.slice(-1);
}
export class Store {
  constructor(pool) { this.pool=pool; }
  async init() {
    await this.pool.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
    await this.pool.query('INSERT INTO workspace(id,data) VALUES(1,$1) ON CONFLICT(id) DO NOTHING',[seed]);
  }
  async read(userId=null) {
    // Una transacción de lectura coherente: saldos e historial del mismo instante.
    // Con userId solo se leen las operaciones de ese vendedor (y las anulaciones de sus ventas).
    const c=await this.pool.connect();
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const {rows:[r]}=await c.query('SELECT data,revision FROM workspace WHERE id=1');
      const own=userId?" WHERE data->>'userId'=$1 OR data->>'reverses' IN (SELECT id FROM operations WHERE data->>'userId'=$1)":'',args=userId?[userId]:[];
      const {rows}=await c.query('SELECT data FROM operations'+own+' ORDER BY created_at DESC,id DESC LIMIT 1000',args);
      const {rows:[count]}=await c.query('SELECT count(*)::int AS total FROM operations'+own,args);
      await c.query('COMMIT');return {...r.data,revision:Number(r.revision),operations:rows.map(r=>r.data),operationCount:count.total};
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async readHQ(){
    const {rows:[r]}=await this.pool.query("SELECT data->'hq' AS hq FROM workspace WHERE id=1");
    return r?.hq||null;
  }
  async readSellerPortal(){
    const {rows:[r]}=await this.pool.query("SELECT data->'providers' AS providers, data#>'{settings,integrations}' AS integrations FROM workspace WHERE id=1");
    return {providers:r?.providers||[],integrations:r?.integrations||{}};
  }
  async readShopCatalog(){
    // Proyectar en Postgres antes de transferir datos al servidor público.
    const {rows:[r]}=await this.pool.query(`
      WITH w AS (SELECT data FROM workspace WHERE id=1),
      listings AS (
        SELECT l.* FROM w CROSS JOIN LATERAL ROWS FROM (
          jsonb_to_recordset(CASE WHEN jsonb_typeof(data#>'{shop,listings}')='array'
            THEN data#>'{shop,listings}' ELSE '[]'::jsonb END)
          AS (id jsonb,name jsonb,category jsonb,variant jsonb,description jsonb,price jsonb,currency jsonb,
            mode jsonb,published jsonb,service jsonb,"durationText" jsonb,guarantee jsonb,"inventoryIds" jsonb,"offerId" text)
        ) WITH ORDINALITY AS l(id,name,category,variant,description,price,currency,mode,published,service,
          "durationText",guarantee,"inventoryIds","offerId",ord)
        WHERE l.published='true'::jsonb
      ), offers AS (
        SELECT o.* FROM w CROSS JOIN LATERAL jsonb_to_recordset(
          CASE WHEN jsonb_typeof(data->'offers')='array' THEN data->'offers' ELSE '[]'::jsonb END
        ) AS o(id text,"providerId" text,"sourceId" text,archived jsonb)
        WHERE EXISTS(SELECT 1 FROM listings l WHERE l."offerId"=o.id)
      )
      SELECT
        (SELECT jsonb_agg(to_jsonb(l)-'ord' ORDER BY l.ord) FROM listings l) AS listings,
        (SELECT jsonb_agg(to_jsonb(o)) FROM offers o) AS offers,
        (SELECT jsonb_agg(jsonb_build_object('id',p.id,'archived',p.archived,
          'apiConnection',jsonb_build_object('status',p."apiConnection"->'status','lastSyncedAt',p."apiConnection"->'lastSyncedAt'),
          'scan',jsonb_build_object('source',p.scan->'source','checkedAt',p.scan->'checkedAt','candidates',
            COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM jsonb_to_recordset(
              CASE WHEN jsonb_typeof(p.scan->'candidates')='array' THEN p.scan->'candidates' ELSE '[]'::jsonb END
            ) AS c("sourceId" text,stock jsonb)
            WHERE EXISTS(SELECT 1 FROM offers o WHERE o."providerId"=p.id AND o."sourceId"=c."sourceId")), '[]'::jsonb)
          ))) FROM w CROSS JOIN LATERAL jsonb_to_recordset(
            CASE WHEN jsonb_typeof(data->'providers')='array' THEN data->'providers' ELSE '[]'::jsonb END
          ) AS p(id text,archived jsonb,"apiConnection" jsonb,scan jsonb)
          WHERE EXISTS(SELECT 1 FROM offers o WHERE o."providerId"=p.id)
        ) AS providers,
        (SELECT jsonb_agg(jsonb_build_object('id',b.id,'purchasedAt',b."purchasedAt",'expiresAt',b."expiresAt",
          'cancelled',b.cancelled,'slots',
          COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'reserved',s.value->'reserved','saleId',COALESCE(s.value->'saleId','null'::jsonb)
              NOT IN ('null'::jsonb,'""'::jsonb,'false'::jsonb,'0'::jsonb)
          )) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.slots)='array' THEN b.slots ELSE '[]'::jsonb END) s(value)
          WHERE jsonb_typeof(s.value)='object'), '[]'::jsonb)
        )) FROM w CROSS JOIN LATERAL jsonb_to_recordset(
          CASE WHEN jsonb_typeof(data->'inventory')='array' THEN data->'inventory' ELSE '[]'::jsonb END
        ) AS b(id text,"purchasedAt" text,"expiresAt" text,cancelled boolean,slots jsonb)
          WHERE EXISTS(SELECT 1 FROM listings l WHERE l.mode='"stock"'::jsonb AND l."inventoryIds" ? b.id)
        ) AS inventory`);
    return r||{};
  }
  async readShopOwnStock(){
    const {rows:[r]}=await this.pool.query(`
      SELECT
        (SELECT jsonb_agg(to_jsonb(l)) FROM jsonb_to_recordset(COALESCE(data#>'{shop,listings}','[]')) AS
         l(id text, name text, service text, variant text, "durationText" text, price text, currency text,
           mode text, published boolean, "inventoryIds" jsonb)
         WHERE l.published IS TRUE AND l.mode='stock' AND l.currency='BOB') AS listings,
        (SELECT jsonb_agg(jsonb_build_object('id',b.id,'purchasedAt',b."purchasedAt",'expiresAt',b."expiresAt",
           'cancelled',b.cancelled,'slots',
           (SELECT COALESCE(jsonb_agg(jsonb_build_object('reserved',COALESCE(s.reserved,false),'saleId',s."saleId")),'[]'::jsonb)
            FROM jsonb_to_recordset(CASE jsonb_typeof(b.slots) WHEN 'array' THEN b.slots ELSE '[]'::jsonb END) AS s(reserved boolean,"saleId" text))))
         FROM jsonb_to_recordset(COALESCE(data->'inventory','[]')) AS
          b(id text,"purchasedAt" text,"expiresAt" text,cancelled boolean,slots jsonb)
         WHERE EXISTS (
          SELECT 1 FROM jsonb_to_recordset(COALESCE(data#>'{shop,listings}','[]')) AS
            l(mode text,published boolean,currency text,"inventoryIds" jsonb)
          WHERE l.published IS TRUE AND l.mode='stock' AND l.currency='BOB' AND l."inventoryIds" ? b.id
         )) AS inventory
      FROM workspace WHERE id=1`);
    return r||{};
  }
  async readShopShowcase(){
    // The storefront never reads supplier credentials, stock, costs or notes.
    const {rows:[r]}=await this.pool.query(`
      SELECT
        (SELECT jsonb_agg(to_jsonb(o)) FROM jsonb_to_recordset(COALESCE(data->'offers','[]')) AS
         o(id text,"providerId" text, product text, variant text, guarantee text, unit text, duration text, archived boolean)) AS offers,
        (SELECT jsonb_agg(to_jsonb(p)) FROM jsonb_to_recordset(COALESCE(data->'providers','[]')) AS
         p(id text,archived boolean)) AS providers,
        (SELECT jsonb_agg(to_jsonb(l)) FROM jsonb_to_recordset(COALESCE(data#>'{shop,listings}','[]')) AS
         l("offerId" text, service text, variant text, guarantee text, "durationText" text)) AS listings
      FROM workspace WHERE id=1`);
    return r||{};
  }
  async readTecnoLocalReader(source='tecno') {
    const {rows:[r]}=await this.pool.query("SELECT data -> $1::text AS reader FROM workspace WHERE id=1",[source==='tiendastream'?'tiendaLocalReader':'tecnoLocalReader']);
    return r?.reader||null;
  }
  async change(action, revision, fn, actor=null) {
    const c=await this.pool.connect();
    try {
      await c.query('BEGIN');
      const {rows:[r]}=await c.query('SELECT data,revision FROM workspace WHERE id=1 FOR UPDATE');
      if(revision!=null && Number(r.revision)!==Number(revision)) throw Error('Los datos cambiaron en otro dispositivo. Actualiza e inténtalo de nuevo.');
      const result=await fn(r.data,c);
      if(result?.duplicate){await c.query('COMMIT');return result;}
      await c.query('UPDATE workspace SET data=$1,revision=revision+1 WHERE id=1',[r.data]);
      await c.query('INSERT INTO audit(action,details) VALUES($1,$2)',[action,{revision:Number(r.revision)+1,...(actor?{by:actor.id}:{})}]);
      await c.query('COMMIT');return result||{ok:true};
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async operation(command,key,actor=null) {
    return this.change('operation',null,async(state,c)=>{
      const {rows}=await c.query('SELECT data FROM operations WHERE idempotency_key=$1',[key]);
      if(['salary','loan_repay'].includes(command.type)){
        const all=await c.query('SELECT data FROM operations ORDER BY created_at,id');
        for(const r of all.rows)if(!rows.some(x=>x.data.id===r.data.id))rows.push(r);
      }
      if(command.type==='reversal'){
        const relevant=await c.query("SELECT data FROM operations WHERE id=$1 OR data->>'reverses'=$1",[command.targetId]);
        for(const r of relevant.rows)if(!rows.some(x=>x.data.id===r.data.id))rows.push(r);
      }
      const result=applyOperation({...state,operations:rows.map(r=>r.data)},command,{id:randomUUID(),idempotencyKey:key,date:new Date().toISOString(),businessDate:today(),userId:actor?.id,userName:actor?.name});
      if(result.duplicate)return {duplicate:true,id:result.operation.id};
      state.inventory=result.state.inventory||state.inventory||[];state.loans=result.state.loans||state.loans||[];state.financeBaseline=result.state.financeBaseline||state.financeBaseline||null;state.accounts=result.state.accounts||state.accounts||[];state.wallets=result.state.wallets;state.providers=result.state.providers;state.clients=result.state.clients||state.clients||[];
      await c.query('INSERT INTO operations(id,idempotency_key,created_at,data) VALUES($1,$2,$3,$4)',[result.operation.id,key,result.operation.date,result.operation]);
      return {ok:true,id:result.operation.id};
    },actor);
  }
  async completeSalePrice(id,price,actor){
    return this.change('sale:complete-price',null,async(s,c)=>{
      const {rows}=await c.query("SELECT data FROM operations WHERE id=$1 OR data->>'reverses'=$1",[id]);
      if(rows.some(r=>r.data.reverses===id))throw Error('Esta venta está anulada.');
      const result=completeHistoricalSalePrice(rows.find(r=>r.data.id===id)?.data,price,new Date().toISOString());
      if(!result.duplicate)await c.query('UPDATE operations SET data=$2 WHERE id=$1',[id,result.operation]);
      return {ok:true,duplicate:result.duplicate,id};
    },actor);
  }
  async allOperations(){return (await this.pool.query('SELECT data FROM operations ORDER BY created_at,id')).rows.map(r=>r.data);}
  async listUsers(){return (await this.pool.query('SELECT data FROM users ORDER BY created_at,id')).rows.map(r=>r.data);}
  async getUser(id){return (await this.pool.query('SELECT data FROM users WHERE id=$1',[id])).rows[0]?.data||null;}
  async getUserByUsername(username){return (await this.pool.query('SELECT data FROM users WHERE username=$1',[username])).rows[0]?.data||null;}
  async createUser(user){
    try{await this.pool.query('INSERT INTO users(id,username,data) VALUES($1,$2,$3)',[user.id,user.username,user]);}
    catch(e){if(e.code==='23505')throw Error('Ese usuario ya existe.');throw e;}
    return user;
  }
  async updateUser(id,fn){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN');
      const {rows:[r]}=await c.query('SELECT data FROM users WHERE id=$1 FOR UPDATE',[id]);
      if(!r)throw Error('Usuario no encontrado.');
      const next=fn(structuredClone(r.data));
      await c.query('UPDATE users SET data=$2 WHERE id=$1',[id,next]);
      await c.query('COMMIT');return next;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  // Restablece saldos y movimientos; conserva clientes, cuentas, catálogo, distribuidores y usuarios.
  // Las operaciones no se borran: pasan a operations_archive dentro de la misma transacción.
  async resetCapital(actor=null){
    return this.change('reset-capital',null,async(s,c)=>{
      await c.query("INSERT INTO operations_archive(reason,id,idempotency_key,created_at,data) SELECT 'reset-capital',id,idempotency_key,created_at,data FROM operations");
      const {rowCount}=await c.query('DELETE FROM operations');
      resetCapitalState(s);
      return {ok:true,archivedOperations:rowCount};
    },actor);
  }
  async reserveAI(limit){const {rows}=await this.pool.query('INSERT INTO ai_usage(day,requests) VALUES($1,1) ON CONFLICT(day) DO UPDATE SET requests=ai_usage.requests+1 WHERE ai_usage.requests<$2 RETURNING requests',[today(),limit]);return rows.length>0;}
  async backup(){const c=await this.pool.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const {rows:[r]}=await c.query('SELECT data FROM workspace WHERE id=1');const {rows}=await c.query('SELECT data FROM operations ORDER BY created_at,id');await c.query('COMMIT');return {format:'jacare-v4',exportedAt:new Date().toISOString(),state:r.data,operations:rows.map(r=>r.data)};}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
}
// Solo para pruebas/vista previa. Nunca se selecciona automáticamente en producción.
export class MemoryStore {
  constructor(){this.users=new Map();this.archive=[];this.state=structuredClone(seed);this.state.operations=[];this.state.revision=0;this.tail=Promise.resolve();this.usage=0;}
  async init(){}
  async read(userId=null){
    const s=structuredClone(this.state);
    if(userId){const mine=new Set(s.operations.filter(o=>o.userId===userId).map(o=>o.id));s.operations=s.operations.filter(o=>mine.has(o.id)||mine.has(o.reverses));}
    return {...s,operationCount:s.operations.length};
  }
  async readSellerPortal(){return structuredClone({providers:this.state.providers||[],integrations:this.state.settings?.integrations||{}});}
  async readShopCatalog(){return structuredClone({listings:this.state.shop?.listings,inventory:this.state.inventory,offers:this.state.offers,providers:this.state.providers});}
  async readShopOwnStock(){
    const listings=(this.state.shop?.listings||[]).filter(l=>l.published===true&&l.mode==='stock'&&l.currency==='BOB');
    const ids=new Set(listings.flatMap(l=>Array.isArray(l.inventoryIds)?l.inventoryIds:[]));
    return {
      listings:listings.map(({id,name,service,variant,durationText,price,currency,mode,published,inventoryIds})=>
        ({id,name,service,variant,durationText,price,currency,mode,published,inventoryIds})),
      inventory:(this.state.inventory||[]).filter(b=>ids.has(b.id)).map(({id,purchasedAt,expiresAt,cancelled,slots})=>
        ({id,purchasedAt,expiresAt,cancelled,slots:Array.isArray(slots)?slots.filter(Boolean).map(({reserved,saleId})=>({reserved,saleId})):[]}))
    };
  }
  async readShopShowcase(){return structuredClone({listings:this.state.shop?.listings,offers:this.state.offers,providers:this.state.providers});}
  async readTecnoLocalReader(source='tecno'){return structuredClone(this.state[source==='tiendastream'?'tiendaLocalReader':'tecnoLocalReader']||null);}
  async change(action,revision,fn,actor=null){const run=this.tail.then(async()=>{const next=structuredClone(this.state);if(revision!=null&&revision!==next.revision)throw Error('Los datos cambiaron.');const result=await fn(next);if(result?.duplicate)return result;next.revision++;this.state=next;return result||{ok:true};});this.tail=run.catch(()=>{});return run;}
  async operation(command,key,actor=null){return this.change('operation',null,s=>{const r=applyOperation(s,command,{id:randomUUID(),idempotencyKey:key,date:new Date().toISOString(),businessDate:today(),userId:actor?.id,userName:actor?.name});s.inventory=r.state.inventory||s.inventory||[];s.loans=r.state.loans||s.loans||[];s.financeBaseline=r.state.financeBaseline||s.financeBaseline||null;s.accounts=r.state.accounts||s.accounts||[];s.wallets=r.state.wallets;s.providers=r.state.providers;s.clients=r.state.clients||s.clients||[];s.operations=r.state.operations;return {ok:true,duplicate:r.duplicate,id:r.operation.id};},actor);}
  async completeSalePrice(id,price,actor){return this.change('sale:complete-price',null,s=>{
    if(s.operations.some(o=>o.reverses===id))throw Error('Esta venta está anulada.');
    const i=s.operations.findIndex(o=>o.id===id),result=completeHistoricalSalePrice(s.operations[i],price,new Date().toISOString());
    s.operations[i]=result.operation;return {ok:true,duplicate:result.duplicate,id};
  },actor);}
  async allOperations(){return structuredClone(this.state.operations);}
  async reserveAI(limit){return ++this.usage<=limit;}
  async listUsers(){return [...this.users.values()].map(u=>structuredClone(u));}
  async getUser(id){const u=this.users.get(id);return u?structuredClone(u):null;}
  async getUserByUsername(username){const u=[...this.users.values()].find(u=>u.username===username);return u?structuredClone(u):null;}
  async createUser(user){if([...this.users.values()].some(u=>u.username===user.username))throw Error('Ese usuario ya existe.');this.users.set(user.id,structuredClone(user));return user;}
  async updateUser(id,fn){const u=this.users.get(id);if(!u)throw Error('Usuario no encontrado.');const next=fn(structuredClone(u));this.users.set(id,next);return next;}
  async resetCapital(actor=null){return this.change('reset-capital',null,s=>{const n=s.operations.length;this.archive.push(...s.operations);s.operations=[];resetCapitalState(s);return {ok:true,archivedOperations:n};},actor);}
  async backup(){const {operations,revision,...state}=structuredClone(this.state);return {format:'jacare-v4',state,operations};}
}
