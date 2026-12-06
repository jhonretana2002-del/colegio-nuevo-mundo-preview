export function mediaPaths(data) {
 return [...new Set([data.visual.logo,data.visual.favicon,data.visual.matriculaFondo,data.visual.lumiSprite,
  data.inicio.video.archivo,data.inicio.video.poster,data.inicio.acompanamiento.imagen,
  ...data.inicio.tarjetas.map(x=>x.imagen),...data.galeria.flatMap(x=>[x.imagen,x.imagenGrande])])];
}
export const contentText = data => JSON.stringify(data,null,2)+'\n';
export async function contentHash(data) {
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(contentText(data)));
 return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
