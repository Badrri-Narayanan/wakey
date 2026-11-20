'use strict';

// Funny messages and short animated "interludes" that play while the screen is kept awake.
const WakeyFun = (() => {
  // {elapsed}, {left} and {time} are filled in at display time.
  const MESSAGES = [
    'Sleep is for the weak. And for screens. But not this one.',
    'This screen has had four espressos and regrets nothing.',
    'Blink twice if you need a nap. The screen can’t.',
    'Powered by spite and the Wake Lock API.',
    'Your screen called. It says it’s not tired.',
    'Screensaver? Never heard of her.',
    'Plot twist: you’re the one who needs sleep.',
    'Hydrate. The screen can’t, but you can.',
    'Still here. Still glowing. Still judging your posture.',
    '{elapsed} awake and counting. The pixels are holding up fine.',
    'Insomnia, but make it a feature.',
    'Do not disturb. The screen is concentrating.',
    'Every pixel is reporting for duty.',
    'The screen considered sleeping. Then it remembered you.',
    'Fun fact: you’ve been staring at a coffee mug for {elapsed}.',
    'Dimming is not sleeping. Look it up.',
    'Sit up straight. The screen sees everything.',
    'Brought to you by caffeine and questionable life choices.',
    'Your battery: concerned. Your screen: thriving.',
    'Zero naps were taken in the making of this session.',
    'Bedtime is a social construct. (It isn’t. Go to bed eventually.)',
    'Achievement unlocked: Professional Staring Contest.',
    'If the screen goes dark now, it was a power cut. Not us.',
    'The screen asked for a pillow. Request denied.',
    'Fully caffeinated. Partially sentient.',
  ];
  const TIMED = [
    'Only {left} to go. The screen is already planning its nap.',
    '{left} left. Pace yourself, screen.',
    'Countdown to sweet, sweet sleep mode: {left}.',
  ];
  const LATE_NIGHT = [
    'It’s {time}. Even the owls are asking questions.',
    '{time}? Bold. Very bold.',
    'The moon called. It wants its shift back.',
    'Nothing good happens after 2 AM. Except this clock.',
  ];
  const MORNING = [
    'Good morning! The screen never went to bed, so technically it’s still last night.',
    'Morning! Coffee for you, wake lock for the screen.',
  ];

  let lastIndex = -1;

  function pickMessage(ctx) {
    const hour = new Date().getHours();
    let pool = MESSAGES;
    const roll = Math.random();
    if (hour < 5 && roll < 0.5) pool = LATE_NIGHT;
    else if (hour >= 5 && hour < 9 && roll < 0.3) pool = MORNING;
    else if (ctx.left && roll < 0.25) pool = TIMED;
    let i;
    do { i = Math.floor(Math.random() * pool.length); } while (pool === MESSAGES && i === lastIndex && pool.length > 1);
    if (pool === MESSAGES) lastIndex = i;
    return pool[i]
      .replaceAll('{elapsed}', ctx.elapsed || 'a while')
      .replaceAll('{left}', ctx.left || 'a bit')
      .replaceAll('{time}', ctx.time || 'late');
  }

  // Each interlude adds markup to the stage and gets removed after `ms`.
  const INTERLUDES = {
    sheep: {
      ms: 7000,
      caption: 'Counting sheep… for you, not the screen.',
      html: '<div class="fx-fence"></div>' +
        [0, 1, 2].map((i) => `<span class="fx-emoji fx-sheep" style="animation-delay:${i * 1.4}s">\u{1F411}</span>`).join(''),
    },
    rocket: {
      ms: 5000,
      caption: 'Emergency coffee delivery. Screen refuelled.',
      html: '<span class="fx-emoji fx-rocket">☕<i>\u{1F4A8}</i></span>',
    },
    snail: {
      ms: 9000,
      caption: 'Screen sleep is on its way… very… slowly.',
      html: '<span class="fx-emoji fx-snail">\u{1F40C}</span>',
    },
    owl: {
      ms: 6000,
      caption: 'Night shift reporting for duty.',
      html: '<span class="fx-emoji fx-owl">\u{1F989}</span>',
    },
    zzz: {
      ms: 6000,
      caption: 'Zzz intercepted. Nice try, sleep mode.',
      html: [0, 1, 2, 3, 4].map((i) =>
        `<span class="fx-emoji fx-zzz" style="left:${15 + i * 17}%;animation-delay:${i * 0.5}s">\u{1F4A4}</span>`).join(''),
    },
    cat: {
      ms: 8000,
      caption: 'Cat on keyboard. Inactivity is now impossible.',
      html: '<span class="fx-emoji fx-cat">\u{1F408}<b>asdfjkl;;;;</b></span>',
    },
    stars: {
      ms: 5000,
      caption: 'Make a wish. (Wish granted: screen stays on.)',
      html: [0, 1, 2].map((i) =>
        `<span class="fx-star" style="top:${10 + i * 12}%;animation-delay:${i * 0.9}s"></span>`).join(''),
    },
  };

  let current = null;

  function play(stage, { gifs = [], name } = {}) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    stop(stage);
    const names = Object.keys(INTERLUDES);
    // When the user supplied GIFs, mix them in roughly one time in three.
    const useGif = !name && gifs.length && Math.random() < 0.35;
    let html; let caption; let ms;
    if (useGif) {
      const img = document.createElement('img');
      img.className = 'fx-gif';
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.src = gifs[Math.floor(Math.random() * gifs.length)];
      html = img.outerHTML;
      caption = '';
      ms = 7000;
    } else {
      const fx = INTERLUDES[name] || INTERLUDES[names[Math.floor(Math.random() * names.length)]];
      ({ html, caption, ms } = fx);
    }
    const wrap = document.createElement('div');
    wrap.className = 'fx';
    wrap.innerHTML = html + (caption ? `<p class="fx-caption">${caption}</p>` : '');
    stage.appendChild(wrap);
    wrap.querySelector('.fx-gif')?.addEventListener('error', () => wrap.remove()); // dead link: skip quietly
    current = setTimeout(() => wrap.remove(), ms);
    return wrap;
  }

  function stop(stage) {
    clearTimeout(current);
    stage.replaceChildren();
  }

  return { pickMessage, play, stop, interludes: Object.keys(INTERLUDES) };
})();
