# Design

## Architecture Overview

Вся система личного шахматного тренера работает локально (**0 токенов ИИ** в базовом цикле) поверх Stockfish 19 WASM, `chess.js` и IndexedDB:

1. **Stockfish 19 WASM (`src/lib/stockfish.js`)**
   - Пакет `stockfish@19.0.1` предоставляет облегчённый однопоточный WASM-билд (`stockfish-19-lite-single.js` + `stockfish-19-lite-single.wasm`), который не требует заголовков `COOP`/`COEP` и работает во всех современных браузерах и на GitHub Pages.
   - `StockfishEngine` загружает `withBaseUrl("stockfish-19-lite-single.js")` и сохраняет сериализованную очередь UCI-команд и опцию `clearHash` (`ucinewgame`).

2. **IndexedDB v2 (`src/lib/db.js`)**
   - База `chess-games-db` обновляется с `DB_VERSION = 1` до `DB_VERSION = 2`.
   - Существующее хранилище `games` остаётся полностью нетронутым.
   - Добавляется хранилище `blunders` (`keyPath: "id"`, дедупликация по стабильному ключу `normalizeFenBoardTurn(preFen) + "|" + san`, индексы: `nextReviewAt`, `primaryTheme`, `phase`, `eco`, `createdAt`).
   - Добавляется хранилище `gameStats` (`keyPath: "id"`, индексы: `timestamp`, `result`, `eco`). Каждая новая/загруженная партия получает стабильный `currentGameIdRef`, чтобы при окончании партии и последующем полном анализе обновлялась одна и та же запись без дубликатов.

3. **Детерминированный классификатор ошибок (`src/lib/blunder-classifier.js`)**
   - `detectGamePhase(preFen, moveNum)` определяет стадию: `opening` (ходы `<= 12` при наличии тяжёлых фигур), `endgame` (без ферзей или сумма немалых фигур `<= 14` очков), иначе `middlegame`.
   - `classifyBlunderTheme(...)` анализирует `preFen`, `postFen`, `san`, `bestSan`, `punishmentLine`, `evalBeforeCp`, `evalAfterCp`, `isMateBefore`, `isMateAfter`, используя `chess.js` + детекторы `detectFork` и `detectPinsAndSkewers` из `intelligence.js`:
     - приоритет: `allowed_mate` → `missed_mate` → `back_rank` → `fork_allowed` → `missed_fork` → `hanging_piece` → `pin_skewer` → `opening_mistake` / `endgame_blunder` → `missed_tactic` → `positional_collapse`.
   - Возвращает `{ primaryTheme, tags, phase, shortReasonRu, shortReasonEn }` за 0 токенов ИИ.

4. **Интервальное повторение SM-2 (`src/lib/srs.js`)**
   - Поля карточки: `{ reps, intervalDays, ease, nextReviewAt, lastReviewedAt, lapses, status }`.
   - Качество ответа `q ∈ [1..5]`:
     - `5` — решено с 1-й попытки без подсказок;
     - `4` — решено со 2-й попытки или принята сильная альтернатива;
     - `3` — решено с 3-й попытки или с подсказкой 1-го уровня;
     - `1` — промах / показан ответ.
   - При `q < 3`: `reps = 0`, `lapses += 1`, `intervalDays = 1`, `status = "learning"`.
   - При `q >= 3`: последовательность интервалов `1 -> 3 -> 7 -> 14 -> round(interval * ease)`; при `intervalDays >= 30 && reps >= 4` статус становится `"mastered"`.

5. **Полный JSON-бэкап (`src/lib/coach-backup.js`)**
   - Формат `{ schema: "chess-king-backup", version: 1, exportedAt, appVersion, data: { games, gameStats, blunders, progress, openingStats, preferences } }`.
   - `preferences` включает только безопасные поля: `elo`, `language`, `coachLanguage`, `showEngineArrows`, `autoAnalysis`, `autoExplainBlunders`, `tts` (строго без `chess-coach-api-key`, `chess-google-api-key`, `chess-claude-api-key`).
   - `validateCoachBackup(payload)` проверяет структуру, типы и лимиты перед записью.
   - `importCoachBackup(payload, { mode })`:
     - `"merge"` (по умолчанию) объединяет записи по `id` (более свежие `updatedAt` / `timestamp` выигрывают, а `openingStats` суммируются или обновляются без дублирования), не стирая локальные данные.
     - `"replace"` очищает соответствующие хранилища и загружает снимок из бэкапа.

6. **Улучшенный `BlunderReviewMode` + спарринг с Stockfish**
   - Поддерживает 3 попытки. Если ход отличается от `bestSan`, но Stockfish (depth 10) оценивает потерю относительно лучшего хода `<= 35 cp`, ход принимается как «Отличная альтернатива!».
   - 2 уровня подсказки: 1) подсветка клетки фигуры `bestFrom`; 2) показ стрелки и ответа.
   - Встроенный мини-плеер линий после ответа (или по кнопке «Наказание»): вкладки **🔴 Наказание** (`postFen` + `punishmentLine`) и **🟢 Лучший вариант** (`preFen` + `bestLine`) с кнопками `←` / `→` прямо на доске тренажёра.
   - Кнопка **«⚔️ Доиграть против Stockfish»** загружает `preFen` на основную доску против движка и показывает компактный баннер спарринга, сохраняя предыдущий контекст.
   - Кэширует `aiExplanation` по `blunder.id` в IndexedDB, чтобы повторный просмотр объяснения стоил 0 токенов.

7. **Дашборд «Мой тренер и статистика» (`src/components/coach-dashboard.jsx`)**
   - Работает и как модальный оверлей (по кнопке «Тренер» в `ControlBar`), и как встроенный модуль в `TrainingPanel`.
   - Показывает:
     - Карточки W/L/D (всего + за белых + за чёрных), винрейт, текущую серию побед, среднюю точность и средний расчётный ELO.
     - SVG-график динамики расчётного ELO по последним партиям.
     - Точность по стадиям (Дебют / Миттельшпиль / Эндшпиль).
     - Радар слабостей по тактическим темам из `blunders` с кнопкой «Тренировать» для каждой темы и общей кнопкой «Повторить ошибки (N к повторению)».
     - Фильтруемый журнал партий (`Все / Победы / Ничьи / Поражения`) с загрузкой PGN на доску и удалением записи.
     - Секцию экспорта и импорта JSON-бэкапа с выбором режима (Объединить / Заменить).
