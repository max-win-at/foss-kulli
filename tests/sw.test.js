import { describe, it, expect, vi, beforeEach } from "vitest";
import { existsSync, readFileSync } from "fs";
import { resolve } from "path";

const rootDir = resolve(__dirname, "..");
const swCode = readFileSync(resolve(rootDir, "sw.js"), "utf-8");
const html = readFileSync(resolve(rootDir, "index.html"), "utf-8");
const SCOPE = "https://foss-kulli.test/app/";
const absolute = (url) => new URL(url, SCOPE).href;

class FakeResponse {
  constructor(body, { status = 200, type = "basic" } = {}) {
    Object.assign(this, { body, status, type });
    this.ok = status >= 200 && status < 300;
  }
  clone() {
    return this;
  }
  text() {
    return Promise.resolve(this.body);
  }
}

class FakeRequest {
  constructor(url, init = {}) {
    Object.assign(this, { method: "GET", mode: "cors", destination: "" }, init);
    this.url = absolute(url);
  }
}

/** Runs the real sw.js in a fake service worker scope */
function runWorker(fetchMock) {
  const urlOf = (request) => absolute(request.url ?? request);
  const stores = new Map();
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        put: async (request, response) => void store.set(urlOf(request), response),
        match: async (request) => store.get(urlOf(request)),
        addAll: async (urls) => {
          for (const url of urls) store.set(absolute(url), await fetchMock(url));
        },
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  };
  const handlers = {};
  const self = {
    addEventListener: (name, handler) => (handlers[name] = handler),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
    registration: { scope: SCOPE },
  };
  new Function("self", "caches", "fetch", "Request", "Response", swCode)(
    self,
    caches,
    fetchMock,
    FakeRequest,
    FakeResponse,
  );

  return {
    self,
    stores,
    /** Dispatches an event, returns what the worker responds or waits for */
    async dispatch(name, event = {}) {
      let result;
      const keep = (promise) => (result = promise);
      handlers[name]({ ...event, waitUntil: keep, respondWith: keep });
      return result;
    },
  };
}

describe("Service Worker", () => {
  let fetchMock;
  let worker;
  let isOnline;
  const get = (url, init) =>
    worker.dispatch("fetch", { request: new FakeRequest(url, init) });

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    isOnline = true;
    fetchMock = vi.fn(async (request) => {
      if (!isOnline) throw new TypeError("Failed to fetch");
      const url = request.url ?? request;
      if (url.includes("icon?family")) {
        return new FakeResponse("src: url(https://fonts.gstatic.com/i.ttf)");
      }
      return new FakeResponse(`network ${url}`);
    });
    worker = runWorker(fetchMock);
  });

  describe("install", () => {
    const cachedUrls = async () => {
      await worker.dispatch("install");
      const [store] = worker.stores.values();
      return [...store.keys()];
    };

    it("caches every script and style of the page", async () => {
      const urls = await cachedUrls();
      const used = [
        ...html.matchAll(/<script\b[^>]*?src="([^"]+)"/g),
        ...html.matchAll(/<link\s[^>]*?href="([^"]+)"\s+rel="stylesheet"/g),
        ...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g),
      ].map(([, url]) => absolute(url));

      expect(used.length).toBeGreaterThan(10);
      expect(urls).toEqual(expect.arrayContaining(used));
      expect(urls).toContain("https://fonts.gstatic.com/i.ttf");
    });

    it("only lists files that exist", async () => {
      const own = (await cachedUrls()).filter((url) => url.startsWith(SCOPE));
      for (const url of own) {
        const path = url.slice(SCOPE.length) || "index.html";
        expect(existsSync(resolve(rootDir, path)), path).toBe(true);
      }
    });

    it("succeeds if some files are missing", async () => {
      isOnline = false;
      await worker.dispatch("install");
      expect(worker.self.skipWaiting).toHaveBeenCalled();
    });
  });

  it("removes only its own old caches on activate", async () => {
    await worker.dispatch("install");
    const [current] = worker.stores.keys();
    worker.stores.set("foss-kulli-static-v3", new Map());
    worker.stores.set("other-app", new Map());

    await worker.dispatch("activate");

    expect([...worker.stores.keys()]).toEqual([current, "other-app"]);
  });

  describe("fetch", () => {
    it("prefers the network and falls back to the last known version", async () => {
      expect((await get("js/app.js")).body).toContain("network");
      fetchMock.mockResolvedValueOnce(new FakeResponse("newer"));
      expect((await get("js/app.js")).body).toBe("newer");
      isOnline = false;
      expect((await get("js/app.js")).body).toBe("newer");
    });

    it("does not cache errors", async () => {
      await get("css/styles.css");
      fetchMock.mockResolvedValueOnce(new FakeResponse("", { status: 500 }));
      expect((await get("css/styles.css")).status).toBe(500);
      isOnline = false;
      expect((await get("css/styles.css")).status).toBe(200);
    });

    it("opens the app offline, whatever the query", async () => {
      await worker.dispatch("install");
      isOnline = false;
      const response = await get("?action=new", { mode: "navigate" });
      expect(response.body).toContain("index.html");
    });

    it("answers with an error if nothing is cached", async () => {
      isOnline = false;
      expect((await get("unknown.json")).status).toBe(503);
    });

    it("serves images and fonts from the cache", async () => {
      for (const [url, init] of [
        ["icons/icon.svg", { destination: "image" }],
        ["https://fonts.gstatic.com/font.woff2", {}],
      ]) {
        await get(url, init);
        fetchMock.mockClear();
        expect((await get(url, init)).ok).toBe(true);
        expect(fetchMock).not.toHaveBeenCalled();
      }
    });

    it("leaves other requests alone", async () => {
      expect(await get("x", { method: "POST" })).toBeUndefined();
      expect(await get("chrome-extension://abc/x.js")).toBeUndefined();
    });
  });
});
