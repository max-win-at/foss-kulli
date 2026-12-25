# Plan: Color Presets, Color Filter & Pinning

Status: **IMPLEMENTED — all steps done, tests green (see §9 for implementation notes)**

## 1. Goal

Let the user give each sticky note a color from a preset palette, filter the
board by one or more of those colors (combinable with the existing text search),
and pin notes so they are exempt from filtering.

User stories:

- As a user, I select a note and tap a color swatch to recolor it; the color is
  persisted with the note.
- As a user, I open the search popup and toggle color chips; only notes with the
  selected colors are shown, laid out like search results.
- As a user, I combine text search and color filter (AND): "apple" + pink shows
  only pink notes containing "apple".
- Existing notes (stored without a color) keep working and render as today's
  yellow.
- As a user, I pin a note so it stays on the board no matter which filter or
  search is active; a small pin icon marks it.
- As a user, notes I create while a filter is active are pinned automatically,
  so they never disappear on confirmation.

## 2. Current state (relevant facts)

- All notes are hard-coded yellow: `.sticky-note { background: #ffeb3b }` in
  `css/styles.css`. `--note-bg` exists in `:root` but is unused.
- `MdlStickyNote` persists `id, text, x, y, createdAt, deleted, placed, z` — no
  color. `SrvLocalStorage.saveNotes()` serializes whole model objects, so a new
  field needs **no storage-service changes** and is backward/forward compatible.
- `VmStickyNote` wraps the model; display-only state (`left/top`) lives there.
- `VmWhiteBoard` owns search (`searchQuery`, `matchesSearch`, `isNoteVisible`,
  `layoutNotes`) and the selected-note menu (delete + drag FABs). Search results
  flow from the board start, newest first; stored positions are never touched by
  temporary layouts.
- `app.js` is the IoC root: config objects + lazy `stickyNoteFactory` closure.
- Search popup: `min-width: 280px`, input + clear button + "No matching notes".
  `closePopups()` clears the search so notes never stay hidden without a visible
  reason.
- Rules that constrain the design: HTML only in `index.html` (dynamic lists via
  Alpine `x-for` templates), no element creation in viewmodels, DI via
  constructor, no `window` in classes, `VmDom` for DOM access, never reorder
  `x-for` arrays mid-edit (hide via `x-show`).

## 3. Design

### 3.1 Preset catalog (configuration, injected)

A fixed palette defined once in `js/app.js` and injected — presets are
configuration, not persisted data, so no new model/service is needed.

```js
const colorPresets = [
  { id: "yellow", label: "Yellow", color: "#ffeb3b" }, // default, today's look
  { id: "orange", label: "Orange", color: "#ffb74d" },
  { id: "pink",   label: "Pink",   color: "#f48fb1" },
  { id: "purple", label: "Purple", color: "#ce93d8" },
  { id: "blue",   label: "Blue",   color: "#81d4fa" },
  { id: "green",  label: "Green",  color: "#a5d6a7" },
];
```

(Material 200/300 tones — dark text stays readable.) The default color id goes
into `whiteBoardConfig` (`defaultColor: "yellow"`).

Notes store the **preset id**, not the hex value: small storage, and the palette
can evolve without rewriting stored notes. Unknown/missing ids fall back to the
default at display time (defensive against future palette changes).

### 3.2 Model & viewmodel changes

- `MdlStickyNote`: new trailing constructor params `color = null` (preset id,
  null = default) and `pinned = false`. Positional params stay consistent with
  the existing 8-arg constructor.
- `app.js` `stickyNoteFactory`: pass `data.color` and `data.pinned` into the
  model; inject `colorPresets` + default into `VmStickyNote`.
- `VmStickyNote(model, colorPresets, defaultColorId)`:
  - `get colorId()` → `model.color` if it is a known preset, else default.
  - `get backgroundColor()` → hex of `colorId` (single lookup, used by views).
  - `get pinned()` → `model.pinned`.
- `VmWhiteBoard(stickyNoteFactory, srvLocalStorage, vmDom, config, colorPresets)`:
  - `this.colorPresets = colorPresets` (public, for `x-for` in the view).
  - `this.colorFilter = []` (public reactive array of preset ids; empty = off).
  - `setColor(presetId)` — only while a note is selected (`editingNote`, not
    deleting); validates the id, sets `editingNote.model.color`, `save()`.
    Editing stays open (swatches use `@mousedown.prevent` like the existing
    menu FABs, so the editor doesn't blur/confirm).
  - `toggleColorFilter(presetId)` / `clearColorFilter()` — replace the array
    immutably, then `layoutNotes()` (same pattern as `clearSearch`).
  - `get isFilteringByColor()` → `colorFilter.length > 0`.
  - `matchesColorFilter(note)` → true when filter empty, else
    `colorFilter.includes(note.colorId)`.
  - `matchesFilters(note)` = `note.pinned || (matchesSearch(note) &&
    matchesColorFilter(note))` — pinned notes are exempt from filtering (§3.5);
    used by `isNoteVisible`, `layoutNotes`, and the empty-results getter
    (`hasNoSearchResults` → renamed `hasNoFilterResults`, binding updated).
  - `init()`: add `$watch("colorFilter", () => this.layoutNotes())` next to the
    existing `searchQuery` watch.
  - `get isFilteringActive()` → `isSearching || isFilteringByColor`.
  - `togglePin()` — while a note is selected (not deleting): flip
    `editingNote.model.pinned`, `save()`, editing stays open (§3.5).
  - `_addNote()` passes `pinned: this.isFilteringActive` to the factory → notes
    created while any filter is on are auto-pinned (§3.5).
  - `get isFilterEmpty()` → filter active, not editing, and no visible note
    matches (pinned notes count as matching; drives the board empty state,
    §3.6).
  - `closePopups()` keeps clearing the **text search only** — the color filter
    survives popup close (decision D3). The FAB badge makes the active filter
    visible; clearing happens in the popup or via the board empty state.

### 3.3 Rendering note colors

- `getNotePosition(note)` style object gains `"--note-bg": note.backgroundColor`;
  `editorPosition` gains the same for the editing card. (Style objects are
  already the established pattern — Alpine replaces the whole style attribute.)
- CSS: `.sticky-note { background: var(--note-bg, #ffeb3b); }` — fallback keeps
  old behavior if the binding is ever absent.
- The note stack / empty-state affordance stays yellow (it represents "new
  note", not an existing one).

### 3.4 Applying a color — selected-note menu

Add a swatch row to the existing `.selected-note-menu` (below the FAB row,
which gains a pin button — §3.5; the menu is 180px wide, 6 × 24px swatches +
gaps fit):

```html
<div class="note-color-swatches" :class="{ invisible: isDragging }">
  <template x-for="preset in colorPresets" :key="preset.id">
    <button class="color-swatch"
      :style="{ background: preset.color }"
      :class="{ active: editingNote && editingNote.colorId === preset.id }"
      :aria-label="'Set note color to ' + preset.label"
      :aria-pressed="editingNote && editingNote.colorId === preset.id"
      @mousedown.prevent @click.stop="setColor(preset.id)"></button>
  </template>
</div>
```

- One tap recolors the selected note; active swatch gets a ring/check.
- Hidden while dragging (rule: only the drag handle stays visible during drag —
  same `.invisible` treatment as the delete FAB).
- `menuPosition` is unchanged (menu grows downward, below the note).
- Alternative considered: a `palette` FAB opening a picker popup — extra tap,
  more state; see open questions.

### 3.5 Pinning notes

A pin means "always on the board": pinned notes are exempt from filtering, and
notes created while a filter is active are pinned automatically.

**Pin control — third FAB in the selected-note menu**

- FAB row becomes delete · pin · drag (3 × 56px = 168px, fits the 180px menu
  with `space-between`). Delete stays leftmost, drag rightmost.
- Icons: `keep` (pinned) / `keep_off` (unpinned) — both exist in the classic
  Material Icons font the app loads; `push_pin` is Material-Symbols-only and
  would render as a missing glyph. `aria-pressed` + "Pin note"/"Unpin note".
- Hidden while dragging, like the delete FAB and the swatches.

```html
<button class="fab action-fab btn-pin"
  :class="{ invisible: isDragging }"
  @mousedown.prevent @click.stop="togglePin()"
  :aria-label="editingNote && editingNote.pinned ? 'Unpin note' : 'Pin note'"
  :aria-pressed="editingNote && editingNote.pinned">
  <span class="material-icons"
    x-text="editingNote && editingNote.pinned ? 'keep' : 'keep_off'">keep_off</span>
</button>
```

**Pin indicator on the note card**

- Small `keep` icon in the date header (header becomes a flex row,
  icon `x-show="note.pinned"`) so pinned notes are recognizable without
  selecting them. The editing card shows pin state via the FAB icon alone.

**Exemption semantics (decided D5)**

- Pinned notes stay visible under **both** text search and color filter
  (`matchesFilters` short-circuits on `pinned`).
- Empty states (`hasNoFilterResults`, `isFilterEmpty`) count pinned notes as
  visible, so "No matching notes" / the board empty state only appear when the
  board is truly empty.
- Alternative considered and rejected: exempt from the color filter only.

**Auto-pin on creation**

- `_addNote()` passes `pinned: this.isFilteringActive` to the factory. Covers
  typed notes (`startEditing`) and pasted notes (`createNote`); editing an
  existing note never changes its pin.
- Result: a note created under an active filter survives confirmation instead
  of vanishing. Cancelled drafts disappear as before (pin state is moot).
- Auto-pin applies to any active filter (search or color), matching the
  exemption scope. The user can unpin later via the menu.

**Layout under a filter**

- Filtered flow order: **pinned first, then matches**, each group newest first
  (sort: `pinned` desc, then `createdAt` desc).
- Without a filter, layout is unchanged — pinning does not reorder an arranged
  or creation-ordered board (pin-to-top outside filtering is out of scope, §8).
- Unpinning a note that doesn't match the active filter hides it after
  confirmation; the editing card stays visible while editing.

### 3.6 Filtering by color — search popup

Add a chip row under the search input in `.popup-search` (280px fits 6 chips):

```html
<div class="color-filter" role="group" aria-label="Filter by color">
  <template x-for="preset in colorPresets" :key="preset.id">
    <button class="color-filter-chip"
      :style="{ background: preset.color }"
      :class="{ active: colorFilter.includes(preset.id) }"
      :aria-pressed="colorFilter.includes(preset.id)"
      :aria-label="'Filter ' + preset.label"
      @click="toggleColorFilter(preset.id)"></button>
  </template>
  <button class="search-clear-btn" x-show="isFilteringByColor"
    @click="clearColorFilter()" aria-label="Clear color filter">
    <span class="material-icons">close</span>
  </button>
</div>
```

Semantics (proposed):

- **Multi-select, OR** between colors; **AND** with the text query. Pinned
  notes are exempt (§3.5).
- Filtered notes flow from the board start: **pinned first, then matches**, each
  group newest first (`layoutNotes` branch becomes `isFilteringActive`). Stored
  positions are never modified; clearing the filter restores the arranged/flow
  layout.
- Empty state: "No matching notes" only when nothing is visible (pinned notes
  count as visible).
- **Lifetime (decided D3): persistent within the session.** The filter survives
  closing the popup (Esc, click-away, toggle). `closePopups()` clears only the
  text search. To keep hidden notes explainable:
  - **Search FAB badge:** a small count badge on `.fab-search` whenever
    `isFilteringByColor` (e.g. "2" for two active colors), via a statically
    declared `<span class="fab-badge" x-show="isFilteringByColor"
    x-text="colorFilter.length">`. The FAB's `aria-label` reflects the active
    filter. Opening the popup shows the active chips + clear button.
  - **Board empty state:** when the filter hides *all* notes (`isFilterEmpty` —
    impossible while any pinned note exists), show a "No notes match the
    filter" message with a "Clear filter" button (static element,
    `x-show`-toggled). The regular "Start typing…" hint stays suppressed
    because `visibleNotes` still counts filtered-out notes.
  - Not persisted across reloads — session state only, like `searchQuery`
    (reload persistence remains out of scope, §8).
- Opening the popup confirms editing first (existing `toggleSearch` behavior —
  unchanged).
- Note creation under a filter: auto-pinned (§3.5), so a freshly created note
  never vanishes on confirm. The editing card itself is always visible while
  editing.

### 3.7 Persistence, multi-tab, trash

- `save()` already serializes whole models → color and pinned persist with zero
  service changes; `moveToTrash` keeps both too.
- `onStorageChange` rehydrates via the factory → both survive cross-tab sync.
- Migration: notes without `color`/`pinned` load as null/false → default yellow,
  unpinned. No migration code, no storage-key change.

### 3.8 PWA

- No new asset files (palette lives in `app.js`) → only bump `CACHE_NAME` in
  `sw.js` (`foss-kulli-v4` → `v5`) so clients pick up changed files.

## 4. Files touched

| File | Change |
| --- | --- |
| `js/app.js` | `colorPresets` config, `defaultColor`, factory + ctor injection |
| `js/models/mdl-sticky-note.js` | `color` + `pinned` fields (trailing ctor params) |
| `js/viewmodels/vm-sticky-note.js` | palette injection, `colorId` / `backgroundColor` / `pinned` getters |
| `js/viewmodels/vm-white-board.js` | `colorFilter`, `setColor`, `togglePin`, auto-pin in `_addNote`, matching with pin exemption, pinned-first flow layout, watch, `isFilterEmpty`, popup-close keeps filter |
| `index.html` | swatch row + pin FAB in selected-note menu, pin indicator in note header, chip row in search popup, `--note-bg` bindings, empty-state rename, FAB badge, board-level filter-empty state |
| `css/styles.css` | `.sticky-note` background var, swatch/chip styles, pin FAB + header indicator, active/invisible states, `.fab-badge`, filter-empty state |
| `sw.js` | cache version bump |
| `tests/*` | new unit + integration cases; update ctor call sites |
| `.agents/rules/application-description.md`, `README.md` | document the feature |

## 5. Implementation steps (each step green before the next)

1. **Data layer**: model `color` + `pinned`, palette config, `VmStickyNote`
   getters, factory wiring + unit tests (defaults, unknown-id fallback,
   round-trip).
2. **Rendering**: `--note-bg` style bindings + pin header indicator + CSS +
   integration tests (stored color/pin render; legacy notes render yellow,
   unpinned).
3. **Apply color**: `setColor` + swatch row + tests (recolor persists across
   reload, editing stays open, hidden while dragging, invalid id ignored).
4. **Manual pin**: `togglePin` + pin FAB + tests (pin persists across reload,
   editing stays open, indicator shows, hidden while dragging).
5. **Filter logic**: `colorFilter` state, matching with pin exemption, auto-pin
   on creation, pinned-first flow, watch + unit tests (OR/AND semantics,
   exemption truth table, flow order, stored positions untouched, clear
   restores layout, cross-tab hydration).
6. **Filter UI**: chip row, clear button, popup empty state + integration tests
   (toggle filters board, combined with search, no-match message, pinned notes
   stay visible).
7. **Persistent-filter affordances**: FAB badge + board-level filter-empty state
   with clear button + integration tests (filter survives popup close/Esc/
   click-away, badge count, all-hidden empty state, clearing restores board).
8. **Polish & ship**: `sw.js` bump, docs, full `npm test`, manual check on
   narrow viewport (3-FAB menu, popup, badge fit).

## 6. Test plan (highlights)

- Unit `MdlStickyNote`: color defaults to null, pinned to false; explicit
  values retained.
- Unit `VmStickyNote`: `colorId`/`backgroundColor` for known, null, unknown ids;
  `pinned` passthrough.
- Unit `VmWhiteBoard`: `setColor`/`togglePin` save + keep editing; `_addNote`
  auto-pins iff search or color filter is active (typed and paste paths);
  filter toggling is immutable; `matchesFilters` truth table (query × color ×
  pinned); filtered flow = pinned first then matches, each newest-first, and
  never writes `model.x/y`; unfiltered layout ignores pin; unpin under filter
  hides after confirm; `closePopups` clears search but **keeps** the color
  filter; `isFilterEmpty` false while pinned notes exist; storage event keeps
  color + pin.
- Unit `SrvLocalStorage`: round-trip including `color` and `pinned` (generic
  today, pin it).
- Integration (real Alpine): recolor via swatch → reload → color kept; legacy
  note without color → yellow; pin via FAB → header indicator → reload keeps
  pin; filter active → pinned note stays while others hide; type/paste under
  filter → auto-pinned and visible after confirm; unpin → filtered out; chip
  filter shows only matching notes; text + color combined; "No matching notes";
  filter + badge survive popup close, Esc and click-away; badge shows
  active-color count; all-hidden board shows the filter-empty state and its
  clear button restores the board; reload resets the filter (session-only);
  drag with swatches + pin FAB present (both hidden while dragging); zero
  console errors (existing `afterEach` guard).
- Existing suites: update constructor call sites for the new injected params.

## 7. Decisions (reviewed with user)

- **D1 — Palette scope:** fixed 6-color catalog, injected config. ✔
- **D2 — Picker UI:** swatch row directly in the selected-note menu. ✔
- **D3 — Filter lifetime:** persistent within the session + count badge on the
  search FAB; board-level empty state with clear button when everything is
  filtered out. (Changed from the original "clears with popup" proposal.) ✔
- **D4 — New-note default:** always default yellow. ✔
- **D5 — Pin feature (user request):** pinned notes are exempt from filtering;
  note creation while a filter is active auto-pins the note. Confirmed
  semantics: exemption covers **both** text search and color filter; filtered
  flow shows **pinned first** (each group newest first); pin control is a
  **third menu FAB** (`keep`/`keep_off`) plus a header indicator. ✔
- Filter semantics (multi-select OR, AND with text) and storing preset ids as
  proposed in §3 — no objection raised.

## 8. Out of scope (v1)

- Custom/user-defined palettes, per-note arbitrary hex colors.
- Persisting the active filter across reloads/sessions (it survives popup
  close, but a page reload resets it).
- Color-based stacking/merge rules, sorting by color, color statistics.
- Pin-to-top ordering on the unfiltered board; pin-based sorting/grouping
  outside filtering.
- Theming the board/background itself.

## 9. Implementation notes (deviations discovered while building)

- **Auto-pin scope in practice:** creation paths are blocked while the search
  popup is open (keydown/paste ignored), and `startEditing` closes the popup
  (clearing the text search) before the note is added. So only the persistent
  **color filter** can be active at creation time — auto-pin keys off
  `isFilteringActive` at `_addNote`, which satisfies the requirement for every
  reachable state. Covered by a unit test documenting the interaction.
- **Board empty-state button** is labeled "Clear filters" and calls
  `clearFilters()` (clears text search *and* color filter), so it also works
  when the empty board is caused by a search alone.
- The filtered flow layout sorts pinned-first/newest-first but never reorders
  the `stickyNotes` array (x-for stability rule) — order lives in the displayed
  positions only.
- Tests run on Node 22 (CI matrix 18/20/22). Node ≥ 26's experimental native
  `localStorage` shadows jsdom's and breaks the whole suite locally — an
  environment issue, unrelated to this feature. One pre-existing integration
  test ("keeps what is typed before the editor has focus") is timing-flaky
  under heavy machine load; it fails on the pristine tree too and passes in
  isolation / on quiet runs.