export function validateDraft(data){
 const errors=[];const a=data.admisiones;
 if(!data.nombre.trim()||data.inicio.titulo.some(line=>!line.trim()))errors.push('Complete el nombre del colegio y las tres líneas del título.');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.contacto.correo))errors.push('Revise el correo electrónico.');
 if(!/^\d{8,15}$/.test(data.contacto.whatsapp.numero))errors.push('WhatsApp debe contener entre 8 y 15 dígitos, incluido el código de país.');
 if((a.calendarioConfirmado||a.matriculaAbierta||a.aranceles.some(f=>f.monto!==null))&&!a.cursoLectivo)errors.push('Indique el curso lectivo antes de confirmar fechas o registrar aranceles.');
 if(a.matriculaAbierta&&!a.calendarioConfirmado)errors.push('Confirme el calendario antes de anunciar matrícula abierta.');
 if([...a.aranceles,a.reserva].some(f=>f.monto!==null&&(!Number.isFinite(f.monto)||f.monto<0)))errors.push('Los montos deben ser números iguales o mayores que cero.');
 if(data.oferta.some(item=>!item.items.length))errors.push('Cada área debe conservar su lista de asignaturas o idiomas.');
 const media=[data.visual?.logo,data.visual?.favicon,data.visual?.matriculaFondo,data.visual?.lumiSprite,data.inicio.video.archivo,data.inicio.video.poster,data.inicio.acompanamiento.imagen,...data.inicio.tarjetas.map(x=>x.imagen),...data.galeria.flatMap(x=>[x.imagen,x.imagenGrande])];
 if(media.some(path=>typeof path!=='string'||!/^[a-zA-Z0-9/_-]+\.(mp4|jpg|png|webp)$/.test(path)))errors.push('Las rutas multimedia deben ser archivos locales .mp4, .jpg, .png o .webp.');
 if(Object.values(data.visual?.colores??{}).length!==4||Object.values(data.visual.colores).some(color=>!/^#[0-9a-fA-F]{6}$/.test(color)))errors.push('Revise los cuatro colores de apariencia.');
 const filled=value=>typeof value==='string'&&Boolean(value.trim());
 if(!filled(data.bot?.bienvenida)||!filled(data.bot?.sinRespuesta)||!Array.isArray(data.bot?.faqs)||!data.bot.faqs.length||data.bot.faqs.some(faq=>!faq||!filled(faq.label)||!filled(faq.short)||!filled(faq.answer)||!Array.isArray(faq.keys)||!faq.keys.length||faq.keys.some(key=>!filled(key))||typeof faq.path!=='string'||!faq.path.match(/^(conocenos|oferta-educativa|vida-en-el-colegio|admisiones|contacto)\/(#[a-z0-9-]+)?$/)))errors.push('Revise la bienvenida, las preguntas, las respuestas, las palabras clave y los destinos de Lumi.');
 const tokens=new Set(['requisitos','costos','reserva','prematricula','periodo','cursoLectivo','oferta','direccion','horario']);
 if(Array.isArray(data.bot?.faqs)&&data.bot.faqs.some(faq=>typeof faq?.answer==='string'&&[...faq.answer.matchAll(/\{([^{}]+)\}/g)].some(([,key])=>!tokens.has(key))))errors.push('Una respuesta de Lumi contiene una variable desconocida.');
 return errors;
}
