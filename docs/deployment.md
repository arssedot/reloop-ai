# Развёртывание ReLoop AI

Публичная версия проекта размещена на поддомене `reloop.arssedot.tech` личного домена автора `arssedot.tech`. Сервер приложения и SQLite работают на компьютере автора. [Публичная витрина](https://reloop.arssedot.tech/) · [Проверка доступности](https://reloop.arssedot.tech/healthz)

## Параметры

Для локальных настроек скопируйте `.env.example` в `.env`. На сервере храните значения в секретах хостинга или в защищённом файле окружения. Для пилота включите `DEMO_MODE=0` и заведите независимые ключи.

| Переменная | Значение |
| --- | --- |
| `DEMO_MODE` | `1` для демо по умолчанию, `0` для пилота |
| `HOST`, `PORT` | Адрес и порт процесса. При обычном запуске `127.0.0.1:3000`, в контейнере `0.0.0.0:3000` |
| `DB_PATH` | Путь к SQLite. По умолчанию `data/reloop.sqlite` в демо и `data/reloop-pilot.sqlite` в пилоте |
| `CATALOG_FILE`, `CITY` | Путь к каталогу заведений и город в витрине. Пример каталога находится в `fixtures/catalog.json` |
| `PUBLIC_URL` | Корневой публичный HTTPS-адрес без подкаталога, например `https://reloop.example.org` |
| `TELEGRAM_BOT_USERNAME` | `reloopaibot` |
| `TELEGRAM_BOT_TOKEN` | Токен бота из BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | От 24 до 256 букв ASCII, цифр, дефисов или подчёркиваний |
| `ADMIN_KEY` | Ключ для кабинета с доступом ко всем точкам экземпляра. Минимум 24 печатных ASCII-символа без пробелов |
| `POS_KEY` | Отдельный ключ для POS. Те же требования к формату, что у `ADMIN_KEY` |

## Docker и данные

```sh
docker compose up --build -d --wait
docker compose logs -f reloop
```

Compose публикует порт только на локальном интерфейсе. `RELOOP_PORT` меняет внешний порт. Для пилота направьте публичный HTTPS через обратный прокси на этот порт. Образ запускается от пользователя `node`. Используйте один экземпляр с постоянным томом в `/app/data`. Если запускаете образ отдельно от Compose, задайте том явно через `--mount source=reloop-data,target=/app/data`.

Для импорта пилотного каталога примонтируйте файл в контейнер только для чтения и укажите путь внутри контейнера через `CATALOG_FILE`. Записи в `fixtures/catalog.json` служат примером формата. Проверьте идентификаторы, адреса, время работы, цены и аллергены перед импортом. Поле `floor` задаёт минимальную цену в рублях. Остатки существующих карточек обновляются через API POS или кабинет.

Обычный `docker compose down` сохраняет том. Для резервной копии работающей базы используйте штатный SQLite backup. При копировании файлов базы сначала остановите приложение, чтобы получить согласованное состояние SQLite и WAL.

## Self-hosting на домашнем компьютере

Дополнительный файл `compose.self-host.yaml` запускает шлюз для публичной витрины и вебхука. Кабинет и API кассы остаются доступны через локальный порт приложения. При конфликте с другим сервисом задайте `RELOOP_PORT=3010` в `.env`. Шлюз по умолчанию слушает `127.0.0.1:3011`. Его порт задаёт `RELOOP_GATEWAY_PORT`.

```sh
docker compose -f compose.yaml -f compose.self-host.yaml up --build -d --wait
```

Направьте исходящий HTTPS-туннель на `http://127.0.0.1:3011`. Если провайдер туннеля выдаёт закреплённый адрес, привяжите к нему публичный поддомен с помощью CNAME и активируйте сертификат в панели провайдера. Укажите свой HTTPS-адрес в `PUBLIC_URL` и перезапустите приложение. Подключайте Telegram после успешной проверки `/healthz` по HTTPS. Публичный адрес работает, пока этот компьютер, Docker Desktop и клиент туннеля запущены.

### Развёртывание на reloop.arssedot.tech

В DNS-зоне `arssedot.tech` только поддомен `reloop` направлен на туннель ReLoop. Cloudflare обслуживает HTTPS и передаёт запросы контейнеру `cloudflared`, затем шлюзу Caddy по адресу `http://gateway:8080`. Для текущей установки задано `PUBLIC_URL=https://reloop.arssedot.tech`. Тот же адрес используют Telegram Mini App и вебхук. [Как маршрутизируется Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/concepts/routing/)

Для запуска существующего туннеля нужны `data/cloudflare/runtime/config.yml` и `data/cloudflare/runtime/tunnel.json`. В конфигурации указан идентификатор туннеля и маршрут `reloop.arssedot.tech` к Caddy. Compose монтирует оба файла только для чтения. Они хранятся локально и исключены из Git.

```sh
docker compose -f compose.yaml -f compose.self-host.yaml -f compose.cloudflare.yaml up -d --wait
docker compose -f compose.yaml -f compose.self-host.yaml -f compose.cloudflare.yaml ps
```

Публичная витрина, симулятор и вебхук доступны, пока работают Docker Desktop, приложение и туннель. Кабинет кофейни открывается на компьютере автора. [Проверка доступности](https://reloop.arssedot.tech/healthz) · [Симулятор скидок](https://reloop.arssedot.tech/demo/pricing) · [Локальный кабинет](http://127.0.0.1:3010/business)

## Подключение @reloopaibot

1. Если токен передавался в чате, отзовите его через [BotFather](https://t.me/BotFather). Сохраните новый токен в защищённом окружении.
2. Запустите пилот и проверьте `/healthz` по публичному `PUBLIC_URL`. Задайте в окружении процесса тот же `TELEGRAM_WEBHOOK_SECRET`, который будет использовать команда настройки.
3. Выполните `npm run telegram:setup` с этими переменными. При запуске через Compose можно использовать `docker compose exec reloop npm run telegram:setup`. Скрипт сверяет имя бота, обновляет профиль и команды, регистрирует вебхук и проверяет адрес кнопки Mini App.
4. Откройте [@reloopaibot](https://t.me/reloopaibot), отправьте `/start`, откройте витрину и проверьте бронь и выдачу. Для уведомлений выберите точку и порог в «Профиль → Радар скидок».

До появления публичного HTTPS можно настроить команды и описания через `npm run telegram:setup -- --profile-only`.

## GitHub Actions

Workflow `.github/workflows/ci.yml` запускается для push в `main`, pull request и вручную. Он выполняет тесты на Node.js 24, собирает Docker-образ, запускает его с файловой системой только для чтения и проверяет витрину, кабинет, каталог и `/healthz`. Проверка локального демо выполняется командой `node scripts/smoke.mjs` при запущенном сервере. Для CI секреты Telegram и ключи доступа не нужны.
