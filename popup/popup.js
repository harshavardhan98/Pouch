const pageTitle = document.getElementById("page-title");
const pageUrl = document.getElementById("page-url");
const tagInput = document.getElementById("tag-input");
const tagList = document.getElementById("tag-list");
const saveBtn = document.getElementById("save-btn");
const viewAll = document.getElementById("view-all");
const archiveToggle = document.getElementById("archive-toggle");
const status = document.getElementById("status");
const saveAnimation = document.getElementById("save-animation");
const ratePrompt = document.getElementById("rate-prompt");
const rateLink = document.getElementById("rate-link");
const rateDismiss = document.getElementById("rate-dismiss");

const STORE_REVIEW_URL =
  "https://chromewebstore.google.com/detail/gmobfcpgphjnohnmhicikdccokklpnfo/reviews";
const RATE_PROMPT_THRESHOLD = 20;

let currentTab = null;
let savedLink = null; // the stored link for the current tab, once saved
let tags = [];

function isSaveableUrl(url) {
  return typeof url === "string" && /^(https?|file|ftp):/i.test(url);
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;
  pageTitle.textContent = tab.title || "Untitled";
  pageUrl.textContent = tab.url;

  if (!isSaveableUrl(tab.url)) {
    showStatus("This page can't be saved.", "error");
    saveBtn.disabled = true;
    tagInput.disabled = true;
    return;
  }

  const links = await chrome.runtime.sendMessage({ action: "getLinks" });
  const existing = links.find((l) => l.url === tab.url);

  if (existing) {
    savedLink = existing;
    tags = [...existing.tags];
    renderTags();
    showStatus("Already in your Pouch", "info");
    markSaved();
    return;
  }

  // One-click save: opening the popup saves the page. Tags are optional.
  await saveCurrentPage();
}

async function saveCurrentPage() {
  saveBtn.disabled = true;
  const result = await chrome.runtime.sendMessage({
    action: "saveLink",
    data: { url: currentTab.url, title: currentTab.title, tags },
  });

  if (result && result.success) {
    savedLink = result.link;
    await playSaveAnimation();
    showStatus("Saved! Add tags below if you like.", "success");
    markSaved();
    maybeShowRatePrompt(result.total);
  } else if (result && result.reason === "duplicate") {
    showStatus("Already in your Pouch", "info");
  } else {
    showStatus("Couldn't save this page.", "error");
    saveBtn.disabled = false;
  }
}

function markSaved() {
  saveBtn.textContent = "Done";
  saveBtn.disabled = false;
  updateArchiveToggle();
  tagInput.focus();
}

function updateArchiveToggle() {
  if (!savedLink) {
    archiveToggle.classList.add("hidden");
    return;
  }
  archiveToggle.classList.remove("hidden");
  archiveToggle.textContent = savedLink.archived ? "Mark as unread" : "Mark as read";
}

function showStatus(message, type) {
  status.textContent = message;
  status.className = `status ${type}`;
}

function playSaveAnimation() {
  return new Promise((resolve) => {
    saveAnimation.classList.remove("hidden");
    saveAnimation.classList.add("playing");

    setTimeout(() => {
      saveAnimation.classList.remove("playing");
      saveAnimation.classList.add("hidden");
      resolve();
    }, 1200);
  });
}

function renderTags() {
  tagList.innerHTML = "";
  tags.forEach((tag) => {
    const span = document.createElement("span");
    span.className = "tag";
    span.innerHTML = `${escapeHtml(tag)}<button class="remove-tag" data-tag="${escapeHtml(tag)}">&times;</button>`;
    tagList.appendChild(span);
  });
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/** Persist tag changes immediately once the link is saved. */
async function persistTags() {
  if (!savedLink) return;
  await chrome.runtime.sendMessage({
    action: "updateLink",
    id: savedLink.id,
    data: { tags },
  });
}

/** Add whatever is typed in the tag box. Returns true if a tag was added. */
function commitPendingTag() {
  const value = tagInput.value.trim().toLowerCase();
  tagInput.value = "";
  if (!value || tags.includes(value)) return false;
  tags.push(value);
  renderTags();
  return true;
}

tagInput.addEventListener("keydown", async (e) => {
  if (e.key !== "Enter") return;
  if (commitPendingTag()) await persistTags();
});

tagList.addEventListener("click", async (e) => {
  if (!e.target.classList.contains("remove-tag")) return;
  const tag = e.target.dataset.tag;
  tags = tags.filter((t) => t !== tag);
  renderTags();
  await persistTags();
});

saveBtn.addEventListener("click", async () => {
  if (!currentTab) return;

  if (!savedLink) {
    await saveCurrentPage();
    return;
  }

  // "Done": keep any tag still sitting in the input, then close.
  if (commitPendingTag()) await persistTags();
  window.close();
});

archiveToggle.addEventListener("click", async (e) => {
  e.preventDefault();
  if (!savedLink) return;

  const archived = !savedLink.archived;
  const result = await chrome.runtime.sendMessage({
    action: "setArchived",
    id: savedLink.id,
    archived,
  });
  if (result && result.success) {
    savedLink = result.link;
    updateArchiveToggle();
    showStatus(archived ? "Marked as read" : "Moved back to unread", "success");
  }
});

viewAll.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("links/links.html") });
});

async function maybeShowRatePrompt(totalLinks) {
  if (!totalLinks || totalLinks < RATE_PROMPT_THRESHOLD) return;
  const { ratePromptDismissed } = await chrome.storage.local.get("ratePromptDismissed");
  if (ratePromptDismissed) return;
  ratePrompt.classList.remove("hidden");
}

async function dismissRatePrompt() {
  ratePrompt.classList.add("hidden");
  await chrome.storage.local.set({ ratePromptDismissed: true });
}

rateLink.addEventListener("click", async (e) => {
  e.preventDefault();
  await dismissRatePrompt();
  chrome.tabs.create({ url: STORE_REVIEW_URL });
});

rateDismiss.addEventListener("click", dismissRatePrompt);

init();
