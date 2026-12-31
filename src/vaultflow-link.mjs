import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {capital,units,decimal} from './ledger.mjs';
import {financialReport} from './finance.mjs';
import {financeBudgetView} from './finance-budget.mjs';
const digest=s=>createHash('sha256').update(s).digest('hex');
export const validToken=(token,hash)=>typeof token==='string'&&/^[A-Za-z0-9_-]{43}$/.test(token)&&typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)&&timingSafeEqual(Buffer.from(digest(token)),Buffer.from(hash));
export const newToken=()=>{const token=randomBytes(32).toString('base64url');return {token,hash:digest(token)};};
export function snapshot(state, operations, quote, now=new Date(), withdrawals=[]) {
 const rate=quote?.rate&&!quote.stale?quote.rate:state.settings.rate;
 // capital() counts credits acquired at basis; filter archived wallets, not income.
 const c=capital({...state,wallets:state.wallets.filter(w=>!w.archived)},rate);
 const f=financialReport(state,operations);
 // Match the accumulated Control financiero balances (including already-paid and legacy notes).
 const {budget}=financeBudgetView({state,operations,withdrawals});
 const budgetAvailableBOB=Object.fromEntries(Object.entries(budget).map(([key,row])=>[key,decimal(BigInt(Math.round(row.availableBs*100))*10000n)]));
 const salaryBOB=units(budgetAvailableBOB.salary.startsWith('-')?'0':budgetAvailableBOB.salary);
 const rateUnits=units(rate),book=units(c.totalUSDT);
 const salaryEquivalent=(salaryBOB*1000000n+rateUnits/2n)/rateUnits;
 const excluded=salaryEquivalent>book?book:salaryEquivalent;
 return {schema:'jacare.vaultflow.snapshot',version:1,asOf:now.toISOString(),
  bookCapitalUSDT:c.totalUSDT,recoveryCapitalUSDT:decimal(book-excluded),salaryExcludedUSDT:decimal(excluded),budgetAvailableBOB,rateBOBPerUSDT:rate,rateSource:quote?.rate&&!quote.stale?'Binance P2P':'Tasa comercial de Central',
  sales:f.totalSales,incomeBOB:f.incomeBOB,profitBOB:f.profitBOB,recoveryBOB:f.projectedRecoveryBOB,confirmedRecoveryBOB:f.recoveryBOB,recoveryFrom:f.recoveryPolicy};
}
