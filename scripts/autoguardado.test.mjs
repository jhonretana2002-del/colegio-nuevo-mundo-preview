import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAutosave,compatibleDraft} from '../admin/autoguardado.mjs';

function setup(){
 let time=0,id=0;const timers=new Map();
 const state={dirty:true,valid:true,busy:false,connected:true,local:0,published:0,messages:[],success:true};
 const auto=createAutosave({saveLocal:()=>{state.local++;return true;},publish:async()=>{state.published++;return state.success;},isDirty:()=>state.dirty,isValid:()=>state.valid,isBusy:()=>state.busy,canPublish:()=>state.connected,onStatus:text=>state.messages.push(text),now:()=>time,setTimer:(fn,ms)=>{const key=++id;timers.set(key,{fn,at:time+ms});return key;},clearTimer:key=>timers.delete(key)});
 async function advance(ms){const end=time+ms;while(true){const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;time=next[1].at;timers.delete(next[0]);await next[1].fn();}time=end;}
 return {state,auto,advance};
}
test('guarda localmente a los 2 segundos y publica una sola vez a los 10 sin confirmar',async()=>{
 const {state,auto,advance}=setup();auto.changed();await advance(1999);assert.equal(state.local,0);await advance(1);assert.equal(state.local,1);await advance(7999);assert.equal(state.published,0);await advance(1);assert.equal(state.published,1);await advance(60000);assert.equal(state.published,1);
});
test('escribir continuamente reinicia ambos tiempos y no publica cada tecla',async()=>{
 const {state,auto,advance}=setup();auto.changed();await advance(1500);auto.changed();await advance(1500);auto.changed();await advance(1999);assert.equal(state.local,0);await advance(1);assert.equal(state.local,1);await advance(8000);assert.equal(state.published,1);
});
test('sin conexión conserva borrador; conectar publica cuando se cumple el tiempo de inactividad',async()=>{
 const {state,auto,advance}=setup();state.connected=false;auto.changed();await advance(12000);assert.equal(state.local,1);assert.equal(state.published,0);state.connected=true;auto.ready();await advance(0);assert.equal(state.published,1);
});
test('un campo inválido se respalda localmente pero no se publica hasta corregirlo',async()=>{
 const {state,auto,advance}=setup();state.valid=false;auto.changed();await advance(10000);assert.equal(state.local,1);assert.equal(state.published,0);state.valid=true;auto.changed();await advance(10000);assert.equal(state.published,1);
});
test('si hay una publicación pendiente espera y conserva las nuevas ediciones',async()=>{
 const {state,auto,advance}=setup();state.connected=false;auto.changed();await advance(15000);assert.equal(state.published,0);state.connected=true;auto.ready();await advance(0);assert.equal(state.published,1);
});
test('los errores no causan reintentos en bucle; una nueva edición permite otro intento',async()=>{
 const {state,auto,advance}=setup();state.success=false;auto.changed();await advance(10000);auto.ready();await advance(60000);assert.equal(state.published,1);auto.changed();await advance(10000);assert.equal(state.published,2);
});
test('desconectar, detener o volver al contenido original impide publicaciones programadas',async()=>{
 const one=setup();one.auto.changed();one.state.connected=false;await one.advance(10000);assert.equal(one.state.published,0);
 const two=setup();two.auto.changed();two.auto.stop();await two.advance(20000);assert.equal(two.state.local,0);assert.equal(two.state.published,0);
 const three=setup();three.auto.changed();three.state.dirty=false;await three.advance(10000);assert.equal(three.state.published,0);
});
test('no publica mientras se prepara un archivo; retoma al terminar',async()=>{
 const {state,auto,advance}=setup();state.busy=true;auto.changed();await advance(10000);assert.equal(state.published,0);state.busy=false;await advance(500);assert.equal(state.published,1);
});
test('recupera texto incompleto sin aceptar cambios de estructura ni tipos dañados',()=>{
 const source={nombre:'Colegio',contacto:{correo:'a@b.cr'},items:['uno'],optional:null};
 assert.equal(compatibleDraft(source,{nombre:'',contacto:{correo:'incompleto'},items:[],optional:'2027'}),true);
 assert.equal(compatibleDraft(source,{...source,contacto:null}),false);
 assert.equal(compatibleDraft(source,{...source,nombre:null}),false);
 assert.equal(compatibleDraft(source,{...source,items:[{}]}),false);
});
