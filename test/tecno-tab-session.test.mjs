import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTecnoTab} from '../scripts/browser-bot/collect.mjs';
test('Tecno tab-local state is bounded and ignores direct password and verification keys',()=>{
  assert.deepEqual(normalizeTecnoTab([['auth.session','fixture'],['password','never'],['login:password','never'],['2fa-otp','never'],['code_verifier','never'],['invalid key','never'],['good',null]]),[['auth.session','fixture']]);
  assert.deepEqual(normalizeTecnoTab(Array.from({length:37},(_,i)=>['k'+i,'demo'])),[]);
  assert.deepEqual(normalizeTecnoTab([['k','x'.repeat(19000)]]),[]);
});
