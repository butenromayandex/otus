#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

RELEASE="${RELEASE:-homework}"
NS="${NS:-dz9}"
PG_PASSWORD="${PG_PASSWORD:-qwerty}"

need() {
  command -v "$1" >/dev/null || { echo "нужен $1" >&2; exit 1; }
}

need minikube
need kubectl
need helm

if ! grep -qE '[[:space:]]arch\.homework([[:space:]]|$)' /etc/hosts 2>/dev/null; then
  echo "добавь в /etc/hosts: 127.0.0.1 arch.homework" >&2
  exit 1
fi

if ! minikube status >/dev/null 2>&1; then
  echo "запуск minikube..."
  minikube start
fi

minikube addons enable ingress

echo "сборка образов в minikube..."
minikube image build -t dz9-orders:0.1.0 ./orders
minikube image build -t dz9-billing:0.1.0 ./billing
minikube image build -t dz9-warehouse:0.1.0 ./warehouse
minikube image build -t dz9-delivery:0.1.0 ./delivery

kubectl -n ingress-nginx wait --for=condition=ready pod \
  -l app.kubernetes.io/component=controller \
  --timeout=180s

helm upgrade --install "$RELEASE" ./chart \
  --namespace "$NS" \
  --create-namespace \
  --set postgres.password="$PG_PASSWORD" \
  --wait --timeout 5m

echo
echo "namespace: $NS"
echo "hosts: 127.0.0.1 arch.homework"
echo "проверка в другом окне: npx newman run dz9.postman_collection.json --verbose"

if pgrep -f "minikube tunnel" >/dev/null; then
  echo "minikube tunnel уже запущен"
  exit 0
fi

echo "запуск minikube tunnel (нужен sudo на порты 80/443). Терминал не закрывать."
minikube tunnel
