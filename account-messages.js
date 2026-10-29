// Plantillas locales: ninguna cuenta ni contraseña se envía a Gemini.
export const rules=`*Reglas para el buen uso de tu servicio*

Para garantizar un excelente servicio y mantener tu garantía activa, ten en cuenta lo siguiente:

1. *Un solo dispositivo y perfil:* Usa únicamente el perfil que te asignamos y en un solo dispositivo. Evita compartirlo o ingresar a perfiles ajenos.
2. *Mantén los datos intactos:* No cambies la contraseña ni los datos de la cuenta. Esto ayuda a prevenir bloqueos por "código hogar" y asegura el correcto funcionamiento.
3. *Puntualidad en la renovación:* Para evitar suspensiones o perder tu perfil asignado, solicita la renovación antes de la fecha de vencimiento.

¡Gracias por tu confianza en *Jacare Store*!`;
const formattedDate=s=>s?new Date(s+'T12:00:00Z').toLocaleDateString('es-BO',{timeZone:'America/La_Paz'}):'Sin vencimiento';
export function accountMessage(kind,a,credentials={}){
 const greeting=`Hola, *${a.client.name||'cliente'}*`;
 if(kind==='rules')return `${greeting}.\n\n${rules}`;
 if(kind==='expiry'){
  if(!a.expiresAt)throw Error('Añade primero la fecha de vencimiento.');
  return `${greeting}, tu cuenta de *${a.product}* vence el día *${formattedDate(a.expiresAt)}*. ¿Deseas renovarla?\n\n*Jacare Store*`;
 }
 if(kind!=='delivery')throw Error('Mensaje no disponible.');
 if(!a.username||!credentials.password)throw Error('Completa primero el usuario y la contraseña de la cuenta.');
 return `${greeting}, estos son los datos de tu cuenta de *${a.product}*:

*Código:* ${a.code}
*Usuario:* ${a.username}
*Contraseña:* ${credentials.password}
*Tipo:* ${a.accountType||'Individual'}
*PIN:* ${credentials.pin||'No aplica'}
*Fecha de compra:* ${formattedDate(a.purchasedAt)}
*Fecha de vencimiento:* ${formattedDate(a.expiresAt)}

${rules}`;
}
export function whatsappLink(phone,message,web=false){
 if(!/^\+[1-9]\d{6,14}$/.test(phone||''))throw Error('Añade el WhatsApp del cliente con su código de país.');
 const digits=phone.slice(1);
 return web?'https://web.whatsapp.com/send?phone='+digits+'&text='+encodeURIComponent(message):'https://wa.me/'+digits+'?text='+encodeURIComponent(message);
}
