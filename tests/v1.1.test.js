/**
 * @jest-environment jsdom
 *
 * Tests for v1.1: read/archive state, Pocket status import,
 * background helpers and toast sequencing.
 */

const { installFakeBackground } = require("./helpers/fake-background.js");

describe("v1.1 features", () => {
  let mockLinks;

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  function setUpLinksDom() {
    document.body.innerHTML = `
      <aside id="tag-sidebar" class="sidebar">
        <button id="sidebar-toggle" class="sidebar-toggle"></button>
        <div id="sidebar-content" class="sidebar-content"></div>
      </aside>
      <div class="main-content">
        <input type="text" id="search-input" />
        <nav id="view-tabs">
          <button class="view-tab active" data-view="unread">Unread <span class="view-count" data-count="unread"></span></button>
          <button class="view-tab" data-view="archived">Read <span class="view-count" data-count="archived"></span></button>
          <button class="view-tab" data-view="all">All <span class="view-count" data-count="all"></span></button>
        </nav>
        <div id="active-tags"></div>
        <div id="links-container"></div>
        <div id="empty-state" class="hidden"></div>
        <button id="export-btn">Export</button>
        <input type="file" id="import-input" />
        <input type="file" id="pocket-import-input" />
      </div>
      <div id="toast-container" class="toast-container"></div>
    `;
  }

  function loadLinksPage() {
    jest.resetModules();
    require("../links/modules/utils.js");
    require("../links/modules/csv-parser.js");
    require("../links/modules/link-renderer.js");
    require("../links/modules/tag-sidebar.js");
    require("../links/modules/toast.js");
    require("../links/links.js");
  }

  const renderedIds = () =>
    Array.from(document.querySelectorAll(".link-card")).map((c) => c.dataset.id);

  beforeEach(() => {
    jest.clearAllMocks();
    mockLinks = [
      { id: "a", url: "https://a.com", title: "A", tags: ["work"], savedAt: "2024-01-01T00:00:00.000Z" },
      { id: "b", url: "https://b.com", title: "B", tags: ["work"], archived: true, savedAt: "2024-01-02T00:00:00.000Z" },
      { id: "c", url: "https://c.com", title: "C", tags: ["home"], archived: false, savedAt: "2024-01-03T00:00:00.000Z" },
    ];
    chrome.runtime.sendMessage.mockImplementation((message) => {
      if (message.action === "getLinks") return Promise.resolve(mockLinks.map((l) => ({ ...l })));
      return Promise.resolve({ success: true });
    });
    chrome.storage.local.set.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe("Read / archive views", () => {
    test("shows only unread links by default (missing flag counts as unread)", async () => {
      setUpLinksDom();
      loadLinksPage();
      await flush();
      expect(renderedIds()).toEqual(["a", "c"]);
    });

    test("shows counts on each tab", async () => {
      setUpLinksDom();
      loadLinksPage();
      await flush();
      const count = (k) => document.querySelector(`[data-count="${k}"]`).textContent;
      expect(count("unread")).toBe("2");
      expect(count("archived")).toBe("1");
      expect(count("all")).toBe("3");
    });

    test("switches to the Read and All tabs", async () => {
      setUpLinksDom();
      loadLinksPage();
      await flush();

      document.querySelector('[data-view="archived"]').click();
      expect(renderedIds()).toEqual(["b"]);
      expect(document.querySelector('[data-view="archived"]').classList.contains("active")).toBe(true);

      document.querySelector('[data-view="all"]').click();
      expect(renderedIds()).toEqual(["a", "b", "c"]);
    });

    test("sidebar tag counts follow the current view", async () => {
      setUpLinksDom();
      loadLinksPage();
      await flush();
      // 'work' is on a (unread) and b (read): only 1 in the Unread view
      expect(document.getElementById("sidebar-content").textContent).toMatch(/work\s*1/);
    });

    test("marking a link as read moves it out of Unread and persists it", async () => {
      setUpLinksDom();
      loadLinksPage();
      await flush();

      document.querySelector('.archive-btn[data-id="a"]').click();
      await flush();

      expect(renderedIds()).toEqual(["c"]);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
        action: "setArchived",
        id: "a",
        archived: true,
      });
      expect(document.getElementById("toast-container").textContent).toContain("Marked as read");
    });

    test("undo after marking as read restores the link to Unread", async () => {
      setUpLinksDom();
      loadLinksPage();
      await flush();

      document.querySelector('.archive-btn[data-id="a"]').click();
      await flush();
      document.getElementById("toast-undo-btn").click();
      await flush();

      expect(renderedIds()).toEqual(["a", "c"]);
      expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith({
        action: "setArchived",
        id: "a",
        archived: false,
      });
    });

    test("shows an all-caught-up message when nothing is unread", async () => {
      mockLinks = mockLinks.map((l) => ({ ...l, archived: true }));
      setUpLinksDom();
      loadLinksPage();
      await flush();
      expect(document.getElementById("links-container").textContent).toContain("all caught up");
    });
  });

  describe("Toast sequencing", () => {
    test("a new toast does not drop a pending delete", async () => {
      setUpLinksDom();
      loadLinksPage();
      await flush();

      document.querySelector('.delete-btn[data-id="a"]').click();
      document.querySelector('.archive-btn[data-id="c"]').click();
      await flush();

      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: "deleteLink", id: "a" });
    });

    test("a link pending deletion stays hidden when storage changes", async () => {
      setUpLinksDom();
      loadLinksPage();
      await flush();

      document.querySelector('.delete-btn[data-id="a"]').click();
      const onChanged = chrome.storage.onChanged.addListener.mock.calls.at(-1)[0];
      onChanged({ links: { newValue: mockLinks } });

      expect(renderedIds()).toEqual(["c"]);
    });

    test("rapid delete, delete, archive from the page all reach storage", async () => {
      const { store } = installFakeBackground(mockLinks);
      setUpLinksDom();
      loadLinksPage();
      await new Promise((r) => setTimeout(r, 20));

      // Each click replaces the previous toast, which fires its pending action.
      document.querySelector('.delete-btn[data-id="a"]').click();
      document.querySelector('[data-view="all"]').click();
      document.querySelector('.delete-btn[data-id="b"]').click();
      document.querySelector('.archive-btn[data-id="c"]').click();
      await new Promise((r) => setTimeout(r, 100));

      expect(store.links.map((l) => l.id)).toEqual(["c"]);
      expect(store.links[0].archived).toBe(true);
    });
  });

  describe("Background write queue", () => {
    const send = (message) => chrome.runtime.sendMessage(message);

    test("concurrent saves are all kept", async () => {
      const { store } = installFakeBackground([]);
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map((n) =>
          send({ action: "saveLink", data: { url: `https://s${n}.com`, title: `S${n}`, tags: [] } })
        )
      );
      expect(results.every((r) => r.success)).toBe(true);
      expect(store.links).toHaveLength(5);
    });

    test("saving the same URL twice at once stores it once", async () => {
      const { store } = installFakeBackground([]);
      const data = { url: "https://dup.com", title: "Dup", tags: [] };
      const [first, second] = await Promise.all([
        send({ action: "saveLink", data }),
        send({ action: "saveLink", data }),
      ]);
      expect(first.success).toBe(true);
      expect(second.reason).toBe("duplicate");
      expect(store.links).toHaveLength(1);
    });

    test("concurrent deletes both apply", async () => {
      const { store } = installFakeBackground(mockLinks);
      await Promise.all([
        send({ action: "deleteLink", id: "a" }),
        send({ action: "deleteLink", id: "c" }),
      ]);
      expect(store.links.map((l) => l.id)).toEqual(["b"]);
    });

    test("a delete, a tag update and a save overlapping all apply", async () => {
      const { store } = installFakeBackground(mockLinks);
      await Promise.all([
        send({ action: "deleteLink", id: "a" }),
        send({ action: "updateLink", id: "b", data: { tags: ["new"] } }),
        send({ action: "setArchived", id: "c", archived: true }),
        send({ action: "saveLink", data: { url: "https://d.com", title: "D", tags: [] } }),
      ]);
      const byId = Object.fromEntries(store.links.map((l) => [l.id, l]));
      expect(byId.a).toBeUndefined();
      expect(byId.b.tags).toEqual(["new"]);
      expect(byId.c.archived).toBe(true);
      expect(store.links.some((l) => l.url === "https://d.com")).toBe(true);
    });

    test("an import overlapping a save keeps both", async () => {
      const { store } = installFakeBackground(mockLinks);
      const [, imported] = await Promise.all([
        send({ action: "saveLink", data: { url: "https://saved.com", title: "Saved", tags: [] } }),
        send({ action: "importLinks", items: [{ url: "https://imported.com", title: "Imported" }] }),
      ]);
      expect(imported.added).toBe(1);
      const urls = store.links.map((l) => l.url);
      expect(urls).toEqual(expect.arrayContaining(["https://saved.com", "https://imported.com"]));
      expect(store.links).toHaveLength(5);
    });

    test("one failing write does not block later ones", async () => {
      const { store } = installFakeBackground(mockLinks);
      chrome.storage.local.set.mockImplementationOnce(() => Promise.reject(new Error("quota")));
      const failed = await send({ action: "deleteLink", id: "a" });
      expect(failed.success).toBe(false);
      await send({ action: "deleteLink", id: "b" });
      expect(store.links.map((l) => l.id)).toEqual(["a", "c"]);
    });
  });

  describe("Context menu", () => {
    const click = (listeners, info) =>
      listeners.contextMenu({ menuItemId: "save-to-pouch", ...info }, { id: 7, title: "Tab title" });

    test.each(["javascript:alert(1)", "chrome://settings", "data:text/html,hi"])(
      "refuses to save %s",
      async (linkUrl) => {
        const { store, listeners } = installFakeBackground([]);
        await click(listeners, { linkUrl, pageUrl: "https://page.com" });
        expect(store.links).toEqual([]);
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: "!" });
      }
    );

    test("saves an ordinary link with its link text as the title", async () => {
      const { store, listeners } = installFakeBackground([]);
      await click(listeners, {
        linkUrl: "https://example.com/a-post",
        linkText: "A great post",
        pageUrl: "https://page.com",
      });
      expect(store.links).toHaveLength(1);
      expect(store.links[0]).toMatchObject({ url: "https://example.com/a-post", title: "A great post" });
      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: "✓" });
    });
  });

  describe("Pocket CSV status", () => {
    test("maps Pocket 'archive' status to archived", () => {
      jest.resetModules();
      require("../links/modules/utils.js");
      const CSVParser = require("../links/modules/csv-parser.js");
      const rows = CSVParser.parsePocketCSV(
        "title,url,time_added,tags,status\n" +
          "One,https://one.com,1600000000,,unread\n" +
          "Two,https://two.com,1600000000,,archive\r\n"
      );
      expect(rows.map((r) => r.archived)).toEqual([false, true]);
    });
  });

  describe("Background helpers", () => {
    let bg;

    beforeAll(() => {
      global.chrome.runtime.onInstalled = { addListener: jest.fn() };
      global.chrome.runtime.onMessage = { addListener: jest.fn() };
      global.chrome.contextMenus = { create: jest.fn(), onClicked: { addListener: jest.fn() } };
      global.chrome.commands = { onCommand: { addListener: jest.fn() } };
      jest.isolateModules(() => {
        bg = require("../background.js");
      });
    });

    test("titleFromUrl builds a readable title", () => {
      expect(bg.titleFromUrl("https://www.example.com/blog/my-first-post")).toBe(
        "my first post · example.com"
      );
      expect(bg.titleFromUrl("https://example.com/")).toBe("example.com");
      expect(bg.titleFromUrl("https://example.com/docs/intro.html")).toBe("intro · example.com");
      expect(bg.titleFromUrl("not a url")).toBe("not a url");
    });

    test("isSaveableUrl rejects browser-internal pages", () => {
      expect(bg.isSaveableUrl("https://a.com")).toBe(true);
      expect(bg.isSaveableUrl("chrome://extensions")).toBe(false);
      expect(bg.isSaveableUrl(undefined)).toBe(false);
    });

    test("saveLink stores new links as unread and reports the total", async () => {
      chrome.storage.local.get.mockResolvedValue({ links: [{ id: "x", url: "https://x.com" }] });
      const result = await bg.saveLink({ url: "https://new.com", title: "New", tags: [] });
      expect(result.success).toBe(true);
      expect(result.link.archived).toBe(false);
      expect(result.total).toBe(2);
    });
  });
});
