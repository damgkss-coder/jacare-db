(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const toggle=$('#ai-toggle'),panel=$('#ai-panel'),close=$('#ai-close'),log=$('#ai-messages');
  const form=$('#ai-form'),input=$('#ai-question'),send=$('#ai-send'),progress=$('#ai-progress');
  if(!toggle||!panel||!close||!log||!form||!input||!send||!progress)return;
  let owner=null,generation=0,busy=false,call=null;
  const turns=[];
  const maxTurns=6,maxVisible=31;
  const intro='Pregunta por las ofertas registradas, el inventario propio o las cifras del negocio. Indicaré cuándo se comprobó la disponibilidad externa.';
  const element=(tag,className,content)=>{
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(content!=null)node.textContent=content;
    return node;
  };
  function inline(target,text){
    // Format only a small safe subset; all input remains text, never HTML or links.
    for(const part of text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)){
      if(!part)continue;
      if(part.startsWith('**')&&part.endsWith('**')&&part.length>4)target.append(element('strong','',part.slice(2,-2)));
      else if(part.startsWith('`')&&part.endsWith('`')&&part.length>2)target.append(element('code','',part.slice(1,-1)));
      else target.append(document.createTextNode(part));
    }
  }
  function format(target,text){
    let blocks=[],activeList=null;
    const flush=()=>{if(!blocks.length)return;const p=element('p');inline(p,blocks.join('\n'));target.append(p);blocks=[];};
    for(const raw of text.slice(0,12000).split(/\r?\n/).slice(0,130)){
      const line=raw.trim(),bullet=/^([-*•]|\d+[.)])\s+(.+)$/.exec(line),heading=/^#{1,4}\s+(.+)$/.exec(line);
      if(bullet){
        flush();const listTag=/^\d/.test(bullet[1])?'OL':'UL';
        if(activeList?.tagName!==listTag){activeList=element(listTag.toLowerCase());target.append(activeList);}
        const li=element('li');inline(li,bullet[2]);activeList.append(li);
      }else{
        activeList=null;
        if(!line)flush();
        else if(heading){flush();const h=element('p','ai-answer-heading');inline(h,heading[1]);target.append(h);}
        else blocks.push(line);
      }
    }
    flush();
  }
  function add(kind,text){
    const item=element('article','ai-bubble ai-bubble--'+kind);
    const by=({user:'Tú',model:'Gemini',error:'No se completó la consulta'})[kind];
    item.append(element('span','ai-byline',by));
    const content=element('div','ai-copy');
    if(kind==='model')format(content,text);else content.textContent=text;
    item.append(content);log.append(item);
    while(log.children.length>maxVisible)log.firstElementChild.remove();
    log.scrollTop=log.scrollHeight;
  }
  function pending(value){
    busy=value;send.disabled=value;progress.hidden=!value;form.setAttribute('aria-busy',String(value));
  }
  function expanded(open,focus=true){
    panel.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    toggle.setAttribute('aria-label',open?'Minimizar Gemini':'Abrir Gemini');
    if(focus)(open?input:toggle).focus();
  }
  function setSession(id,request){
    const next=id||null;
    if(next!==owner){
      generation++;turns.length=0;input.value='';log.replaceChildren();pending(false);expanded(false,false);owner=next;
      if(owner)add('model',intro);
    }
    call=owner&&typeof request==='function'?request:null;
    toggle.hidden=!owner;
  }
  toggle.addEventListener('click',()=>{if(owner)expanded(panel.hidden);});
  close.addEventListener('click',()=>expanded(false));
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();expanded(false);}});
  input.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){e.preventDefault();form.requestSubmit();}
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const question=input.value.trim();
    if(!call||!owner||busy||!question)return;
    const receivedGeneration=generation,history=turns.slice(-maxTurns);
    add('user',question);input.value='';pending(true);
    try{
      const response=await call({question,history});
      if(receivedGeneration!==generation)return;
      const answer=typeof response?.answer==='string'?response.answer.trim().slice(0,12000):'';
      if(!answer)throw Error('Gemini no devolvió texto. Puedes enviar la consulta nuevamente.');
      add('model',answer);
      turns.push({role:'user',text:question.slice(0,850)},{role:'model',text:answer.slice(0,1200)});
      if(turns.length>maxTurns)turns.splice(0,turns.length-maxTurns);
    }catch(err){
      if(receivedGeneration!==generation)return;
      add('error',String(err?.message||'No se pudo completar la consulta. Reintenta en un momento.'));
      if(!input.value)input.value=question;
    }finally{
      if(receivedGeneration===generation){pending(false);log.scrollTop=log.scrollHeight;}
    }
  });
  window.jacareChat=Object.freeze({setSession});
})();
