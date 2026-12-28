"use strict";

(() => {
  if (window.__soundRightContentLoaded) return;
  window.__soundRightContentLoaded = true;

  let ctx = null;
  let gainNode = null;
  let limiter = null;
  let originalChannels = 2;
  let active = false;
  let settings = { gain: 1, mono: false };
  let observer = null;
  const connectedElements = new WeakSet();

  function ensureAudioGraph() {
    if (ctx) {
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      return;
    }

    ctx = new AudioContext();
    gainNode = ctx.createGain();
    limiter = ctx.createDynamicsCompressor();

    // Anti-clipping limiter
    const now = ctx.currentTime;
    limiter.threshold.setValueAtTime(-0.5, now);
    limiter.knee.setValueAtTime(0, now);
    limiter.ratio.setValueAtTime(20, now);
    limiter.attack.setValueAtTime(0.001, now);
    limiter.release.setValueAtTime(0.1, now);

    gainNode.connect(limiter);
    limiter.connect(ctx.destination);
    originalChannels = ctx.destination.channelCount;
  }

  function applySettings(gain, mono) {
    if (typeof gain === "number" && Number.isFinite(gain)) {
      settings.gain = gain;
      if (gainNode && ctx) {
        gainNode.gain.setTargetAtTime(gain, ctx.currentTime, 0.015);
      }
    }

    if (typeof mono === "boolean") {
      settings.mono = mono;
      if (ctx) {
        try {
          ctx.destination.channelInterpretation = "speakers";
          ctx.destination.channelCount = mono ? 1 : originalChannels;
        } catch (_) {}
      }
    }
  }

  function attachElement(el) {
    if (!(el instanceof HTMLMediaElement) || connectedElements.has(el)) return;
    ensureAudioGraph();

    try {
      const source = ctx.createMediaElementSource(el);
      source.connect(gainNode);
      connectedElements.add(el);
      el.addEventListener("play", () => {
        if (ctx && ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
      });
    } catch (_) {
      // Element may already be captured by another AudioContext or restricted
    }
  }

  function scanAndAttach() {
    for (const el of document.querySelectorAll("video, audio")) {
      attachElement(el);
    }
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof HTMLMediaElement) {
            attachElement(node);
          } else if (node instanceof Element) {
            for (const el of node.querySelectorAll("video, audio")) {
              attachElement(el);
            }
          }
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function stopObserver() {
    if (!observer) return;
    observer.disconnect();
    observer = null;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.target !== "content") return;

    const { action } = message;

    if (action === "GET_STATE") {
      sendResponse({ active, settings });
      return;
    }

    if (action === "UPDATE_SETTINGS") {
      const nextGain =
        typeof message.gain === "number" && Number.isFinite(message.gain)
          ? message.gain
          : settings.gain;
      const nextMono =
        typeof message.mono === "boolean" ? message.mono : settings.mono;

      if (nextGain === 1 && !nextMono) {
        active = false;
        stopObserver();
        applySettings(1, false);
        sendResponse({ ok: true, stopped: true });
        return;
      }

      active = true;
      ensureAudioGraph();
      scanAndAttach();
      startObserver();
      applySettings(message.gain, message.mono);
      sendResponse({ ok: true });
      return;
    }

    if (action === "RESET_VOLUME") {
      applySettings(1, undefined);
      if (!settings.mono) {
        active = false;
        stopObserver();
      }
      sendResponse({ ok: true });
      return;
    }

    if (action === "STOP_CAPTURE") {
      active = false;
      stopObserver();
      applySettings(1, false);
      sendResponse({ ok: true });
    }
  });
})();
