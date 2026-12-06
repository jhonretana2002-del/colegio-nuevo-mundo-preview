function ok(condition, message='Contenido inválido para generar el sitio.') { if (!condition) throw new Error(message); }
export default {
 ok,
 equal: (a,b,message) => ok(a===b,message),
 deepEqual: (a,b,message) => ok(JSON.stringify(a)===JSON.stringify(b),message),
 match: (value,pattern,message) => ok(typeof value==='string' && pattern.test(value),message),
};
