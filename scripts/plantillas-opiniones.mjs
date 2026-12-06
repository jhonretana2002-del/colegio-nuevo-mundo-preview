import assert from '../lib/invariant.mjs';
export function renderOpinions(data,{e,external}){
 if(data.presentacionOpiniones?.modo==='ejemplos')return renderExamples(data.presentacionOpiniones,e);
 const opinions=(data.opiniones??[]).filter(item=>item.verificada);
 for(const item of opinions){
  assert.ok(item.autor && item.fecha && (item.tipo==='testimonio'?(!item.fuente||/^https:\/\//.test(item.fuente)):/^https:\/\//.test(item.fuente)),'Una opinión debe tener autor, fecha y fuente verificable cuando procede de una recomendación pública.');
  assert.ok(item.tipo==='recomendacion' || item.texto,'Una opinión escrita debe conservar el texto de la fuente.');
 }
 const rating=item=>{
  if(item.puntuacion!==undefined && item.puntuacion!==null){
   assert.ok(Number.isFinite(item.puntuacion) && item.puntuacion>=0 && item.puntuacion<=5 && item.escala===5, 'La puntuación debe proceder de la fuente y usar una escala de cinco.');
   const stars=Array.from({length:5},(_,i)=>`<span class="${i<Math.floor(item.puntuacion)?'star-filled':'star-empty'}">${i<Math.floor(item.puntuacion)?'★':'☆'}</span>`).join('');
   return `<div class="opinion-rating"><span class="opinion-stars" aria-hidden="true">${stars}</span><span>${e(item.puntuacion)} / 5 · ${e(item.plataforma??(item.tipo==='testimonio'?'Valoración compartida con el colegio':'Facebook'))}</span></div>`;
  }
  if(item.tipo==='testimonio')return '';
  return '<div class="opinion-rating"><span class="opinion-recommend-star" aria-hidden="true">★</span><span>Recomienda el colegio<small>Recomendación positiva · sin nota numérica</small></span></div>';
 };
 const cards=opinions.map(item=>`<article class="opinion-card"><p class="opinion-type">${item.tipo==='testimonio'?'Testimonio compartido con el colegio':'Recomendación pública · '+e(item.plataforma??'Facebook')}</p><div class="opinion-author"><span aria-hidden="true">${e(item.autor.slice(0,1))}</span><div><h3>${e(item.autor)}</h3><time datetime="${e(item.fecha)}">${e(item.fechaTexto??item.fecha)}</time>${item.vinculoFamiliarConfirmado?'<small>Madre, padre o encargado · vínculo confirmado</small>':''}</div></div>${item.texto?`<blockquote><p>${e(item.texto)}</p></blockquote>`:`<p class="opinion-message">Recomienda al Colegio Nuevo Mundo CR.</p><p class="opinion-context">Recomendación sin comentario escrito.</p>`}${rating(item)}${item.fuente?external(item.fuente,'Ver recomendación original','opinion-link'):''}</article>`);
 cards.push(`<article class="opinion-card opinion-invitation"><p class="opinion-type">Participa en la comunidad</p><h3>Tu experiencia puede orientar a otra familia.</h3><p class="opinion-message">Consulta las recomendaciones públicas o comparte tu experiencia en el perfil del colegio.</p>${external(data.contacto.facebook+'/reviews/','Ir a recomendaciones','opinion-link')}</article>`);
 cards.push(`<article class="opinion-card opinion-invitation"><p class="opinion-type">Conoce el colegio</p><h3>Una comunidad que aprende y comparte.</h3><p class="opinion-message">Descubre las actividades y novedades que el colegio comparte en sus redes.</p>${external(data.contacto.instagram,'Explorar nuestra comunidad','opinion-link')}</article>`);
 if(data.presentacionOpiniones?.modo==='mixto')cards.push(renderExampleCards(data.presentacionOpiniones,e));
 const originals=cards.join('');
 // Copia visual para continuidad; sin duplicar elementos en el recorrido de teclado.
 const copies=originals.replaceAll('<a ', '<a tabindex="-1" ');
 return `<section class="home-opinions" id="opiniones" aria-labelledby="opinions-title"><div class="container"><p class="eyebrow">Experiencias y comunidad</p><h2 id="opinions-title">${data.presentacionOpiniones?.titulo?e(data.presentacionOpiniones.titulo):'Lo que comparte<br>nuestra comunidad.'}</h2><p class="opinions-intro">Recomendaciones públicas y espacios para conocer el Colegio Nuevo Mundo.</p><p class="opinions-source-note">${opinions.length} ${opinions.length===1?'testimonio o recomendación revisado':'testimonios y recomendaciones revisados'}. Las tarjetas de invitación no son testimonios ni calificaciones.${data.presentacionOpiniones?.modo==='mixto'?' '+e(data.presentacionOpiniones.aviso):''}</p><button id="opinions-toggle" class="opinions-toggle" type="button" aria-controls="opinions-track" aria-pressed="false" hidden>Pausar carrusel</button></div><div class="opinions-marquee"><div class="opinions-track" id="opinions-track"><div class="opinions-set">${originals}</div><div class="opinions-set opinions-copy" aria-hidden="true">${copies}</div></div></div><div class="container"><p class="opinions-note">Se conserva la fecha original de cada recomendación. El vínculo familiar se indica únicamente cuando lo confirma el colegio.</p></div></section>`;
}

function renderExampleCards(config,e){
 return config.ejemplos.map(item=>{
  assert.ok(item.tipo==='ejemplo' && Number.isInteger(item.puntuacion) && item.puntuacion>=1 && item.puntuacion<=5 && item.autor && item.texto,'Los ejemplos deben identificarse como tales y tener entre 1 y 5 estrellas.');
  const stars='★'.repeat(item.puntuacion)+'☆'.repeat(5-item.puntuacion);
  const description=item.puntuacion===5?'Cinco estrellas de ejemplo; no es una calificación real':item.puntuacion+' de 5 estrellas de ejemplo; no es una calificación real';
  return `<article class="opinion-card opinion-example"><div class="opinion-author"><span aria-hidden="true"></span><div><h3>${e(item.autor)}</h3><small class="opinion-example-label">Reseña de ejemplo · nombre ficticio</small></div></div><blockquote><p>«${e(item.texto)}»</p></blockquote><div class="opinion-rating opinion-example-rating" role="img" aria-label="${e(description)}"><span class="opinion-stars" aria-hidden="true">${stars}</span></div></article>`;
 }).join('');
}
function renderExamples(config,e){
 if(!config.ejemplos.length)return '';
 const cards=renderExampleCards(config,e);
 return `<section class="home-opinions" id="opiniones" aria-labelledby="opinions-title"><div class="container"><p class="eyebrow">Experiencias de familias · muestra de diseño</p><h2 id="opinions-title">${e(config.titulo)}</h2><p class="opinions-intro">Así se presentarán las experiencias de las familias del Colegio Nuevo Mundo.</p><p class="opinions-example-notice">${e(config.aviso)}</p><button id="opinions-toggle" class="opinions-toggle" type="button" aria-controls="opinions-track" aria-pressed="false" hidden>Pausar carrusel</button></div><div class="opinions-marquee"><div class="opinions-track" id="opinions-track"><div class="opinions-set">${cards}</div><div class="opinions-set opinions-copy" aria-hidden="true">${cards}</div></div></div></section>`;
}
