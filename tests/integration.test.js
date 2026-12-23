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
});
