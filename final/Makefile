SHELL := /bin/zsh
.DEFAULT_GOAL := help

NS := smart
ISTIO_NS := istio-system
GATEWAY_API_VER := v1.2.0


# Start minikube cluster with docker driver
minikube-start:
	minikube start --cpus=4 --memory=4096 --driver=docker

# Stop minikube cluster
minikube-stop:
	minikube stop

# Delete minikube cluster
minikube-delete:
	minikube delete

cluster-init:
	kubectl apply -f https://github.com/kubernetes-sigs/gateway-api/releases/download/$(GATEWAY_API_VER)/standard-install.yaml
	kubectl create namespace $(NS) --dry-run=client -o yaml | kubectl apply -f -
	kubectl label namespace $(NS) istio-injection=enabled --overwrite

infra-istio:
	helm repo add istio https://blob.istio.io/istio-release/charts --force-update
	helm repo update istio
	helm upgrade --install istio-base istio/base -n $(ISTIO_NS) --create-namespace --wait
	helm upgrade --install istiod istio/istiod -n $(ISTIO_NS) \
		-f deploy/infra/istio/values.yaml \
		--wait
	kubectl apply -f deploy/infra/istio/gateway.yaml
