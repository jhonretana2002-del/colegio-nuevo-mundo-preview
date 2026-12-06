import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {renderSite} from './render-site.mjs';
import {renderPublication} from './render-publication.mjs';
import {mediaPaths} from '../lib/portable-content.mjs';
import {createGithubPublisher,checkPublication} from '../admin/github-publisher.mjs';
import {newTestimonial} from '../lib/testimonials.mjs';
const original=JSON.parse(await readFile(new URL('../contenido/colegio.json',import.meta.url),'utf8'));
const lumi=await readFile(new URL('../partials/lumi.html',import.meta.url),'utf8');
const config={repository:'test/site',branch:'main'};
const token='github_pat_solo_prueba';
function fakeGithub({current=original,files=mediaPaths(original),race=false,failBlob=false,lostResponse=false}={}){
 const calls=[],blobs=new Map();let ref='parent',treeEntries,created=0;
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
 const fetchApi=async(url,options={})=>{
  const route=new URL(url).pathname.replace('/repos/test/site','');const body=options.body?JSON.parse(options.body):null;
  calls.push({route,method:options.method,body});
  assert.equal(options.headers.Authorization,'Bearer '+token);
  if(route==='/git/ref/heads/main')return json({object:{sha:ref}});
  if(route==='/contents/contenido/colegio.json')return json({content:Buffer.from(JSON.stringify(current)).toString('base64')});
  if(route==='/git/commits/parent')return json({tree:{sha:'base-tree'}});
  if(route==='/git/trees/base-tree')return json({tree:files.map(path=>({path,mode:'100644',type:'blob'})),truncated:false});
  if(route==='/git/blobs'){if(failBlob)return json({},500);const sha='blob-'+(++created);blobs.set(sha,body);return json({sha});}
  if(route==='/git/trees'){treeEntries=body.tree;assert.equal(body.base_tree,'base-tree');return json({sha:'next-tree'});}
  if(route==='/git/commits'){assert.deepEqual(body.parents,['parent']);return json({sha:'next-commit'});}
  if(route==='/git/refs/heads/main'){
   assert.equal(body.force,false);
   if(race){ref='someone-else';return json({},422);}
   ref=body.sha;if(lostResponse)throw Error('Desconectado');return json({object:{sha:ref}});
  }
  throw Error('Ruta inesperada '+route);
 };
 return {fetchApi,calls,blobs,get entries(){return treeEntries;},get ref(){return ref;}};
}
function publish(fake,content=original,getFile=async()=>null){return createGithubPublisher(config,token,{fetchApi:fake.fetchApi}).publish({content,sourceSnapshot:JSON.stringify(original),lumiTemplate:lumi,getFile});}

test('el generador portable produce las mismas páginas que el generador local',async()=>{
 const built=await renderPublication(original,lumi);
 for(const [name,text] of built.files){const disk=await readFile(new URL('../'+name,import.meta.url),'utf8');assert.equal(text.replaceAll('\r\n','\n'),disk.replaceAll('\r\n','\n'),name);}
});
test('un cambio aparece en portada, contacto compartido y Lumi; conserva Unicode y escapa HTML',async()=>{
 const data=structuredClone(original);data.inicio.descripcion='Texto nuevo: educación <script>alert(1)</script>';data.contacto.direccion='Dirección nueva, San José';
 const {files}=await renderPublication(data,lumi);
 assert.match(files.get('index.html'),/Texto nuevo: educación &lt;script&gt;/);
 assert.match(files.get('contacto/index.html'),/Dirección nueva, San José/);
 assert.match(files.get('institucional-datos.js'),/Dirección nueva, San José/);
 assert.doesNotMatch(files.get('index.html'),/<script>alert/);
});
test('la misma fuente se puede generar para la raíz de un dominio dedicado',()=>{
 const data=structuredClone(original);data.basePath='/';data.publicUrl='https://colegio.example/';
 const home=renderSite(data,lumi).get('index.html');assert.match(home,/href="\/conocenos\/"/);assert.doesNotMatch(home,/colegio-nuevo-mundo-preview/);
});
test('publicación atómica: JSON, ocho páginas y multimedia en un único commit sin forzar rama',async()=>{
 const fake=fakeGithub();const data=structuredClone(original);data.inicio.titulo[0]='Nueva educación';data.visual.logo='assets/cargas/escudo-prueba.png';
 const result=await publish(fake,data,async()=>new Blob([new Uint8Array([1,2,3])],{type:'image/png'}));
 assert.equal(result.commit,'next-commit');assert.equal(fake.ref,'next-commit');assert.equal(result.pages.length,8);
 const names=fake.entries.map(x=>x.path);assert.ok(names.includes('contenido/colegio.json'));assert.ok(names.includes(data.visual.logo));assert.ok(names.includes('institucional-datos.js'));
 const entry=fake.entries.find(x=>x.path==='index.html');assert.match(fake.blobs.get(entry.sha).content,/Nueva educación/);
 assert.equal(fake.calls.filter(x=>x.method==='PATCH').length,1);
 assert.doesNotMatch(JSON.stringify([...fake.blobs.values()]),/github_pat_/);
});
test('un conflicto de contenido conserva GitHub intacto',async()=>{
 const current=structuredClone(original);current.nombre='Otro editor';const fake=fakeGithub({current});
 await assert.rejects(publish(fake),/proyecto cambió/);assert.equal(fake.calls.filter(x=>x.method==='POST'||x.method==='PATCH').length,0);
});
test('el guardado en GitHub incorpora testimonios nuevos y conserva las valoraciones actuales',async()=>{
 const fake=fakeGithub();const content=structuredClone(original);content.opiniones.push({...newTestimonial(),autor:'Familia de prueba',texto:'Testimonio de prueba',verificada:true,puntuacion:4});content.presentacionOpiniones.modo='mixto';
 await publish(fake,content);const entry=fake.entries.find(x=>x.path==='index.html');const html=fake.blobs.get(entry.sha).content;assert.match(html,/Familia de prueba/);assert.match(html,/Laura Méndez/);assert.match(html,/4 \/ 5 · Valoración compartida con el colegio/);
});
test('rechaza medios ausentes antes de crear blobs o commits',async()=>{
 const fake=fakeGithub({files:[]});await assert.rejects(publish(fake),/Falta el archivo/);assert.equal(fake.calls.filter(x=>x.method==='POST').length,0);
});
test('el autoguardado reutiliza los medios ya publicados sin volver a subirlos',async()=>{
 const data=structuredClone(original);data.visual.logo='assets/cargas/escudo-ya-publicado.png';
 const fake=fakeGithub({files:[...mediaPaths(original),data.visual.logo]});let reads=0;
 await publish(fake,data,async()=>{reads++;return new Blob(['archivo existente']);});
 assert.equal(reads,0);assert.ok(!fake.entries.some(entry=>entry.path===data.visual.logo));
});
test('un fallo de subida y una edición concurrente nunca sobrescriben la rama',async()=>{
 const upload=fakeGithub({failBlob:true});await assert.rejects(publish(upload));assert.equal(upload.ref,'parent');
 const race=fakeGithub({race:true});await assert.rejects(publish(race),/proyecto cambió/);assert.equal(race.ref,'someone-else');
});
test('reconoce un guardado confirmado aunque se pierda la respuesta y no duplica el commit',async()=>{
 const fake=fakeGithub({lostResponse:true});assert.equal((await publish(fake)).commit,'next-commit');assert.equal(fake.calls.filter(x=>x.route==='/git/commits').length,1);
});
test('no anuncia publicación hasta que las ocho páginas muestran la versión esperada',async()=>{
 const publication=await renderPublication(original,lumi);let count=0;
 const fetchSite=async()=>{count++;return new Response('<meta name="cnm-content" content="'+(count===8?'anterior':publication.hash)+'">');};
 assert.equal(await checkPublication(original.publicUrl,publication,{fetchSite}),false);assert.equal(count,8);
 assert.equal(await checkPublication(original.publicUrl,publication,{fetchSite:async()=>new Response('<meta name="cnm-content" content="'+publication.hash+'">')}),true);
});
test('bloquea enlaces ejecutables y atributos inyectados antes de generar una página',()=>{
 for(const mutate of [data=>data.contacto.facebook='javascript:alert(1)',data=>data.galeria[0].posicion='x" onload="alert(1)']){
  const data=structuredClone(original);mutate(data);assert.throws(()=>renderSite(data,lumi));
 }
});
