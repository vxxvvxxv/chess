/**
 * Endgame practice scenarios (EN + RU).
 */

export const ENDGAMES = [
  // ── Queen endings ─────────────────────────────────────────────────────────
  {
    id: "kqk-1",
    title: "K+Q vs K — Basic Checkmate",
    titleRu: "Король и ферзь против короля — базовый мат",
    fen: "8/8/8/8/5k2/6q1/8/7K b - - 0 1",
    description:
      "The most fundamental endgame. White king is in the corner — Black delivers checkmate. Learn the technique: box the king in with the queen, then use your king to close the net.",
    descriptionRu:
      "Базовый эндшпиль. Белый король в углу — чёрные ставят мат. Ограничьте короля ферзём и подведите своего короля для мата.",
    goal: "checkmate",
    goalText: "Checkmate the opponent's king",
    goalTextRu: "Поставить мат королю соперника",
    category: "KQK",
    difficulty: "beginner",
  },
  {
    id: "kqk-2",
    title: "K+Q vs K — Drive to Corner",
    titleRu: "Король и ферзь против короля — оттеснение в угол",
    fen: "8/8/8/3k4/8/3K4/8/7Q w - - 0 1",
    description:
      "White must use king and queen together to force the black king to a corner. The queen restricts, the king approaches — checkmate follows.",
    descriptionRu:
      "Взаимодействуйте королём и ферзём, чтобы оттеснить чёрного короля на край доски и поставить мат без пата.",
    goal: "checkmate",
    goalText: "Checkmate the opponent's king",
    goalTextRu: "Поставить мат королю соперника",
    category: "KQK",
    difficulty: "beginner",
  },
  {
    id: "kqk-3",
    title: "K+Q vs K+P — Race",
    titleRu: "Ферзь против пешки — гонка",
    fen: "8/8/8/1k6/8/8/1p6/4K2Q b - - 0 1",
    description:
      "Black has a pawn racing to promote. White must stop it or win faster. A critical test of king and queen coordination.",
    descriptionRu:
      "У чёрных опасная проходная пешка. Проверьте координацию короля и ферзя в острой гонке.",
    goal: "checkmate",
    goalText: "Win before Black promotes",
    goalTextRu: "Победить до превращения пешки",
    category: "KQK",
    difficulty: "intermediate",
  },

  // ── Rook endings ─────────────────────────────────────────────────────────
  {
    id: "krk-1",
    title: "K+R vs K — Ladder Mate",
    titleRu: "Король и ладья против короля — линейный мат",
    fen: "8/8/8/8/8/2k5/8/R1K5 w - - 0 1",
    description:
      "The 'ladder' or 'lawnmower' technique: use rook checks to push the king to the edge, then deliver checkmate with your own king cutting off ranks.",
    descriptionRu:
      "Отрезайте вражеского короля ладьёй и с помощью своего короля оттесните его на край доски для мата.",
    goal: "checkmate",
    goalText: "Checkmate with K+R",
    goalTextRu: "Поставить мат ладьёй и королём",
    category: "KRK",
    difficulty: "beginner",
  },
  {
    id: "krk-2",
    title: "K+R vs K — Back Rank Mate",
    titleRu: "Король и ладья — мат на краю доски",
    fen: "8/8/8/4k3/8/8/8/R3K3 w - - 0 1",
    description:
      "Drive the black king to the edge using the rook, then cut off escape with your own king. The key: always maintain the rook on a rank or file parallel to the enemy king.",
    descriptionRu:
      "Оттесните чёрного короля на последнюю горизонталь, удерживая ладью на отрезающей линии и оппозицию королём.",
    goal: "checkmate",
    goalText: "Checkmate with K+R",
    goalTextRu: "Поставить мат ладьёй и королём",
    category: "KRK",
    difficulty: "beginner",
  },
  {
    id: "lucena",
    title: "Lucena Position",
    titleRu: "Позиция Лусены («Мост»)",
    fen: "1K1k4/1P6/8/8/8/8/r7/4R3 w - - 0 1",
    description:
      "The most important rook endgame technique: White has a pawn on 7th rank, black rook cuts off the white king. Build a 'bridge' to escort the pawn to promotion.",
    descriptionRu:
      "Главный приём ладейного эндшпиля: постройте «мост» ладьёй на 4-й горизонтали, чтобы защитить короля от шахов и провести пешку.",
    goal: "promote",
    goalText: "Promote the pawn to queen",
    goalTextRu: "Провести пешку в ферзи",
    category: "KRPKR",
    difficulty: "advanced",
  },
  {
    id: "philidor",
    title: "Philidor Position — Hold the Draw",
    titleRu: "Позиция Филидора — защита на ничью",
    fen: "4k3/8/8/4PK2/4r3/8/8/4R3 b - - 0 1",
    description:
      "Black must draw with rook vs rook+pawn using the Philidor technique: keep the rook on the 6th rank, then switch to checking from behind. A critical defensive technique.",
    descriptionRu:
      "Классический приём защиты в ладейном эндшпиле: держите ладью по 6-й (3-й) горизонтали, а после хода пешки переходите к шахам с тыла.",
    goal: "draw",
    goalText: "Hold the draw with the Philidor Defense",
    goalTextRu: "Удержать ничью методом Филидора",
    category: "KRPKR",
    difficulty: "advanced",
  },

  // ── Pawn endings ──────────────────────────────────────────────────────────
  {
    id: "kpk-1",
    title: "K+P vs K — Opposition",
    titleRu: "Король и пешка против короля — оппозиция",
    fen: "8/8/8/3k4/3P4/3K4/8/8 w - - 0 1",
    description:
      "King opposition is the key to pawn endgames. White must advance the pawn to promotion while keeping the black king at bay. Learn: take the opposition, escort the pawn.",
    descriptionRu:
      "Оппозиция королей — ключ к пешечным эндшпилям. Ведите короля впереди пешки, захватывайте оппозицию и проведите её в ферзи.",
    goal: "promote",
    goalText: "Promote the pawn",
    goalTextRu: "Провести пешку в ферзи",
    category: "KPK",
    difficulty: "beginner",
  },
  {
    id: "kpk-2",
    title: "K+P vs K — Rook Pawn",
    titleRu: "Крайняя пешка — ничья в углу",
    fen: "8/8/8/8/8/k7/p7/K7 b - - 0 1",
    description:
      "A deceptive position: even with an extra pawn, rook pawns draw with the king trapped in the corner by its own pawn. Black must reach the corner before White captures.",
    descriptionRu:
      "Коварный пешечный эндшпиль с крайней пешкой: если король соперника занял угол превращения, партия заканчивается патом.",
    goal: "draw",
    goalText: "Reach the corner for a draw",
    goalTextRu: "Удержать ничью в углу",
    category: "KPK",
    difficulty: "intermediate",
  },
  {
    id: "kpk-3",
    title: "K+P vs K — Stalemate Trick",
    titleRu: "Крайняя пешка — ловушка пата",
    fen: "7k/8/8/8/8/8/7P/7K w - - 0 1",
    description:
      "White has a rook pawn with the king in the corner. Can White promote or does Black draw? This classic position teaches stalemate avoidance and the correct technique.",
    descriptionRu:
      "Классическая позиция с ладейной пешкой h: учит распознавать патовые мотивы и точно оценивать исход пешечного эндшпиля.",
    goal: "promote",
    goalText: "Promote without stalemating",
    goalTextRu: "Оценить и разыграть позицию без пата",
    category: "KPK",
    difficulty: "intermediate",
  },
  {
    id: "kpk-4",
    title: "Passed Pawn — Key Squares",
    titleRu: "Проходная пешка — ключевые поля",
    fen: "8/8/4k3/8/3P4/8/8/3K4 w - - 0 1",
    description:
      "White's passed pawn needs its king on a 'key square' to be unstoppable. Identify the key squares (c6/d6/e6) and march your king there while Black tries to stop you.",
    descriptionRu:
      "Чтобы провести проходную, король должен занять одно из ключевых полей (c6, d6 или e6). Прорвитесь королём вперёд.",
    goal: "promote",
    goalText: "Promote the passed pawn",
    goalTextRu: "Занять ключевое поле и провести пешку",
    category: "pawn",
    difficulty: "intermediate",
  },
  {
    id: "pawn-breakthrough",
    title: "Pawn Breakthrough",
    titleRu: "Пешечный прорыв",
    fen: "8/ppp5/8/PPP5/8/8/8/4K1k1 w - - 0 1",
    description:
      "White can create a passed pawn with a pawn sacrifice breakthrough (a5xb6 or c5xb6). One pawn will race to promotion. A calculation exercise: find the winning sacrifice.",
    descriptionRu:
      "Классический пешечный прорыв 3 против 3! Найдите жертву пешки, после которой одна из ваших пешек неудержимо пройдёт в ферзи.",
    goal: "promote",
    goalText: "Create and promote a passed pawn",
    goalTextRu: "Совершить прорыв и провести пешку",
    category: "pawn",
    difficulty: "intermediate",
  },
  {
    id: "zugzwang-1",
    title: "Zugzwang — Mutual",
    titleRu: "Взаимный цугцванг",
    fen: "8/8/p1k5/8/8/K7/8/8 w - - 0 1",
    description:
      "Both kings eye the pawn — whoever moves first loses the race. The player who is NOT in zugzwang will win. Can White seize the key tempo?",
    descriptionRu:
      "Борьба за темпы в пешечном эндшпиле: передайте очередь хода сопернику и поставьте его в цугцванг.",
    goal: "technique",
    goalText: "Win the pawn race",
    goalTextRu: "Выиграть борьбу за темп",
    category: "pawn",
    difficulty: "intermediate",
  },

  // ── Bishop endings ────────────────────────────────────────────────────────
  {
    id: "kbk-1",
    title: "K+2B vs K — Bishop Checkmate",
    titleRu: "Мат двумя слонами",
    fen: "8/8/8/8/8/8/2K5/k1B1B3 w - - 0 1",
    description:
      "Two bishops are enough to checkmate: drive the king to a corner using the bishops in tandem. The technique requires precise coordination — avoid stalemate!",
    descriptionRu:
      "Отработайте технику мата двумя слонами: поставьте слонов рядом по соседним диагоналям, оттесните короля в угол и избегайте пата.",
    goal: "checkmate",
    goalText: "Checkmate with two bishops",
    goalTextRu: "Поставить мат двумя слонами",
    category: "KBK",
    difficulty: "intermediate",
  },
  {
    id: "wrong-bishop",
    title: "Wrong Color Bishop",
    titleRu: "Слон «не того цвета» — ничья",
    fen: "8/8/8/8/8/7k/8/6BK b - - 0 1",
    description:
      "K+B(g1) vs K near h-pawn: if the bishop doesn't control the pawn's queening square, White cannot win. Black simply plays king to h1 and h2. A famous theoretical draw.",
    descriptionRu:
      "Известная теоретическая ничья: если цвет слона не совпадает с цветом поля превращения крайней пешки, защищающийся король держит угол.",
    goal: "draw",
    goalText: "Hold the draw — wrong color bishop",
    goalTextRu: "Удержать ничью в углу",
    category: "KBK",
    difficulty: "intermediate",
  },

  // ── Rook endings ──────────────────────────────────────────────────────────
  {
    id: "rook-cut-off",
    title: "Rook Cutoff — Winning Technique",
    titleRu: "Отрезание короля ладьёй",
    fen: "8/8/8/3k4/8/8/3K4/r2R4 w - - 0 1",
    description:
      "White rook cuts off the black king from the passed pawn's file. Maintain the cutoff and march the king to support the passer. A core rook endgame technique.",
    descriptionRu:
      "Отрезайте короля соперника ладьёй и активизируйте своего короля — ключевой принцип ладейных окончаний.",
    goal: "technique",
    goalText: "Activate king and win the position",
    goalTextRu: "Активизировать короля и реализовать перевес",
    category: "rook",
    difficulty: "intermediate",
  },
  {
    id: "rook-active-king",
    title: "Active King in Rook Ending",
    titleRu: "Активный король в ладейном эндшпиле",
    fen: "5r2/8/5k2/8/8/4K3/8/3R4 w - - 0 1",
    description:
      "In rook endings, the active king is decisive. White must activate the king, penetrate, and win material. Rook endings are 80% king activity.",
    descriptionRu:
      "В ладейном эндшпиле активность короля решает всё. Прорвитесь королём и захватите инициативу.",
    goal: "technique",
    goalText: "Activate your king to win",
    goalTextRu: "Захватить инициативу королём",
    category: "rook",
    difficulty: "intermediate",
  },

  // ── Queen vs Pawn ─────────────────────────────────────────────────────────
  {
    id: "qvsp-1",
    title: "Q vs Pawn on 7th — Center Pawn",
    titleRu: "Ферзь против центральной пешки на 7-й",
    fen: "8/3p4/8/8/8/8/2K5/1k4Q1 w - - 0 1",
    description:
      "Queen wins against a d or e pawn on the 7th rank: approach with checks, force the king in front of the pawn, bring your king in, then win. A famous theoretical technique.",
    descriptionRu:
      "Классический приём: шахами загоните короля соперника перед собственной пешкой и шаг за шагом приближайте своего короля.",
    goal: "checkmate",
    goalText: "Win with queen vs pawn",
    goalTextRu: "Выиграть ферзём против пешки",
    category: "queen",
    difficulty: "advanced",
  },
  {
    id: "qvsp-2",
    title: "Q vs Rook Pawn — Drawn!",
    titleRu: "Ферзь против крайней пешки на 7-й — ничья!",
    fen: "8/7p/8/8/8/8/7K/k4Q2 w - - 0 1",
    description:
      "Queen vs a or h pawn on 7th often draws by stalemate! Black keeps the king near the corner. If White isn't careful, the game ends in stalemate. Know this draw.",
    descriptionRu:
      "Ферзь против ладейной или слоновой пешки на предпревращальном поле часто не выигрывает из-за пата, если свой король далеко.",
    goal: "draw",
    goalText: "Navigate the stalemate trap — draw",
    goalTextRu: "Разыграть патовую позицию",
    category: "queen",
    difficulty: "advanced",
  },

  // ── King Activity ────────────────────────────────────────────────────────
  {
    id: "king-march",
    title: "King March in the Endgame",
    titleRu: "Марш короля в эндшпиле",
    fen: "8/5p2/6k1/8/8/6K1/5P2/8 w - - 0 1",
    description:
      "With symmetrical pawns, the player whose king reaches the opponent's pawn first wins. This race decides the game — advance your king directly and calculate the tempos.",
    descriptionRu:
      "При симметричных пешках побеждает тот, чей король первым прорвётся к пешкам соперника. Точно посчитайте темпы.",
    goal: "technique",
    goalText: "Win the king race",
    goalTextRu: "Опередить короля соперника",
    category: "pawn",
    difficulty: "beginner",
  },
  {
    id: "triangulation",
    title: "Triangulation",
    titleRu: "Триангуляция (правило треугольника)",
    fen: "8/8/3k4/3P4/8/3K4/8/8 b - - 0 1",
    description:
      "Triangulation is a key tempo-gaining technique. White's king takes 3 moves to return to its starting square (via a triangle), losing a tempo and reaching the same position but with Black to move.",
    descriptionRu:
      "Триангуляция — способ «передать очередь хода» сопернику: король описывает треугольник и возвращается на исходное поле, ставя соперника в цугцванг.",
    goal: "technique",
    goalText: "Use triangulation to win",
    goalTextRu: "Применить триангуляцию",
    category: "pawn",
    difficulty: "advanced",
  },
];

export const getEndgamesByCategory = (category) =>
  ENDGAMES.filter((e) => e.category === category);

export const getEndgamesByDifficulty = (difficulty) =>
  ENDGAMES.filter((e) => e.difficulty === difficulty);

export const ENDGAME_CATEGORIES = [
  { value: "all", label: "All Categories" },
  { value: "KQK", label: "K+Q vs K" },
  { value: "KRK", label: "K+R vs K" },
  { value: "KPK", label: "K+P vs K" },
  { value: "KBK", label: "K+B vs K" },
  { value: "KRPKR", label: "R+P vs R" },
  { value: "pawn", label: "Pawn Endings" },
  { value: "rook", label: "Rook Endings" },
  { value: "queen", label: "Queen Endings" },
];
