import {selectRequests} from './filtros-solicitudes.mjs';
const $=id=>document.getElementById(id);
const text=(tag,value)=>{const node=document.createElement(tag);node.textContent=value??'';return node;};
const demoKey='cnm-admisiones-ejemplos-eliminados-v1';
const examples=[
 ['III Ciclo','nueva','Quisiera conocer los requisitos de ingreso y coordinar una visita. ¿Qué fechas están disponibles?'],
 ['Educación Diversificada','en_contacto','Me gustaría consultar las materias y los idiomas disponibles.'],
 ['Orientación','nueva','¿Podrían orientarme sobre el nivel que corresponde y el proceso de matrícula?'],
 ['III Ciclo','resuelta','Necesito información sobre los documentos para un traslado.'],
 ['Educación Diversificada','nueva','¿Cuáles son los horarios y pasos para iniciar la matrícula?'],
 ['III Ciclo','en_contacto','Quisiera saber si hay cupos disponibles para el próximo curso lectivo.'],
 ['Orientación','resuelta','Me interesa coordinar una llamada para conocer la propuesta educativa.'],
 ['Educación Diversificada','nueva','¿Qué actividades complementarias ofrece el colegio?'],
 ['III Ciclo','nueva','Deseo consultar sobre transporte y alimentación.'],
 ['Orientación','en_contacto','¿Podemos agendar una visita a las instalaciones?']
].map(([level,status,message],index)=>({id:`ejemplo-${index+1}`,demo:true,createdAt:`${String(5-Math.floor(index/4)).padStart(2,'0')}/12/2026, ${String(10-index%4).padStart(2,'0')}:30 a. m. (simulada)`,name:`Persona de ejemplo ${String(index+1).padStart(2,'0')}`,phone:`0000-${String(index+1).padStart(4,'0')}`,email:`ejemplo${index+1}@invalid.example`,role:index%3===2?'Estudiante':'Madre, padre o encargado',level,message,status}));
let deleted=new Set();try{deleted=new Set(JSON.parse(localStorage.getItem(demoKey)||'[]'));}catch{}
const persist=()=>{try{localStorage.setItem(demoKey,JSON.stringify([...deleted]));}catch{}}
const size=5;let page=1,selected=null,timer=null,mode='demo',requestId=0;
const state=()=>({q:$('inbox-search').value.trim(),status:$('inbox-filter').value,level:$('inbox-level').value,sort:$('inbox-sort').value});
const dateLabel=record=>record.demo?record.createdAt:new Intl.DateTimeFormat('es-CR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Costa_Rica'}).format(new Date(record.createdAt));
function show(record){selected=record;$('detail-badge').textContent=record.demo?'SOLICITUD FICTICIA':record.status.replace('_',' ').toUpperCase();$('detail-title').textContent=record.demo?'Solicitud de prueba':'Solicitud';$('inbox-fields').replaceChildren();for(const [label,value] of [...(record.demo?[]:[['Referencia',record.id]]),['Recibida',dateLabel(record)],['Nombre',record.name],['Quién consulta',record.role||'No indicado'],['Teléfono',record.phone],['Correo',record.email||'No indicado'],['Nivel',record.level],['Comentario o consulta',record.message]])$('inbox-fields').append(text('dt',label),text('dd',value));$('inbox-status').value=record.status;$('inbox-status').disabled=Boolean(record.demo);$('inbox-save').disabled=Boolean(record.demo);$('detail-state').textContent=record.demo?'Ejemplo ficticio. No se recibió de una familia ni se puede guardar.':'';$('inbox-detail').hidden=false;}
function render(records,total){
 $('inbox-list').replaceChildren();const pages=Math.max(1,Math.ceil(total/size));$('inbox-page').textContent=`${page} de ${pages}`;$('inbox-prev').disabled=page===1;$('inbox-next').disabled=page>=pages;
 $('inbox-clear').parentElement.hidden=mode!=='demo';$('inbox-clear').hidden=mode!=='demo';$('inbox-restore').hidden=mode!=='demo';$('inbox-clear').disabled=deleted.size>=examples.length;
 $('inbox-state').textContent=mode==='demo'?`${total} ejemplos ficticios · ninguno es una solicitud real.`:`${total} ${total===1?'solicitud':'solicitudes'} encontradas.`;
 if(!records.length){$('inbox-list').append(text('p','No hay solicitudes con estos filtros.'));$('inbox-detail').hidden=true;selected=null;return;}
 for(const record of records){const button=text('button');button.type='button';button.className='request-card';button.append(text('span',record.demo?'PRUEBA · '+record.status.toUpperCase():record.status.toUpperCase()),text('strong',record.name),text('span',`${record.level} · ${dateLabel(record)}`),text('small',record.message));button.addEventListener('click',()=>{document.querySelectorAll('.request-card').forEach(item=>item.classList.remove('is-selected'));button.classList.add('is-selected');show(record);});$('inbox-list').append(button);}
 const current=records.find(item=>item.id===selected?.id)||records[0];const index=records.indexOf(current);$('inbox-list').children[index].classList.add('is-selected');show(current);
}
function demoResults(){const result=selectRequests(examples,state(),deleted,page,size);page=result.page;render(result.items,result.total);}
async function load(){const current=++requestId;const params=new URLSearchParams({...state(),page:String(page),limit:String(size)});try{const response=await fetch(`../api/admin/admissions?${params}`,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});if(current!==requestId)return;if(response.status===404&&document.documentElement.dataset.staticPreview==='true'){mode='demo';demoResults();return;}if(!response.ok)throw Error(`HTTP ${response.status}`);const payload=await response.json();if(current!==requestId)return;if(!Array.isArray(payload.items)||!Number.isInteger(payload.total)||payload.total<0)throw Error('Respuesta inválida');mode='live';page=payload.page??page;const items=payload.items.filter(item=>item&&typeof item.id==='string'&&['nueva','en_contacto','resuelta'].includes(item.status)&&['name','phone','level','message','createdAt'].every(key=>typeof item[key]==='string'));render(items,payload.total);}catch{if(current!==requestId)return;mode='error';selected=null;$('inbox-list').replaceChildren();$('inbox-detail').hidden=true;$('inbox-state').textContent='No se pudo conectar con la bandeja privada. Intente actualizar o consulte al administrador.';$('inbox-clear').hidden=true;$('inbox-restore').hidden=true;}}
for(const id of ['inbox-filter','inbox-level','inbox-sort'])$(id).addEventListener('change',()=>{page=1;load();});
$('inbox-search').addEventListener('input',()=>{clearTimeout(timer);page=1;timer=setTimeout(load,250);});
$('inbox-prev').addEventListener('click',()=>{if(page>1){page--;load();}});
$('inbox-next').addEventListener('click',()=>{page++;load();});
$('inbox-refresh').addEventListener('click',load);
$('inbox-delete').addEventListener('click',async()=>{if(!selected||!confirm(`¿Eliminar la solicitud de ${selected.name}?`))return;if(selected.demo){deleted.add(selected.id);persist();selected=null;demoResults();return;}try{const response=await fetch(`../api/admin/admissions/${encodeURIComponent(selected.id)}`,{method:'DELETE',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Colegio-Editor':'1'},body:JSON.stringify({revision:selected.revision})});if(!response.ok)throw Error();selected=null;await load();}catch{$('detail-state').textContent='No se pudo eliminar. Actualice la bandeja e inténtelo de nuevo.';}});
$('inbox-clear').addEventListener('click',()=>{if(mode!=='demo'||!confirm('¿Vaciar los 10 ejemplos ficticios de esta bandeja?'))return;deleted=new Set(examples.map(item=>item.id));persist();selected=null;page=1;demoResults();});
$('inbox-restore').addEventListener('click',()=>{if(mode!=='demo')return;deleted.clear();persist();page=1;demoResults();});
$('inbox-save').addEventListener('click',async()=>{if(!selected||selected.demo)return;const status=$('inbox-status').value;$('inbox-save').disabled=true;try{const response=await fetch(`../api/admin/admissions/${encodeURIComponent(selected.id)}`,{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Colegio-Editor':'1'},body:JSON.stringify({status,revision:selected.revision})});if(!response.ok)throw Error();await load();}catch{$('detail-state').textContent='No se pudo guardar. Actualice la bandeja e inténtelo de nuevo.';}finally{$('inbox-save').disabled=false;}});
load();
