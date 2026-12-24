# Gridly

Спільні електронні таблиці, спрощений аналог Google Sheets: формули, одночасне редагування, історія версій, українська та англійська мови.

Зараз готовий лише каркас: сервер, база даних і сторінка, яка показує їхній стан.

## Що потрібно

- Node.js 22.13+, 24 або 26+
- Docker з Docker Compose

## Запуск

```bash
npm install
cp .env.example .env
npm run dev
```

Відкрийте http://localhost:5173. Сервер працює на порту 3000, запити до `/api` передає йому Vite.

Якщо порт 5432 зайнятий, змініть його у файлі `.env` у двох місцях: `POSTGRES_PORT` і `DATABASE_URL`.

## Команди

| Команда             | Що робить                                                      |
| ------------------- | -------------------------------------------------------------- |
| `npm run dev`       | запускає PostgreSQL, сервер і фронтенд зі стеженням за змінами |
| `npm run build`     | збирає всі пакети                                              |
| `npm run typecheck` | перевіряє типи                                                 |
| `npm run lint`      | запускає ESLint                                                |
| `npm run format`    | форматує код через Prettier                                    |
| `npm test`          | запускає PostgreSQL і всі тести                                |
| `npm run db:up`     | запускає лише PostgreSQL                                       |
| `npm run db:down`   | зупиняє PostgreSQL, дані залишаються                           |

## Структура

- `shared`: схеми й типи, спільні для сервера та фронтенду
- `backend`: сервер на NestJS і Prisma
- `frontend`: інтерфейс на React і Vite
- `docker`: PostgreSQL для розробки

## Ліцензія

[GPL-3.0-only](LICENSE)
