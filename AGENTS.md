# AGENTS.md — Chess King: правила, архитектура и план развития

> Руководство для ИИ-агентов и разработчиков, работающих в этом репозитории.  
> Проект: **Chess King** — браузерный шахматный тренер (**React 19 + Vite 7 + Tailwind CSS v4 + Radix UI + chess.js + react-chessboard v5 + Stockfish 19 WASM**).

Общаться с пользователем на **русском языке** (если пользователь не пишет на другом). Интерфейс приложения — строго двуязычный (**RU / EN**).

---

## 1. Архитектурный принцип: Local-First (0 Backend)

- Приложение должно полноценно работать **полностью в браузере** и на статическом хостинге (**GitHub Pages**, `base: '/chess/'`), без обязательного сервера.
- Вычисления движка — только локально в Web Worker (**Stockfish 19 WASM**, `public/stockfish-19-lite-single.{js,wasm}`).
- Хранилище данных — **IndexedDB v2** (`src/lib/db.js`: `games`, `gameStats`, `blunders`; `src/lib/progress.js`: `progress`) + `localStorage` для настроек.
- Перенос данных между устройствами — через портативный JSON-бэкап (`src/lib/coach-backup.js`, режимы `merge` / `replace`).
- Локальный dev-middleware (`vite-local-api-plugin.js`: Piper/Edge TTS и CORS-прокси для Claude API) считается **опциональным улучшением для `pnpm dev`** — его отсутствие на GitHub Pages не должно ломать UI.

---

## 2. Команды и стек

Менеджер пакетов — **`pnpm` (v12)** (`pnpm-lock.yaml` + `pnpm-workspace.yaml`). Не добавлять и не коммитить `package-lock.json`.

| Задача | Команда |
|---|---|
| Установка зависимостей | `pnpm install --frozen-lockfile` |
| Dev-сервер | `pnpm dev` |
| Продакшен-сборка (`/chess/`) | `pnpm build` |
| Прогон всех юнит-тестов | `pnpm exec vitest run` (или `./node_modules/.bin/vitest run`) |
| Один тест-файл | `pnpm exec vitest run src/lib/<name>.test.js` |
| Проверка/генерация диаграммы вызовов ИИ | `pnpm run docs:ai-diagram:check` / `pnpm run docs:ai-diagram` |
| Пересборка FEN-индекса уроков/задач | `node scripts/build-catalog-fens.mjs` (обязательно после правки `public/tutorial*/` или `public/quiz*/`) |
| Скачать локальную модель Piper TTS | `pnpm run tts:model` |

> **Примечание по ESLint:** `eslint-plugin-sonarjs` на части окружений может падать с внутренней ошибкой — в качестве обязательного гейта всегда опираться на `vitest run` и `vite build`.

---

## 3. Обязательные правила и инварианты

### 3.1 Локализация (i18n)
- Весь пользовательский текст — **только через `t()`** из `src/lib/i18n.js`.
- Любой новый ключ добавляется **сразу в оба словаря `ru` и `en`** (тест `src/lib/i18n.test.js` строго проверяет 100% паритет ключей).
- Перед добавлением ключа проверь `grep -n '"<key>"' src/lib/i18n.js`, чтобы не создать скрытый дубликат.

### 3.2 Темы оформления и контрастность (WCAG AA/AAA)
- В приложении работают **3 режима яркости** (`system` / `light` / `dark`) и **10 стилей оформления** (`src/lib/design-themes.js` + `html[data-design-theme="<id>"]` в `src/index.css`).
- **Запрещено** хардкодить тёмные цвета (`bg-zinc-900`, `text-white`, `border-white/10`, `bg-black/40`) без светлого варианта — используй семантические токены (`bg-background`, `bg-card`, `bg-popover`, `bg-secondary`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`, `text-primary-foreground`) или явную пару `light` + `dark:`.
- Цвета клеток на **любой** доске `<Chessboard>` должны браться из `boardTheme` / CSS-переменных `var(--board-light)` и `var(--board-dark)`, а не из зашитых hex-значений.
- При добавлении/правке темы проверяй анти-FOUC скрипт в `index.html` и тесты `design-themes.test.js` + `use-dark-mode.test.js`.

### 3.3 Пути, статика и GitHub Pages
- Все ссылки на файлы из `public/` (WASM-воркеры, JSON уроков/задач и т.п.) строить **только через `withBaseUrl()`** из `src/lib/base-url.js`, чтобы работало и на `/` (dev), и на `/chess/` (GitHub Pages).
- Деплой идёт через `.github/workflows/deploy.yml` (`pnpm` + Node 22 + `environment: github-pages`).

### 3.4 Код, нотация и тесты
- Номера ходов форматировать через `src/lib/move-notation.js` (`prefixForMove`, `numberMoves`), в уроках — через `lessonStepLabel` (`src/lib/opening-lesson.js`).
- Бизнес-логику без привязки к React (классификация зевков, SRS SM-2, аналитика, парсеры, навигация по вариантам) выносить в чистые функции в `src/lib/` с тестами рядом (`*.test.js`).
- В тестах с `happy-dom` на Node 25+ стабай `localStorage` в `beforeEach` (встроенный Node stub без `--localstorage-file` может перекрывать `happy-dom`).
- При добавлении или изменении LLM-вызовов обнови `docs/ai-usage-catalog.json` и запусти `pnpm run docs:ai-diagram` (проверяется `src/lib/ai-usage-docs.test.js`).

### 3.5 Stockfish и внешние API
- Все запросы к Stockfish сериализованы через очередь внутри `src/lib/stockfish.js` — не запускай параллельные UCI-поиски в одном экземпляре воркера.
- `explorer.lichess.ovh` требует личный Bearer-токен (`401 Authorization Required` без него): всегда сохраняй graceful-обработку `401` с предложением ввести токен в UI.

### 3.6 Безопасность и приватность
- **Никогда** не включай API-ключи, токены (Gemini, OpenAI, Claude, Lichess) или пароли в JSON-бэкап (`coach-backup.js` использует `stripSecrets` — сохраняй этот инвариант).
- **Никогда** не коммить `.env`, `.claude/launch.json` и временные файлы. Всегда добавляй файлы в `git add` явно, не через `git add -A`.

### 3.7 Экраны обучения (уроки, задачи, разбор зевков)
Эталон — `src/components/training-opening-tutorial-panel.jsx` и `src/components/blunder-review-mode.jsx`:
1. Порядок сверху вниз: шапка → полоса ходов → разбор прошлых ходов → карточка «Сейчас».
2. До хода — задание (`instruction`); после хода — объяснение (`coaching`) и стрелки. Не раскрывать ответ до хода.
3. Подсказки ступенчатые: текст → подсветка фигуры → раскрытие лучшего хода.
4. Навигация по прошлым ходам не меняет прогресс и блокирует доску (`isReviewing`).
5. В режиме уроков скрывать элементы обычной партии («Играть за», eval bar).
6. Проверять адаптивность на десктопе и мобильной ширине (`375px`).

### 3.8 Git и процесс работы
- Формат коммитов: `type(scope): concise English summary` (`feat`, `fix`, `docs`, `chore`, `refactor`, `test`).
- Перед правкой проверять `git status` — не откатывать чужие незакоммиченные изменения.
- Для крупных фич оформлять спецификацию и задачи через OpenSpec (`openspec/`).
- Перед финальным коммитом обязательно прогонять `vitest run` и `vite build`.

---

## 4. Что нужно добавить дальше (Приоритетный бэклог)

Полный разбор, прототипы и сравнение архитектуры лежат в [docs/reports/theme_features_and_backend_architecture_report.html](docs/reports/theme_features_and_backend_architecture_report.html).

### P0 — Быстрые победы (Quick Wins, 0 Backend)
- [ ] **Stockfish 19 WDL Probability Bar (`UCI_ShowWDL`)**
  - Включить `setoption name UCI_ShowWDL value true` и парсинг `wdl <w> <d> <l>` в `src/lib/stockfish.js`.
  - Показать компактную полосу вероятностей **Победа / Ничья / Поражение (%)** рядом с Eval Bar и в панели анализа.
- [ ] **Focus / Zen Mode (клавиша `Z` + кнопка в `ControlBar`)**
  - Одним кликом скрывать Eval Bar, оценку и лишние панели во время партии, оставляя фокус только на доске и часах.
- [ ] **Quick AI Prompt Chips в `chat-panel.jsx`**
  - Готовые чипы над полем ввода: «Почему это зевок?», «План за белых/чёрных», «Главная угроза соперника», «Сравнить альтернативы».
- [ ] **Усиленная карточка MultiPV-3**
  - Отображение топ-3 линий с глубиной (`depth`) и скоростью (`nodes/s`), клик по любой линии открывает её интерактивный предпросмотр на доске.
- [ ] **Фикс вёрстки шапки левой панели (`MoveHistorySidebar`, `220px`)**
  - Поправить переполнение кнопок `Перевернуть`, `Отменить` и иконки `Скопировать PGN` (на `1298px` иконка PGN и край «Отменить» сейчас слегка подрезаются).

### P1 — Прокачка Coach Dashboard (0 Backend, данные уже есть в IndexedDB)
- [ ] **5-осевой SVG Weakness Radar**
  - Заменить/дополнить горизонтальные полоски слабостей на радар по 5 осям (Тактика, Дебют, Эндшпиль, Защита, Контроль времени) с переключением периода.
- [ ] **Activity Heatmap (16 недель) + Daily Goal XP Ring + Стрик**
  - Построить календарь активности в стиле GitHub/Lichess на основе `timestamp` / `updatedAt` из `gameStats` и `blunders`, плюс дневную цель (например, 5 решённых зевков или 1 разобранная партия).
- [ ] **Анализ по фазам партии и цейтноту (`< 90с`)**
  - Colorblind-safe метки фаз (`■ Дебют`, `▲ Миттельшпиль`, `● Эндшпиль`), средний ACPL по фазам и статистика зевков при малом времени на часах.
- [ ] **Карточка «План тренера на сегодня» (Daily 3-Step Checklist)**
  - Персональный чеклист из 3 шагов: (1) закрыть просроченные SRS-зевки, (2) сыграть тренировочную партию или спарринг, (3) повторить слабое дебютное ответвление.

### P2 — Импорт, скорость и кастомизация (0 Backend)
- [ ] **Импорт последних 10–20 партий с Lichess и Chess.com по никнейму**
  - Загрузка PGN напрямую из браузера через публичные REST API (`lichess.org/api/games/user/...`, `api.chess.com/pub/player/.../games/...`), батч-анализ Stockfish 19 WASM с прогресс-баром и автоматическое добавление зевков в Blunder Vault.
- [ ] **Command Palette (`Ctrl+K` / `Cmd+K`)**
  - Быстрый поиск и запуск: переключение всех 10 дизайн-тем и Light/Dark/System, загрузка FEN/PGN, переключение Focus Mode, переход к Coach Dashboard и режимам обучения.
- [ ] **Независимый выбор доски, фигур и звукового пака**
  - Позволить комбинировать любую UI-тему с произвольной палитрой доски, стилем фигур и набором звуков отдельно.

### P3 — Опциональный Sync / Backend (только когда понадобится)
- **Этап 2 (без своего сервера):** авто-синхронизация JSON-бэкапа (`coach-backup.js`) через **GitHub Gist / Google Drive / WebDAV** или self-hosted 1-бинарник **PocketBase** для синхронизации между ПК и телефоном.
- **Этап 3 (только при публичном SaaS):** лёгкий **Go Backend** + SQLite/Postgres + серверный прокси для ключей ИИ + Lichess OAuth2.

---

## 5. Полезные ссылки внутри репозитория

- [README.md](README.md) — обзор проекта, запуск и деплой на GitHub Pages
- [docs/README.md](docs/README.md) — оглавление всех отчётов и документации
- [docs/ai-token-usage.md](docs/ai-token-usage.md) — карта вызовов ИИ и расхода токенов
- [docs/reports/theme_features_and_backend_architecture_report.html](docs/reports/theme_features_and_backend_architecture_report.html) — подробный отчёт по фичам и архитектуре
- [docs/reports/theme_audit_and_design_alternatives_hub.html](docs/reports/theme_audit_and_design_alternatives_hub.html) — аудит светлой темы и 9 дизайн-концептов
