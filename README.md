<div align="center">
  <img src="apps/web/public/img/logo.png" alt="ETIS EVOLVED Logo" width="96" height="96">

  # ЕТИС EVOLVED
  **ЕТИС уже стал великим**

  [![Website](https://img.shields.io/badge/Сайт-etisevolved.ru-success.svg)](https://etisevolved.ru/)
  [![Telegram](https://img.shields.io/badge/Telegram-@etisevolved__app-26A5E4.svg)](https://t.me/etisevolved_app)
  [![PWA](https://img.shields.io/badge/PWA-iOS%20%7C%20Android%20%7C%20ПК-purple.svg)](https://etisevolved.ru/)

  *Веб-клиент и PWA для ЕТИС ПГНИУ без расширений и юзерскриптов.*

  [**🌐 Открыть**](https://etisevolved.ru/) • [**🤖 Telegram-бот**](https://t.me/etisevolved_app) • [**🐛 Issues**](https://github.com/defl-orator/etis-evolved/issues)

  <br>
  <img src="apps/web/public/img/schedule-pc-light-new.webp" alt="Preview PC Light" width="760">
</div>

---

## Возможности

- **PWA без расширений** — работает в любом браузере и ставится на экран «Домой» с оффлайн-кэшем.
- **Умное расписание** — свои пары, `.ics` календари, консультации из DOCX, таймер пары/окон, экспорт в PNG и гостевой поиск расписания ПГНИУ.
- **Оценки и все разделы ЕТИС** — баллы, GPA, рейтинг, диплом, учебный план, дневник, объявления, сообщения, справки, физкультура и встроенный ридер документов.
- **Внешние сервисы** — [Telegram-бот](https://t.me/etisevolved_app) (расписание, оценки, сводки, мгновенные уведомления, напоминания) и MCP-сервер (`/mcp`) для ИИ-агентов по единому токену.
- **Кастомизация и 5 языков** — светлая, тёмная и OLED темы, 60 цветов, градиенты, ИИ-перевод контента ЕТИС (RU / EN / ES / ZH / AR).
- **Приватность и синхронизация** — `HttpOnly`-сессии с опцией «Оставаться в системе» и E2EE-синхронизация (`AES-GCM-256`), совместимая с ЕТИС Reborn.

<div align="center">
  <img src="apps/web/public/img/schedule-pc-dark-new.webp" alt="Schedule PC Dark" width="380">
  <img src="apps/web/public/img/grades-pc-dark-new.webp" alt="Grades PC Dark" width="380">
  <br><br>
  <img src="apps/web/public/img/schedule-mobile-light-new.webp" alt="Schedule Mobile Light" width="220">
  <img src="apps/web/public/img/grades-mobile-dark-new.webp" alt="Grades Mobile Dark" width="220">
</div>

---

## Установка (PWA)

- **iOS (Safari):** «Поделиться» → «На экран Домой».
- **Android / ПК:** «Установить приложение» в меню или адресной строке браузера.

---

## Разработка

Монорепозиторий: [`packages/etis-core`](packages/etis-core/) (парсеры ЕТИС), [`apps/api`](apps/api/) (Hono / Cloudflare Workers), [`apps/web`](apps/web/) (React 19 + Vite).

```bash
npm install
npm run dev       # web (:5173) + api (:8787)
npm run typecheck
npm run deploy    # сборка и деплой на Cloudflare Workers
```

---

<div align="center">
  <i>На основе идей <a href="https://github.com/defl-orator/etis-reborn">ЕТИС Reborn</a> и <a href="https://github.com/Damego/ETIS-mobile">ETIS-mobile</a>.</i>
</div>
