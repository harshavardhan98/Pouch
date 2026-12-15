/**
 * Pouch Links Page - Main Controller
 * Manages the saved links view with search, filtering, and import/export
 */

(function () {
  "use strict";

  // ==========================================================================
  // DOM Elements
  // ==========================================================================

  const elements = {
    searchInput: document.getElementById("search-input"),
    activeTags: document.getElementById("active-tags"),
    linksContainer: document.getElementById("links-container"),
    emptyState: document.getElementById("empty-state"),
    exportBtn: document.getElementById("export-btn"),
    importInput: document.getElementById("import-input"),
    pocketImportInput: document.getElementById("pocket-import-input"),
    sidebar: document.getElementById("tag-sidebar"),
    sidebarContent: document.getElementById("sidebar-content"),
    sidebarToggle: document.getElementById("sidebar-toggle"),
    toastContainer: document.getElementById("toast-container"),
    viewTabs: document.getElementById("view-tabs"),
  };

  // ==========================================================================
  // State
  // ==========================================================================

  let allLinks = [];
  let filterTags = [];
  let currentView = "unread"; // 'unread' | 'archived' | 'all'
  const pendingDeleteIds = new Set(); // deleted in the UI, waiting out the undo window

  // ==========================================================================
  // Initialization
  // ==========================================================================

  async function init() {
    allLinks = await chrome.runtime.sendMessage({ action: "getLinks" });

    // Initialize sidebar
    TagSidebar.init({
      container: elements.sidebarContent,
      onTagClick: handleSidebarTagClick,
      onClearFilters: clearAllFilters,
    });

    TagSidebar.setSortChangeCallback(() => {
      TagSidebar.render(allLinks, filterTags);
    });

    // Initialize toast
    Toast.init(elements.toastContainer);

    // Bind events
    bindEvents();

    // Initial render
    render();
  }

  // ==========================================================================
  // Event Binding
  // ==========================================================================

  function bindEvents() {
    // Search
    elements.searchInput.addEventListener("input", render);

    // Tag filtering from link cards
    elements.linksContainer.addEventListener("click", handleLinksContainerClick);

    // Remove active tag filter
    elements.activeTags.addEventListener("click", handleActiveTagsClick);

    // Sidebar toggle
    elements.sidebarToggle.addEventListener("click", toggleSidebar);

    // Export
    elements.exportBtn.addEventListener("click", handleExport);

    // JSON Import
    elements.importInput.addEventListener("change", handleJSONImport);

    // Pocket CSV Import
    elements.pocketImportInput.addEventListener("change", handlePocketImport);

    // Unread / Read / All tabs
    if (elements.viewTabs) {
      elements.viewTabs.addEventListener("click", handleViewTabClick);
    }

    // Re-sync when storage changes
    chrome.storage.onChanged.addListener(handleStorageChange);
  }

  // ==========================================================================
  // Rendering
  // ==========================================================================

  function render() {
    const filtered = getFilteredLinks();

    renderActiveTags();
    renderSidebar();
    renderViewTabs();

    if (allLinks.length === 0) {
      elements.linksContainer.innerHTML = "";
      elements.emptyState.classList.remove("hidden");
      return;
    }

    elements.emptyState.classList.add("hidden");

    if (filtered.length === 0) {
      const isSearching =
        elements.searchInput.value.trim() !== "" || filterTags.length > 0;
      elements.linksContainer.innerHTML = isSearching
        ? LinkRenderer.renderNoResults()
        : LinkRenderer.renderEmptyView(currentView);
      return;
    }

    elements.linksContainer.innerHTML = LinkRenderer.renderCards(filtered);
  }

  function renderActiveTags() {
    elements.activeTags.innerHTML = LinkRenderer.renderActiveFilters(filterTags);
  }

  function renderSidebar() {
    TagSidebar.render(getLinksInView(), filterTags);
  }

  function renderViewTabs() {
    if (!elements.viewTabs) return;

    const unread = allLinks.filter((l) => !l.archived).length;
    const counts = {
      unread,
      archived: allLinks.length - unread,
      all: allLinks.length,
    };

    elements.viewTabs.querySelectorAll(".view-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.view === currentView);
    });
    elements.viewTabs.querySelectorAll(".view-count").forEach((el) => {
      el.textContent = counts[el.dataset.count];
    });
  }

  // ==========================================================================
  // Filtering
  // ==========================================================================

  function getLinksInView() {
    if (currentView === "unread") return allLinks.filter((l) => !l.archived);
    if (currentView === "archived") return allLinks.filter((l) => l.archived);
    return allLinks;
  }

  function getFilteredLinks() {
    const query = elements.searchInput.value.trim().toLowerCase();
    let filtered = getLinksInView();

    if (query) {
      filtered = filtered.filter(
        (l) =>
          l.title.toLowerCase().includes(query) ||
          l.url.toLowerCase().includes(query) ||
          l.tags.some((t) => t.includes(query))
      );
    }

    if (filterTags.length > 0) {
      filtered = filtered.filter((l) =>
        filterTags.every((t) => l.tags.includes(t))
      );
    }

    return filtered;
  }

  function addTagFilter(tag) {
    if (!filterTags.includes(tag)) {
      filterTags.push(tag);
      render();
    }
  }

  function removeTagFilter(tag) {
    filterTags = filterTags.filter((t) => t !== tag);
    render();
  }

  function clearAllFilters() {
    filterTags = [];
    elements.searchInput.value = "";
    render();
  }

  // ==========================================================================
  // Event Handlers
  // ==========================================================================

  function handleLinksContainerClick(e) {
    if (e.target.classList.contains("tag")) {
      addTagFilter(e.target.dataset.tag);
      return;
    }

    if (e.target.classList.contains("delete-btn")) {
      deleteLink(e.target.dataset.id);
      return;
    }

    if (e.target.classList.contains("archive-btn")) {
      toggleArchived(e.target.dataset.id);
    }
  }

  function handleViewTabClick(e) {
    const tab = e.target.closest(".view-tab");
    if (!tab || tab.dataset.view === currentView) return;
    currentView = tab.dataset.view;
    render();
  }

  function handleActiveTagsClick(e) {
    if (e.target.classList.contains("filter-tag")) {
      removeTagFilter(e.target.dataset.tag);
    }
  }

  function handleSidebarTagClick(tag) {
    if (filterTags.includes(tag)) {
      removeTagFilter(tag);
    } else {
      addTagFilter(tag);
    }
  }

  function toggleSidebar() {
    const sidebar = elements.sidebar;
    const isMobile = window.innerWidth <= 900;

    if (isMobile) {
      sidebar.classList.toggle("open");
    } else {
      sidebar.classList.toggle("collapsed");
    }
  }

  function handleStorageChange(changes) {
    if (changes.links) {
      // Keep links hidden while their delete is still undoable
      allLinks = (changes.links.newValue || []).filter(
        (l) => !pendingDeleteIds.has(l.id)
      );
      render();
    }
  }

  // ==========================================================================
  // CRUD Operations
  // ==========================================================================

  function deleteLink(id) {
    // Find and remove the link from local state
    const linkIndex = allLinks.findIndex((l) => l.id === id);
    if (linkIndex === -1) return;

    const deletedLink = allLinks[linkIndex];
    allLinks.splice(linkIndex, 1);
    pendingDeleteIds.add(id);
    render();

    // Show undo toast
    Toast.showUndo({
      message: "Link deleted",
      onUndo: () => {
        // Restore the link at its original position
        pendingDeleteIds.delete(id);
        allLinks.splice(linkIndex, 0, deletedLink);
        render();
      },
      onExpire: async () => {
        // Actually delete from storage
        await chrome.runtime.sendMessage({ action: "deleteLink", id });
        pendingDeleteIds.delete(id);
      },
      duration: 5000,
    });
  }

  async function setArchived(id, archived) {
    const link = allLinks.find((l) => l.id === id);
    if (!link) return;

    link.archived = archived;
    link.archivedAt = archived ? new Date().toISOString() : null;
    render();

    await chrome.runtime.sendMessage({ action: "setArchived", id, archived });
  }

  async function toggleArchived(id) {
    const link = allLinks.find((l) => l.id === id);
    if (!link) return;

    const archived = !link.archived;
    await setArchived(id, archived);

    Toast.showUndo({
      message: archived ? "Marked as read" : "Moved back to unread",
      onUndo: () => setArchived(id, !archived),
      duration: 4000,
    });
  }

  // ==========================================================================
  // Export
  // ==========================================================================

  async function handleExport() {
    const freshLinks = await chrome.runtime.sendMessage({ action: "getLinks" });
    const data = JSON.stringify(freshLinks, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pouch-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ==========================================================================
  // JSON Import
  // ==========================================================================

  async function handleJSONImport(e) {
    const file = e.target.files[0];
    if (!file) return;

    const text = await file.text();
    let imported;

    try {
      imported = JSON.parse(text);
    } catch {
      alert("Invalid JSON file.");
      return;
    }

    if (!Array.isArray(imported)) {
      alert("Invalid format. Expected an array of links.");
      return;
    }

    const added = importLinks(imported);
    await chrome.storage.local.set({ links: allLinks });
    render();
    alert(`Imported ${added} new link${added !== 1 ? "s" : ""}.`);
    elements.importInput.value = "";
  }

  // ==========================================================================
  // Pocket CSV Import
  // ==========================================================================

  async function handlePocketImport(e) {
    const file = e.target.files[0];
    if (!file) return;

    const text = await file.text();
    let parsed;

    try {
      parsed = CSVParser.parsePocketCSV(text);
    } catch {
      alert("Failed to parse Pocket CSV file.");
      return;
    }

    if (parsed.length === 0) {
      alert("No links found in the CSV file.");
      return;
    }

    const added = importLinks(parsed);
    await chrome.storage.local.set({ links: allLinks });
    render();
    alert(`Imported ${added} new link${added !== 1 ? "s" : ""} from Pocket.`);
    elements.pocketImportInput.value = "";
  }

  // ==========================================================================
  // Import Helper
  // ==========================================================================

  function importLinks(items) {
    const existingUrls = new Set(allLinks.map((l) => l.url));
    let added = 0;

    for (const item of items) {
      if (!item.url || existingUrls.has(item.url)) continue;

      allLinks.unshift({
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

    return added;
  }

  // ==========================================================================
  // Start
  // ==========================================================================

  init();
})();
