# Мессенджер

MVP с общим FastAPI backend и тремя клиентами: браузер, Electron и React Native/Expo. Профили, личные и групповые каналы, текстовые сообщения и файлы, история по 50 сообщений, непрочитанные, прочтение, онлайн и «печатает…».

## Требования

- Docker с Compose v2. На Windows используйте запущенный Docker Desktop с Linux-контейнерами.
- Node.js 24.13+ из ветки 24 и npm; именно эта версия Node проверена в проекте. Минимум для кода тестов — Node 22.15, поддержка установленного Expo дополнительно ограничивается его `engines`.
- Для телефона — Expo Go с поддержкой SDK 58. Для Android-эмулятора нужен Android SDK; симулятор iOS запускается на macOS с Xcode.
- Python 3.12 нужен только для запуска backend и pytest вне Docker. В контейнере уже используются Python 3.12 и PostgreSQL 16.

Первые установка npm, сборка Docker и упаковка Electron требуют доступа к реестрам пакетов и загрузкам Electron.

## Подготовка

Все команды ниже выполняются из корня репозитория, если явно не указано другое. Установите зависимости всех npm workspaces одной командой:

```sh
npm ci
```

Для локального запуска backend, web и desktop достаточно значений по умолчанию. Чтобы явно задать настройки, скопируйте примеры. PowerShell:

```powershell
Copy-Item .env.example .env
Copy-Item apps/web/.env.example apps/web/.env
Copy-Item apps/mobile/.env.example apps/mobile/.env
```

macOS/Linux:

```sh
cp .env.example .env
cp apps/web/.env.example apps/web/.env
cp apps/mobile/.env.example apps/mobile/.env
```

Эти команды предназначены для первой настройки; существующие `.env` сохраните перед заменой. Настройки окружения терминала имеют приоритет над файлами клиента. `.env` и его локальные варианты исключены из Git.

## Запуск одной командой на каждую часть

Запускайте части в отдельных терминалах. Backend нужен всем клиентам.

| Часть | Команда | Результат |
| --- | --- | --- |
| PostgreSQL + backend | `docker compose up` | БД, применение миграций, API на порту 8000 |
| Web | `npm run dev` | Браузерный клиент на порту 5173 |
| Desktop | `npm run dev:desktop` | Сборка общего web-интерфейса и окно Electron |
| Mobile | `npm run dev:mobile` | Metro на порту 8081 и подключение Expo Go |

Backend можно запустить в фоне: `docker compose up -d --build`. После обновления backend используйте эту же команду, чтобы пересобрать образ. Остановка с сохранением данных: `docker compose down`.

- Web: [http://localhost:5173](http://localhost:5173).
- REST и описание тел/ответов: [http://localhost:8000/docs](http://localhost:8000/docs).
- REST-префикс: `http://localhost:8000/api/v1`.
- WebSocket: `ws://localhost:8000/api/v1/ws`.
- PostgreSQL на компьютере: `127.0.0.1:5433`, пользователь и БД `messenger`; пароль по умолчанию `messenger`.

Зарегистрируйте аккаунт в любом клиенте. Готовых пользователей и автоматического заполнения БД нет. Username состоит из 3–32 латинских букв, цифр или `_`; регистр нормализуется сервером. Пароль — 8–128 символов.

## Подключение телефона

Телефон и компьютер с backend должны быть в одной локальной сети. В `apps/mobile/.env` задайте реальный IPv4-адрес компьютера; пример:

```dotenv
EXPO_PUBLIC_API_URL=http://192.168.0.108:8000/api/v1
```

Затем выполните `npm run dev:mobile` и откройте проект в Expo Go через QR-код терминала. Для примера выше адрес проекта — `exp://192.168.0.108:8081`, если Metro публикует себя на этом интерфейсе. Используйте фактический адрес из терминала; при нескольких VPN/сетевых интерфейсах он может отличаться. Локальная сеть и брандмауэр должны разрешать телефону соединения с портами 8000 и 8081. PostgreSQL телефону не нужен.

`localhost` на телефоне означает сам телефон. Пустой `EXPO_PUBLIC_API_URL` подходит Android-эмулятору (`10.0.2.2`) и iOS-симулятору (`localhost`). Запуск с открытием эмулятора: `npm run android --workspace @messenger/mobile`; на macOS для iOS — `npm run ios --workspace @messenger/mobile`.

После изменения мобильного адреса перезапустите Metro и перезагрузите проект в Expo Go. Для очистки кеша:

```sh
npm run start --workspace @messenger/mobile -- --clear
```

HTTP-адреса в примерах предназначены для локальной разработки через Expo Go. Для подключения к опубликованному backend задайте HTTPS URL; соответствующий WebSocket URL клиент построит сам.

## Переменные окружения

Корневой `.env` читает Docker Compose. Он не загружается автоматически Python, Vite или Expo.

| Переменная Compose | По умолчанию | Назначение |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | `messenger` | Пароль PostgreSQL и компонент адресов БД в контейнере |
| `POSTGRES_PORT` | `5433` | Порт БД на компьютере; привязка только к `127.0.0.1` |
| `JWT_SECRET` | Значение из `.env.example` | Подпись JWT; минимум 32 байта |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,app://messenger` | Разрешённые браузерные Origin и Origin WebSocket |

Для изменённого пароля используйте URL-безопасные символы, указанные в `.env.example`: Compose вставляет пароль в URL напрямую. Изменение `POSTGRES_PASSWORD` не меняет пароль пользователя в уже созданном томе PostgreSQL; согласуйте пароль существующей БД с конфигурацией. Значение `JWT_SECRET` из примера предназначено для разработки. При публикации задайте собственное.

Если web открывается через LAN, добавьте его точный Origin, например `http://192.168.0.108:5173`, в `ALLOWED_ORIGINS` и пересоздайте backend через `docker compose up -d`. Сохраните `app://messenger`: его используют Electron и нативный мобильный WebSocket. REST React Native не требует браузерного CORS.

| Клиент | Файл | Переменная | Значение по умолчанию |
| --- | --- | --- | --- |
| Web и Electron | `apps/web/.env` | `VITE_API_URL` | `http://localhost:8000/api/v1` |
| Mobile | `apps/mobile/.env` | `EXPO_PUBLIC_API_URL` | Android: `http://10.0.2.2:8000/api/v1`; iOS: `http://localhost:8000/api/v1` |

Адреса включают `/api/v1`. В них не должно быть паролей или токенов. `VITE_*` и `EXPO_PUBLIC_*` входят в клиентскую сборку. После изменения `VITE_API_URL` перезапустите Vite; для Electron пересоберите клиент. Установка Electron на другом компьютере требует URL backend, доступного с этого компьютера, вместо `localhost`.

Python при запуске вне Compose читает переменные процесса:

| Переменная | Значение по умолчанию | Назначение |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+asyncpg://messenger:messenger@localhost:5433/messenger` | Основная БД |
| `DATABASE_SCHEMA` | `public` | Уже существующая схема PostgreSQL |
| `TEST_DATABASE_URL` | `postgresql+asyncpg://messenger:messenger@localhost:5433/messenger_test` | Отдельная БД pytest с суффиксом `_test` |
| `JWT_SECRET`, `ALLOWED_ORIGINS` | Как в конфигурации выше | Те же настройки приложения |

В Compose `DATABASE_URL` и `TEST_DATABASE_URL` задаются самим файлом Compose с хостом `postgres:5432`. Для локального Python передавайте изменённые настройки через окружение терминала; файл `.env` он самостоятельно не читает.

## Миграции и локальный Python

На чистом томе `docker compose up` создаёт PostgreSQL БД `messenger`, выполняет `alembic upgrade head` и запускает Uvicorn. При повторном запуске Alembic применяет только новые миграции. Рабочие данные хранятся в Docker volume `messenger_postgres_data`.

Явное применение миграций без запуска второго API-сервера, когда PostgreSQL уже работает:

```sh
docker compose run --rm --no-deps backend alembic upgrade head
```

Для работы вне контейнера создайте окружение Python 3.12. PowerShell:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
docker compose up -d postgres
```

macOS/Linux:

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
docker compose up -d postgres
```

После подготовки и настройки окружения миграции применяются из корня одной командой:

```sh
alembic -c backend/alembic.ini upgrade head
```

Локальный backend запускается из корня:

```sh
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --workers 1 --ws websockets-sansio --ws-max-size 16384
```

Порт 8000 должен быть свободен: используйте локальный сервер после остановки контейнерного `docker compose stop backend`.

## Тесты и сборки

При работающем Compose backend-тесты запускаются одной командой в Python 3.12:

```sh
docker compose exec -T backend pytest
```

В активированном локальном Python-окружении и при работающем PostgreSQL — из корня:

```sh
pytest
```

Pytest сам создаёт отдельную БД с суффиксом `_test`, если её ещё нет; пользователю БД для этого нужен `CREATEDB`. Каждый запуск создаёт уникальную тестовую схему, применяет миграции и удаляет только эту схему после тестов. Используются настоящие PostgreSQL, HTTP и WebSocket. Основная БД `messenger` для pytest не используется. Проверяются auth, JWT, сообщения, права доступа и цикл миграций с соответствием моделям.

| Команда из корня | Проверка или результат |
| --- | --- |
| `npm test` | 5 тестов общего JS-клиента: refresh, выход, WS и точность BIGINT |
| `npm run test:desktop` | Web-сборка, 2 теста протокола и сценарий в скрытом Electron |
| `npm run test:mobile` | 3 теста: SecureStore-адаптер и восстановление 55 сообщений после фона |
| `npm run check --workspace @messenger/mobile` | Совместимость версий с Expo SDK |
| `npm run build` | Production web в `apps/web/dist` |
| `npm run build:mobile` | Android/iOS Metro/Hermes-ресурсы в `apps/mobile/dist` |
| `npm run pack:desktop` | Каталог приложения для текущей ОС в `apps/desktop/release` |
| `npm run build:desktop` | Установщик Electron для текущей ОС |
| `npm run build:desktop:win` | NSIS, Windows x64 |
| `npm run build:desktop:mac` | DMG, macOS x64 и arm64 |
| `npm run build:desktop:linux` | AppImage, Linux x64 |

Desktop и mobile интеграционные тесты требуют работающего API на `http://localhost:8000/api/v1`. Они создают уникальные тестовые аккаунты и каналы в БД подключённого API; запускайте их против локального тестового экземпляра. Для другого экземпляра задайте `VITE_API_URL` в окружении процесса desktop-теста и `MOBILE_TEST_API_URL` в окружении mobile-теста. Мобильный тест заменяет только нативные адаптеры среды; сетевые обращения идут к настоящему backend. Он не заменяет проверку UI на устройстве.

`npm run build:mobile` экспортирует JS/байткод и ресурсы, а не APK/IPA. Для разработки используется Expo Go. Воспроизводимая проверка нативной упаковки на Android/iOS в этой рабочей среде не проводилась.

Electron использует `apps/web/dist` без отдельного UI. Для установки собирайте Windows-артефакт на Windows, DMG на macOS, AppImage на Linux. Результат находится в `apps/desktop/release`. В проекте не настроены сертификаты подписи и notarization. [Ограничения сборок electron-builder](https://www.electron.build/v26/docs/features/multi-platform-build/).

## Устройство проекта

```text
.
├── backend/
│   ├── app/
│   │   ├── api/
│   │   └── realtime/
│   ├── alembic/versions/
│   ├── tests/
│   ├── Dockerfile
│   └── requirements.txt
├── packages/shared/
│   ├── src/
│   ├── contracts/websocket.schema.json
│   └── tests/
├── apps/
│   ├── web/
│   ├── desktop/
│   └── mobile/
├── docker-compose.yml
├── package.json
├── package-lock.json
├── pytest.ini
├── .env.example
└── README.md
```

Общий пакет содержит API/WS-клиент, функции работы с сообщениями и JSDoc-типы в `packages/shared/src/contracts.js`. Полный протокол WS описан в `packages/shared/contracts/websocket.schema.json`; тела и ответы REST доступны в OpenAPI backend.

БД содержит `users`, `channels`, `channel_members`, `messages`, `message_files`, `read_receipts`; схема задаётся миграциями Alembic. Идентификаторы BIGINT передаются строками. Cursor-пагинация возвращает до 50 сообщений; `before` загружает старые, `after` восстанавливает пропущенные.

Access JWT живёт 15 минут, refresh JWT — 30 дней от выдачи и не ротируется. Пароли хешируются Argon2id. Access хранится в памяти; refresh у web/Electron — в `sessionStorage`, у mobile — в SecureStore. Выход очищает токены текущего клиента; серверного отзыва refresh-сессий нет.

WS получает access JWT первым JSON-событием `auth` в течение 5 секунд после подключения. Токен в URL не передаётся. Клиенты отправляют heartbeat; при разрыве повторяют подключение с экспоненциальной паузой до 30 секунд, а после соединения догружают историю через REST. Онлайн означает наличие активного WS; при уходе mobile в фон соединение закрывается.

«Отправлено» означает сохранение сообщения сервером. «Прочитано» в группе означает прочтение всеми остальными участниками. Каналы имеют постоянный набор участников. Медиапредпросмотр, звонки, голосовые, E2E, push, поиск сообщений, боты и реакции отсутствуют.

## Файлы в чатах

На существующем стенде обновите backend через `docker compose up -d --build`: при запуске миграция `0002_message_files` добавит таблицу вложений. Перезапустите Expo после `npm ci`; для установленного Electron соберите новый установщик.

Нажмите скрепку, выберите файл и нажмите **«Отправить файл»**. В личных и групповых чатах поддерживается один непустой файл до 10 МиБ на сообщение. Текст можно отправить отдельно. В карточке сообщения нажмите **«Скачать»**: в браузере/Electron файл сохраняется на компьютер, на телефоне открывается системное меню сохранения или передачи файла.

- Отправка: `POST /api/v1/channels/{channel_id}/messages/file?client_message_id={uuid}`. Тело — байты `application/octet-stream`, имя — в `X-File-Name`, закодированном через `encodeURIComponent`. Повтор того же файла с тем же UUID не создаёт дубль.
- Скачивание: `GET /api/v1/channels/{channel_id}/messages/{message_id}/file`. Оба запроса требуют access JWT и членства в чате. Сервер отдаёт файл как загрузку; публичного URL нет.
- Файл хранится в PostgreSQL вместе с сообщением. История и `message.created` передают только `attachment: { name, size }`. Для совместимости с прежними клиентами в `text` файлового сообщения передаётся имя файла.

## Профили

Нажмите **«Профиль»** рядом со своим `@username` в списке чатов. Выберите **«Редактировать профиль»**, чтобы задать отображаемое имя (до 64 символов) и поле «О себе» (до 280 символов). Пустое имя возвращает отображение `@username`. Логин остаётся прежним.

Профиль собеседника открывается по имени в заголовке личного чата или по имени автора сообщения в группе. Биографию видят только участники общих чатов. После сохранения подключённые клиенты получают событие `profile.updated` и обновляют данные.

- `GET /api/v1/users/me` — собственный профиль.
- `PUT /api/v1/users/me` — сохранить `{ "display_name": "Имя", "bio": "Описание" }`. Для сброса передайте `null` и пустую строку соответственно.
- `GET /api/v1/users/{user_id}` — профиль пользователя из общего чата. Запросы требуют access JWT.

Поля профиля добавляет миграция `0003_user_profiles`. Для обновления существующего стенда выполните `docker compose up -d --build`.

## Проверка сценария вручную

1. Запустите backend и web. Откройте два независимых браузерных профиля, например обычное и приватное окно, и зарегистрируйте двух пользователей.
2. Создайте личный чат через точный username. Отправьте сообщения в обе стороны: лента должна обновляться без перезагрузки.
3. У второго пользователя вернитесь в список чатов, отправьте ему новое сообщение и проверьте непрочитанные. Откройте чат: счётчик обнулится, у отправителя появится прочтение.
4. Проверьте «печатает…», онлайн, групповой чат и кнопку более ранних сообщений после накопления более 50 сообщений.
5. Войдите под одним из этих аккаунтов в Electron и Expo Go. Отправьте сообщения между клиентами одного backend.
6. Сверните mobile, отправьте сообщения из web, затем вернитесь: история должна восстановиться. Перезапуск backend через `docker compose restart backend` позволяет проверить переподключение клиентов.
7. Отправьте небольшой файл через скрепку. У второго пользователя должна появиться карточка вложения без перезагрузки. Скачайте файл и сравните его с исходным.
8. Измените имя и «О себе» в своём профиле. У собеседника имя должно обновиться без перезагрузки, а новые данные можно проверить, нажав на имя в чате.

## Ограничения и выполненные проверки

- WS-хаб хранит присутствие и соединения в памяти одного процесса. Запускайте ровно один Uvicorn worker и один экземпляр backend.
- Выполнены: backend pytest на Python 3.12/PostgreSQL 16, JS-тесты, сценарии нескольких браузерных сессий, Electron smoke-тест, Windows NSIS, Android/iOS Metro/Hermes export и проверка совместимости Expo.
- Запуск UI mobile на физическом устройстве/эмуляторе и запуск установщиков macOS/Linux ещё не проверены. Сквозной сценарий с настоящим телефоном из пункта 5 выше остаётся ручной проверкой.
- Актуальный отчёт о замечаниях к npm-зависимостям можно получить командой `npm audit`.
