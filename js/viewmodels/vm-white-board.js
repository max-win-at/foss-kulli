/**
 * VmWhiteBoard - Main Whiteboard ViewModel
 * Handles note creation, editing, moving, search, and about functionality
 */
class VmWhiteBoard {
  // Timing constants
  static EDITOR_FOCUS_DELAY_MS = 50;
  static BLUR_IGNORE_THRESHOLD_MS = 200;
  static ICON_FADE_DURATION_MS = 200;
  static ICON_CYCLE_DURATION_MS = 1200;
  static ICON_ANIMATION_TOTAL_MS = 6000;
  static DELETE_ANIMATION_MS = 300;
  // Layout constants
  static STACK_TOP_OFFSET = 24;
  static STACK_HEIGHT = 180;
  static MENU_OFFSET = 10;
  // Pointer travel that turns a press on the drag handle into a drag
  static DRAG_THRESHOLD = 3;
  static TRASH_RETENTION_DAYS = 30;

  /**
   * @param {Function} stickyNoteFactory - Creates sticky notes: (data) => VmStickyNote
   * @param {SrvLocalStorage} srvLocalStorage - Persistence service
   * @param {VmDom} vmDom - DOM ViewModel & Service
   * @param {Object} config - Layout configuration
   * @param {number} config.noteWidth - Width of a sticky note
   * @param {number} config.noteHeight - Height of a sticky note
   * @param {number} config.noteGap - Gap between notes
   * @param {number} config.initialX - Initial X position for notes
   * @param {number} config.initialY - Initial Y position for notes
   * @param {Array<{id: string, label: string, color: string}>} colorPresets
   *   Injected color preset catalog
   */
  constructor(stickyNoteFactory, srvLocalStorage, vmDom, config, colorPresets) {
    this._stickyNoteFactory = stickyNoteFactory;
    this._srvLocalStorage = srvLocalStorage;
    this._vmDom = vmDom;
    this._config = config;
    // Public for the swatch/filter x-for templates in the view
    this.colorPresets = colorPresets;

    // Reactive state (direct properties for Alpine reactivity)
    // Note: Do NOT bind methods here manually. Alpine proxies the instance.
    this.stickyNotes = [];
    this.isSearchOpen = false;
    this.isAboutOpen = false;
    this.searchQuery = "";
    // Active color filter: preset ids, empty = off. Session state, survives
    // popup close (the search FAB badge shows it), reset on reload.
    this.colorFilter = [];
    this.isSaveFailed = false;

    // Currently editing note (spawned immediately on typing)
    this.editingNote = null;
    this.isDeleting = false;
    this.isDragging = false;

    // Icon Animation State
    this.deleteIcon = "delete";
    this.dragIcon = "pan_tool";
    this.iconOpacity = 1;

    // Text before editing started, null while a new note is being written
    this._originalText = null;
    // Timestamp when editing started - used to ignore blur events that fire too soon
    this._editStartTime = 0;
    // Pressed drag handle: { pointerId, startX, startY, offsetX, offsetY }
    this._drag = null;

    this._focusTimeout = null;
    this._deleteTimeout = null;
    this._iconInterval = null;
    this._iconFadeTimeout = null;
    this._iconTimeout = null;
  }

  /**
   * Alpine.js init method - called automatically
   */
  init() {
    this._srvLocalStorage.cleanupTrash(VmWhiteBoard.TRASH_RETENTION_DAYS);
    this.stickyNotes = this._loadStickyNotes();
    this.layoutNotes();

    // $watch callbacks run outside of dependency tracking. An Alpine.effect
    // would subscribe to every note property the layout touches and re-run
    // itself endlessly.
    this.$watch("_vmDom.viewportWidth", () => this.layoutNotes());
    this.$watch("searchQuery", () => this.layoutNotes());
    this.$watch("colorFilter", () => this.layoutNotes());

    if (this._vmDom.consumeLaunchAction() === "new") {
      this.createNewNote();
    }
  }

  // --- Derived state ---

  /**
   * Get visible (non-deleted) notes
   * @returns {Array<VmStickyNote>}
   */
  get visibleNotes() {
    return this.stickyNotes.filter((note) => !note.model.deleted);
  }

  get isSearching() {
    return this.searchQuery.trim().length > 0;
  }

  get isFilteringByColor() {
    return this.colorFilter.length > 0;
  }

  /**
   * Any filter active: text search and/or color filter
   */
  get isFilteringActive() {
    return this.isSearching || this.isFilteringByColor;
  }

  get hasNoFilterResults() {
    return (
      this.isFilteringActive &&
      !this.visibleNotes.some((note) => this.matchesFilters(note))
    );
  }

  /**
   * The board looks empty because a filter hides everything (pinned notes
   * count as visible). Drives the board-level empty state with its clear
   * button, so hidden notes always have a visible reason.
   */
  get isFilterEmpty() {
    return (
      this.isFilteringActive &&
      !this.editingNote &&
      !this.visibleNotes.some((note) => this.matchesFilters(note))
    );
  }

  /**
   * The hint is only useful (and not in the way) on an empty board
   */
  get isHintVisible() {
    return !this.editingNote && this.visibleNotes.length === 0;
  }

  /**
   * Check if a note matches the current search query
   * @param {VmStickyNote} note
   * @returns {boolean}
   */
  matchesSearch(note) {
    // Soft-deleted notes never match
    if (note.model.deleted) return false;
    return !this.isSearching || note.matches(this.searchQuery);
  }

  /**
   * Check if a note passes the color filter (empty filter passes everything)
   * @param {VmStickyNote} note
   * @returns {boolean}
   */
  matchesColorFilter(note) {
    return (
      this.colorFilter.length === 0 ||
      this.colorFilter.includes(note.colorId)
    );
  }

  /**
   * Check if a note passes all active filters. Pinned notes are exempt.
   * @param {VmStickyNote} note
   * @returns {boolean}
   */
  matchesFilters(note) {
    if (note.model.deleted) return false;
    if (note.pinned) return true;
    return this.matchesSearch(note) && this.matchesColorFilter(note);
  }

  /**
   * Check if a note is shown on the board (the editing note has its own card)
   * @param {VmStickyNote} note
   * @returns {boolean}
   */
  isNoteVisible(note) {
    return this.editingNote?.id !== note.id && this.matchesFilters(note);
  }

  // View positions. These are objects on purpose: Alpine applies a style
  // *string* by replacing the whole attribute, including the display:none
  // that x-show has set.

  getNotePosition(note) {
    return {
      left: `${note.left}px`,
      top: `${note.top}px`,
      "--note-z": note.model.z,
      "--note-bg": note.backgroundColor,
    };
  }

  get editorPosition() {
    if (!this.editingNote) return {};
    return {
      left: `${this.editingNote.left}px`,
      top: `${this.editingNote.top}px`,
      "--note-bg": this.editingNote.backgroundColor,
    };
  }

  get menuPosition() {
    if (!this.editingNote) return {};
    const { noteHeight } = this._config;
    return {
      left: `${this.editingNote.left}px`,
      top: `${this.editingNote.top + noteHeight + VmWhiteBoard.MENU_OFFSET}px`,
    };
  }

  // --- Persistence ---

  /**
   * Persist current notes
   */
  save() {
    this.isSaveFailed = !this._srvLocalStorage.saveNotes(
      this.stickyNotes.map((note) => note.model),
    );
  }

  /**
   * Persist the note that is being written when the page may go away. Without
   * one everything is stored already, and saving again could overwrite newer
   * changes from another tab.
   */
  saveDraft() {
    if (this.editingNote) this.save();
  }

  /**
   * Create viewmodels for the stored notes
   * @returns {Array<VmStickyNote>}
   */
  _loadStickyNotes() {
    const knownIds = new Set();
    return this._srvLocalStorage
      .loadNotes()
      .filter((data) => !data?.deleted && data?.text?.trim?.())
      .map((data) => {
        // Older versions could store the same id twice, x-for needs unique keys
        const id = knownIds.has(data.id) ? undefined : data.id;
        knownIds.add(id);
        return this._stickyNoteFactory({ ...data, id });
      });
  }

  /**
   * Handle storage changes made by another tab, without disturbing a note
   * that is being edited in this one
   * @param {StorageEvent} event
   */
  onStorageChange(event) {
    if (!this._srvLocalStorage.isNotesKey(event.key)) return;

    const stickyNotes = this._loadStickyNotes();
    if (this.editingNote && !this.isDeleting) {
      const index = stickyNotes.findIndex((n) => n.id === this.editingNote.id);
      if (index >= 0) {
        stickyNotes[index] = this.editingNote;
      } else {
        stickyNotes.push(this.editingNote);
      }
    }
    this.stickyNotes = stickyNotes;
    this.layoutNotes();
  }

  // --- Layout ---

  /**
   * Update where notes are displayed. Never touches stored positions.
   * - filtered views flow from the start of the board: pinned notes first,
   *   then matches, each group newest first
   * - boards arranged by hand show stored positions, as long as they fit
   * - everything else flows in order of creation
   */
  layoutNotes() {
    const notes = this.visibleNotes;

    if (this.isFilteringActive) {
      this._flowNotes(
        notes
          .filter((note) => this.matchesFilters(note))
          .sort(
            (a, b) =>
              Number(b.pinned) - Number(a.pinned) ||
              b.model.createdAt - a.model.createdAt,
          ),
      );
    } else if (this._isArranged(notes) && this._fitsViewport(notes)) {
      for (const note of notes) {
        note.displayAt(note.model.x, note.model.y);
      }
    } else {
      this._flowNotes(notes);
    }
  }

  _isArranged(notes) {
    return notes.some((note) => note.model.placed);
  }

  _fitsViewport(notes) {
    return notes.every(
      (note) =>
        note.model.x + this._config.noteWidth <= this._vmDom.viewportWidth,
    );
  }

  /**
   * Check if a note at a position ends before the right margin of the viewport
   */
  _fitsRow(x) {
    const { noteWidth, noteGap } = this._config;
    return x + noteWidth <= this._vmDom.viewportWidth - noteGap;
  }

  /**
   * Get computed stack bottom position for smart wrap calculations
   * @returns {number}
   */
  get _stackBottom() {
    return VmWhiteBoard.STACK_TOP_OFFSET + VmWhiteBoard.STACK_HEIGHT;
  }

  /**
   * Get the first position of the first row at or below y. Rows below the note
   * stack start at the left edge, rows beside it to the right of the stack.
   * @param {number} y
   * @returns {{x: number, y: number}}
   */
  _getRowStart(y) {
    const { initialX, noteGap } = this._config;
    if (y <= this._stackBottom && this._fitsRow(initialX)) {
      return { x: initialX, y };
    }
    return { x: noteGap, y: Math.max(y, this._stackBottom + noteGap) };
  }

  /**
   * Display notes row by row in the given order
   * @param {Array<VmStickyNote>} notes
   */
  _flowNotes(notes) {
    const { noteWidth, noteHeight, noteGap, initialY } = this._config;
    let position = this._getRowStart(initialY);
    let isRowEmpty = true;

    for (const note of notes) {
      if (!isRowEmpty && !this._fitsRow(position.x)) {
        position = this._getRowStart(position.y + noteHeight + noteGap);
      }
      note.displayAt(position.x, position.y);
      position.x += noteWidth + noteGap;
      isRowEmpty = false;
    }
  }

  /**
   * Calculate the stored position for a new note: right of the newest note, or
   * in a new row below all notes if there is no space
   * @returns {{x: number, y: number}}
   */
  getNextNotePosition() {
    const { noteWidth, noteHeight, noteGap, initialY } = this._config;
    const models = this.visibleNotes.map((note) => note.model);
    if (models.length === 0) return this._getRowStart(initialY);

    const newest = models[models.length - 1];
    const x = newest.x + noteWidth + noteGap;
    const y = newest.y;
    const isFree = models.every(
      (model) =>
        Math.abs(model.x - x) >= noteWidth ||
        Math.abs(model.y - y) >= noteHeight,
    );
    if (isFree && this._fitsRow(x)) return { x, y };

    const lowestY = Math.max(...models.map((model) => model.y));
    return this._getRowStart(lowestY + noteHeight + noteGap);
  }

  /**
   * Create a note and add it to the board. Always appended, so that the array
   * order stays stable.
   * @param {string} text
   * @returns {VmStickyNote}
   */
  _addNote(text) {
    const note = this._stickyNoteFactory({
      text,
      ...this.getNextNotePosition(),
      placed: this._isArranged(this.visibleNotes),
      z: this._getTopZ(),
      // Notes created under an active filter are auto-pinned so they do not
      // vanish on confirmation
      pinned: this.isFilteringActive,
    });
    this.stickyNotes.push(note);
    this.layoutNotes();
    return note;
  }

  _getTopZ() {
    return Math.max(0, ...this.visibleNotes.map((note) => note.model.z)) + 1;
  }

  // --- Creating notes ---

  /**
   * Handle keydown events on the white board
   * @param {KeyboardEvent} event
   */
  onKeyDown(event) {
    if (event.isComposing) return;

    if (event.key === "Escape") {
      if (this.isSearchOpen || this.isAboutOpen) {
        this.closePopups();
      } else {
        this.cancelEditing();
      }
      return;
    }

    if (this.isSearchOpen || this.isAboutOpen) return;
    // The editor handles its own input
    if (this._vmDom.isEditorFocused()) return;
    // Leave keys that operate a focused button alone
    if (
      (event.key === " " || event.key === "Enter") &&
      this._vmDom.isButton(event.target)
    ) {
      return;
    }

    const text = this._getTypedText(event);
    if (text === null) return;

    event.preventDefault();
    this._typeText(text);
  }

  /**
   * Get the text a keydown event stands for
   * @param {KeyboardEvent} event
   * @returns {string|null} - Null for shortcuts and special keys
   */
  _getTypedText(event) {
    // AltGr (needed for @, €, [ ... on many layouts) reports as Ctrl+Alt
    const isAltGraph = event.getModifierState?.("AltGraph") ?? false;
    if (!isAltGraph && (event.ctrlKey || event.metaKey || event.altKey)) {
      return null;
    }
    if (event.key === "Enter" && this.editingNote) return "\n";
    return event.key.length === 1 ? event.key : null;
  }

  /**
   * Handle text typed outside of the editor: spawn a note, or append to the one
   * that was just spawned while its editor is not focused yet
   * @param {string} text
   */
  _typeText(text) {
    if (this.isDeleting) this._finishDeleting();

    if (this.editingNote) {
      this.updateEditingText(this.editingNote.text + text);
      this._focusEditor();
    } else {
      this.startEditing(text);
    }
  }

  /**
   * Handle input from hidden input element (mobile)
   * @param {InputEvent} event
   */
  onInput(event) {
    const input = event.target;
    if (input.value.length === 0) return;
    this._typeText(input.value);
    input.value = "";
  }

  /**
   * Handle blur from hidden input (mobile)
   * @param {FocusEvent} event
   */
  onInputBlur(event) {
    event.target.value = "";
  }

  /**
   * Handle paste events
   * @param {ClipboardEvent} event
   */
  onPaste(event) {
    if (this.isSearchOpen || this.isAboutOpen) return;
    if (this.editingNote) return; // Let the editor handle paste during editing

    const text = event.clipboardData?.getData("text");
    if (text && text.trim().length > 0) {
      this.createNote(text.trim().replace(/\r\n?/g, "\n"));
      event.preventDefault();
    }
  }

  /**
   * Create a new sticky note at the calculated position (for paste)
   * @param {string} text - Note content
   */
  createNote(text) {
    const { id } = this._addNote(text);
    this.save();
    this.$nextTick(() => this._vmDom.revealNote(id));
  }

  /**
   * Create a new empty note and start editing immediately
   * Called when clicking the note stack/plus icon
   */
  createNewNote() {
    if (this.isDeleting) this._finishDeleting();
    // Prevent creating multiple editing notes if double clicked quickly
    if (this.editingNote) return;
    this.startEditing("");
  }

  // --- Editing notes ---

  /**
   * Start editing a new note immediately
   * @param {string} initialText - What was typed so far
   */
  startEditing(initialText) {
    this.closePopups();
    this.editingNote = this._addNote(initialText);
    this._originalText = null;
    this._editStartTime = Date.now();
    this._focusEditor();
  }

  /**
   * Start editing an existing note by ID
   * Uses ID lookup to avoid stale object references from Alpine's x-for
   * @param {string} noteId - ID of the note to edit
   */
  editNoteById(noteId) {
    const note = this.visibleNotes.find((n) => n.id === noteId);
    if (!note || this.editingNote?.id === noteId) return;

    if (this.isDeleting) this._finishDeleting();
    this.confirmEditing();
    this.closePopups();

    // Note stays in the array, we just reference it
    this.editingNote = note;
    this._originalText = note.text;
    this._editStartTime = Date.now();
    this.startIconAnimation();
    this._focusEditor();
  }

  /**
   * Focus the note editor as soon as it is displayed
   */
  _focusEditor() {
    clearTimeout(this._focusTimeout);
    this._focusTimeout = setTimeout(() => {
      if (this.editingNote) this._vmDom.focusEditor();
    }, VmWhiteBoard.EDITOR_FOCUS_DELAY_MS);
  }

  /**
   * Update editing note text from the editor. Persisted on confirm.
   * @param {string} text
   */
  updateEditingText(text) {
    if (this.editingNote) {
      this.editingNote.model.text = text;
    }
  }

  /**
   * Apply a color preset to the note being edited. Saves right away and
   * keeps editing open (the swatches prevent mousedown like the other FABs).
   * @param {string} presetId
   */
  setColor(presetId) {
    if (!this.editingNote || this.isDeleting) return;
    if (!this.colorPresets.some((preset) => preset.id === presetId)) return;
    this.editingNote.model.color = presetId;
    this.save();
  }

  /**
   * Pin/unpin the note being edited. Pinned notes are exempt from filtering.
   * Saves right away and keeps editing open.
   */
  togglePin() {
    if (!this.editingNote || this.isDeleting) return;
    this.editingNote.model.pinned = !this.editingNote.model.pinned;
    this.save();
  }

  /**
   * Handle keydown in the note editor. Plain Enter inserts a newline.
   * @param {KeyboardEvent} event
   */
  onEditingKeyDown(event) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.confirmEditing();
    }
  }

  /**
   * Handle blur event from the editor
   * Confirms editing unless blur happened too soon after starting to edit
   */
  onEditorBlur() {
    // Ignore blur events that fire within threshold of starting to edit
    // These are caused by the programmatic focus, not user action
    const timeSinceEditStart = Date.now() - this._editStartTime;
    if (timeSinceEditStart < VmWhiteBoard.BLUR_IGNORE_THRESHOLD_MS) return;
    if (this._drag) return;

    this.confirmEditing();
  }

  /**
   * Finish editing and keep the text. Notes without text are removed.
   */
  confirmEditing() {
    // While deleting, the card is only still there for its animation
    if (!this.editingNote || this.isDeleting) return;

    if (this.editingNote.isEmpty) this._removeEditingNote();
    this._stopEditing();
  }

  /**
   * Finish editing and discard what was typed: a new note disappears, an
   * existing note gets its previous text back
   */
  cancelEditing() {
    if (!this.editingNote || this.isDeleting) return;

    if (this._originalText === null) {
      this._removeEditingNote();
    } else {
      this.editingNote.model.text = this._originalText;
    }
    this._stopEditing();
  }

  /**
   * Soft-delete the editing note, keeping its last non-empty text in the trash
   */
  _removeEditingNote() {
    const { model, isEmpty } = this.editingNote;
    const text = isEmpty ? this._originalText : model.text;
    if (text) this._srvLocalStorage.moveToTrash({ ...model, text });
    // Set a flag instead of removing from the array, to keep x-for stable
    model.deleted = true;
  }

  _stopEditing() {
    clearTimeout(this._focusTimeout);
    this.stopIconAnimation();
    this._drag = null;
    this.isDragging = false;
    this.editingNote = null;
    this._originalText = null;
    this.save();
    this.layoutNotes();
  }

  /**
   * Delete the currently editing note. Deleted right away, the card only stays
   * until its animation has finished.
   */
  deleteEditingNote() {
    if (!this.editingNote || this.isDeleting) return;

    this.stopIconAnimation();
    this._removeEditingNote();
    this.save();
    this.isDeleting = true;
    this._deleteTimeout = setTimeout(
      () => this._finishDeleting(),
      VmWhiteBoard.DELETE_ANIMATION_MS,
    );
  }

  _finishDeleting() {
    clearTimeout(this._deleteTimeout);
    this.isDeleting = false;
    this._stopEditing();
  }

  // --- Moving notes ---

  /**
   * Handle the drag handle being pressed
   * @param {PointerEvent} event
   */
  onDragStart(event) {
    if (!this.editingNote || this._drag || event.button > 0) return;

    this.stopIconAnimation(); // Interaction stops auto-anim
    this.dragIcon = "touch_app";
    this._vmDom.capturePointer(event);

    const { x, y } = this._vmDom.getBoardPosition(event);
    this._drag = {
      pointerId: event.pointerId,
      startX: x,
      startY: y,
      offsetX: x - this.editingNote.left,
      offsetY: y - this.editingNote.top,
    };
  }

  /**
   * Move the editing note along with the pointer
   * @param {PointerEvent} event
   */
  onDragMove(event) {
    if (!this._drag || event.pointerId !== this._drag.pointerId) return;

    const { x, y } = this._vmDom.getBoardPosition(event);
    if (!this.isDragging) {
      const { startX, startY } = this._drag;
      const distance = Math.hypot(x - startX, y - startY);
      if (distance < VmWhiteBoard.DRAG_THRESHOLD) return;

      this.isDragging = true;
      // From now on the board is arranged by hand: keep every other note
      // exactly where it is displayed
      for (const note of this.visibleNotes) {
        note.placeAt(note.left, note.top);
      }
    }

    const { noteWidth, noteGap } = this._config;
    const maxX = Math.max(0, this._vmDom.viewportWidth - noteWidth - noteGap);
    this.editingNote.placeAt(
      Math.round(Math.min(Math.max(0, x - this._drag.offsetX), maxX)),
      Math.round(Math.max(0, y - this._drag.offsetY)),
    );
    this.$nextTick(() => this._vmDom.revealEditingNote());
  }

  /**
   * Drop the note
   * @param {PointerEvent} event
   */
  onDragEnd(event) {
    if (!this._drag || event.pointerId !== this._drag.pointerId) return;

    if (this.isDragging) {
      this.editingNote.model.z = this._getTopZ();
      this.save();
    }
    this._drag = null;
    this.isDragging = false;
    this.dragIcon = "pan_tool";
  }

  // --- Interactive Icon States ---

  startIconAnimation() {
    this.stopIconAnimation(); // clear existing

    // Start Interval loop (Fade Out -> Swap -> Fade In)
    this._iconInterval = setInterval(() => {
      this.iconOpacity = 0;

      this._iconFadeTimeout = setTimeout(() => {
        this.deleteIcon =
          this.deleteIcon === "delete" ? "delete_forever" : "delete";
        this.dragIcon = this.dragIcon === "pan_tool" ? "touch_app" : "pan_tool";
        this.iconOpacity = 1;
      }, VmWhiteBoard.ICON_FADE_DURATION_MS);
    }, VmWhiteBoard.ICON_CYCLE_DURATION_MS);

    // Stop after configured duration
    this._iconTimeout = setTimeout(() => {
      this.stopIconAnimation();
    }, VmWhiteBoard.ICON_ANIMATION_TOTAL_MS);
  }

  stopIconAnimation() {
    clearInterval(this._iconInterval);
    clearTimeout(this._iconFadeTimeout);
    clearTimeout(this._iconTimeout);
    // Reset defaults
    this.deleteIcon = "delete";
    this.dragIcon = "pan_tool";
    this.iconOpacity = 1;
  }

  onDeleteEnter() {
    this.stopIconAnimation(); // Interaction stops auto-anim
    this.deleteIcon = "delete_forever";
  }

  onDeleteLeave() {
    this.deleteIcon = "delete";
  }

  // --- Popups ---

  /**
   * Toggle search popup visibility
   */
  toggleSearch() {
    if (this.isSearchOpen) {
      this.closePopups();
      return;
    }
    this.confirmEditing();
    this.isAboutOpen = false;
    this.isSearchOpen = true;
    setTimeout(() => {
      if (this.isSearchOpen) this._vmDom.focusSearchInput();
    }, VmWhiteBoard.EDITOR_FOCUS_DELAY_MS);
  }

  /**
   * Toggle about popup visibility
   */
  toggleAbout() {
    const isOpening = !this.isAboutOpen;
    this.closePopups();
    this.isAboutOpen = isOpening;
  }

  /**
   * Close all popups. The text search ends with its popup, otherwise notes
   * would stay hidden without any visible reason. The color filter persists
   * (session state) - the search FAB badge keeps it visible.
   */
  closePopups() {
    this.isSearchOpen = false;
    this.isAboutOpen = false;
    this.clearSearch();
  }

  /**
   * Clear the search query
   */
  clearSearch() {
    this.searchQuery = "";
    this.layoutNotes();
  }

  /**
   * Toggle a color in the filter. The array is replaced immutably so Alpine
   * watchers fire; empty selection means no color filter.
   * @param {string} presetId
   */
  toggleColorFilter(presetId) {
    if (!this.colorPresets.some((preset) => preset.id === presetId)) return;
    this.colorFilter = this.colorFilter.includes(presetId)
      ? this.colorFilter.filter((id) => id !== presetId)
      : [...this.colorFilter, presetId];
    this.layoutNotes();
  }

  /**
   * Clear the color filter
   */
  clearColorFilter() {
    this.colorFilter = [];
    this.layoutNotes();
  }

  /**
   * Clear text search and color filter together (board empty state button)
   */
  clearFilters() {
    this.clearSearch();
    this.clearColorFilter();
  }

  /**
   * Handle click on the whiteboard background
   * Closes the search or confirms editing if clicking outside notes
   * @param {MouseEvent} event
   */
  onWhiteBoardClick(event) {
    if (!this.editingNote && !this.isSearchOpen) return;

    // Clicks on notes, buttons, popups and the stack are handled there
    const clickAnalysis = this._vmDom.analyzeClickTarget(event.target);
    if (
      clickAnalysis.isOnStickyNote ||
      clickAnalysis.isOnFab ||
      clickAnalysis.isOnPopup ||
      clickAnalysis.isOnEmptyStateContainer ||
      clickAnalysis.isOnSelectedNoteMenu
    ) {
      return;
    }

    this.closePopups();
    this.confirmEditing();
  }
}
