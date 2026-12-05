import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';

function keyFrom(secret){
  if(typeof secret!=='string'||secret.length<32)throw Error('SESSION_SECRET debe tener al menos 32 caracteres para proteger las credenciales.');
  return createHash('sha256').update(secret,'utf8').digest();
}
export function sealIntegrationSecret(value,secret){
  const plain=String(value||'');
  if(!plain)throw Error('Introduce una clave API.');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyFrom(secret),iv);
  const encrypted=Buffer.concat([cipher.update(plain,'utf8'),cipher.final()]);
  return {version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')};
}
export function openIntegrationSecret(record,secret){
  if(!record||record.version!==1)throw Error('La credencial guardada no tiene un formato válido.');
  try{
    const decipher=createDecipheriv('aes-256-gcm',keyFrom(secret),Buffer.from(record.iv,'base64'));
    decipher.setAuthTag(Buffer.from(record.tag,'base64'));
    return Buffer.concat([decipher.update(Buffer.from(record.data,'base64')),decipher.final()]).toString('utf8');
  }catch{throw Error('No se pudo descifrar la credencial. Comprueba que SESSION_SECRET no haya cambiado.');}
}
