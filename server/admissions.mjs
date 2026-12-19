import {DatabaseSync} from 'node:sqlite';

const levels=['III Ciclo','Educación Diversificada','Orientación'];
const states=['nueva','en_contacto','resuelta'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const fold=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const columns='id, createdAt, name, role, phone, email, level, message, status, revision';

export function admissionsStore(filename){
  function use(action){
    const db=new DatabaseSync(filename,{timeout:3000});
    try{return action(db);}finally{db.close();}
  }
  use(db=>db.exec(`
    CREATE TABLE IF NOT EXISTS admissions (
      id TEXT PRIMARY KEY, createdAt TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
      phone TEXT NOT NULL, email TEXT NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL,
      consentVersion INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'nueva', revision INTEGER NOT NULL DEFAULT 1);
    CREATE INDEX IF NOT EXISTS admissions_date ON admissions(createdAt,id);
    CREATE TABLE IF NOT EXISTS admissions_history (
      id TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, action TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS admissions_updated AFTER UPDATE OF status ON admissions
      BEGIN INSERT INTO admissions_history(id,action) VALUES (NEW.id,NEW.status); END;
    CREATE TRIGGER IF NOT EXISTS admissions_deleted AFTER DELETE ON admissions
      BEGIN INSERT INTO admissions_history(id,action) VALUES (OLD.id,'eliminada'); END;
  `));
  function receive(input){
    if(input?.consent!==true || !uuid.test(input.id))throw fail(400,'Revise la autorización de contacto.');
    function field(name,max,optional=false){
      const val=input[name];
      if(typeof val!=='string'||val.trim().length>max||(!optional&&!val.trim()))throw fail(400,'Revise los campos de la solicitud.');
      return val.trim();
    }
    const name=field('name',100), role=field('role',50), phone=field('phone',30), email=field('email',150,true);
    const requestedLevel=field('level',40), level=requestedLevel==='Deseo orientación sobre el nivel'?'Orientación':requestedLevel;
    const message=field('message',1200);
    if(!['Estudiante','Madre, padre o encargado'].includes(role)||!levels.includes(level)||
       !/^[+()\d .-]+$/.test(phone)||phone.replace(/\D/g,'').length<7||
       (email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))throw fail(400,'Revise el teléfono, el correo y el nivel.');
    return use(db=>{
      const fields={name,role,phone,email,level,message};
      const previous=db.prepare('SELECT '+columns+' FROM admissions WHERE id=?').get(input.id);
      if(previous){
        if(Object.keys(fields).some(key=>previous[key]!==fields[key]))throw fail(409,'La referencia ya corresponde a otra consulta.');
        return {id:input.id};
      }
      if(db.prepare('SELECT COUNT(*) AS n FROM admissions').get().n>=10000)throw fail(503,'La bandeja está llena. Puede consultar por WhatsApp.');
      db.prepare('INSERT INTO admissions(id,createdAt,name,role,phone,email,level,message,consentVersion) VALUES (?,?,?,?,?,?,?,?,1)')
        .run(input.id,new Date().toISOString(),name,role,phone,email,level,message);
      return {id:input.id};
    });
  }
  function list(params){
    const status=params.get('status')||'',level=params.get('level')||'',q=(params.get('q')||'').trim();
    const limit=Number(params.get('limit')??5),requested=Number(params.get('page')??1);
    if((status&&!states.includes(status))||(level&&!levels.includes(level))||q.length>150||
       !Number.isInteger(limit)||limit<1||limit>50||!Number.isSafeInteger(requested)||requested<1)throw fail(400,'Filtros inválidos.');
    const clauses=[],args=[];
    if(status){clauses.push('status=?');args.push(status);}
    if(level){clauses.push('level=?');args.push(level);}
    if(q){clauses.push("instr(fold(id||' '||name||' '||phone||' '||email||' '||level||' '||message),?)>0");args.push(fold(q));}
    const where=clauses.length?' WHERE '+clauses.join(' AND '):'';
    const order=params.get('sort')==='oldest'?'ASC':'DESC';
    return use(db=>{
      db.function('fold',fold);
      const total=db.prepare('SELECT COUNT(*) AS total FROM admissions'+where).get(...args).total;
      const page=Math.min(requested,Math.max(1,Math.ceil(total/limit)));
      const items=db.prepare(`SELECT ${columns} FROM admissions${where} ORDER BY createdAt ${order}, id ${order} LIMIT ? OFFSET ?`)
        .all(...args,limit,(page-1)*limit);
      return {items,total,page};
    });
  }
  function change(id,input,remove){
    if(!uuid.test(id))throw fail(404,'Solicitud no encontrada.');
    if(!Number.isSafeInteger(input?.revision)||input.revision<1||(!remove&&!states.includes(input.status)))throw fail(400,'Actualización inválida.');
    return use(db=>{
      const result=remove?db.prepare('DELETE FROM admissions WHERE id=? AND revision=?').run(id,input.revision):
        db.prepare('UPDATE admissions SET status=?,revision=revision+1 WHERE id=? AND revision=?').run(input.status,id,input.revision);
      if(!result.changes)throw fail(409,'La solicitud cambió. Actualice la bandeja.');
      return {ok:true};
    });
  }
  return {receive,list,change};
}
