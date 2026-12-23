/**
 * Runs the real index.html with the real Alpine.js in its own jsdom window, so
 * that bindings, reactivity and viewmodels are tested together.
 */
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { JSDOM, VirtualConsole } from "jsdom";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(resolve(rootDir, path), "utf-8");

/**
 * @param {Object} opts
 * @param {Array<Object>} opts.notes - Notes in the storage before the start
 * @param {string} opts.search - Query string of the page address
 * @param {number} opts.width - Viewport width
 */
export async function loadPage({ notes = [], search = "", width = 1024 } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => errors.push(error));
  virtualConsole.on("warn", (message) => errors.push(message));
  virtualConsole.on("error", (message) => errors.push(message));

  // Scripts are inserted in the same order as in the page
  const html = read("index.html").replace(
    /<script\b[^>]*?src="([^"]+)"[^>]*><\/script>/g,
    (_, src) => {
      if (src.includes("tailwindcss")) return "";
      const code = src.includes("alpinejs")
        ? read("node_modules/alpinejs/dist/cdn.js")
        : read(src);
      return `<script>${code.replace(/<\/script/g, "<\\/script")}</script>`;
    },
  );

  const dom = new JSDOM(html, {
    url: `https://foss-kulli.test/app/${search}`,
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.innerWidth = width;
      window.localStorage.foss_kulli_notes = JSON.stringify(notes);
    },
  });

  const { window } = dom;
  const { document } = window;
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const $ = (selector) => document.querySelector(selector);
  const isShown = (element) => {
    for (let el = element; el && el !== document; el = el.parentElement) {
      if (el.style.display === "none") return false;
    }
    return true;
  };
  await wait(20);
  // Alpine shows elements in the next animation frame
  const frame = () =>
    new Promise((done) => window.requestAnimationFrame(done));
  const settle = async () => {
    await wait(5);
    await frame();
    await frame();
    await wait(5);
  };

  return {
    window,
    errors,
    wait,
    $,
    isShown,
    editor: () => $(".note-editor"),
    isEditing: () => isShown($(".sticky-note.editing")),
    stored: () => JSON.parse(window.localStorage.foss_kulli_notes),
    /** Notes shown on the board as { text: "left,top" } */
    shown: () =>
      Object.fromEntries(
        [...document.querySelectorAll(".sticky-note[data-note-id]")]
          .filter(isShown)
          .map((el) => [
            el.querySelector(".note-content").textContent,
            `${parseInt(el.style.left)},${parseInt(el.style.top)}`,
          ]),
      ),
    noteElement: (text) =>
      [...document.querySelectorAll(".sticky-note[data-note-id]")].find(
        (el) => el.querySelector(".note-content").textContent === text,
      ),
    async press(key, options = {}) {
      document.activeElement.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
          ...options,
        }),
      );
      await settle();
    },
    async input(element, value) {
      element.value = value;
      element.dispatchEvent(new window.Event("input", { bubbles: true }));
      await settle();
    },
    async click(element) {
      element.click();
      await settle();
    },
    async pointer(type, target, x, y) {
      const event = new window.MouseEvent(type, {
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      });
      event.pointerId = 1;
      target.dispatchEvent(event);
      await settle();
    },
    async resize(newWidth) {
      window.innerWidth = newWidth;
      window.dispatchEvent(new window.Event("resize"));
      await settle();
    },
    close: () => window.close(),
  };
}
