import {compatibleTestimonialsList} from '../lib/testimonials.mjs';
// Sin dependencias del alojamiento: solo programa el respaldo y el publicador conectados.
export function createAutosave({saveLocal,publish,isDirty,isValid,isBusy,canPublish,onStatus=()=>{},
 localDelay=2000,publishDelay=10000,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}) {
 let localTimer=null,publishTimer=null,revision=0,attempted=-1,lastEdit=0,stopped=false;
 const clear=()=>{clearTimer(localTimer);clearTimer(publishTimer);localTimer=null;publishTimer=null;};
 function schedulePublish(){
  clearTimer(publishTimer);publishTimer=null;
  if(stopped||!revision||!isDirty()||attempted===revision)return;
  if(!canPublish()){onStatus('Borrador local automático activo. Conecte GitHub para publicar automáticamente.');return;}
  publishTimer=setTimer(async()=>{
   publishTimer=null;if(stopped||!isDirty()||attempted===revision)return;
   if(isBusy()){publishTimer=setTimer(schedulePublish,500);return;}
   if(!canPublish())return;
   if(!isValid()){onStatus('Borrador local conservado. Corrija los campos pendientes para publicar automáticamente.');return;}
   attempted=revision;
   onStatus('Publicando los cambios automáticamente…');
   try{const saved=await publish();if(saved===false)onStatus('El borrador se conserva. Revise el aviso de publicación antes de reintentar.');}
   catch{onStatus('El borrador se conserva. No se pudo completar la publicación automática.');}
  },Math.max(0,publishDelay-(now()-lastEdit)));
 }
 return {
  changed(){
   if(stopped)return;revision++;lastEdit=now();clear();
   localTimer=setTimer(()=>{
    localTimer=null;if(stopped)return;
    if(isBusy()){localTimer=setTimer(()=>{if(!stopped)saveLocal();},500);return;}
    if(saveLocal()!==false)onStatus('Borrador guardado automáticamente en este navegador.');
   },localDelay);
   schedulePublish();
  },
  ready:schedulePublish,
  cancel(){clear();revision=0;attempted=-1;},
  stop(){stopped=true;clear();},
 };
}

// Permite recuperar campos incompletos sin aceptar un documento con estructura dañada.
export function compatibleDraft(source,value,fieldPath=''){
 if(fieldPath==='opiniones')return compatibleTestimonialsList(value);
 if(fieldPath==='presentacionOpiniones.ejemplos')return compatibleTestimonialsList(value,true);
 if(source===null)return value===null||['string','number'].includes(typeof value);
 if(Array.isArray(source)){
  if(!Array.isArray(value))return false;
  if(source.every(x=>typeof x==='string'))return value.every(x=>typeof x==='string');
  return source.length===value.length&&source.every((x,i)=>compatibleDraft(x,value[i],fieldPath+'.'+i));
 }
 if(typeof source==='object')return value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(source).length===Object.keys(value).length&&Object.keys(source).every(key=>Object.hasOwn(value,key)&&compatibleDraft(source[key],value[key],fieldPath?fieldPath+'.'+key:key));
 return typeof source===typeof value||(typeof source==='number'&&value===null);
}
