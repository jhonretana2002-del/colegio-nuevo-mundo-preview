import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createDatabasePool } from './db.mjs';
import { recoverSoleAdmin } from './account-recovery.mjs';
import { createLoginGate } from './login-limit.mjs';
import { base32, enrollmentUri, generateMfaSecret } from './mfa.mjs';

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('La recuperación exige una terminal privada e interactiva.');
  }
  const mfaKey = process.env.MFA_ENCRYPTION_KEY;
  if (!/^[0-9a-fA-F]{64}$/.test(mfaKey ?? '')) {
    throw new Error('Configure MFA_ENCRYPTION_KEY con 64 caracteres hexadecimales.');
  }
  if ((process.env.LOGIN_LIMIT_SECRET ?? '').length < 32) {
    throw new Error('Configure LOGIN_LIMIT_SECRET con al menos 32 caracteres.');
  }
  let muted = false;
  const output = new Writable({ write(chunk, _encoding, done) { if (!muted) process.stdout.write(chunk); done(); } });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  async function secret(label) {
    process.stdout.write(`${label} (no se mostrará): `);
    muted = true;
    try { return (await rl.question('')).trim(); }
    finally { muted = false; process.stdout.write('\n'); }
  }
  let pool;
  try {
    process.stdout.write('Recuperación de emergencia de la única cuenta Admin. Verifique presencialmente a las personas responsables y el respaldo de la base antes de continuar.\n');
    const email = (await rl.question('Correo de la cuenta Admin: ')).trim().toLowerCase();
    pool = await createDatabasePool();
    if (!(await createLoginGate(pool, process.env.LOGIN_LIMIT_SECRET)({ email, ip: '127.0.0.1' }))) {
      throw new Error('Demasiados intentos de recuperación. Intente más tarde.');
    }
    const operatorName = (await rl.question('Nombre de quien opera la recuperación: ')).trim();
    const custodianA = (await rl.question('Nombre del custodio A: ')).trim();
    const custodianB = (await rl.question('Nombre del custodio B: ')).trim();
    const reason = (await rl.question('Motivo de emergencia (mínimo 10 caracteres): ')).trim();
    const firstCode = await secret('Código entregado por custodio A');
    const secondCode = await secret('Código entregado por custodio B');
    const newPassword = await secret('Nueva contraseña Admin');
    if (newPassword !== await secret('Repita la contraseña')) throw new Error('Las contraseñas no coinciden.');
    const mfaSecret = generateMfaSecret();
    process.stdout.write('\nConfigure la nueva aplicación de autenticación de Admin con este código privado:\n');
    process.stdout.write(`${base32(mfaSecret)}\n${enrollmentUri(email, mfaSecret)}\n`);
    const confirmationCode = (await rl.question('Código de seis dígitos de la nueva aplicación: ')).trim();
    if ((await rl.question('Escriba RECUPERAR para revocar sesiones y reemplazar las credenciales: ')).trim() !== 'RECUPERAR') {
      throw new Error('Operación cancelada.');
    }
    const result = await recoverSoleAdmin(pool, { email, operatorName, custodianA, custodianB, reason,
      firstCode, secondCode, newPassword, mfaSecret, confirmationCode, mfaKey });
    process.stdout.write(`\nCuenta recuperada: ${result.userId}. Todas las sesiones anteriores fueron revocadas.\n`);
    process.stdout.write('Códigos nuevos de un solo uso. Reemplacen los sobres anteriores y guarden cada código por separado:\n');
    process.stdout.write(`Custodio A: ${result.recoveryCodes[0]}\nCustodio B: ${result.recoveryCodes[1]}\n`);
    process.stdout.write('Cierre esta terminal para retirar los secretos de la pantalla.\n');
  } finally {
    muted = false;
    rl.close();
    if (pool) await pool.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
