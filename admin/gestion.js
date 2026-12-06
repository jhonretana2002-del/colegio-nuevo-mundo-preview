import {validateDraft} from './validacion.mjs?v=2';
import {saveFile,getFile,filePath} from './archivos.mjs';
import {bindPublication} from './publicacion-ui.mjs?v=4';
import {createAutosave,compatibleDraft} from './autoguardado.mjs?v=2';
import {renderTestimonials} from './testimonios.mjs';
const $=id=>document.getElementById(id);
const demoKey='cnm-panel-borrador-v2';
const rescueKey='cnm-panel-borrador-rescate-v1';
const groups=[
 ['Inicio','Un mensaje breve para orientar a las familias. El material multimedia definitivo requiere autorización.',[['inicio.antetitulo','Frase superior'],['inicio.titulo.0','Título · primera línea'],['inicio.titulo.1','Título · segunda línea'],['inicio.titulo.2','Título · tercera línea'],['inicio.descripcion','Descripción de portada','text'],['inicio.introduccion.titulo','Título de presentación'],['inicio.introduccion.texto','Presentación breve','text']]],
 ['Conócenos','Las modificaciones de los textos institucionales deben ser revisadas por Dirección.',[['nombre','Nombre del colegio'],['quienesSomos','Quiénes somos','text'],['mision','Misión','text'],['vision','Visión','text']]],
 ['Contacto','Los datos se reutilizan en el pie de página y en Lumi.',[['contacto.direccion','Dirección','text'],['contacto.telefonos.0.texto','Teléfono principal · texto visible'],['contacto.telefonos.0.numero','Teléfono principal · número para llamar'],['contacto.correo','Correo electrónico','email'],['contacto.whatsapp.texto','WhatsApp · texto visible'],['contacto.whatsapp.numero','WhatsApp · código de país y número']]],
 ['Oferta educativa','Una asignatura o idioma por línea. Confirme su alcance con el colegio.',[]],
 ['Admisiones','Revise las fechas, el curso lectivo y la documentación con el colegio antes de publicarlos.',[['admisiones.cursoLectivo','Curso lectivo'],['admisiones.prematricula','Referencia de prematrícula','text'],['admisiones.periodo','Referencia de matrícula','text'],['admisiones.requisitos','Requisitos · uno por línea','list']]],
 ['Vida en el colegio','Edite la propuesta, los servicios y las experiencias que se muestran a las familias.',[]],
 ['Multimedia y apariencia','Seleccione una imagen o un video para preparar su reemplazo. El archivo queda en este navegador hasta que lo exporte y un responsable lo incorpore al sitio.',[]],
 ['Lumi','Edite los mensajes, las preguntas frecuentes, las palabras clave y las respuestas del asistente.',[]],
 ['Más contenido','Campos adicionales que también se usan en la página y deben poder revisarse.',[]],
 ['Testimonios y valoraciones','Agregue, edite o quite valoraciones. Los ejemplos y testimonios reales permanecen identificados por separado.',[]]
];
let original,draft,undo,sourceSnapshot,active=0,savedDraft=false,undoSaved=false;
let uploading=0;
let autosave,lastObserved=null;
const publication=bindPublication({
 getContent:()=>draft,
 getSnapshot:()=>sourceSnapshot,
 saveLocal:()=>saveDraft(false),
 onSaved:content=>{original=structuredClone(content);draft=structuredClone(content);sourceSnapshot=JSON.stringify(content);savedDraft=false;undo=null;render();update();$('autosave-status').textContent=globalThis.colegioServer?.enabled?'Cambios guardados en el servidor.':'Cambios guardados en GitHub; comprobando la publicación.';},
 onReady:()=>{autosave?.ready();if(autosave&&draft&&publication.canPublish()&&!changes().length)$('autosave-status').textContent='Guardado automático activo · Sin cambios pendientes.';},
});
autosave=createAutosave({
 saveLocal:()=>saveDraft(false,true),
 publish:()=>publication.save({automatic:true}),
 isDirty:()=>Boolean(draft)&&changes().length>0,
 isValid:()=>!validateDraft(draft).length,
 isBusy:()=>uploading||publication.isBusy(),
 canPublish:()=>publication.canPublish(),
 onStatus:text=>{$('autosave-status').textContent=text;},
});
const labels=new Map();
const previewUrls=new Set();
const get=(obj,path)=>path.split('.').reduce((value,key)=>value?.[key],obj);
function set(path,value){const parts=path.split('.');const key=parts.pop();parts.reduce((node,key)=>node[key],draft)[key]=value;}
function make(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
const changes=()=>[...labels].filter(([path])=>JSON.stringify(get(original,path))!==JSON.stringify(get(draft,path)));
function downloadJson(content,name){const blob=new Blob([JSON.stringify(content,null,2)+'\n'],{type:'application/json'});const url=URL.createObjectURL(blob);const link=make('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function update(){
 $('preview-eyebrow').textContent=draft.inicio.antetitulo;$('preview-title').textContent=draft.inicio.titulo.join('\n');$('preview-description').textContent=draft.inicio.descripcion;
 const n=changes().length;$('state').textContent=n?`${n} ${n===1?"campo modificado":"campos modificados"} · ${savedDraft?'borrador local guardado':'sin guardar'} · sin publicar`:'Contenido original · sin cambios';$('undo').disabled=!undo;$('discard').disabled=!n&&!savedDraft;$('quick-save').disabled=!n||publication.isBusy();
 const observed=JSON.stringify(draft);
 if(observed!==lastObserved){const initial=lastObserved===null;lastObserved=observed;if(!initial||n)autosave.changed();}
}
function render(){
 for(const url of previewUrls)URL.revokeObjectURL(url);previewUrls.clear();
 const [title,description,fields]=groups[active];$('section-title').textContent=title;$('section-description').textContent=description;$('fields').replaceChildren();
 document.querySelectorAll('#categories button').forEach((button,i)=>button.setAttribute('aria-pressed',String(i===active)));
 if(title==='Testimonios y valoraciones'){
  renderTestimonials({content:draft,container:$('fields'),change:(mutate,rerender)=>{
   undo=structuredClone(draft);undoSaved=savedDraft;savedDraft=false;mutate();$('review').hidden=true;if(rerender)render();update();
  }});return;
 }
 fields.forEach(([path,label,type='short'])=>{
  const box=make('div',undefined,'field');const lab=make('label',label);const input=make(['text','list'].includes(type)?'textarea':'input');input.id='field-'+path.replaceAll('.','-');lab.htmlFor=input.id;
  if(input.tagName==='INPUT')input.type=type==='number'?'number':type==='email'?'email':type==='color'?'color':type==='bool'?'checkbox':type==='url'?'url':'text';
  if(type==='bool')input.checked=Boolean(get(draft,path));
  else input.value=type==='list'?get(draft,path).join('\n'):get(draft,path)??'';
  if(type==='number'){input.min='0';input.step='any';}
  input.addEventListener(type==='bool'?'change':'input',()=>{
   undo=structuredClone(draft);undoSaved=savedDraft;savedDraft=false;let value=type==='bool'?input.checked:input.value;
   if(type==='list')value=value.split('\n').map(s=>s.trim()).filter(Boolean);
   if(type==='number')value=value===''?null:Number(value);
   if(path==='admisiones.cursoLectivo')value=value.trim()||null;
   set(path,value);$('review').hidden=true;update();
  });box.append(lab,input);
  if(/^bot\.faqs\.\d+\.answer$/.test(path))box.append(make('small','Variables disponibles: {requisitos}, {prematricula}, {periodo}, {cursoLectivo}, {oferta}, {direccion}, {horario}. Se actualizan con el contenido del colegio.'));
  if(type==='media'){
   const video=path==='inicio.video.archivo';const dimensions=video?'1920 × 1080':path==='visual.logo'?'240 × 245':path==='visual.favicon'?'32 × 32':path.endsWith('.imagenGrande')?'1280 × 960':path.startsWith('galeria.')?'640 × 480':path==='inicio.video.poster'?'1920 × 1080':'al menos 1280 px de ancho';const formats=video?`MP4 (H.264), ${dimensions}, hasta 100 MB.`:`WebP recomendado; también JPG o PNG, ${dimensions}, hasta 10 MB.`;
   const preview=make(video?'video':'img');preview.className='media-preview';
   if(preview.tagName==='VIDEO'){preview.controls=true;preview.preload='none';}else preview.alt='Vista previa de '+label;
   const chooser=make('input');chooser.type='file';chooser.id=input.id+'-upload';chooser.accept=video?'.mp4,video/mp4':'.webp,.jpg,.jpeg,.png,image/webp,image/jpeg,image/png';
   const chooseLabel=make('label',video?'Subir video de reemplazo':'Subir imagen de reemplazo');chooseLabel.htmlFor=chooser.id;chooseLabel.className='upload-label';
   const download=make('button','Descargar archivo seleccionado');download.type='button';download.hidden=true;
   const note=make('small','Formato recomendado: '+formats+' El archivo seleccionado se guarda solo en este navegador; exporte también el JSON y el archivo para incorporarlos al sitio.');
   const message=make('small','');message.setAttribute('role','status');
   async function refresh(){
    const value=input.value;const stored=await getFile(value).catch(()=>null);if(!box.isConnected||input.value!==value)return;
    if(stored){const url=URL.createObjectURL(stored);previewUrls.add(url);preview.src=url;download.hidden=false;message.textContent='Archivo preparado localmente: '+value;}
    else{preview.src='../'+value;download.hidden=true;message.textContent=value.startsWith('assets/cargas/')?'Falta el archivo local. Selecciónelo de nuevo antes de exportar.':'Archivo actual del repositorio.';}
   }
   input.addEventListener('change',refresh);
   chooser.addEventListener('change',async()=>{
    const file=chooser.files?.[0];if(!file)return;const extension=file.name.split('.').pop().toLowerCase();const accepted=video?extension==='mp4'&&file.type==='video/mp4':['webp','jpg','jpeg','png'].includes(extension)&&['image/webp','image/jpeg','image/png'].includes(file.type);
    if(!accepted||file.size>(video?100:10)*1024*1024){message.textContent='Archivo no admitido. '+formats;chooser.value='';return;}
    uploading++;
    try{const target=await filePath(file);await saveFile(target,file);undo=structuredClone(draft);undoSaved=savedDraft;savedDraft=false;set(path,target);input.value=target;$('review').hidden=true;update();await refresh();}catch{message.textContent='No se pudo guardar el archivo en este navegador. Revise el espacio disponible.';}finally{uploading--;}
    chooser.value='';
   });
   download.addEventListener('click',async()=>{const file=await getFile(input.value);if(!file)return;const url=URL.createObjectURL(file);const link=make('a');link.href=url;link.download=input.value.split('/').pop();link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);});
   box.append(preview,make('small','Ruta del archivo en el sitio'),chooseLabel,chooser,note,message,download);refresh();
  }
  $('fields').append(box);
 });
}
$('form').addEventListener('submit',event=>{
 event.preventDefault();const errors=validateDraft(draft);$('errors').replaceChildren(...errors.map(text=>make('p',text)));$('changes').replaceChildren();
 const items=changes();const display=value=>value&&typeof value==='object'?(Array.isArray(value)&&value.every(x=>typeof x==='string')?value.join('\n'):JSON.stringify(value,null,2)):value??'Pendiente';
 for(const [path,label] of items){const box=make('div',undefined,'change');box.append(make('strong',label),make('p','Original: '+display(get(original,path)),'before'),make('p','Borrador: '+display(get(draft,path))));$('changes').append(box);}
 if(!items.length)$('changes').append(make('p','No hay cambios para guardar.'));
 $('download').disabled=errors.length>0||items.length===0;$('export').disabled=errors.length>0||items.length===0;$('review').hidden=false;$('review-title').focus();
});
$('undo').addEventListener('click',()=>{if(!undo||publication.isBusy())return;draft=undo;savedDraft=undoSaved;undo=null;$('review').hidden=true;render();update();});
$('discard').addEventListener('click',()=>{if(publication.isBusy()||!window.confirm('¿Desea descartar el borrador local?'))return;try{localStorage.removeItem(demoKey);}catch{$('state').textContent='No se pudo descartar el borrador local.';return;}draft=structuredClone(original);savedDraft=false;undo=null;$('review').hidden=true;render();update();});
function saveDraft(confirm=true,automatic=false){
 if(!automatic&&validateDraft(draft).length){$('form').requestSubmit();return;}
 if(!automatic&&!changes().length)return false;
 if(confirm&&!window.confirm('¿Desea guardar el borrador en este navegador? Esta opción no publica la página.'))return false;
 try{
  localStorage.setItem(demoKey,JSON.stringify({sourceSnapshot,content:draft}));
  savedDraft=true;if(!automatic){undo=null;$('review').hidden=true;}update();return true;
 }catch{$('state').textContent='Este navegador no permitió guardar. Revise el espacio disponible o su configuración.';return false;}
}
function saveAndPublish(){
 if(publication.isBusy())return;
 if(uploading){$('state').textContent='Espere a que termine de prepararse el archivo antes de guardar.';return;}
 if(validateDraft(draft).length){$('form').requestSubmit();return;}
 if(!changes().length){$('state').textContent='No hay cambios para guardar.';return;}
 void publication.save();
}
$('quick-save').addEventListener('click',saveAndPublish);
$('download').addEventListener('click',saveAndPublish);
$('save-local').addEventListener('click',()=>{if(!publication.isBusy())saveDraft();});
window.addEventListener('pagehide',()=>{if(draft&&original&&!publication.isBusy())saveDraft(false,true);});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&draft&&original&&!publication.isBusy())saveDraft(false,true);});
$('export').addEventListener('click',async()=>{
 if(validateDraft(draft).length||!changes().length)return;
 for(const [path] of groups[6][2].filter(field=>field[2]==='media')){const value=get(draft,path);if(value.startsWith('assets/cargas/')&&!await getFile(value).catch(()=>null)){$('errors').textContent='Falta un archivo seleccionado en este navegador. Vuelva a elegirlo antes de exportar.';return;}}
 downloadJson(draft,'colegio-borrador.json');
});
try{
 const response=await fetch('../contenido/colegio.json',{cache:'no-store'});if(!response.ok)throw Error();const source=await response.json();original=source;sourceSnapshot=JSON.stringify(source);draft=structuredClone(source);
 try{
  const saved=JSON.parse(localStorage.getItem(demoKey));
  if(saved?.sourceSnapshot===sourceSnapshot&&saved.content?.basePath===source.basePath&&saved.content?.publicUrl===source.publicUrl&&compatibleDraft(source,saved.content)){draft=structuredClone(saved.content);savedDraft=true;}
  else if(saved?.content&&JSON.stringify(saved.content)===sourceSnapshot)localStorage.removeItem(demoKey);
  else if(saved?.content&&!localStorage.getItem(rescueKey))localStorage.setItem(rescueKey,JSON.stringify(saved.content));
  const previous=JSON.parse(localStorage.getItem(rescueKey));
  if(previous){const banner=$('stale-draft');banner.replaceChildren(make('p','Se conservó una copia de un borrador anterior que no se pudo cargar. Puede descargarla antes de descartarla.'));const download=make('button','Descargar borrador anterior');download.type='button';download.addEventListener('click',()=>downloadJson(previous,'colegio-borrador-anterior.json'));const remove=make('button','Descartar copia anterior');remove.type='button';remove.addEventListener('click',()=>{localStorage.removeItem(rescueKey);banner.hidden=true;});banner.append(download,remove);banner.hidden=false;}
 }catch{}
 original.oferta.forEach((item,i)=>groups[3][2].push([`oferta.${i}.items`,item.titulo,'list']));
 groups[5][2].push(['propuesta','Nuestra propuesta','list']);
 original.beneficios.forEach((item,i)=>groups[5][2].push([`beneficios.${i}.titulo`,`Beneficio ${i+1} · título`],[`beneficios.${i}.descripcion`,`Beneficio ${i+1} · descripción`,'text']));
 original.servicios.forEach((item,i)=>groups[5][2].push([`servicios.${i}.titulo`,`Servicio ${i+1} · título`],[`servicios.${i}.resumen`,`Servicio ${i+1} · resumen`],[`servicios.${i}.parrafos`,`Servicio ${i+1} · párrafos`,'list']));
 original.galeria.forEach((item,i)=>groups[5][2].push([`galeria.${i}.titulo`,`Experiencia ${i+1} · título`],[`galeria.${i}.descripcion`,`Experiencia ${i+1} · descripción`,'text']));
 const media=groups[6][2];
 [['visual.logo','Escudo'],['visual.favicon','Ícono del navegador'],['visual.matriculaFondo','Fondo de admisiones'],['visual.lumiSprite','Personaje de Lumi'],['inicio.video.archivo','Video de portada'],['inicio.video.poster','Imagen de portada'],['inicio.acompanamiento.imagen','Imagen de acompañamiento']].forEach(([path,label])=>media.push([path,label,'media']));
 original.inicio.tarjetas.forEach((item,i)=>media.push([`inicio.tarjetas.${i}.imagen`,`Tarjeta ${i+1} · imagen`,'media']));
 original.galeria.forEach((item,i)=>media.push([`galeria.${i}.imagen`,`Galería ${i+1} · imagen pequeña`,'media'],[`galeria.${i}.imagenGrande`,`Galería ${i+1} · imagen grande`,'media']));
 Object.entries({principal:'Color principal',oscuro:'Color oscuro',dorado:'Color dorado',fondo:'Color de fondo'}).forEach(([key,label])=>media.push([`visual.colores.${key}`,label,'color']));
 const botFields=groups[7][2];
 [['bienvenida','Bienvenida'],['sinRespuesta','Respuesta cuando no encuentra un tema'],['asesor','Mensaje de asesor'],['asesorPrueba','Confirmación de consulta de prueba']].forEach(([key,label])=>botFields.push([`bot.${key}`,label,'text']));
 original.bot.faqs.forEach((faq,i)=>botFields.push([`bot.faqs.${i}.label`,`Pregunta ${i+1}`],[`bot.faqs.${i}.short`,`Pregunta ${i+1} · título corto`],[`bot.faqs.${i}.keys`,`Pregunta ${i+1} · palabras clave`,'list'],[`bot.faqs.${i}.answer`,`Pregunta ${i+1} · respuesta`,'text'],[`bot.faqs.${i}.link`,`Pregunta ${i+1} · enlace`],[`bot.faqs.${i}.path`,`Pregunta ${i+1} · destino`]));
 const covered=new Set(groups.flatMap(group=>group[2].map(field=>field[0])));
 const collect=(value,path='')=>{
  if(path==='opiniones'||path==='presentacionOpiniones')return;
  if(path&&['basePath','publicUrl','revision'].includes(path))return;
  if(Array.isArray(value)&&value.every(item=>typeof item==='string')){if(!covered.has(path))groups[8][2].push([path,path,'list']);return;}
  if(value&&typeof value==='object'){Object.entries(value).forEach(([key,item])=>collect(item,path?path+'.'+key:key));return;}
  if(value===null||path.endsWith('.id')||covered.has(path))return;
  groups[8][2].push([path,path,typeof value==='boolean'?'bool':typeof value==='number'?'number':'short']);
 };
 collect(original);
 labels.set('opiniones','Testimonios y recomendaciones');labels.set('presentacionOpiniones','Valoraciones actuales y presentación');
 groups.forEach(([title,,fields],i)=>{fields.forEach(([path,label])=>labels.set(path,label));const button=make('button',title);button.type='button';button.setAttribute('aria-controls','form');button.addEventListener('click',()=>{active=i;render();});$('categories').append(button);});
 original.pendientes.forEach(text=>$('pending').append(make('li',text)));$('form').hidden=false;render();update();
}catch{$('state').textContent='No se pudo cargar el contenido. Recargue la página o consulte al administrador.';}
