# Tasks

## 1. Обновление движка Stockfish 19 WASM
- [x] 1.1 Установить `stockfish@19.0.1`, скопировать `stockfish-19-lite-single.js` и `stockfish-19-lite-single.wasm` в `public/`, удалить старые `stockfish-18-lite-single.*`.
- [x] 1.2 Обновить `src/lib/stockfish.js`, `src/lib/stockfish.test.js`, `openspec/config.yaml` и `docs/ai-usage-catalog.json` + перегенерировать `docs/ai-token-usage.md`.

## 2. База данных v2, SRS, классификатор и JSON-бэкап
- [x] 2.1 Обновить `src/lib/db.js` до `DB_VERSION = 2` (stores `blunders`, `gameStats` + CRUD и bulk-методы) и написать тесты.
- [x] 2.2 Реализовать `src/lib/srs.js` + `src/lib/srs.test.js`.
- [x] 2.3 Реализовать `src/lib/blunder-classifier.js` + `src/lib/blunder-classifier.test.js`.
- [x] 2.4 Реализовать `src/lib/coach-backup.js` + `src/lib/coach-backup.test.js` (с проверкой отсутствия API-ключей в экспорте).

## 3. Анализатор и автозапись истории партий и ошибок
- [x] 3.1 Обогатить `src/lib/analyzer.js` (`punishmentLine`, `phase`, `primaryTheme`, `shortReasonRu/En`, `phaseAccuracy`, `playerBlunders`, `eco`/`openingName`) и расширить `src/lib/analyzer.test.js`.
- [x] 3.2 Подключить автосохранение `gameStats` (при завершении/сдаче и после полного анализа) и автодобавление `playerBlunders` в `blunders` в `src/App.jsx` и `src/hooks/use-engine-coach.js`.

## 4. Улучшенный тренажёр ошибок и дашборд тренера
- [x] 4.1 Обновить `src/components/blunder-review-mode.jsx` (3 попытки, проверка сильных альтернатив через Stockfish, 2 подсказки, плеер «Наказание / Лучший вариант», кнопка «Доиграть против Stockfish», SRS и кэш ИИ).
- [x] 4.2 Создать `src/components/coach-dashboard.jsx` (W/L/D, график ELO, точность по стадиям, радар слабостей, запуск повторения зевков, журнал партий с загрузкой PGN, экспорт/импорт JSON).
- [x] 4.3 Интегрировать `CoachDashboard` в `ControlBar`, `TrainingPanel`, `GameReportDialog` и `App.jsx` (включая спарринг-баннер «Доиграть против Stockfish»).

## 5. Локализация, архивация OpenSpec и проверка
- [x] 5.1 Добавить все RU и EN ключи в `src/lib/i18n.js` и проверить паритет тестом `i18n.test.js`.
- [x] 5.2 Заархивировать OpenSpec change и синхронизировать `openspec/specs/`.
- [x] 5.3 Прогнать `npx vitest run`, `npm run docs:ai-diagram:check` и `npm run build`.
- [x] 5.4 Поднять локальный стенд и провести живую E2E-проверку в браузере (включая Stockfish 19, W/L/D, Blunder Review, экспорт/импорт JSON).
