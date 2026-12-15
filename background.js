"use strict";

let creatingOffscreen = null;
const capturedTabs = new Set();
const prevWindowStates = new Map();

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

async function handleFullscreenChange(windowId, isFullscreen) {
  if (isFullscreen) {
    const win = await chrome.windows.get(windowId);
    if (win.state !== "fullscreen") {
      prevWindowStates.set(windowId, win.state);
      await chrome.windows.update(windowId, { state: "fullscreen" });
    }
  } else {
    const prevState = prevWindowStates.get(windowId);
    if (prevState) {
      prevWindowStates.delete(windowId);
      await chrome.windows.update(windowId, { state: prevState });
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "ENSURE_OFFSCREEN") {
    ensureOffscreen()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.target === "offscreen") {
    if (message.action === "START_CAPTURE" && typeof message.tabId === "number") {
      capturedTabs.add(message.tabId);
    } else if (message.action === "STOP_CAPTURE" && typeof message.tabId === "number") {
      capturedTabs.delete(message.tabId);
    }
    return;
  }

  if (message.action === "FULLSCREEN_CHANGE" && sender.tab && capturedTabs.has(sender.tab.id)) {
    handleFullscreenChange(sender.tab.windowId, Boolean(message.isFullscreen)).catch(() => {});
  }
});

// Reset volume to 100% when a tab navigates to a new URL
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  if (!(await chrome.offscreen.hasDocument())) return;
  chrome.runtime.sendMessage({ target: "offscreen", action: "RESET_VOLUME", tabId }).catch(() => {});
});

// Clean up audio pipeline when a tab closes
chrome.tabs.onRemoved.addListener(async (tabId) => {
  capturedTabs.delete(tabId);
  if (!(await chrome.offscreen.hasDocument())) return;
  chrome.runtime.sendMessage({ target: "offscreen", action: "STOP_CAPTURE", tabId }).catch(() => {});
});
