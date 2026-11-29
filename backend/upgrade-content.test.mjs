import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { upgradeContent } from './upgrade-content.mjs';

const source = JSON.parse(await readFile(new URL('../contenido/colegio.json', import.meta.url), 'utf8'));
const actorId = '11111111-1111-4111-8111-111111111111';

function fakePool({ content = source, schemaVersion = 1, status = 'aprobado', user = true, failAudit = false } = {}) {
  const calls = [];
  let revision = { id: 'revision-base', payload: JSON.stringify(content), schema_version: schemaVersion, status };
  let pending = null;
  let version = 0;
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT id FROM admin_users')) return [user ? [{ id: actorId }] : []];
      if (sql.startsWith('SELECT id, version FROM content_documents')) return [[{ id: 'document-1', version }]];
      if (sql.includes('FROM content_publications p')) return [[revision]];
      if (sql.startsWith('INSERT INTO content_revisions')) pending = { id: params[0], payload: params[4], schema_version: params[5], status: 'borrador' };
      if (sql.startsWith('UPDATE content_documents')) version++;
      if (failAudit && sql.startsWith('INSERT INTO audit_events')) throw new Error('Fallo de auditoría');
      return [{ affectedRows: 1 }];
    },
    async commit() { calls.push('commit'); if (pending) revision = pending; pending = null; },
    async rollback() { calls.push('rollback'); pending = null; },
    release() { calls.push('release'); },
  };
  return { calls, pool: { async getConnection() { return connection; } }, get revision() { return revision; } };
}

test('completa campos faltantes sin perder ediciones y conserva la publicación', async () => {
  const old = structuredClone(source);
  old.mision = 'Misión editada por el colegio';
  old.paginas.admisiones.fechasTitulo = 'Calendario escolar';
  delete old.paginas.opiniones;
  delete old.paginas.inicio.consultaEnlace;
  const db = fakePool({ content: old, status: 'en_revision' });
  const result = await upgradeContent(db.pool, { actorId });
  assert.equal(result.updated, true);
  assert.deepEqual(result.added, ['paginas.inicio.consultaEnlace', 'paginas.opiniones']);
  assert.equal(db.revision.schema_version, 15);
  assert.equal(db.revision.status, 'borrador');
  const updated = JSON.parse(db.revision.payload);
  assert.equal(updated.mision, old.mision);
  assert.equal(updated.paginas.admisiones.fechasTitulo, 'Calendario escolar');
  assert.deepEqual(updated.paginas.opiniones, source.paginas.opiniones);
  assert.equal(db.calls.some(call => typeof call === 'object' && call.sql.startsWith('UPDATE content_publications')), false);
  assert.equal(db.calls.at(-2), 'commit');
});

test('una segunda actualización no crea otra revisión', async () => {
  const db = fakePool();
  assert.equal((await upgradeContent(db.pool, { actorId })).updated, true);
  assert.equal((await upgradeContent(db.pool, { actorId })).updated, false);
  assert.equal(db.calls.filter(call => typeof call === 'object' && call.sql.startsWith('INSERT INTO content_revisions')).length, 1);
});

test('la versión 4 incorpora textos de Contacto sin reemplazar ediciones anteriores', async () => {
  const previous = structuredClone(source);
  previous.paginas.contacto.contactoTitulo = 'Escríbanos cuando lo necesite.';
  delete previous.paginas.contacto.llamarEnlace;
  delete previous.paginas.pie.facebookEnlace;
  const db = fakePool({ content: previous, schemaVersion: 4 });
  const result = await upgradeContent(db.pool, { actorId });
  assert.deepEqual(result.added, ['paginas.contacto.llamarEnlace', 'paginas.pie.facebookEnlace']);
  const updated = JSON.parse(db.revision.payload);
  assert.equal(updated.paginas.contacto.contactoTitulo, 'Escríbanos cuando lo necesite.');
  assert.equal(updated.paginas.contacto.llamarEnlace, source.paginas.contacto.llamarEnlace);
  assert.equal(db.revision.schema_version, 15);
});

test('la versión 8 incorpora la ventana de Lumi sin perder preguntas editadas', async () => {
  const previous = structuredClone(source);
  previous.paginas.lumi.matriculaPregunta = '¿Cómo comienzo el proceso?';
  for (const key of ['launcherSign', 'welcome', 'advisorAnswer']) delete previous.paginas.lumi[key];
  const db = fakePool({ content: previous, schemaVersion: 8 });
  const result = await upgradeContent(db.pool, { actorId });
  assert.deepEqual(result.added, ['paginas.lumi.launcherSign', 'paginas.lumi.welcome', 'paginas.lumi.advisorAnswer']);
  const updated = JSON.parse(db.revision.payload);
  assert.equal(updated.paginas.lumi.matriculaPregunta, '¿Cómo comienzo el proceso?');
  assert.equal(updated.paginas.lumi.welcome, source.paginas.lumi.welcome);
  assert.equal(db.revision.schema_version, 15);
});

test('la versión 9 agrega avisos de Opiniones sin perder invitaciones editadas', async () => {
  const previous = structuredClone(source);
  previous.paginas.opiniones.invitacionFacebookTitulo = 'Cuéntenos su experiencia.';
  delete previous.paginas.opiniones.ejemploEtiqueta;
  delete previous.paginas.opiniones.recomendacionSinNotaAviso;
  const db = fakePool({ content: previous, schemaVersion: 9 });
  const result = await upgradeContent(db.pool, { actorId });
  assert.ok(result.added.includes('paginas.opiniones.ejemploEtiqueta'));
  assert.ok(result.added.includes('paginas.opiniones.recomendacionSinNotaAviso'));
  const updated = JSON.parse(db.revision.payload);
  assert.equal(updated.paginas.opiniones.invitacionFacebookTitulo, 'Cuéntenos su experiencia.');
  assert.equal(db.revision.schema_version, 15);
});

test('la versión 10 agrega títulos de pestaña y página 404 sin perder textos editados', async () => {
  const previous = structuredClone(source);
  previous.paginas.inicio.introAntetitulo = 'Nuestro colegio';
  previous.paginas.contacto.titulo = 'Conversemos.';
  for (const page of ['inicio', 'conocenos', 'oferta', 'vida', 'admisiones', 'contacto', 'noticias']) {
    delete previous.paginas[page].tituloPestana;
  }
  delete previous.paginas.error404;
  const db = fakePool({ content: previous, schemaVersion: 10 });
  const result = await upgradeContent(db.pool, { actorId });
  assert.equal(result.added.length, 8);
  assert.ok(result.added.includes('paginas.error404'));
  const updated = JSON.parse(db.revision.payload);
  assert.equal(updated.paginas.inicio.introAntetitulo, 'Nuestro colegio');
  assert.equal(updated.paginas.contacto.titulo, 'Conversemos.');
  assert.equal(updated.paginas.noticias.tituloPestana, source.paginas.noticias.tituloPestana);
  assert.deepEqual(updated.paginas.error404, source.paginas.error404);
  assert.equal(db.revision.schema_version, 15);
});

test('la versión 11 completa la descripción de submenús sin perder nombres editados', async () => {
  const previous = structuredClone(source);
  previous.paginas.navegacion.conocenosEnlace = 'Nuestra institución';
  delete previous.paginas.navegacion.apartadosAriaPrefijo;
  const db = fakePool({ content: previous, schemaVersion: 11 });
  const result = await upgradeContent(db.pool, { actorId });
  assert.deepEqual(result.added, ['paginas.navegacion.apartadosAriaPrefijo']);
  const updated = JSON.parse(db.revision.payload);
  assert.equal(updated.paginas.navegacion.conocenosEnlace, 'Nuestra institución');
  assert.equal(updated.paginas.navegacion.apartadosAriaPrefijo, 'Apartados de');
  assert.equal(db.revision.schema_version, 15);
});

test('la versión 12 añade Noticias sin perder la presentación editada', async () => {
  const previous = structuredClone(source);
  previous.paginas.noticias.titulo = 'Noticias del colegio.';
  delete previous.publicaciones;
  const db = fakePool({ content: previous, schemaVersion: 12 });
  const result = await upgradeContent(db.pool, { actorId });
  assert.deepEqual(result.added, ['publicaciones']);
  const updated = JSON.parse(db.revision.payload);
  assert.deepEqual(updated.publicaciones, []);
  assert.equal(updated.paginas.noticias.titulo, 'Noticias del colegio.');
  assert.equal(db.revision.schema_version, 15);
});

test('la versión 13 incorpora logotipo y fondo sin perder el nombre editado', async () => {
  const previous = structuredClone(source);
  previous.paginas.navegacion.marcaNombre = 'NUEVO MUNDO EDITADO';
  delete previous.paginas.navegacion.imagen;
  delete previous.inicio.matricula;
  const db = fakePool({ content: previous, schemaVersion: 13 });
  const result = await upgradeContent(db.pool, { actorId });
  assert.deepEqual(result.added, ['paginas.navegacion.imagen', 'inicio.matricula']);
  const updated = JSON.parse(db.revision.payload);
  assert.equal(updated.paginas.navegacion.imagen, 'logo-240.webp');
  assert.equal(updated.inicio.matricula.imagen, 'assets/portada/matricula-estudiante.webp');
  assert.equal(updated.paginas.navegacion.marcaNombre, 'NUEVO MUNDO EDITADO');
  assert.equal(db.revision.schema_version, 15);
});

test('la versión 14 añade la imagen de Lumi sin perder sus textos', async () => {
  const previous = structuredClone(source);
  previous.paginas.lumi.welcome = 'Bienvenida editada';
  delete previous.paginas.lumi.imagen;
  const db = fakePool({ content: previous, schemaVersion: 14 });
  const result = await upgradeContent(db.pool, { actorId });
  assert.deepEqual(result.added, ['paginas.lumi.imagen']);
  const updated = JSON.parse(db.revision.payload);
  assert.equal(updated.paginas.lumi.imagen, 'assets/mundito-saludo-4frames.png');
  assert.equal(updated.paginas.lumi.welcome, 'Bienvenida editada');
  assert.equal(db.revision.schema_version, 15);
});

test('rechaza cuentas sin Admin, campos desconocidos y versiones futuras', async () => {
  const inactive = fakePool({ user: false });
  await assert.rejects(upgradeContent(inactive.pool, { actorId }), /Admin activa/);
  const unknown = structuredClone(source); unknown.campoInventado = 'dato';
  const bad = fakePool({ content: unknown });
  await assert.rejects(upgradeContent(bad.pool, { actorId }), /revisión manual/);
  const future = fakePool({ schemaVersion: 16 });
  await assert.rejects(upgradeContent(future.pool, { actorId }), /más reciente/);
  assert.equal(bad.calls.includes('rollback'), true);
});

test('si falla la auditoría, revierte la operación', async () => {
  const db = fakePool({ failAudit: true });
  await assert.rejects(upgradeContent(db.pool, { actorId }), /auditoría/);
  assert.equal(db.calls.includes('commit'), false);
  assert.equal(db.calls.includes('rollback'), true);
  assert.equal(db.revision.id, 'revision-base');
});
