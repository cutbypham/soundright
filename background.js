"use strict";

// Reset volume to 100% when a tab navigates to a new URL
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  chrome.tabs.sendMessage(tabId, { target: "content", action: "RESET_VOLUME" }).catch(() => {});
});
