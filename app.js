'use strict';

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = 'wakey.settings';
const STATS_KEY = 'wakey.stats';
const IOS_HINT_KEY = 'wakey.iosHintSeen';
const IDLE_TO_AMBIENT_MS = 60_000;
const MESSAGE_EVERY_MS = 45_000;
const CONTROLS_VISIBLE_MS = 4000;
const THEMES = ['ember', 'mint', 'ice', 'rose', 'sunset', 'terminal', 'mono'];

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: run without persistence */ }
  },
};

const localeUses12h = (() => {
  try {
    const hc = new Intl.DateTimeFormat([], { hour: 'numeric' }).resolvedOptions().hourCycle;
    return hc === 'h11' || hc === 'h12';
  } catch { return false; }
})();

const state = {
  active: false,
  sentinel: null,
  startedAt: 0,
  endAt: null,          // null = forever
  totalMs: 0,
  lastTick: 0,
  lastInput: Date.now(),
  battery: null,
  nextMessageAt: 0,
  nextFxAt: 0,
};

const settings = Object.assign(
  {
    minutes: 0, batteryGuard: false, batteryPct: 20, chime: true, autoAmbient: false,
    face: 'digital', hour12: localeUses12h, font: 'thin', theme: 'ember', brightness: 70,
    showSeconds: false, showDate: true,
    funMessages: true, interludeEvery: 5, gifs: [],
  },
  store.get(SETTINGS_KEY, {}),
);
const saveSettings = () => store.set(SETTINGS_KEY, settings);

const hasWakeLock = 'wakeLock' in navigator;
const canFullscreen = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
// Any display mode other than "browser" means we are running as the installed app.
const appModeQuery = matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
const isStandalone = () => appModeQuery.matches || navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function acquireLock() {
  if (!hasWakeLock || document.visibilityState !== 'visible') return false;
  try {
    state.sentinel = await navigator.wakeLock.request('screen');
    state.sentinel.addEventListener('release', () => { state.sentinel = null; });
    return true;
  } catch (err) {
    toast(`Couldn't keep the screen awake: ${err.message}`);
    return false;
  }
}

async function releaseLock() {
  const s = state.sentinel;
  state.sentinel = null;
  if (s) await s.release().catch(() => {});
}

// The browser drops the lock whenever the tab is hidden; take it back on return.
document.addEventListener('visibilitychange', () => {
  if (state.active && document.visibilityState === 'visible' && !state.sentinel) acquireLock();
});

function resolveEndAt() {
  const until = $('until').value;
  if (until) {
    const [h, m] = until.split(':').map(Number);
    const end = new Date();
    end.setHours(h, m, 0, 0);
    if (end <= new Date()) end.setDate(end.getDate() + 1);
    return end.getTime();
  }
  const custom = parseInt($('custom').value, 10);
  const minutes = custom > 0 ? custom : settings.minutes;
  return minutes > 0 ? Date.now() + minutes * 60_000 : null;
}

function resetTimer() {
  state.startedAt = Date.now();
  state.endAt = resolveEndAt();
  state.totalMs = state.endAt ? state.endAt - state.startedAt : 0;
}

async function start() {
  if (state.active) return;
  if (!hasWakeLock) {
    toast('This browser does not support the Screen Wake Lock API.');
    return;
  }
  if (!(await acquireLock())) return;
  state.active = true;
  state.lastTick = Date.now();
  resetTimer();
  scheduleFx();
  showMessage();
  render();
  toast(state.endAt ? `Awake until ${fmtClock(state.endAt)}` : 'Staying awake until you stop it');
}

async function stop(reason) {
  if (!state.active) return;
  recordStats();
  state.active = false;
  state.endAt = null;
  await releaseLock();
  setQuote('');
  render();
  if (reason) toast(reason);
}

const toggle = () => (state.active ? stop('Screen can sleep again') : start());

function tick() {
  const now = Date.now();
  if (state.active) {
    recordStats();
    if (state.endAt && now >= state.endAt) {
      if (settings.chime) chime();
      stop('Time is up. Screen can sleep again');
    }
  }
  if (state.active && settings.funMessages && now >= state.nextMessageAt) showMessage();
  if (state.active && settings.interludeEvery && now >= state.nextFxAt) {
    playFx();
    scheduleFx();
  }
  if (settings.autoAmbient && state.active && $('ambient').hidden && now - state.lastInput > IDLE_TO_AMBIENT_MS) {
    openAmbient();
  }
  render();
}

function render() {
  const btn = $('mugBtn');
  btn.classList.toggle('active', state.active);
  btn.setAttribute('aria-pressed', String(state.active));

  let frac = 1;
  let countdown = ' ';
  if (state.active && state.endAt) {
    const left = Math.max(0, state.endAt - Date.now());
    frac = state.totalMs ? left / state.totalMs : 0;
    countdown = fmtDuration(left);
  } else if (state.active) {
    countdown = `${fmtDuration(Date.now() - state.startedAt)} awake`;
  }
  const offset = (1 - frac) * 100; // cup interior is 100 units tall
  $('liquid').style.transform = `translateY(${offset}px)`;
  $('wave').style.transform = `translateY(${offset}px)`;

  $('statusLabel').textContent = state.active
    ? (state.sentinel ? 'Screen is staying awake' : 'Paused while tab is hidden')
    : 'Tap to stay awake';
  $('countdown').textContent = countdown;
  document.title = state.active && state.endAt ? `${fmtDuration(state.endAt - Date.now())} · Wakey` : (state.active ? 'Awake · Wakey' : 'Wakey');

  for (const b of $('presets').children) {
    b.setAttribute('aria-checked', String(Number(b.dataset.min) === settings.minutes && !$('custom').value && !$('until').value));
  }
  renderClocks();
  renderStats();
}

function clockOpts() {
  return { face: settings.face, hour12: settings.hour12, seconds: settings.showSeconds };
}

function renderClocks() {
  const now = new Date();
  const date = settings.showDate ? WakeyClock.formatDate(now) : '';
  const preview = $('preview');
  WakeyClock.render(preview.querySelector('.clock-host'), now, clockOpts());
  preview.querySelector('.amb-date').textContent = date;
  if (!$('ambient').hidden) {
    WakeyClock.render($('ambClock'), now, clockOpts());
    $('ambDate').textContent = date;
    $('ambSub').textContent = !state.active
      ? 'Not keeping awake. Press Space to start'
      : state.endAt ? `Awake for ${fmtDuration(state.endAt - Date.now())} more` : '';
  }
}

function applyClockLook() {
  for (const el of [$('preview'), $('ambient')]) {
    el.dataset.theme = settings.theme;
    el.dataset.font = settings.font;
    el.style.setProperty('--amb-dim', String(settings.brightness / 100));
  }
}

function fmtDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
const fmtClock = (t) => WakeyClock.formatTime(new Date(t), settings.hour12);
const fmtMinutes = (ms) => {
  const m = Math.round(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

function setQuote(text) {
  for (const el of [$('quote'), $('ambQuote')]) {
    if (el.textContent === text) continue;
    el.classList.add('fade');
    setTimeout(() => { el.textContent = text; el.classList.remove('fade'); }, 600);
  }
}

function showMessage() {
  state.nextMessageAt = Date.now() + MESSAGE_EVERY_MS;
  if (!settings.funMessages) { setQuote(''); return; }
  setQuote(WakeyFun.pickMessage({
    elapsed: state.active ? fmtMinutes(Date.now() - state.startedAt).replace(/^0m$/, 'under a minute') : '',
    left: state.endAt ? fmtMinutes(state.endAt - Date.now()) : '',
    time: fmtClock(Date.now()),
  }));
}

function scheduleFx() {
  state.nextFxAt = Date.now() + settings.interludeEvery * 60_000;
}

function playFx(name) {
  const played = WakeyFun.play($('stage'), { gifs: settings.gifs, name });
  if (!played && name !== undefined) toast('Animations are off because your device asks for reduced motion.');
}

const dayKey = (d = new Date()) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD

function recordStats() {
  const now = Date.now();
  const delta = now - state.lastTick;
  state.lastTick = now;
  if (delta <= 0 || delta > 5 * 60_000) return; // ignore gaps (e.g. device was suspended)
  const stats = store.get(STATS_KEY, {});
  stats[dayKey()] = (stats[dayKey()] || 0) + delta;
  for (const k of Object.keys(stats)) if (k < dayKey(new Date(now - 30 * 864e5))) delete stats[k];
  store.set(STATS_KEY, stats);
}

function renderStats() {
  const stats = store.get(STATS_KEY, {});
  const days = [...Array(7)].map((_, i) => {
    const d = new Date(Date.now() - (6 - i) * 864e5);
    return { label: d.toLocaleDateString([], { weekday: 'narrow' }), ms: stats[dayKey(d)] || 0 };
  });
  const max = Math.max(...days.map((d) => d.ms), 60_000);
  $('bars').innerHTML = days
    .map((d, i) => `<div class="bar${i === 6 ? ' today' : ''}" title="${fmtMinutes(d.ms)}"><i style="height:${(d.ms / max) * 100}%"></i>${d.label}</div>`)
    .join('');
  $('todayTotal').textContent = fmtMinutes(days[6].ms);
  $('weekTotal').textContent = fmtMinutes(days.reduce((a, d) => a + d.ms, 0));
}

async function initBattery() {
  if (!navigator.getBattery) {
    $('batteryInfo').textContent = 'Battery guard needs a browser with the Battery Status API (Chrome, Edge, Android).';
    return;
  }
  state.battery = await navigator.getBattery();
  const check = () => {
    const b = state.battery;
    const pct = Math.round(b.level * 100);
    $('batteryInfo').textContent = `Battery ${pct}%${b.charging ? ' · charging' : ''}`;
    if (state.active && settings.batteryGuard && !b.charging && pct <= settings.batteryPct) {
      stop(`Battery at ${pct}%. Letting the screen sleep to save power`);
    }
  };
  state.battery.addEventListener('levelchange', check);
  state.battery.addEventListener('chargingchange', check);
  check();
}

function toggleFullscreen() {
  if (!canFullscreen) {
    toast(isIOS ? 'On iPhone, add Wakey to your Home Screen to get full screen.' : 'Fullscreen is not available here.');
    return;
  }
  const el = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
  } else {
    (el.requestFullscreen || el.webkitRequestFullscreen).call(el)?.catch?.(() => {});
  }
}

let driftTimer = null;
let controlsTimer = null;

function openAmbient() {
  const starting = state.active ? Promise.resolve() : start(); // a nightstand clock is pointless if the screen sleeps
  $('ambient').hidden = false;
  renderClocks();
  $('ambQuote').textContent = $('quote').textContent;
  drift();
  clearInterval(driftTimer);
  driftTimer = setInterval(drift, 60_000); // move content every minute to avoid burn-in
  return starting;
}

function closeAmbient() {
  if ($('ambient').hidden) return;
  $('ambient').hidden = true;
  $('ambient').classList.remove('controls-visible');
  clearInterval(driftTimer);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

function drift() {
  const el = $('ambientInner');
  const maxX = Math.max(0, window.innerWidth - el.offsetWidth);
  const maxY = Math.max(0, window.innerHeight - el.offsetHeight);
  el.style.left = `${Math.random() * maxX}px`;
  el.style.top = `${Math.random() * maxY}px`;
}

function showControls() {
  $('ambient').classList.add('controls-visible');
  clearTimeout(controlsTimer);
  controlsTimer = setTimeout(() => $('ambient').classList.remove('controls-visible'), CONTROLS_VISIBLE_MS);
}

function cycle(list, current) {
  return list[(list.indexOf(current) + 1) % list.length];
}

function changeSetting(key, value, note) {
  settings[key] = value;
  saveSettings();
  syncControls();
  applyClockLook();
  renderClocks();
  if (!$('ambient').hidden) setTimeout(drift, 50); // size may have changed
  if (note) toast(note);
}

const ACTIONS = {
  fullscreen: toggleFullscreen,
  face: () => changeSetting('face', cycle(WakeyClock.faces, settings.face)),
  hour12: () => changeSetting('hour12', !settings.hour12, settings.hour12 ? '24-hour clock' : '12-hour clock'),
  theme: () => changeSetting('theme', cycle(THEMES, settings.theme)),
  message: () => {
    // Asking for a message explicitly works even when automatic messages are off.
    const was = settings.funMessages;
    settings.funMessages = true;
    showMessage();
    settings.funMessages = was;
  },
  fx: () => playFx(null),
  close: closeAmbient,
};

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [523.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = ctx.currentTime + i * 0.25;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.2, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.3);
    });
  } catch { /* audio unavailable */ }
}

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function syncControls() {
  for (const group of document.querySelectorAll('[data-setting]')) {
    const current = String(settings[group.dataset.setting]);
    for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.value === current));
  }
  $('batteryGuard').checked = settings.batteryGuard;
  $('batteryPct').value = settings.batteryPct;
  $('chime').checked = settings.chime;
  $('autoAmbient').checked = settings.autoAmbient;
  $('showSeconds').checked = settings.showSeconds;
  $('showDate').checked = settings.showDate;
  $('brightness').value = settings.brightness;
  $('funMessages').checked = settings.funMessages;
  $('interludeEvery').value = String(settings.interludeEvery);
  if (document.activeElement !== $('gifUrls')) $('gifUrls').value = settings.gifs.join('\n');
}

function readControls() {
  settings.batteryGuard = $('batteryGuard').checked;
  settings.batteryPct = Math.min(95, Math.max(5, parseInt($('batteryPct').value, 10) || 20));
  settings.chime = $('chime').checked;
  settings.autoAmbient = $('autoAmbient').checked;
  settings.showSeconds = $('showSeconds').checked;
  settings.showDate = $('showDate').checked;
  settings.brightness = Number($('brightness').value);
  settings.funMessages = $('funMessages').checked;
  settings.interludeEvery = Number($('interludeEvery').value);
  saveSettings();
  applyClockLook();
  renderClocks();
  state.battery?.dispatchEvent(new Event('levelchange'));
}

function readGifs() {
  const lines = $('gifUrls').value.split('\n').map((l) => l.trim()).filter(Boolean);
  const valid = lines.filter((l) => { try { return new URL(l).protocol === 'https:'; } catch { return false; } });
  settings.gifs = valid;
  saveSettings();
  if (valid.length < lines.length) toast('Some lines were skipped. Only https:// links work.');
  else if (valid.length) toast(`${valid.length} GIF${valid.length > 1 ? 's' : ''} added to the animations`);
}

function shareUrl() {
  const url = new URL(location.href);
  url.search = '';
  const p = url.searchParams;
  if ($('until').value) p.set('until', $('until').value);
  else if ($('custom').value) p.set('for', $('custom').value);
  else if (settings.minutes) p.set('for', settings.minutes);
  p.set('face', settings.face);
  p.set('h', settings.hour12 ? '12' : '24');
  p.set('theme', settings.theme);
  if (settings.autoAmbient) p.set('ambient', '1');
  p.set('start', '1');
  return url.toString();
}

function applyUrlParams() {
  const p = new URLSearchParams(location.search);
  if (p.has('for')) $('custom').value = p.get('for');
  if (p.has('until')) $('until').value = p.get('until');
  if (p.get('ambient') === '1') settings.autoAmbient = true;
  if (WakeyClock.faces.includes(p.get('face'))) settings.face = p.get('face');
  if (p.get('h') === '12' || p.get('h') === '24') settings.hour12 = p.get('h') === '12';
  if (THEMES.includes(p.get('theme'))) settings.theme = p.get('theme');
  return { autostart: p.get('start') === '1', openClock: p.get('clock') === '1' };
}

let installPrompt = null;
let alreadyInstalled = false;

const refreshInstallBtn = () => {
  $('installBtn').hidden = !installPrompt || alreadyInstalled || isStandalone();
};

// Chromium can report that this PWA is installed even when we are in a browser tab,
// via the "webapp" entry in the manifest's related_applications.
async function detectInstalled() {
  if (!navigator.getInstalledRelatedApps) return;
  try {
    const apps = await navigator.getInstalledRelatedApps();
    alreadyInstalled = apps.some((a) => a.platform === 'webapp');
  } catch { /* unsupported or blocked: fall back to beforeinstallprompt alone */ }
  refreshInstallBtn();
}

function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    refreshInstallBtn();
  });
  appModeQuery.addEventListener?.('change', refreshInstallBtn);
  detectInstalled();
  $('installBtn').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    refreshInstallBtn();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    alreadyInstalled = true;
    refreshInstallBtn();
    toast('Wakey is installed. Find it on your home screen or in your apps.');
  });
  if (isIOS && !isStandalone() && !store.get(IOS_HINT_KEY, false)) {
    $('iosHint').hidden = false;
    store.set(IOS_HINT_KEY, true);
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

function init() {
  const { autostart, openClock } = applyUrlParams();
  saveSettings();

  const pill = $('support');
  pill.hidden = false;
  pill.textContent = hasWakeLock ? 'Wake Lock ready' : 'Wake Lock unsupported';
  pill.classList.toggle('bad', !hasWakeLock);
  if (!canFullscreen) {
    $('fullscreenBtn').hidden = true;
    document.querySelector('[data-act="fullscreen"]').hidden = true;
  }

  $('mugBtn').addEventListener('click', toggle);
  $('presets').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    settings.minutes = Number(b.dataset.min);
    $('custom').value = '';
    $('until').value = '';
    saveSettings();
    if (state.active) resetTimer();
    render();
  });
  $('custom').addEventListener('input', () => { $('until').value = ''; render(); });
  $('until').addEventListener('input', () => { $('custom').value = ''; render(); });

  for (const group of document.querySelectorAll('[data-setting]')) {
    group.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const raw = b.dataset.value;
      changeSetting(group.dataset.setting, raw === 'true' ? true : raw === 'false' ? false : raw);
    });
  }
  for (const id of ['batteryGuard', 'batteryPct', 'chime', 'autoAmbient', 'showSeconds', 'showDate', 'funMessages', 'interludeEvery']) {
    $(id).addEventListener('change', readControls);
  }
  $('brightness').addEventListener('input', readControls);
  $('interludeEvery').addEventListener('change', scheduleFx);
  $('funMessages').addEventListener('change', () => state.active && showMessage());
  $('gifUrls').addEventListener('change', readGifs);
  $('playFx').addEventListener('click', () => playFx(null));
  $('nextMsg').addEventListener('click', ACTIONS.message);

  $('fullscreenBtn').addEventListener('click', toggleFullscreen);
  $('ambientBtn').addEventListener('click', () => {
    if (canFullscreen && !document.fullscreenElement) toggleFullscreen();
    openAmbient();
  });
  $('ambient').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) { ACTIONS[act](); if (act !== 'close') showControls(); return; }
    showControls();
  });
  $('ambient').addEventListener('dblclick', (e) => { if (!e.target.closest('[data-act]')) closeAmbient(); });
  $('ambient').addEventListener('mousemove', () => { if (!$('ambient').classList.contains('controls-visible')) showControls(); });

  $('shareBtn').addEventListener('click', async () => {
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); toast('Link copied. Bookmark it or add it to your home screen'); }
    catch { prompt('Copy this link:', url); }
  });

  for (const ev of ['pointerdown', 'keydown', 'mousemove', 'touchstart']) {
    window.addEventListener(ev, () => { state.lastInput = Date.now(); }, { passive: true });
  }
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof Element && e.target.matches('input, textarea, select')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); toggle(); }
    else if (key === 'a') ($('ambient').hidden ? openAmbient() : closeAmbient());
    else if (key === 'f') toggleFullscreen();
    else if (key === 'c') ACTIONS.face();
    else if (key === 't') ACTIONS.hour12();
    else if (key === 'm') ACTIONS.message();
    else if (key === 'p') ACTIONS.fx();
    else if (key === 'escape') closeAmbient();
  });
  window.addEventListener('resize', () => { if (!$('ambient').hidden) drift(); });

  syncControls();
  applyClockLook();
  initBattery();
  initInstall();
  render();
  setInterval(tick, 1000);

  // Some browsers require a user gesture before granting the lock.
  if (autostart || openClock) {
    (openClock ? openAmbient() : start()).then(() => {
      if (!state.active && hasWakeLock) toast('Tap the mug to start');
    });
  }
}

init();
