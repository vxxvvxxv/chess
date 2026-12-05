# Proposal

## Why

Сейчас приложение хорошо справляется с разбором текущей партии, но не работает как **долгосрочный личный шахматный тренер**:
1. Результаты сыгранных партий (победы, поражения, ничьи, точность, расчётный ELO, точность по стадиям) не сохраняются в единый журнал истории с аналитикой прогресса.
2. Найденные зевки и ошибки игрока исчезают при начале новой партии — нет «копилки ошибок» (Blunder Vault) с интервальным повторением (SRS) и классификацией тактических слабостей.
3. Тренажёр `BlunderReviewMode` смешивает ходы игрока и соперника, запирает доску после одной ошибки, не принимает сильные альтернативные ходы, не даёт проиграть линию наказания/лучший вариант и не позволяет доиграть позицию против Stockfish.
4. Пользователь не может экспортировать всю накопленную историю партий, статистику и прогресс в один JSON-файл для резервного копирования и переноса на другое устройство.
5. Встроенный движок использует устаревший Stockfish 18 WASM, тогда как официально вышел `stockfish@19.0.1` (Stockfish 19 WASM).

## What Changes

- **Обновление движка до Stockfish 19 WASM**: установить `stockfish@19.0.1`, скопировать актуальную `stockfish-19-lite-single.js` + `.wasm` в `public/`, удалить устаревшие файлы Stockfish 18, обновить `src/lib/stockfish.js`, тесты и документацию.
- **IndexedDB v2 (`chess-games-db`)**: обратно-совместимая миграция с добавлением хранилищ `blunders` (копилка ошибок с SRS и кэшем ИИ-разбора) и `gameStats` (журнал результатов партий W/L/D, точности, ELO и стадий).
- **Модули тренера (0 токенов ИИ в базовом цикле)**:
  - `src/lib/srs.js` — алгоритм интервального повторения SM-2 (`1d -> 3d -> 7d -> 14d -> 30d -> mastered`).
  - `src/lib/blunder-classifier.js` — детерминированный классификатор стадии партии (`opening | middlegame | endgame`) и тактического мотива ошибки (`missed_mate`, `allowed_mate`, `hanging_piece`, `fork_allowed`, `missed_fork`, `pin_skewer`, `back_rank`, `opening_mistake`, `endgame_blunder`, `missed_tactic`, `positional_collapse`) с локализованными объяснениями RU/EN.
  - `src/lib/coach-backup.js` — полный экспорт/импорт прогресса в JSON (сохранённые партии, история результатов `gameStats`, копилка зевков `blunders`, прогресс уроков/квизов/задач из `chess-progress-db`, статистика дебютов и несекретные настройки) со строгой фильтрацией API-ключей и режимами `merge` / `replace`.
- **Обогащение анализатора (`src/lib/analyzer.js`) и автосохранение в `App.jsx`**:
  - Сохранять `punishmentLine`, `evalBeforeCp`, `evalAfterCp`, `phase`, `primaryTheme`, `shortReasonRu/En`, `phaseAccuracy` и отдельный список `playerBlunders`.
  - Автоматически записывать результат партии (победа/ничья/поражение) при мате/пате/ничьей/сдаче и обогащать запись результатами полного анализа, одновременно пополняя `blunders` в IndexedDB.
- **Обновление `BlunderReviewMode`**:
  - До 3 попыток с проверкой сильных альтернатив через Stockfish (`cpLoss <= 35`), 2-уровневые подсказки (клетка фигуры → стрелка и ответ), встроенный интерактивный плеер линий («Наказание» vs «Лучший вариант»), кнопка «Доиграть против Stockfish» с возвратом, фиксация SRS и кэширование ИИ-объяснений.
- **Панель «Мой тренер и статистика» (`CoachDashboard`)**:
  - Доступна из `ControlBar` (1 клик) и как главный модуль в `TrainingPanel`.
  - Сводка W/L/D (всего, за белых, за чёрных, винрейт, серии), график динамики расчётного ELO, точность по стадиям, радар слабостей с тренировкой по теме, «Мои ошибки (к повторению)», журнал сыгранных партий с фильтром и загрузкой PGN, а также экспорт/импорт JSON-бэкапа.

## Capabilities

### New Capabilities
- `stockfish-19-engine`: Обновление локального WASM-движка на Stockfish 19 (`stockfish-19-lite-single.js` + `.wasm`).
- `coach-vault-and-backup`: Хранилища IndexedDB v2 (`blunders`, `gameStats`) и безопасный экспорт/импорт всех данных тренера в JSON без утечки API-ключей.
- `blunder-trainer-srs`: Детерминированная классификация ошибок, SM-2 интервальное повторение и улучшенный интерактивный тренажёр зевков с доигрыванием против Stockfish.
- `game-history-analytics`: Автоматическая фиксация исходов партий, аналитика W/L/D, график ELO, радар слабостей и дашборд тренера (`CoachDashboard`).

### Modified Capabilities
- Существующие спецификации в `openspec/specs/` не нарушаются.

## Impact

- **Новые файлы:** `src/lib/srs.js`, `src/lib/blunder-classifier.js`, `src/lib/coach-backup.js`, `src/components/coach-dashboard.jsx`, плюс юнит-тесты ко всем модулям; `public/stockfish-19-lite-single.js` и `.wasm`.
- **Изменяемые файлы:** `package.json`, `package-lock.json`, `src/lib/stockfish.js`, `src/lib/db.js`, `src/lib/progress.js`, `src/lib/analyzer.js`, `src/hooks/use-engine-coach.js`, `src/components/blunder-review-mode.jsx`, `src/components/training-panel.jsx`, `src/components/control-bar.jsx`, `src/components/game-report-dialog.jsx`, `src/lib/i18n.js`, `src/App.jsx`, `docs/ai-usage-catalog.json`, `docs/ai-token-usage.md`.
- **Безопасность:** API-ключи Gemini/Claude/OpenAI никогда не включаются в JSON-экспорт.
