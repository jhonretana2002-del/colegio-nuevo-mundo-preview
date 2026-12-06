import {contentHash,mediaPaths} from '../lib/portable-content.mjs';
import {getFile} from './archivos.mjs';

export function bindServerPublication({getContent,getSnapshot,saveLocal,onSaved,onReady=()=>{}}){
 const $=id=>document.getElementById(id);let busy=false;
 $('connect-github').hidden=true;$('disconnect-github').hidden=true;
 $('connection-status').textContent='Guardado directo en el servidor';
 $('connection-status').nextElementSibling.textContent='Sus cambios se guardan aquí, sin conectar GitHub.';
 document.querySelector('.notice').textContent='Edite el contenido y pulse Guardar cambios. El guardado automático también está activo; los cambios válidos se aplican directamente en este servidor.';
 $('autosave-status').textContent='Guardado automático activo · Servidor conectado.';
 const footer=document.querySelector('body > footer');if(footer)footer.textContent='El contenido y los archivos se conservan en este servidor y pueden trasladarse a otro equipo.';
 async function api(url,data,json=false){
  const response=await fetch(url,{method:'POST',headers:{'X-Colegio-Editor':'1',...(json?{'Content-Type':'application/json'}:{})},body:json?JSON.stringify(data):data,credentials:'same-origin',signal:AbortSignal.timeout(120000)});
  const type=response.headers.get('content-type')??'';
  if(response.status===401)throw Error('La sesión del administrador venció. Recargue el panel para entrar de nuevo.');
  const result=type.includes('application/json')?await response.json():null;
  if(!response.ok)throw Error(result?.error??'No se pudo guardar. El borrador local se conserva.');return result;
 }
 return {
  isBusy:()=>busy,canPublish:()=>!busy,
  async save(){
   if(busy||!saveLocal())return false;busy=true;
   $('fields').inert=true;$('categories').inert=true;$('quick-save').disabled=true;$('publication-message').textContent='Guardando cambios en el servidor…';
   const content=structuredClone(getContent());
   try{
    for(const name of mediaPaths(content).filter(name=>name.startsWith('assets/cargas/'))){
     const endpoint='/api/editor/media?path='+encodeURIComponent(name);
     const existing=await fetch(endpoint,{cache:'no-store',credentials:'same-origin'});
     if(existing.ok)continue;
     if(existing.status!==404)throw Error('No se pudo comprobar la biblioteca de archivos. Recargue el panel antes de reintentar.');
     const file=await getFile(name).catch(()=>null);if(file)await api(endpoint,file);
    }
    const result=await api('/api/editor/publish',{content,expectedHash:await contentHash(JSON.parse(getSnapshot()))},true);
    // Verificar lo que realmente sirve el dominio antes de mostrar éxito.
    const proof=await fetch('/contenido/publicacion.json?revision='+result.hash,{cache:'no-store'});if(!proof.ok||(await proof.json()).contentHash!==result.hash)throw Error('El servidor guardó la versión, pero no se pudo comprobar la página. Recargue antes de reintentar.');
    onSaved(content);$('publication-message').textContent='Cambios guardados y aplicados a la página.';$('publication-link').href='/?revision='+result.hash;$('publication-link').hidden=false;return true;
   }catch(error){$('publication-message').textContent=error.message;return false;}
   finally{busy=false;$('fields').inert=false;$('categories').inert=false;$('quick-save').disabled=JSON.stringify(getContent())===getSnapshot();onReady();}
  },
 };
}
