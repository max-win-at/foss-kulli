import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { loadSource } from "./helpers/load-source.js";

loadSource("js/viewmodels/vm-pwa.js", "VmPwa");
const appCode = readFileSync(resolve(__dirname, "../js/app.js"), "utf-8");

/** Runs the real app.js and returns what it registers with Alpine */
function runApp() {
  const registered = {};
  let start;
  const documentMock = {
    addEventListener: (name, handler) => {
      expect(name).toBe("alpine:init");
      start = handler;
    },
  };
  globalThis.Alpine = {
    reactive: (object) => object,
    data: (name, create) => (registered[name] = create),
  };
  new Function("document", appCode)(documentMock);
  start();
  return registered;
}

describe("app.js - IoC container", () => {
  let app;
  beforeEach(() => (app = runApp()));
  afterEach(() => vi.useRealTimers());

  it("registers one instance of every viewmodel", () => {
    expect(app.vmWhiteBoard()).toBeInstanceOf(VmWhiteBoard);
    expect(app.vmDom()).toBeInstanceOf(VmDom);
    expect(app.vmPwa()).toBeInstanceOf(VmPwa);
    expect(app.vmWhiteBoard()).toBe(app.vmWhiteBoard());
  });

  describe("sticky note factory", () => {
    const create = (data) => app.vmWhiteBoard()._stickyNoteFactory(data);

    it("creates viewmodels for new notes", () => {
      const note = create({ text: "Hi", x: 1, y: 2 });
      expect(note).toBeInstanceOf(VmStickyNote);
      expect(note.model).toBeInstanceOf(MdlStickyNote);
      expect(note.model).toMatchObject({ text: "Hi", x: 1, y: 2, deleted: false });
      expect(Date.now() - note.model.createdAt).toBeLessThan(1000);
    });

    it("keeps ids unique, also between tabs in the same millisecond", () => {
      vi.useFakeTimers();
      const otherTab = runApp().vmWhiteBoard();
      const ids = new Set();
      for (let i = 0; i < 100; i++) {
        ids.add(create({ text: "" }).id);
        ids.add(otherTab._stickyNoteFactory({ text: "" }).id);
      }
      expect(ids.size).toBe(200);
    });

    it("restores a stored note completely", () => {
      const { model } = create({ text: "Hi", x: 1, y: 2 });
      Object.assign(model, { placed: true, z: 3 });
      const stored = JSON.parse(JSON.stringify(model));
      expect(create(stored).model).toEqual(model);
    });

    it("creates notes without a color and unpinned by default", () => {
      const note = create({ text: "Hi" });
      expect(note.model.color).toBeNull();
      expect(note.model.pinned).toBe(false);
      expect(note.colorId).toBe("yellow");
      expect(note.backgroundColor).toBe("#ffeb3b");
    });

    it("restores color and pinned flag from storage", () => {
      const note = create({ text: "Hi", color: "pink", pinned: true });
      expect(note.model.color).toBe("pink");
      expect(note.model.pinned).toBe(true);
      expect(note.colorId).toBe("pink");
      expect(note.backgroundColor).toBe("#f48fb1");
    });

    it("renders unknown stored colors as the default", () => {
      const note = create({ text: "Hi", color: "chartreuse" });
      expect(note.colorId).toBe("yellow");
      expect(note.backgroundColor).toBe("#ffeb3b");
    });
  });
});
