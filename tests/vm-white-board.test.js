import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const CONFIG = {
  noteWidth: 180,
  noteHeight: 180,
  noteGap: 20,
  initialX: 240,
  initialY: 24,
  defaultColor: "yellow",
};

const PRESETS = [
  { id: "yellow", label: "Yellow", color: "#ffeb3b" },
  { id: "pink", label: "Pink", color: "#f48fb1" },
  { id: "blue", label: "Blue", color: "#81d4fa" },
];

const NOWHERE = {
  isOnStickyNote: false,
  isOnEditingStickyNote: false,
  isOnFab: false,
  isOnPopup: false,
  isOnEmptyStateContainer: false,
  isOnSelectedNoteMenu: false,
};

/**
 * Creates a started VmWhiteBoard with mocked services.
 * `watch(name)` calls the callbacks that the board registered with $watch.
 */
function createBoard({ stored = [], width = 1024, config = CONFIG } = {}) {
  const srv = {
    saveNotes: vi.fn(() => true),
    loadNotes: vi.fn(() => stored),
    moveToTrash: vi.fn(),
    cleanupTrash: vi.fn(),
    isNotesKey: vi.fn((key) => key === "notes"),
  };
  const vmDom = {
    viewportWidth: width,
    focusEditor: vi.fn(),
    isEditorFocused: vi.fn(() => false),
    focusSearchInput: vi.fn(),
    revealEditingNote: vi.fn(),
    revealNote: vi.fn(),
    getBoardPosition: vi.fn((e) => ({ x: e.clientX, y: e.clientY })),
    capturePointer: vi.fn(),
    consumeLaunchAction: vi.fn(() => null),
    isButton: vi.fn(() => false),
    analyzeClickTarget: vi.fn(() => NOWHERE),
  };

  let counter = 0;
  const factory = (data) =>
    new VmStickyNote(
      new MdlStickyNote(
        data.id ?? `new-${++counter}`,
        data.text,
        data.x,
        data.y,
        data.createdAt,
        data.deleted,
        data.placed,
        data.z,
        data.color,
        data.pinned,
      ),
      PRESETS,
      CONFIG.defaultColor,
    );

  const board = new VmWhiteBoard(factory, srv, vmDom, config, PRESETS);
  const watchers = {};
  board.$watch = (name, callback) => (watchers[name] = callback);
  board.$nextTick = (callback) => callback();
  board.init();

  return { board, srv, vmDom, watch: (name) => watchers[name]() };
}

const data = (id, text = id, extra = {}) => ({ id, text, x: 0, y: 0, ...extra });
const placed = (id, x, y, extra = {}) =>
  data(id, id, { x, y, placed: true, ...extra });
const shownAt = (board) =>
  board.visibleNotes.map((note) => [note.left, note.top]);
const storedAt = (board) =>
  board.visibleNotes.map((note) => [note.model.x, note.model.y]);
const ids = (board) => board.visibleNotes.map((note) => note.id);
const key = (name, extra = {}) => ({
  key: name,
  preventDefault: vi.fn(),
  ...extra,
});
const pointer = (x, y, extra = {}) => ({
  clientX: x,
  clientY: y,
  pointerId: 1,
  button: 0,
  ...extra,
});

describe("VmWhiteBoard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ─── init / persistence ──────────────────────────────────────

  describe("init", () => {
    it("cleans the trash and creates viewmodels for stored notes", () => {
      const { board, srv } = createBoard({ stored: [data("a"), data("b")] });
      expect(srv.cleanupTrash).toHaveBeenCalledWith(30);
      expect(board.stickyNotes[0]).toBeInstanceOf(VmStickyNote);
      expect(ids(board)).toEqual(["a", "b"]);
    });

    it("ignores deleted, empty and broken entries", () => {
      const { board } = createBoard({
        stored: [
          data("a"),
          data("b", "b", { deleted: true }),
          data("c", "  "),
          { id: "d" },
          null,
        ],
      });
      expect(ids(board)).toEqual(["a"]);
    });

    it("gives notes with a duplicate id a new one", () => {
      const { board } = createBoard({ stored: [data("a", "1"), data("a", "2")] });
      expect(ids(board)).toEqual(["a", "new-1"]);
    });

    it("does not write to the storage", () => {
      const { srv } = createBoard({ stored: [data("a")] });
      expect(srv.saveNotes).not.toHaveBeenCalled();
    });
  });

  describe("save", () => {
    it("stores the models", () => {
      const { board, srv } = createBoard({ stored: [data("a")] });
      board.save();
      expect(srv.saveNotes).toHaveBeenCalledWith([board.stickyNotes[0].model]);
    });

    it("exposes failures until saving works again", () => {
      const { board, srv } = createBoard();
      srv.saveNotes.mockReturnValueOnce(false);
      board.save();
      expect(board.isSaveFailed).toBe(true);
      board.save();
      expect(board.isSaveFailed).toBe(false);
    });

    it("saveDraft only saves while editing", () => {
      const { board, srv } = createBoard();
      board.saveDraft();
      expect(srv.saveNotes).not.toHaveBeenCalled();
      board.startEditing("a");
      board.saveDraft();
      expect(srv.saveNotes).toHaveBeenCalledTimes(1);
    });
  });

  describe("onStorageChange", () => {
    it("reloads notes, but keeps the one being edited", () => {
      const { board, srv } = createBoard({ stored: [data("a"), data("b")] });
      board.editNoteById("a");
      board.updateEditingText("a, edited here");
      srv.loadNotes.mockReturnValue([data("a"), data("c")]);

      board.onStorageChange({ key: "notes" });

      expect(board.visibleNotes.map((n) => n.text)).toEqual([
        "a, edited here",
        "c",
      ]);
    });

    it("keeps a new note that no other tab knows", () => {
      const { board, srv } = createBoard();
      board.startEditing("new");
      srv.loadNotes.mockReturnValue([data("a")]);
      board.onStorageChange({ key: "notes" });
      expect(board.visibleNotes.map((n) => n.text)).toEqual(["a", "new"]);
    });

    it("ignores other keys", () => {
      const { board, srv } = createBoard({ stored: [data("a")] });
      srv.loadNotes.mockReturnValue([]);
      board.onStorageChange({ key: "other" });
      expect(ids(board)).toEqual(["a"]);
    });
  });

  // ─── Layout ──────────────────────────────────────────────────

  describe("automatic layout", () => {
    const five = ["a", "b", "c", "d", "e"].map((id) => data(id));

    it("fills rows, starting below the stack from the second row on", () => {
      const { board } = createBoard({ stored: five, width: 860 });
      expect(shownAt(board)).toEqual([
        [240, 24],
        [440, 24],
        [640, 24],
        [20, 224],
        [220, 224],
      ]);
    });

    it("starts below the stack if there is no space beside it", () => {
      const { board } = createBoard({ stored: five.slice(0, 2), width: 375 });
      expect(shownAt(board)).toEqual([
        [20, 224],
        [20, 424],
      ]);
    });

    it("always advances, even if nothing fits", () => {
      const { board } = createBoard({ stored: five.slice(0, 2), width: 100 });
      expect(shownAt(board)).toEqual([
        [20, 224],
        [20, 424],
      ]);
    });

    it("follows the viewport without touching stored positions", () => {
      const { board, vmDom, srv, watch } = createBoard({ stored: five });
      vmDom.viewportWidth = 375;
      watch("_vmDom.viewportWidth");
      expect(shownAt(board)[0]).toEqual([20, 224]);
      expect(storedAt(board)[0]).toEqual([0, 0]);
      expect(srv.saveNotes).not.toHaveBeenCalled();
    });

    it("uses the injected config", () => {
      const { board } = createBoard({
        stored: five.slice(0, 2),
        config: { ...CONFIG, noteWidth: 100, noteGap: 10, initialX: 300 },
      });
      expect(shownAt(board)).toEqual([
        [300, 24],
        [410, 24],
      ]);
    });
  });

  describe("board arranged by hand", () => {
    it("shows stored positions", () => {
      const { board } = createBoard({
        stored: [placed("a", 500, 300), placed("b", 7, 9)],
      });
      expect(shownAt(board)).toEqual([
        [500, 300],
        [7, 9],
      ]);
    });

    it("flows only as long as the viewport is too narrow", () => {
      const { board, vmDom, watch } = createBoard({
        stored: [placed("a", 500, 300), placed("b", 7, 9)],
      });
      vmDom.viewportWidth = 600;
      watch("_vmDom.viewportWidth");
      expect(shownAt(board)).toEqual([
        [240, 24],
        [20, 224],
      ]);
      expect(storedAt(board)).toEqual([
        [500, 300],
        [7, 9],
      ]);

      vmDom.viewportWidth = 1024;
      watch("_vmDom.viewportWidth");
      expect(shownAt(board)).toEqual(storedAt(board));
    });

    it("places new notes right of the newest one", () => {
      const { board } = createBoard({ stored: [placed("a", 300, 400)] });
      board.createNote("new");
      expect(shownAt(board)[1]).toEqual([500, 400]);
      expect(board.stickyNotes[1].model.placed).toBe(true);
    });

    it("starts a new row if that spot is taken or outside", () => {
      const taken = createBoard({
        stored: [placed("a", 550, 450), placed("b", 300, 400)],
      }).board;
      expect(taken.getNextNotePosition()).toEqual({ x: 20, y: 650 });

      const outside = createBoard({ stored: [placed("a", 800, 400)] }).board;
      expect(outside.getNextNotePosition()).toEqual({ x: 20, y: 600 });
    });
  });

  // ─── Search ──────────────────────────────────────────────────

  describe("search", () => {
    const stored = [
      placed("old match", 500, 300, { createdAt: "2024-01-01" }),
      placed("other", 100, 500, { createdAt: "2024-02-01" }),
      placed("new match", 700, 300, { createdAt: "2024-03-01" }),
    ];
    const search = ({ board, watch }, query) => {
      board.searchQuery = query;
      watch("searchQuery");
    };

    it("shows only matches, newest first from the start of the board", () => {
      const context = createBoard({ stored });
      search(context, "MATCH");
      const [oldMatch, other, newMatch] = context.board.stickyNotes;

      expect([newMatch.left, newMatch.top]).toEqual([240, 24]);
      expect([oldMatch.left, oldMatch.top]).toEqual([440, 24]);
      expect(context.board.isNoteVisible(other)).toBe(false);
      expect(context.board.isNoteVisible(newMatch)).toBe(true);
    });

    it("does not touch stored positions, even if something is saved", () => {
      const context = createBoard({ stored });
      search(context, "match");
      context.board.save();
      expect(
        context.srv.saveNotes.mock.calls[0][0].map((m) => [m.x, m.y]),
      ).toEqual([
        [500, 300],
        [100, 500],
        [700, 300],
      ]);
    });

    it.each(["toggleSearch", "closePopups", "toggleAbout", "clearSearch"])(
      "%s brings all notes back",
      (method) => {
        const context = createBoard({ stored });
        context.board.toggleSearch();
        search(context, "match");
        context.board[method]();
        expect(context.board.searchQuery).toBe("");
        expect(shownAt(context.board)).toEqual(storedAt(context.board));
      },
    );

    it("treats a blank query as no search", () => {
      const context = createBoard({ stored });
      search(context, "   ");
      expect(context.board.isSearching).toBe(false);
      expect(shownAt(context.board)).toEqual(storedAt(context.board));
    });

    it("knows when nothing matches", () => {
      const context = createBoard({ stored });
      expect(context.board.hasNoFilterResults).toBe(false);
      search(context, "match");
      expect(context.board.hasNoFilterResults).toBe(false);
      search(context, "xyz");
      expect(context.board.hasNoFilterResults).toBe(true);
    });

    it("never matches deleted notes", () => {
      const { board } = createBoard({ stored });
      board.stickyNotes[0].model.deleted = true;
      expect(board.matchesSearch(board.stickyNotes[0])).toBe(false);
    });

    it("focuses the input and finishes editing when opened", () => {
      const { board, vmDom } = createBoard();
      board.startEditing("a");
      board.toggleSearch();
      vi.runAllTimers();
      expect(board.editingNote).toBeNull();
      expect(board.isSearchOpen).toBe(true);
      expect(vmDom.focusSearchInput).toHaveBeenCalled();
    });

    it("ends when a result is opened", () => {
      const context = createBoard({ stored });
      context.board.toggleSearch();
      search(context, "match");
      context.board.editNoteById("new match");
      expect(context.board.isSearchOpen).toBe(false);
      expect(context.board.editingNote.left).toBe(700);
    });
  });

  it("only one popup is open at a time", () => {
    const { board } = createBoard();
    board.toggleSearch();
    board.toggleAbout();
    expect([board.isSearchOpen, board.isAboutOpen]).toEqual([false, true]);
    board.toggleSearch();
    expect([board.isSearchOpen, board.isAboutOpen]).toEqual([true, false]);
    board.toggleAbout();
    board.toggleAbout();
    expect([board.isSearchOpen, board.isAboutOpen]).toEqual([false, false]);
  });

  // ─── Keyboard, paste, mobile input ───────────────────────────

  describe("onKeyDown", () => {
    it("spawns a note for a printable character", () => {
      const { board } = createBoard();
      const event = key("a");
      board.onKeyDown(event);
      expect(board.editingNote.text).toBe("a");
      expect(event.preventDefault).toHaveBeenCalled();
    });

    it.each([
      ["Ctrl", key("a", { ctrlKey: true })],
      ["Meta", key("a", { metaKey: true })],
      ["Alt", key("a", { altKey: true })],
      ["composition", key("a", { isComposing: true })],
      ["Tab", key("Tab")],
      ["Shift", key("Shift")],
      ["Enter", key("Enter")],
      ["Escape", key("Escape")],
    ])("ignores %s", (_, event) => {
      const { board } = createBoard();
      board.onKeyDown(event);
      expect(board.editingNote).toBeNull();
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it("accepts AltGr characters, which report as Ctrl+Alt", () => {
      const { board } = createBoard();
      board.onKeyDown(
        key("@", {
          ctrlKey: true,
          altKey: true,
          getModifierState: (name) => name === "AltGraph",
        }),
      );
      expect(board.editingNote.text).toBe("@");
    });

    it("appends keys until the editor has focus", () => {
      const { board, vmDom } = createBoard();
      for (const name of ["a", "b", "Enter", "c"]) board.onKeyDown(key(name));
      expect(board.editingNote.text).toBe("ab\nc");
      expect(board.stickyNotes).toHaveLength(1);

      vmDom.isEditorFocused.mockReturnValue(true);
      board.onKeyDown(key("d"));
      expect(board.editingNote.text).toBe("ab\nc");
    });

    it("leaves Space and Enter to focused buttons", () => {
      const { board, vmDom } = createBoard();
      vmDom.isButton.mockReturnValue(true);
      board.onKeyDown(key(" "));
      expect(board.editingNote).toBeNull();
      board.onKeyDown(key("a"));
      expect(board.editingNote.text).toBe("a");
    });

    it.each(["toggleSearch", "toggleAbout"])(
      "after %s, ignores typing and closes on Escape",
      (method) => {
        const { board } = createBoard();
        board[method]();
        board.onKeyDown(key("a"));
        expect(board.editingNote).toBeNull();
        board.onKeyDown(key("Escape"));
        expect(board.isSearchOpen || board.isAboutOpen).toBe(false);
      },
    );
  });

  describe("onInput (mobile keyboard)", () => {
    it("spawns a note and appends further input", () => {
      const { board } = createBoard();
      const target = { value: "He" };
      board.onInput({ target });
      expect(target.value).toBe("");
      target.value = "llo";
      board.onInput({ target });
      expect(board.editingNote.text).toBe("Hello");
    });
  });

  describe("onPaste", () => {
    const paste = (text) => ({
      clipboardData: { getData: () => text },
      preventDefault: vi.fn(),
    });

    it("creates, saves and reveals a trimmed note with plain newlines", () => {
      const { board, srv, vmDom } = createBoard();
      board.onPaste(paste("  a\r\nb\n "));
      expect(board.stickyNotes[0].text).toBe("a\nb");
      expect(srv.saveNotes).toHaveBeenCalled();
      expect(vmDom.revealNote).toHaveBeenCalledWith("new-1");
    });

    it("ignores empty clipboards, open popups and running edits", () => {
      const { board } = createBoard();
      board.onPaste(paste("  "));
      board.onPaste({ clipboardData: null });
      board.toggleSearch();
      board.onPaste(paste("a"));
      board.toggleAbout();
      board.onPaste(paste("a"));
      board.closePopups();
      expect(board.stickyNotes).toHaveLength(0);
      board.startEditing("x");
      board.onPaste(paste("a"));
      expect(board.stickyNotes).toHaveLength(1);
    });
  });

  // ─── Editing ─────────────────────────────────────────────────

  describe("editing", () => {
    it("createNewNote starts one empty note, not several", () => {
      const { board, vmDom } = createBoard();
      board.createNewNote();
      board.createNewNote();
      expect(board.stickyNotes).toHaveLength(1);
      vi.runAllTimers();
      expect(vmDom.focusEditor).toHaveBeenCalledTimes(1);
    });

    it("does not change the order of notes", () => {
      const { board } = createBoard({ stored: [data("a"), data("b"), data("c")] });
      const before = shownAt(board);
      for (const id of ["b", "a", "c"]) board.editNoteById(id);
      board.confirmEditing();
      expect(ids(board)).toEqual(["a", "b", "c"]);
      expect(shownAt(board)).toEqual(before);
    });

    it("hides the edited note, its card is shown instead", () => {
      const { board } = createBoard({ stored: [data("a")] });
      board.editNoteById("a");
      expect(board.isNoteVisible(board.stickyNotes[0])).toBe(false);
      expect(board.editorPosition).toEqual({
        left: "240px",
        top: "24px",
        "--note-bg": "#ffeb3b",
      });
      expect(board.menuPosition).toEqual({ left: "240px", top: "214px" });
      board.confirmEditing();
      expect(board.editorPosition).toEqual({});
      expect(board.menuPosition).toEqual({});
    });

    it("ignores unknown and deleted notes", () => {
      const { board } = createBoard({ stored: [data("a")] });
      board.stickyNotes[0].model.deleted = true;
      board.editNoteById("a");
      board.editNoteById("x");
      expect(board.editingNote).toBeNull();
    });

    it("saves when switching to another note and drops an empty one", () => {
      const { board, srv } = createBoard({ stored: [data("a")] });
      board.createNewNote();
      board.editNoteById("a");
      expect(srv.saveNotes).toHaveBeenCalled();
      expect(ids(board)).toEqual(["a"]);
      expect(board.editingNote.id).toBe("a");
    });

    it("Ctrl+Enter and Cmd+Enter confirm, Enter does not", () => {
      const { board, srv } = createBoard();
      board.startEditing("a");
      board.onEditingKeyDown(key("Enter"));
      expect(board.editingNote).not.toBeNull();
      board.onEditingKeyDown(key("Enter", { ctrlKey: true }));
      expect(board.editingNote).toBeNull();
      expect(srv.saveNotes).toHaveBeenCalled();
      board.startEditing("b");
      board.onEditingKeyDown(key("Enter", { metaKey: true }));
      expect(board.editingNote).toBeNull();
    });

    it("confirming an emptied note deletes it, with its old text in the trash", () => {
      const { board, srv } = createBoard({ stored: [data("a", "old text")] });
      board.editNoteById("a");
      board.updateEditingText(" ");
      board.confirmEditing();
      expect(board.visibleNotes).toHaveLength(0);
      expect(srv.moveToTrash.mock.calls[0][0].text).toBe("old text");
    });

    it("Escape restores the previous text of an existing note", () => {
      const { board } = createBoard({ stored: [data("a", "old")] });
      board.editNoteById("a");
      board.updateEditingText("new");
      board.onKeyDown(key("Escape"));
      expect(board.editingNote).toBeNull();
      expect(board.stickyNotes[0].text).toBe("old");
    });

    it("Escape discards a new note", () => {
      const { board, srv } = createBoard();
      board.startEditing("draft");
      board.onKeyDown(key("Escape"));
      expect(board.visibleNotes).toHaveLength(0);
      expect(srv.moveToTrash.mock.calls[0][0].text).toBe("draft");
    });

    it("confirms on blur, except right after the start", () => {
      const { board } = createBoard();
      board.startEditing("a");
      board.onEditorBlur();
      expect(board.editingNote).not.toBeNull();
      vi.advanceTimersByTime(250);
      board.onEditorBlur();
      expect(board.editingNote).toBeNull();
    });

    it("updateEditingText, confirm and cancel do nothing without a note", () => {
      const { board, srv } = createBoard();
      board.updateEditingText("a");
      board.confirmEditing();
      board.cancelEditing();
      expect(srv.saveNotes).not.toHaveBeenCalled();
    });

    it("shows the hint only on an empty board", () => {
      const { board } = createBoard();
      expect(board.isHintVisible).toBe(true);
      board.startEditing("a");
      expect(board.isHintVisible).toBe(false);
      board.confirmEditing();
      expect(board.isHintVisible).toBe(false);
    });
  });

  describe("onWhiteBoardClick", () => {
    it("confirms editing and closes the search on the background", () => {
      const { board } = createBoard();
      board.startEditing("a");
      board.onWhiteBoardClick({});
      expect(board.editingNote).toBeNull();
      board.toggleSearch();
      board.onWhiteBoardClick({});
      expect(board.isSearchOpen).toBe(false);
    });

    it.each([
      "isOnStickyNote",
      "isOnFab",
      "isOnPopup",
      "isOnEmptyStateContainer",
      "isOnSelectedNoteMenu",
    ])("does nothing for %s", (flag) => {
      const { board, vmDom } = createBoard();
      vmDom.analyzeClickTarget.mockReturnValue({ ...NOWHERE, [flag]: true });
      board.startEditing("a");
      board.onWhiteBoardClick({});
      expect(board.editingNote).not.toBeNull();
    });
  });

  // ─── Deleting ────────────────────────────────────────────────

  describe("deleteEditingNote", () => {
    const start = () => {
      const context = createBoard({ stored: [data("a"), data("b")] });
      context.board.editNoteById("a");
      context.board.deleteEditingNote();
      return context;
    };

    it("deletes at once and keeps the card for the animation", () => {
      const { board, srv } = start();
      expect(srv.moveToTrash.mock.calls[0][0].id).toBe("a");
      expect(srv.saveNotes).toHaveBeenCalled();
      expect(board.isDeleting).toBe(true);
      expect(board.editingNote.id).toBe("a");

      vi.advanceTimersByTime(300);
      expect(board.isDeleting).toBe(false);
      expect(board.editingNote).toBeNull();
      expect(ids(board)).toEqual(["b"]);
      expect(shownAt(board)).toEqual([[240, 24]]);
    });

    it("never deletes a note that is opened during the animation", () => {
      const { board, srv } = start();
      board.editNoteById("b");
      vi.advanceTimersByTime(1000);
      expect(board.editingNote.id).toBe("b");
      expect(ids(board)).toEqual(["b"]);
      expect(srv.moveToTrash).toHaveBeenCalledTimes(1);
    });

    it("survives blur, clicks and typing during the animation", () => {
      const { board } = start();
      board.onEditorBlur();
      board.onWhiteBoardClick({});
      board.onKeyDown(key("x"));
      vi.advanceTimersByTime(1000);
      expect(board.isDeleting).toBe(false);
      expect(board.editingNote.text).toBe("x");
      expect(board.visibleNotes.map((n) => n.text)).toEqual(["b", "x"]);
    });
  });

  // ─── Color presets ───────────────────────────────────────────

  describe("setColor", () => {
    it("applies a preset to the editing note, saves and keeps editing", () => {
      const { board, srv } = createBoard({ stored: [data("a")] });
      board.editNoteById("a");
      board.setColor("pink");
      expect(board.editingNote.model.color).toBe("pink");
      expect(board.editingNote.colorId).toBe("pink");
      expect(srv.saveNotes).toHaveBeenCalledTimes(1);
      expect(board.editingNote).not.toBeNull();
    });

    it("ignores unknown preset ids", () => {
      const { board, srv } = createBoard({ stored: [data("a")] });
      board.editNoteById("a");
      board.setColor("chartreuse");
      expect(board.editingNote.model.color).toBeNull();
      expect(srv.saveNotes).not.toHaveBeenCalled();
    });

    it("does nothing without an editing note", () => {
      const { board, srv } = createBoard({ stored: [data("a")] });
      board.setColor("pink");
      expect(board.stickyNotes[0].model.color).toBeNull();
      expect(srv.saveNotes).not.toHaveBeenCalled();
    });

    it("does nothing while deleting", () => {
      const { board } = createBoard({ stored: [data("a")] });
      board.editNoteById("a");
      board.deleteEditingNote();
      board.setColor("pink");
      expect(board.stickyNotes[0].model.color).toBeNull();
    });
  });

  describe("togglePin", () => {
    it("pins and unpins the editing note, saves and keeps editing", () => {
      const { board, srv } = createBoard({ stored: [data("a")] });
      board.editNoteById("a");
      board.togglePin();
      expect(board.editingNote.model.pinned).toBe(true);
      expect(board.editingNote.pinned).toBe(true);
      expect(srv.saveNotes).toHaveBeenCalledTimes(1);
      expect(board.editingNote).not.toBeNull();
      board.togglePin();
      expect(board.editingNote.model.pinned).toBe(false);
      expect(srv.saveNotes).toHaveBeenCalledTimes(2);
    });

    it("does nothing without an editing note", () => {
      const { board, srv } = createBoard({ stored: [data("a")] });
      board.togglePin();
      expect(board.stickyNotes[0].model.pinned).toBe(false);
      expect(srv.saveNotes).not.toHaveBeenCalled();
    });

    it("does nothing while deleting", () => {
      const { board } = createBoard({ stored: [data("a")] });
      board.editNoteById("a");
      board.deleteEditingNote();
      board.togglePin();
      expect(board.stickyNotes[0].model.pinned).toBe(false);
    });
  });

  // ─── Color filter ────────────────────────────────────────────

  describe("color filter", () => {
    const stored = [
      placed("old pink", 500, 300, { createdAt: "2024-01-01", color: "pink" }),
      placed("blue", 100, 500, { createdAt: "2024-02-01", color: "blue" }),
      placed("new pink", 700, 300, { createdAt: "2024-03-01", color: "pink" }),
    ];

    it("toggles colors immutably and ignores unknown ids", () => {
      const { board } = createBoard({ stored });
      const before = board.colorFilter;
      board.toggleColorFilter("pink");
      expect(board.colorFilter).toEqual(["pink"]);
      expect(board.colorFilter).not.toBe(before);
      board.toggleColorFilter("blue");
      expect(board.colorFilter).toEqual(["pink", "blue"]);
      board.toggleColorFilter("pink");
      expect(board.colorFilter).toEqual(["blue"]);
      board.toggleColorFilter("chartreuse");
      expect(board.colorFilter).toEqual(["blue"]);
    });

    it("shows only matching colors, newest first, stored positions untouched", () => {
      const { board, srv } = createBoard({ stored });
      board.toggleColorFilter("pink");
      const [oldPink, blue, newPink] = board.stickyNotes;
      expect([newPink.left, newPink.top]).toEqual([240, 24]);
      expect([oldPink.left, oldPink.top]).toEqual([440, 24]);
      expect(board.isNoteVisible(blue)).toBe(false);
      board.save();
      expect(srv.saveNotes.mock.calls[0][0].map((m) => [m.x, m.y])).toEqual([
        [500, 300],
        [100, 500],
        [700, 300],
      ]);
    });

    it("combines with the text search (AND)", () => {
      const { board } = createBoard({ stored });
      board.toggleColorFilter("pink");
      board.searchQuery = "new";
      expect(
        board.visibleNotes
          .filter((n) => board.isNoteVisible(n))
          .map((n) => n.text),
      ).toEqual(["new pink"]);
    });

    it("exempts pinned notes from both filters", () => {
      const { board } = createBoard({
        stored: [
          data("match", "apple", { color: "pink" }),
          data("wrongColor", "apple", { color: "blue" }),
          data("wrongText", "banana", { color: "pink" }),
          data("pinned", "banana", { color: "blue", pinned: true }),
        ],
      });
      board.searchQuery = "apple";
      board.toggleColorFilter("pink");
      const byId = Object.fromEntries(board.stickyNotes.map((n) => [n.id, n]));
      expect(board.matchesFilters(byId.match)).toBe(true);
      expect(board.matchesFilters(byId.wrongColor)).toBe(false);
      expect(board.matchesFilters(byId.wrongText)).toBe(false);
      expect(board.matchesFilters(byId.pinned)).toBe(true);
      expect(board.isNoteVisible(byId.pinned)).toBe(true);
      expect(board.isNoteVisible(byId.wrongColor)).toBe(false);
    });

    it("flows pinned notes first, then matches, each newest first", () => {
      const { board } = createBoard({
        width: 1280,
        stored: [
          placed("match old", 500, 300, { createdAt: "2024-01-01", color: "pink" }),
          placed("pinned old", 100, 500, { createdAt: "2024-02-01", color: "blue", pinned: true }),
          placed("match new", 700, 300, { createdAt: "2024-03-01", color: "pink" }),
          placed("pinned new", 300, 700, { createdAt: "2024-04-01", color: "blue", pinned: true }),
          placed("hidden", 900, 900, { createdAt: "2024-05-01", color: "blue" }),
        ],
      });
      board.toggleColorFilter("pink");
      // The array order never changes (x-for stability); the layout shows in
      // the displayed positions
      const at = Object.fromEntries(
        board.visibleNotes.map((n) => [n.text, [n.left, n.top]]),
      );
      expect(at["pinned new"]).toEqual([240, 24]);
      expect(at["pinned old"]).toEqual([440, 24]);
      expect(at["match new"]).toEqual([640, 24]);
      expect(at["match old"]).toEqual([840, 24]);
      const hidden = board.visibleNotes.find((n) => n.text === "hidden");
      expect(board.isNoteVisible(hidden)).toBe(false);
    });

    it("clearing the filter restores the arranged layout", () => {
      const { board } = createBoard({ stored });
      const before = shownAt(board);
      board.toggleColorFilter("pink");
      board.clearColorFilter();
      expect(board.colorFilter).toEqual([]);
      expect(shownAt(board)).toEqual(before);
    });

    it("closePopups clears the search but keeps the color filter", () => {
      const { board } = createBoard({ stored });
      board.toggleSearch();
      board.searchQuery = "pink";
      board.toggleColorFilter("pink");
      board.closePopups();
      expect(board.searchQuery).toBe("");
      expect(board.colorFilter).toEqual(["pink"]);
      expect(board.isFilteringByColor).toBe(true);
    });

    it("re-layouts when the colorFilter watcher fires", () => {
      const { board, watch } = createBoard({ stored });
      board.colorFilter = ["pink"];
      watch("colorFilter");
      expect(board.isNoteVisible(board.stickyNotes[1])).toBe(false);
      expect(board.stickyNotes[2].left).toBe(240);
    });

    it("knows when nothing matches", () => {
      const { board } = createBoard({ stored });
      expect(board.hasNoFilterResults).toBe(false);
      board.toggleColorFilter("yellow");
      expect(board.hasNoFilterResults).toBe(true);
    });

    it("counts pinned notes as visible results", () => {
      const { board } = createBoard({
        stored: [...stored, data("pinned", "pinned", { color: "blue", pinned: true })],
      });
      board.toggleColorFilter("yellow");
      expect(board.hasNoFilterResults).toBe(false);
      expect(board.visibleNotes.some((n) => board.isNoteVisible(n))).toBe(true);
    });

    it("auto-pins notes created while a color filter is active", () => {
      const { board } = createBoard({ stored });
      board.toggleColorFilter("pink");
      board.startEditing("typed");
      expect(board.editingNote.pinned).toBe(true);
      board.confirmEditing();
      board.createNote("pasted");
      expect(board.visibleNotes.find((n) => n.text === "pasted").pinned).toBe(true);
    });

    it("does not pin for a search that ends when editing starts", () => {
      // Creation is blocked while the search popup is open, and startEditing
      // closes it - so only the persistent color filter can auto-pin
      const { board } = createBoard({ stored });
      board.toggleSearch();
      board.searchQuery = "pink";
      board.startEditing("typed");
      expect(board.searchQuery).toBe("");
      expect(board.editingNote.pinned).toBe(false);
    });

    it("does not pin notes created without a filter", () => {
      const { board } = createBoard({ stored });
      board.startEditing("typed");
      expect(board.editingNote.pinned).toBe(false);
      board.confirmEditing();
      board.createNote("pasted");
      expect(board.visibleNotes.find((n) => n.text === "pasted").pinned).toBe(false);
    });

    it("editing an existing note does not change its pin", () => {
      const { board } = createBoard({ stored });
      board.toggleColorFilter("pink");
      board.editNoteById("blue");
      expect(board.editingNote.pinned).toBe(false);
    });

    it("isFilterEmpty only when a filter hides everything", () => {
      const { board } = createBoard({
        stored: [data("a", "a", { color: "pink" })],
      });
      expect(board.isFilterEmpty).toBe(false);
      board.toggleColorFilter("blue");
      expect(board.isFilterEmpty).toBe(true);
      board.clearColorFilter();
      expect(board.isFilterEmpty).toBe(false);
    });

    it("pinned notes prevent the filter empty state", () => {
      const { board } = createBoard({
        stored: [data("a", "a", { color: "pink", pinned: true })],
      });
      board.toggleColorFilter("blue");
      expect(board.isFilterEmpty).toBe(false);
    });

    it("is not filter-empty while editing", () => {
      const { board } = createBoard({
        stored: [data("a", "a", { color: "pink" })],
      });
      board.toggleColorFilter("blue");
      board.startEditing("x");
      expect(board.isFilterEmpty).toBe(false);
    });

    it("clearFilters clears search and color filter together", () => {
      const { board } = createBoard({ stored: [data("a")] });
      board.toggleSearch();
      board.searchQuery = "xyz";
      board.toggleColorFilter("pink");
      board.clearFilters();
      expect(board.searchQuery).toBe("");
      expect(board.colorFilter).toEqual([]);
      expect(board.isFilteringActive).toBe(false);
    });
  });

  // ─── Moving ──────────────────────────────────────────────────

  describe("moving", () => {
    const start = (stored = [data("a"), data("b")]) => {
      const context = createBoard({ stored });
      context.board.editNoteById("a");
      context.board.onDragStart(pointer(400, 240));
      return context;
    };

    it("moves the note with the pointer and saves on release", () => {
      const { board, srv, vmDom } = start();
      expect(vmDom.capturePointer).toHaveBeenCalled();
      expect(board.dragIcon).toBe("touch_app");

      board.onDragMove(pointer(450, 340));
      expect(board.isDragging).toBe(true);
      expect(shownAt(board)[0]).toEqual([290, 124]);

      board.onDragEnd(pointer(450, 340));
      expect(board.isDragging).toBe(false);
      expect(board.dragIcon).toBe("pan_tool");
      expect(srv.saveNotes).toHaveBeenCalledTimes(1);
      expect(storedAt(board)).toEqual([
        [290, 124],
        [440, 24],
      ]);
    });

    it("puts the moved note on top", () => {
      const { board } = start([data("a"), data("b", "b", { z: 5 })]);
      board.onDragMove(pointer(450, 340));
      board.onDragEnd(pointer(450, 340));
      expect(board.stickyNotes[0].model.z).toBe(6);
      expect(board.getNotePosition(board.stickyNotes[0])).toEqual({
        left: "290px",
        top: "124px",
        "--note-z": 6,
        "--note-bg": "#ffeb3b",
      });
    });

    it("keeps the note on the board", () => {
      const { board } = start();
      board.onDragMove(pointer(-500, -500));
      expect(shownAt(board)[0]).toEqual([0, 0]);
      board.onDragMove(pointer(5000, 5000));
      expect(shownAt(board)[0]).toEqual([824, 4784]);
    });

    it("ignores clicks, other pointers and other buttons", () => {
      const { board, srv } = start();
      board.onDragMove(pointer(401, 241));
      board.onDragMove(pointer(600, 600, { pointerId: 2 }));
      board.onDragEnd(pointer(600, 600, { pointerId: 2 }));
      expect(board.isDragging).toBe(false);
      board.onDragEnd(pointer(401, 241));
      expect(srv.saveNotes).not.toHaveBeenCalled();
      expect(board.stickyNotes[1].model.placed).toBe(false);

      board.onDragStart(pointer(400, 240, { button: 2 }));
      board.onDragMove(pointer(600, 600));
      expect(board.isDragging).toBe(false);
    });

    it("does not end editing on blur, but on Escape", () => {
      const { board } = start();
      board.onDragMove(pointer(450, 340));
      vi.advanceTimersByTime(1000);
      board.onEditorBlur();
      expect(board.editingNote).not.toBeNull();

      board.onKeyDown(key("Escape"));
      expect(board.isDragging).toBe(false);
      board.onDragMove(pointer(500, 500));
      expect(shownAt(board)[0]).toEqual([290, 124]);
    });
  });

  // ─── Icon animation ──────────────────────────────────────────

  describe("icon animation", () => {
    it("alternates icons for a while when a note is opened", () => {
      const { board } = createBoard({ stored: [data("a")] });
      board.editNoteById("a");
      vi.advanceTimersByTime(1400);
      expect(board.deleteIcon).toBe("delete_forever");
      expect(board.dragIcon).toBe("touch_app");
      vi.advanceTimersByTime(10000);
      expect(board.deleteIcon).toBe("delete");
      expect(vi.getTimerCount()).toBe(0);
    });

    it("does not swap icons after it was stopped halfway", () => {
      const { board } = createBoard({ stored: [data("a")] });
      board.editNoteById("a");
      vi.advanceTimersByTime(1250); // faded out, swap pending
      board.stopIconAnimation();
      vi.advanceTimersByTime(1000);
      expect(board.deleteIcon).toBe("delete");
      expect(board.iconOpacity).toBe(1);
    });

    it("shows the delete icon state on hover", () => {
      const { board } = createBoard();
      board.onDeleteEnter();
      expect(board.deleteIcon).toBe("delete_forever");
      board.onDeleteLeave();
      expect(board.deleteIcon).toBe("delete");
    });
  });
});
