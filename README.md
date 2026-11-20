# ☕ Wakey

Keep your laptop or phone screen from sleeping. Wakey comes in two parts:

| | Works on | How it works | Stays awake when… |
|---|---|---|---|
| **Web app (PWA)** | Phones, tablets, laptops | Browser [Screen Wake Lock API](https://developer.mozilla.org/docs/Web/API/Screen_Wake_Lock_API) | the Wakey tab/app is on screen |
| **`wakey.py` CLI** | macOS, Linux, Windows | `caffeinate` / `systemd-inhibit` / `SetThreadExecutionState` | always, even in the background |

## Features

- **Coffee-mug timer.** Tap the mug to start. Steam rises while the lock is held, and the coffee drains as the timer runs down.
- **Flexible durations.** Presets (15m, 30m, 1h, 2h, Forever), a custom number of minutes, or *until* a clock time.
- **Auto re-lock.** Browsers drop the lock when you switch tabs. Wakey takes it back when you return.
- **Battery guard.** Lets the screen sleep once you're unplugged and below a threshold you choose (Chromium browsers / Android).
- **Customisable nightstand clock.** An OLED-friendly black screen that moves every minute to prevent burn-in, with a live preview in settings.
  - Faces: **Digital**, **Analog** (with a sweeping second hand) or **Words** ("It's nearly quarter past three in the afternoon").
  - **12-hour or 24-hour** format. The default follows your locale.
  - Fonts: Thin, Rounded, Mono, Serif. Colours: Ember, Mint, Ice, Rose, Sunset (gradient), Terminal (glow), Mono.
  - Brightness slider, plus optional seconds and date.
  - Tap or move the mouse to show on-screen controls: fullscreen, next face, 12/24h, colour, new message, animation, close. Double-tap to exit.
  - Can open by itself after 1 minute without input.
- **Fun stuff**
  - **Funny messages** rotate every 45 s. Some react to the situation: late-night ones ("It's 2:30 AM. Even the owls are asking questions."), morning ones, and ones that use how long you've been awake or how long is left.
  - **Animations in between** (every 2–30 min, or off): sheep jumping a fence, a coffee rocket, a sleepy snail, a blinking owl, Zzz bubbles getting popped, a cat walking on a keyboard, shooting stars. They're pure CSS and emoji, so they work offline. They also move pixels around, which helps against burn-in.
  - **Your own GIFs:** paste https links and they're mixed into the rotation.
  - Animations turn off automatically if your device asks for reduced motion.
- **Fullscreen** button in the header, on the clock, and on <kbd>F</kbd>. On iPhone (which has no Fullscreen API), install to the Home Screen instead and it opens without browser bars.
- **Installable app (PWA).**
  - An **Install** button appears where the browser supports it (Chrome, Edge, Android).
  - iPhone and iPad get a one-time "Share → Add to Home Screen" tip.
  - PNG and maskable icons, so Android adaptive icons look right.
  - Works offline.
  - Long-press the app icon for the *30 min*, *1 hour* and *Nightstand* shortcuts.
- **Soft chime** when a timer ends (WebAudio, no sound files).
- **Awake-time stats.** A 7-day bar chart of how long you kept the screen awake.
- **Shareable links.** "Copy link" saves your timer and clock look, e.g. `?for=45&face=analog&h=12&theme=mint&start=1`. `?clock=1` opens straight into the nightstand clock.
- **Keyboard:** <kbd>Space</kbd> toggle · <kbd>A</kbd> clock · <kbd>F</kbd> fullscreen · <kbd>C</kbd> next face · <kbd>T</kbd> 12/24h · <kbd>M</kbd> message · <kbd>P</kbd> animation · <kbd>Esc</kbd> exit.
- No dependencies and no build step.

## Run the web app

The Wake Lock API only works on `localhost` or HTTPS.

```sh
python3 -m http.server 8080      # then open http://localhost:8080
```

**On a phone:** host the folder over HTTPS. The easiest option is GitHub Pages: push this folder to a repo, then go to Settings → Pages → Deploy from branch. Open the URL on your phone and choose *Add to Home Screen*.

Browser support: Chrome/Edge 84+, Safari 16.4+ (iOS too), Firefox 126+, Samsung Internet.

## Run the CLI (laptops)

```sh
./wakey.py                       # until Ctrl+C
./wakey.py --for 1h30m           # timed
./wakey.py --until 17:30         # until a clock time
./wakey.py --while-pid 4242      # while a download/render process runs
./wakey.py -- npm run build      # run a command, stay awake until it finishes (exit code passes through)
./wakey.py --battery-guard 20    # give up on battery at ≤ 20 %
./wakey.py --system-only         # keep the machine running but let the display sleep
```

## Project layout

| File | What it does |
|---|---|
| `index.html`, `styles.css` | Page and styling (light/dark, clock themes, animations) |
| `app.js` | Wake lock, timers, settings, ambient screen, install flow |
| `clock.js` | Digital / analog / words clock faces |
| `fun.js` | Funny messages and animated interludes |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: offline cache, install metadata, icons |
| `wakey.py` | Cross-platform CLI |

If you change the list of files the app needs, bump `CACHE` in `sw.js` so installed copies update.

## Ideas for later

- Pomodoro mode (awake during focus blocks, sleep allowed during breaks)
- Calendar-aware: stay awake automatically during meetings and presentations
- Menu-bar / system-tray wrapper around `wakey.py`
- "Presenter mode" that hides notifications and turns on Do Not Disturb
