#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

RELEASE="${RELEASE:-homework}"
NS="${NS:-dz10}"

pkill -f "minikube tunnel" 2>/dev/null || true

if helm status "$RELEASE" -n "$NS" >/dev/null 2>&1; then
  helm uninstall "$RELEASE" -n "$NS"
fi

kubectl delete namespace "$NS" --ignore-not-found
