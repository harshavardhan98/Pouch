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

async function saveLink({ url, title, tags }) {
  const { links = [] } = await chrome.storage.local.get("links");

  const exists = links.some((link) => link.url === url);
  if (exists) return { success: false, reason: "duplicate" };

  const link = {
    id: crypto.randomUUID(),
    url,
    title: title || url,
    tags: tags || [],
    archived: false,
    savedAt: new Date().toISOString(),
  };

  links.unshift(link);
  await chrome.storage.local.set({ links });
  return { success: true, link, total: links.length };
}

async function updateLink(id, data) {
  const { links = [] } = await chrome.storage.local.get("links");
  const index = links.findIndex((l) => l.id === id);
  if (index === -1) return { success: false };

  links[index] = { ...links[index], ...data };
  await chrome.storage.local.set({ links });
  return { success: true, link: links[index] };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === "saveLink") {
    saveLink(message.data).then(sendResponse);
    return true; // keep channel open for async response
  }

  if (message.action === "getLinks") {
    chrome.storage.local.get("links").then(({ links = [] }) => {
      sendResponse(links);
    });
    return true;
  }

  if (message.action === "deleteLink") {
    chrome.storage.local.get("links").then(({ links = [] }) => {
      const filtered = links.filter((l) => l.id !== message.id);
      chrome.storage.local.set({ links: filtered }).then(() => {
        sendResponse({ success: true });
      });
    });
    return true;
  }

  if (message.action === "updateLink") {
    updateLink(message.id, message.data).then(sendResponse);
    return true;
  }

  if (message.action === "setArchived") {
    const archived = Boolean(message.archived);
    updateLink(message.id, {
      archived,
      archivedAt: archived ? new Date().toISOString() : null,
    }).then(sendResponse);
    return true;
  }
});

// Exported for unit tests (no-op in the extension's service worker)
if (typeof module !== "undefined" && module.exports) {
  module.exports = { titleFromUrl, isSaveableUrl, saveLink };
}
