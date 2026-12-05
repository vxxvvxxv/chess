# blunder-trainer-srs Specification

## Purpose

Превращает зевки и ошибки из партий игрока в персональный тренажёр с детерминированной тактической классификацией, интервальным повторением SM-2, проверкой сильных альтернатив и возможностью доиграть позицию против Stockfish.

## Requirements

### Requirement: Deterministic zero-token blunder classification
Каждая ошибка игрока (`Mistake` / `Blunder`) из полного анализа MUST классифицироваться локально по стадии партии (`opening`, `middlegame`, `endgame`) и тактической теме (`allowed_mate`, `missed_mate`, `back_rank`, `fork_allowed`, `missed_fork`, `hanging_piece`, `pin_skewer`, `opening_mistake`, `endgame_blunder`, `missed_tactic`, `positional_collapse`) с готовым объяснением RU/EN без вызова LLM.

#### Scenario: Hanging piece blunder classified offline
- **WHEN** игрок оставляет фигуру под боем без защиты и теряет материал
- **THEN** классификатор присваивает тему `hanging_piece` и формирует понятное объяснение за 0 токенов ИИ

### Requirement: SM-2 spaced repetition scheduling
Каждая карточка в копилке ошибок SHALL отслеживать прогресс SM-2 (`reps`, `intervalDays`, `ease`, `nextReviewAt`, `lapses`, `status`) и обновлять дату следующего повторения после попытки в `BlunderReviewMode`.

#### Scenario: Repeated clean solves advance card to mastered
- **WHEN** игрок последовательно решает ошибку без подсказок
- **THEN** интервал повторения растёт (`1 -> 3 -> 7 -> 14 -> 30+` дней) и карточка переходит в статус `mastered`

### Requirement: Interactive blunder trainer with alternatives, line player and sparring
`BlunderReviewMode` SHALL предоставлять до 3 попыток с принятием сильных альтернатив по Stockfish (`cpLoss <= 35`), 2-уровневую подсказку, встроенный просмотр линий «Наказание» и «Лучший вариант», кэширование ИИ-разбора и кнопку «Доиграть против Stockfish».

#### Scenario: Strong alternative move accepted
- **WHEN** игрок в тренажёре делает сильный ход, отличный от #1, но с потерей `<= 35 cp` по Stockfish
- **THEN** тренажёр засчитывает решение как сильную альтернативу и показывает также главную линию движка
