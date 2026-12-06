import {validateTestimonials} from '../lib/testimonials.mjs';
export function validateDraft(data){
 const errors=[];const a=data.admisiones;
 if(!data.nombre.trim()||data.inicio.titulo.some(line=>!line.trim()))errors.push('Complete el nombre del colegio y las tres líneas del título.');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.contacto.correo))errors.push('Revise el correo electrónico.');
 if(!/^\d{8,15}$/.test(data.contacto.whatsapp.numero))errors.push('WhatsApp debe contener entre 8 y 15 dígitos, incluido el código de país.');
 if((a.calendarioConfirmado||a.matriculaAbierta)&&!a.cursoLectivo)errors.push('Indique el curso lectivo antes de confirmar fechas o anunciar matrícula abierta.');
 if(a.matriculaAbierta&&!a.calendarioConfirmado)errors.push('Confirme el calendario antes de anunciar matrícula abierta.');
 if(data.oferta.some(item=>!item.items.length))errors.push('Cada área debe conservar su lista de asignaturas o idiomas.');
 const media=[data.visual?.logo,data.visual?.favicon,data.visual?.matriculaFondo,data.visual?.lumiSprite,data.inicio.video.archivo,data.inicio.video.poster,data.inicio.acompanamiento.imagen,...data.inicio.tarjetas.map(x=>x.imagen),...data.galeria.flatMap(x=>[x.imagen,x.imagenGrande])];
 if(media.some(path=>typeof path!=='string'||!/^[a-zA-Z0-9/_-]+\.(mp4|jpg|png|webp)$/.test(path)))errors.push('Las rutas multimedia deben ser archivos locales .mp4, .jpg, .png o .webp.');
 if(Object.values(data.visual?.colores??{}).length!==4||Object.values(data.visual.colores).some(color=>!/^#[0-9a-fA-F]{6}$/.test(color)))errors.push('Revise los cuatro colores de apariencia.');
 const filled=value=>typeof value==='string'&&Boolean(value.trim());
 if(!filled(data.bot?.bienvenida)||!filled(data.bot?.sinRespuesta)||!Array.isArray(data.bot?.faqs)||!data.bot.faqs.length||data.bot.faqs.some(faq=>!faq||!filled(faq.label)||!filled(faq.short)||!filled(faq.answer)||!Array.isArray(faq.keys)||!faq.keys.length||faq.keys.some(key=>!filled(key))||typeof faq.path!=='string'||!faq.path.match(/^(conocenos|oferta-educativa|vida-en-el-colegio|admisiones|contacto)\/(#[a-z0-9-]+)?$/)))errors.push('Revise la bienvenida, las preguntas, las respuestas, las palabras clave y los destinos de Lumi.');
 const tokens=new Set(['requisitos','prematricula','periodo','cursoLectivo','oferta','direccion','horario']);
 if(Array.isArray(data.bot?.faqs)&&data.bot.faqs.some(faq=>typeof faq?.answer==='string'&&[...faq.answer.matchAll(/\{([^{}]+)\}/g)].some(([,key])=>!tokens.has(key))))errors.push('Una respuesta de Lumi contiene una variable desconocida.');
 const https=value=>{try{const parsed=new URL(value);return parsed.protocol==='https:'&&!parsed.username&&!parsed.password;}catch{return false;}};
 if(!/^\/[a-zA-Z0-9/_-]*\/?$/.test(data.basePath)||!https(data.publicUrl))errors.push('Revise la dirección del sitio.');
 if([data.contacto.facebook,data.contacto.instagram,data.contacto.mapa,data.inicio.video.fuente,data.inicio.video.licencia,...(data.opiniones??[]).filter(x=>x.verificada&&x.fuente).map(x=>x.fuente)].some(value=>!https(value)))errors.push('Los enlaces externos deben usar HTTPS y no contener credenciales.');
 if(data.contacto.mapaEmbed){try{const map=new URL(data.contacto.mapaEmbed);if(map.protocol!=='https:'||map.hostname!=='www.google.com'||!map.pathname.startsWith('/maps/embed'))errors.push('El mapa incrustado debe proceder de Google Maps.');}catch{errors.push('Revise el mapa incrustado.');}}
 if(data.galeria.some(item=>!/^[a-z][a-z0-9-]*$/.test(item.posicion)))errors.push('Revise la posición de las imágenes.');
 return [...errors,...validateTestimonials(data)];
}
