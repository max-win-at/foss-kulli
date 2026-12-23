/**
 * SrvLocalStorage - Local Storage Service
 * Handles persistence for notes and trash
 */
class SrvLocalStorage {
  /**
   * @param {Object} config - Configuration object
   * @param {string} config.notesKey - Storage key for notes
   * @param {string} config.trashKey - Storage key for trash
   * @param {Storage} storage - Storage backend (localStorage)
   */
  constructor(config, storage) {
    this._notesKey = config.notesKey;
    this._trashKey = config.trashKey;
    this._storage = storage;
  }

  /**
   * Write a value, tolerating a full or blocked storage
   * @returns {boolean} - False if the value could not be stored
   */
  _write(key, value) {
    try {
      this._storage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.error(`Failed to write ${key} to storage`, e);
      return false;
    }
  }

  /**
   * Read a list, tolerating missing or corrupted data
   * @returns {Array}
   */
  _readList(key) {
    const json = this._storage.getItem(key);
    if (!json) return [];
    try {
      const list = JSON.parse(json);
      return Array.isArray(list) ? list : [];
    } catch (e) {
      console.error(`Failed to parse ${key} from storage`, e);
      return [];
    }
  }

  /**
   * Check if a storage event is about the notes list
   * @param {string|null} key - Changed key, null if the storage was cleared
   * @returns {boolean}
   */
  isNotesKey(key) {
    return key === null || key === this._notesKey;
  }

  /**
   * Save active notes to local storage
   * @param {Array<MdlStickyNote>} notes
   * @returns {boolean} - False if the notes could not be stored
   */
  saveNotes(notes) {
    return this._write(this._notesKey, notes);
  }

  /**
   * Load active notes from local storage
   * @returns {Array<Object>} Plain objects, need hydration
   */
  loadNotes() {
    return this._readList(this._notesKey);
  }

  /**
   * Add a note to the trash
   * @param {MdlStickyNote} note
   */
  moveToTrash(note) {
    const trash = this.loadTrash();
    // Add deletedAt timestamp
    const trashedItem = {
      ...note,
      deletedAt: new Date().toISOString(),
    };
    trash.push(trashedItem);
    this.saveTrash(trash);
  }

  /**
   * Save trash list
   * @param {Array} trashItems
   * @returns {boolean} - False if the trash could not be stored
   */
  saveTrash(trashItems) {
    return this._write(this._trashKey, trashItems);
  }

  /**
   * Load trash items
   * @returns {Array}
   */
  loadTrash() {
    return this._readList(this._trashKey);
  }

  /**
   * Clean up trash older than retention days
   * @param {number} days
   */
  cleanupTrash(days) {
    const trash = this.loadTrash();
    if (trash.length === 0) return;

    const limitDate = new Date();
    limitDate.setDate(limitDate.getDate() - days);

    const kept = trash.filter((item) => {
      if (!item.deletedAt) return false; // Invalid entry, remove
      const deletedDate = new Date(item.deletedAt);
      return deletedDate > limitDate;
    });

    if (kept.length !== trash.length) {
      this.saveTrash(kept);
      console.log(`Cleaned up ${trash.length - kept.length} old trash items.`);
    }
  }
}
