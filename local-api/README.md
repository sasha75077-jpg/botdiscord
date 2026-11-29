# Панель с базой на компьютере

Весь сайт теперь работает с базой `site.db` на этом ПК. Cloudflare D1 больше не читается и не пишется, пока включён локальный API. Дневных лимитов записи нет.

Адрес сайта не менялся: `https://melancholia-api.sasha75077.workers.dev`. Worker просто пересылает запросы браузера на компьютер через исходящий WebSocket — туннель, домен и настройки OAuth не нужны.

## Как запустить

1. Установи Node.js 22+ (проверено на 24.x, сторонние пакеты не нужны).
2. Убедись, что рядом есть `site.db` (копия базы панели) и `local-api/.env.local` с секретами. Оба файла в `.gitignore`, в репозиторий не попадают.
3. Запусти `local-api/start.bat` (или вручную `node local-api/server.mjs`).

Сервер слушает `127.0.0.1:8788`, открывает WebSocket к Worker и пишет в `site.db`. Проверка:

```powershell
curl.exe http://127.0.0.1:8788/health
```

В логе должна появиться строка «подключено — сайт использует локальную базу». Бот также ходит на `http://127.0.0.1:8788` — для него в `.env` выставлен `PANEL_API_URL`, перезапуск бота после смены адреса обязателен.

## Что где лежит

| Файл | Назначение |
|---|---|
| `site.db` | База сайта: заявки, контракты, бонусы, ранги, онлайн и т.д. |
| `bot.db` | База Discord-бота (источник правды для созданных ботом данных) |
| `local-api/server.mjs` | Локальный API + агент, который подключается к Worker |
| `local-api/worker-bundle.mjs` | Тот же код API, что работал в Cloudflare Worker |
| `local-api/.env.local` | Секреты панели (SECRET_KEY, Discord OAuth и т.д.) |
| `local-api/start.bat` | Быстрый запуск бота и локального API |

## Автозапуск и перенос на другой компьютер

- Однократно запусти `local-api\install-autostart.bat` — в автозагрузке появится ярлык `MajesticBotFam Panel`. При каждом входе в Windows он тихо запускает `local-api\start.ps1`.
- `start.ps1` не привязан к этому ПК: папка проекта берётся из расположения скрипта, Python ищется автоматически (сначала `.venv`, потом `python`, потом `py -3`), Node берётся из PATH. Жёсткого пути `C:\Python314\...` в нём больше нет.
- Чтобы перенести всё на другой компьютер, скопируй всю папку проекта **вместе со скрытыми файлами**: `.env`, `local-api\.env.local`, `site.db`, `bot.db`. Они в `.gitignore`, поэтому из архива на GitHub не исчезают, но и не приходят.
- На новом ПК: установи Node.js 22+, Python 3.11+ и зависимости (`pip install -r requirements.txt` или создай `.venv`), потом запусти `local-api\install-autostart.bat`.
- Логи: `local-api\logs\api-out.log`, `api-err.log`, `bot-out.log`, `bot-err.log`.

## Важно

- Если компьютер выключен или локальный API не запущен, сайт автоматически возвращается к старому режиму D1. Чтобы лимиты точно не расходовались, должна быть включена автозагрузка.
- Discord OAuth-перенаправление менять не надо: оно указывает на фронтенд, а не на API.
- При изменении кода в `workers/api/src` нужно пересобрать локальный бандл:

```powershell
& 'frontend\node_modules\.bin\esbuild.cmd' 'local-api\entry.ts' --bundle --platform=node --format=esm --target=node22 --alias:cloudflare:workers=./local-api/do-stub.ts --outfile='local-api\worker-bundle.mjs' --log-level=warning
npx wrangler deploy   # из папки workers/api
```

- Переменные окружения: `LOCAL_API_PORT` (по умолчанию 8788), `SITE_DB_PATH` (по умолчанию `site.db`), `RELAY_URL` (адрес моста в Worker).
