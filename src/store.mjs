import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { applyOperation } from './ledger.mjs';
export const seed = JSON.parse(await readFile(new URL('./seed.json',import.meta.url),'utf8'));
export const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export class Store {
  constructor(pool) { this.pool=pool; }
  async init() {
    await this.pool.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
    await this.pool.query('INSERT INTO workspace(id,data) VALUES(1,$1) ON CONFLICT(id) DO NOTHING',[seed]);
  }
  async read() {
    // Una transacción de lectura coherente: saldos e historial del mismo instante.
    const c=await this.pool.connect();
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const {rows:[r]}=await c.query('SELECT data,revision FROM workspace WHERE id=1');
      const {rows}=await c.query('SELECT data FROM operations ORDER BY created_at DESC,id DESC LIMIT 1000');
      const {rows:[count]}=await c.query('SELECT count(*)::int AS total FROM operations');
      await c.query('COMMIT');return {...r.data,revision:Number(r.revision),operations:rows.map(r=>r.data),operationCount:count.total};
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async change(action, revision, fn) {
    const c=await this.pool.connect();
    try {
      await c.query('BEGIN');
      const {rows:[r]}=await c.query('SELECT data,revision FROM workspace WHERE id=1 FOR UPDATE');
      if(revision!=null && Number(r.revision)!==Number(revision)) throw Error('Los datos cambiaron en otro dispositivo. Actualiza e inténtalo de nuevo.');
      const result=await fn(r.data,c);
      if(result?.duplicate){await c.query('COMMIT');return result;}
      await c.query('UPDATE workspace SET data=$1,revision=revision+1 WHERE id=1',[r.data]);
      await c.query('INSERT INTO audit(action,details) VALUES($1,$2)',[action,{revision:Number(r.revision)+1}]);
      await c.query('COMMIT');return result||{ok:true};
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async operation(command,key) {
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
      const result=applyOperation({...state,operations:rows.map(r=>r.data)},command,{id:randomUUID(),idempotencyKey:key,date:new Date().toISOString(),businessDate:today()});
      if(result.duplicate)return {duplicate:true,id:result.operation.id};
      state.inventory=result.state.inventory||state.inventory||[];state.loans=result.state.loans||state.loans||[];state.financeBaseline=result.state.financeBaseline||state.financeBaseline||null;state.accounts=result.state.accounts||state.accounts||[];state.wallets=result.state.wallets;state.providers=result.state.providers;state.clients=result.state.clients||state.clients||[];
      await c.query('INSERT INTO operations(id,idempotency_key,created_at,data) VALUES($1,$2,$3,$4)',[result.operation.id,key,result.operation.date,result.operation]);
      return {ok:true,id:result.operation.id};
    });
  }
  async allOperations(){return (await this.pool.query('SELECT data FROM operations ORDER BY created_at,id')).rows.map(r=>r.data);}
  async reserveAI(limit){const {rows}=await this.pool.query('INSERT INTO ai_usage(day,requests) VALUES($1,1) ON CONFLICT(day) DO UPDATE SET requests=ai_usage.requests+1 WHERE ai_usage.requests<$2 RETURNING requests',[today(),limit]);return rows.length>0;}
  async backup(){const c=await this.pool.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const {rows:[r]}=await c.query('SELECT data FROM workspace WHERE id=1');const {rows}=await c.query('SELECT data FROM operations ORDER BY created_at,id');await c.query('COMMIT');return {format:'jacare-v4',exportedAt:new Date().toISOString(),state:r.data,operations:rows.map(r=>r.data)};}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
}
// Solo para pruebas/vista previa. Nunca se selecciona automáticamente en producción.
export class MemoryStore {
  constructor(){this.state=structuredClone(seed);this.state.operations=[];this.state.revision=0;this.tail=Promise.resolve();this.usage=0;}
  async init(){}
  async read(){return {...structuredClone(this.state),operationCount:this.state.operations.length};}
  async change(action,revision,fn){const run=this.tail.then(async()=>{const next=structuredClone(this.state);if(revision!=null&&revision!==next.revision)throw Error('Los datos cambiaron.');const result=await fn(next);next.revision++;this.state=next;return result||{ok:true};});this.tail=run.catch(()=>{});return run;}
  async operation(command,key){return this.change('operation',null,s=>{const r=applyOperation(s,command,{id:randomUUID(),idempotencyKey:key,date:new Date().toISOString(),businessDate:today()});s.inventory=r.state.inventory||s.inventory||[];s.loans=r.state.loans||s.loans||[];s.financeBaseline=r.state.financeBaseline||s.financeBaseline||null;s.accounts=r.state.accounts||s.accounts||[];s.wallets=r.state.wallets;s.providers=r.state.providers;s.clients=r.state.clients||s.clients||[];s.operations=r.state.operations;return {ok:true,duplicate:r.duplicate,id:r.operation.id};});}
  async allOperations(){return structuredClone(this.state.operations);}
  async reserveAI(limit){return ++this.usage<=limit;}
  async backup(){const {operations,revision,...state}=structuredClone(this.state);return {format:'jacare-v4',state,operations};}
}
