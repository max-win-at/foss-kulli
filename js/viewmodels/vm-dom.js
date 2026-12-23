/**
 * VmDom - DOM ViewModel & Service
 * Abstracts window/document interactions and provides reactive viewport state
 * Provides semantic DOM methods to eliminate magic string selectors from clients
 */
class VmDom {
  /**
   * @param {Window} windowRef - Window object for viewport dimensions
   * @param {Document} documentRef - Document object for DOM operations
   * @param {Object} selectors - CSS selector configuration
   * @param {string} selectors.noteEditor - Selector for the note editor element
   * @param {string} selectors.stickyNote - Selector for sticky note elements
   * @param {string} selectors.fab - Selector for FAB buttons
   * @param {string} selectors.popup - Selector for popup elements
   * @param {string} selectors.emptyStateContainer - Selector for empty state container
   * @param {string} selectors.selectedNoteMenu - Selector for selected note menu
   * @param {string} selectors.whiteBoard - Selector for the scrollable white board
   * @param {string} selectors.searchInput - Selector for the search input
   * @param {string} selectors.editingClass - Class name for editing state
   */
  constructor(windowRef, documentRef, selectors) {
    // Not enumerable: Alpine walks through all enumerable data of a component,
    // and would follow these into everything that any script or browser
    // extension has attached to the window
    Object.defineProperties(this, {
      _window: { value: windowRef, writable: true, configurable: true },
      _document: { value: documentRef, writable: true, configurable: true },
    });
    this._selectors = selectors;
    // Direct properties for Alpine reactivity
    this.viewportWidth = this._window.innerWidth;
    this.viewportHeight = this._window.innerHeight;
  }

  /**
   * Alpine init
   */
  init() {
    // Initial sync could go here if needed
  }

  /**
   * Handle resize events
   */
  onResize() {
    this.viewportWidth = this._window.innerWidth;
    this.viewportHeight = this._window.innerHeight;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Semantic DOM Methods - Editor Operations
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Get the note editor element
   * @returns {HTMLElement|null}
   */
  getNoteEditor() {
    return this._document.querySelector(this._selectors.noteEditor);
  }

  /**
   * Focus the note editor, move the cursor to the end and make sure the note
   * and its menu are on screen
   * @returns {boolean} - True if editor was found and focused
   */
  focusEditor() {
    const editor = this.getNoteEditor();
    if (!editor) return false;

    editor.focus();
    editor.setSelectionRange(editor.value.length, editor.value.length);
    this.revealEditingNote();
    return true;
  }

  /**
   * Check if keystrokes currently go to the note editor
   * @returns {boolean}
   */
  isEditorFocused() {
    const editor = this.getNoteEditor();
    return !!editor && this._document.activeElement === editor;
  }

  /**
   * Focus the search input
   */
  focusSearchInput() {
    this._document.querySelector(this._selectors.searchInput)?.focus();
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Semantic DOM Methods - Scrolling & Pointer
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Scroll the white board so that the editing note and its menu are visible
   */
  revealEditingNote() {
    const menu = this._document.querySelector(this._selectors.selectedNoteMenu);
    const note = this.findClosestStickyNote(this.getNoteEditor());
    for (const element of [menu, note]) {
      element?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  }

  /**
   * Scroll the white board so that a note is visible
   * @param {string} noteId
   */
  revealNote(noteId) {
    this._document
      .querySelector(`${this._selectors.stickyNote}[data-note-id="${noteId}"]`)
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  /**
   * Translate a pointer event to white board coordinates
   * @param {PointerEvent} event
   * @returns {{x: number, y: number}}
   */
  getBoardPosition(event) {
    const board = this._document.querySelector(this._selectors.whiteBoard);
    return {
      x: event.clientX + (board?.scrollLeft ?? 0),
      y: event.clientY + (board?.scrollTop ?? 0),
    };
  }

  /**
   * Keep sending pointer events to the pressed element until release
   * @param {PointerEvent} event
   */
  capturePointer(event) {
    event.target?.setPointerCapture?.(event.pointerId);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Launch parameters
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Read the action the app was launched with (manifest shortcuts) and remove
   * it from the address, so that a reload does not repeat it
   * @returns {string|null}
   */
  consumeLaunchAction() {
    const { search, pathname } = this._window.location;
    const action = new URLSearchParams(search).get("action");
    if (action) this._window.history.replaceState(null, "", pathname);
    return action;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Semantic DOM Methods - Element Ancestry & Classification
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Find the closest sticky note ancestor of an element
   * @param {HTMLElement} element - Starting element
   * @returns {HTMLElement|null}
   */
  findClosestStickyNote(element) {
    return element?.closest(this._selectors.stickyNote) ?? null;
  }

  /**
   * Find the closest FAB button ancestor of an element
   * @param {HTMLElement} element - Starting element
   * @returns {HTMLElement|null}
   */
  findClosestFab(element) {
    return element?.closest(this._selectors.fab) ?? null;
  }

  /**
   * Find the closest popup ancestor of an element
   * @param {HTMLElement} element - Starting element
   * @returns {HTMLElement|null}
   */
  findClosestPopup(element) {
    return element?.closest(this._selectors.popup) ?? null;
  }

  /**
   * Find the closest empty state container ancestor of an element
   * @param {HTMLElement} element - Starting element
   * @returns {HTMLElement|null}
   */
  findClosestEmptyStateContainer(element) {
    return element?.closest(this._selectors.emptyStateContainer) ?? null;
  }

  /**
   * Find the closest selected note menu ancestor of an element
   * @param {HTMLElement} element - Starting element
   * @returns {HTMLElement|null}
   */
  findClosestSelectedNoteMenu(element) {
    return element?.closest(this._selectors.selectedNoteMenu) ?? null;
  }

  /**
   * Check if an element is (part of) a button
   * @param {HTMLElement} element
   * @returns {boolean}
   */
  isButton(element) {
    return !!element?.closest?.("button");
  }

  /**
   * Check if an element is in editing state
   * @param {HTMLElement} element - Element to check
   * @returns {boolean}
   */
  isElementEditing(element) {
    return element?.classList?.contains(this._selectors.editingClass) ?? false;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Semantic DOM Methods - Click Target Analysis
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Analyze a click event target to determine what was clicked
   * @param {HTMLElement} target - The event target element
   * @returns {Object} - Analysis result with boolean flags
   */
  analyzeClickTarget(target) {
    const stickyNote = this.findClosestStickyNote(target);
    return {
      isOnStickyNote: !!stickyNote,
      isOnEditingStickyNote: stickyNote
        ? this.isElementEditing(stickyNote)
        : false,
      isOnFab: !!this.findClosestFab(target),
      isOnPopup: !!this.findClosestPopup(target),
      isOnEmptyStateContainer: !!this.findClosestEmptyStateContainer(target),
      isOnSelectedNoteMenu: !!this.findClosestSelectedNoteMenu(target),
      stickyNoteElement: stickyNote,
    };
  }
}
