<div align="center">
  <img src="apps/web/public/img/logo.png" alt="ETIS EVOLVED Logo" width="100" height="100">

  # ЕТИС EVOLVED
  **ЕТИС уже стал великим**

  [![Version](https://img.shields.io/badge/Версия-1.0.3-blue.svg)](https://etisevolved.ru/)
  [![Website](https://img.shields.io/badge/Сайт-etisevolved.ru-success.svg)](https://etisevolved.ru/)
  [![Telegram Bot](https://img.shields.io/badge/Telegram-@etisevolved__app-26A5E4.svg)](https://t.me/etisevolved_app)
  [![PWA](https://img.shields.io/badge/PWA-iOS%20%7C%20Android%20%7C%20ПК-purple.svg)](https://etisevolved.ru/)
  [![Languages](https://img.shields.io/badge/Языки-RU%20%7C%20EN%20%7C%20ES%20%7C%20ZH%20%7C%20AR-orange.svg)](https://etisevolved.ru/)

  *Современный веб-клиент и PWA для личного кабинета студента ПГНИУ без расширений и юзерскриптов: дизайн ЕТИС Reborn, возможности ETIS-mobile, 5 языков с ИИ-переводом, Telegram-бот, MCP-сервер для ИИ-агентов, встроенный ридер документов, автопродление сессии и E2EE-синхронизация.*

  [**🌐 Открыть веб-приложение**](https://etisevolved.ru/) • [**🤖 Telegram-бот**](https://t.me/etisevolved_app) • [**🐛 Сообщить об ошибке**](https://github.com/defl-orator/etis-evolved/issues)

  <br>
  <img src="apps/web/public/img/schedule-pc-light-new.webp" alt="Preview PC Light" width="760">
</div>

---

## ✨ Возможности

- **Работает без расширений (PWA):** открывается в любом браузере и устанавливается как приложение на iOS, Android, macOS и Windows — с оффлайн-кэшем и автоматическим обновлением Service Worker.
- **Оставаться в системе (автопродление сессии):** опциональное фоновое переподключение к ЕТИС без повторного ввода пароля — данные хранятся только в зашифрованной (`AES-GCM-256`) `HttpOnly`-куке браузера и управляются в **Настройки → Общие → Оставаться в системе**.
- **Внешние сервисы (Telegram-бот + MCP) по единому токену:**
  - **Telegram-бот ([@etisevolved_app](https://t.me/etisevolved_app)):** расписание по неделям, оценки (семестр, сессии, рейтинг), объявления и сообщения, консультации (из ЕТИС и DOCX-файлов), мгновенные уведомления об изменениях, утренние/вечерние сводки (с опцией «без выходных») и напоминания о парах.
  - **Удалённый MCP-сервер (`/mcp`):** Streamable HTTP MCP для Claude, Cursor и других ИИ-агентов — расписание, проверка изменений оценок/пар/объявлений (`check_updates`), учебный план и заказ справок по личному Bearer-токену из раздела **Настройки → Внешние сервисы**.
- **Мультиязычность и ИИ-перевод (5 языков):** русский, английский, испанский, китайский и арабский (включая RTL). Динамический контент ЕТИС переводится через **Cloudflare Workers AI** с кэшированием на Cloudflare Edge (без траты KV-записей), транслитерацией ФИО преподавателей и опцией показа оригинала в скобках.
- **Дизайн и темы:** светлая, тёмная и OLED (`night`) темы, автопереключение по системе или расписанию, палитра из 60 акцентных цветов, 1/2/3-цветные градиенты и эффект стекла.
- **Умное расписание:** интеграция `.ics` календарей (iCloud / Google / Яндекс), импорт консультаций из DOCX, свои пары, затемнение прошедших занятий, светофор и таймер пары/окон, недельная сводка, расписание звонков и экспорт в PNG.
- **Дневник и уведомления:** задания по неделям и дням, дедлайны с обратным отсчётом, напоминания (синхронизируются с Telegram-ботом), быстрые заметки к парам и центр уведомлений.
- **Аналитика, документы и все разделы ЕТИС:** оценки за семестр (с историей изменений баллов и удобным расположением колонки оценок), оценки за сессии, графики GPA, рейтинг, диплом, встроенный ридер PDF/DOCX/изображений, учебный план, объявления и сообщения с ответами, библиотека, преподаватели, справки, физкультура, приказы, договоры, анкетирование и опросы.
- **Поиск расписания ПГНИУ:** глобальный поиск (`Cmd/Ctrl + K`), живой справочник преподавателей, групп и аудиторий ПГНИУ, а также гостевой просмотр расписания без входа (`/app/guest`).
- **Синхронизация (E2EE):** сквозное клиентское шифрование (`PBKDF2 + AES-GCM-256`) заметок, дневника, пар, консультаций и настроек с полной совместимостью с ЕТИС Reborn.

<div align="center">
  <img src="apps/web/public/img/schedule-pc-dark-new.webp" alt="Schedule PC Dark" width="380">
  <img src="apps/web/public/img/grades-pc-dark-new.webp" alt="Grades PC Dark" width="380">
  <br><br>
  <img src="apps/web/public/img/schedule-mobile-light-new.webp" alt="Schedule Mobile Light" width="220">
  <img src="apps/web/public/img/grades-mobile-dark-new.webp" alt="Grades Mobile Dark" width="220">
</div>

---

## 📱 Установка как приложение (PWA)

1. **iPhone / iPad (Safari):** откройте [etisevolved.ru](https://etisevolved.ru/) → нажмите **Поделиться** → **На экран «Домой»**.
2. **Android (Chrome / Яндекс / Edge):** откройте [etisevolved.ru](https://etisevolved.ru/) → нажмите **Установить приложение** (или меню браузера → **Добавить на главный экран**).
3. **ПК (Chrome / Edge / Safari):** откройте [etisevolved.ru](https://etisevolved.ru/) → нажмите значок установки приложения в адресной строке.

---

## 🛠 Разработка и деплой

Монорепозиторий состоит из трёх пакетов:
- [`packages/etis-core`](packages/etis-core/) — парсеры HTML ЕТИС (`WINDOWS-1251`), дифф-снимки и модели данных.
- [`apps/api`](apps/api/) — BFF-прокси на Hono (Cloudflare Workers + Node.js dev): `HttpOnly`-сессии, автопродление, MCP-сервер, Telegram-бот, Edge-кэш переводов Workers AI и админ-мониторинг лимитов Cloudflare.
- [`apps/web`](apps/web/) — PWA-клиент на React 19, TypeScript, TanStack Query и Vite.

```bash
npm install
npm run dev       # локальный запуск: web (:5173) + api (:8787)
npm run typecheck
node --test apps/api/test/*.test.ts packages/etis-core/test/*.test.ts
npm run deploy    # сборка и деплой на Cloudflare Workers
```

### Секреты Cloudflare Workers (`wrangler secret put`)
- `SESSION_RELOGIN_SECRET` — ключ шифрования `HttpOnly`-куки «Оставаться в системе».
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (и опционально `TG_BIND_SECRET`) — Telegram-бот.
- `ADMIN_KEY_HASH` — SHA-256 админ-ключа для админ-панели.
- `CF_ACCOUNT_ID`, `CF_API_TOKEN` (`Account Analytics: Read`) — живые счётчики лимитов Cloudflare Free Plan в админ-панели.
- `MCP_COOKIE_SECRET` *(опционально)* — дополнительное шифрование `cookieHeader` MCP-токенов в KV.

---

## 🔒 Безопасность и приватность

- Логин и пароль передаются напрямую на официальный сервер `student.psu.ru` и никогда не сохраняются в базах данных.
- Активная сессия ЕТИС и (при включении «Оставаться в системе») зашифрованный `AES-GCM-256` токен автопродления хранятся исключительно в защищённых `HttpOnly; Secure; SameSite=Lax` cookies браузера и удаляются при выходе.
- Облачная синхронизация шифруется на клиенте (`PBKDF2 + AES-GCM-256`) ключом, который известен только пользователю.
- Проксируемые файлы и справки изолированы строгим CSP (`default-src 'none'; sandbox`), а прокси-запросы защищены от SSRF и CSRF.
- Баг-репорт и предложения: [GitHub Issues](https://github.com/defl-orator/etis-evolved/issues)

---

<div align="center">
  <i>Объединяет наработки <a href="https://github.com/defl-orator/etis-reborn">ЕТИС Reborn</a> и <a href="https://github.com/Damego/ETIS-mobile">ETIS-mobile</a>. Создано с 💙 для студентов ПГНИУ.</i>
</div>
