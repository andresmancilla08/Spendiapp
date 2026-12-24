#!/usr/bin/env bash
# Configuración de una sola vez para el workflow «Publicar Firebase».
# Se corre en Cloud Shell (https://shell.cloud.google.com/?show=terminal) con la
# cuenta de Google dueña del proyecto. Crea, sin llaves:
#   - la cuenta de servicio github-deploy, con los permisos para publicar
#     reglas y funciones y correr el script del PIN;
#   - un proveedor de identidad que solo acepta a andresmancilla08/Spendiapp en main.
# Después guarda la variable GCP_WIF_PROVIDER en el repo y arranca el workflow
# «Publicar Firebase», con el CLI de GitHub (pide entrar a GitHub una vez con un
# código en github.com/login/device). Se puede repetir sin riesgo.
set -euo pipefail

P=spendiapp-159e7
REPO=andresmancilla08/Spendiapp
SA_NAME=github-deploy
SA="$SA_NAME@$P.iam.gserviceaccount.com"
POOL=github
PROVIDER=spendiapp

# Google tarda unos segundos en reconocer una cuenta de servicio recién creada:
# reintenta un comando hasta 10 veces, con 6 s entre intentos.
retry() {
  local n=0
  until "$@"; do
    n=$((n + 1))
    if [ "$n" -ge 10 ]; then return 1; fi
    echo "  …esperando a Google (intento $n de 10)"
    sleep 6
  done
}

gcloud config set project "$P" >/dev/null
PN=$(gcloud projects describe "$P" --format='value(projectNumber)')

echo "1/7 Activando las APIs de identidad y de avisos"
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com \
  fcm.googleapis.com fcmregistrations.googleapis.com firebaseinstallations.googleapis.com \
  --project "$P" >/dev/null

echo "2/7 Cuenta de servicio $SA"
gcloud iam service-accounts describe "$SA" --project "$P" >/dev/null 2>&1 ||
  gcloud iam service-accounts create "$SA_NAME" --project "$P" --display-name "GitHub: publicar Spendia" >/dev/null

echo "3/7 Permisos"
for ROLE in \
  roles/firebase.admin \
  roles/firebaserules.admin \
  roles/datastore.indexAdmin \
  roles/cloudfunctions.admin \
  roles/run.admin \
  roles/eventarc.admin \
  roles/cloudscheduler.admin \
  roles/pubsub.admin \
  roles/cloudbuild.builds.editor \
  roles/artifactregistry.admin \
  roles/secretmanager.admin \
  roles/iam.serviceAccountUser \
  roles/serviceusage.serviceUsageConsumer \
  roles/datastore.user \
  roles/firebaseauth.admin; do
  retry gcloud projects add-iam-policy-binding "$P" --member "serviceAccount:$SA" --role "$ROLE" --condition=None --quiet >/dev/null
done

echo "4/7 Proveedor de identidad para $REPO (solo main)"
gcloud iam workload-identity-pools describe "$POOL" --project "$P" --location global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "$POOL" --project "$P" --location global --display-name "GitHub" >/dev/null
gcloud iam workload-identity-pools providers describe "$PROVIDER" --project "$P" --location global --workload-identity-pool "$POOL" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project "$P" --location global \
    --workload-identity-pool "$POOL" --display-name "Spendiapp" \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition "assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'" >/dev/null

echo "5/7 Permitir que ese repo use la cuenta de servicio"
retry gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$P" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PN/locations/global/workloadIdentityPools/$POOL/attribute.repository/$REPO" >/dev/null

WIF="projects/$PN/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"

echo "6/7 Guardando GCP_WIF_PROVIDER en $REPO"
if ! command -v gh >/dev/null 2>&1; then
  GH_V=2.62.0
  curl -fsSL "https://github.com/cli/cli/releases/download/v${GH_V}/gh_${GH_V}_linux_amd64.tar.gz" | tar xz -C /tmp
  export PATH="/tmp/gh_${GH_V}_linux_amd64/bin:$PATH"
fi
if ! gh auth status -h github.com >/dev/null 2>&1; then
  echo
  echo "Ahora GitHub te muestra un código de 8 letras."
  echo "Ábrelo en https://github.com/login/device, pega el código y toca Authorize."
  echo
  gh auth login -h github.com -p https -w -s repo,workflow
fi
gh variable set GCP_WIF_PROVIDER --repo "$REPO" --body "$WIF"

echo "7/7 Arrancando «Publicar Firebase»"
gh workflow run firebase-deploy.yml --repo "$REPO" --ref main

echo
echo "Listo. El workflow quedó corriendo en https://github.com/$REPO/actions/workflows/firebase-deploy.yml"
