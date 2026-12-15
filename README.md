# SoundRight

A simple, high-performance Chrome (Manifest V3) extension to boost volume without clipping and fix left/right-only audio.

## Features

- **Volume Boost (0–500% slider, up to 1000% input):** Boost quiet videos and streams easily.
- **Always-On Limiter:** Built-in `DynamicsCompressorNode` anti-clipping limiter prevents harsh distortion when boosting volume.
- **Mono Toggle:** Mixes stereo channels to mono to fix videos that only play audio in the left or right ear.
- **Quick Controls:**
  - **Hover & Scroll** over the volume bar to adjust volume (`5%` steps, or hold `Shift` for `20%` steps).
  - **Middle-Click** the volume bar to reset volume to `100%`.
  - **Reset** button restores `100%` stereo and releases tab audio capture.
- **Auto-Reset on New URL:** Automatically resets volume back to `100%` when navigating to a new URL.
- **Works Everywhere:** Uses `chrome.tabCapture` + Offscreen Audio so it works on nested iframes and CORS-restricted video players, with automatic fullscreen window sync.

## Installation

1. Download `soundright.zip` from the [Releases](https://github.com/cutbypham/soundright/releases) page and extract it (or clone this repo).
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the extracted folder.

## License

[MIT](LICENSE)
