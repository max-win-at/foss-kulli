/**
 * MdlStickyNote - Sticky Note Model
 * The persisted data of a single sticky note
 */
class MdlStickyNote {
  /**
   * @param {string} id - Unique identifier
   * @param {string} text - Note content
   * @param {number} x - Stored X position
   * @param {number} y - Stored Y position
   * @param {string|Date} createdAt - Creation date
   * @param {boolean} deleted - Soft-delete flag
   * @param {boolean} placed - True once the user arranged the board by hand,
   *   i.e. x/y must be respected instead of being laid out automatically
   * @param {number} z - Stacking order, the highest value is on top
   * @param {string|null} color - Color preset id, null = default color
   * @param {boolean} pinned - Pinned notes are exempt from filtering
   */
  constructor(
    id,
    text,
    x,
    y,
    createdAt = new Date(),
    deleted = false,
    placed = false,
    z = 0,
    color = null,
    pinned = false,
  ) {
    this.id = id;
    this.text = text;
    // Ensure x and y are valid numbers (default to 0 if undefined/null)
    this.x = typeof x === "number" ? x : 0;
    this.y = typeof y === "number" ? y : 0;
    // ensure we work with Date objects internally if passed as string/date
    this.createdAt = new Date(createdAt);
    // Soft-delete flag - notes with deleted=true are hidden but kept in array
    this.deleted = deleted;
    this.placed = placed;
    this.z = z;
    this.color = color;
    this.pinned = pinned;
  }
}
