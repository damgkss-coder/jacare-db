import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {capital,units,decimal} from './ledger.mjs';
import {financialReport} from './finance.mjs';
const digest=s=>createHash('sha256').update(s).digest('hex');
export const validToken=(token,hash)=>typeof token==='string'&&/^[A-Za-z0-9_-]{43}$/.test(token)&&typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)&&timingSafeEqual(Buffer.from(digest(token)),Buffer.from(hash));
export const newToken=()=>{const token=randomBytes(32).toString('base64url');return {token,hash:digest(token)};};
export function snapshot(state, operations, quote, now=new Date()) {
 const rate=quote?.rate&&!quote.stale?quote.rate:state.settings.rate;
 // capital() counts credits acquired at basis; filter archived wallets, not income.
 const c=capital({...state,wallets:state.wallets.filter(w=>!w.archived)},rate);
 const f=financialReport(state,operations);
 return {schema:'jacare.vaultflow.snapshot',version:1,asOf:now.toISOString(),
  bookCapitalUSDT:c.totalUSDT,rateBOBPerUSDT:rate,rateSource:quote?.rate&&!quote.stale?'Binance P2P':'Tasa comercial de Central',
  sales:f.totalSales,incomeBOB:f.incomeBOB,profitBOB:f.profitBOB,recoveryBOB:f.projectedRecoveryBOB,confirmedRecoveryBOB:f.recoveryBOB,recoveryFrom:f.recoveryPolicy};
}
