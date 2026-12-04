# Tasks

## 1. Stockfish Grounding и валидация структурированного разбора

- [x] 1.1 Вынести из `src/lib/intelligence.js` (или экспортировать) чистые тактические хелперы (`detectFork`, `detectPinsAndSkewers`) без изменения существующего поведения и убедиться, что текущие тесты `npx vitest run` зелёные
- [x] 1.2 Создать `src/lib/coach-grounding.js`: реализовать `extractPositionFacts(fen, stockfishLines)` (конвертация MultiPV в пронумерованный SAN + взятия, шахи, атаки, вилки, связки через `chess.js`) и `normalizeWalkthroughPayload(raw, { fen, stockfishLines })` со строгой проверкой легальности ходов/координат и резервным fallback; покрыть тестами в `src/lib/coach-grounding.test.js` и проверить через `npx vitest run src/lib/coach-grounding.test.js`

## 2. Детерминированные линии нападений и подсветка доски

- [x] 2.1 Создать `src/lib/board-attack-visuals.js` с функцией `computeStepVisuals({ startFen, moves, ply, focusSquares, extraArrows, showAttacks, kind })`: расчёт стрелки хода, красных стрелок нападений походившей фигуры (`chess.js`), вилок/связок, давления на `focusSquares` через `game.attackers()`, цветовой дифференциации, дедупликации и лимита до 4 автострелок; покрыть тестами (атака, вилка, связка, давление на `f7`, дедупликация, невалидные данные) в `src/lib/board-attack-visuals.test.js` и проверить через `npx vitest run src/lib/board-attack-visuals.test.js`
- [x] 2.2 Убедиться, что `src/lib/variation-preview.js` и `src/components/board-panel.jsx` корректно отображают `overlayArrows` и `overlaySquares` на любом выбранном шаге `ply` (не только на последнем шаге линии, если `overlayArrows` переданы для текущего кадра); обновить `src/lib/variation-preview.test.js` и проверить через `npx vitest run src/lib/variation-preview.test.js`

## 3. Единый Step-Player и починка TTS для Piper, Edge и Browser

- [x] 3.1 Доработать `src/lib/tts.js`:
  - исправить `playPiperSegments`, чтобы `cues` с `fraction === 0` срабатывали сразу в `onFirstAudio`, а не после окончания чтения потока;
  - добавить сегментное воспроизведение с `cues` для `edge` и `browser`, чтобы подсветка доски при озвучке обычных текстовых сообщений работала на всех 3 движках;
  - экспортировать хелперы одиночного сегмента и хук регистрации активного плеера для взаимной отмены при `stopSpeaking()`;
  - добавить/обновить тесты в `src/lib/tts-speak.test.js` (покрыть Piper, Edge и Browser с `cues`) и проверить через `npx vitest run src/lib/tts-speak.test.js`
- [x] 3.2 Создать `src/lib/walkthrough-player.js` с управлением `play`, `pause`, `resume`, `stop`, `jumpTo`, синхронным вызовом `onStepChange(index, step)` перед озвучкой каждого шага, фоновым prefetch шага `i + 1` с отменой через `AbortController` и поддержкой всех трёх TTS-движков; покрыть тестами в `src/lib/walkthrough-player.test.js` и проверить через `npx vitest run src/lib/walkthrough-player.test.js`

## 4. Интеграция ИИ-провайдеров и хука чата

- [x] 4.1 Добавить функцию запроса структурированного разбора (`getGeminiWalkthrough`, `getClaudeWalkthrough`, `getOpenAiWalkthrough`) в `src/lib/google-ai.js`, `src/lib/claude-ai.js` и `src/lib/ai.js` с нативным JSON-выводом (`responseSchema` для Gemini, `tool_use` для Claude, `json_object` для OpenAI); добавить юнит-тесты парсинга/запросов в `src/lib/claude-ai.test.js` и проверить через `npx vitest run src/lib/claude-ai.test.js`
- [x] 4.2 Обновить `src/hooks/use-ai-chat.js`:
  - добавить `handleRequestWalkthrough()` с получением линий Stockfish (переиспользование кэша `autoAnalysis` или `sf.analyze(fen, 13, 3)`), вызовом `extractPositionFacts`, получением и нормализацией ответа ИИ, сохранением сообщения `type: "ai-walkthrough"` и автозапуском пошаговой озвучки при включённом `autoSpeak`;
  - подмешивать краткую сводку лучших линий Stockfish в `buildPositionAwarePrompt` для обычных текстовых вопросов в чате ИИ;
  - проверить сборку и тесты через `npx vitest run`

## 5. UI-карточка пошагового разбора и подключение в App

- [x] 5.1 Создать `src/components/walkthrough-card.jsx`: вкладки вариантов с оценкой Stockfish, список шагов с реальными номерами ходов, подсветкой активного шага, кнопками плеера (`Озвучить / Пауза / Стоп / Назад / Вперёд`), переключателем «Линии нападений» и кликом по шагу (синхронный прыжок доски и голоса); добавить все RU/EN строки в `src/lib/i18n.js` и проверить `npx vitest run src/lib/i18n.test.js`
- [x] 5.2 Подключить `WalkthroughCard`, кнопку запуска «Варианты ИИ» и передачу актуального кэша `autoAnalysis` в `src/components/chat-panel.jsx` и `src/App.jsx`, не нарушая сохранение/восстановление сообщений в IndexedDB (`src/lib/db.js`)

## 6. Финальная сквозная верификация

- [x] 6.1 Прогнать полный набор проверок: `npx vitest run`, `npx eslint --quiet src server vite-local-api-plugin.js vite.config.js` и `npm run build` — убедиться в отсутствии ошибок (vitest 669/669, vite build OK; eslint в текущем pnpm `node_modules` падает на внешнем баге `eslint-plugin-sonarjs@3.0.7`)
- [x] 6.2 Проверить вручную в `npm run dev` на реальной позиции: запрос «Варианты ИИ» возвращает 2–3 легальных варианта от Stockfish, озвучка работает на Edge (Дмитрий) и Piper с одновременным показом ходов, стрелок нападений и подсветкой клеток, клик по шагу во время речи синхронно переключает доску и голос, а перезагрузка страницы восстанавливает карточку из IndexedDB

## Workflow follow-up

- После завершения реализации и ручной проверки заархивировать change командой `openspec archive synced-ai-walkthrough`.
