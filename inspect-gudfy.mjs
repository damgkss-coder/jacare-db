import {parseHTML} from 'linkedom';const html=await (await fetch('https://gudfy.com/cuentas/netflix')).text();const {document}=parseHTML(html);
const p=document.querySelector('.mp-price-main');let ancestor=p;for(let i=0;i<5&&ancestor;i++){console.log('ANCESTOR',i,ancestor.tagName,ancestor.className);ancestor=ancestor.parentElement;}
console.log(p.closest('article').outerHTML.slice(0,16000));
