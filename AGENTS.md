# AGENTS.md

Instructions for AI coding agents working in this repository. `CLAUDE.md` and `VIBE.md` are symlinks to this file; `.claude/` and `.vibe/` are symlinks to `.agents/`.

## Project Overview

**Foss Kulli** is a minimalist sticky-notes SPA/PWA for desktop and mobile browsers. Users type or paste anywhere on a virtual whiteboard to create colorful sticky notes; notes can be edited, dragged, stacked, searched, and deleted. All data stays in the browser's localStorage — no accounts, no cloud, no tracking.

- Interaction model: typing spawns a note (Enter accepts, Esc/click-away discards); paste creates a note from the clipboard; selecting a note reveals edit/drag handles (bottom right) and a delete handle (bottom left); dragging a note onto another stacks them (toggle stack / unstack / merge handles appear).
- Feature planning details: `.agents/rules/application-description.md`.

## Tech Stack

- Alpine.js (reactive UI, `x-data` viewmodels), Tailwind CSS (CDN), Google Material Design
- Vanilla ES6+ classes, no build step for the app itself
- localStorage persistence, Service Worker (`sw.js`) + `manifest.json` for PWA/offline
- Vitest + jsdom for tests (real Alpine.js in integration tests)

## Commands

```bash
npm ci              # install dev dependencies
npm test            # vitest run (unit + integration)
npm run test:watch  # vitest watch mode
npm run test:coverage

# Run the app: any static server, e.g.
python -m http.server 8080   # or: npx serve

./generate-icons.sh          # regenerate PWA PNGs from SVGs (requires ImageMagick)
```

Deployment guide: `docs/PWA-DEPLOYMENT.md`.

## Architecture (MVVM + IoC)

- **IoC**: `js/app.js` is the composition root / IoC container. All instantiation happens in `Alpine.init` logic via anonymous lazy factory functions. Dependencies are injected as constructor parameters — no service locator, no globals.
- **Models** (`js/models/mdl-*.js`): persisted data, e.g. `MdlStickyNote` (id, text, x, y, timestamp).
- **Services** (`js/services/srv-*.js`): e.g. `SrvLocalStorage` — repository-pattern abstraction over localStorage.
- **ViewModels** (`js/viewmodels/vm-*.js`): ES6 classes bound via Alpine `x-data`; all implement Alpine's `init()`. Component pattern: a root viewmodel holds sub-viewmodels in public properties or lists (`x-for`); use Alpine's template mechanism for lazily created sub-viewmodels.
  - `VmWhiteBoard` — main viewmodel: notes, editing, moving, layout, search, keyboard/paste handlers; depends on `SrvLocalStorage`.
  - `VmStickyNote` — wraps a `MdlStickyNote`, adds display state.
  - `VmDom` — reactive viewport/layout state; the only place for DOM access helpers.
  - `VmPwa` — service worker, install prompt, network status.
- **View**: HTML lives only in `index.html` (and HTML files), bound to public viewmodel properties; events via `x-on`/`@` shorthands forwarded to viewmodel methods; inputs bound to public properties.
- **Layout**: notes have a stored position (`model.x/y`) and a displayed position (`left/top`). Auto-layout by creation order until a note is moved by hand; search and narrow viewports only affect displayed positions, never stored ones.

## Coding Rules

### Do

- kebab-case file names; ES6 classes.
- Naming: `VmViewModelName` → `viewmodels/view-model-name.js`, `SrvServiceName` → `services/service-name.js`, `MdlModelName` → `models/model-name.js`.
- Public reactive viewmodel properties must be **direct instance properties** (not getter/setter) for Alpine reactivity; computed/derived values may use getters.
- Inject all class dependencies via constructor parameters (resources and configuration included).
- Create HTML elements only in HTML files; for dynamic elements, declare them statically and toggle visibility/data via viewmodel bindings (`x-show`).
- Use semantic methods from `VmDom` for DOM access (extend `VmDom` if a method is missing) — never direct `querySelector` in other classes.
- Implement all events via Alpine mechanisms.

### Don't

- No `window` references in classes; no globals via `window`/`document` augmentation.
- No HTML element creation inside viewmodels.
- No access to public static members of other classes.
- Never reorder arrays in Alpine `x-for` loops during editing (no remove/push mid-edit) — hide with `x-show` instead.

## Repository Conventions

- `.agents/` is the shared agent-config home (skills, rules). `.agents/rules/` holds the detailed rule files (Windsurf-compatible frontmatter); this file is the canonical cross-tool summary — keep them in sync when changing conventions.
- Tests live in `tests/` (unit + integration). Run `npm test` before committing changes.
- MIT licensed; no backend, no tracking, privacy-first — don't introduce network calls or analytics.
