# Локальный API для «кто в сети»

Небольшой HTTP-сервер на Node.js, который хранит активные сессии панели в **локальной `bot.db`** вместо Cloudflare D1. Это убирает основную трату дневного лимита записи D1: раньше каждый открытый дашборд писал туда heartbeat каждые 45 секунд.

Остальные разделы панели по-прежнему работают через Worker API — ничего переносить не нужно.

## 1. Запуск сервера

Node.js 22+ (проверено на 24.x, встроенный `node:sqlite`, сторонних пакетов нет):

```powershell
node local-api/server.mjs
```

Сервер слушает `127.0.0.1:8788`, читает `DISCORD_TOKEN` и `PANEL_API_URL` из `.env` в корне проекта, JWT проверяет через Worker (`GET /auth/me`) — секрет `SECRET_KEY` локально дублировать не надо.

Проверка:

```powershell
curl.exe http://127.0.0.1:8788/health
```

В `bot.db` появится таблица `presence` (создаётся автоматически, бота это не ломает).

## 2. Публичный адрес через Cloudflare Tunnel

Постоянный адрес нужен, потому что frontend на GitHub Pages обращается к API из браузера. Домен уже должен быть добавлен в аккаунт Cloudflare.

```powershell
winget install Cloudflare.cloudflared
cloudflared tunnel login
cloudflared tunnel create melancholia-local
cloudflared tunnel route dns melancholia-local api.example.com
cloudflared tunnel run melancholia-local
```

Перед `tunnel run` создай `%USERPROFILE%\.cloudflared\config.yml`:

```yaml
tunnel: <UUID из вывода tunnel create>
credentials-file: C:\Users\<Ты>\.cloudflared\<UUID>.json

ingress:
  - hostname: api.example.com
    service: http://127.0.0.1:8788
  - service: http_status:404
```

`api.example.com` замени на свой поддомен. Discord OAuth-redirect менять **не надо**: он указывает на фронтенд, а не на API.

## 3. Подключить frontend

Укажи адрес туннеля в одном из двух мест (frontend соберётся с этим адресом):

- для GitHub Pages — переменная репозитория `VITE_PRESENCE_API_URL` (Settings → Secrets and variables → Actions → Variables). Workflow уже читает её через `${{ vars.VITE_PRESENCE_API_URL }}`;
- для локальной сборки Worker-панели — раскомментируй `VITE_PRESENCE_API_URL` в `frontend/.env.production`.

Затем пересобери и задеплой frontend (Pages и/или `workers/panel`). Если переменная пуста — онлайн по-прежнему идёт через Worker API, как раньше.

## 4. Поведение

- Пока бот/локальный API/туннель включены — онлайн хранится в `bot.db`, запись в D1 не происходит вообще.
- Если туннель или локальный сервер выключен — список онлайна будет пустым/недоступным; остальная панель продолжает работать через Worker.
- «Онлайн» считается активность за последние 15 минут (запас на перезапуск туннеля), хотя браузер пингует каждые 45 секунд.

## Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `LOCAL_PRESENCE_PORT` | `8788` | Порт локального сервера |
| `LOCAL_BOT_DB` | `bot.db` | Путь к базе бота |
| `PANEL_API_URL` | Worker API | Откуда проверять JWT |
| `DISCORD_TOKEN` | из `.env` | Подстановка ника/аватара через Discord API |
