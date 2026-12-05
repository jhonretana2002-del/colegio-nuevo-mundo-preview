const $=id=>document.getElementById(id);
const text=(tag,value)=>{const element=document.createElement(tag);element.textContent=value??'';return element;};
let selected=null;
const demo={id:'ejemplo-local',demo:true,createdAt:'05/12/2026, 10:30 a. m. (simulada)',name:'Persona de ejemplo',phone:'0000-0000',email:'ejemplo@invalid.example',role:'Madre, padre o encargado',level:'III Ciclo',message:'Quisiera conocer los requisitos de ingreso y coordinar una visita. ¿Qué fechas están disponibles?',status:'nueva'};
function show(record){selected=record;$('detail-title').textContent=record.demo?'Solicitud de prueba':'Solicitud';$('inbox-fields').replaceChildren();for(const [label,value] of [['Recibida',record.createdAt],['Nombre',record.name],['Quién consulta',record.role||'No indicado'],['Teléfono',record.phone],['Correo',record.email||'No indicado'],['Nivel',record.level],['Comentario o consulta',record.message]]){const term=text('dt',label),description=text('dd',value);$('inbox-fields').append(term,description);}$('inbox-status').value=record.status;$('inbox-status').disabled=Boolean(record.demo);$('inbox-save').disabled=Boolean(record.demo);$('detail-state').textContent=record.demo?'Solicitud ficticia para conocer la bandeja. No se recibió de una familia ni se puede guardar.':'';$('inbox-detail').hidden=false;}
async function load(){
 $('inbox-state').textContent='Cargando solicitudes…';$('inbox-list').replaceChildren();$('inbox-detail').hidden=true;selected=null;
 try{
  const response=await fetch('../api/admin/admissions',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
  if(!response.ok)throw Error('offline');const payload=await response.json();if(!Array.isArray(payload.items))throw Error('format');
  const records=payload.items.filter(item=>item&&typeof item.id==='string'&&['nueva','en_contacto','resuelta'].includes(item.status)&&['name','phone','level','message','createdAt'].every(key=>typeof item[key]==='string'));
  const filtered=records.filter(item=>!$('inbox-filter').value||item.status===$('inbox-filter').value);
  $('inbox-state').textContent=filtered.length?`${filtered.length} ${filtered.length===1?'solicitud':'solicitudes'} disponibles.`:'No hay solicitudes en este estado.';
  for(const record of filtered){const button=text('button',`${record.name} · ${record.level} · ${record.status} · ${record.createdAt}`);button.type='button';button.addEventListener('click',()=>show(record));$('inbox-list').append(button);}
 }catch{$('inbox-state').textContent='Modo de prueba: el registro mostrado es ficticio. GitHub Pages no recibe ni almacena solicitudes reales.';if(!$('inbox-filter').value||$('inbox-filter').value==='nueva'){const button=text('button','SOLICITUD DE PRUEBA · Persona de ejemplo · III Ciclo · nueva');button.type='button';button.addEventListener('click',()=>show(demo));$('inbox-list').append(button);show(demo);}}
}
$('inbox-filter').addEventListener('change',load);$('inbox-refresh').addEventListener('click',load);
$('inbox-save').addEventListener('click',async()=>{if(!selected)return;const status=$('inbox-status').value;if(!['nueva','en_contacto','resuelta'].includes(status))return;$('inbox-save').disabled=true;$('detail-state').textContent='Guardando…';try{const response=await fetch(`../api/admin/admissions/${encodeURIComponent(selected.id)}`,{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,revision:selected.revision})});if(!response.ok)throw Error();await load();$('inbox-state').textContent='Estado guardado. '+$('inbox-state').textContent;}catch{$('detail-state').textContent='No se pudo guardar el estado. Actualice la bandeja e inténtelo de nuevo.';}finally{$('inbox-save').disabled=false;}});
load();
