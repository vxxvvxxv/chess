# Chess King — Documentation & Reports

[← Back to main README](../README.md)

## Interactive HTML Reports (`docs/reports/`)

> **Tip:** GitHub renders `.html` files in the repository view as raw source code. To explore the interactive widgets, theme switchers, SVG architecture diagrams, and Click-to-Zoom mockups, clone the repo and open the `.html` files locally in your browser (all relative links and images in `docs/reports/` work offline).

### Features & Backend Architecture
- **[Features from 9 Themes & Backend Architecture Report](reports/theme_features_and_backend_architecture_report.html)** — comparison of proposed features vs. current `src/`, live interactive prototypes (Stockfish WDL bar, MultiPV-3, Quick AI Chips, Focus Mode, 5-axis SVG Weakness Radar, Activity Heatmap), Local-First vs. Backend architecture diagrams, and a 3-stage roadmap.

### UI Audit & 9 Design Theme Concepts
- **[Light Theme Audit & 9 Design Alternatives Hub](reports/theme_audit_and_design_alternatives_hub.html)** — WCAG contrast audit summary and overview of all 9 visual design themes implemented on branch `feat/nine-design-themes`:
  - **[1 · Classic & Editorial](reports/design_alternatives_1_classic_editorial.html)** — `1A` Walnut Atelier, `1B` Swiss Forest, `1C` GM Broadcast
  - **[2 · Modern Minimal & Focus](reports/design_alternatives_2_modern_minimal.html)** — `2A` Linear Precision, `2B` Apple Porcelain, `2C` Calm Paper
  - **[3 · Coaching & Bento](reports/design_alternatives_3_coaching_bento.html)** — `3A` Nordic Bento, `3B` Tactile Academy, `3C` Neo-Bauhaus

## AI Token Usage & Call Catalog

- **[ai-token-usage.md](ai-token-usage.md)** — auto-generated catalog and Mermaid diagram of all LLM API calls and token budgets, backed by [ai-usage-catalog.json](ai-usage-catalog.json).

To regenerate or validate the AI usage documentation:

```bash
pnpm run docs:ai-diagram
pnpm run docs:ai-diagram:check
```
