# Helm

Запускать из каталога, в котором лежит `chart/`. Контекст `kubectl` — minikube. `homework` — имя релиза.

Проверить чарт, не ставя его в кластер:

```bash
helm lint chart
helm template homework chart
helm template homework chart --set image.tag=0.1.0
```

Поставить и обновить:

```bash
helm upgrade --install homework chart
helm upgrade --install homework chart --set replicaCount=2
helm upgrade --install homework chart -f chart/values.yaml
```

Посмотреть, что стоит в кластере:

```bash
helm list
helm status homework
helm get values homework
helm get manifest homework
helm history homework
```

Откатить и удалить. Номер в `rollback` — ревизия из `helm history`:

```bash
helm rollback homework 1
helm uninstall homework
```
