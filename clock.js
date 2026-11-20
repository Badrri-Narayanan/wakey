'use strict';

// Clock faces for the ambient screen and the settings preview.
// WakeyClock.render(container, date, opts) draws or updates a face in place.
// opts: { face: 'digital' | 'analog' | 'words', hour12, seconds, date }
const WakeyClock = (() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const pad = (n) => String(n).padStart(2, '0');

  function timeParts(d, hour12) {
    const h24 = d.getHours();
    const h = hour12 ? h24 % 12 || 12 : h24;
    return {
      h: hour12 ? String(h) : pad(h),
      m: pad(d.getMinutes()),
      s: pad(d.getSeconds()),
      ampm: hour12 ? (h24 < 12 ? 'AM' : 'PM') : '',
    };
  }

  function formatTime(d, hour12, withSeconds = false) {
    const p = timeParts(d, hour12);
    return `${p.h}:${p.m}${withSeconds ? `:${p.s}` : ''}${p.ampm ? ` ${p.ampm}` : ''}`;
  }

  function buildDigital(el) {
    el.innerHTML = '<div class="clock-digital"><span class="cd-hm"></span><span class="cd-s"></span><span class="cd-ampm"></span></div>';
  }
  function updateDigital(el, d, o) {
    const p = timeParts(d, o.hour12);
    el.querySelector('.cd-hm').textContent = `${p.h}:${p.m}`;
    el.querySelector('.cd-s').textContent = o.seconds ? `:${p.s}` : '';
    el.querySelector('.cd-ampm').textContent = p.ampm;
  }

  function buildAnalog(el) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '-100 -100 200 200');
    svg.setAttribute('class', 'clock-analog');
    let ticks = '';
    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      ticks += `<line class="${major ? 'tick-major' : 'tick-minor'}" x1="0" y1="${major ? -82 : -86}" x2="0" y2="-92" transform="rotate(${i * 6})"/>`;
    }
    svg.innerHTML = `
      <circle class="face-ring" r="96"/>
      ${ticks}
      <text class="ampm" y="38" text-anchor="middle"></text>
      <line class="hand-h" x1="0" y1="10" x2="0" y2="-48"/>
      <line class="hand-m" x1="0" y1="14" x2="0" y2="-74"/>
      <line class="hand-s" x1="0" y1="18" x2="0" y2="-84"/>
      <circle class="hub" r="4"/>`;
    el.replaceChildren(svg);
  }
  function updateAnalog(el, d, o) {
    const s = d.getSeconds() + d.getMilliseconds() / 1000;
    const m = d.getMinutes() + s / 60;
    const h = (d.getHours() % 12) + m / 60;
    el.querySelector('.hand-h').setAttribute('transform', `rotate(${h * 30})`);
    el.querySelector('.hand-m').setAttribute('transform', `rotate(${m * 6})`);
    const sec = el.querySelector('.hand-s');
    sec.setAttribute('transform', `rotate(${Math.floor(s) * 6})`);
    sec.style.display = o.seconds ? '' : 'none';
    el.querySelector('.ampm').textContent = o.hour12 ? timeParts(d, true).ampm : '';
  }

  // ----- Words ("it's nearly quarter past three") -----
  const NUMBERS = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
  const STEPS = ["o'clock", 'five past', 'ten past', 'quarter past', 'twenty past', 'twenty-five past',
    'half past', 'twenty-five to', 'twenty to', 'quarter to', 'ten to', 'five to'];

  function timeInWords(d) {
    const total = d.getHours() * 60 + d.getMinutes();
    const rounded = Math.round(total / 5) * 5;
    const diff = total - rounded;
    const step = (rounded % 60) / 5;
    let hour = Math.floor(rounded / 60) % 24;
    if (step > 6) hour = (hour + 1) % 24;
    const name = NUMBERS[hour % 12];
    const core = step === 0 ? `${name} o'clock` : `${STEPS[step]} ${name}`;
    const prefix = diff < 0 ? 'nearly ' : diff > 0 ? 'just after ' : '';
    const period = hour < 5 ? 'at night' : hour < 12 ? 'in the morning' : hour < 17 ? 'in the afternoon' : hour < 21 ? 'in the evening' : 'at night';
    const special = step === 0 && hour === 0 ? 'midnight' : step === 0 && hour === 12 ? 'noon' : null;
    return { main: `It's ${prefix}${special ?? core}`, sub: special ? '' : period };
  }

  function buildWords(el) {
    el.innerHTML = '<div class="clock-words"><span class="cw-main"></span><span class="cw-sub"></span></div>';
  }
  function updateWords(el, d) {
    const w = timeInWords(d);
    el.querySelector('.cw-main').textContent = w.main;
    el.querySelector('.cw-sub').textContent = w.sub;
  }

  const FACES = {
    digital: [buildDigital, updateDigital],
    analog: [buildAnalog, updateAnalog],
    words: [buildWords, updateWords],
  };

  function render(el, d, o) {
    const [build, update] = FACES[o.face] || FACES.digital;
    if (el.dataset.face !== o.face) {
      build(el);
      el.dataset.face = o.face;
    }
    update(el, d, o);
  }

  function formatDate(d) {
    return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  }

  return { render, formatTime, formatDate, timeInWords, faces: Object.keys(FACES) };
})();
