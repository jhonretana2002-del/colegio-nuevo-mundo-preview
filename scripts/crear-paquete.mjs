import {readFile,writeFile,mkdir,readdir,copyFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const destination=path.resolve(process.argv[2]??path.join(root,'output/portable'));
await mkdir(destination,{recursive:true});const staging=await mkdtemp(path.join(destination,'.build-'));
const packageRoot=path.join(staging,'colegio-portable');await mkdir(packageRoot);
const ignored=new Set(['.git','node_modules','tmp','output','.github']);
const directories=new Set(['admin','lib','scripts','server','deploy','infra','assets','contenido','partials','conocenos','oferta-educativa','vida-en-el-colegio','admisiones','contacto','noticias']);
const manifest=[];
async function copy(dir='',top=true){
 for(const entry of await readdir(path.join(root,dir),{withFileTypes:true})){
  if(ignored.has(entry.name)||entry.name.startsWith('.')||entry.name==='manifest.sha256')continue;
  const relative=dir?dir+'/'+entry.name:entry.name;
  if(entry.isSymbolicLink())throw Error('El paquete no admite enlaces simbólicos: '+relative);
  if(entry.isDirectory()){if(top&&!directories.has(entry.name))continue;await mkdir(path.join(packageRoot,relative),{recursive:true});await copy(relative,false);continue;}
  if(top&&!/\.(?:html|js|mjs|css|svg|png|jpg|webp|mp4|json|md|txt)$/.test(entry.name))continue;
  if(!top&&!/\.(?:html|js|mjs|cjs|css|svg|png|jpg|webp|mp4|json|md|txt|woff2|sh|py|service|timer)$/.test(entry.name))continue;
  const bytes=await readFile(path.join(root,relative));const textFile=/\.(?:html|js|mjs|cjs|css|json|md|txt|sh|service|timer)$/.test(entry.name);
  const content=textFile?Buffer.from(bytes.toString('utf8').replaceAll('\r\n','\n')):bytes;
  await writeFile(path.join(packageRoot,relative),content);manifest.push(createHash('sha256').update(content).digest('hex')+'  '+relative);
 }
}
try{
 await copy();manifest.sort();await writeFile(path.join(packageRoot,'deploy/manifest.sha256'),manifest.join('\n')+'\n');
 const archive=path.join(destination,'colegio-portable-ubuntu.tar.gz');const result=spawnSync('tar',['-czf',archive,'-C',staging,'colegio-portable'],{stdio:'inherit',windowsHide:true});if(result.error||result.status!==0)throw result.error??Error('No se pudo crear el archivo portable.');
 const checksum=createHash('sha256').update(await readFile(archive)).digest('hex');await writeFile(archive+'.sha256',checksum+'  '+path.basename(archive)+'\n');
 await copyFile(path.join(packageRoot,'INSTALAR_EN_UBUNTU.md'),path.join(destination,'LEEME-PRIMERO.md'));
 console.log(JSON.stringify({archive,files:manifest.length,sha256:checksum}));
}finally{await rm(staging,{recursive:true,force:true});}
