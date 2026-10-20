// Errores seguros: nunca enviar la respuesta cruda de Google ni la clave al navegador.
export function geminiError(status){return ({
  400:'Google rechazó la solicitud. Comprueba GEMINI_API_KEY y que GEMINI_MODEL admita generación de texto.',
  401:'La clave de Gemini no es válida. Revisa GEMINI_API_KEY en Render.',
  403:'Google denegó el acceso. Revisa los permisos, restricciones y estado de la clave en Google AI Studio.',
  404:'El modelo configurado no está disponible. Cambia GEMINI_MODEL en Render y vuelve a desplegar.',
  429:'Google indicó cuota agotada o demasiadas solicitudes. Revisa la cuota del proyecto en Google AI Studio; no se reintenta automáticamente.',
  500:'Google tuvo un error temporal. Prueba nuevamente más tarde.',
  503:'Gemini está temporalmente ocupado. Prueba nuevamente más tarde.'
})[status]||'Google no pudo completar la consulta (HTTP '+status+').';}
export function modelName(config){return String(config.model||'gemini-3.1-flash-lite').trim().replace(/^models\//,'');}
export async function availableModels(config,fetcher=fetch){
  try{
    const r=await fetcher('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',{headers:{'x-goog-api-key':config.apiKey},signal:AbortSignal.timeout(10000)});
    if(!r.ok)return [];
    const data=await r.json();return (data.models||[]).filter(m=>m.supportedGenerationMethods?.includes('generateContent')).map(m=>m.name.replace(/^models\//,'')).filter(n=>/^gemini-[a-z0-9.-]+$/.test(n)&&!/(tts|image|live|audio|customtools)/.test(n)).slice(0,15);
  }catch{return [];}
}
export async function generate(config,payload,fetcher=fetch){
  let r;
  try{r=await fetcher('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(modelName(config))+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':config.apiKey},signal:AbortSignal.timeout(25000),body:JSON.stringify(payload)});}
  catch{throw Error('No se pudo conectar con Gemini en 25 segundos. Revisa la conexión y vuelve a intentarlo.');}
  if(!r.ok){let message=geminiError(r.status);if(r.status===404){const models=await availableModels(config,fetcher);if(models.length)message+=' Modelos disponibles: '+models.join(', ')+'. La disponibilidad no confirma una cuota gratuita.';}throw Error(message);}
  const data=await r.json(),answer=data.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||'').join('');
  if(!answer)throw Error('Gemini respondió sin texto. La respuesta pudo ser bloqueada o alcanzar el límite. Prueba una consulta breve.');
  return answer;
}
