<div align="center">
  <img src="apps/web/public/img/logo.png" alt="ETIS EVOLVED Logo" width="100" height="100">

  # ЕТИС EVOLVED
  **ЕТИС уже стал великим**

  [![Version](https://img.shields.io/badge/Версия-1.0.0-blue.svg)](https://etisevolved.ru/)
  [![Website](https://img.shields.io/badge/Сайт-etisevolved.ru-success.svg)](https://etisevolved.ru/)
  [![PWA](https://img.shields.io/badge/PWA-iOS%20%7C%20Android%20%7C%20ПК-purple.svg)](https://etisevolved.ru/)
  [![Languages](https://img.shields.io/badge/Языки-RU%20%7C%20EN%20%7C%20ES%20%7C%20ZH%20%7C%20AR-orange.svg)](https://etisevolved.ru/)

  *Современный веб-клиент и PWA для личного кабинета студента ПГНИУ без расширений и юзерскриптов: дизайн ЕТИС Reborn, возможности ETIS-mobile, 5 языков с ИИ-переводом контента, расписание, дневник, аналитика, удалённый MCP-сервер для ИИ-агентов, оффлайн-режим и E2EE-синхронизация.*

  [**🌐 Открыть веб-приложение**](https://etisevolved.ru/) • [**🐛 Сообщить об ошибке**](https://github.com/defl-orator/etis-evolved/issues)

  <br>
  <img src="apps/web/public/img/schedule-pc-light-new.webp" alt="Preview PC Light" width="760">
</div>

---

## ✨ Возможности

- **Работает без расширений (PWA):** открывается в любом браузере и устанавливается как нативное приложение на iOS, Android, macOS и Windows — с оффлайн-кэшем и Service Worker.
- **Мультиязычность и ИИ-перевод (5 языков):** поддержка **русского, английского, испанского, китайского и арабского** (включая RTL-режим для арабского). Переводится не только интерфейс, но и динамический контент ЕТИС — названия пар, темы контрольных точек, объявления и разделы — через **Cloudflare Workers AI** с кэшированием, аккуратной транслитерацией ФИО преподавателей и настройкой показа оригинального названия в скобках. Язык можно выбрать как в настройках, так и прямо на экране входа.
- **Дизайн и темы:** светлая, тёмная и OLED (`night`) темы, автопереключение по системе или расписанию, палитра из 60 акцентных цветов, 1/2/3-цветные градиенты и эффект стекла.
- **Умное расписание:** интеграция `.ics` календарей (iCloud / Google / Яндекс), импорт консультаций из DOCX, свои пары, затемнение прошедших занятий, светофор и таймер пары/окон, недельная сводка, расписание звонков и экспорт в PNG.
- **Дневник и уведомления:** задания по неделям и дням, дедлайны с обратным отсчётом, напоминания, быстрые заметки к парам, центр уведомлений и всплывающие оповещения.
- **Аналитика и все разделы ЕТИС:** оценки за семестр и сессии, топ предметов, графики GPA, дипломный рейтинг, учебный план, объявления и сообщения (с умными датами и ответами), библиотека, преподаватели, справки, физкультура, приказы, договоры, анкетирование и опросы.
- **Поиск расписания ПГНИУ:** быстрый глобальный поиск (`Cmd/Ctrl + K`), живой справочник преподавателей ПГНИУ и гостевой просмотр расписания без входа.
- **Мобильный интерфейс:** нижний плавающий док, плавные шторки и свайп-жесты по парам, дням и объявлениям.
- **Синхронизация (E2EE):** сквозное шифрование (`AES-GCM-256`) заметок, дневника, пар, консультаций и настроек с полной совместимостью с ЕТИС Reborn.
- **Удалённый MCP-сервер (`/mcp`):** встроенный Streamable HTTP MCP-сервер для Claude, Cursor и других ИИ-агентов — просмотр расписания на сегодня и неделю, проверка изменений оценок/пар/объявлений (`check_updates`), заказ справок и учебный план по личному Bearer-токену из профиля.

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
- [`packages/etis-core`](packages/etis-core/) — парсеры HTML ЕТИС (`WINDOWS-1251`) и модели данных.
- [`apps/api`](apps/api/) — BFF-прокси на Hono (Node.js и Cloudflare Workers) с `HttpOnly`-сессиями и KV-хранилищем.
- [`apps/web`](apps/web/) — PWA-клиент на React 19, TypeScript и Vite.

```bash
npm install
npm run dev       # локальный запуск: web (:5173) + api (:8787)
npm test --workspace=@etis-pwa/core
npm run typecheck
npm run build
npx wrangler deploy   # деплой статики и API на Cloudflare Workers
```

---

## 🔒 Приватность и обратная связь

Логин и пароль передаются напрямую в ЕТИС ПГНИУ для создания временной `HttpOnly`-сессии и нигде на сервере не сохраняются. Облачная синхронизация (если включена) полностью шифруется на устройстве ключом `AES-GCM-256`.

- Баг-репорт и предложения: [GitHub Issues](https://github.com/defl-orator/etis-evolved/issues)

---

<div align="center">
  <i>Объединяет наработки <a href="https://github.com/defl-orator/etis-reborn">ЕТИС Reborn</a> и <a href="https://github.com/Damego/ETIS-mobile">ETIS-mobile</a>. Создано с 💙 для студентов ПГНИУ.</i>
</div>
