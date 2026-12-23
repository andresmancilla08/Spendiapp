# Publicar Firebase sin computador

El workflow **Publicar Firebase** (`.github/workflows/firebase-deploy.yml`) publica en
`spendiapp-159e7` las reglas de Firestore y las Cloud Functions, y puede correr el script
del PIN 123456. Solo corre a mano y solo desde `main`.

Entra a Google sin llaves (Workload Identity Federation): no hay ninguna clave de cuenta
de servicio guardada en GitHub. Google acepta el token de la corrida solo si viene de
`andresmancilla08/Spendiapp` en `main`.

## Configuración de una sola vez (desde el iPhone)

1. Abre https://shell.cloud.google.com/?show=terminal con la cuenta de Google dueña del
   proyecto. Si pregunta, toca **Autorizar**.
2. Pega:
   ```
   curl -fsSL https://raw.githubusercontent.com/andresmancilla08/Spendiapp/main/scripts/ci/setup-github-deploy.sh | bash
   ```
   Al final imprime una línea que empieza con `GCP_WIF_PROVIDER=projects/…`.
3. Abre https://github.com/andresmancilla08/Spendiapp/settings/variables/actions/new
   - **Name:** `GCP_WIF_PROVIDER`
   - **Value:** lo que va después del `=` en esa línea.
   - Toca **Add variable**.

## Cada vez que haya que publicar

1. Abre https://github.com/andresmancilla08/Spendiapp/actions/workflows/firebase-deploy.yml
2. Toca **Run workflow**, deja la rama en `main` y elige:
   - **Qué publicar:** `reglas y funciones`.
   - **Borrar funciones viejas:** márcalo solo si una función salió del código. En la
     v2.77.0 es `detectPremiumTampering`, que reemplaza `guardUserSensitiveFields`.
   - **Script del PIN:** `no correr`, `solo contar` o `proteger`. «proteger» solo cuando
     la web nueva ya esté en spendia.co, porque las cuentas protegidas entran con
     «¿Olvidaste tu PIN?» y el código de 6 dígitos.
3. Toca **Run workflow**.

## Orden para la v2.77.0

1. Workflow: `reglas y funciones`, borrar funciones viejas marcado, script `solo contar`.
2. Web 2.77.0 a spendia.co (la app y las funciones tienen que salir juntas: el código de
   recuperación pasó de 4 a 6 dígitos).
3. Workflow: `nada`, script `proteger`.
