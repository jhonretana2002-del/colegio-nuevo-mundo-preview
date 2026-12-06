const exampleKeys=new Set(['autor','texto','puntuacion','tipo']);
const opinionKeys=new Set(['autor','fecha','fechaTexto','tipo','texto','fuente','verificada','vinculoFamiliarConfirmado','puntuacion','escala','plataforma']);
export function compatibleTestimonialsList(value,examples=false){
 if(!Array.isArray(value)||value.length>30)return false;
 return value.every(item=>{
  if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(key=>!(examples?exampleKeys:opinionKeys).has(key)))return false;
  if(typeof item.autor!=='string'||!(typeof item.texto==='string'||(!examples&&item.texto===null)))return false;
  if(examples)return item.tipo==='ejemplo'&&(item.puntuacion===null||typeof item.puntuacion==='number');
  if(!['testimonio','recomendacion','comentario'].includes(item.tipo)||typeof item.verificada!=='boolean')return false;
  return Object.entries(item).every(([key,val])=>['puntuacion','escala'].includes(key)?(val===null||typeof val==='number'):['verificada','vinculoFamiliarConfirmado'].includes(key)?typeof val==='boolean':key==='texto'?val===null||typeof val==='string':typeof val==='string');
 });
}
export function validateTestimonials(data){
 const errors=[];const config=data.presentacionOpiniones;
 if(!config||!['ejemplos','verificadas','mixto'].includes(config.modo)||typeof config.titulo!=='string'||!config.titulo.trim()||typeof config.aviso!=='string')return ['Revise la presentación de testimonios y valoraciones.'];
 if(!compatibleTestimonialsList(config.ejemplos,true)||!compatibleTestimonialsList(data.opiniones))return ['Revise la estructura de los testimonios y valoraciones (máximo 30 de cada tipo).'];
 const filled=value=>typeof value==='string'&&Boolean(value.trim());
 for(const item of config.ejemplos){if(!filled(item.autor)||item.autor.length>120||!filled(item.texto)||item.texto.length>3000||!Number.isInteger(item.puntuacion)||item.puntuacion<1||item.puntuacion>5)errors.push('Complete el nombre, comentario y valoración de 1 a 5 estrellas de cada ejemplo.');}
 for(const item of data.opiniones){
  if(item.autor.length>120||(item.texto?.length??0)>3000)errors.push('Un testimonio supera el tamaño permitido (nombre: 120; comentario: 3000 caracteres).');
  if(item.fuente){try{const url=new URL(item.fuente);if(url.protocol!=='https:'||url.username||url.password)throw Error();}catch{errors.push('La fuente de un testimonio debe ser un enlace HTTPS válido.');}}
  if(item.puntuacion!==undefined&&item.puntuacion!==null&&(!Number.isFinite(item.puntuacion)||item.puntuacion<0||item.puntuacion>5||item.escala!==5))errors.push('Las valoraciones deben estar entre 0 y 5 y usar una escala de cinco estrellas.');
  if(!item.verificada)continue;
  if(!filled(item.autor)||!/^\d{4}-\d{2}-\d{2}$/.test(item.fecha??'')||!Number.isFinite(Date.parse(item.fecha))||new Date(item.fecha).toISOString().slice(0,10)!==item.fecha)errors.push('Complete el nombre y una fecha válida antes de mostrar un testimonio.');
  if(item.tipo==='recomendacion'&&!filled(item.fuente))errors.push('Una recomendación pública requiere su enlace de origen.');
  if(item.tipo!=='recomendacion'&&!filled(item.texto))errors.push('Complete el comentario antes de mostrar el testimonio.');
 }
 return errors;
}
export function newTestimonial(){
 const fecha=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Costa_Rica',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 return {autor:'',fecha,fechaTexto:new Intl.DateTimeFormat('es-CR',{dateStyle:'long',timeZone:'UTC'}).format(new Date(fecha+'T12:00:00Z')),tipo:'testimonio',texto:'',fuente:'',verificada:false,vinculoFamiliarConfirmado:false,puntuacion:null,escala:5};
}
