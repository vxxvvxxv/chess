# stockfish-19-engine Specification

## Purpose

Обеспечивает использование актуального локального движка Stockfish 19 WASM (lite single-threaded) для игры, оценки позиции, пост-игрового анализа и проверки альтернативных ходов в тренажёре ошибок.

## Requirements

### Requirement: Stockfish 19 lite single-threaded WASM worker
Система MUST загружать однопоточный WASM-воркер Stockfish 19 (`stockfish-19-lite-single.js` и `stockfish-19-lite-single.wasm`) из `public/` с учётом `withBaseUrl`, не требуя заголовков `COOP`/`COEP`.

#### Scenario: Engine initializes in browser without COOP/COEP
- **WHEN** приложение инициализирует `StockfishEngine` в обычном браузере
- **THEN** воркер загружает `stockfish-19-lite-single.js`, завершает UCI-рукопожатие (`uciok` -> `readyok`) и отвечает на команды `getMove` и `analyze`
