<div align="center">

# ♟️ Chess King

### AI-Powered Chess Coach in Your Browser

Train like a Grandmaster using **Stockfish 19 (WASM) + AI Coaching (Gemini, OpenAI & Claude)**.  
Analyze positions, track W/L/D stats, drill your personal blunders with **SM-2 Spaced Repetition**, study openings with Lichess Explorer, and get **human-like explanations** for every move.

No installation. No backend required. Runs locally in your browser.

⭐ **If you like this project, please consider starring the repository.**

---

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)](https://vite.dev)
[![Stockfish](https://img.shields.io/badge/Stockfish-19_WASM-008000?logo=chess&logoColor=white)](https://stockfishchess.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38B2AC?logo=tailwind-css&logoColor=white)](https://tailwindcss.com)
[![pnpm](https://img.shields.io/badge/pnpm-12-F69220?logo=pnpm&logoColor=white)](https://pnpm.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

</div>

---

# ♟️ About Chess King

**Chess King** is a local-first, AI-powered chess training platform designed to help players understand chess deeply rather than just memorize moves.

Most chess apps show the **best move**.  
**Chess King explains *why* it is the best move — and turns your own mistakes into a structured training plan.**

By combining **Stockfish 19 WebAssembly** with **modern LLMs**, **SM-2 Spaced Repetition**, and **IndexedDB persistence**, the application works like a real personal chess coach entirely in your browser.

---

# 🚀 Key Highlights

- ♟ **Stockfish 19 running locally in-browser (WASM)** — full-game review, Multi-PV lines, threat detection, and interactive variation playback.
- 🧠 **Personal Chess Coach (`CoachDashboard`)** — game history, W/L/D statistics, ELO trend, weakness breakdown by tactical motif, and a **Personal Blunder Vault** powered by **SM-2 Spaced Repetition (SRS)**.
- 🎯 **Interactive Blunder Drills & Sparring** — up to 3 attempts per mistake, Stockfish verification of strong alternatives (`≤ 35 cp`), 2-step hints, deterministic zero-token explanations, Punishment vs. Best line replay, and **"Play vs Stockfish" sparring** from the exact blunder position.
- 💾 **Portable JSON Backup (Export / Import)** — transfer your entire coaching history, saved games, Blunder Vault, SRS intervals, and preferences between devices (Merge or Replace mode; **strictly zero API keys** in exports).
- 📚 **Lichess Opening Explorer** — Masters & Lichess database statistics with WDL win-rate bars and Personal API Token support.
- 🤖 **AI Chess Coach (Gemini, OpenAI, Claude)** — conversational analysis, clickable SAN moves that preview lines directly on the board, and optional voice narration (Web Speech API or local offline Piper / Edge TTS).
- 🎨 **System / Light / Dark + 10 Visual Design Themes** — WCAG-audited light & dark parity with harmonized chessboard palettes (Default + 9 researched themes across Classic, Minimal, and Coaching styles on `feat/nine-design-themes`).
- 🌍 **Full RU / EN Localization** — instant interface & coach language switching.

---

# 📸 Screenshots

<table>
  <tr>
    <td align="center">
      <img src="pics/s1.png" alt="Live Game with AI Coach" width="100%"/>
      <br/><sub><b>Live Game with AI Coach Panel</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="pics/s2.png" alt="Training Mode" width="100%"/>
      <br/><sub><b>Training Mode — Puzzles, Openings & Endgames</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="pics/s3.png" alt="Engine Analysis Panel" width="100%"/>
      <br/><sub><b>Deep Engine Analysis with Best Move, Hints & Position Analysis</b></sub>
    </td>
  </tr>
</table>

---

# 🤖 AI Coaching Engine

Chess King includes a conversational AI coach designed to guide players through positions like a human trainer:

- **Real-time & on-demand AI explanations** with skill-level (ELO) adaptation
- **Clickable SAN moves** inside AI responses to preview variations right on the board
- **Deterministic zero-token explanations** for common tactical blunders before calling an LLM
- **Voice coaching (TTS):** browser Web Speech API out of the box, plus optional local offline **Piper / Edge TTS** in dev mode

See [docs/ai-token-usage.md](docs/ai-token-usage.md) for the complete map of AI calls and token usage.

---

# ♟️ Stockfish 19 Integration

The project ships with **Stockfish 19 lite single-threaded WebAssembly** (`public/stockfish-19-lite-single.{js,wasm}`), running inside a dedicated Web Worker with serialized UCI queuing:

- **Multi-PV analysis** & best move arrows
- **Real-time evaluation bar** with `±1..±4` pawn ticks
- **Full-game review** with accuracy %, ACPL, estimated ELO, and move quality badges (`!!`, `★`, `!`, `✓`, `?!`, `?`, `??`)
- **Threat detection** & live variation explorer

All engine calculations run **100% locally in your browser** with zero server latency.

---

# 🎓 Training Modules

### Personal Blunder Vault & Review Mode (SM-2 SRS)
Automatically captures your mistakes and blunders after game analysis, classifies tactical motifs (hanging pieces, missed mates, back-rank issues, forks/pins, etc.), and schedules reviews using **SM-2 Spaced Repetition**:
- Up to 3 attempts with Stockfish strong-alternative verification
- 2-step progressive hints (highlight piece → reveal best move)
- Interactive **Punishment line** vs. **Best line** playback
- One-click **Play vs Stockfish** sparring from the critical position

### Tactical Puzzles
- 44 curated tactical puzzles with motif detection and guided hints

### Opening Drill & Lichess Explorer
- 54 curated opening lines with ECO recognition and interactive move-by-move walkthroughs
- Integrated Lichess Masters & Lichess Games Explorer (supports personal Lichess API token)

### Endgame Training
- 21 classic endgame scenarios with engine-verified practice

---

# 🛠 Board, Themes & Gameplay Features

- Drag-and-drop & click-to-move input, legal move hints, premoves, and right-click arrows
- Captured pieces aligned to the board with clean material advantage indicators
- Move history sidebar with PGN export, annotations, and position setup via FEN
- Game clock with configurable time controls
- Rolling autosave, manual game saves, W/L/D history, and full JSON backup in IndexedDB
- **Tri-state Theme Mode** (**System / Light / Dark**) + **10 visual design presets** with matching board palettes
- Play against **Stockfish 19** (3 difficulty levels), a **custom Minimax AI**, or **2-player Manual** mode

---

# ⚙️ Getting Started

## Prerequisites

- **Node.js 22+**
- **pnpm 12+** (`corepack enable` or `npm i -g pnpm`)

## Installation

Clone the repository:

```bash
git clone https://github.com/vxxvvxxv/chess.git
cd chess
```

Install dependencies:

```bash
pnpm install
```

Start the development server:

```bash
pnpm dev
```

Open:

```
http://localhost:5173
```

---

# 🔑 Environment Variables & Local Setup

You can configure API keys directly in the **Settings** dialog inside the app (saved only in your browser's `localStorage`), or optionally provide them in a local `.env` file during development:

```env
VITE_GOOGLE_AI_API_KEY=your_google_gemini_api_key
VITE_OPENAI_API_KEY=your_openai_api_key
VITE_LICHESS_TOKEN=lip_your_lichess_personal_api_token
```

> **Note:** Chess King works **100% offline** for Stockfish 19 analysis, playing, puzzles, opening drills, Blunder Vault SRS, and JSON backups without any API keys.

### Optional: Local Offline Piper TTS Model

```bash
pnpm run tts:model
```

---

# 🧪 Testing & Quality Scripts

```bash
pnpm exec vitest run          # Run full unit test suite (47 test files, 729 tests)
pnpm test                     # Watch mode
pnpm lint                     # ESLint check
pnpm run docs:ai-diagram:check # Verify docs/ai-token-usage.md is in sync
```

---

# 🏗 Build & GitHub Pages Deployment

```bash
pnpm build
pnpm preview
```

The production build is configured with `base: '/chess/'` in [vite.config.js](vite.config.js) so `dist/` deploys cleanly to GitHub Pages.

### Automated GitHub Pages Workflow

This repository includes [.github/workflows/deploy.yml](.github/workflows/deploy.yml) powered by **pnpm 12 + Node 22**, which deploys `dist/` on every push to `main` (and via manual `workflow_dispatch`).

To enable it on GitHub:

1. Ensure the repository is **Public** (required for free GitHub Pages).
2. Go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Push to `main` or trigger **Actions → Deploy to GitHub Pages → Run workflow**.

> **Static Hosting Note:** On GitHub Pages, everything runs directly in the browser (Stockfish 19 WASM, all themes, Coach Dashboard, Blunder Vault SRS, JSON backup, Gemini/OpenAI, Lichess Explorer with token, Web Speech TTS). Only dev-server middleware features (`vite-local-api-plugin.js`: local Piper/Edge TTS and the Claude CORS proxy) require running locally with `pnpm dev`.

---

# 🧠 Tech Stack

| Layer            | Technology                                  |
| ---------------- | ------------------------------------------- |
| Frontend         | React 19 + Vite 7                           |
| Package Manager  | pnpm 12                                     |
| Styling          | Tailwind CSS 4 + Radix UI                   |
| Chess Logic      | chess.js                                    |
| Chess Board      | react-chessboard                            |
| Engine           | Stockfish 19 (WASM) + custom Minimax engine |
| AI Providers     | Google Gemini, OpenAI, Claude (local proxy) |
| State Management | Zustand + React Hooks                       |
| Storage          | IndexedDB (`games`, `gameStats`, `blunders`, `progress`) |
| Testing          | Vitest 4 + Testing Library + happy-dom      |

---

# 📂 Project Structure

```
chess/
├── .github/workflows/
│   └── deploy.yml                  # GitHub Pages CI/CD (pnpm + Node 22)
├── docs/                           # Documentation, AI usage map & HTML design/architecture reports
├── public/
│   ├── stockfish-19-lite-single.js
│   └── stockfish-19-lite-single.wasm
└── src/
    ├── components/
    │   ├── board-panel.jsx
    │   ├── chat-panel.jsx
    │   ├── coach-dashboard.jsx
    │   ├── control-bar.jsx
    │   ├── game-report-dialog.jsx
    │   ├── opening-explorer-panel.jsx
    │   ├── training-panel.jsx
    │   ├── puzzle-mode.jsx
    │   ├── opening-drill-mode.jsx
    │   ├── endgame-mode.jsx
    │   └── blunder-review-mode.jsx
    ├── hooks/
    │   ├── use-dark-mode.js
    │   ├── use-engine-coach.js
    │   ├── use-ai-chat.js
    │   ├── use-opening-explorer.js
    │   └── use-chess-clock.js
    ├── lib/
    │   ├── stockfish.js
    │   ├── analyzer.js
    │   ├── blunder-classifier.js
    │   ├── srs.js
    │   ├── coach-analytics.js
    │   ├── coach-backup.js
    │   ├── design-themes.js
    │   ├── i18n.js
    │   ├── db.js
    │   └── openings.js
    ├── store/
    └── data/
```

For architecture analysis, feature catalogs, and interactive design reports, see **[docs/README.md](docs/README.md)**.

---

# 🗺 Roadmap

- [x] Stockfish 19 WASM engine upgrade
- [x] Lichess Opening Explorer with WDL bars & personal token support
- [x] Personal Chess Coach (W/L/D history, ELO estimation, Blunder Vault SM-2 SRS, JSON backup)
- [x] System / Light / Dark modes & 10 visual design themes (`feat/nine-design-themes`)
- [ ] Stockfish `UCI_ShowWDL` live Win/Draw/Loss bar
- [ ] Focus / Zen Mode & Quick AI prompt chips
- [ ] Game import by username from Lichess / Chess.com
- [ ] 5-axis SVG Weakness Radar & Activity Heatmap in Coach Dashboard
- [ ] Optional cloud sync for portable JSON backups

---

# 🤝 Contributing

Contributions are welcome!

1. Fork the repository
2. Create a feature branch
3. Run `pnpm exec vitest run` and `pnpm build`
4. Submit a pull request

---

# 📜 License

MIT License

© Shudipto Trafder

---

<div align="center">

Built with ♟️, AI, and a lot of ☕

**Stop memorizing moves. Start understanding chess.**

</div>
