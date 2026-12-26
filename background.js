"use strict";

let creatingOffscreen = null;
const FS_STATE_KEY = "fsPrevWindowStates"; // { [tabId]: { windowId, state } }
let fsQueue = Promise.resolve();

function enqueueFs(fn) {
  fsQueue = fsQueue.then(fn, fn);
  return fsQueue;
}

async function getFsMap() {
  const res = await chrome.storage.session.get(FS_STATE_KEY);
  return res[FS_STATE_KEY] || {};
}

async function setFsMap(map) {
  await chrome.storage.session.set({ [FS_STATE_KEY]: map });
}

async function restoreWindowForTab(tabId) {
  const map = await getFsMap();
  const entry = map[tabId];
  if (!entry) return;

  delete map[tabId];
  await setFsMap(map);

  try {
    const win = await chrome.windows.get(entry.windowId);
    if (win.state === "fullscreen") {
      await chrome.windows.update(entry.windowId, { state: entry.state });
    }
  } catch (_) {
    // Window was already closed
  }
}

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;

  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen
      .createDocument({
        url: "offscreen.html",
        reasons: ["USER_MEDIA", "AUDIO_PLAYBACK"],
        justification: "Process tab audio for volume boost, limiter, and mono."
      })
      .finally(() => {
        creatingOffscreen = null;
      });
  }

  await creatingOffscreen;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === "ENSURE_OFFSCREEN") {
    ensureOffscreen()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});

// Sync OS window fullscreen with in-tab fullscreen for captured tabs
chrome.tabCapture.onStatusChanged.addListener((info) => {
  enqueueFs(async () => {
    if (info.status === "stopped" || info.status === "error") {
      await restoreWindowForTab(info.tabId);
      return;
    }

    if (info.status !== "active") return;

    if (info.fullscreen) {
      let tab;
      try {
        tab = await chrome.tabs.get(info.tabId);
      } catch (_) {
        return;
      }
      if (!tab.active) return;

      const win = await chrome.windows.get(tab.windowId);
      if (win.state === "fullscreen") return;

      const map = await getFsMap();
      if (!map[info.tabId]) {
        map[info.tabId] = {
          windowId: tab.windowId,
          state: win.state === "minimized" ? "normal" : win.state
        };
        await setFsMap(map);
      }
      await chrome.windows.update(tab.windowId, { state: "fullscreen" });
    } else {
      await restoreWindowForTab(info.tabId);
    }
  });
});

// Reset volume to 100% when a tab navigates to a new URL
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  if (!(await chrome.offscreen.hasDocument())) return;
  chrome.runtime.sendMessage({ target: "offscreen", action: "RESET_VOLUME", tabId }).catch(() => {});
});

// Clean up audio pipeline and restore window state when a tab closes
chrome.tabs.onRemoved.addListener((tabId) => {
  enqueueFs(() => restoreWindowForTab(tabId));
  chrome.offscreen
    .hasDocument()
    .then((hasDoc) => {
      if (!hasDoc) return;
      chrome.runtime.sendMessage({ target: "offscreen", action: "STOP_CAPTURE", tabId }).catch(() => {});
    })
    .catch(() => {});
});
