/**
 * Foss Kulli - App Entry Point & IoC Container
 * Registers Alpine.js components and handles dependency injection
 */

document.addEventListener("alpine:init", () => {
  // 1. Configuration
  const whiteBoardConfig = {
    // Must match --note-width / --note-height in styles.css
    noteWidth: 180,
    noteHeight: 180,
    noteGap: 20,
    initialX: 240, // 24px (left) + 180px (width) + 36px (gap)
    initialY: 24, // Align with top of stack
  };

  // Relative to the page, so the app also works when hosted in a sub folder
  const pwaConfig = {
    swPath: "sw.js",
    swScope: "./",
  };

  const storageConfig = {
    notesKey: "foss_kulli_notes",
    trashKey: "foss_kulli_trash",
  };

  const domSelectors = {
    whiteBoard: ".white-board",
    noteEditor: ".note-editor",
    searchInput: ".popup-search input",
    stickyNote: ".sticky-note",
    fab: ".fab",
    popup: ".popup",
    emptyStateContainer: ".empty-state-container",
    selectedNoteMenu: ".selected-note-menu",
    editingClass: "editing",
  };

  // 2. Instantiate Services/ViewModels with constructor parameter injection
  const srvLocalStorage = new SrvLocalStorage(storageConfig, localStorage);
  // Create VmDom with injected window/document/selectors and wrap in Alpine.reactive
  const vmDom = Alpine.reactive(new VmDom(window, document, domSelectors));
  // Create VmPwa with injected dependencies and wrap in Alpine.reactive
  const vmPwa = Alpine.reactive(new VmPwa(window, navigator, pwaConfig));

  // 3. Define Factories
  // Several tabs can create notes at the same time, so ids must not be derived
  // from what this tab knows
  const createNoteId = () =>
    `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  /**
   * Factory function for creating sticky notes, new ones and stored ones
   * @param {Object} data - Note data, anything but text is optional
   * @returns {VmStickyNote}
   */
  const stickyNoteFactory = (data) =>
    new VmStickyNote(
      new MdlStickyNote(
        data.id || createNoteId(),
        data.text,
        data.x,
        data.y,
        data.createdAt,
        data.deleted,
        data.placed,
        data.z,
      ),
    );

  // 4. Create Singleton ViewModels with injected dependencies
  const vmWhiteBoardInstance = new VmWhiteBoard(
    stickyNoteFactory,
    srvLocalStorage,
    vmDom,
    whiteBoardConfig,
  );

  // 5. Publish via Alpine.data
  // Using a closure to return the singleton instance
  Alpine.data("vmWhiteBoard", () => vmWhiteBoardInstance);
  Alpine.data("vmDom", () => vmDom);
  Alpine.data("vmPwa", () => vmPwa);
});
