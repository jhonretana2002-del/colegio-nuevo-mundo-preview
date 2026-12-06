import {newTestimonial} from '../lib/testimonials.mjs';
const make=(tag,text)=>{const element=document.createElement(tag);if(text!==undefined)element.textContent=text;return element;};
export function renderTestimonials({content,container,change}){
 const config=content.presentacionOpiniones;
 function field(parent,label,value,type,write){
  const wrap=make('div');wrap.className='field';const lab=make('label',label);const input=make(type==='textarea'?'textarea':type==='select'?'select':'input');
  const id='testimonial-'+(container.querySelectorAll('input,textarea,select').length+1);input.id=id;lab.htmlFor=id;
  if(input.tagName==='INPUT')input.type=type;
  if(type==='checkbox')input.checked=value;else if(type!=='select')input.value=value??'';
  if(type==='text')input.maxLength=120;if(type==='textarea')input.maxLength=3000;
  input.addEventListener(type==='checkbox'||type==='select'?'change':'input',()=>change(()=>write(type==='checkbox'?input.checked:input.value),false));
  wrap.append(lab,input);parent.append(wrap);return input;
 }
 const mode=field(container,'Valoraciones que se muestran en la página',config.modo,'select',value=>{config.modo=value;});
 for(const [value,label] of [['ejemplos','Ejemplos actuales'],['verificadas','Testimonios revisados'],['mixto','Ejemplos y testimonios revisados']]){const option=make('option',label);option.value=value;mode.append(option);}mode.value=config.modo;
 field(container,'Título de la sección',config.titulo,'text',value=>{config.titulo=value;});
 container.append(make('p','Las valoraciones actuales se conservan como ejemplos. Los testimonios nuevos se muestran cuando marque que están revisados y elija mostrarlos en la página.'));
 function list(title,items,examples){
  const section=make('section');section.className='testimonial-list';section.append(make('h3',title));container.append(section);
  if(!items.length)section.append(make('p',examples?'No hay ejemplos preparados.':'Todavía no hay testimonios reales registrados.'));
  items.forEach((item,index)=>{
   const card=make('fieldset');card.className='testimonial-card';const legend=make('legend',(examples?'Ejemplo ':'Testimonio ')+(index+1)+' · '+(item.autor||'Nuevo'));card.append(legend);section.append(card);
   field(card,'Nombre de quien opina',item.autor,'text',value=>{item.autor=value;legend.textContent=(examples?'Ejemplo ':'Testimonio ')+(index+1)+' · '+(value||'Nuevo');});
   field(card,'Comentario',item.texto,'textarea',value=>{item.texto=value;});
   const rating=field(card,'Valoración',item.puntuacion,'select',value=>{if(value===''){item.puntuacion=null;}else item.puntuacion=Number(value);if(!examples)item.escala=5;});
   const options=examples?[1,2,3,4,5]:['',0,1,2,3,4,5];if(item.puntuacion!==null&&item.puntuacion!==undefined&&!options.includes(item.puntuacion))options.push(item.puntuacion);
   for(const value of options){const option=make('option',value===''?'Sin calificación numérica':value+' de 5 estrellas');option.value=value;rating.append(option);}rating.value=item.puntuacion??'';
   if(examples)card.append(make('small','Ejemplo de diseño: el sitio lo identifica como muestra, no como testimonio real.'));
   else{
    field(card,'Fecha',item.fecha,'date',value=>{item.fecha=value;item.fechaTexto=/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('es-CR',{dateStyle:'long',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z')):'';});
    field(card,'Enlace de origen (opcional para testimonios recibidos directamente)',item.fuente,'url',value=>{item.fuente=value;});
    field(card,'Madre, padre o encargado: vínculo confirmado',item.vinculoFamiliarConfirmado??false,'checkbox',value=>{item.vinculoFamiliarConfirmado=value;});
    field(card,'Revisado y autorizado para mostrar en la página',item.verificada,'checkbox',value=>{item.verificada=value;});
   }
   const remove=make('button',examples?'Quitar este ejemplo':'Quitar este testimonio');remove.type='button';remove.className='testimonial-remove';
   remove.addEventListener('click',()=>{if(window.confirm('¿Desea quitar '+(item.autor||'esta valoración')+'? Puede deshacerlo antes de guardar.'))change(()=>items.splice(index,1),true);});card.append(remove);
  });
  const add=make('button',examples?'Agregar ejemplo':'Agregar testimonio');add.type='button';add.disabled=items.length>=30;
  add.addEventListener('click',()=>change(()=>{
   items.push(examples?{autor:'',texto:'',puntuacion:5,tipo:'ejemplo'}:newTestimonial());
   if(examples&&config.modo==='verificadas'||!examples&&config.modo==='ejemplos')config.modo='mixto';
  },true));section.append(add);
 }
 list('Valoraciones actuales · ejemplos de diseño',config.ejemplos,true);
 list('Testimonios y recomendaciones',content.opiniones,false);
}
