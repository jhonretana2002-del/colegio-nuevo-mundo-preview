import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const prefix='/colegio-nuevo-mundo-preview/';
const portIndex=process.argv.indexOf('--port');
const port=Number(portIndex<0?4873:process.argv[portIndex+1]);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Puerto inválido.');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.mp4':'video/mp4','.woff2':'font/woff2'};

createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(!pathname.startsWith(prefix)){res.writeHead(302,{Location:prefix});res.end();return;}
  const relative=pathname.slice(prefix.length);
  const target=path.resolve(root,relative||'index.html');
  if(target!==root&&!target.startsWith(root+path.sep)){res.writeHead(403);res.end('Acceso denegado');return;}
  const file=(await stat(target)).isDirectory()?path.join(target,'index.html'):target;
  const bytes=await readFile(file);
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]??'application/octet-stream','Cache-Control':'no-store'});
  res.end(bytes);
 }catch{res.writeHead(404);res.end('No encontrado');}
}).listen(port,'127.0.0.1',()=>console.log(`Vista local: http://127.0.0.1:${port}${prefix}`));
