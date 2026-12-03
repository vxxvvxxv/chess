import {
  alignTtsVoicesToLanguage,
  getCoachLanguage,
  getTtsSettings,
  saveTtsSettings,
} from "@/lib/settings";

export const TRANSLATIONS = {
  ru: {
    // Control bar & common
    "app.title": "♟ Chess King",
    "layout.tabMoves": "Ходы",
    "layout.tabCoach": "Тренер",
    "common.white": "Белые",
    "common.black": "Чёрные",
    "common.whiteWins": "Белые победили",
    "common.blackWins": "Чёрные победили",
    "common.equal": "Равно",
    "common.save": "Сохранить",
    "common.saving": "Сохранение…",
    "common.saved": "Сохранено!",
    "common.cancel": "Отмена",
    "common.close": "Закрыть",
    "common.load": "Загрузить",
    "common.retry": "Заново",
    "common.restart": "Начать заново",
    "common.next": "Далее",
    "common.prev": "Назад",
    "common.skip": "Пропустить",
    "common.finish": "Завершить",
    "common.all": "Все",
    "common.done": "Пройдено",
    "common.toSolve": "Нерешённые",
    "common.toLearn": "К изучению",
    "common.moves": "ходов",
    "common.pts": "очк.",
    "common.you": "Вы",
    "common.engine": "Движок",
    "common.stop": "Стоп",
    "common.speak": "Озвучить",
    "common.stopSpeaking": "Остановить озвучку",
    "common.autoSpeakOn": "Автоозвучка включена (нажмите, чтобы выключить)",
    "common.autoSpeakOff": "Автоозвучка выключена (нажмите, чтобы включить)",
    "common.speakStop": "Озвучить / Стоп",
    "ai.requestError": "Ошибка запроса к ИИ",
    "ai.errorPrefix": "Ошибка ИИ: {message}",
    "engine.queryAnalyze": "🔍 Анализ позиции",
    "engine.queryBestMove": "💡 Лучший ход",
    "engine.queryHint": "🎯 Подсказка",
    "engine.error": "Ошибка движка: {message}",
    "engine.noLegalMoves": "В этой позиции нет допустимых ходов.",
    "engine.gmUnavailable":
      "Не удалось рассчитать план гроссмейстера: {message}",

    // Control bar
    "control.opponent": "Соперник",
    "control.difficulty": "Сложность",
    "control.liveMode": "Live-режим",
    "control.training": "Обучение",
    "control.newGame": "Новая игра",
    "control.saveLoad": "Сохранения",
    "control.lightMode": "Светлая тема",
    "control.darkMode": "Тёмная тема",
    "control.settings": "Настройки",
    "control.cantChangeSide": "Нельзя сменить сторону во время партии",
    "control.oppEngine": "Stockfish",
    "control.oppEngineDesc": "сильнейший",
    "control.oppAi": "Бот",
    "control.oppAiDesc": "минимакс",
    "control.oppManual": "Вдвоём",
    "control.oppManualDesc": "2 игрока",
    "control.diffEasy": "Лёгкий",
    "control.diffMedium": "Средний",
    "control.diffHard": "Сложный",

    // Board panel
    "board.playAs": "Играть за",
    "board.checkmate": "Мат!",
    "board.stalemate": "Пат — ничья",
    "board.draw": "Ничья",
    "board.check": "Шах!",
    "board.aiThinking": "Движок думает…",
    "board.reviewMode": "Режим просмотра",
    "board.reviewModeExplore": "Режим просмотра · можно пробовать ходы",
    "board.premoveQueued": "Предход задан — нажмите для отмены",
    "board.cancelPremove": "Нажмите, чтобы отменить предход",

    // Move history sidebar
    "sidebar.flip": "Перевернуть",
    "sidebar.flipTitle": "Перевернуть доску",
    "sidebar.undo": "Отменить",
    "sidebar.undoTitle": "Отменить последний ход",
    "sidebar.copyPgn": "Скопировать партию в PGN",
    "sidebar.goStart": "В начало",
    "sidebar.prevMove": "Предыдущий ход (←)",
    "sidebar.nextMove": "Следующий ход (→)",
    "sidebar.goEnd": "В конец",
    "sidebar.exitReview": "Вернуться к партии (Esc)",
    "sidebar.live": "К игре",
    "sidebar.noMoves": "Ходов пока нет",
    "sidebar.makeMoveHint": "Сделайте ход, чтобы увидеть историю",
    "sidebar.addNote": "Добавить заметку",
    "sidebar.notePlaceholder": "Заметка… (Enter — сохранить, Esc — отмена)",
    "sidebar.analyzing": "Анализ партии…",
    "sidebar.viewReport": "Открыть отчёт по партии",
    "sidebar.clock": "Часы",
    "sidebar.timeUp": "⏱ ВРЕМЯ",
    "sidebar.evaluation": "Оценка",

    // Chat & Engine Panel
    "chat.tabEngine": "Движок",
    "chat.tabAi": "ИИ-тренер",
    "chat.liveBadge": "Live",
    "chat.glossaryTitle": "Шахматный глоссарий",
    "chat.engineCoachTitle": "Тренер Stockfish",
    "chat.engineLiveHint":
      "Live-анализ включён — оценка появляется после каждого хода.",
    "chat.engineManualHint": "Используйте кнопки ниже для анализа позиции.",
    "chat.aiCoachTitle": "ИИ-тренер",
    "chat.aiCoachHint":
      "Спросите что угодно о текущей позиции, дебюте или тактике!",
    "chat.calculating": "Считаю варианты…",
    "chat.thinking": "Думаю…",
    "chat.analyze": "Анализ",
    "chat.bestMove": "Лучший ход",
    "chat.hint": "Подсказка",
    "chat.thinkLikeGm": "Думай как гроссмейстер",
    "chat.context": "Контекст",
    "chat.summaryOn": "Сжатие вкл.",
    "chat.approx": "прибл.",
    "chat.exact": "точно",
    "chat.placeholder": "Спросите ИИ-тренера…",
    "chat.clearChat": "Очистить чат",
    "chat.askAiHelp": "Спросить ИИ о позиции…",
    "chat.needHelp": "Нужна помощь? Спросите о текущей позиции!",

    // Cards inside ChatPanel
    "card.cpLost": "−{cp} сп от лучшего хода",
    "card.punishment": "Угроза / ответ соперника:",
    "card.betterWas": "Лучше было:",

    // Variation preview (move-card lines shown on the board)
    "preview.title": "Просмотр варианта: {line}, ход {step} из {total}",
    "preview.titleStart":
      "Просмотр варианта: {line}, исходная позиция (ходов: {total})",
    "preview.lineBest": "Лучше было",
    "preview.linePunishment": "Угроза / ответ соперника",
    "preview.lineAi": "Вариант ИИ-тренера",
    "preview.lineExplore": "Свой вариант",
    "preview.lineEngine": "Линия движка",
    "preview.lineThreat": "Угроза соперника",
    "card.showThreat": "Показать угрозу на доске",
    "card.studyOpeningNewTab": "Изучить дебют «{name}» в новой вкладке",
    "preview.showAiMove": "Показать на доске вариант до хода {move}",
    "preview.showPosition": "Показать позицию на доске",
    "preview.titlePosition": "Просмотр позиции: {line}",
    "preview.prev": "Предыдущий ход варианта",
    "preview.next": "Следующий ход варианта",
    "preview.exit": "Вернуться к партии",
    "preview.showMove": "Показать вариант на доске до хода {n}: {move}",
    "card.explainError": "Разобрать ошибку с ИИ и озвучить",
    "card.explainMove": "Объяснить этот ход с ИИ",
    "card.bestMoveTitle": "Лучший ход",
    "card.bestContinuation": "Лучшее продолжение",
    "card.hintTitle": "Подсказка",
    "card.thinkAboutPiece": "Обратите внимание на фигуру:",
    "card.onSquare": "на поле {sq}",
    "card.openingTheory": "Теория дебюта: {name}",
    "card.learnWithAi": "Изучить с ИИ",
    "card.understandOpening": "Разобрать дебют «{name}»",
    "card.understandPattern": "Разобрать этот приём",
    "card.askThreat": "Попросить ИИ объяснить угрозу",
    "card.gmTitle": "Мышление гроссмейстера",
    "card.gmLongTerm": "Долгосрочный план",

    // Training panel
    "training.tabTraining": "Обучение",
    "training.title": "Режим обучения",
    "training.badge": "Обучение вкл.",
    "training.solvedMark": "Решено",
    "training.intro":
      "Выберите модуль обучения — позиции загрузятся прямо на доску с пошаговыми подсказками и объяснениями.",
    "training.footerHint":
      "Включите Live-режим в верхней панели, чтобы играть партию с разбором ошибок в реальном времени.",
    "training.modPuzzleTitle": "Тактические задачи",
    "training.modPuzzleDesc":
      "Решайте тактические задачи с подсказками, решениями и наглядными стрелками на доске.",
    "training.modOpeningTitle": "Уроки по дебютам",
    "training.modOpeningDesc":
      "Изучайте дебюты пошагово: идеи, планы сторон, типичные ошибки и разбор с ИИ-тренером.",
    "training.jsonLibrary": "Библиотека",

    // Opening tutorials & drill
    "opening.title": "Уроки по дебютам",
    "opening.drillTitle": "Тренажёр дебютов",
    "opening.count": "{n} уроков",
    "opening.search": "Поиск дебюта или ECO…",
    "opening.loading": "Загрузка уроков…",
    "opening.playAs": "За {side}",
    "opening.steps": "{n} ходов",
    "opening.stepOf": "Шаг {cur} из {total}",
    "opening.overview": "О дебюте",
    "opening.yourMove": "Ваш ход",
    "opening.coachMove": "Ход тренера",
    "opening.scriptProgress": "Сыгранные ходы",
    "opening.lastMoveExplained": "Разбор прошлого хода",
    "opening.objectives": "Цели урока",
    "opening.plans": "Основные планы",
    "opening.commonMistakes": "Типичные ошибки",
    "opening.fullLine": "Полная линия",
    "opening.tutorialLibrary": "К списку уроков",
    "opening.explainWithAi": "Объяснить дебют / ход с ИИ",
    "opening.explainWithAiVoice": "Объяснить с ИИ и озвучить",
    "opening.boardView": "Вид доски:",
    "opening.whiteBottom": "Белые снизу",
    "opening.blackBottom": "Чёрные снизу",
    "opening.completePct": "Пройдено {pct}%",
    "opening.masteredPct": "Освоено {pct}%",
    "opening.result": "Результат",
    "opening.scriptedMove": "Ход по уроку: {san}",
    "opening.whatLearning": "Чему вы учитесь",
    "opening.chooseSide": "Выберите сторону для тренировки:",
    "opening.playAsWhite": "Играть за белых",
    "opening.playAsBlack": "Играть за чёрных",
    "opening.moveFirst": "Первый ход ваш",
    "opening.respondWhite": "Отвечать белым",
    "opening.wrongMove": "Не тот ход. Ожидается {san}. {hint}",
    "opening.followTutorial": "Следуйте шагам урока на доске.",

    // Tactical quizzes & puzzles
    "quiz.title": "Тактические задачи",
    "quiz.count": "{n} задач",
    "quiz.search": "Поиск задач…",
    "quiz.loading": "Загрузка задач…",
    "quiz.libraryNote":
      "Выберите задачу — находите сильнейшие тактические удары шаг за шагом.",
    "quiz.toMove": "Ход: {side}",
    "quiz.ply": "{n} полуходов",
    "quiz.moveOf": "Ход {cur} из {total}",
    "quiz.prompt": "Задание",
    "quiz.whatToLookFor": "На что обратить внимание",
    "quiz.defaultHint":
      "Ищите самый сильный форсированный ход (шахи, взятия, нападения).",
    "quiz.solutionLine": "Линия решения",
    "quiz.solvedTitle": "Задача решена!",
    "quiz.solvedDesc": "Вы верно провели тактическую комбинацию ({theme}).",
    "quiz.hintBtn": "Подсказка",
    "quiz.revealBtn": "Показать решение",
    "quiz.hintShown": "Подсказка показана (стрелка на доске)",
    "quiz.showHint": "Показать подсказку",
    "quiz.allDone": "Все задачи решены! 🎉",
    "quiz.nextPuzzle": "Следующая задача",
    "quiz.puzzleMode": "🧩 Режим задач",
    "quiz.puzzleNum": "Задача {cur} / {total}",
    "quiz.solved": "Решено",
    "quiz.missed": "Ошибок",
    "quiz.wrongAttempt": "Неверная попытка №{n}",
    "quiz.statusWrong": "✗ Не лучший ход. Попробуйте ещё раз!",
    "quiz.statusSolved": "🎉 Отлично! Задача решена!",
    "quiz.statusRevealed":
      "Решение показано — зелёные стрелки указывают вариант.",
    "quiz.statusCorrectStep": "✓ Верно! Ищите продолжение…",
    "quiz.statusIdle": "Найдите сильнейший ход в позиции.",

    // Blunder Review
    "blunder.title": "Разбор ошибок",
    "blunder.errorOf": "Ошибка {cur} из {total}",
    "blunder.moveNum": "{side} — ход {num}",
    "blunder.redArrowHint": "Красная стрелка показывает ваш ошибочный ход.",
    "blunder.prompt": "Как следовало сыграть ({side})?",
    "blunder.dragHint": "Перетащите фигуру на доске, чтобы найти лучший ход.",
    "blunder.showAnswer": "Показать ответ",
    "blunder.bestShown": "Показан лучший ход ↓",
    "blunder.blunderLabel": "← Ошибка:",
    "blunder.correct": "✓ Верно!",
    "blunder.notQuite": "✗ Не совсем",
    "blunder.youPlayed": "Вы сыграли:",
    "blunder.answerRevealed": "Ответ показан",
    "blunder.bestMove": "Лучший ход",
    "blunder.greenArrowHint": "Зелёная стрелка показывает правильный ход.",
    "blunder.explainBtn": "Объяснить ошибку с ИИ и озвучить",

    // Game Report Dialog
    "report.title": "📊 Отчёт по партии",
    "report.movesAnalyzed": "Проанализировано ходов: {n}",
    "report.accuracy": "Точность",
    "report.whiteMoves": "Ходы белых",
    "report.blackMoves": "Ходы чёрных",
    "report.evalGraph": "График оценки",
    "report.clickPoint": "Нажмите на любую точку, чтобы перейти к позиции",
    "report.criticalMoment": "🎯 Критический момент",
    "report.moveLabel": "Ход {num}",
    "report.betterWas": "Лучше было",
    "report.jumpPosition": "Перейти к этой позиции →",
    "report.reviewErrors": "🔍 Разобрать ошибки ({n})",
    "report.cleanGame": "Без зевков и грубых ошибок — отличная партия! 🎉",

    // Saved Games Dialog
    "saved.title": "Сохранённые партии",
    "saved.saveCurrent": "Сохранить текущую партию",
    "saved.placeholder": "Например: Моя партия · {n} ходов",
    "saved.playFirst": "Сначала сделайте хотя бы один ход…",
    "saved.noMovesHint":
      "Ходов пока нет — сделайте хотя бы один ход для сохранения.",
    "saved.autoSaved": "Автосохранение",
    "saved.autoBadge": "АВТО",
    "saved.emptyTitle": "Сохранённых партий пока нет.",
    "saved.emptySub": "Сохраните текущую партию выше.",

    // Position Setup Dialog
    "pos.title": "Задать позицию",
    "pos.fenLabel": "Строка FEN",
    "pos.fenHint": "Оставьте пустым, чтобы загрузить начальную позицию.",
    "pos.presets": "Готовые позиции",
    "pos.pgnLabel": "Запись партии PGN",
    "pos.pgnHint": "Вставьте PGN партии для импорта и разбора.",
    "pos.loadTab": "Загрузить {tab}",
    "pos.invalidFen": "Некорректная строка FEN. Проверьте формат.",
    "pos.emptyPgn": "Введите запись PGN.",
    "pos.invalidPgn": "Некорректный PGN. Проверьте формат.",
    "pos.presetStart": "Начальная позиция",
    "pos.presetKRK": "Король и ладья против короля",
    "pos.presetKQK": "Король и ферзь против короля",
    "pos.presetScholar": "Угроза детского мата",
    "pos.presetKPK": "Король и пешка против короля",

    // Opening Stats
    "stats.title": "Статистика дебютов",
    "stats.subtitle": "Ваши результаты по каждому дебюту",
    "stats.overall": "Всего ({n} партий)",
    "stats.winsPct": "{pct}% побед",
    "stats.wins": "Победы",
    "stats.draws": "Ничьи",
    "stats.losses": "Поражения",
    "stats.noData": "Данных пока нет",
    "stats.noDataHint":
      "Сыграйте несколько партий до конца, чтобы собрать статистику.",
    "stats.colOpening": "Дебют",
    "stats.colG": "И",
    "stats.colW": "В",
    "stats.colD": "Н",
    "stats.colL": "П",
    "stats.colWinPct": "%",
    "stats.footer":
      "Статистика записывается автоматически по завершении партии",
    "stats.clearAll": "Очистить всё",
    "stats.confirmClear":
      "Очистить всю статистику дебютов? Это действие необратимо.",

    // Endgame mode
    "endgame.badge": "Эндшпили",
    "endgame.title": "Выберите эндшпиль для изучения",
    "endgame.subtitle": "Позиция загрузится на основную доску против движка",
    "endgame.goal": "Цель:",
    "endgame.empty": "В этой категории нет позиций",
    "endgame.footer":
      "Позиций: {n} · Нажмите на любую, чтобы загрузить на доску",

    // Settings dialog
    "settings.title": "Настройки ИИ-тренера и озвучки",
    "settings.desc":
      "Ключи API хранятся локально в браузере. Поддерживаются Gemini, Claude и OpenAI.",
    "settings.language": "Язык интерфейса и тренера",
    "settings.elo": "Ваш рейтинг (ELO)",
    "settings.provider": "ИИ-провайдер",
    "settings.geminiKey": "Google Gemini API Key",
    "settings.geminiHint": "Бесплатный ключ можно получить в",
    "settings.geminiModel": "Модель Gemini",
    "settings.claudeKey": "Anthropic Claude API Key",
    "settings.claudeHint":
      "Ключ создаётся в console.anthropic.com (запросы идут через локальный прокси).",
    "settings.claudeModel": "Модель Claude",
    "settings.openaiKey": "OpenAI API Key",
    "settings.openaiModel": "Модель OpenAI",
    "settings.autoExplainTitle":
      "Автоматически разбирать зевки и ошибки в Live-режиме",
    "settings.autoExplainDesc":
      "При зевке или грубой ошибке ИИ сразу объяснит, что грозит, какой ход лучше и озвучит разбор голосом.",
    "settings.ttsTitle": "Озвучка тренера (TTS)",
    "settings.testVoice": "Проверить голос",
    "settings.ttsEnable": "Включить озвучку",
    "settings.ttsAuto": "Автоозвучка ответов ИИ",
    "settings.ttsEngine": "Движок озвучки",
    "settings.ttsEnginePiper": "Piper (локально, быстро)",
    "settings.ttsEngineEdge": "Edge Neural (онлайн)",
    "settings.ttsEngineBrowser": "Браузерный (системный голос)",
    "settings.ttsPiperMissing":
      "Модель Piper не установлена — выполните npm run tts:model. Пока используется Edge, затем голос браузера.",
    "settings.ttsFallbackHint":
      "Если движок недоступен: Piper → Edge → голос браузера.",
    "tts.loading": "Готовлю озвучку…",
    "tts.piperUnavailable":
      "Локальный Piper недоступен ({reason}). Озвучиваю через Edge.",
    "tts.edgeFailed":
      "Edge TTS не ответил ({reason}). Пробую системный голос браузера.",
    "tts.noBrowserVoice":
      "Озвучка не удалась: в системе нет голоса для языка «{lang}». Установите speech-dispatcher и голос (например, rhvoice) или скачайте Piper: npm run tts:model.",
    "tts.noSpeechSynthesis":
      "Озвучка не удалась: браузер не поддерживает синтез речи, а Piper и Edge недоступны.",
    "tts.autoplayBlocked":
      "Браузер заблокировал автозвук. Нажмите «Озвучить» у сообщения.",
    "tts.streamFailed": "Озвучка прервалась: {reason}",
    "settings.ttsVoice": "Голос",
    "settings.ttsRate": "Скорость речи",
  },
  en: {
    "app.title": "♟ Chess King",
    "layout.tabMoves": "Moves",
    "layout.tabCoach": "Coach",
    "common.white": "White",
    "common.black": "Black",
    "common.whiteWins": "White wins",
    "common.blackWins": "Black wins",
    "common.equal": "Equal",
    "common.save": "Save",
    "common.saving": "Saving…",
    "common.saved": "Saved!",
    "common.cancel": "Cancel",
    "common.close": "Close",
    "common.load": "Load",
    "common.retry": "Retry",
    "common.restart": "Restart",
    "common.next": "Next",
    "common.prev": "Prev",
    "common.skip": "Skip",
    "common.finish": "Finish",
    "common.all": "All",
    "common.done": "Done",
    "common.toSolve": "To Solve",
    "common.toLearn": "To Learn",
    "common.moves": "moves",
    "common.pts": "pts",
    "common.you": "You",
    "common.engine": "Engine",
    "common.stop": "Stop",
    "common.speak": "Speak",
    "common.stopSpeaking": "Stop voice",
    "common.autoSpeakOn": "Auto-speak ON (click to mute)",
    "common.autoSpeakOff": "Auto-speak OFF (click to enable)",
    "common.speakStop": "Speak / Stop",
    "ai.requestError": "AI request failed",
    "ai.errorPrefix": "AI error: {message}",
    "engine.queryAnalyze": "🔍 Analyze position",
    "engine.queryBestMove": "💡 Best Move",
    "engine.queryHint": "🎯 Hint",
    "engine.error": "Engine error: {message}",
    "engine.noLegalMoves": "No legal moves in this position.",
    "engine.gmUnavailable":
      "Unable to calculate the GM plan right now: {message}",

    "control.opponent": "Opponent",
    "control.difficulty": "Difficulty",
    "control.liveMode": "Live Mode",
    "control.training": "Training",
    "control.newGame": "New Game",
    "control.saveLoad": "Save / Load",
    "control.lightMode": "Switch to light mode",
    "control.darkMode": "Switch to dark mode",
    "control.settings": "Settings",
    "control.cantChangeSide": "Cannot change sides during a game",
    "control.oppEngine": "Chess Engine",
    "control.oppEngineDesc": "strongest",
    "control.oppAi": "AI",
    "control.oppAiDesc": "minimax",
    "control.oppManual": "Manual",
    "control.oppManualDesc": "2 players",
    "control.diffEasy": "Easy",
    "control.diffMedium": "Medium",
    "control.diffHard": "Hard",

    "board.playAs": "Play as",
    "board.checkmate": "Checkmate!",
    "board.stalemate": "Stalemate — Draw",
    "board.draw": "Draw",
    "board.check": "Check!",
    "board.aiThinking": "AI thinking…",
    "board.reviewMode": "Review Mode",
    "board.reviewModeExplore": "Review mode · try your own moves",
    "board.premoveQueued": "Premove queued — click to cancel",
    "board.cancelPremove": "Click to cancel premove",

    "sidebar.flip": "Flip",
    "sidebar.flipTitle": "Flip board",
    "sidebar.undo": "Undo",
    "sidebar.undoTitle": "Undo last move",
    "sidebar.copyPgn": "Copy game as PGN",
    "sidebar.goStart": "Go to start",
    "sidebar.prevMove": "Previous move (←)",
    "sidebar.nextMove": "Next move (→)",
    "sidebar.goEnd": "Go to end",
    "sidebar.exitReview": "Return to live game (Esc)",
    "sidebar.live": "Live",
    "sidebar.noMoves": "No moves yet",
    "sidebar.makeMoveHint": "Make a move to see history",
    "sidebar.addNote": "Add annotation",
    "sidebar.notePlaceholder": "Add a note… (Enter to save, Esc to cancel)",
    "sidebar.analyzing": "Analyzing game…",
    "sidebar.viewReport": "View Analysis Report",
    "sidebar.clock": "Clock",
    "sidebar.timeUp": "⏱ TIME",
    "sidebar.evaluation": "Evaluation",

    "chat.tabEngine": "Engine",
    "chat.tabAi": "AI Coach",
    "chat.liveBadge": "Live",
    "chat.glossaryTitle": "Chess & Analysis Glossary",
    "chat.engineCoachTitle": "Stockfish Engine Coach",
    "chat.engineLiveHint":
      "Live analysis is on — analysis appears after each move.",
    "chat.engineManualHint": "Use the buttons below to analyze the position.",
    "chat.aiCoachTitle": "AI Coach",
    "chat.aiCoachHint": "Ask me anything about the position!",
    "chat.calculating": "Calculating…",
    "chat.thinking": "Thinking…",
    "chat.analyze": "Analyze",
    "chat.bestMove": "Best Move",
    "chat.hint": "Hint",
    "chat.thinkLikeGm": "Think Like a GM",
    "chat.context": "Context",
    "chat.summaryOn": "Summary on",
    "chat.approx": "approx",
    "chat.exact": "exact",
    "chat.placeholder": "Ask your AI coach…",
    "chat.clearChat": "Clear chat",
    "chat.askAiHelp": "Ask AI for help…",
    "chat.needHelp": "Need help? Ask me about the current position!",

    "card.cpLost": "−{cp} cp vs engine best",
    "card.punishment": "Opponent threat / punishment:",
    "card.betterWas": "Better:",

    // Variation preview (move-card lines shown on the board)
    "preview.title": "Previewing line: {line}, move {step} of {total}",
    "preview.titleStart":
      "Previewing line: {line}, starting position ({total} moves)",
    "preview.lineBest": "Better was",
    "preview.linePunishment": "Opponent threat / punishment",
    "preview.lineAi": "AI coach line",
    "preview.lineExplore": "Own line",
    "preview.lineEngine": "Engine line",
    "preview.lineThreat": "Opponent threat",
    "card.showThreat": "Show the threat on the board",
    "card.studyOpeningNewTab": "Study “{name}” in a new tab",
    "preview.showAiMove": "Show the line up to {move} on the board",
    "preview.showPosition": "Show position on the board",
    "preview.titlePosition": "Previewing position: {line}",
    "preview.prev": "Previous move in line",
    "preview.next": "Next move in line",
    "preview.exit": "Back to game",
    "preview.showMove": "Show the line on the board up to move {n}: {move}",
    "card.explainError": "Explain error with AI & voice",
    "card.explainMove": "Explain this move with AI",
    "card.bestMoveTitle": "Best Move",
    "card.bestContinuation": "Best continuation",
    "card.hintTitle": "Hint",
    "card.thinkAboutPiece": "Think about your",
    "card.onSquare": "on {sq}",
    "card.openingTheory": "Opening Theory: {name}",
    "card.learnWithAi": "Learn with AI",
    "card.understandOpening": "Understand the {name}",
    "card.understandPattern": "Understand this pattern",
    "card.askThreat": "Ask AI to explain this threat",
    "card.gmTitle": "GM Thought Process",
    "card.gmLongTerm": "Long-term",

    "training.tabTraining": "Training",
    "training.title": "Training Mode",
    "training.badge": "Learning On",
    "training.solvedMark": "Solved",
    "training.intro":
      "Select a training module to load positions on the board with step-by-step explanations.",
    "training.footerHint":
      "Turn on Live Mode in the top bar to play games with real-time blunder coaching.",
    "training.modPuzzleTitle": "Tactical Quizzes",
    "training.modPuzzleDesc":
      "Solve tactical quizzes with hints, solution lines, and guided arrows.",
    "training.modOpeningTitle": "Opening Tutorials",
    "training.modOpeningDesc":
      "Study curated opening lines with plans, coach moves, and AI explanations.",
    "training.jsonLibrary": "Library",

    "opening.title": "Opening Tutorials",
    "opening.drillTitle": "Opening Drill",
    "opening.count": "{n} tutorials",
    "opening.search": "Search openings or ECO…",
    "opening.loading": "Loading tutorial library…",
    "opening.playAs": "Play as {side}",
    "opening.steps": "{n} steps",
    "opening.stepOf": "Step {cur} of {total}",
    "opening.overview": "Tutorial Overview",
    "opening.yourMove": "Your move",
    "opening.coachMove": "Coach move",
    "opening.scriptProgress": "Script progress",
    "opening.lastMoveExplained": "Last move explained",
    "opening.objectives": "Objectives",
    "opening.plans": "Core plans",
    "opening.commonMistakes": "Common mistakes",
    "opening.fullLine": "Full line",
    "opening.tutorialLibrary": "Tutorial Library",
    "opening.explainWithAi": "Explain opening / move with AI",
    "opening.explainWithAiVoice": "Explain with AI & voice",
    "opening.boardView": "Board view:",
    "opening.whiteBottom": "White at bottom",
    "opening.blackBottom": "Black at bottom",
    "opening.completePct": "{pct}% complete",
    "opening.masteredPct": "{pct}% mastered",
    "opening.result": "Result",
    "opening.scriptedMove": "Scripted move: {san}",
    "opening.whatLearning": "What you are learning",
    "opening.chooseSide": "Choose which side you want to practice:",
    "opening.playAsWhite": "Play as White",
    "opening.playAsBlack": "Play as Black",
    "opening.moveFirst": "Move first",
    "opening.respondWhite": "Respond to White",
    "opening.wrongMove": "Not the right move. Expected {san}. {hint}",
    "opening.followTutorial": "Follow the tutorial step by step.",

    "quiz.title": "Tactical Quizzes",
    "quiz.count": "{n} quizzes",
    "quiz.search": "Search quizzes…",
    "quiz.loading": "Loading quiz library…",
    "quiz.libraryNote":
      "Pick a tactical puzzle and find the strongest forcing continuation.",
    "quiz.toMove": "{side} to move",
    "quiz.ply": "{n} ply",
    "quiz.moveOf": "Move {cur} of {total}",
    "quiz.prompt": "Quiz Prompt",
    "quiz.whatToLookFor": "What to look for",
    "quiz.defaultHint": "Find the strongest forcing move in the position.",
    "quiz.solutionLine": "Solution Line",
    "quiz.solvedTitle": "Quiz Solved!",
    "quiz.solvedDesc": "You completed the full {theme} sequence correctly.",
    "quiz.hintBtn": "Hint",
    "quiz.revealBtn": "Reveal",
    "quiz.hintShown": "Hint shown (arrow on board)",
    "quiz.showHint": "Show Hint",
    "quiz.allDone": "All puzzles done! 🎉",
    "quiz.nextPuzzle": "Next Puzzle",
    "quiz.puzzleMode": "🧩 Puzzle Mode",
    "quiz.puzzleNum": "Puzzle {cur} / {total}",
    "quiz.solved": "Solved",
    "quiz.missed": "Missed",
    "quiz.wrongAttempt": "Incorrect attempt #{n}",
    "quiz.statusWrong": "✗ That's not the best move. Try again!",
    "quiz.statusSolved": "🎉 Excellent! Puzzle solved!",
    "quiz.statusRevealed":
      "Solution revealed — the green arrows show the line.",
    "quiz.statusCorrectStep": "✓ Good move! Find the continuation…",
    "quiz.statusIdle": "Find the best move in this position.",

    "blunder.title": "Blunder Review",
    "blunder.errorOf": "Error {cur} of {total}",
    "blunder.moveNum": "{side} — Move {num}",
    "blunder.redArrowHint": "The red arrow on the board shows this move.",
    "blunder.prompt": "What should {side} have played instead?",
    "blunder.dragHint": "Drag a piece on the board to show the better move.",
    "blunder.showAnswer": "Show answer",
    "blunder.bestShown": "Best move shown ↓",
    "blunder.blunderLabel": "← Blunder:",
    "blunder.correct": "✓ Correct!",
    "blunder.notQuite": "✗ Not quite",
    "blunder.youPlayed": "You played:",
    "blunder.answerRevealed": "Answer revealed",
    "blunder.bestMove": "Best Move",
    "blunder.greenArrowHint":
      "The green arrow on the board shows the correct move.",
    "blunder.explainBtn": "Explain error with AI & voice",

    "report.title": "📊 Game Report",
    "report.movesAnalyzed": "{n} moves analyzed",
    "report.accuracy": "Accuracy",
    "report.whiteMoves": "White Moves",
    "report.blackMoves": "Black Moves",
    "report.evalGraph": "Evaluation Graph",
    "report.clickPoint": "Click any point to jump to that position",
    "report.criticalMoment": "🎯 Critical Moment",
    "report.moveLabel": "Move {num}",
    "report.betterWas": "Better was",
    "report.jumpPosition": "Jump to this position →",
    "report.reviewErrors": "🔍 Review {n} Error(s)",
    "report.cleanGame": "No blunders or mistakes — clean game! 🎉",

    "saved.title": "Saved Games",
    "saved.saveCurrent": "Save Current Game",
    "saved.placeholder": "e.g. My favourite game · {n} moves",
    "saved.playFirst": "Play some moves first…",
    "saved.noMovesHint": "No moves yet — make at least one move to save.",
    "saved.autoSaved": "Auto-saved",
    "saved.autoBadge": "AUTO",
    "saved.emptyTitle": "No saved games yet.",
    "saved.emptySub": "Save your current game above.",

    "pos.title": "Set Position",
    "pos.fenLabel": "FEN String",
    "pos.fenHint": "Leave blank to load the starting position.",
    "pos.presets": "Presets",
    "pos.pgnLabel": "PGN String",
    "pos.pgnHint": "Paste a full PGN game to import and replay.",
    "pos.loadTab": "Load {tab}",
    "pos.invalidFen":
      "Invalid FEN string. Please check the format and try again.",
    "pos.emptyPgn": "Please enter a PGN string.",
    "pos.invalidPgn": "Invalid PGN. Please check the format and try again.",
    "pos.presetStart": "Starting Position",
    "pos.presetKRK": "King & Rook vs King",
    "pos.presetKQK": "King & Queen vs King",
    "pos.presetScholar": "Scholar's Mate threat",
    "pos.presetKPK": "King & Pawn vs King",

    "stats.title": "Opening Statistics",
    "stats.subtitle": "Track your performance per opening",
    "stats.overall": "Overall ({n} games)",
    "stats.winsPct": "{pct}% wins",
    "stats.wins": "Wins",
    "stats.draws": "Draws",
    "stats.losses": "Losses",
    "stats.noData": "No data yet",
    "stats.noDataHint": "Play complete games to track your opening statistics.",
    "stats.colOpening": "Opening",
    "stats.colG": "G",
    "stats.colW": "W",
    "stats.colD": "D",
    "stats.colL": "L",
    "stats.colWinPct": "Win%",
    "stats.footer": "Stats are recorded automatically at game end",
    "stats.clearAll": "Clear all",
    "stats.confirmClear":
      "Clear all opening statistics? This cannot be undone.",

    "endgame.badge": "Endgame Scenarios",
    "endgame.title": "Pick a position to study",
    "endgame.subtitle": "Loads on the main board — play against the engine",
    "endgame.goal": "Goal:",
    "endgame.empty": "No scenarios in this category",
    "endgame.footer":
      "{n} scenarios · Click any to load it onto the main board",

    "settings.title": "AI Coach & Voice Settings",
    "settings.desc":
      "API keys are stored locally in your browser. Supports Gemini, Claude, and OpenAI.",
    "settings.language": "Interface & Coach Language",
    "settings.elo": "Your ELO Rating",
    "settings.provider": "AI Provider",
    "settings.geminiKey": "Google Gemini API Key",
    "settings.geminiHint": "Get your key at",
    "settings.geminiModel": "Gemini Model",
    "settings.claudeKey": "Anthropic Claude API Key",
    "settings.claudeHint":
      "Create a key at console.anthropic.com (proxied locally via Vite).",
    "settings.claudeModel": "Claude Model",
    "settings.openaiKey": "OpenAI API Key",
    "settings.openaiModel": "OpenAI Model",
    "settings.autoExplainTitle":
      "Auto-explain blunders and mistakes in Live Mode",
    "settings.autoExplainDesc":
      "Automatically explain why a blunder failed, opponent's punishment, and better tactic with voice.",
    "settings.ttsTitle": "Voiceover (TTS)",
    "settings.testVoice": "Test Voice",
    "settings.ttsEnable": "Enable voiceover",
    "settings.ttsAuto": "Auto-speak AI replies",
    "settings.ttsEngine": "TTS Engine",
    "settings.ttsEnginePiper": "Piper (local, fast)",
    "settings.ttsEngineEdge": "Edge Neural (online)",
    "settings.ttsEngineBrowser": "Browser (system voice)",
    "settings.ttsPiperMissing":
      "Piper model is not installed — run npm run tts:model. Edge and then the browser voice are used meanwhile.",
    "settings.ttsFallbackHint":
      "If an engine is unavailable: Piper → Edge → browser voice.",
    "tts.loading": "Preparing voice…",
    "tts.piperUnavailable":
      "Local Piper is unavailable ({reason}). Speaking via Edge.",
    "tts.edgeFailed":
      "Edge TTS did not respond ({reason}). Trying the browser's system voice.",
    "tts.noBrowserVoice":
      'Voiceover failed: the system has no voice for "{lang}". Install speech-dispatcher and a voice (e.g. rhvoice) or download Piper: npm run tts:model.',
    "tts.noSpeechSynthesis":
      "Voiceover failed: this browser has no speech synthesis and Piper and Edge are unavailable.",
    "tts.autoplayBlocked":
      "The browser blocked autoplay. Click “Speak” on the message.",
    "tts.streamFailed": "Voiceover stopped: {reason}",
    "settings.ttsVoice": "Voice",
    "settings.ttsRate": "Speech rate",
  },
};

export const getLanguage = () => getCoachLanguage();

export const setLanguage = (nextLang) => {
  const normalized = nextLang === "en" ? "en" : "ru";
  localStorage.setItem("chess-coach-language", normalized);

  // Keep TTS voice aligned when switching language
  const tts = getTtsSettings();
  const aligned = alignTtsVoicesToLanguage(tts, normalized);
  if (aligned.voice !== tts.voice || aligned.piperVoice !== tts.piperVoice) {
    saveTtsSettings(aligned);
  }

  window.dispatchEvent(
    new window.CustomEvent("chess-language-changed", { detail: normalized }),
  );
  return normalized;
};

export const t = (key, parameters = {}, langOverride = null) => {
  const lang = langOverride || getLanguage();
  const table = TRANSLATIONS[lang] || TRANSLATIONS.ru;
  let template = table[key] ?? TRANSLATIONS.en[key] ?? key;
  for (const [parameterKey, parameterValue] of Object.entries(parameters)) {
    template = template.replaceAll(
      `{${parameterKey}}`,
      String(parameterValue ?? ""),
    );
  }
  return template;
};

export const QUALITY_RU = {
  Brilliant: "Блестяще",
  Excellent: "Отлично",
  Good: "Хорошо",
  Inaccuracy: "Неточность",
  Mistake: "Ошибка",
  Blunder: "Зевок",
};

export const translateQuality = (quality, lang = getLanguage()) =>
  lang === "ru" ? QUALITY_RU[quality] || quality : quality;

const CATEGORY_RU = {
  all: "Все",
  open: "Открытые",
  "semi-open": "Полуоткрытые",
  closed: "Закрытые",
  flank: "Фланговые",
  KQK: "Ферзь против короля",
  KRK: "Ладья против короля",
  KPK: "Король и пешка",
  KBK: "Слоновые",
  KRPKR: "Ладья + пешка",
  pawn: "Пешечные",
  rook: "Ладейные",
  queen: "Ферзевые",
  "Rook Endgame": "Ладейные",
  "Minor Piece": "Лёгкие фигуры",
  "Queen Endgame": "Ферзевые",
  Practical: "Практические",
};

export const translateCategory = (category, lang = getLanguage()) =>
  lang === "ru" ? CATEGORY_RU[category] || category : category;

const DIFFICULTY_RU = {
  all: "Все",
  easy: "Лёгкий",
  beginner: "Начальный",
  medium: "Средний",
  intermediate: "Средний",
  club: "Клубный",
  hard: "Сложный",
  advanced: "Продвинутый",
};

export const translateDifficulty = (difficulty, lang = getLanguage()) =>
  lang === "ru" ? DIFFICULTY_RU[difficulty] || difficulty : difficulty;

export const translateSide = (side, lang = getLanguage()) => {
  const isBlack = side === "black" || side === "b";
  if (lang === "ru") return isBlack ? "Чёрные" : "Белые";
  return isBlack ? "Black" : "White";
};

const THEME_RU = {
  checkmate: "Мат",
  fork: "Вилка",
  pin: "Связка",
  skewer: "Линейный удар",
  discovered: "Вскрытый удар",
  deflection: "Отвлечение",
  "back-rank": "Мат по последней горизонтали",
  hanging: "Висячая фигура",
  promotion: "Превращение пешки",
  sacrifice: "Жертва",
  attraction: "Завлечение",
  trapped: "Пойманная фигура",
  clearance: "Освобождение линии",
  tactics: "Тактика",
};

export const translateTheme = (theme, lang = getLanguage()) =>
  lang === "ru" ? THEME_RU[theme] || theme : theme;

const PIECE_RU = {
  p: "пешку",
  n: "коня",
  b: "слона",
  r: "ладью",
  q: "ферзя",
  k: "короля",
};

export const translatePieceAccusative = (pieceType, lang = getLanguage()) => {
  if (lang === "ru") return PIECE_RU[pieceType] || "фигуру";
  const en = {
    p: "Pawn",
    n: "Knight",
    b: "Bishop",
    r: "Rook",
    q: "Queen",
    k: "King",
  };
  return en[pieceType] || "piece";
};

export const THEME_GUIDE_RU = {
  checkmate: {
    intro:
      "Ваша цель — поставить мат, лишив короля соперника всех полей для отступления.",
    hint: "Проверьте шахи и поля вокруг вражеского короля.",
  },
  fork: {
    intro: "Вилка — это нападение одной фигурой сразу на две цели соперника!",
    hint: "Найдите поле, с которого ваша фигура атакует две ценные фигуры одновременно.",
  },
  pin: {
    intro:
      "Связка сковывает фигуру: если она уйдёт, откроется более ценная фигура или король.",
    hint: "Ищите фигуры соперника, стоящие на одной линии с королём или ферзём.",
  },
  skewer: {
    intro:
      "Линейный удар (рентген) заставляет ценную фигуру отойти, открывая фигуру за ней.",
    hint: "Атакуйте более ценную фигуру на линии — после её отхода вы заберёте фигуру позади.",
  },
  discovered: {
    intro:
      "Вскрытый удар открывает скрытую атаку стоящей позади дальнобойной фигуры!",
    hint: "Отведите переднюю фигуру с шахом или нападением, вскрывая линию для задней.",
  },
  deflection: {
    intro: "Отвлечение уводит защитника от важного поля или фигуры.",
    hint: "Заставьте защищающуюся фигуру соперника покинуть свою позицию.",
  },
  "back-rank": {
    intro:
      "Последняя горизонталь ослаблена — король заперт собственными пешками!",
    hint: "Используйте ладью или ферзя для мата по 1-й или 8-й горизонтали.",
  },
  hanging: {
    intro:
      "У соперника есть незащищённая (висячая) фигура — заберите её бесплатно!",
    hint: "Проверьте все фигуры соперника: какая из них осталась без защиты?",
  },
  promotion: {
    intro: "Проведите пешку на последнюю горизонталь и превратите её в ферзя!",
    hint: "Расчистите путь пешке и рассчитайте проход к полю превращения.",
  },
};
