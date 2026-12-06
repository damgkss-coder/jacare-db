// Administración del catálogo de venta. No interpreta stock externo como inventario propio.
export function createShopAdmin({api,openModal,toast,reload,modal}){
  const doc=modal.ownerDocument;
  const node=(tag,text='',attrs={})=>{
    const el=doc.createElement(tag);
    if(text)el.textContent=String(text);
    for(const [key,value] of Object.entries(attrs))if(value!==null&&value!==false)el.setAttribute(key,value===true?'':String(value));
    return el;
  };
  const btn=(text,action,cls='')=>{
    const b=node('button',text,{type:'button',class:cls});
    b.addEventListener('click',action);return b;
  };
  const msg=(text,cls='help')=>node('p',text,{class:cls});
  const records=v=>Array.isArray(v)?v:[];
  const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
  const allowedModes=['stock','on_request'];
  const modes=new Map([['on_request','Bajo pedido · disponibilidad por confirmar'],['stock','Inventario propio']]);
  const states=new Map([['connected','API comprobada'],['partial','API comprobada parcialmente'],['error','Error de conexión'],['authentication','Autenticación pendiente'],['missing','Sin credenciales'],['configured','Configurada; sin comprobación'],['manual','Revisión manual']]);
  const nameOf=(item,fallback)=>item?.name||fallback;
  const option=(key,label)=>node('option',label,{value:key});
  const visiblyMounted=root=>modal.open&&modal.contains(root);
  const readableError=e=>typeof e?.message==='string'&&e.message?e.message:'No se pudo completar la solicitud.';
  let sequence=0;
  const getState=()=>api('shop/admin');

  function showError(root,error){
    if(!visiblyMounted(root))return;
    root.replaceChildren(msg(readableError(error),'error'),btn('Volver a cargar',()=>open(),'primary'));
  }
  async function open(){
    const call=++sequence;
    openModal('Editor de JACARE SHOP','<section id="shop-admin-panel" aria-label="Editor del catálogo"></section>');
    const root=modal.querySelector('#shop-admin-panel');if(!root)return;
    root.append(msg('Cargando el catálogo de administración…'));
    try{
      const data=await getState();
      if(call===sequence&&visiblyMounted(root))render(root,data);
    }catch(error){if(call===sequence)showError(root,error);}
  }
  function render(root,data){
    if(!visiblyMounted(root))return;
    const listings=records(data.listings),providers=records(data.providers),integrations=records(data.configuredIntegrations);
    const live=listings.filter(l=>l.published===true).length;
    const notice=node('div','',{class:'notice'+(data.enabled===true?'':' warning')});
    notice.append(msg(data.enabled===true?'Tienda pública habilitada. Solo son visibles las fichas marcadas como publicadas.':'Tienda pública deshabilitada. Las fichas pueden prepararse aquí, pero los clientes no las verán.'),msg('Publicar un producto bajo pedido no confirma disponibilidad. El stock informado por un proveedor no es inventario propio.'));
    root.replaceChildren(notice);
    const listingSection=node('section','',{class:'panel gap'});
    const listingTitle=node('div','',{class:'panel-top'});
    listingTitle.append(node('h3','Fichas de venta'),btn('＋ Nueva ficha',()=>edit(root,data,null),'primary'));
    listingSection.append(listingTitle,msg(live+' marcadas para publicar · '+(listings.length-live)+' en borrador'));
    if(!listings.length)listingSection.append(msg('Aún no hay fichas. Crea una manualmente o prepara borradores desde un proveedor.'));
    for(const listing of listings){
      const row=node('div','',{class:'row'}),info=node('div');
      info.append(node('strong',nameOf(listing,'Sin nombre')));
      const price=listing.price==null||listing.price===''?'Precio por definir':String(listing.price)+' '+String(listing.currency||'');
      info.append(node('small',(listing.published===true?'Marcada para publicar':'Borrador')+' · '+(modes.get(listing.mode)||'Modalidad pendiente')+' · '+price));
      row.append(info,btn('Editar',()=>edit(root,data,listing)));
      listingSection.append(row);
    }
    root.append(listingSection);

    const sourcing=node('section','',{class:'panel gap'});
    sourcing.append(node('h3','Borradores por proveedor'),
      msg('Las ofertas ya importadas pueden crear fichas bajo pedido en borrador. Asigna tú el precio de venta antes de publicar. No se consultan catálogos en tiempo real ni se hacen compras.'),
      msg(integrations.length?'API configuradas: '+integrations.map(x=>nameOf(x,'API sin nombre')).join(', ')+'. Una API guardada no confirma su vínculo al proveedor.':'No hay integraciones genéricas configuradas para mostrar.'),
    );
    const result=node('p','',{class:'help',role:'status', 'aria-live':'polite'});
    const actions=[];
    if(!providers.length)sourcing.append(msg('No hay proveedores con ofertas guardadas.'));
    for(const provider of providers){
      const row=node('div','',{class:'row'}),info=node('div');
      const link=integrations.find(i=>i.id===provider.integrationId);
      const linkedName=link?.name||(provider.integrationKind==='canboso'?'Canboso':'');
      const label=(states.get(provider.apiStatus)||'Sin API vinculada o sin verificar')+(linkedName?' · '+linkedName:'');

      const eligible=count(provider.offers), observed=count(provider.observationCount);
      info.append(node('strong',nameOf(provider,'Proveedor sin nombre')),
        node('small',eligible+' ofertas importadas · '+observed+' observaciones · '+label));
      const create=btn('Crear borradores',()=>commit(root,{action:'shop/admin/drafts',body:{revision:data.revision,providerId:provider.id},controls:actions,status:result,summary:r=>{
        const created=count(r?.created),skipped=count(r?.skipped);
        return created+' borradores creados'+(skipped?' · '+skipped+' ofertas omitidas':'')+'. No se publicó nada.';
      }}));
      actions.push({el:create,disabled:!eligible||!provider.id});
      create.disabled=!eligible||!provider.id;
      row.append(info,create);
      const available=integrations.filter(i=>i.id!=='canboso-native'||provider.integrationKind==='canboso'||/^sunny[ -]*capcut$/i.test((provider.name||'').trim()));
      if(available.length){
        const holder=node('label','API para actualizar');
        const choice=node('select','',{'aria-label':'API para '+nameOf(provider,'proveedor')});
        choice.append(option('','Selecciona una integración'));
        for(const integration of available)choice.append(option(integration.id,nameOf(integration,'API sin nombre')));
        choice.value=provider.integrationKind==='canboso'?'canboso-native':provider.integrationId||'';
        const sync=btn('Actualizar catálogo API',()=>{
          const chosen=choice.value;if(!available.some(x=>x.id===chosen))return;
          const legacy=chosen==='canboso-native';
          return commit(root,{action:legacy?'canboso/sync':'integrations/generic/sync',
            body:{providerId:provider.id,...(legacy?{}:{integrationId:chosen})},controls:[...actions,{el:sync,disabled:false}],status:result,
            summary:r=>r?.diagnostic?count(r.diagnostic.received)+' filas recibidas · '+count(r.diagnostic.mapped)+' productos interpretados · '+count(r.diagnostic.observations)+' observaciones con ID. Aún no se publicó nada.':count(r?.count)+' productos observados. Aún no se publicó nada.'});
        });
        sync.disabled=!choice.value;choice.addEventListener('change',()=>{sync.disabled=!choice.value;});
        holder.append(choice);row.append(holder,sync);
      }
      if(['connected','partial'].includes(provider.apiStatus)&&observed>0){
        const prepare=btn('Preparar borradores desde API',()=>commit(root,{action:'shop/admin/drafts',
          body:{revision:data.revision,providerId:provider.id,fromApi:true},controls:actions,status:result,
          summary:r=>count(r?.created)+' borradores creados · '+count(r?.importResult?.updated)+' ofertas actualizadas. No se publicó nada.'}),'primary');
        actions.push({el:prepare,disabled:false});row.append(prepare);
      }
      sourcing.append(row);
    }
    sourcing.append(result);
    root.append(sourcing,btn('Recargar editor',()=>open()));
  }

  function edit(root,data,current){
    if(!visiblyMounted(root))return;
    const l=current||{}, form=node('form','',{class:'form','aria-label':'Ficha de venta'});
    root.replaceChildren(node('h3',current?'Editar ficha':'Nueva ficha de venta'));
    form.append(msg('El precio es de venta al cliente, no el costo del proveedor. Las condiciones se muestran tal como se guardan.', 'help full'));
    const fields={};
    const label=(title,field,cls='')=>{
      const wrapper=node('label',title,{class:cls});wrapper.append(field);form.append(wrapper);return field;
    };
    const field=(key,title,max,{required=false,large=false}={})=>{
      const input=node(large?'textarea':'input','',{name:key,maxlength:max,required,type:large?null:'text',rows:large?4:null});
      input.value=String(l[key]??'');
      fields[key]=label(title,input,large?'full':'');
    };
    field('name','Nombre de venta',120,{required:true});
    field('service','Servicio',120,{required:true});
    field('category','Categoría',60);
    field('variant','Variante o plan',90);
    field('durationText','Duración',80);
    field('guarantee','Garantía',120);
    field('description','Descripción pública',1000,{large:true});
    const currency=node('select','',{name:'currency'});
    for(const code of ['BOB','USD','USDT'])currency.append(option(code,code));
    currency.value=['BOB','USD','USDT'].includes(l.currency)?l.currency:'BOB';
    label('Moneda de venta',currency);
    const price=node('input','',{name:'price',type:'text',inputmode:'decimal',maxlength:15,placeholder:'Pendiente'});
    price.value=String(l.price??'');label('Precio de venta',price);
    const mode=node('select','',{name:'mode'});
    for(const [key,caption] of modes)mode.append(option(key,caption));
    mode.value=allowedModes.includes(l.mode)?l.mode:'on_request';
    label('Modalidad',mode);
    const offer=node('select','',{name:'offerId'});
    offer.append(option('','Sin vínculo'));
    const offerOptions=records(data.offerOptions);
    for(const item of offerOptions)if(typeof item?.id==='string'&&item.id)offer.append(option(item.id,item.label||'Oferta guardada'));
    if(l.offerId&&!offerOptions.some(item=>item.id===l.offerId))offer.append(option(l.offerId,'Oferta vinculada; no figura entre las opciones disponibles'));
    offer.value=l.offerId||'';
    const offerWrap=node('label','Oferta importada para la ficha bajo pedido',{class:'full'});
    offerWrap.append(offer,node('small','El vínculo es interno. La oferta del proveedor no confirma disponibilidad ni define el precio de venta.'));
    form.append(offerWrap);
    const inventory=node('fieldset','',{class:'full'});
    inventory.append(node('legend','Lotes de inventario propio'),msg('Vincula lotes del producto correcto. La tienda calculará disponibilidad con los lotes vigentes y sus unidades no vendidas.'));
    const selections=[];
    for(const batch of records(data.inventory)){
      if(typeof batch?.id!=='string'||!batch.id)continue;
      const input=node('input','',{type:'checkbox',name:'inventoryId',value:batch.id});
      input.checked=records(l.inventoryIds).includes(batch.id);
      const caption=(batch.product||'Lote sin nombre')+' · '+(batch.expiresAt?'vence '+batch.expiresAt:'sin fecha visible')+' · '+batch.id.slice(0,8);
      const wrap=node('label');wrap.append(input,doc.createTextNode(' '+caption));inventory.append(wrap);selections.push(input);
    }
    if(!selections.length)inventory.append(msg('No hay lotes disponibles para vincular. Registra inventario propio antes de publicar en esta modalidad.'));
    form.append(inventory);
    const published=node('input','',{name:'published',type:'checkbox'});
    published.checked=l.published===true;
    const permission=node('label','',{class:'full'});
    permission.append(published,doc.createTextNode(' Publicar esta ficha al guardar (si la tienda está habilitada)'));
    form.append(permission);
    const result=node('p','',{class:'error full',role:'alert','aria-live':'polite'});
    const buttons=node('div','',{class:'actions full'});
    const save=node('button','Guardar borrador',{class:'primary',type:'submit'});
    buttons.append(save,btn('Volver al listado',()=>render(root,data)));
    form.append(result,buttons);
    const renderModes=()=>{
      inventory.hidden=mode.value!=='stock';
      offerWrap.hidden=mode.value!=='on_request';
      price.required=published.checked;
      save.textContent=published.checked?'Guardar ficha publicada':'Guardar borrador';
    };
    mode.addEventListener('change',renderModes);published.addEventListener('change',renderModes);renderModes();
    let submitting=false;
    form.addEventListener('submit',async(event)=>{
      // Los formularios del panel principal también escuchan submit en document.
      event.preventDefault();event.stopPropagation();
      if(submitting)return;
      const listing={};
      for(const [key,input] of Object.entries(fields))listing[key]=input.value.trim();
      if(current?.id)listing.id=current.id;
      listing.offerId=mode.value==='on_request'?offer.value:'';
      listing.mode=mode.value;listing.currency=currency.value;listing.published=published.checked;
      listing.price=price.value.trim().replace(',','.');
      listing.inventoryIds=mode.value==='stock'?selections.filter(x=>x.checked).map(x=>x.value):[];
      if(listing.price&&(!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,6})?$/.test(listing.price)||Number(listing.price)<=0)){
        result.textContent='Indica un precio positivo con hasta seis decimales, o déjalo pendiente en borrador.';return;
      }
      if(listing.published&&(!listing.price||(listing.mode==='stock'&&!listing.inventoryIds.length))){
        result.textContent='Para publicar, indica un precio y, si es inventario propio, vincula al menos un lote.';return;
      }
      submitting=true;
      try{await commit(root,{action:'shop/admin/listing',body:{revision:data.revision,listing},controls:[{el:save}],status:result,
        summary:()=>listing.published?'Ficha guardada como publicada.':'Borrador guardado.'});}
      finally{submitting=false;}
    });
    root.append(form);
    fields.name.focus();
  }
  async function commit(root,{action,body,controls,status,summary}){
    if(controls.some(x=>x.running))return;
    for(const c of controls){c.running=true;c.el.disabled=true;}
    status.textContent='Guardando…';
    let success=false;
    try{
      const response=await api(action,body);success=true;
      toast(summary(response));
      // Recarga datos generales sin cerrar ni volver a abrir el modal.
      await reload();
      const data=await getState();
      if(visiblyMounted(root))render(root,data);
    }catch(error){
      if(!visiblyMounted(root))return;
      status.textContent=success?'El cambio se guardó. Cierra y vuelve a abrir el editor antes de intentar otro cambio.':readableError(error)+' Puedes recargar el editor si los datos cambiaron.';
    }finally{
      if(!success)for(const c of controls){c.running=false;c.el.disabled=!!c.disabled;}
    }
  }
  return {open};
}
