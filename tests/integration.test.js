import { describe, it, expect, afterEach } from "vitest";
import { loadPage } from "./helpers/load-page.js";

const FOCUS_DELAY = 70;
const DELETE_DELAY = 330;
const POPUP_FADE = 150;

const note = (id, text, extra = {}) => ({
  id,
  text,
  x: 0,
  y: 0,
  createdAt: `2025-01-0${id}T10:00:00.000Z`,
  ...extra,
});
const FRUITS = [note("1", "apple"), note("2", "banana"), note("3", "apricot")];
const FRUITS_LAYOUT = {
  apple: "240,24",
  banana: "440,24",
  apricot: "640,24",
};

describe("App (index.html with Alpine.js)", () => {
  let page;
  const open = async (options) => (page = await loadPage(options));
  const boardClick = () => page.click(page.$(".hidden-input"));
  const search = async (query) => {
    await page.click(page.$(".fab-search"));
    await page.input(page.$(".popup-search input"), query);
  };
  const edit = async (text) => {
    await page.click(page.noteElement(text));
    await page.wait(FOCUS_DELAY);
  };
  const drag = async (text, dx, dy) => {
    await edit(text);
    const handle = page.$(".btn-drag");
    await page.pointer("pointerdown", handle, 400, 300);
    await page.pointer("pointermove", handle, 400 + dx, 300 + dy);
    await page.pointer("pointerup", handle, 400 + dx, 300 + dy);
  };

  afterEach(() => {
    expect(page.errors).toEqual([]);
    page.close();
  });

  it("shows stored notes in order of creation", async () => {
    await open({ notes: FRUITS });
    expect(page.shown()).toEqual(FRUITS_LAYOUT);
    expect(page.isEditing()).toBe(false);
  });

  it("removes all x-cloak attributes", async () => {
    await open();
    expect(page.$("[x-cloak]")).toBeNull();
    expect(page.isShown(page.$(".add-hint-text"))).toBe(true);
  });

  describe("search", () => {
    it("shows all matches side by side, newest first", async () => {
      await open({ notes: FRUITS });
      await search("ap");
      expect(page.shown()).toEqual({ apricot: "240,24", apple: "440,24" });
    });

    it("brings every note back to its place when the search is closed", async () => {
      await open({ notes: FRUITS });
      await search("ap");
      await boardClick();
      await page.wait(POPUP_FADE);
      expect(page.isShown(page.$(".popup-search"))).toBe(false);
      expect(page.shown()).toEqual(FRUITS_LAYOUT);
    });

    it("never changes the stored notes", async () => {
      await open({ notes: FRUITS });
      await search("ap");
      await search("");
      expect(page.stored()).toEqual(FRUITS);
    });

    it("opens a result at its own place", async () => {
      await open({ notes: FRUITS });
      await search("apricot");
      await edit("apricot");
      expect(page.editor().value).toBe("apricot");
      expect(page.$(".sticky-note.editing").style.left).toBe("640px");
      expect(Object.keys(page.shown())).toEqual(["apple", "banana"]);
    });

    it("tells when nothing matches", async () => {
      await open({ notes: FRUITS });
      await search("xyz");
      expect(page.shown()).toEqual({});
      expect(page.isShown(page.$(".search-empty"))).toBe(true);
    });
  });

  describe("writing", () => {
    it("keeps newlines", async () => {
      await open();
      await page.press("a");
      await page.wait(FOCUS_DELAY);
      await page.input(page.editor(), "a\nb\n\nc");
      await page.press("Enter", { ctrlKey: true });

      expect(page.shown()).toEqual({ "a\nb\n\nc": "240,24" });
      expect(page.stored()[0].text).toBe("a\nb\n\nc");
    });

    it("keeps what is typed before the editor has focus", async () => {
      await open();
      for (const key of ["o", "n", "e", "Enter", "2"]) await page.press(key);
      await page.wait(FOCUS_DELAY);
      expect(page.editor().value).toBe("one\n2");
      expect(page.window.document.activeElement).toBe(page.editor());
    });

    it("appends new notes, also after a search", async () => {
      await open({ notes: FRUITS });
      await search("ap");
      await boardClick();
      await page.press("x");
      await page.press("Enter", { ctrlKey: true });
      await page.wait(FOCUS_DELAY);
      await page.press("Enter", { ctrlKey: true });
      expect(page.isEditing()).toBe(false);
      expect(page.stored().map((n) => n.id).slice(0, 3)).toEqual(["1", "2", "3"]);
      expect(Object.values(page.shown())[3]).toBe("20,224");
    });

    it("Escape reverts an edit and discards a new note", async () => {
      await open({ notes: FRUITS });
      await edit("apple");
      await page.input(page.editor(), "changed");
      await page.press("Escape");
      expect(page.shown()).toEqual(FRUITS_LAYOUT);

      await page.press("x");
      await page.wait(FOCUS_DELAY);
      await page.press("Escape");
      expect(page.shown()).toEqual(FRUITS_LAYOUT);
    });

    it("starts with an empty note from the app shortcut", async () => {
      await open({ search: "?action=new" });
      expect(page.isEditing()).toBe(true);
      expect(page.window.location.search).toBe("");
    });
  });

  describe("moving", () => {
    it("moves a note, stores it and leaves the others alone", async () => {
      await open({ notes: FRUITS });
      await drag("banana", 100, 250);
      await page.press("Enter", { ctrlKey: true });

      const moved = { ...FRUITS_LAYOUT, banana: "540,274" };
      expect(page.shown()).toEqual(moved);

      const notes = page.stored();
      page.close();
      await open({ notes });
      expect(page.shown()).toEqual(moved);
    });

    it("keeps the arrangement when the window gets narrow for a while", async () => {
      await open({ notes: FRUITS });
      await drag("banana", 100, 250);
      await page.press("Enter", { ctrlKey: true });
      const arranged = page.shown();

      await page.resize(390);
      expect(page.shown()).toEqual({
        apple: "20,224",
        banana: "20,424",
        apricot: "20,624",
      });
      await page.resize(1024);
      expect(page.shown()).toEqual(arranged);
    });

    it("does nothing when the handle is only clicked", async () => {
      await open({ notes: FRUITS });
      await drag("banana", 1, 1);
      expect(page.stored().some((n) => n.placed)).toBe(false);
    });
  });

  it("deletes the right note when another one is opened immediately", async () => {
    await open({ notes: FRUITS });
    await edit("apple");
    await page.click(page.$(".btn-delete"));
    await page.click(page.noteElement("banana"));
    await page.wait(DELETE_DELAY);

    expect(page.editor().value).toBe("banana");
    await page.press("Enter", { ctrlKey: true });
    expect(page.shown()).toEqual({ banana: "240,24", apricot: "440,24" });
  });

  it("takes over changes from another tab", async () => {
    await open({ notes: FRUITS });
    page.window.localStorage.foss_kulli_notes = JSON.stringify([
      ...FRUITS,
      note("4", "cherry"),
    ]);
    page.window.dispatchEvent(
      new page.window.StorageEvent("storage", { key: "foss_kulli_notes" }),
    );
    await page.wait(10);
    expect(Object.keys(page.shown())).toContain("cherry");
  });

  describe("colors and pins (rendering)", () => {
    const bgOf = (text) =>
      page.noteElement(text).style.getPropertyValue("--note-bg");
    const pinOf = (text) =>
      page.noteElement(text).querySelector(".pin-indicator");

    it("renders stored preset colors, legacy notes stay yellow", async () => {
      await open({
        notes: [note("1", "apple", { color: "pink" }), note("2", "banana")],
      });
      expect(bgOf("apple")).toBe("#f48fb1");
      expect(bgOf("banana")).toBe("#ffeb3b");
    });

    it("renders unknown stored colors as the default", async () => {
      await open({ notes: [note("1", "apple", { color: "chartreuse" })] });
      expect(bgOf("apple")).toBe("#ffeb3b");
    });

    it("gives the editing card the note's color", async () => {
      await open({ notes: [note("1", "apple", { color: "blue" })] });
      await edit("apple");
      expect(
        page.$(".sticky-note.editing").style.getPropertyValue("--note-bg"),
      ).toBe("#81d4fa");
    });

    it("marks pinned notes with a pin icon, others without", async () => {
      await open({
        notes: [note("1", "apple", { pinned: true }), note("2", "banana")],
      });
      expect(page.isShown(pinOf("apple"))).toBe(true);
      expect(page.isShown(pinOf("banana"))).toBe(false);
    });
  });

  describe("applying colors", () => {
    const swatch = (label) =>
      [...page.window.document.querySelectorAll(".color-swatch")].find(
        (el) => el.getAttribute("aria-label") === `Set note color to ${label}`,
      );

    it("recolors the selected note, keeps editing and persists", async () => {
      await open({ notes: FRUITS });
      await edit("apple");
      await page.click(swatch("Pink"));

      expect(page.isEditing()).toBe(true);
      expect(
        page.$(".sticky-note.editing").style.getPropertyValue("--note-bg"),
      ).toBe("#f48fb1");
      expect(swatch("Pink").classList.contains("active")).toBe(true);
      expect(swatch("Yellow").classList.contains("active")).toBe(false);

      await page.press("Enter", { ctrlKey: true });
      expect(page.stored().find((n) => n.text === "apple").color).toBe("pink");

      const notes = page.stored();
      page.close();
      await open({ notes });
      expect(
        page.noteElement("apple").style.getPropertyValue("--note-bg"),
      ).toBe("#f48fb1");
    });

    it("shows six swatches only while a note is selected", async () => {
      await open({ notes: FRUITS });
      expect(page.isShown(page.$(".note-color-swatches"))).toBe(false);
      await edit("apple");
      expect(page.window.document.querySelectorAll(".color-swatch").length).toBe(6);
      expect(page.isShown(page.$(".note-color-swatches"))).toBe(true);
    });

    it("hides the swatches while dragging", async () => {
      await open({ notes: FRUITS });
      await edit("apple");
      const handle = page.$(".btn-drag");
      await page.pointer("pointerdown", handle, 400, 300);
      await page.pointer("pointermove", handle, 450, 350);
      expect(page.$(".note-color-swatches").classList.contains("invisible")).toBe(true);
      await page.pointer("pointerup", handle, 450, 350);
      expect(page.$(".note-color-swatches").classList.contains("invisible")).toBe(false);
    });
  });

  describe("pinning", () => {
    const pinButton = () => page.$(".btn-pin");
    const pinIcon = (text) =>
      page.noteElement(text).querySelector(".pin-indicator");

    it("pins via the menu FAB, shows the icon and persists", async () => {
      await open({ notes: FRUITS });
      await edit("apple");
      expect(pinButton().getAttribute("aria-pressed")).toBe("false");
      expect(pinButton().textContent.trim()).toBe("keep_off");

      await page.click(pinButton());
      expect(page.isEditing()).toBe(true);
      expect(pinButton().getAttribute("aria-pressed")).toBe("true");
      expect(pinButton().textContent.trim()).toBe("keep");

      await page.press("Enter", { ctrlKey: true });
      // While editing, the board card is hidden; the icon shows once confirmed
      expect(page.isShown(pinIcon("apple"))).toBe(true);
      expect(page.stored().find((n) => n.text === "apple").pinned).toBe(true);

      const notes = page.stored();
      page.close();
      await open({ notes });
      expect(page.isShown(pinIcon("apple"))).toBe(true);
      expect(page.isShown(pinIcon("banana"))).toBe(false);
    });

    it("unpins again", async () => {
      await open({ notes: [note("1", "apple", { pinned: true })] });
      await edit("apple");
      await page.click(pinButton());
      await page.press("Enter", { ctrlKey: true });
      expect(page.stored().find((n) => n.text === "apple").pinned).toBe(false);
      expect(page.isShown(pinIcon("apple"))).toBe(false);
    });

    it("hides the pin FAB while dragging", async () => {
      await open({ notes: FRUITS });
      await edit("apple");
      const handle = page.$(".btn-drag");
      await page.pointer("pointerdown", handle, 400, 300);
      await page.pointer("pointermove", handle, 450, 350);
      expect(pinButton().classList.contains("invisible")).toBe(true);
      await page.pointer("pointerup", handle, 450, 350);
      expect(pinButton().classList.contains("invisible")).toBe(false);
    });
  });

  describe("color filter", () => {
    const COLORED = [
      note("1", "apple", { color: "pink" }),
      note("2", "banana", { color: "blue" }),
      note("3", "apricot", { color: "pink" }),
    ];
    const chip = (label) =>
      [...page.window.document.querySelectorAll(".color-filter-chip")].find(
        (el) => el.getAttribute("aria-label") === `Filter ${label}`,
      );
    const openSearch = () => page.click(page.$(".fab-search"));

    it("filters the board by color, newest first from the start", async () => {
      await open({ notes: COLORED });
      await openSearch();
      await page.click(chip("Pink"));
      expect(chip("Pink").getAttribute("aria-pressed")).toBe("true");
      expect(chip("Pink").classList.contains("active")).toBe(true);
      expect(chip("Blue").classList.contains("active")).toBe(false);
      expect(page.shown()).toEqual({ apricot: "240,24", apple: "440,24" });
    });

    it("combines colors with OR and text with AND", async () => {
      await open({ notes: COLORED });
      await openSearch();
      await page.click(chip("Pink"));
      await page.click(chip("Blue"));
      expect(Object.keys(page.shown()).sort()).toEqual([
        "apple",
        "apricot",
        "banana",
      ]);
      await page.input(page.$(".popup-search input"), "ap");
      expect(Object.keys(page.shown()).sort()).toEqual(["apple", "apricot"]);
      await page.click(chip("Blue"));
      expect(page.shown()).toEqual({ apricot: "240,24", apple: "440,24" });
    });

    it("keeps pinned notes visible and first under any filter", async () => {
      await open({
        notes: [...COLORED, note("4", "cherry", { color: "blue", pinned: true })],
      });
      await openSearch();
      await page.click(chip("Pink"));
      expect(Object.keys(page.shown()).sort()).toEqual([
        "apple",
        "apricot",
        "cherry",
      ]);
      expect(page.shown().cherry).toBe("240,24");
    });

    it("clears via the clear button and restores the board", async () => {
      await open({ notes: COLORED });
      await openSearch();
      await page.click(chip("Pink"));
      expect(page.isShown(page.$(".color-filter-clear"))).toBe(true);
      await page.click(page.$(".color-filter-clear"));
      expect(page.shown()).toEqual(FRUITS_LAYOUT);
      expect(page.isShown(page.$(".color-filter-clear"))).toBe(false);
    });

    it("shows 'No matching notes' when nothing matches", async () => {
      await open({ notes: COLORED });
      await openSearch();
      await page.click(chip("Green"));
      expect(page.shown()).toEqual({});
      expect(page.isShown(page.$(".search-empty"))).toBe(true);
    });

    it("keeps the filter when the popup closes, reload resets it", async () => {
      await open({ notes: COLORED });
      await openSearch();
      await page.click(chip("Pink"));
      await page.press("Escape");
      await page.wait(POPUP_FADE);
      expect(page.isShown(page.$(".popup-search"))).toBe(false);
      expect(page.shown()).toEqual({ apricot: "240,24", apple: "440,24" });

      const notes = page.stored();
      page.close();
      await open({ notes });
      expect(Object.keys(page.shown()).length).toBe(3);
    });

    it("auto-pins notes created while the color filter is on", async () => {
      await open({ notes: COLORED });
      await openSearch();
      await page.click(chip("Pink"));
      await page.press("Escape");
      await page.press("x");
      await page.wait(FOCUS_DELAY);
      await page.press("Enter", { ctrlKey: true });

      expect(page.stored().find((n) => n.text === "x").pinned).toBe(true);
      expect(Object.keys(page.shown())).toContain("x");
      expect(
        page.isShown(page.noteElement("x").querySelector(".pin-indicator")),
      ).toBe(true);
    });
  });

  describe("filter badge and empty state", () => {
    const COLORED = [
      note("1", "apple", { color: "pink" }),
      note("2", "banana", { color: "blue" }),
    ];
    const chip = (label) =>
      [...page.window.document.querySelectorAll(".color-filter-chip")].find(
        (el) => el.getAttribute("aria-label") === `Filter ${label}`,
      );
    const badge = () => page.$(".fab-badge");

    it("counts active colors on the search FAB and survives popup close", async () => {
      await open({ notes: COLORED });
      expect(page.isShown(badge())).toBe(false);
      expect(page.$(".fab-search").getAttribute("aria-label")).toBe("Search notes");

      await page.click(page.$(".fab-search"));
      await page.click(chip("Pink"));
      expect(page.isShown(badge())).toBe(true);
      expect(badge().textContent).toBe("1");
      await page.click(chip("Blue"));
      expect(badge().textContent).toBe("2");
      expect(page.$(".fab-search").getAttribute("aria-label")).toBe(
        "Search notes (color filter active)",
      );

      await page.press("Escape");
      await page.wait(POPUP_FADE);
      expect(page.isShown(page.$(".popup-search"))).toBe(false);
      expect(page.isShown(badge())).toBe(true);
      expect(badge().textContent).toBe("2");

      await page.click(page.$(".fab-search"));
      await page.click(chip("Pink"));
      await page.click(page.$(".color-filter-clear"));
      expect(page.isShown(badge())).toBe(false);
    });

    it("shows a board empty state with a clear button when all notes are hidden", async () => {
      await open({ notes: COLORED });
      expect(page.isShown(page.$(".filter-empty-state"))).toBe(false);

      await page.click(page.$(".fab-search"));
      await page.click(chip("Green"));
      await page.press("Escape");
      await page.wait(POPUP_FADE);

      expect(page.shown()).toEqual({});
      expect(page.isShown(page.$(".filter-empty-state"))).toBe(true);
      expect(page.isShown(page.$(".add-hint-text"))).toBe(false);

      await page.click(page.$(".filter-empty-clear"));
      await page.wait(POPUP_FADE);
      expect(page.isShown(page.$(".filter-empty-state"))).toBe(false);
      expect(Object.keys(page.shown()).sort()).toEqual(["apple", "banana"]);
      expect(page.isShown(badge())).toBe(false);
    });

    it("no board empty state while a pinned note is visible", async () => {
      await open({
        notes: [...COLORED, note("3", "cherry", { pinned: true })],
      });
      await page.click(page.$(".fab-search"));
      await page.click(chip("Green"));
      await page.press("Escape");
      await page.wait(POPUP_FADE);
      expect(Object.keys(page.shown())).toEqual(["cherry"]);
      expect(page.isShown(page.$(".filter-empty-state"))).toBe(false);
    });
  });
});
