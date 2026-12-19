import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,mkdir,rename,stat,realpath,rm,appendFile,link} from 'node:fs/promises';
import {randomUUID,createHash,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {renderPublication} from '../scripts/render-publication.mjs';
import {mediaPaths} from '../lib/portable-content.mjs';
import {validateDraft} from '../admin/validacion.mjs';
import {compatibleDraft} from '../admin/autoguardado.mjs';
import {admissionsStore} from './admissions.mjs';

const defaultApp=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const mediaPattern=/^[a-zA-Z0-9][a-zA-Z0-9/_-]*\.(?:png|jpg|webp|mp4)$/;
const uploadPattern=/^assets\/cargas\/[a-z0-9-]+-([a-f0-9]{12})\.(png|jpg|webp|mp4)$/;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.mp4':'video/mp4','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8'};
const fail=(status,message)=>Object.assign(new Error(message),{status});
const equal=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const json=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));};
async function body(req,limit){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>limit)throw fail(413,'El archivo o contenido supera el tamaño permitido.');chunks.push(chunk);}return Buffer.concat(chunks);}
async function exists(file){try{await stat(file);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}
async function inside(root,name){const target=path.resolve(root,name);const resolved=await realpath(target);const parent=await realpath(root);if(!resolved.startsWith(parent+path.sep))throw fail(403,'Ruta no permitida.');return resolved;}
function staticAllowed(name){
 if(/^[a-zA-Z0-9_-]+\.(?:css|js|svg|png|jpg|webp|mp4|woff2)$/.test(name))return true;
 if(/^admin\/[a-zA-Z0-9_-]+\.(?:html|css|js|mjs|json)$/.test(name))return true;
 if(/^lib\/[a-zA-Z0-9_-]+\.mjs$/.test(name))return true;
 if(/^scripts\/(?:render-site|render-publication|plantillas-portada|plantillas-opiniones)\.mjs$/.test(name))return true;
 return /^assets\/[a-zA-Z0-9/_-]+\.(?:woff2|txt|json|png|jpg|webp|mp4)$/.test(name)||name==='partials/lumi.html';
}
async function sendFile(req,res,file,noStore=false){
 const info=await stat(file);if(!info.isFile())throw fail(404,'No encontrado.');
 const headers={'Content-Type':mime[path.extname(file)]??'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':noStore?'no-store':'public, max-age=300','Accept-Ranges':'bytes'};
 let start=0,end=info.size-1,status=200;
 if(req.headers.range){const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);if(!match||(!match[1]&&!match[2])){res.writeHead(416,{'Content-Range':`bytes */${info.size}`});res.end();return;}
  start=match[1]?Number(match[1]):Math.max(0,info.size-Number(match[2]));end=match[1]&&match[2]?Number(match[2]):info.size-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=info.size){res.writeHead(416,{'Content-Range':`bytes */${info.size}`});res.end();return;}
  end=Math.min(end,info.size-1);status=206;headers['Content-Range']=`bytes ${start}-${end}/${info.size}`;
 }
 headers['Content-Length']=Math.max(0,end-start+1);res.writeHead(status,headers);
 if(req.method==='HEAD'||!info.size){res.end();return;}createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
}

export async function createPortableApp({appRoot=defaultApp,dataRoot,origin,editorKey}){
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password)throw Error('SITE_ORIGIN debe ser un origen HTTPS sin ruta.');
 if(!path.isAbsolute(dataRoot??'')||!editorKey||editorKey.length<48)throw Error('Configure DATA_ROOT absoluto y EDITOR_KEY privado de al menos 48 caracteres.');
 appRoot=await realpath(appRoot);await mkdir(dataRoot,{recursive:true});dataRoot=await realpath(dataRoot);
 if(dataRoot===path.parse(dataRoot).root||dataRoot===appRoot||dataRoot.startsWith(appRoot+path.sep)||appRoot.startsWith(dataRoot+path.sep))throw Error('Los datos deben quedar en una carpeta dedicada, separada del código.');
 const versions=path.join(dataRoot,'versions'),uploads=path.join(dataRoot,'uploads');await mkdir(versions,{recursive:true});await mkdir(uploads,{recursive:true});
 const admissions=admissionsStore(path.join(dataRoot,'admissions.sqlite'));
 const lumi=await readFile(path.join(appRoot,'partials/lumi.html'),'utf8');let writing=false;
 const activeFile=path.join(dataRoot,'active.json');
 async function active(){const item=JSON.parse(await readFile(activeFile,'utf8'));if(!/^[0-9a-f-]{36}$/.test(item.id)||!/^[0-9a-f]{64}$/.test(item.hash))throw Error('La versión activa es inválida.');return item;}
 const versionPath=item=>path.join(versions,item.id);
 async function content(item){return JSON.parse(await readFile(path.join(versionPath(item),'contenido/colegio.json'),'utf8'));}
 async function mediaFile(name){if(!mediaPattern.test(name)||name.startsWith('/'))throw fail(400,'Ruta multimedia inválida.');return inside(name.startsWith('assets/cargas/')?uploads:appRoot,name.startsWith('assets/cargas/')?name.slice('assets/cargas/'.length):name);}
 async function writeVersion(data,previous=null){
  const errors=validateDraft(data);if(errors.length)throw fail(400,errors.join(' '));
  if(data.basePath!=='/'||data.publicUrl!==origin+'/')throw fail(400,'La dirección del sitio no se puede cambiar desde el editor.');
  for(const name of mediaPaths(data)){try{await mediaFile(name);}catch{throw fail(400,'Falta un archivo del contenido: '+name);}}
  const built=await renderPublication(data,lumi,{receiveAdmissions:true});const id=randomUUID();const staging=path.join(versions,'.preparing-'+id);const target=path.join(versions,id);
  await mkdir(staging);
  try{
   for(const [name,text] of built.files){const file=path.join(staging,name);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,text,{flag:'wx'});}
   await rename(staging,target);
   const record={id,hash:built.hash,createdAt:new Date().toISOString(),previous:previous?.id??null};
   const next=path.join(dataRoot,'active-'+id+'.tmp');await writeFile(next,JSON.stringify(record)+'\n',{flag:'wx'});await rename(next,activeFile);
   return {...record,pages:built.pages};
  }catch(error){await rm(staging,{recursive:true,force:true});throw error;}
 }
 if(!await exists(activeFile)){const initial=JSON.parse(await readFile(path.join(appRoot,'contenido/colegio.json'),'utf8'));initial.basePath='/';initial.publicUrl=origin+'/';await writeVersion(initial);}
 else {
  const previous=await active(),saved=await content(previous);
  if(!(await readFile(path.join(versionPath(previous),'admisiones/index.html'),'utf8')).includes('id="admission-send"'))await writeVersion(saved,previous);
 }

 function requireEditor(req,write=false){
  if(!equal(req.headers['x-colegio-editor-key'],editorKey))throw fail(401,'Acceso del administrador requerido.');
  if(write&&(req.headers.origin!==origin||req.headers['x-colegio-editor']!=='1'))throw fail(403,'La solicitud no procede del panel autorizado.');
 }
 async function handler(req,res){
  try{
   let pathname;let parsed;try{parsed=new URL(req.url,'http://127.0.0.1');pathname=decodeURIComponent(parsed.pathname);}catch{throw fail(400,'Dirección inválida.');}
   const editor=pathname==='/admin'||pathname.startsWith('/admin/')||pathname.startsWith('/api/editor/')||pathname.startsWith('/api/admin/');
   if(editor)requireEditor(req,!['GET','HEAD'].includes(req.method));
   if(pathname==='/api/admissions'||pathname==='/api/admin/admissions'||pathname.startsWith('/api/admin/admissions/')){
    if(req.method==='GET'&&pathname==='/api/admin/admissions'){json(res,200,admissions.list(parsed.searchParams));return;}
    const incoming=pathname==='/api/admissions'&&req.method==='POST';
    const record=pathname.match(/^\/api\/admin\/admissions\/([^/]+)$/);
    if(!incoming&&!(record&&['PATCH','DELETE'].includes(req.method)))throw fail(405,'Método no permitido.');
    if(req.headers.origin!==origin)throw fail(403,'Origen de solicitud inválido.');
    if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')throw fail(415,'Se requiere JSON.');
    const bytes=await body(req,8192);
    let input;try{input=JSON.parse(bytes);}catch{throw fail(400,'Solicitud inválida.');}
    if(incoming)json(res,201,admissions.receive(input));
    else json(res,200,admissions.change(record[1],input,req.method==='DELETE'));
    return;
   }
   if(req.method==='GET'&&pathname==='/healthz'){json(res,200,{ready:true});return;}
   if(req.method==='GET'&&pathname==='/api/editor/runtime.js'){
    res.writeHead(200,{'Content-Type':mime['.js'],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end('window.colegioServer = {enabled:true};\n');return;
   }
   if(req.method==='GET'&&pathname==='/api/editor/media'){
    const name=parsed.searchParams.get('path')??'';if(!uploadPattern.test(name))throw fail(400,'Ruta de archivo inválida.');
    try{await mediaFile(name);}catch(error){if(error.code==='ENOENT')throw fail(404,'Archivo todavía no subido.');throw error;}
    json(res,200,{path:name,exists:true});return;
   }
   if(req.method==='POST'&&pathname==='/api/editor/media'){
    const name=parsed.searchParams.get('path')??'';const match=uploadPattern.exec(name);if(!match)throw fail(400,'El nombre del archivo no es válido.');
    const data=await body(req,(match[2]==='mp4'?100:12)*1024*1024);
    const signatures={png:data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpg:data[0]===255&&data[1]===216&&data[2]===255,webp:data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,12)==='WEBP',mp4:data.toString('ascii',4,8)==='ftyp'};
    if(!signatures[match[2]]||createHash('sha256').update(data).digest('hex').slice(0,12)!==match[1])throw fail(400,'El archivo no coincide con su tipo o identificador.');
    const file=path.join(uploads,name.slice('assets/cargas/'.length));
    const temporary=file+'.'+randomUUID()+'.tmp';
    try{await writeFile(temporary,data,{flag:'wx'});await link(temporary,file);}catch(error){if(error.code!=='EEXIST')throw error;if(!equal(createHash('sha256').update(await readFile(file)).digest('hex'),createHash('sha256').update(data).digest('hex')))throw fail(409,'Ya existe otro archivo con ese nombre.');}finally{await rm(temporary,{force:true});}
    json(res,200,{path:name});return;
   }
   if(req.method==='POST'&&pathname==='/api/editor/publish'){
    if(writing)throw fail(409,'Otra publicación está en curso. Intente de nuevo.');writing=true;
    try{
     if(!req.headers['content-type']?.startsWith('application/json'))throw fail(415,'Se requiere contenido JSON.');
     let request;try{request=JSON.parse((await body(req,2*1024*1024)).toString('utf8'));}catch(error){if(error.status)throw error;throw fail(400,'Contenido JSON inválido.');}
     const previous=await active();if(request.expectedHash!==previous.hash)throw fail(409,'Otra persona modificó el contenido. Su borrador se conserva; recargue antes de publicar.');
     if(!compatibleDraft(await content(previous),request.content))throw fail(400,'La estructura del contenido no es compatible.');
     const result=await writeVersion(request.content,previous);
     // El puntero ya es visible. Un fallo de auditoría no debe hacer creer que no se guardó.
     await appendFile(path.join(dataRoot,'events.jsonl'),JSON.stringify({action:'publish',id:result.id,hash:result.hash,at:result.createdAt})+'\n').catch(()=>{});
     json(res,200,result);return;
    }finally{writing=false;}
   }
   if(pathname.startsWith('/api/'))throw fail(404,'Operación no disponible.');
   if(!['GET','HEAD'].includes(req.method))throw fail(405,'Método no permitido.');
   if(pathname==='/admin'){res.writeHead(302,{Location:'/admin/'});res.end();return;}
   let name=pathname.slice(1);if(!name||name.endsWith('/'))name+='index.html';
   const item=await active();const file=path.join(versionPath(item),name);
   const generated=new Set(['index.html','404.html','conocenos/index.html','oferta-educativa/index.html','vida-en-el-colegio/index.html','admisiones/index.html','contacto/index.html','noticias/index.html','visual.css','institucional-datos.js','contenido/colegio.json','contenido/publicacion.json']);
   if(generated.has(name)){await sendFile(req,res,file,true);return;}
   if(name.startsWith('assets/cargas/')){await sendFile(req,res,await mediaFile(name));return;}
   if(!staticAllowed(name))throw fail(404,'No encontrado.');
   const staticFile=await inside(appRoot,name);
   if(name==='admin/index.html'||name==='admin/admisiones.html'){
    let html=await readFile(staticFile,'utf8');
    if(name==='admin/index.html')html=html.replace('</head>','<script src="/api/editor/runtime.js"></script></head>');
    else html=html.replace('data-static-preview="true"','data-static-preview="false"');
    res.writeHead(200,{'Content-Type':mime['.html'],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:html);return;
   }
   await sendFile(req,res,staticFile,name.startsWith('admin/')||name.startsWith('lib/')||name.startsWith('scripts/'));
  }catch(error){if(res.headersSent){res.destroy();return;}const status=error.status??(error.code==='ENOENT'?404:500);json(res,status,{error:status===500?'No se pudo completar la operación. Revise el servicio del servidor.':error.message});}
 }
 return {handler,current:async()=>content(await active()),active,dataRoot};
}

if(process.argv[1]&&await realpath(path.resolve(process.argv[1])).catch(()=>null)===fileURLToPath(import.meta.url)){
 const app=await createPortableApp({dataRoot:process.env.DATA_ROOT,origin:process.env.SITE_ORIGIN,editorKey:process.env.EDITOR_KEY});
 if(process.argv.includes('--init')){console.log('Contenido inicial preparado; los datos existentes se conservaron.');}
 else{
  const port=Number(process.env.PORT??4874);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Puerto inválido.');
  const server=createServer(app.handler);server.requestTimeout=120000;server.headersTimeout=15000;
  server.listen(port,'127.0.0.1',()=>console.log('Servicio portable listo en 127.0.0.1:'+port));
 }
}
