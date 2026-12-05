<!-- AUTO-GENERATED FILE: DO NOT EDIT MANUALLY. -->
<!-- Edit `docs/ai-usage-catalog.json` and run `npm run docs:ai-diagram`. -->

# Карта вызовов ИИ и расхода токенов

Единый реестр всех точек в приложении, которые отправляют запросы в Gemini / Claude / OpenAI. Отредактируйте этот файл и выполните `npm run docs:ai-diagram`, чтобы мгновенно перегенерировать Mermaid-диаграмму и таблицу в `docs/ai-token-usage.md`.

## Диаграмма вызовов ИИ

```mermaid
flowchart LR
  subgraph MANUAL["По клику пользователя (Manual)"]
    free_chat["Свободный вопрос в чате ИИ"]
    walkthrough_btn["Варианты ИИ с озвучкой / «Что делать?» / «А если…?»"]
    think_like_gm["Думай как гроссмейстер"]
    explain_move_manual["Разобрать ход / ошибку (кнопка на карточке)"]
    explain_preview_idea["Объяснить идею позиции в превью варианта"]
    threat_ask_learn["Спросить ИИ / Изучить с ИИ (карточка угрозы)"]
    explain_opening["Объяснить дебют с ИИ (уроки дебютов)"]
    blunder_review_ai["Объяснить ошибку с ИИ (разбор зевков)"]
    opening_drill_ai["Объяснить с ИИ (тренировка дебютов)"]
  end

  subgraph AUTO["Автоматически / в фоне (Auto)"]
    auto_blunder_explain["Авторазбор зевков и ошибок в Live-режиме"]
    auto_context_summary["Автосжатие длинного чата (Summary)"]
  end

  SF["Stockfish 18 WASM + chess.js (локально, 0 токенов)"]

  subgraph PROVIDERS["Запросы к LLM API (тратят токены)"]
    chat_api["Chat API (Gemini / Claude / OpenAI)"]
    walkthrough_api["Walkthrough JSON API"]
    gm_api["Think Like a GM JSON API"]
    summary_api["Summary API (сжатие контекста)"]
  end

  free_chat -->|расчёт линий| SF
  free_chat -->|токены| chat_api
  walkthrough_btn -->|расчёт линий| SF
  walkthrough_btn -->|токены| walkthrough_api
  think_like_gm -->|расчёт линий| SF
  think_like_gm -->|токены| gm_api
  explain_move_manual -->|расчёт линий| SF
  explain_move_manual -->|токены| chat_api
  explain_preview_idea -->|расчёт линий| SF
  explain_preview_idea -->|токены| chat_api
  threat_ask_learn -->|токены| chat_api
  explain_opening -->|токены| chat_api
  blunder_review_ai -->|расчёт линий| SF
  blunder_review_ai -->|токены| chat_api
  opening_drill_ai -->|токены| chat_api
  auto_blunder_explain -->|расчёт линий| SF
  auto_blunder_explain -->|токены| chat_api
  auto_context_summary -->|токены| summary_api
  SF -.->|факты и PV| chat_api
  SF -.->|топ-3 линии| walkthrough_api
  SF -.->|топ-3 линии| gm_api

  classDef autoNode fill:#451a03,stroke:#f59e0b,color:#fef3c7
  classDef localNode fill:#082f49,stroke:#38bdf8,color:#e0f2fe
  classDef apiNode fill:#1e1b4b,stroke:#818cf8,color:#e0e7ff
  class auto_blunder_explain,auto_context_summary autoNode
  class SF localNode
  class chat_api,walkthrough_api,gm_api,summary_api apiNode
```

## Подробная таблица расхода токенов

| Событие / функция | Режим | Stockfish до ИИ | API-эндпоинт | Расход | Как контролировать / отключить | Где в коде |
| --- | --- | --- | --- | --- | --- | --- |
| **Свободный вопрос в чате ИИ** | 👆 Вручную | Да | Chat API (Gemini / Claude / OpenAI) | 🟡 Средний (1 запрос (+ до 8 шагов при board tools)) | Отправляется только по нажатию Enter / Отправить | [`src/hooks/use-ai-chat.js`](../src/hooks/use-ai-chat.js) (`handleSendMessage -> dispatchToProvider`) |
| **Варианты ИИ с озвучкой / «Что делать?» / «А если…?»** | 👆 Вручную | Да | Walkthrough JSON API | 🟡 Средний (1 JSON-запрос) | Отправляется по кнопке или вопросу помощи; без API-ключа работает локальный Stockfish-фолбэк | [`src/hooks/use-ai-chat.js`](../src/hooks/use-ai-chat.js) (`handleRequestWalkthrough`) |
| **Думай как гроссмейстер** | 👆 Вручную | Да | Think Like a GM JSON API | 🟡 Средний (1 JSON-запрос) | Только по клику; без API-ключа строится локальный разбор от Stockfish | [`src/hooks/use-engine-coach.js`](../src/hooks/use-engine-coach.js) (`handleThinkLikeGM`) |
| **Разобрать ход / ошибку (кнопка на карточке)** | 👆 Вручную | Да | Chat API (Gemini / Claude / OpenAI) | 🟡 Средний (1 запрос) | Только по клику на кнопку карточки | [`src/hooks/use-ai-chat.js`](../src/hooks/use-ai-chat.js) (`handleExplainMoveError (auto: false)`) |
| **Объяснить идею позиции в превью варианта** | 👆 Вручную | Да | Chat API (Gemini / Claude / OpenAI) | 🟡 Средний (1 запрос) | Отправляется только по клику на кнопку «Идея» в панели превью | [`src/hooks/use-ai-chat.js`](../src/hooks/use-ai-chat.js) (`handleExplainPreviewPosition`) |
| **Спросить ИИ / Изучить с ИИ (карточка угрозы)** | 👆 Вручную | Нет | Chat API (Gemini / Claude / OpenAI) | 🟢 Низкий (1 запрос) | Только по клику на кнопку карточки угрозы | [`src/hooks/use-ai-chat.js`](../src/hooks/use-ai-chat.js) (`handleAskAI / handleLearnWithAI`) |
| **Объяснить дебют с ИИ (уроки дебютов)** | 👆 Вручную | Нет | Chat API (Gemini / Claude / OpenAI) | 🟢 Низкий (1 запрос) | Только по клику в панели урока | [`src/hooks/use-ai-chat.js`](../src/hooks/use-ai-chat.js) (`handleExplainOpening`) |
| **Объяснить ошибку с ИИ (разбор зевков)** | 👆 Вручную | Да | Chat API (Gemini / Claude / OpenAI) | 🟢 Низкий (1 одиночный запрос (без истории чата)) | Только по клику «Объяснить ошибку с ИИ и озвучкой» | [`src/components/blunder-review-mode.jsx`](../src/components/blunder-review-mode.jsx) (`askActiveCoachOnce`) |
| **Объяснить с ИИ (тренировка дебютов)** | 👆 Вручную | Нет | Chat API (Gemini / Claude / OpenAI) | 🟢 Низкий (1 одиночный запрос (без истории чата)) | Только по клику в оверлее дебютного тренажёра | [`src/components/opening-drill-mode.jsx`](../src/components/opening-drill-mode.jsx) (`askActiveCoachOnce`) |
| **Авторазбор зевков и ошибок в Live-режиме** | ⚡ Авто | Да | Chat API (Gemini / Claude / OpenAI) | 🔴 Повышенный (авто) (1 запрос на каждый зевок/ошибку) | Настройки (шестерёнка) -> выключить «Автоматически разбирать зевки и ошибки в Live-режиме» | [`src/hooks/use-engine-coach.js`](../src/hooks/use-engine-coach.js) (`engineLiveAnalyzePlayerMove -> handleExplainMoveError (auto: true)`) |
| **Автосжатие длинного чата (Summary)** | ⚡ Авто | Нет | Summary API (сжатие контекста) | 🟢 Низкий (+1 вспомогательный запрос (~220-260 токенов ответа)) | Нажмите «Очистить чат» (корзина), чтобы сбросить длинную историю | [`src/hooks/use-ai-chat.js`](../src/hooks/use-ai-chat.js) (`compactConversation -> summarizeForContext`) |

## Что работает локально (0 токенов ИИ)

| Функция | Чем выполняется | Токены ИИ |
| --- | --- | --- |
| Live-анализ ходов, автоанализ, Лучший ход, Подсказка, Отчёт партии, кнопка «+4» в превью, тренажёр ошибок (SRS) | Stockfish 19 WASM (в браузере) | **0 токенов** |
| База мастеров и партий Lichess (Opening Explorer) | Открытый REST API explorer.lichess.ovh (0 токенов ИИ) | **0 токенов** |
| Детектор угроз, вилок, связок, линии нападений и подсветка клеток | chess.js + intelligence.js + board-attack-visuals.js | **0 токенов** |
| Озвучка тренера (TTS) с расшифровкой шахматной нотации | Локальный Piper (ONNX) / Edge Neural / голос браузера | **0 токенов** |
| 48 уроков дебютов, 44 квиза, 21 эндшпиль и автосохранение чата | Статические JSON + IndexedDB (локально) | **0 токенов** |

## Как обновить диаграмму при добавлении новой ИИ-функции

1. Добавьте или отредактируйте запись в [`docs/ai-usage-catalog.json`](./ai-usage-catalog.json).
2. Запустите перегенерацию:

```bash
npm run docs:ai-diagram
```

Скрипт проверит, что все указанные файлы в `src/` существуют, и автоматически обновит Mermaid-диаграмму и таблицу в этом документе. Тест `src/lib/ai-usage-docs.test.js` следит, чтобы документация не расходилась с каталогом.
