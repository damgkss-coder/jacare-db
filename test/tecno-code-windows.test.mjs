import test from 'node:test';
import assert from 'node:assert/strict';
import {askWindowsLinkCode} from '../scripts/browser-bot/tecno-code-windows.mjs';
const fixture='jct_'+'z'.repeat(43);
test('diálogo privado acepta un código y no lo pasa por argumentos ni lo imprime',()=>{
  const result=askWindowsLinkCode({root:'C:\\Windows',run:(binary,args,opts)=>{
    assert.equal(binary,'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.deepEqual(args.slice(0,4),['-NoProfile','-NonInteractive','-STA','-EncodedCommand']);
    const script=Buffer.from(args[4],'base64').toString('utf16le');
    assert.match(script,/UseSystemPasswordChar = \$true/);
    assert.match(script,/\$paste\.Add_Click/);
    assert.ok(!script.includes(fixture));
    assert.deepEqual(opts.stdio,['ignore','pipe','ignore']);
    return fixture;
  }});
  assert.equal(result,fixture);
});
test('cancelación, formato inválido y error de Windows no exponen texto',()=>{
  assert.equal(askWindowsLinkCode({run:()=>''}),null);
  assert.equal(askWindowsLinkCode({run:()=>fixture+'\nextra'}),null);
  assert.throws(()=>askWindowsLinkCode({run:()=>{throw Error(fixture);}}),err=>!err.message.includes(fixture)&&/ventana/.test(err.message));
});
