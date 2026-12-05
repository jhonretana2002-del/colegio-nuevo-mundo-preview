import {readFile, access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const data=JSON.parse(await readFile(path.join(root,'contenido/colegio.json'),'utf8'));
const pages=['index.html','conocenos/index.html','oferta-educativa/index.html','vida-en-el-colegio/index.html','admisiones/index.html','contacto/index.html','noticias/index.html','404.html'];
const html=new Map(await Promise.all(pages.map(async name=>[name,await readFile(path.join(root,name),'utf8')])));
const identifiers=new Map([...html].map(([name,source])=>[name,new Set([...source.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]))]));
for(const [name,source] of html){
 assert.match(source,/<h1\b/,`${name}: falta h1`);
 assert.doesNotMatch(source,/precios?|costos?|aranceles?|mensualidades|tarifas|colones|₡/i,`${name}: referencia económica visible`);
 for(const [,attribute,value] of source.matchAll(/\b(href|src|data-src)="([^"]+)"/g)){
  if(value.startsWith('#')){assert.ok(identifiers.get(name).has(value.slice(1)),`${name}: ancla ${value}`);continue;}
  if(!value.startsWith(data.basePath))continue;
  const target=new URL(value,'https://example.invalid');
  let relative=decodeURIComponent(target.pathname.slice(data.basePath.length));
  if(!relative||relative.endsWith('/'))relative+='index.html';
  await access(path.join(root,relative));
  if(target.hash&&identifiers.has(relative))assert.ok(identifiers.get(relative).has(decodeURIComponent(target.hash.slice(1))),`${name}: ancla ${value}`);
 }
}
for(const resource of [data.visual.logo,data.visual.favicon,data.visual.matriculaFondo,data.visual.lumiSprite,data.inicio.video.archivo,data.inicio.video.poster,...data.galeria.flatMap(x=>[x.imagen,x.imagenGrande])])await access(path.join(root,resource));
const runtime=JSON.parse((await readFile(path.join(root,'institucional-datos.js'),'utf8')).split('window.colegioContent = ')[1].trim().replace(/;$/,''));
assert.doesNotMatch(JSON.stringify(runtime),/precios?|costos?|aranceles?|mensualidades|tarifas|colones|₡/i,'Lumi: referencia económica');
assert.equal(runtime.faqs.length,data.bot.faqs.length);
for(const [index,faq] of runtime.faqs.entries()){
 assert.equal(faq.label,data.bot.faqs[index].label);
 assert.ok(faq.answer.trim(),`Lumi: respuesta vacía ${index+1}`);
 assert.doesNotMatch(faq.answer,/\{[^{}]+\}/,`Lumi: variable sin resolver ${index+1}`);
 const target=new URL(faq.url,'https://example.invalid');
 let relative=target.pathname.slice(data.basePath.length);if(!relative||relative.endsWith('/'))relative+='index.html';
 assert.ok(identifiers.has(relative),`Lumi: destino ${faq.url}`);
 if(target.hash)assert.ok(identifiers.get(relative).has(target.hash.slice(1)),`Lumi: ancla ${faq.url}`);
}
console.log(`Correcto: ${pages.length} páginas, recursos locales y ${runtime.faqs.length} respuestas de Lumi.`);
