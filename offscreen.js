"use strict";

// Map<tabId, { ctx, stream, gain, limiter, originalChannels, settings }>
const tabGraphs = new Map();

function applyEntrySettings(entry, gain, mono) {
  if (typeof gain === "number" && Number.isFinite(gain)) {
    entry.gain.gain.setTargetAtTime(gain, entry.ctx.currentTime, 0.015);
    entry.settings.gain = gain;
  }

  if (typeof mono === "boolean") {
    try {
      entry.ctx.destination.channelInterpretation = "speakers";
      entry.ctx.destination.channelCount = mono ? 1 : entry.originalChannels;
    } catch (_) {}
    entry.settings.mono = mono;
  }
}

function stopTabCapture(tabId) {
  const entry = tabGraphs.get(tabId);
  if (!entry) return;

  for (const track of entry.stream.getTracks()) {
    track.stop();
  }
  entry.ctx.close().catch(() => {});
  tabGraphs.delete(tabId);
}

async function startTabCapture(tabId, streamId, gain, mono) {
  stopTabCapture(tabId);

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId
      }
    },
    video: false
  });

  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const gainNode = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();

  // Anti-clipping limiter
  const now = ctx.currentTime;
  limiter.threshold.setValueAtTime(-0.5, now);
  limiter.knee.setValueAtTime(0, now);
  limiter.ratio.setValueAtTime(20, now);
  limiter.attack.setValueAtTime(0.001, now);
  limiter.release.setValueAtTime(0.1, now);

  source.connect(gainNode);
  gainNode.connect(limiter);
  limiter.connect(ctx.destination);

  const entry = {
    ctx,
    stream,
    gain: gainNode,
    limiter,
    originalChannels: ctx.destination.channelCount,
    settings: { gain: 1, mono: false }
  };

  tabGraphs.set(tabId, entry);
  applyEntrySettings(entry, gain, mono);

  // Auto-cleanup if stream ends externally
  const [audioTrack] = stream.getAudioTracks();
  if (audioTrack) {
    audioTrack.addEventListener("ended", () => stopTabCapture(tabId), { once: true });
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.target !== "offscreen") return;

  const { action, tabId } = message;

  if (action === "GET_STATE") {
    const entry = tabGraphs.get(tabId);
    sendResponse({
      active: Boolean(entry),
      settings: entry ? entry.settings : { gain: 1, mono: false }
    });
    return;
  }

  if (action === "START_CAPTURE") {
    startTabCapture(tabId, message.streamId, message.gain, message.mono)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (action === "UPDATE_SETTINGS") {
    const entry = tabGraphs.get(tabId);
    if (!entry) {
      if (message.gain === 1 && !message.mono) {
        sendResponse({ ok: true, stopped: true });
        return;
      }
      sendResponse({ ok: false, needsCapture: true });
      return;
    }

    const nextGain =
      typeof message.gain === "number" && Number.isFinite(message.gain)
        ? message.gain
        : entry.settings.gain;
    const nextMono =
      typeof message.mono === "boolean" ? message.mono : entry.settings.mono;

    if (nextGain === 1 && !nextMono) {
      stopTabCapture(tabId);
      sendResponse({ ok: true, stopped: true });
      return;
    }

    if (entry.ctx.state === "suspended") {
      entry.ctx.resume().catch(() => {});
    }
    applyEntrySettings(entry, message.gain, message.mono);
    sendResponse({ ok: true });
    return;
  }

  if (action === "RESET_VOLUME") {
    const entry = tabGraphs.get(tabId);
    if (entry) {
      if (!entry.settings.mono) {
        stopTabCapture(tabId);
      } else {
        applyEntrySettings(entry, 1, undefined);
      }
    }
    sendResponse({ ok: true });
    return;
  }

  if (action === "STOP_CAPTURE") {
    stopTabCapture(tabId);
    sendResponse({ ok: true });
  }
});
