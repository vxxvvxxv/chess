# coach-vault-and-backup Specification

## Purpose

Обеспечивает долговременное локальное хранение истории партий и копилки ошибок игрока в IndexedDB v2, а также безопасный экспорт и импорт всех данных тренера в один JSON-файл для переноса между устройствами.

## Requirements

### Requirement: Backward-compatible IndexedDB v2 schema
Хранилище `chess-games-db` MUST мигрировать с версии 1 до версии 2 без потери сохранённых игр, добавляя объектные хранилища `blunders` (с индексами `nextReviewAt`, `primaryTheme`, `phase`, `eco`, `createdAt`) и `gameStats` (с индексами `timestamp`, `result`, `eco`).

#### Scenario: Existing user upgrades to DB v2
- **WHEN** пользователь с существующими записями в `games` открывает обновлённое приложение
- **THEN** все старые сохранённые партии остаются доступны, а новые хранилища `blunders` и `gameStats` создаются автоматически

### Requirement: Full JSON backup export without secrets
Система SHALL экспортировать единый JSON-снимок (`schema: "chess-king-backup"`, `version: 1`), включающий сохранённые партии, историю результатов `gameStats`, копилку ошибок `blunders`, прогресс обучения (`chess-progress-db`), статистику дебютов и несекретные настройки, и MUST строго исключать любые API-ключи провайдеров ИИ.

#### Scenario: Export excludes API keys
- **WHEN** у пользователя настроены API-ключи Gemini, Claude или OpenAI и он нажимает «Экспорт бэкапа»
- **THEN** сформированный JSON содержит партии, статистику, зевки и настройки без единого API-ключа

### Requirement: Validated JSON backup import with merge and replace modes
Система MUST валидировать загружаемый JSON-файл перед записью и поддерживать режимы `merge` (объединение без потери существующих записей) и `replace` (полная замена данных тренера).

#### Scenario: Import rejects malformed JSON
- **WHEN** пользователь пытается импортировать повреждённый или чужой JSON-файл
- **THEN** импорт отклоняется с понятным сообщением об ошибке, а текущие локальные данные не изменяются
