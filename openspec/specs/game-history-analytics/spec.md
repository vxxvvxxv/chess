# game-history-analytics Specification

## Purpose

Обеспечивает автоматический учёт всех сыгранных партий (победы, поражения, ничьи) и наглядную аналитику прогресса в панели личного тренера (`CoachDashboard`).

## Requirements

### Requirement: Automatic game outcome and analysis logging
При завершении партии (мат, пат, ничья или сдача) система MUST автоматически сохранить запись в `gameStats` с исходом для игрока (`win`, `loss`, `draw`), стороной, дебютом и PGN, а после завершения полного анализа — обновить эту же запись точностью, расчётным ELO и точностью по стадиям без создания дубликатов.

#### Scenario: Resign followed by full analysis updates one record
- **WHEN** игрок нажимает «Сдаться», после чего автоматически запускается полный анализ партии
- **THEN** в `gameStats` хранится ровно одна запись для этой партии с результатом `loss` и заполненными `accuracy` и `estimatedElo`

### Requirement: Coach Dashboard with W/L/D stats, ELO trend, weaknesses and history
Панель `CoachDashboard` SHALL отображать сводку W/L/D (всего, за белых и за чёрных), график динамики ELO, точность по стадиям, радар тактических слабостей с запуском тренировки ошибок и фильтруемый список сыгранных партий с загрузкой PGN на доску.

#### Scenario: User filters lost games and loads one for review
- **WHEN** пользователь открывает панель тренера, выбирает фильтр «Поражения» и нажимает «Открыть» на партии
- **THEN** партия загружается на доску для детального просмотра и анализа
