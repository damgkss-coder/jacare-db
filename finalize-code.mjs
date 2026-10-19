import fs from 'node:fs';
const file=new URL('public/app.js',import.meta.url);let s=fs.readFileSync(file,'utf8');
const observations=`function observationsHTML(){
 const rows=activeProviders().filter(p=>!providerFilter||p.id===providerFilter).flatMap(p=>(p.scan?.candidates||[]).map((c,index)=>({...c,provider:p,index}))).filter(c=>(c.product+' '+c.variant+' '+c.provider.name).toLowerCase().includes(search.toLowerCase()));
 if(!rows.length)return '';
 return '<h3>Observaciones públicas recientes · por confirmar</h3><div class="table-wrap"><table><thead><tr><th>Servicio / distribuidor</th><th>Modalidad / plazo</th><th>Garantía / vendedor</th><th>Precio observado</th><th></th></tr></thead><tbody>'+rows.map(c=>'<tr><td class="wide"><b>'+esc(c.product)+'</b><small>'+esc(c.provider.name)+' · '+date(c.provider.scan.checkedAt)+'</small></td><td class="wide">'+esc(c.variant)+'<small>'+esc(c.duration??'—')+' '+esc(c.unit||'pendiente')+'</small></td><td class="wide">'+esc(c.guarantee)+'<small>'+esc(c.seller||'Sin vendedor especificado')+'</small></td><td>'+(c.price==null?esc(c.priceLabel||'Precio pendiente'):money(c.price)+' '+currency(c.currency))+'</td><td>'+button('candidate','Revisar / guardar',c.provider.id,'data-index="'+c.index+'"')+'</td></tr>').join('')+'</tbody></table></div><p class="help">Solo las páginas revisadas. Precios «desde» pueden requerir varias unidades; no se copian como costo unitario.</p>';
}
`;
s=s.replace('function providersView(){',observations+'\nfunction providersView(){');
s=s.replace('<p class="help">${rows.length} opciones', '${observationsHTML()}<p class="help">${rows.length} opciones');
s=s.replace('${money(c.price)} ${currency(c.currency)} · condiciones por confirmar','${c.price==null?esc(c.priceLabel||\'Precio pendiente\'):money(c.price)+\' \'+currency(c.currency)} · ${esc(c.variant||\'Condiciones por confirmar\')}');
fs.writeFileSync(file,s);
const pkgFile=new URL('package.json',import.meta.url),pkg=JSON.parse(fs.readFileSync(pkgFile));pkg.packageManager='pnpm@11.25.0';fs.writeFileSync(pkgFile,JSON.stringify(pkg,null,2)+'\n');
