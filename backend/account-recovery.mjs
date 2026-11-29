import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { hashPassword } from './auth-store.mjs';
import { encryptMfaSecret, verifyTotp } from './mfa.mjs';

const codePattern = /^[0-9a-f]{64}$/;

export function generateRecoveryCodes() {
  return [randomBytes(32).toString('hex'), randomBytes(32).toString('hex')];
}

export function hashRecoveryCode(code) {
  if (typeof code !== 'string' || !codePattern.test(code.trim().toLowerCase())) {
    throw new Error('Código de recuperación inválido.');
  }
  return createHash('sha256').update(Buffer.from(code.trim().toLowerCase(), 'hex')).digest();
}

function equalHash(actual, expected) {
  return Buffer.isBuffer(actual) && actual.length === 32 && timingSafeEqual(actual, expected);
}

export async function recoverSoleAdmin(pool, { email, firstCode, secondCode, newPassword,
  mfaSecret, confirmationCode, mfaKey, operatorName, custodianA, custodianB, reason, now = Date.now() }) {
  if (!pool || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof operatorName !== 'string' || operatorName.trim().length < 3 || operatorName.trim().length > 120 ||
      typeof custodianA !== 'string' || custodianA.trim().length < 3 || custodianA.trim().length > 120 ||
      typeof custodianB !== 'string' || custodianB.trim().length < 3 || custodianB.trim().length > 120 ||
      custodianA.trim().toLowerCase() === custodianB.trim().toLowerCase() ||
      typeof reason !== 'string' || reason.trim().length < 10 || reason.trim().length > 500) {
    throw new Error('La recuperación requiere cuenta, responsable, dos custodios y motivo.');
  }
  const firstHash = hashRecoveryCode(firstCode);
  const secondHash = hashRecoveryCode(secondCode);
  if (timingSafeEqual(firstHash, secondHash)) throw new Error('Se requieren dos códigos distintos.');
  if (!Buffer.isBuffer(mfaSecret) || mfaSecret.length !== 20) throw new Error('Secreto MFA inválido.');
  const step = verifyTotp(mfaSecret, confirmationCode, now);
  if (step === null) throw new Error('Confirme el código MFA nuevo.');
  const passwordHash = await hashPassword(newPassword);
  const encrypted = encryptMfaSecret(mfaSecret, mfaKey);
  const replacementCodes = generateRecoveryCodes();
  const replacementHashes = replacementCodes.map(hashRecoveryCode);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [admins] = await connection.execute(
      "SELECT id, email FROM admin_users WHERE role = 'admin' AND active = TRUE FOR UPDATE",
    );
    if (admins.length !== 1 || admins[0].email !== email.trim().toLowerCase()) {
      throw new Error('La recuperación de emergencia solo sirve para la única cuenta Admin activa.');
    }
    const userId = admins[0].id;
    const [stored] = await connection.execute(
      'SELECT slot, code_hash FROM admin_recovery_codes WHERE user_id = ? ORDER BY slot FOR UPDATE', [userId],
    );
    if (stored.length !== 2 || stored[0].slot !== 1 || stored[1].slot !== 2 ||
        !equalHash(stored[0].code_hash, firstHash) || !equalHash(stored[1].code_hash, secondHash)) {
      throw new Error('Códigos de recuperación inválidos.');
    }
    await connection.execute(
      'UPDATE admin_users SET password_hash = ?, mfa_secret_encrypted = ? WHERE id = ?',
      [passwordHash, encrypted, userId],
    );
    await connection.execute(
      'INSERT INTO admin_mfa_state (user_id, last_step) VALUES (?, ?) ON DUPLICATE KEY UPDATE last_step = VALUES(last_step)',
      [userId, step],
    );
    await connection.execute(
      'UPDATE admin_sessions SET revoked_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND revoked_at IS NULL', [userId],
    );
    for (let slot = 1; slot <= 2; slot++) {
      await connection.execute(
        'UPDATE admin_recovery_codes SET code_hash = ?, created_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND slot = ?',
        [replacementHashes[slot - 1], userId, slot],
      );
    }
    await connection.execute(
      `INSERT INTO audit_events (actor_id, action, target_type, target_id, metadata)
       VALUES (NULL, 'account.emergency_recovery', 'admin_user', ?, ?)`,
      [userId, JSON.stringify({ operatorName: operatorName.trim(), custodianA: custodianA.trim(),
        custodianB: custodianB.trim(), reason: reason.trim(),
        recovery: 'two_codes', sessionsRevoked: true })],
    );
    await connection.commit();
    return { userId, recoveryCodes: replacementCodes };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
