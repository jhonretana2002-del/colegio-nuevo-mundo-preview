import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectRequests} from '../admin/filtros-solicitudes.mjs';

const records=Array.from({length:101},(_,index)=>({id:String(index),name:`Persona ${index}`,phone:`0000-${index}`,email:`ejemplo${index}@invalid.example`,level:index%2?'III Ciclo':'Orientación',status:index%3?'nueva':'resuelta',message:index===87?'Consulta especial de transporte':'Consulta de admisión'}));
test('búsqueda y filtros encuentran una solicitud entre cientos',()=>{const result=selectRequests(records,{q:'TRANSPORTE',status:'resuelta',level:'III Ciclo'},new Set(),1,5);assert.equal(result.total,1);assert.equal(result.items[0].id,'87');});
test('la paginación y la eliminación local conservan el conteo correcto',()=>{const removed=new Set(['0','1']);const result=selectRequests(records,{sort:'oldest'},removed,99,5);assert.equal(result.total,99);assert.equal(result.page,20);assert.equal(result.items.length,4);});
