# Publicar Firebase sin computador

El workflow **Publicar Firebase** (`.github/workflows/firebase-deploy.yml`) publica en
`spendiapp-159e7` las reglas de Firestore y las Cloud Functions, deja lista la app web de
Firebase para los avisos push y corre el script del PIN 123456.

Corre solo cuando llega a `main` un cambio en `firestore.rules`, `functions/`,
`firebase.json`, `ops/` o el propio workflow. Nunca corre en un PR. También se puede
correr a mano en Actions › **Publicar Firebase** › **Run workflow**.

Entra a Google sin llaves (Workload Identity Federation): no hay ninguna clave de cuenta
de servicio en GitHub. Google acepta el token de la corrida solo si viene de
`andresmancilla08/Spendiapp` en `main`.

## Qué hace en cada corrida
1. Publica reglas y funciones. Borra las funciones que ya no están en el código
   (`--force`, solo funciones: índices y Storage no se tocan).
2. Busca la app web «Spendia Web» en Firebase, la crea si no existe y guarda su `appId`
   en `config/firebase-web-app.json` con un commit a `main`. La web la usa para los
   avisos push. Ese commit es la señal de que la publicación terminó bien.
3. Corre `scripts/rotate-default-pins.js`. En modo `auto` protege las cuentas con el PIN
   123456 solo si spendia.co ya tiene la web nueva; si no, solo las cuenta.

Para volver a correrlo sin tocar código, cambia `ops/firebase-deploy-trigger` en `main`.

## Configuración de una sola vez (desde el iPhone)

Sin pegar nada: abre este enlace, que clona el repo en Cloud Shell y abre la terminal
en su carpeta. Si pregunta si confías en el repo, toca **Confirmar**; si pide
autorizar, toca **Autorizar**. Luego escribe `./configurar` y toca Enter.

https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https%3A%2F%2Fgithub.com%2Fandresmancilla08%2FSpendiapp&cloudshell_git_branch=main&cloudshell_workspace=.&show=terminal

Cuando muestre un código de 8 letras, abre https://github.com/login/device, escribe el
código y toca **Authorize**.

Otra forma, si se puede pegar:
1. Abre https://shell.cloud.google.com/?show=terminal con la cuenta de Google dueña del
   proyecto. Si pregunta, toca **Autorizar**.
2. Pega:
   ```
   curl -fsSL https://raw.githubusercontent.com/andresmancilla08/Spendiapp/main/scripts/ci/setup-github-deploy.sh | bash
   ```
3. Cuando muestre un código de 8 letras, abre https://github.com/login/device, pega el
   código y toca **Authorize**.

El script crea la cuenta de servicio y el acceso sin llaves, guarda la variable
`GCP_WIF_PROVIDER` en el repo y arranca el workflow.

## Clave de avisos (VAPID)
No hace falta. Sin `EXPO_PUBLIC_FCM_VAPID_KEY`, el SDK de Firebase usa la clave pública
por defecto de FCM y el servidor envía con el Admin SDK. Si algún día se quiere una clave
propia, basta con ponerla en esa variable de Vercel.
