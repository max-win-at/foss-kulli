/**
 * VmStickyNote - Sticky Note ViewModel
 * Wraps a persisted MdlStickyNote and adds the state that only matters on
 * screen. `left`/`top` is where the note is currently displayed; temporary
 * layouts (search results, narrow viewports) change only those and never the
 * stored position in the model.
 */
class VmStickyNote {
  /**
   * @param {MdlStickyNote} model - Persisted note data
   * @param {Array<{id: string, label: string, color: string}>} colorPresets
   *   Injected color preset catalog
   * @param {string} defaultColorId - Preset id used when the note has no
   *   (or an unknown) color
   */
  constructor(model, colorPresets, defaultColorId) {
    // Direct properties for Alpine reactivity
    this.id = model.id;
    this.model = model;
    this.left = model.x;
    this.top = model.y;
    this._colorPresets = colorPresets;
    this._defaultColorId = defaultColorId;
  }

  /**
   * Alpine init
   */
  init() {}

  get text() {
    return this.model.text;
  }

  get isEmpty() {
    return this.model.text.trim().length === 0;
  }

  /**
   * The note's color preset id; unknown or missing colors fall back to the
   * default, so stored notes survive palette changes
   * @returns {string}
   */
  get colorId() {
    return this._colorPresets.some((preset) => preset.id === this.model.color)
      ? this.model.color
      : this._defaultColorId;
  }

  /**
   * The hex color to display the note with
   * @returns {string|null}
   */
  get backgroundColor() {
    return (
      this._colorPresets.find((preset) => preset.id === this.colorId)?.color ??
      null
    );
  }

  get pinned() {
    return this.model.pinned;
  }

  get formattedDate() {
    return (
      this.model.createdAt.toLocaleDateString() +
      " " +
      this.model.createdAt.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    );
  }

  /**
   * Check if the note contains a search query (case-insensitive)
   * @param {string} query
   * @returns {boolean}
   */
  matches(query) {
    return this.model.text.toLowerCase().includes(query.trim().toLowerCase());
  }

  /**
   * Show the note at a position without changing its stored position
   * @param {number} left
   * @param {number} top
   */
  displayAt(left, top) {
    this.left = left;
    this.top = top;
  }

  /**
   * Put the note at a position chosen by the user (will be persisted)
   * @param {number} x
   * @param {number} y
   */
  placeAt(x, y) {
    this.model.x = x;
    this.model.y = y;
    this.model.placed = true;
    this.displayAt(x, y);
  }
}
