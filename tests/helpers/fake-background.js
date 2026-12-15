/**
 * Runs the real background.js against an in-memory chrome.storage.local and
 * routes chrome.runtime.sendMessage to its onMessage listener, the way Chrome
 * does. Storage reads and writes are deliberately slow (a few ms each) so
 * overlapping read-modify-write operations actually interleave in tests.
 */
function installFakeBackground(initialLinks = [], { latencyMs = 3 } = {}) {
  const store = { links: JSON.parse(JSON.stringify(initialLinks)) };
  const sleep = () => new Promise((r) => setTimeout(r, latencyMs));
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

  chrome.storage.local.get.mockImplementation(async (key) => {
    await sleep();
    return { [key]: clone(store[key]) };
  });
  chrome.storage.local.set.mockImplementation(async (items) => {
    await sleep();
    Object.assign(store, clone(items));
  });

  const listeners = {};
  const capture = (name) => ({ addListener: jest.fn((fn) => (listeners[name] = fn)) });
  chrome.runtime.onInstalled = capture("installed");
  chrome.runtime.onMessage = capture("message");
  chrome.contextMenus = { create: jest.fn(), onClicked: capture("contextMenu") };
  chrome.commands = { onCommand: capture("command") };
  chrome.action = {
    setBadgeText: jest.fn(() => Promise.resolve()),
    setBadgeBackgroundColor: jest.fn(() => Promise.resolve()),
  };
  chrome.tabs = { query: jest.fn(() => Promise.resolve([])) };

  let bg;
  jest.isolateModules(() => {
    bg = require("../../background.js");
  });

  chrome.runtime.sendMessage.mockImplementation(
    (message) =>
      new Promise((resolve) => {
        const async = listeners.message(message, {}, resolve);
        if (!async) resolve(undefined);
      })
  );

  return { store, bg, listeners };
}

module.exports = { installFakeBackground };
