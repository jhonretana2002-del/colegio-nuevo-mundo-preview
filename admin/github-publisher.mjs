import {mediaPaths} from '../lib/portable-content.mjs';
import {renderPublication} from '../scripts/render-publication.mjs?v=2';
import {validateDraft} from './validacion.mjs?v=2';

const encode = bytes => { let text=''; for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(text); };
const decode = text => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g,'')),c=>c.charCodeAt(0)));
const conflict = () => new Error('El proyecto cambió en GitHub. Su borrador local se conserva. Recargue y revise la versión actual antes de publicar.');

// El acceso vive únicamente en esta instancia: nunca se escribe en almacenamiento ni en el repositorio.
export function createGithubPublisher(config, access, {fetchApi=fetch}={}) {
 if(!/^[\w.-]+\/[\w.-]+$/.test(config.repository)||!config.branch||!access.startsWith('github_pat_'))throw Error('Use un acceso detallado de GitHub limitado a este repositorio.');
 const base='https://api.github.com/repos/'+config.repository;
 async function api(route,{method='GET',body}={}) {
  const response=await fetchApi(base+route,{method,headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+access,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(120000)});
  if(!response.ok){
   if(response.status===401)throw Error('El acceso a GitHub venció o no es válido. Vuelva a conectar.');
   if(response.status===403)throw Error('GitHub no permitió publicar. Revise los permisos de contenido y el límite de solicitudes del acceso.');
   if(response.status===409||response.status===422)throw conflict();
   throw Error('GitHub no pudo completar la operación ('+response.status+'). El borrador local se conserva.');
  }
  return response.json();
 }
 const refPath='/git/ref/heads/'+encodeURIComponent(config.branch);
 async function head(){return (await api(refPath)).object.sha;}
 async function readContent(sha) {
  const file=await api('/contents/contenido/colegio.json?ref='+encodeURIComponent(sha));
  return JSON.parse(decode(file.content));
 }
 return {
  async connect(){ const sha=await head();return {sha,content:await readContent(sha)}; },
  async publish({content,sourceSnapshot,lumiTemplate,getFile,onProgress=()=>{}}) {
   const errors=validateDraft(content);if(errors.length)throw Error(errors.join(' '));
   const parent=await head();
   const current=await readContent(parent);
   if(JSON.stringify(current)!==sourceSnapshot)throw conflict();
   if(content.basePath!==current.basePath||content.publicUrl!==current.publicUrl)throw Error('La dirección del sitio se configura por separado del contenido.');
   const commit=await api('/git/commits/'+parent);
   const tree=await api('/git/trees/'+commit.tree.sha+'?recursive=1');
   if(tree.truncated)throw Error('El repositorio es demasiado grande para comprobar sus archivos de forma segura.');
   const existing=new Set(tree.tree.filter(x=>x.type==='blob'&&x.mode==='100644').map(x=>x.path));
   const assets=[];let total=0;
   for(const name of mediaPaths(content)){
    if(existing.has(name))continue;
    const file=name.startsWith('assets/cargas/')?await getFile(name):null;
    if(file){total+=file.size;assets.push([name,file]);}
    else if(!existing.has(name))throw Error('Falta el archivo «'+name+'». Selecciónelo nuevamente antes de guardar.');
   }
   if(total>50*1024*1024)throw Error('Los archivos nuevos superan 50 MB en conjunto. Reduzca el video o las imágenes antes de publicar en GitHub.');
   const {hash,files,pages}=await renderPublication(content,lumiTemplate);
   const entries=[];
   onProgress('Preparando contenido y archivos…');
   for(const [name,value] of [...files,...assets]){
    const binary=typeof value!=='string';
    const blob=await api('/git/blobs',{method:'POST',body:{content:binary?encode(new Uint8Array(await value.arrayBuffer())):value,encoding:binary?'base64':'utf-8'}});
    entries.push({path:name,mode:'100644',type:'blob',sha:blob.sha});
   }
   const nextTree=await api('/git/trees',{method:'POST',body:{base_tree:commit.tree.sha,tree:entries}});
   const next=await api('/git/commits',{method:'POST',body:{message:'Actualizar contenido desde el panel administrativo',tree:nextTree.sha,parents:[parent]}});
   onProgress('Guardando la versión completa en GitHub…');
   try { await api('/git/refs/heads/'+encodeURIComponent(config.branch),{method:'PATCH',body:{sha:next.sha,force:false}}); }
   catch(error){
    // Una desconexión puede ocurrir después del guardado. Comprobar antes de ofrecer un reintento.
    let observed;try{observed=await head();}catch{throw Error('No se pudo confirmar el guardado. Compruebe el historial de GitHub antes de reintentar; el borrador local se conserva.');}
    if(observed!==next.sha)throw error;
   }
   return {commit:next.sha,hash,pages};
  },
 };
}

export async function checkPublication(publicUrl,publication,{fetchSite=fetch}={}) {
 const root=new URL(publicUrl);
 for(const page of publication.pages){
  const url=new URL(page,root);url.searchParams.set('revision',publication.hash);
  const response=await fetchSite(url,{cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!response.ok||!(await response.text()).includes('<meta name="cnm-content" content="'+publication.hash+'">'))return false;
 }
 return true;
}
