#!/usr/bin/env node
/**
 * Cierra el hueco del PIN por defecto de la migración a 6 dígitos.
 *
 * `migrate-pin-v2.js` dejó a todas las cuentas con el PIN 123456 y `pinV2: false`
 * hasta que cada persona eligiera el suyo. Quien supiera el correo de alguien que
 * aún no lo había hecho podía entrar con 123456 y quedarse con la cuenta.
 *
 * Este script le pone a cada cuenta con `pinV2 == false` una contraseña aleatoria
 * que nadie conoce y cierra sus sesiones abiertas. Para volver a entrar, la
 * persona usa «¿Olvidaste tu PIN?»: el código llega a SU correo, elige un PIN
 * propio y `resetPinWithOtp` marca `pinV2: true`. No se borra ningún dato.
 *
 * Credenciales — sin claves de service account (la organización las prohíbe):
 *     gcloud auth application-default login
 *     gcloud config set project <PROJECT_ID>
 *
 * Uso:
 *     node scripts/rotate-default-pins.js              # solo cuenta, no escribe
 *     node scripts/rotate-default-pins.js --confirm    # aplica de verdad
 *
 * Se puede repetir sin riesgo: solo toca cuentas que siguen con `pinV2 == false`.
 */

const path = require('path');
module.paths.unshift(path.join(__dirname, '..', 'functions', 'node_modules'));

const crypto = require('crypto');
const admin = require('firebase-admin');

const DRY_RUN = !process.argv.slice(2).includes('--confirm');

// En GitHub Actions la credencial es de Workload Identity Federation
// ("external_account"), que firebase-admin no lee como archivo. En ese caso se le
// pasa un token pedido con google-auth-library, que sí la entiende. En Cloud Shell
// o con `gcloud auth application-default login` sigue igual que antes.
let externalAccount = false;
function initAdmin() {
  const projectId = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT;
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  let type = '';
  try { type = credPath ? JSON.parse(require('fs').readFileSync(credPath, 'utf8')).type : ''; } catch { /* sin archivo */ }
  if (type !== 'external_account') return admin.initializeApp(projectId ? { projectId } : undefined);
  externalAccount = true;
  const { GoogleAuth } = require('google-auth-library');
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  return admin.initializeApp({
    projectId,
    credential: {
      async getAccessToken() {
        const client = await auth.getClient();
        const { token } = await client.getAccessToken();
        return { access_token: token, expires_in: 3000 };
      },
    },
  });
}
initAdmin();
// Con esa credencial, Firestore se abre con su cliente directo (lee las
// credenciales por defecto, incluida la federada); admin.firestore() no lo admite.
const db = externalAccount
  ? new (require('@google-cloud/firestore').Firestore)({ projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT })
  : admin.firestore();

async function main() {
  const snap = await db.collection('users').where('pinV2', '==', false).get();
  console.log(`Cuentas con el PIN por defecto pendiente: ${snap.size}`);
  if (DRY_RUN) {
    console.log('Modo prueba: no se cambió nada. Usa --confirm para aplicar.');
    return;
  }

  let rotated = 0;
  let failed = 0;
  for (const d of snap.docs) {
    try {
      // 32 bytes aleatorios: nadie, tampoco el script, conoce esta contraseña.
      await admin.auth().updateUser(d.id, { password: crypto.randomBytes(32).toString('base64url') });
      await admin.auth().revokeRefreshTokens(d.id);
      await d.ref.set(
        { pinRotatedAt: admin.firestore.FieldValue.serverTimestamp() },
        { merge: true },
      );
      rotated++;
    } catch (err) {
      failed++;
      console.error(`No se pudo rotar ${d.id}: ${err && err.message ? err.message : err}`);
    }
  }
  console.log(`Listo: ${rotated} cuentas protegidas, ${failed} con error.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
