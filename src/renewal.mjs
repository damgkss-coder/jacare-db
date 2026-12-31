import {validDate} from './inventory.mjs';
import {normalizeRenewability} from './renewability.mjs';

// Renovar es un nuevo cobro/costo de la misma ficha, nunca una segunda ficha.
export function prepareRenewal(state,c,today){
 if(c.type!=='sale'||c.historical||c.items!==undefined||c.inventoryId||c.loanId||Number(c.quantity??1)!==1)
  throw Error('Registra una renovación individual, sin mezclarla con otra venta.');
 const a=(state.accounts||[]).find(a=>a.id===c.renewalAccountId);
 if(!a||a.archived||a.cancelled||a.personal||(a.ownerId&&a.ownerId!=='admin'))throw Error('Cuenta comercial no disponible.');
 if(a.inventoryId)throw Error('Renueva primero la cuenta completa de inventario; no dupliques el costo de un perfil asignado.');
 if(normalizeRenewability(a.renewability)==='no'||!validDate(a.expiresAt))throw Error('Esta cuenta no está registrada como renovable con vencimiento.');
 if(c.confirmRenewal!==true)throw Error('Confirma la renovación del proveedor y el cobro recibido.');
 if(a.expiresAt!==c.expectedExpiresAt||(a.lastRenewalId||'')!==(c.expectedLastRenewalId||'')||(a.updatedAt||'')!==(c.expectedUpdatedAt||''))
  throw Error('La ficha cambió o ya fue renovada. Actualiza y revisa su vencimiento.');
 if(!validDate(c.expiresAt)||c.expiresAt<=a.expiresAt||c.expiresAt<=today)throw Error('El nuevo vencimiento debe ser posterior al vencimiento actual y a hoy.');
 if(!a.providerId||a.providerId!==c.providerId)throw Error('Verifica el distribuidor de la ficha antes de renovar.');
 return {account:a,command:{...c,client:{...a.client},product:a.product,serviceType:a.accountType,renewability:'yes',quantity:1}};
}
export function applyRenewal(account,op,today){
 op.renewalAccountId=account.id;
 op.renewalPrevious={purchasedAt:account.purchasedAt,expiresAt:account.expiresAt,renewability:normalizeRenewability(account.renewability),lastRenewalId:account.lastRenewalId||''};
 // Conservar el costo original, el código, el perfil y todos los accesos.
 account.purchasedAt=today;account.expiresAt=op.expiresAt;account.renewability='yes';
 account.lastRenewalId=op.id;account.updatedAt=op.date;
}
export function reverseRenewal(state,target,now){
 const a=state.accounts?.find(a=>a.id===target.renewalAccountId);
 const prev=target.renewalPrevious;
 if(!a||!prev||a.lastRenewalId!==target.id)throw Error('Anula primero la renovación más reciente de esta cuenta.');
 if(a.expiresAt!==target.expiresAt||a.purchasedAt!==target.saleDate)throw Error('La vigencia de la ficha fue editada después de renovar. Revisa sus fechas antes de anular.');
 a.purchasedAt=prev.purchasedAt;a.expiresAt=prev.expiresAt;a.renewability=prev.renewability;
 if(prev.lastRenewalId)a.lastRenewalId=prev.lastRenewalId;else delete a.lastRenewalId;
 a.updatedAt=now;
}
export function validateRenewal(op,state){
 if(op.renewalAccountId===undefined&&op.renewalPrevious===undefined)return;
 const prev=op.renewalPrevious,a=state.accounts?.find(a=>a.id===op.renewalAccountId);
 if(op.type!=='sale'||op.historical||op.comboItems||op.inventoryId||op.pricePending||op.quantity!==1||!a||a.personal||
   !prev||!validDate(prev.purchasedAt)||!validDate(prev.expiresAt)||prev.expiresAt<prev.purchasedAt||
   !['yes','unknown'].includes(prev.renewability)||typeof prev.lastRenewalId!=='string'||
   !validDate(op.saleDate)||!validDate(op.expiresAt)||op.expiresAt<=prev.expiresAt||op.expiresAt<=op.saleDate||op.entries.length!==2)
  throw Error('Registro de renovación inválido.');
}
