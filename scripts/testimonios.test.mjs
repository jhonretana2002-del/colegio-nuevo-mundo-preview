import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {newTestimonial,validateTestimonials} from '../lib/testimonials.mjs';
import {compatibleDraft} from '../admin/autoguardado.mjs';
import {renderOpinions} from './plantillas-opiniones.mjs';
import {validateDraft} from '../admin/validacion.mjs';
const original=JSON.parse(await readFile(new URL('../contenido/colegio.json',import.meta.url),'utf8'));
const helpers={e:value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;'),external:(url,label)=>`<a href="${url}">${label}</a>`};
test('conserva las tres valoraciones actuales y su identificación de ejemplo',()=>{
 assert.deepEqual(validateTestimonials(original),[]);assert.equal(original.presentacionOpiniones.ejemplos.length,3);
 const html=renderOpinions(original,helpers);for(const item of original.presentacionOpiniones.ejemplos){assert.match(html,new RegExp(item.autor));assert.ok(html.includes(item.texto));}
 assert.equal((html.match(/Reseña de ejemplo · nombre ficticio/g)||[]).length,6);
});
test('permite editar estrellas, agregar y quitar ejemplos, incluso quitar todos',()=>{
 const data=structuredClone(original);data.presentacionOpiniones.ejemplos[0].puntuacion=4;assert.match(renderOpinions(data,helpers),/★★★★☆/);
 data.presentacionOpiniones.ejemplos.push({autor:'Nombre de prueba',texto:'Comentario de prueba',puntuacion:3,tipo:'ejemplo'});assert.equal(compatibleDraft(original,data),true);assert.deepEqual(validateTestimonials(data),[]);
 data.presentacionOpiniones.ejemplos=[];assert.equal(renderOpinions(data,helpers),'');assert.equal(compatibleDraft(original,data),true);
});
test('un testimonio nuevo se guarda oculto hasta revisarlo y no inventa estrellas ni Facebook',()=>{
 const data=structuredClone(original);const opinion=newTestimonial();opinion.autor='Familia de prueba';opinion.texto='Comentario recibido directamente';data.opiniones.push(opinion);data.presentacionOpiniones.modo='mixto';
 assert.equal(compatibleDraft(original,data),true);assert.deepEqual(validateTestimonials(data),[]);assert.ok(!renderOpinions(data,helpers).includes(opinion.autor));
 opinion.verificada=true;assert.deepEqual(validateDraft(data),[]);let html=renderOpinions(data,helpers);assert.ok(html.includes(opinion.autor));assert.ok(html.includes(original.presentacionOpiniones.ejemplos[0].autor));
 opinion.puntuacion=4;html=renderOpinions(data,helpers);assert.ok(html.includes('4 / 5 · Valoración compartida con el colegio'));assert.ok(!html.includes('4 / 5 · Facebook'));
});
test('rechaza valoraciones inválidas, fuentes ejecutables y testimonios visibles incompletos',()=>{
 for(const mutate of [data=>data.presentacionOpiniones.ejemplos[0].puntuacion=6,data=>data.opiniones[0].fuente='javascript:alert(1)',data=>data.opiniones.push({...newTestimonial(),verificada:true}),data=>data.opiniones[0].fecha='2026-02-30']){const data=structuredClone(original);mutate(data);assert.ok(validateTestimonials(data).length);}
});
test('el cambio de longitud se permite solo en las listas editoriales de valoraciones',()=>{
 const data=structuredClone(original);data.oferta.pop();assert.equal(compatibleDraft(original,data),false);
 data.oferta=structuredClone(original.oferta);data.opiniones.push({...newTestimonial(),html:'<script>no permitido</script>'});assert.equal(compatibleDraft(original,data),false);
});
