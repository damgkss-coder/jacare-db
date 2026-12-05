import test from 'node:test';
import assert from 'node:assert/strict';
import {sealIntegrationSecret,openIntegrationSecret} from '../src/integration-secrets.mjs';

const secret='secret-de-prueba-con-32-caracteres-minimo-y-mas';

test('cifra y descifra una credencial sin almacenarla como texto',()=>{
 const apiKey='tgb_fake_test_key_1234567890';
 const sealed=sealIntegrationSecret(apiKey,secret);
 assert.notEqual(sealed.data,Buffer.from(apiKey).toString('base64'));
 assert.equal(openIntegrationSecret(sealed,secret),apiKey);
});
test('rechaza credenciales manipuladas y claves maestras distintas',()=>{
 const sealed=sealIntegrationSecret('api-key-demo',secret);
 assert.throws(()=>openIntegrationSecret({...sealed,data:Buffer.from('otra').toString('base64')},secret));
 assert.throws(()=>openIntegrationSecret(sealed,'otra-clave-maestra-tambien-muy-larga-para-prueba'));
});
test('exige una clave maestra suficientemente larga',()=>{
 assert.throws(()=>sealIntegrationSecret('key','corta'),/SESSION_SECRET/);
});
