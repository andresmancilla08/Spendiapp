#!/usr/bin/env bash
# Configuración de una sola vez para el workflow «Publicar Firebase».
# Se corre en Cloud Shell (https://shell.cloud.google.com/?show=terminal) con la
# cuenta de Google dueña del proyecto. Crea, sin llaves:
#   - la cuenta de servicio github-deploy, con los permisos para publicar
#     reglas y funciones y correr el script del PIN;
#   - un proveedor de identidad que solo acepta a andresmancilla08/Spendiapp en main.
# Al final imprime la línea GCP_WIF_PROVIDER que va en las variables del repo.
# Se puede repetir sin riesgo.
set -euo pipefail

P=spendiapp-159e7
REPO=andresmancilla08/Spendiapp
SA_NAME=github-deploy
SA="$SA_NAME@$P.iam.gserviceaccount.com"
POOL=github
PROVIDER=spendiapp

gcloud config set project "$P" >/dev/null
PN=$(gcloud projects describe "$P" --format='value(projectNumber)')

echo "1/5 Activando las APIs de identidad"
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com --project "$P" >/dev/null

echo "2/5 Cuenta de servicio $SA"
gcloud iam service-accounts describe "$SA" --project "$P" >/dev/null 2>&1 ||
  gcloud iam service-accounts create "$SA_NAME" --project "$P" --display-name "GitHub: publicar Spendia" >/dev/null

echo "3/5 Permisos"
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
  gcloud projects add-iam-policy-binding "$P" --member "serviceAccount:$SA" --role "$ROLE" --condition=None --quiet >/dev/null
done

echo "4/5 Proveedor de identidad para $REPO (solo main)"
gcloud iam workload-identity-pools describe "$POOL" --project "$P" --location global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "$POOL" --project "$P" --location global --display-name "GitHub" >/dev/null
gcloud iam workload-identity-pools providers describe "$PROVIDER" --project "$P" --location global --workload-identity-pool "$POOL" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project "$P" --location global \
    --workload-identity-pool "$POOL" --display-name "Spendiapp" \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition "assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'" >/dev/null

echo "5/5 Permitir que ese repo use la cuenta de servicio"
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$P" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PN/locations/global/workloadIdentityPools/$POOL/attribute.repository/$REPO" >/dev/null

echo
echo "Listo. Copia esta línea:"
echo "GCP_WIF_PROVIDER=projects/$PN/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
