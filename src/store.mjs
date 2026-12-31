import {adminSecurityDefault} from './admin-security.mjs';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { applyOperation,completeHistoricalSalePrice,units } from './ledger.mjs';
import {providerWalletPolicyAllowsDebit} from './provider-charge-policy.mjs';
import { supportSaleContext } from './reseller-support.mjs';
import { resendResellerSale,isAssignableAccount,assignedAccountConflict,eligibleSupplierWallet } from './reseller-sales.mjs';
import {BUDGET_EXPENSE_KEY_PREFIX,budgetEntryInPeriod,repeatBudgetWithdrawal} from './finance-budget.mjs';
export const seed = JSON.parse(await readFile(new URL('./seed.json',import.meta.url),'utf8'));
export const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
// Estado tras restablecer: saldos en cero y sin movimientos; clientes, cuentas y catálogo intactos.
export function resetCapitalState(s){
  for(const w of s.wallets){w.balance='0.000000';if(w.currency==='CREDIT'||w.basisUSDT!==undefined)w.basisUSDT='0.000000';}
  s.loans=[];s.inventory=[];s.financeBaseline=null;
  if(Array.isArray(s.settings?.rateHistory))s.settings.rateHistory=s.settings.rateHistory.slice(-1);
}
// Proyección explícita: el selector no lee secretos, usuario de acceso ni información de clientes.
const resellerAccountProjection=`SELECT a.* FROM workspace AS w CROSS JOIN LATERAL jsonb_to_recordset(
  CASE jsonb_typeof(w.data->'accounts') WHEN 'array' THEN w.data->'accounts' ELSE '[]'::jsonb END) AS
  a(id text,product text,code text,"accountType" text,"ownerId" text,personal boolean,archived boolean,cancelled boolean,
    "expiresAt" text,"costBOB" text,cost text,currency text,rate text,"providerId" text,"providerName" text) WHERE w.id=1`;
const budgetColumns='id,category,amount_cents::text AS "amountCents",spent_on::text AS date,purpose,created_at AS "createdAt"';
const takesSalary=command=>command.type==='salary';
const budgetRow=row=>({...row,amountCents:Number(row.amountCents)});
const budgetSalaryIn=async (client,since=null)=>{
  const {rows:[r]}=await client.query(`SELECT COALESCE(sum(amount_cents),0)::text AS cents FROM finance_budget_withdrawals
    WHERE category='salary' AND ($1::timestamptz IS NULL OR created_at >= $1::timestamptz)`,[since]);
  return BigInt(r.cents)*10_000n;
};
// Conciliación: las marcas viajan con el asiento existente y su respaldo, no con secretos de venta.
const reconciliationOps=`SELECT to_jsonb(o) AS data FROM operations AS t CROSS JOIN LATERAL jsonb_to_record(t.data) AS o(
  id text,type text,"userId" text,product text,date text,"saleDate" text,"pricePending" boolean,"costEvidence" text,
  "incomeBOB" text,"costBOB" text,reverses text,"resellerRecognition" jsonb)
  WHERE o.type IN ('sale','reversal') ORDER BY t.created_at DESC,t.id`;
const reconciliationStateSql=`SELECT jsonb_build_object(
  'settings',jsonb_build_object('rate',data#>>'{settings,rate}'),
  'accounts',(SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]'::jsonb) FROM
    jsonb_to_recordset(COALESCE(data->'accounts','[]')) AS a(id text,"saleId" text,"providerId" text)),
  'providers',(SELECT COALESCE(jsonb_agg(to_jsonb(p)),'[]'::jsonb) FROM
    jsonb_to_recordset(COALESCE(data->'providers','[]')) AS p(id text,archived boolean)),
  'wallets',(SELECT COALESCE(jsonb_agg(to_jsonb(w)),'[]'::jsonb) FROM
    jsonb_to_recordset(COALESCE(data->'wallets','[]')) AS w(id text,currency text,"providerId" text,archived boolean))
  ) AS data FROM workspace WHERE id=1`;
const reconciliationSaleSql=`SELECT to_jsonb(o) AS data FROM reseller_sales AS t CROSS JOIN LATERAL jsonb_to_record(t.data) AS o(
  status text,product text,"serviceType" text,"resellerName" text,"accountId" text,"providerId" text,
  "retailCents" bigint,"centralSaleCents" bigint,"supplierCostCents" bigint,"sellerReviewRequired" boolean)
  WHERE t.id=$1`;
const recognitionFieldChanges=(before,after)=>['centralSaleCents','supplierCostCents','providerId'].some(k=>(before?.[k]??null)!==(after?.[k]??null));
async function checkReconciledEdit(c,id,before,after){
  if(!recognitionFieldChanges(before,after))return;
  const {rows}=await c.query(`SELECT 1 FROM operations o WHERE o.data#>>'{resellerRecognition,resellerSaleId}'=$1
    AND NOT EXISTS(SELECT 1 FROM operations r WHERE r.data->>'reverses'=o.id) LIMIT 1`,[id]);
  if(rows.length)throw Error('El cobro ya está contabilizado. Primero revisa la venta vinculada en Central.');
}
async function readReconciliationSnapshot(c,id,state,sale){
  const {rows:ops}=await c.query(reconciliationOps);
  const {rows:prior}=await c.query("SELECT 1 FROM operations_archive WHERE data#>>'{resellerRecognition,resellerSaleId}'=$1 LIMIT 1",[id]);
  return {sale,state,operations:ops.map(x=>x.data),archived:prior.length!==0};
}
export class Store {
  constructor(pool) { this.pool=pool;this.lastLoginCleanup=0; }
  async init() {
    await this.pool.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
    await this.pool.query('INSERT INTO workspace(id,data) VALUES(1,$1) ON CONFLICT(id) DO NOTHING',[seed]);
    await this.pool.query('INSERT INTO admin_security(id,data) VALUES(1,$1) ON CONFLICT(id) DO NOTHING',[adminSecurityDefault()]);
  }
  async readAdminSecurity(){const {rows:[r]}=await this.pool.query('SELECT data FROM admin_security WHERE id=1');if(!r)throw Error('La configuración de seguridad no está disponible.');return r.data;}
  async changeAdminSecurity(fn){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN');
      const {rows:[r]}=await c.query('SELECT data FROM admin_security WHERE id=1 FOR UPDATE');
      if(!r)throw Error('La configuración de seguridad no está disponible.');
      const result=await fn(r.data);
      await c.query('UPDATE admin_security SET data=$1 WHERE id=1',[r.data]);
      await c.query('COMMIT');return result;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async reserveLoginAttempt(bucket,limit,now){
    if(now-this.lastLoginCleanup>=60000){
      this.lastLoginCleanup=now;
      await this.pool.query('DELETE FROM login_attempts WHERE expires_at<=$1',[now]);
    }
    const {rows}=await this.pool.query(`INSERT INTO login_attempts(bucket,attempts,expires_at) VALUES($1,1,$3::bigint+900000)
      ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN login_attempts.expires_at<=$3::bigint THEN 1 ELSE login_attempts.attempts+1 END,
      expires_at=CASE WHEN login_attempts.expires_at<=$3::bigint THEN $3::bigint+900000 ELSE login_attempts.expires_at END
      WHERE login_attempts.expires_at<=$3::bigint OR login_attempts.attempts<$2 RETURNING attempts`,[bucket,limit,now]);
    return rows.length>0;
  }
  async clearLoginAttempt(bucket){await this.pool.query('DELETE FROM login_attempts WHERE bucket=$1',[bucket]);}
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
  async readBudgetSalaryMicros(since=null){return budgetSalaryIn(this.pool,since);}
  async vaultFlowRevision(){
    const {rows:[r]}=await this.pool.query("SELECT revision, data#>>'{settings,vaultFlowLinkHash}' AS hash FROM workspace WHERE id=1");
    return r||{};
  }
  async readFinanceBudget({history=false,resellers=false,vaultFlow=false}={}){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const {rows:[state]}=await c.query(`SELECT
        CASE WHEN data#>>'{financeBaseline,date}' IS NOT NULL THEN jsonb_build_object('date',data#>>'{financeBaseline,date}') END AS "financeBaseline",
        data->>'financeRecoveryFrom' AS "financeRecoveryFrom",
        ${vaultFlow?`revision,
          jsonb_build_object('rate',data#>>'{settings,rate}','vaultFlowLinkHash',data#>>'{settings,vaultFlowLinkHash}') AS settings,
          (SELECT COALESCE(jsonb_agg(to_jsonb(w)),'[]'::jsonb) FROM jsonb_to_recordset(COALESCE(data->'wallets','[]'::jsonb)) AS w(currency text,balance text,"basisUSDT" text,"providerId" text,archived boolean)) AS wallets,`:''}

        (SELECT COALESCE(jsonb_agg(to_jsonb(l)),'[]'::jsonb)
         FROM jsonb_to_recordset(CASE jsonb_typeof(data->'loans') WHEN 'array' THEN data->'loans' ELSE '[]'::jsonb END)
         AS l(id text,date text,"closedAt" text,outstanding text)) AS loans
        FROM workspace WHERE id=1`);
      // La proyección omite cuentas, proveedores, historial de catálogo y datos de clientes.
      const {rows:ops}=await c.query(`SELECT to_jsonb(o) AS data FROM operations AS t CROSS JOIN LATERAL jsonb_to_record(t.data) AS o(
        id text,type text,reverses text,"originalType" text,date text,"recordedAt" text,
        "pricePending" boolean,"costBOB" text,"costUSDT" text,rate text,"profitBOB" text,"profitUSDT" text,
        "incomeBOB" text,"loanId" text,"costEvidence" text,historical boolean,"loanSettlementBOB" text,"salaryBOB" text,note text,
        "budgetCategory" text,"budgetDate" text,"budgetAmountBOB" text,"budgetWalletName" text,"budgetWalletCurrency" text,"budgetWalletAmount" text,"budgetAlreadyIncluded" boolean,"budgetPaymentSource" text
        ${history?', "saleDate" text,product text,"serviceType" text,"inventoryId" text,"resellerRecognition" jsonb,"renewalAccountId" text':''})
        WHERE o.type IN ('sale','reversal','salary','transfer','loan_repay','budget_expense') ORDER BY t.created_at,t.id`);
      const {rows}=await c.query('SELECT '+(vaultFlow?'id,category,amount_cents::text AS "amountCents",spent_on::text AS date,created_at AS "createdAt"':budgetColumns)+' FROM finance_budget_withdrawals ORDER BY spent_on DESC,created_at DESC,id DESC');
      // Solo campos administrativos para la referencia, nunca correos, clientes o credenciales.
      const references=resellers?(await c.query(`SELECT to_jsonb(o) AS data FROM reseller_sales AS t
        CROSS JOIN LATERAL jsonb_to_record(t.data) AS o(id text,date text,product text,"serviceType" text,"resellerName" text,status text,"retailCents" bigint,
          "centralSaleCents" bigint,"supplierCostCents" bigint)
        WHERE o."retailCents">0 AND o.status IN ('reported','confirmed') ORDER BY o.date DESC,t.created_at DESC,t.id`)).rows.map(x=>x.data):[];
      await c.query('COMMIT');
      return {state:state||{},operations:ops.map(r=>r.data),withdrawals:rows.map(budgetRow),resellerReferences:references};
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async createBudgetWithdrawal(input,actor){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN');
      // Se serializa con las operaciones de salario de caja, sin guardar ni modificar workspace.
      await c.query('SELECT id FROM workspace WHERE id=1 FOR UPDATE');
      const {rows:prior}=await c.query('SELECT id FROM operations WHERE idempotency_key=$1',[BUDGET_EXPENSE_KEY_PREFIX+input.id]);
      if(prior.length)repeatBudgetWithdrawal({},input);
      const args=[input.id,input.category,input.amountCents,input.date,input.purpose,new Date().toISOString()];
      const {rows:[added]}=await c.query('INSERT INTO finance_budget_withdrawals(id,category,amount_cents,spent_on,purpose,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING RETURNING '+budgetColumns,args);
      let result;
      if(added){
        result=budgetRow(added);
        await c.query('INSERT INTO audit(action,details) VALUES($1,$2)',['finance-budget:withdrawal',{id:input.id,category:input.category,by:actor.id}]);
      }else{
        const {rows:[old]}=await c.query('SELECT '+budgetColumns+' FROM finance_budget_withdrawals WHERE id=$1',[input.id]);
        result=repeatBudgetWithdrawal(budgetRow(old),input);
      }
      await c.query('COMMIT');return result;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async readComboPlans(){
    const {rows:[r]}=await this.pool.query("SELECT data->'comboPlans' AS plans FROM workspace WHERE id=1");
    return r?.plans||[];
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
    // Una lectura coherente de las dos piezas necesarias, sin consultar operaciones, clientes ni credenciales.
    const {rows:[r]}=await this.pool.query("SELECT data#>'{shop,listings}' AS listings, data->'inventory' AS inventory, data->'offers' AS offers, data->'providers' AS providers FROM workspace WHERE id=1");
    return r?Object.fromEntries(Object.entries(r).filter(([,v])=>v!==null)):{};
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
      if(command.renewalAccountId!==undefined&&!rows.length){
        const assigned=await c.query("SELECT 1 FROM reseller_sales WHERE account_id=$1 LIMIT 1",[command.renewalAccountId]);
        if(assigned.rows.length)throw Error('Esta ficha está asignada a un revendedor. Registra su renovación por el flujo de reventa.');
      }
      if(command.type==='budget_expense'){
        const {rows:prior}=await c.query('SELECT id FROM finance_budget_withdrawals WHERE id=$1',[key.slice(BUDGET_EXPENSE_KEY_PREFIX.length)]);
        if(prior.length)throw Error('El formulario ya está registrado en otro modo.');
        // Read only exact active budget matches while holding the workspace
        // lock, so duplicate forms cannot re-register the same included cost.
        const {rows:matches}=await c.query(`SELECT o.data FROM operations o WHERE o.data->>'type'='budget_expense'
          AND o.data->>'budgetCategory'=$1 AND o.data->>'budgetDate'=$2 AND o.data->>'budgetAmountBOB'=$3 AND o.data->>'note'=$4
          AND NOT EXISTS(SELECT 1 FROM operations r WHERE r.data->>'reverses'=o.id)`,
          [command.budgetCategory,command.budgetDate,command.budgetAmountBOB,command.note]);
        for(const r of matches)if(!rows.some(x=>x.data.id===r.data.id))rows.push(r);
        if(command.budgetAlreadyIncluded===true&&!rows.some(x=>x.data.idempotencyKey===key)){
          const {rows:legacy}=await c.query('SELECT id FROM finance_budget_withdrawals WHERE category=$1 AND spent_on=$2 AND amount_cents=$3 AND purpose=$4 LIMIT 1',
            [command.budgetCategory,command.budgetDate,String(units(command.budgetAmountBOB)/10_000n),command.note]);
          if(legacy.length)throw Error('Ya existe un gasto de presupuesto con la misma fecha, rubro, importe y motivo.');
        }
      }
      if(takesSalary(command)||command.type==='loan_repay'){
        const all=await c.query('SELECT data FROM operations ORDER BY created_at,id');
        for(const r of all.rows)if(!rows.some(x=>x.data.id===r.data.id))rows.push(r);
      }
      if(command.type==='reversal'){
        const relevant=await c.query("SELECT data FROM operations WHERE id=$1 OR data->>'reverses'=$1",[command.targetId]);
        for(const r of relevant.rows)if(!rows.some(x=>x.data.id===r.data.id))rows.push(r);
      }
      // La misma traba de workspace serializa salarios de caja y registros de presupuesto.
      const budgetSalaryMicros=takesSalary(command)?await budgetSalaryIn(c,state.financeBaseline?.date):0n;
      const result=applyOperation({...state,operations:rows.map(r=>r.data)},command,{id:randomUUID(),idempotencyKey:key,date:new Date().toISOString(),businessDate:today(),userId:actor?.id,userName:actor?.name,budgetSalaryMicros});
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
  async createResellerSupport(input){
    const {rows:[inserted]}=await this.pool.query(`INSERT INTO reseller_support(id,sale_id,reseller_id,created_at,data)
      SELECT $1,s.id,s.reseller_id,$2,$3::jsonb||jsonb_build_object('context',jsonb_build_object(
        'product',s.data->>'product','serviceType',s.data->>'serviceType','date',s.data->>'date','expiresAt',s.data->>'expiresAt',
        'clientName',s.data->>'clientName','clientPhone',s.data->>'clientPhone','accountEmail',s.data->>'accountEmail',
        'accountId',s.data->>'accountId','accountLabel',s.data->>'accountLabel','providerId',s.data->>'providerId','providerName',s.data->>'providerName'))
      FROM reseller_sales s WHERE s.id=$4 AND s.reseller_id=$5 AND s.data->>'retailCents' IS NOT NULL
      ON CONFLICT(id) DO NOTHING RETURNING data`,[input.id,input.createdAt,input,input.saleId,input.resellerId]);
    if(inserted)return {ticket:inserted.data,created:true};
    const {rows:[existing]}=await this.pool.query('SELECT data FROM reseller_support WHERE id=$1 AND reseller_id=$2',[input.id,input.resellerId]);
    return {ticket:existing?.data||null,created:false};
  }
  async listResellerSupport(owner=null){
    const {rows}=await this.pool.query('SELECT data FROM reseller_support'+(owner===null?'':' WHERE reseller_id=$1')+' ORDER BY created_at DESC,id DESC',owner===null?[]:[owner]);
    return rows.map(r=>r.data);
  }
  async setResellerSupportNotice(id,notice){
    await this.pool.query("UPDATE reseller_support SET data=jsonb_set(data,'{notice}',to_jsonb($2::text),false) WHERE id=$1",[id,notice]);
  }
  async listResellerSales(owner=null){
    const sql="SELECT (data-'sealed'-'original')||jsonb_build_object('hasPassword',data ? 'sealed') AS data FROM reseller_sales"+(owner===null?'':' WHERE reseller_id=$1')+' ORDER BY created_at DESC,id DESC';
    const {rows}=await this.pool.query(sql,owner===null?[]:[owner]);
    return rows.map(row=>row.data);
  }
  async listResellerSalesForUserTotals(month=''){
    const {rows}=await this.pool.query(`SELECT reseller_id AS "resellerId",data->>'date' AS date,data->>'status' AS status,
      data->'retailCents' AS "retailCents",data->'wholesaleCents' AS "wholesaleCents"
      FROM reseller_sales WHERE data->>'status' IN ('reported','confirmed') AND data->>'retailCents' IS NOT NULL
      ${month?"AND left(data->>'date',7)=$1":""}`,month?[month]:[]);
    return rows;
  }
  async readResellerSaleSuppliers(accountIds=[]){
    const {rows:[result]}=await this.pool.query(`
      SELECT
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'archived',p.archived,
           'walletCurrency',wallet.currency) ORDER BY p.name,p.id),'[]'::jsonb)
         FROM jsonb_to_recordset(CASE jsonb_typeof(w.data->'providers') WHEN 'array' THEN w.data->'providers' ELSE '[]'::jsonb END)
         AS p(id text,name text,archived boolean,"paymentMode" text,"walletId" text)
         LEFT JOIN LATERAL (SELECT balances.currency
           FROM jsonb_to_recordset(CASE jsonb_typeof(w.data->'wallets') WHEN 'array' THEN w.data->'wallets' ELSE '[]'::jsonb END)
           AS balances(id text,"providerId" text,currency text,archived boolean,"migratedTo" text)
           WHERE p.archived IS NOT TRUE AND p."paymentMode"='prepago' AND balances.id=p."walletId" AND balances.id<>'loan-petty'
             AND balances."providerId"=p.id AND balances.currency IN ('BOB','USDT','PEN') AND balances.archived IS NOT TRUE
             AND COALESCE(balances."migratedTo",'')='' LIMIT 1) wallet ON TRUE) AS providers,
        CASE WHEN cardinality($1::text[])>0 THEN
          (SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]'::jsonb)
           FROM jsonb_to_recordset(CASE jsonb_typeof(w.data->'accounts') WHEN 'array' THEN w.data->'accounts' ELSE '[]'::jsonb END)
           AS a(id text,"providerId" text,"providerName" text) WHERE a.id=ANY($1::text[]))
        ELSE '[]'::jsonb END AS accounts
      FROM workspace AS w WHERE w.id=1`,[accountIds]);
    if(!result)return {providers:[],accounts:[]};
    return {...result,providers:result.providers.map(p=>({...p,walletCurrency:
      p.walletCurrency&&providerWalletPolicyAllowsDebit(result.providers,p,p.walletCurrency)?p.walletCurrency:null}))};
  }
  async listAssignableResellerAccounts(){
    const {rows}=await this.pool.query(resellerAccountProjection+
      ' AND NOT EXISTS (SELECT 1 FROM reseller_sales AS s WHERE s.account_id=a.id) ORDER BY a.product,a.code,a.id');
    const day=today();
    return rows.filter(a=>isAssignableAccount(a,day));
  }
  async assignResellerSale(input,actor,make){
    const c=await this.pool.connect();
    const requested={createdBy:actor.id,original:input};
    try{
      await c.query('BEGIN');
      // Serializa con los cambios a las fichas y vuelve a derivar el costo al confirmar la asignación.
      await c.query('SELECT id FROM workspace WHERE id=1 FOR UPDATE');
      const findSale=async()=> (await c.query('SELECT data FROM reseller_sales WHERE id=$1',[input.id])).rows[0]?.data;
      const old=await findSale();
      if(old){const result=resendResellerSale(old,requested);await c.query('COMMIT');return result;}
      const {rows:[account]}=await c.query(resellerAccountProjection+' AND a.id=$1',[input.accountId]);
      const {rows:[reseller]}=await c.query('SELECT data FROM users WHERE id=$1 FOR SHARE',[input.resellerId]);
      const sale=make(input,account,reseller?.data,actor,today(),new Date().toISOString());
      const {rows:[record]}=await c.query(
        'INSERT INTO reseller_sales(id,reseller_id,account_id,created_at,data) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING data',
        [sale.id,sale.resellerId,sale.accountId,sale.createdAt,sale]);
      if(!record){
        const existing=await findSale();
        const result=existing?resendResellerSale(existing,requested):assignedAccountConflict();
        await c.query('COMMIT');return result;
      }
      await c.query('INSERT INTO audit(action,details) VALUES($1,$2)',['reseller-sale:assigned',{id:sale.id,by:sale.createdBy}]);
      await c.query('COMMIT');return record.data;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async getResellerSaleClient(owner,id){
    const {rows:[client]}=await this.pool.query(`SELECT c.name,c.phone FROM workspace AS w CROSS JOIN LATERAL jsonb_to_recordset(
      CASE jsonb_typeof(w.data->'clients') WHEN 'array' THEN w.data->'clients' ELSE '[]'::jsonb END) AS
      c(id text,"ownerId" text,name text,phone text) WHERE w.id=1 AND c."ownerId"=$1 AND c.id=$2 LIMIT 1`,[owner,id]);
    return client||null;
  }
  async readReconciliation(id){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const {rows:[w]}=await c.query(reconciliationStateSql);
      const {rows:[r]}=await c.query(reconciliationSaleSql,[id]);
      const out=await readReconciliationSnapshot(c,id,w.data,r?.data);
      await c.query('COMMIT');return out;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async saveReconciliation(id,actor,fn){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN');
      // Mismo orden que una asignación o liquidación: workspace, luego venta de revendedor.
      const {rows:[w]}=await c.query(reconciliationStateSql+' FOR UPDATE');
      const {rows:[r]}=await c.query(reconciliationSaleSql+' FOR UPDATE OF t',[id]);
      const {journal,linkedId,marker,view}=fn(await readReconciliationSnapshot(c,id,w.data,r?.data));
      if(journal)await c.query('INSERT INTO operations(id,idempotency_key,created_at,data) VALUES($1,$2,$3,$4)',
        [journal.id,journal.idempotencyKey,journal.date,journal]);
      if(linkedId)await c.query("UPDATE operations SET data=data||jsonb_build_object('resellerRecognition',$2::jsonb) WHERE id=$1",[linkedId,marker]);
      if(journal||linkedId){
        await c.query('UPDATE workspace SET revision=revision+1 WHERE id=1');
        await c.query('INSERT INTO audit(action,details) VALUES($1,$2)',
          ['reseller-sale:reconcile:'+view.status,{id,by:actor.id,operationId:view.operationId}]);
      }
      await c.query('COMMIT');return view;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async getResellerSale(id){
    return (await this.pool.query('SELECT data FROM reseller_sales WHERE id=$1',[id])).rows[0]?.data||null;
  }
  async createResellerSale(sale){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN');
      const inserted=await c.query('INSERT INTO reseller_sales(id,reseller_id,created_at,data) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING RETURNING data',[sale.id,sale.resellerId,sale.createdAt,sale]);
      const record=inserted.rows[0]?.data;
      let result;
      if(record){
        await c.query('INSERT INTO audit(action,details) VALUES($1,$2)',['reseller-sale:'+sale.status,{id:sale.id,by:sale.createdBy}]);
        result=record;
      }else{
        const {rows:[existing]}=await c.query('SELECT data FROM reseller_sales WHERE id=$1',[sale.id]);
        result=resendResellerSale(existing.data,sale);
      }
      await c.query('COMMIT');return result;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async settleResellerSale(id,actor,fn){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN');
      // El mismo orden que assignResellerSale: primero se bloquea Capital, luego la venta.
      const {rows:[w]}=await c.query('SELECT data,revision FROM workspace WHERE id=1 FOR UPDATE');
      const {rows:[r]}=await c.query('SELECT data FROM reseller_sales WHERE id=$1 FOR UPDATE',[id]);
      const {sale,journal}=fn(r?.data,w.data);
      if(sale!==r?.data){
        await checkReconciledEdit(c,id,r?.data,sale);
        if(journal){
          await c.query('INSERT INTO operations(id,idempotency_key,created_at,data) VALUES($1,$2,$3,$4)',
            [journal.id,journal.idempotencyKey,journal.date,journal]);
          await c.query('UPDATE workspace SET data=$1,revision=revision+1 WHERE id=1',[w.data]);
        }
        await c.query('UPDATE reseller_sales SET data=$2 WHERE id=$1',[id,sale]);
        const action=!r.data.supplierSettlement?'reseller-sale:settlement:'+sale.supplierSettlement.mode:'reseller-sale:settlement-edit';
        await c.query('INSERT INTO audit(action,details) VALUES($1,$2)',[action,{id,by:actor.id,...(journal?{operationId:journal.id}:{})}]);
      }
      await c.query('COMMIT');return sale;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async changeResellerSale(id,actor,fn){
    const c=await this.pool.connect();
    try{
      await c.query('BEGIN');
      const {rows:[r]}=await c.query('SELECT data FROM reseller_sales WHERE id=$1 FOR UPDATE',[id]);
      const next=fn(r?.data);
      if(next!==r?.data){
        await checkReconciledEdit(c,id,r?.data,next);
        await c.query('UPDATE reseller_sales SET data=$2 WHERE id=$1',[id,next]);
        const providerChanged=next.providerId!==r.data.providerId||next.providerName!==r.data.providerName;
        const centralSaleChanged=(next.centralSaleCents??null)!==(r.data.centralSaleCents??null);
        const action=(next.sellerEditVersion??0)!==(r.data.sellerEditVersion??0)?'reseller-sale:edited':
          next.sellerReviewRequired!==r.data.sellerReviewRequired?'reseller-sale:edit-reviewed':
          next.status!==r.data.status?'reseller-sale:'+next.status
          :providerChanged?'reseller-sale:provider':centralSaleChanged?'reseller-sale:central-price':'reseller-sale:cost';
        await c.query('INSERT INTO audit(action,details) VALUES($1,$2)',[action,{id,by:actor.id}]);
      }
      await c.query('COMMIT');return next;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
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
  constructor(){this.users=new Map();this.resellerSales=new Map();this.resellerSupport=new Map();this.budgetWithdrawals=new Map();this.archive=[];this.state=structuredClone(seed);this.state.operations=[];this.state.revision=0;this.tail=Promise.resolve();this.usage=0;this.adminSecurity=adminSecurityDefault();this.securityTail=Promise.resolve();this.loginAttempts=new Map();}
  async init(){}
  async readAdminSecurity(){return structuredClone(this.adminSecurity);}
  async changeAdminSecurity(fn){
    const run=this.securityTail.then(async()=>{const next=structuredClone(this.adminSecurity),result=await fn(next);this.adminSecurity=next;return result;});
    this.securityTail=run.catch(()=>{});return run;
  }
  async reserveLoginAttempt(bucket,limit,now){
    for(const [key,v] of this.loginAttempts)if(v.expiresAt<=now)this.loginAttempts.delete(key);
    const row=this.loginAttempts.get(bucket)||{count:0,expiresAt:now+900000};
    if(row.count>=limit)return false;
    row.count++;this.loginAttempts.set(bucket,row);return true;
  }
  async clearLoginAttempt(bucket){this.loginAttempts.delete(bucket);}

  async read(userId=null){
    const s=structuredClone(this.state);
    if(userId){const mine=new Set(s.operations.filter(o=>o.userId===userId).map(o=>o.id));s.operations=s.operations.filter(o=>mine.has(o.id)||mine.has(o.reverses));}
    return {...s,operationCount:s.operations.length};
  }
  budgetSalaryMicros(since=null){
    return [...this.budgetWithdrawals.values()].reduce((sum,row)=>row.category==='salary'&&budgetEntryInPeriod(row,since)?
      sum+BigInt(row.amountCents)*10_000n:sum,0n);
  }
  async readBudgetSalaryMicros(since=null){return this.budgetSalaryMicros(since);}
  async vaultFlowRevision(){return {revision:this.state.revision,hash:this.state.settings?.vaultFlowLinkHash};}
  async readFinanceBudget({history=false,resellers=false,vaultFlow=false}={}){
    const resellerReferences=resellers?[...this.resellerSales.values()].filter(r=>r.retailCents>0&&['reported','confirmed'].includes(r.status))
      .map(({id,date,product,serviceType,resellerName,status,retailCents,centralSaleCents,supplierCostCents})=>
        ({id,date,product,serviceType,resellerName,status,retailCents,centralSaleCents,supplierCostCents})):[];
    return structuredClone({state:{financeBaseline:this.state.financeBaseline,financeRecoveryFrom:this.state.financeRecoveryFrom,loans:this.state.loans,...(vaultFlow?{revision:this.state.revision,settings:{rate:this.state.settings.rate,vaultFlowLinkHash:this.state.settings.vaultFlowLinkHash},wallets:this.state.wallets.map(({currency,balance,basisUSDT,providerId,archived})=>({currency,balance,basisUSDT,providerId,archived}))}:{})},operations:this.state.operations,
      withdrawals:[...this.budgetWithdrawals.values()],resellerReferences});
  }
  async createBudgetWithdrawal(input,actor){
    const run=this.tail.then(()=>{
      if(this.state.operations.some(o=>o.idempotencyKey===BUDGET_EXPENSE_KEY_PREFIX+input.id))repeatBudgetWithdrawal({},input);
      const old=this.budgetWithdrawals.get(input.id);
      if(old)return structuredClone(repeatBudgetWithdrawal(old,input));
      const record={...input,createdAt:new Date().toISOString()};
      this.budgetWithdrawals.set(input.id,structuredClone(record));return structuredClone(record);
    });
    this.tail=run.catch(()=>{});return run;
  }
  async readComboPlans(){return structuredClone(this.state.comboPlans||[]);}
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
  async operation(command,key,actor=null){return this.change('operation',null,s=>{if(command.renewalAccountId!==undefined&&!s.operations.some(o=>o.idempotencyKey===key)&&[...this.resellerSales.values()].some(o=>o.accountId===command.renewalAccountId))throw Error('Esta ficha está asignada a un revendedor. Registra su renovación por el flujo de reventa.');if(command.type==='budget_expense'&&this.budgetWithdrawals.has(key.slice(BUDGET_EXPENSE_KEY_PREFIX.length)))throw Error('El formulario ya está registrado en otro modo.');if(command.type==='budget_expense'&&command.budgetAlreadyIncluded===true&&!s.operations.some(o=>o.idempotencyKey===key)&&[...this.budgetWithdrawals.values()].some(o=>o.category===command.budgetCategory&&o.date===command.budgetDate&&BigInt(o.amountCents)*10_000n===units(command.budgetAmountBOB)&&o.purpose===command.note))throw Error('Ya existe un gasto de presupuesto con la misma fecha, rubro, importe y motivo.');const r=applyOperation(s,command,{id:randomUUID(),idempotencyKey:key,date:new Date().toISOString(),businessDate:today(),userId:actor?.id,userName:actor?.name,budgetSalaryMicros:takesSalary(command)?this.budgetSalaryMicros(s.financeBaseline?.date):0n});s.inventory=r.state.inventory||s.inventory||[];s.loans=r.state.loans||s.loans||[];s.financeBaseline=r.state.financeBaseline||s.financeBaseline||null;s.accounts=r.state.accounts||s.accounts||[];s.wallets=r.state.wallets;s.providers=r.state.providers;s.clients=r.state.clients||s.clients||[];s.operations=r.state.operations;return {ok:true,duplicate:r.duplicate,id:r.operation.id};},actor);}
  async completeSalePrice(id,price,actor){return this.change('sale:complete-price',null,s=>{
    if(s.operations.some(o=>o.reverses===id))throw Error('Esta venta está anulada.');
    const i=s.operations.findIndex(o=>o.id===id),result=completeHistoricalSalePrice(s.operations[i],price,new Date().toISOString());
    s.operations[i]=result.operation;return {ok:true,duplicate:result.duplicate,id};
  },actor);}
  async createResellerSupport(input){
    const existing=this.resellerSupport.get(input.id);
    if(existing)return {ticket:existing.resellerId===input.resellerId?structuredClone(existing):null,created:false};
    const sale=this.resellerSales.get(input.saleId);
    if(!sale||sale.resellerId!==input.resellerId||sale.retailCents==null)return {ticket:null,created:false};
    const ticket={...input,context:supportSaleContext(sale)};
    this.resellerSupport.set(ticket.id,structuredClone(ticket));return {ticket,created:true};
  }
  async listResellerSupport(owner=null){
    return structuredClone([...this.resellerSupport.values()].filter(t=>owner===null||t.resellerId===owner)
      .sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id)));
  }
  async setResellerSupportNotice(id,notice){
    const ticket=this.resellerSupport.get(id);if(ticket)ticket.notice=notice;
  }
  async listResellerSales(owner=null){
    return structuredClone([...this.resellerSales.values()].filter(s=>owner===null||s.resellerId===owner)
      .map(({sealed,original,...s})=>({...s,hasPassword:!!sealed})).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id)));
  }
  async listResellerSalesForUserTotals(month=''){
    return [...this.resellerSales.values()].filter(s=>['reported','confirmed'].includes(s.status)&&s.retailCents!=null&&(!month||s.date?.slice(0,7)===month))
      .map(({resellerId,date,status,retailCents,wholesaleCents})=>({resellerId,date,status,retailCents,wholesaleCents}));
  }
  async readResellerSaleSuppliers(accountIds=[]){
    const ids=new Set(accountIds);
    return {
      providers:(this.state.providers||[]).map(p=>({id:p.id,name:p.name,archived:p.archived,walletCurrency:eligibleSupplierWallet(this.state,p)?.currency??null}))
        .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id)),
      accounts:(this.state.accounts||[]).filter(a=>ids.has(a.id)).map(({id,providerId,providerName})=>({id,providerId,providerName})),
    };
  }
  async listAssignableResellerAccounts(){
    const taken=new Set([...this.resellerSales.values()].map(s=>s.accountId).filter(Boolean)),day=today();
    return structuredClone((this.state.accounts||[]).filter(a=>isAssignableAccount(a,day)&&!taken.has(a.id))
      .sort((a,b)=>a.product.localeCompare(b.product)||a.id.localeCompare(b.id)));
  }
  async assignResellerSale(input,actor,make){
    const run=this.tail.then(()=>{
      const old=this.resellerSales.get(input.id);
      if(old)return structuredClone(resendResellerSale(old,{createdBy:actor.id,original:input}));
      const sale=make(input,(this.state.accounts||[]).find(a=>a.id===input.accountId),
        this.users.get(input.resellerId),actor,today(),new Date().toISOString());
      if([...this.resellerSales.values()].some(s=>s.accountId===input.accountId))assignedAccountConflict();
      this.resellerSales.set(sale.id,structuredClone(sale));return structuredClone(sale);
    });
    this.tail=run.catch(()=>{});return run;
  }
  async getResellerSaleClient(owner,id){
    const c=(this.state.clients||[]).find(c=>c.ownerId===owner&&c.id===id);
    return c?{name:c.name,phone:c.phone}:null;
  }
  async readReconciliation(id){
    return structuredClone({sale:this.resellerSales.get(id),state:this.state,operations:this.state.operations,
      archived:this.archive.some(o=>o.resellerRecognition?.resellerSaleId===id)});
  }
  async saveReconciliation(id,actor,fn){
    const run=this.tail.then(()=>{
      const {journal,linkedId,marker,view}=fn(structuredClone({sale:this.resellerSales.get(id),state:this.state,operations:this.state.operations,
        archived:this.archive.some(o=>o.resellerRecognition?.resellerSaleId===id)}));
      if(journal)this.state.operations.push(journal);
      if(linkedId)this.state.operations.find(o=>o.id===linkedId).resellerRecognition=marker;
      if(journal||linkedId)this.state.revision++;
      return structuredClone(view);
    });
    this.tail=run.catch(()=>{});return run;
  }
  checkReconciledEdit(id,before,after){
    if(!recognitionFieldChanges(before,after))return;
    const op=this.state.operations.find(o=>o.resellerRecognition?.resellerSaleId===id);
    if(op&&!this.state.operations.some(o=>o.reverses===op.id))throw Error('El cobro ya está contabilizado. Primero revisa la venta vinculada en Central.');
  }
  async getResellerSale(id){return structuredClone(this.resellerSales.get(id)||null);}
  async createResellerSale(sale){
    const old=this.resellerSales.get(sale.id);
    if(old)return structuredClone(resendResellerSale(old,sale));
    this.resellerSales.set(sale.id,structuredClone(sale));return structuredClone(sale);
  }
  async settleResellerSale(id,actor,fn){
    const run=this.tail.then(()=>{
      const current=this.resellerSales.get(id),state=structuredClone(this.state);
      const {sale,journal}=fn(current,state);
      if(sale!==current){
        this.checkReconciledEdit(id,current,sale);
        if(journal){state.operations.push(journal);state.revision++;this.state=state;}
        this.resellerSales.set(id,structuredClone(sale));
      }
      return structuredClone(sale);
    });
    this.tail=run.catch(()=>{});return run;
  }
  async changeResellerSale(id,actor,fn){
    const old=this.resellerSales.get(id),next=fn(old);
    if(next!==old){this.checkReconciledEdit(id,old,next);this.resellerSales.set(id,structuredClone(next));}
    return structuredClone(next);
  }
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
