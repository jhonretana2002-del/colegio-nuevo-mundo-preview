import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateRecoveryCodes, hashRecoveryCode, recoverSoleAdmin } from './account-recovery.mjs';
import { decryptMfaSecret, totp } from './mfa.mjs';
import { verifyPassword } from './auth-store.mjs';

const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const email = 'admin@example.org';
const firstCode = '1'.repeat(64);
const secondCode = '2'.repeat(64);
const secret = Buffer.from('12345678901234567890');
const mfaKey = 'ab'.repeat(32);
const now = 100 * 30_000;
const input = { email, firstCode, secondCode, newPassword: 'una nueva clave privada y larga',
  mfaSecret: secret, confirmationCode: totp(secret, 100), mfaKey, now,
  operatorName: 'Dirección del colegio', custodianA: 'Custodio primero', custodianB: 'Custodio segundo',
  reason: 'Pérdida confirmada del dispositivo de acceso' };

function fakePool({ admins = [{ id: userId, email }], failAudit = false, wrongCode = false } = {}) {
  const calls = [];
  const rows = [{ slot: 1, code_hash: hashRecoveryCode(wrongCode ? '3'.repeat(64) : firstCode) },
    { slot: 2, code_hash: hashRecoveryCode(secondCode) }];
  let snapshot;
  const connection = {
    async beginTransaction() { snapshot = rows.map(row => ({ ...row })); calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM admin_users')) return [admins];
      if (sql.includes('FROM admin_recovery_codes')) return [rows];
      if (failAudit && sql.includes('INSERT INTO audit_events')) throw new Error('auditoría fallida');
      if (sql.startsWith('UPDATE admin_recovery_codes')) rows[params[2] - 1].code_hash = params[0];
      return [{ affectedRows: 1 }];
    },
    async commit() { calls.push('commit'); },
    async rollback() { rows.splice(0, rows.length, ...snapshot); calls.push('rollback'); },
    release() { calls.push('release'); },
  };
  return { calls, pool: { async getConnection() { return connection; } } };
}

test('dos códigos distintos y MFA nuevo recuperan la única cuenta con auditoría y rotación', async () => {
  const generated = generateRecoveryCodes();
  assert.equal(generated.length, 2);
  assert.notEqual(generated[0], generated[1]);
  generated.forEach(code => assert.match(code, /^[0-9a-f]{64}$/));
  const { pool, calls } = fakePool();
  const result = await recoverSoleAdmin(pool, input);
  assert.equal(result.userId, userId);
  assert.equal(result.recoveryCodes.length, 2);
  assert.ok(!result.recoveryCodes.includes(firstCode));
  assert.ok(!result.recoveryCodes.includes(secondCode));
  const userUpdate = calls.find(call => call.sql?.startsWith('UPDATE admin_users'));
  assert.equal(await verifyPassword(input.newPassword, userUpdate.params[0]), true);
  assert.deepEqual(decryptMfaSecret(userUpdate.params[1], mfaKey), secret);
  assert.ok(calls.some(call => call.sql?.includes('UPDATE admin_sessions')));
  const rotated = calls.filter(call => call.sql?.startsWith('UPDATE admin_recovery_codes'));
  assert.equal(rotated.length, 2);
  assert.deepEqual(rotated.map(call => call.params[2]), [1, 2]);
  assert.deepEqual(rotated.map(call => call.params[0]), result.recoveryCodes.map(hashRecoveryCode));
  const audit = calls.find(call => call.sql?.includes('account.emergency_recovery'));
  assert.deepEqual(JSON.parse(audit.params[1]), { operatorName: input.operatorName,
    custodianA: input.custodianA, custodianB: input.custodianB, reason: input.reason,
    recovery: 'two_codes', sessionsRevoked: true });
  assert.equal(calls.some(call => call.params?.includes(firstCode) || call.params?.includes(secondCode)), false);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('rechaza códigos erróneos, varios Admin y auditoría fallida sin confirmar', async () => {
  for (const options of [{ wrongCode: true }, { admins: [{ id: userId, email }, { id: 'otro', email: 'otro@example.org' }] },
    { failAudit: true }]) {
    const { pool, calls } = fakePool(options);
    await assert.rejects(recoverSoleAdmin(pool, input));
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    assert.equal(calls.includes('commit'), false);
    if (!options.failAudit) assert.equal(calls.some(call => call.sql?.startsWith('UPDATE admin_users')), false);
  }
});

test('requiere dos custodios, códigos diferentes y MFA confirmado antes de abrir la base', async () => {
  const { pool, calls } = fakePool();
  await assert.rejects(recoverSoleAdmin(pool, { ...input, custodianB: input.custodianA }), /custodios/);
  await assert.rejects(recoverSoleAdmin(pool, { ...input, secondCode: firstCode }), /distintos/);
  await assert.rejects(recoverSoleAdmin(pool, { ...input, confirmationCode: '000000' }), /MFA/);
  assert.equal(calls.length, 0);
});

test('los códigos usados dejan de servir y solo valen los reemplazos', async () => {
  const { pool } = fakePool();
  const first = await recoverSoleAdmin(pool, input);
  await assert.rejects(recoverSoleAdmin(pool, input), /Códigos de recuperación inválidos/);
  const second = await recoverSoleAdmin(pool, { ...input,
    firstCode: first.recoveryCodes[0], secondCode: first.recoveryCodes[1] });
  assert.notDeepEqual(second.recoveryCodes, first.recoveryCodes);
});

test('la herramienta de emergencia no abre MariaDB sin terminal interactiva', () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./recover-sole-admin.mjs', import.meta.url))],
    { encoding: 'utf8', env: { ...process.env, MFA_ENCRYPTION_KEY: mfaKey } });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /terminal privada e interactiva/);
});
