#!/usr/bin/env bash
# Provisiona o ambiente `demo` na Azure (AD-004, T86): grupo de recursos, ACR, Key Vault, ambiente do
# Container Apps e os três apps (api e web com ingress externo, ai com ingress interno).
#
# Idempotente: cada recurso é criado só se ainda não existir; rodar de novo atualiza os apps.
# Pré-requisitos: `az login` com acesso de Owner (ou Contributor + User Access Administrator) na
# assinatura, e as variáveis abaixo exportadas. Nenhum segredo fica neste arquivo.
#
# Segredos (gravados no Key Vault quando a variável está definida; se o segredo já está no Key Vault,
# a variável pode ficar vazia):
#   JWT_SECRET (>= 32 caracteres)      GITHUB_CLIENT_ID    GITHUB_CLIENT_SECRET
#   GITHUB_TOKEN_KEY (openssl rand -base64 32)             CERT_SIGNING_KEY (Ed25519 PKCS#8 base64)
#   DATABASE_URL (pooler)  DATABASE_URL_UNPOOLED (direta)  ANTHROPIC_API_KEY (própria do demo)
# Configuração (obrigatória):
#   REVIEW_MODEL  INTERVIEW_MODEL  EVALUATE_MODEL   modelos da IA (nunca fixos no código)
# Configuração (opcional, com padrão):
#   LOCATION=brazilsouth  RG=skillproof-demo  ACR_NAME=skillproofdemo  KV_NAME=skillproof-demo-kv
#   CERT_SIGNING_KEY_ID=skp-demo  CHALLENGE_TEMPLATE_OWNER=matheuscostabeber  LLM_COST_CEILING_USD=0.15
#   API_MIN_REPLICAS=1 (use 0 fora do dia da demo; com 0 os jobs do pg-boss param)
#
# Os apps nascem com uma imagem de exemplo na porta 80; o deploy.yml troca pela imagem do ACR e acerta a
# porta (api 3001, web 3000, ai 8000).
# Se o `create` de um app falhar por permissão no Key Vault, o RBAC recém-concedido ainda não propagou:
# espere alguns minutos e rode o script de novo (ele continua de onde parou).
# ACR_NAME e KV_NAME são únicos no mundo todo: se o nome já for de outra conta, troque por variável.
set -euo pipefail

LOCATION="${LOCATION:-brazilsouth}"
RG="${RG:-skillproof-demo}"
ACR_NAME="${ACR_NAME:-skillproofdemo}"
KV_NAME="${KV_NAME:-skillproof-demo-kv}"
ENV_NAME="${ENV_NAME:-demo}"
IDENTITY="${IDENTITY:-skillproof-demo-id}"
CERT_SIGNING_KEY_ID="${CERT_SIGNING_KEY_ID:-skp-demo}"
CHALLENGE_TEMPLATE_OWNER="${CHALLENGE_TEMPLATE_OWNER:-matheuscostabeber}"
LLM_COST_CEILING_USD="${LLM_COST_CEILING_USD:-0.15}"
API_MIN_REPLICAS="${API_MIN_REPLICAS:-1}"
PLACEHOLDER_IMAGE="mcr.microsoft.com/k8se/quickstart:latest"

API_APP=skillproof-api
WEB_APP=skillproof-web
AI_APP=skillproof-ai

# nome do segredo no Key Vault (minúsculas e hífen) <- variável de ambiente do app
SECRETS=(JWT_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET GITHUB_TOKEN_KEY CERT_SIGNING_KEY DATABASE_URL DATABASE_URL_UNPOOLED ANTHROPIC_API_KEY)

log() { printf '==> %s\n' "$*"; }
die() { printf 'erro: %s\n' "$*" >&2; exit 1; }
kv_name_of() { printf '%s' "$1" | tr 'A-Z_' 'a-z-'; }

for model in REVIEW_MODEL INTERVIEW_MODEL EVALUATE_MODEL; do
  [ -n "${!model:-}" ] || die "defina $model (modelo da IA; não há padrão no script)"
done
az account show >/dev/null 2>&1 || die "rode 'az login' antes"
az extension add --name containerapp --upgrade --only-show-errors >/dev/null
az provider register --namespace Microsoft.App --wait >/dev/null
az provider register --namespace Microsoft.OperationalInsights --wait >/dev/null

log "grupo de recursos $RG ($LOCATION)"
az group create --name "$RG" --location "$LOCATION" --output none

log "ACR $ACR_NAME"
az acr show --name "$ACR_NAME" --resource-group "$RG" >/dev/null 2>&1 \
  || az acr create --name "$ACR_NAME" --resource-group "$RG" --sku Basic --output none
ACR_ID=$(az acr show --name "$ACR_NAME" --resource-group "$RG" --query id --output tsv)
ACR_SERVER=$(az acr show --name "$ACR_NAME" --resource-group "$RG" --query loginServer --output tsv)

log "identidade gerenciada $IDENTITY (os apps leem o Key Vault e puxam do ACR com ela)"
az identity show --name "$IDENTITY" --resource-group "$RG" >/dev/null 2>&1 \
  || az identity create --name "$IDENTITY" --resource-group "$RG" --output none
ID_RESOURCE=$(az identity show --name "$IDENTITY" --resource-group "$RG" --query id --output tsv)
ID_PRINCIPAL=$(az identity show --name "$IDENTITY" --resource-group "$RG" --query principalId --output tsv)

log "Key Vault $KV_NAME (RBAC)"
az keyvault show --name "$KV_NAME" --resource-group "$RG" >/dev/null 2>&1 \
  || az keyvault create --name "$KV_NAME" --resource-group "$RG" --location "$LOCATION" --enable-rbac-authorization true --output none
KV_ID=$(az keyvault show --name "$KV_NAME" --resource-group "$RG" --query id --output tsv)
KV_URI=$(az keyvault show --name "$KV_NAME" --resource-group "$RG" --query properties.vaultUri --output tsv)
KV_URI="${KV_URI%/}"

# `az role assignment create` repete sem erro quando a atribuição já existe.
grant() { az role assignment create --assignee-object-id "$1" --assignee-principal-type "$2" --role "$3" --scope "$4" --output none; }
grant "$ID_PRINCIPAL" ServicePrincipal "Key Vault Secrets User" "$KV_ID"
grant "$ID_PRINCIPAL" ServicePrincipal "AcrPull" "$ACR_ID"
ME=$(az ad signed-in-user show --query id --output tsv 2>/dev/null || true)
[ -z "$ME" ] || grant "$ME" User "Key Vault Secrets Officer" "$KV_ID"

log "segredos no Key Vault"
missing=()
for var in "${SECRETS[@]}"; do
  name=$(kv_name_of "$var")
  if [ -n "${!var:-}" ]; then
    # O RBAC pode levar alguns minutos para valer logo após a atribuição acima.
    for attempt in 1 2 3 4 5 6; do
      az keyvault secret set --vault-name "$KV_NAME" --name "$name" --value "${!var}" --output none 2>/dev/null && break
      [ "$attempt" -lt 6 ] || die "não consegui gravar $name no Key Vault (permissão ainda não propagou?)"
      sleep 20
    done
  elif ! az keyvault secret show --vault-name "$KV_NAME" --name "$name" --query id --output tsv >/dev/null 2>&1; then
    missing+=("$var")
  fi
done
[ "${#missing[@]}" -eq 0 ] || die "faltam no Key Vault e no ambiente: ${missing[*]}"

log "ambiente do Container Apps $ENV_NAME"
az containerapp env show --name "$ENV_NAME" --resource-group "$RG" >/dev/null 2>&1 \
  || az containerapp env create --name "$ENV_NAME" --resource-group "$RG" --location "$LOCATION" --output none
DOMAIN=$(az containerapp env show --name "$ENV_NAME" --resource-group "$RG" --query properties.defaultDomain --output tsv)

# Os endereços dos apps seguem o domínio do ambiente, então já são conhecidos antes de criar os apps.
API_URL="https://$API_APP.$DOMAIN"
WEB_URL="https://$WEB_APP.$DOMAIN"
AI_URL="https://$AI_APP.internal.$DOMAIN"

# upsert_app <nome> <ingress> <min> <max> [VAR_SECRETA...] -- <VAR=valor...>
# Compatível com o bash 3.2 do macOS: sem `mapfile` e sem expandir array vazio.
upsert_app() {
  local name="$1" ingress="$2" min="$3" max="$4"; shift 4
  local secret_refs=() env_refs=() var
  while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do
    var="$1"; shift
    secret_refs+=("$(kv_name_of "$var")=keyvaultref:$KV_URI/secrets/$(kv_name_of "$var"),identityref:$ID_RESOURCE")
    env_refs+=("$var=secretref:$(kv_name_of "$var")")
  done
  shift
  env_refs+=("$@")
  local secrets_flag=()
  [ "${#secret_refs[@]}" -eq 0 ] || secrets_flag=(--secrets "${secret_refs[@]}")

  if az containerapp show --name "$name" --resource-group "$RG" >/dev/null 2>&1; then
    log "atualizando $name"
    [ "${#secret_refs[@]}" -eq 0 ] || az containerapp secret set --name "$name" --resource-group "$RG" --secrets "${secret_refs[@]}" --output none
    az containerapp update --name "$name" --resource-group "$RG" --min-replicas "$min" --max-replicas "$max" \
      --set-env-vars "${env_refs[@]}" --output none
  else
    log "criando $name"
    az containerapp create --name "$name" --resource-group "$RG" --environment "$ENV_NAME" \
      --image "$PLACEHOLDER_IMAGE" --ingress "$ingress" --target-port 80 \
      --user-assigned "$ID_RESOURCE" --registry-server "$ACR_SERVER" --registry-identity "$ID_RESOURCE" \
      --min-replicas "$min" --max-replicas "$max" \
      ${secrets_flag[@]+"${secrets_flag[@]}"} --env-vars "${env_refs[@]}" --output none
  fi
}

upsert_app "$AI_APP" internal 0 1 ANTHROPIC_API_KEY -- \
  "REVIEW_MODEL=$REVIEW_MODEL" "INTERVIEW_MODEL=$INTERVIEW_MODEL" "EVALUATE_MODEL=$EVALUATE_MODEL"

upsert_app "$API_APP" external "$API_MIN_REPLICAS" 1 \
  JWT_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET GITHUB_TOKEN_KEY CERT_SIGNING_KEY DATABASE_URL DATABASE_URL_UNPOOLED -- \
  NODE_ENV=production DEMO_MODE=true COOKIE_SECURE=true PORT=3001 \
  "FRONTEND_ORIGIN=$WEB_URL" "GITHUB_CALLBACK_URL=$WEB_URL/api/v1/github/callback" \
  "PUBLIC_API_URL=$API_URL" "AI_SERVICE_URL=$AI_URL" "CERT_SIGNING_KEY_ID=$CERT_SIGNING_KEY_ID" \
  "CHALLENGE_TEMPLATE_OWNER=$CHALLENGE_TEMPLATE_OWNER" "LLM_COST_CEILING_USD=$LLM_COST_CEILING_USD"

upsert_app "$WEB_APP" external 1 2 -- NODE_ENV=production

log "pronto"
cat <<INFO
  ACR (login server) : $ACR_SERVER
  Web                : $WEB_URL
  API                : $API_URL   (use como API_URL no build da imagem do web e como PUBLIC_API_URL)
  AI (interno)       : $AI_URL
  Callback do OAuth  : $WEB_URL/api/v1/github/callback   (cadastre no OAuth App do GitHub)
INFO
