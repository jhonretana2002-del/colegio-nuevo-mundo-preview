import {contentText,contentHash} from '../lib/portable-content.mjs';
import {renderSite} from './render-site.mjs?v=2';

export async function renderPublication(content,lumiTemplate,options) {
 const hash=await contentHash(content);
 const files=renderSite(content,lumiTemplate,options);
 for(const [name,value] of files){
  if(name.endsWith('.html'))files.set(name,value.replace('</head>','<meta name="cnm-content" content="'+hash+'"></head>').replaceAll('visual.css?v=1','visual.css?v='+hash).replaceAll('institucional-datos.js?v=3','institucional-datos.js?v='+hash));
 }
 files.set('contenido/colegio.json',contentText(content));
 const pages=[...files.keys()].filter(x=>x.endsWith('.html'));
 files.set('contenido/publicacion.json',JSON.stringify({contentHash:hash,pages})+'\n');
 return {hash,files,pages};
}
