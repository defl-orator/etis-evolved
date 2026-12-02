# ЕТИС EVOLVED (PWA)

Неофициальное PWA-приложение для ЕТИС ПГНИУ на базе парсеров [ETIS-mobile](https://github.com/Damego/ETIS-mobile) и визуальной системы [ETIS Reborn](https://github.com/defl-orator/etis-reborn).

- **Ядро и парсеры (`packages/etis-core`)**: декодирование/кодирование `WINDOWS-1251`, парсеры расписания, всех 4 вкладок оценок, учебного плана, объявлений, сообщений и универсальный парсер остальных разделов `student.psu.ru`.
- **BFF-прокси (`apps/api`)**: Hono (работает локально на Node.js 24+ и в Cloudflare Workers), хранит сессию ЕТИС в `HttpOnly`-cookie, проксирует скачивание вложений.
- **PWA-клиент (`apps/web`)**: React 19 + TypeScript + Vite + `vite-plugin-pwa`, темы Светлая / Тёмная / OLED / Авто, палитра 60 цветов и 1/2/3-цветные градиенты, кэширование расписания, дневник, профиль, E2EE-шифрование (`AES-GCM-256`).

## Локальный запуск

```bash
npm install
npm run dev
```

- Фронтенд (PWA): `http://localhost:5173`
- API-прокси: `http://localhost:8787`

## Бесплатный деплой на Cloudflare Workers (`etisevolved.ru`)

В корне настроен `wrangler.toml` с Cloudflare Workers Static Assets: **один воркер бесплатно раздаёт и статику PWA (`apps/web/dist`), и прокси `/api/*` на одном домене** (без проблем с CORS и iOS Safari cookies).

```bash
npm run build
npx wrangler deploy
```

Или подключите репозиторий напрямую в **Cloudflare Dashboard → Workers & Pages → Create → Import a repository**:
- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy`
- Затем в **Settings → Domains & Routes → Add Custom Domain** укажите `etisevolved.ru`.
