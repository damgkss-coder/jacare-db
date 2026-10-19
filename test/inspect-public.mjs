import {parseHTML} from 'linkedom';
for(const url of ['https://gudfy.com/cuentas/netflix','https://premium-latam-31.marketflixmedia.com/search?page=1','https://www.discountzar.com/']){
 const r=await fetch(url,{signal:AbortSignal.timeout(15000)});const html=await r.text();const {document}=parseHTML(html);
 console.log('\nURL',url,'STATUS',r.status,'BYTES',html.length);
 console.log('SCRIPTS', [...document.querySelectorAll('script')].map(s=>({type:s.type,id:s.id,src:s.src,len:s.textContent.length})).slice(-10));
 const links=[...document.querySelectorAll('a')].filter(a=>/product|oferta|listing/i.test(a.getAttribute('href')||''));
 console.log('PRODUCT ANCHORS',links.slice(0,3).map(a=>a.outerHTML.slice(0,1400)));
 const prices=[...document.querySelectorAll('span,p,div')].filter(e=>e.children.length===0&&/\$\s*\d|\d[.,]\d{2}\s*(USD|BOB|Bs)/.test(e.textContent));
 console.log('PRICE PARENTS',prices.slice(0,3).map(e=>e.parentElement.parentElement.outerHTML.slice(0,2200)));
}
