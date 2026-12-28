"use strict";

const controlsEl = document.getElementById("controls");
const statusMsgEl = document.getElementById("status-msg");
const resetBtn = document.getElementById("reset-btn");
const volumeRow = document.getElementById("volume-row");
const gainRange = document.getElementById("gain-range");
const gainNum = document.getElementById("gain-num");
const monoToggle = document.getElementById("mono-toggle");

let activeTabId = null;
let isCaptured = false;
let capturePromise = null;
let currentGain = 1;
let currentMono = false;
let rafPending = false;

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function updateSliderFill(percent) {
  const ratio = clamp(percent / 500, 0, 1) * 100;
  gainRange.style.background = `linear-gradient(to right, var(--accent) ${ratio}%, var(--track) ${ratio}%)`;
}

function setGainUI(gain) {
  const pct = Math.round(clamp(gain, 0, 10) * 100);
  currentGain = pct / 100;
  gainRange.value = String(clamp(pct, 0, 500));
  gainNum.value = String(pct);
  updateSliderFill(pct);
}

function setMonoUI(mono) {
  currentMono = Boolean(mono);
  monoToggle.checked = currentMono;
}

function showStatus(text) {
  controlsEl.hidden = true;
  resetBtn.hidden = true;
  statusMsgEl.textContent = text;
  statusMsgEl.hidden = false;
}

async function ensureInjected() {
  if (isCaptured) return true;
  if (capturePromise) return capturePromise;

  capturePromise = (async () => {
    await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      files: ["content.js"]
    });

    const startRes = await chrome.tabs.sendMessage(activeTabId, {
      target: "content",
      action: "UPDATE_SETTINGS",
      gain: currentGain,
      mono: currentMono
    });

    if (!startRes?.ok) {
      throw new Error(startRes?.error || "Failed to attach audio controls");
    }

    isCaptured = !startRes.stopped;
    return true;
  })().finally(() => {
    capturePromise = null;
  });

  return capturePromise;
}

function dispatchSettings() {
  if (rafPending || activeTabId === null) return;
  rafPending = true;

  requestAnimationFrame(async () => {
    rafPending = false;
    try {
      if (currentGain === 1 && !currentMono) {
        if (isCaptured) {
          isCaptured = false;
          await chrome.tabs
            .sendMessage(activeTabId, { target: "content", action: "STOP_CAPTURE" })
            .catch(() => {});
        }
        return;
      }

      if (!isCaptured) {
        await ensureInjected();
        return;
      }

      const res = await chrome.tabs.sendMessage(activeTabId, {
        target: "content",
        action: "UPDATE_SETTINGS",
        gain: currentGain,
        mono: currentMono
      });

      if (res?.stopped) {
        isCaptured = false;
      }
    } catch (err) {
      console.error("[SoundRight]", err);
      showStatus("Unable to attach audio controls on this tab.");
    }
  });
}

function applyGainPercent(pct, maxPct = 1000) {
  const clamped = Math.round(clamp(pct, 0, maxPct));
  currentGain = clamped / 100;
  gainRange.value = String(clamp(clamped, 0, 500));
  gainNum.value = String(clamped);
  updateSliderFill(clamped);
  dispatchSettings();
}

// Slider drag
gainRange.addEventListener("input", () => {
  applyGainPercent(Number(gainRange.value), 500);
});

// Direct numeric input
gainNum.addEventListener("input", () => {
  const val = Number(gainNum.value);
  if (!Number.isNaN(val)) {
    applyGainPercent(val, 1000);
  }
});

// Hover-to-scroll on the volume bar / row
volumeRow.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const step = e.shiftKey ? 20 : 5;
    const delta = e.deltaY > 0 ? step : -step;
    const currentPct = Math.round(currentGain * 100);
    applyGainPercent(currentPct + delta, 500);
  },
  { passive: false }
);

// Middle-click on the volume bar / row to reset volume to 100%
volumeRow.addEventListener("mousedown", (e) => {
  if (e.button === 1 && e.target !== gainNum) {
    e.preventDefault();
  }
});

volumeRow.addEventListener("auxclick", (e) => {
  if (e.button !== 1 || e.target === gainNum) return;
  e.preventDefault();
  applyGainPercent(100, 500);
});

// Mono toggle
monoToggle.addEventListener("change", () => {
  currentMono = monoToggle.checked;
  dispatchSettings();
});

// Reset to 100% stereo
resetBtn.addEventListener("click", () => {
  setGainUI(1);
  setMonoUI(false);
  if (isCaptured && activeTabId !== null) {
    isCaptured = false;
    chrome.tabs
      .sendMessage(activeTabId, { target: "content", action: "STOP_CAPTURE" })
      .catch(() => {});
  }
});

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const [tab] = await chrome.tabs.query({ currentWindow: true, active: true });
    if (!tab || !tab.id) {
      showStatus("No active tab found.");
      return;
    }

    const url = tab.url || "";
    if (
      url.startsWith("chrome://") ||
      url.startsWith("edge://") ||
      url.startsWith("about:") ||
      url.startsWith("chrome-extension://") ||
      url.startsWith("https://chromewebstore.google.com") ||
      url.startsWith("https://chrome.google.com/webstore")
    ) {
      showStatus("SoundRight cannot run on browser internal pages or the Chrome Web Store.");
      return;
    }

    activeTabId = tab.id;

    let initialSettings = { gain: 1, mono: false };
    try {
      const state = await chrome.tabs.sendMessage(activeTabId, {
        target: "content",
        action: "GET_STATE"
      });
      if (state) {
        isCaptured = Boolean(state.active);
        initialSettings = state.settings || initialSettings;
      }
    } catch (_) {
      // Content script not injected yet; tab is at default settings
    }

    setGainUI(initialSettings.gain ?? 1);
    setMonoUI(initialSettings.mono ?? false);
    statusMsgEl.hidden = true;
    controlsEl.hidden = false;
    resetBtn.hidden = false;
  } catch (err) {
    console.error("[SoundRight]", err);
    showStatus("Unable to initialize audio controls on this tab.");
  }
});
