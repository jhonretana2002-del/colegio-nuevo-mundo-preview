import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm,readFile,symlink} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createPortableApp} from './portable-server.mjs';
import {newTestimonial} from '../lib/testimonials.mjs';
import {randomUUID} from 'node:crypto';
const key='private-test-key-'.repeat(5),origin='https://colegio.example';
test('el punto de entrada funciona a través del enlace de publicación',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'colegio-entry-test-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const link=path.join(root,'entry.mjs');
 try{await symlink(fileURLToPath(new URL('./portable-server.mjs',import.meta.url)),link);}
 catch(error){if(process.platform==='win32'&&error.code==='EPERM'){t.skip('Windows requiere permiso para enlaces');return;}throw error;}
 await promisify(execFile)(process.execPath,[link,'--init'],{env:{...process.env,DATA_ROOT:path.join(root,'data'),SITE_ORIGIN:origin,EDITOR_KEY:key},windowsHide:true});
 assert.ok(JSON.parse(await readFile(path.join(root,'data','active.json'),'utf8')).id);
});
async function fixture(t){
 const root=await mkdtemp(path.join(tmpdir(),'colegio-portable-test-'));
 const app=await createPortableApp({dataRoot:root,origin,editorKey:key});const server=createServer(app.handler);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const url='http://127.0.0.1:'+server.address().port;
 const headers={'x-colegio-editor-key':key,origin,'x-colegio-editor':'1'};
 const publish=async(content,hash)=>fetch(url+'/api/editor/publish',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({content,expectedHash:hash??(await app.active()).hash})});
 return {app,root,url,headers,publish};
}
test('arranca sin base de datos y sirve el sitio en la raíz del dominio',async t=>{
 const {url,app}=await fixture(t);assert.equal((await app.current()).basePath,'/');
 const response=await fetch(url+'/');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const html=await response.text();assert.match(html,/href="\/conocenos\/"/);assert.doesNotMatch(html,/colegio-nuevo-mundo-preview/);
});
test('no permite ver el panel ni escribir sin la autorización privada del proxy',async t=>{
 const {url}=await fixture(t);for(const name of ['/admin/','/api/editor/runtime.js'])assert.equal((await fetch(url+name)).status,401);
 assert.equal((await fetch(url+'/api/editor/publish',{method:'POST',body:'{}'})).status,401);
});
test('el panel del dedicado detecta el servicio y no recibe secretos',async t=>{
 const {url,headers}=await fixture(t);const html=await(await fetch(url+'/admin/',{headers})).text();assert.match(html,/api\/editor\/runtime.js/);assert.doesNotMatch(html,new RegExp(key));
 const script=await(await fetch(url+'/api/editor/runtime.js',{headers})).text();assert.match(script,/enabled:true/);assert.doesNotMatch(script,new RegExp(key));
});
test('rechaza peticiones cruzadas y cuerpos que no sean JSON',async t=>{
 const {url,headers}=await fixture(t);
 assert.equal((await fetch(url+'/api/editor/publish',{method:'POST',headers:{...headers,origin:'https://otro.example'},body:'{}'})).status,403);
 assert.equal((await fetch(url+'/api/editor/publish',{method:'POST',headers,body:'{}'})).status,415);
});
test('Guardar aplica texto, contacto y Lumi directamente y persiste al reiniciar',async t=>{
 const {url,app,root,publish}=await fixture(t);const content=await app.current();content.inicio.antetitulo='Cambio directo en el dedicado';content.contacto.direccion='Dirección actualizada en San José';
 const response=await publish(content);assert.equal(response.status,200);const result=await response.json();
 assert.match(await(await fetch(url+'/')).text(),/Cambio directo en el dedicado/);
 assert.match(await(await fetch(url+'/contacto/')).text(),/Dirección actualizada en San José/);
 assert.match(await(await fetch(url+'/institucional-datos.js')).text(),/Dirección actualizada en San José/);
 assert.equal((await(await fetch(url+'/contenido/publicacion.json')).json()).contentHash,result.hash);
 const restarted=await createPortableApp({dataRoot:root,origin,editorKey:key});assert.equal((await restarted.current()).inicio.antetitulo,content.inicio.antetitulo);
});
test('un conflicto o contenido inválido conserva la versión anterior completa',async t=>{
 const {app,publish}=await fixture(t);const content=await app.current();const previous=await app.active();
 content.inicio.antetitulo='Primera edición';assert.equal((await publish(content,previous.hash)).status,200);
 content.inicio.antetitulo='Edición obsoleta';assert.equal((await publish(content,previous.hash)).status,409);
 content.visual.logo='assets/cargas/falta-123456789012.png';assert.equal((await publish(content)).status,400);
 assert.equal((await app.current()).inicio.antetitulo,'Primera edición');assert.equal((await app.current()).visual.logo.includes('falta'),false);
});
test('la familia confirma, el personal da seguimiento y la bandeja persiste',async t=>{
 const {url,root,headers}=await fixture(t);
 const request={id:randomUUID(),name:'Familia de prueba',role:'Madre, padre o encargado',phone:'0000-0000',
  email:'',level:'Deseo orientación sobre el nivel',message:'Información sobre matrícula',consent:true};
 const send=(data,site=origin)=>fetch(url+'/api/admissions',{method:'POST',headers:{origin:site,'content-type':'application/json'},body:JSON.stringify(data)});
 const inbox='/api/admin/admissions',privateHeaders={...headers,'content-type':'application/json'};
 assert.match(await(await fetch(url+'/admisiones/')).text(),/id="admission-send"/);
 assert.equal((await send({...request,consent:false})).status,400);
 assert.equal((await send(request,'https://otra.example')).status,403);
 for(let i=0;i<2;i++){const reply=await send(request);assert.equal(reply.status,201);assert.deepEqual(await reply.json(),{id:request.id});}
 assert.equal((await fetch(url+inbox)).status,401);
 const list=await(await fetch(url+inbox+'?q=matricula&level=Orientaci%C3%B3n',{headers})).json();
 assert.equal(list.total,1);assert.equal(list.items[0].status,'nueva');
 const update=(method,input)=>fetch(url+inbox+'/'+request.id,{method,headers:privateHeaders,body:JSON.stringify(input)});
 assert.equal((await update('PATCH',{status:'en_contacto',revision:1})).status,200);
 assert.equal((await update('PATCH',{status:'resuelta',revision:1})).status,409);
 await createPortableApp({dataRoot:root,origin,editorKey:key});
 const followed=await(await fetch(url+inbox+'?status=en_contacto',{headers})).json();
 assert.equal(followed.total,1);
 assert.equal((await update('DELETE',{revision:2})).status,200);
 const empty=await(await fetch(url+inbox+'?page=2',{headers})).json();
 assert.deepEqual(empty,{items:[],total:0,page:1});
});
test('acepta medios con huella válida, rechaza archivos falsos y permite streaming',async t=>{
 const {url,headers,app,publish}=await fixture(t);const png=Buffer.from([137,80,78,71,13,10,26,10,1,2,3]);const hash=createHash('sha256').update(png).digest('hex').slice(0,12);const name=`assets/cargas/escudo-${hash}.png`;
 let response=await fetch(url+'/api/editor/media?path='+name,{method:'POST',headers,body:png});assert.equal(response.status,200);
 assert.equal((await fetch(url+'/api/editor/media?path='+name,{headers})).status,200);
 assert.equal((await fetch(url+'/api/editor/media?path=assets/cargas/falta-123456789012.png',{headers})).status,404);
 response=await fetch(url+'/api/editor/media?path='+name,{method:'POST',headers,body:Buffer.from('otro archivo')});assert.equal(response.status,400);
 const content=await app.current();content.visual.logo=name;assert.equal((await publish(content)).status,200);
 const image=await fetch(url+'/'+name,{headers:{Range:'bytes=0-7'}});assert.equal(image.status,206);assert.equal((await image.arrayBuffer()).byteLength,8);assert.equal(image.headers.get('x-content-type-options'),'nosniff');
});
test('no expone código de servidor, instalación, Git ni configuración privada',async t=>{
 const {url}=await fixture(t);for(const name of ['.git/config','.env','server/portable-server.mjs','deploy/instalar-ubuntu.sh','assets/../server/portable-server.mjs'])assert.equal((await fetch(url+'/'+name)).status,404,name);
});
test('guarda altas, cambios y bajas de valoraciones sin rechazar la nueva longitud',async t=>{
 const {app,publish,url}=await fixture(t);const data=await app.current();const initial=data.presentacionOpiniones.ejemplos.length;
 data.presentacionOpiniones.ejemplos.push({autor:'Ejemplo de prueba',texto:'Texto de prueba',puntuacion:4,tipo:'ejemplo'});assert.equal((await publish(data)).status,200);assert.equal((await app.current()).presentacionOpiniones.ejemplos.length,initial+1);
 data.presentacionOpiniones.ejemplos.splice(0,1);data.presentacionOpiniones.ejemplos[0].texto='Comentario editado desde el panel';assert.equal((await publish(data)).status,200);assert.match(await(await fetch(url+'/')).text(),/Comentario editado desde el panel/);
 const opinion={...newTestimonial(),autor:'Familia de prueba',texto:'Testimonio de prueba',verificada:true};data.opiniones.push(opinion);data.presentacionOpiniones.modo='mixto';assert.equal((await publish(data)).status,200);assert.match(await(await fetch(url+'/')).text(),/Familia de prueba/);
 data.opiniones.pop();assert.equal((await publish(data)).status,200);assert.doesNotMatch(await(await fetch(url+'/')).text(),/Familia de prueba/);
});
