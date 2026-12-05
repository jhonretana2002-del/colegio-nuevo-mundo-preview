export function selectRequests(records,{q='',status='',level='',sort='newest'},deleted=new Set(),page=1,size=5){
 const clean=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const query=clean(q.trim());
 const matches=records.filter(item=>!deleted.has(item.id)&&(!status||item.status===status)&&(!level||item.level===level)&&(!query||clean([item.name,item.phone,item.email,item.level,item.message].join(' ')).includes(query)));
 if(sort==='oldest')matches.reverse();
 const current=Math.min(Math.max(1,page),Math.max(1,Math.ceil(matches.length/size)));
 return {items:matches.slice((current-1)*size,current*size),total:matches.length,page:current};
}
