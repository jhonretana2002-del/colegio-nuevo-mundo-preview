import {createGithubPublisher,checkPublication} from './github-publisher.mjs?v=3';
import {bindServerPublication} from './server-publisher.mjs';
const pendingKey='cnm-publicacion-pendiente-v1';
const $=id=>document.getElementById(id);

export function bindPublication({getContent,getSnapshot,saveLocal,onSaved,onReady=()=>{}}) {
 if(globalThis.colegioServer?.enabled)return bindServerPublication({getContent,getSnapshot,saveLocal,onSaved,onReady});
 let publisher=null,busy=false,pending=null,timer=null,attempts=0;
 const message=text=>{$('publication-message').textContent=text;};
 const setBusy=value=>{busy=value;$('fields').inert=value;$('categories').inert=value;$('quick-save').disabled=value;$('connect-github').disabled=value;$('disconnect-github').disabled=value;};
 function forget(){publisher=null;$('github-access').value='';$('disconnect-github').hidden=true;$('connection-status').textContent='Sin conexión de publicación';}
 $('connect-github').addEventListener('click',()=>{$('github-error').textContent='';$('github-dialog').showModal();$('github-access').focus();});
 $('disconnect-github').addEventListener('click',forget);
 $('cancel-connect').addEventListener('click',()=>{$('github-access').value='';$('github-dialog').close();});
 $('github-dialog').addEventListener('cancel',()=>{$('github-access').value='';});
 $('github-form').addEventListener('submit',async event=>{
  event.preventDefault();const access=$('github-access').value.trim();$('github-access').value='';$('confirm-connect').disabled=true;
  try {
   const response=await fetch('publicador.json',{cache:'no-store'});if(!response.ok)throw Error('No se pudo cargar la configuración de publicación.');
   const candidate=createGithubPublisher(await response.json(),access);
   const current=await candidate.connect();
   if(JSON.stringify(current.content)!==getSnapshot())throw Error('Hay una versión más reciente en GitHub. Su borrador se conserva; recargue antes de conectar.');
   publisher=candidate;$('disconnect-github').hidden=false;$('connection-status').textContent='GitHub conectado para esta pestaña';$('github-dialog').close();message('Conectado. Los cambios válidos se publicarán automáticamente tras 10 segundos sin editar.');onReady();
  }catch(error){forget();$('github-error').textContent=error.message;}
  finally{$('confirm-connect').disabled=false;}
 });
 async function check(){
  if(!pending)return;
  clearTimeout(timer);message('Guardado en GitHub. Esperando que la página muestre la nueva versión…');
  try{
   if(await checkPublication(getContent().publicUrl,pending)){
    pending=null;try{localStorage.removeItem(pendingKey);}catch{}message('Cambios publicados. Ya puede ver la página actualizada.');$('check-publication').hidden=true;onReady();return;
   }
  }catch{}
  attempts++;
  if(attempts<36)timer=setTimeout(check,5000);
  else {message('Guardado en GitHub; la publicación todavía no se ha confirmado. Puede comprobarla de nuevo o revisar GitHub Pages.');$('check-publication').hidden=false;}
 }
 $('check-publication').addEventListener('click',()=>{attempts=0;void check();});
 try{const value=JSON.parse(localStorage.getItem(pendingKey));if(value&&/^[a-f0-9]{64}$/.test(value.hash)&&Array.isArray(value.pages)&&value.pages.length===8&&value.pages.every(p=>/^(?:[a-z-]+\/)?(?:index|404)\.html$/.test(p))){pending=value;void check();}}catch{}
 window.addEventListener('beforeunload',event=>{if(busy){event.preventDefault();event.returnValue='';}});
 return {
  isBusy:()=>busy,
  canPublish:()=>Boolean(publisher)&&!pending&&!busy,
  async save({automatic=false}={}){
   if(busy)return false;
   if(pending){if(!automatic)message('Ya hay una publicación guardada. Espere a que termine o compruebe su estado antes de volver a publicar.');return false;}
   if(!publisher){if(!automatic){$('github-dialog').showModal();$('github-access').focus();}return false;}
   if(!automatic&&!window.confirm('¿Desea guardar estos cambios y aplicarlos a la página del colegio?'))return false;
   if(!saveLocal())return false;
   const content=structuredClone(getContent());setBusy(true);message('Validando y preparando la página…');
   try{
    const response=await fetch('../partials/lumi.html',{cache:'no-store'});if(!response.ok)throw Error('No se pudo cargar la plantilla de Lumi.');
    const {getFile}=await import('./archivos.mjs');
    const result=await publisher.publish({content,sourceSnapshot:getSnapshot(),lumiTemplate:await response.text(),getFile,onProgress:message});
    pending=result;attempts=0;
    try{localStorage.setItem(pendingKey,JSON.stringify(result));}catch{}
    onSaved(content);
    $('publication-link').href=content.publicUrl+'?revision='+result.hash;$('publication-link').hidden=false;
    void check();
    return true;
   }catch(error){message(error.message);return false;}
   finally{setBusy(false);$('quick-save').disabled=JSON.stringify(getContent())===getSnapshot();onReady();}
  },
 };
}
