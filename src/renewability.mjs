export function normalizeRenewability(value){
 if(value===undefined||value===null||value==='')return 'unknown';
 if(!['yes','no','unknown'].includes(value))throw Error('La opción de renovación no es válida.');
 return value;
}
