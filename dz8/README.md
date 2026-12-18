# ДЗ8: Заказы, биллинг, нотификации

Клиент ходит на `arch.homework`. nginx-ingress раскладывает пути: `/users` и `/orders` на orders, `/accounts` на billing, `/notifications` на notifications.

Реализован вариант **только HTTP**. Результат списания нужен сразу, чтобы выбрать письмо счастья или письмо горя. В задании сервисы не падают, брокер для этого ничего не добавляет.

Orders при `POST /users` создаёт пользователя и `POST /accounts` в биллинге. `POST /orders` снимает `price` через `POST /accounts/{id}/withdrawals`. Если биллинг ответил 201, в нотификации пишется письмо счастья. Если 409, баланс не меняется и пишется письмо горя. Нотификации письмо не отправляют, только сохраняют.

Схема: `img/architecture.png`

## Теория

Схемы — sequence, контракты — IDL.

1. Только HTTP. `img/seq-http.png`, контракт `idl/http.openapi.yaml`. Этот вариант и сделан.
2. HTTP для заказа и биллинга, брокер только для писем. `img/seq-notify.png`, контракт `idl/events.asyncapi.yaml`.
3. Event Collaboration: сервисы друг друга не вызывают, обмениваются фактами. `img/seq-collaboration.png`, контракт `idl/event-collaboration.asyncapi.yaml`.

Адекватный для этой задачи — первый.

## Перед запуском

Нужны: `minikube`, `kubectl`, `helm`.

В `/etc/hosts`:

```
127.0.0.1 arch.homework
```

## Запуск

Из каталога `dz8`:

```bash
./_init.sh
```

Скрипт включает nginx-ingress, собирает образы в minikube, ставит Helm release `homework` в namespace `dz8` и запускает `minikube tunnel`. Терминал оставить открытым (sudo на 80/443). Проверку — в другом окне.

## Проверка

```bash
npx newman run dz8.postman_collection.json --verbose
```

`{{baseUrl}}` — `http://arch.homework`. Почта, имя и суммы в сценарии случайные. `--verbose` печатает тело запроса и тело ответа.

Сценарий: пользователь и нулевой счёт, пополнение, заказ дешевле баланса, баланс уменьшился, письмо счастья, заказ дороже баланса, баланс тот же, письмо горя.

## Удаление

```bash
./_rollback.sh
```
