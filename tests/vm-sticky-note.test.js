import { describe, it, expect, vi } from "vitest";

describe("MdlStickyNote", () => {
  describe("constructor", () => {
    it("sets id, text, x, y correctly", () => {
      const note = new MdlStickyNote("note-1", "Hello", 100, 200);
      expect(note.id).toBe("note-1");
      expect(note.text).toBe("Hello");
      expect(note.x).toBe(100);
      expect(note.y).toBe(200);
    });

    it("defaults createdAt to current date when not provided", () => {
      const before = new Date();
      const note = new MdlStickyNote("note-1", "Hello", 0, 0);
      const after = new Date();

      expect(note.createdAt).toBeInstanceOf(Date);
      expect(note.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(note.createdAt.getTime()).toBeLessThanOrEqual(after.getTime());
    });

    it("converts an ISO string createdAt to a Date object", () => {
      const iso = "2025-03-15T10:30:00.000Z";
      const note = new MdlStickyNote("note-1", "Hello", 0, 0, iso);

      expect(note.createdAt).toBeInstanceOf(Date);
      expect(note.createdAt.toISOString()).toBe(iso);
    });

    it("accepts a Date object for createdAt", () => {
      const date = new Date("2024-01-01T00:00:00Z");
      const note = new MdlStickyNote("note-1", "Hello", 0, 0, date);

      expect(note.createdAt).toBeInstanceOf(Date);
      expect(note.createdAt.getTime()).toBe(date.getTime());
    });

    it("accepts a numeric timestamp for createdAt", () => {
      const ts = 1700000000000;
      const note = new MdlStickyNote("note-1", "Hello", 0, 0, ts);

      expect(note.createdAt).toBeInstanceOf(Date);
      expect(note.createdAt.getTime()).toBe(ts);
    });

    it("stores empty string text", () => {
      const note = new MdlStickyNote("note-1", "", 0, 0);
      expect(note.text).toBe("");
    });

    it("stores zero coordinates", () => {
      const note = new MdlStickyNote("note-1", "Hi", 0, 0);
      expect(note.x).toBe(0);
      expect(note.y).toBe(0);
    });

    it("is not placed by hand by default", () => {
      const note = new MdlStickyNote("note-1", "Hi", 0, 0);
      expect(note.placed).toBe(false);
      expect(note.z).toBe(0);
    });
  });
});

describe("VmStickyNote", () => {
  const createNote = (text = "Hello", createdAt) =>
    new VmStickyNote(new MdlStickyNote("note-1", text, 100, 200, createdAt));

  it("starts at the stored position", () => {
    const note = createNote();
    expect([note.id, note.text]).toEqual(["note-1", "Hello"]);
    expect([note.left, note.top]).toEqual([100, 200]);
  });

  it("displayAt leaves the stored position alone", () => {
    const note = createNote();
    note.displayAt(1, 2);
    expect([note.left, note.top]).toEqual([1, 2]);
    expect([note.model.x, note.model.y]).toEqual([100, 200]);
    expect(note.model.placed).toBe(false);
  });

  it("placeAt changes the stored position", () => {
    const note = createNote();
    note.placeAt(1, 2);
    expect([note.left, note.top]).toEqual([1, 2]);
    expect([note.model.x, note.model.y]).toEqual([1, 2]);
    expect(note.model.placed).toBe(true);
  });

  it("isEmpty ignores whitespace", () => {
    expect(createNote(" \n ").isEmpty).toBe(true);
    expect(createNote("a").isEmpty).toBe(false);
  });

  it("matches case-insensitive substrings, ignoring surrounding spaces", () => {
    expect(createNote("Hello World").matches("lo wo")).toBe(true);
    expect(createNote("Hello World").matches(" WORLD ")).toBe(true);
    expect(createNote("a.*b").matches(".*")).toBe(true);
    expect(createNote("Hello World").matches("xyz")).toBe(false);
  });

  it("formattedDate contains date and time", () => {
    const formatted = createNote("Hi", "2025-06-15T14:30:00Z").formattedDate;
    expect(formatted).toContain("2025");
    expect(formatted).toMatch(/\d{2}:\d{2}/);
  });
});
