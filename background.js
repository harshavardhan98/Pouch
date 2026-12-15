chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "save-to-pouch",
    title: "Save to Pouch",
    contexts: ["page", "link"],
  });
});

// Right-click "Save to Pouch" on a page or a link
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "save-to-pouch") return;

  const url = info.linkUrl || info.pageUrl;
  if (!isSaveableUrl(url)) {
    flashBadge(tab && tab.id, { success: false, reason: "unsupported" });
    return;
  }

  const title = info.linkUrl
    ? (info.linkText || info.selectionText || "").trim() || titleFromUrl(info.linkUrl)
    : tab && tab.title;

  const result = await saveLink({ url, title, tags: [] });
  flashBadge(tab && tab.id, result);
});

// Keyboard shortcut (Alt+Shift+S by default) saves the current tab
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "save-page") return;

  if (!tab) {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  }
  if (!tab || !isSaveableUrl(tab.url)) {
    flashBadge(tab && tab.id, { success: false, reason: "unsupported" });
    return;
  }

  const result = await saveLink({ url: tab.url, title: tab.title, tags: [] });
  flashBadge(tab.id, result);
});

function isSaveableUrl(url) {
  return typeof url === "string" && /^(https?|file|ftp):/i.test(url);
}

/**
 * Build a readable title for a link that was saved without visiting it,
 * e.g. "https://example.com/blog/my-first-post" -> "my first post · example.com"
 */
function titleFromUrl(url) {
  try {
    const { hostname, pathname } = new URL(url);
    const host = hostname.replace(/^www\./, "");
    const lastSegment = decodeURIComponent(
      pathname.split("/").filter(Boolean).pop() || ""
    )
      .replace(/\.[a-z0-9]{1,5}$/i, "")
      .replace(/[-_+]+/g, " ")
      .trim();
    return lastSegment ? `${lastSegment} · ${host}` : host;
  } catch {
    return url;
  }
}

/**
 * Show a short-lived badge on the toolbar icon so saves made without
 * opening the popup (shortcut / context menu) still give feedback.
 */
function flashBadge(tabId, result) {
  if (tabId == null) return;

  let text = "✓";
  let color = "#16a34a";
  if (!result || !result.success) {
    if (result && result.reason === "duplicate") {
      text = "=";
      color = "#2563eb";
    } else {
      text = "!";
      color = "#dc2626";
    }
  }

  chrome.action.setBadgeBackgroundColor({ tabId, color });
  chrome.action.setBadgeText({ tabId, text });
  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
  }, 2000);
}

// ---------------------------------------------------------------------------
// Storage
//
// Every change to the links array is a read-modify-write of one storage key.
// Saves can come from the popup, the keyboard shortcut, the context menu and
// the links page at the same time, so all writes go through one queue and run
// strictly one after another. Without it, two overlapping writes can both read
// the same old array and the later one silently discards the earlier change.
// ---------------------------------------------------------------------------

let mutationQueue = Promise.resolve();

/**
 * Run `mutator(links)` with exclusive access to the stored links.
 * The mutator returns { links, result }: `links` (if given) is written back,
 * `result` is what the caller receives.
 */
function mutateLinks(mutator) {
  const run = mutationQueue.then(async () => {
    const { links = [] } = await chrome.storage.local.get("links");
    const { links: next, result } = await mutator(links);
    if (next) await chrome.storage.local.set({ links: next });
    return result;
  });
  // Keep the queue alive even if one mutation fails.
  mutationQueue = run.catch(() => {});
  return run;
}

function saveLink({ url, title, tags }) {
  return mutateLinks((links) => {
    if (links.some((link) => link.url === url)) {
      return { result: { success: false, reason: "duplicate" } };
    }

    const link = {
      id: crypto.randomUUID(),
      url,
      title: title || url,
      tags: tags || [],
      archived: false,
      savedAt: new Date().toISOString(),
    };
    const next = [link, ...links];
    return { links: next, result: { success: true, link, total: next.length } };
  });
}

function updateLink(id, data) {
  return mutateLinks((links) => {
    const index = links.findIndex((l) => l.id === id);
    if (index === -1) return { result: { success: false } };

    const next = links.slice();
    next[index] = { ...links[index], ...data };
    return { links: next, result: { success: true, link: next[index] } };
  });
}

function deleteLink(id) {
  return mutateLinks((links) => ({
    links: links.filter((l) => l.id !== id),
    result: { success: true },
  }));
}

/** Merge imported items (JSON export or parsed Pocket CSV), skipping known URLs. */
function importLinks(items) {
  return mutateLinks((links) => {
    const existingUrls = new Set(links.map((l) => l.url));
    const next = links.slice();
    let added = 0;

    for (const item of Array.isArray(items) ? items : []) {
      if (!item || !item.url || existingUrls.has(item.url)) continue;

      next.unshift({
        id: item.id || crypto.randomUUID(),
        url: item.url,
        title: item.title || item.url,
        tags: Array.isArray(item.tags) ? item.tags : [],
        archived: Boolean(item.archived),
        ...(item.archivedAt ? { archivedAt: item.archivedAt } : {}),
        savedAt: item.savedAt || new Date().toISOString(),
      });
      existingUrls.add(item.url);
      added++;
    }

    return { links: added > 0 ? next : null, result: { success: true, added } };
  });
}

function respond(promise, sendResponse) {
  promise.then(sendResponse, (error) =>
    sendResponse({ success: false, reason: "error", message: String(error) })
  );
  return true; // keep channel open for async response
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  switch (message.action) {
    case "saveLink":
      return respond(saveLink(message.data), sendResponse);

    case "getLinks":
      return respond(
        chrome.storage.local.get("links").then(({ links = [] }) => links),
        sendResponse
      );

    case "deleteLink":
      return respond(deleteLink(message.id), sendResponse);

    case "updateLink":
      return respond(updateLink(message.id, message.data), sendResponse);

    case "setArchived": {
      const archived = Boolean(message.archived);
      return respond(
        updateLink(message.id, {
          archived,
          archivedAt: archived ? new Date().toISOString() : null,
        }),
        sendResponse
      );
    }

    case "importLinks":
      return respond(importLinks(message.items), sendResponse);

    default:
      return false;
  }
});

// Exported for unit tests (no-op in the extension's service worker)
if (typeof module !== "undefined" && module.exports) {
  module.exports = { titleFromUrl, isSaveableUrl, saveLink, updateLink, deleteLink, importLinks };
}
