import {seed} from '../src/store.mjs';import {scanProvider} from '../src/providers.mjs';import fs from 'node:fs/promises';
const results=[];
for(const provider of seed.providers){const result=await scanProvider(provider);results.push({provider:provider.name,url:provider.url,status:result.status,message:result.message,candidates:result.candidates.length});console.log(provider.name+': '+result.status+' · '+result.candidates.length+' candidatos');}
await fs.writeFile(new URL('../COMPATIBILIDAD.json',import.meta.url),JSON.stringify({reviewDate:'2026-10-19',environment:'Prueba HTTP desde el equipo de desarrollo; pendiente verificar desde Render.',results},null,2));
