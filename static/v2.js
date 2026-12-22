// Новый вид сайта (кука look=v2, стили — v2.css): живой фон-картинка страницы, приветствие по времени, веер «Читаю сейчас».
(() => {
  const H = document.documentElement, PG = H.dataset.pg || 'lib';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- приветствие по времени суток (на сервере часовой пояс другой — считаем в браузере)
  const g = document.querySelector('[data-greet]');
  if (g) { const h = new Date().getHours(); g.textContent = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'; }

  // ---- веер «Читаю сейчас»: нажатая обложка выходит вперёд, рядом — её название и кнопки
  document.querySelectorAll('[data-fan]').forEach(card => {
    const btns = [...card.querySelectorAll('.fan2 button')], infos = [...card.querySelectorAll('.ni')], num = card.querySelector('[data-fan-n]');
    const show = k => {
      btns.forEach((b, i) => { b.style.setProperty('--i', (i - k + btns.length) % btns.length); b.classList.toggle('on', i === k); });
      infos.forEach((x, i) => x.classList.toggle('on', i === k));
      if (num) num.textContent = k + 1;
    };
    btns.forEach((b, i) => b.addEventListener('click', () => show(i)));
    show(0);
  });

  // ---- названия книг и серий — как в старом виде: страница книги / серии — Unbounded пустым контуром, карточки —
  // полупрозрачная заливка с контуром (v2.css). Цвет --tc выбирает tint.js
  const {tint, bid} = window.bookTint;
  const ttl = document.querySelector('.book-page .bp-title h1, .series-head h1');
  if (ttl) tint(ttl, +location.pathname.split('/')[2] || 0, document.querySelector('.bp-cover img, .series-books .mini img'));
  document.querySelectorAll('.book-card').forEach(card => {
    const t = card.querySelector('.ttl'), id = +((card.querySelector('a[href^="/book/"]')?.getAttribute('href') || '').split('/')[2]) || 0;
    if (t) tint(t, id, card.querySelector('.cover img'), true);
  });
  // главная: «Читаю сейчас» (обложки — в веере, по порядку), «Серии в процессе», «Следующие на полке»
  const fanImgs = [...document.querySelectorAll('.fan2 button')];
  document.querySelectorAll('.ni').forEach((ni, i) => {
    const a = ni.querySelector('h3 a');
    if (a) tint(ni.querySelector('h3'), bid(a), fanImgs[i]?.querySelector('img'));
  });
  document.querySelectorAll('.sring').forEach(s => tint(s.querySelector('b'), bid(s), s.querySelector('img'), true));
  document.querySelectorAll('.nextq li').forEach(li => tint(li, bid(li.querySelector('a')), li.querySelector('img'), true, ['--tc', '--kp']));
  document.querySelectorAll('.s-card').forEach(card => {
    const t = card.querySelector(':scope>b'), id = +(card.getAttribute('href') || '').split('/')[2] || 0;
    if (t) tint(t, id, card.querySelector('.s-covers img'), true);
  });

  // ---- фон: картинка страницы на весь экран (без растягивания сверх «покрыть экран»), едва дышит и сдвигается за мышью
  // и при прокрутке; поверх на canvas — вспышки звёзд, золотые искорки, дымка внизу. Главная — картинка справа сверху (hero)
  const img = document.getElementById('v2img'), cv = document.getElementById('v2sky');
  if (!img || !cv) return;
  const c = cv.getContext('2d');
  const OPT = {home: {mist: false, gx: [.3, .75], hero: true, w: .9, shift: .2, lift: .2}, lib: {gx: [0, 1]}, book: {gx: [0, 1]}, stats: {gx: [0, .75]}}[PG] || {gx: [0, 1]};
  const mist0 = OPT.mist !== false;
  let W = 0, Hh = 0, D = 1, glints = [], motes = [], mist = [], spr = null, mx = 0, my = 0, tmx = 0, tmy = 0, box = null;
  const rnd = (a, b) => a + Math.random() * (b - a);
  function sprite() {   // дымка — мягкое сиреневое облачко
    const o = document.createElement('canvas'); o.width = 700 * D; o.height = 220 * D; const x = o.getContext('2d');
    for (let i = 0; i < 24; i++) {
      const px = rnd(.1, .9) * o.width, py = rnd(.4, .75) * o.height, r = rnd(.15, .32) * o.height;
      const gr = x.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, 'rgba(236,200,240,.32)'); gr.addColorStop(1, 'rgba(236,200,240,0)');
      x.fillStyle = gr; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
    }
    return o;
  }
  function build() {
    D = Math.min(devicePixelRatio || 1, 1.6);
    W = cv.width = Math.round(innerWidth * D); Hh = cv.height = Math.round(innerHeight * D);
    spr = sprite();
    const few = innerWidth < 700;   // на телефоне — меньше частиц
    glints = Array.from({length: few ? 14 : 38}, () => ({x: rnd(OPT.gx[0], OPT.gx[1]), y: rnd(0, .55), r: rnd(2.5, 6), ph: rnd(0, 6), sp: rnd(.25, .65)}));
    motes = Array.from({length: few ? 16 : 46}, () => ({x: rnd(0, W), y: rnd(0, Hh), r: rnd(.7, 1.9) * D, sp: rnd(5, 14) * D, ph: rnd(0, 6), dr: rnd(-6, 6) * D}));
    mist = !mist0 ? [] : Array.from({length: 6}, (_, i) => ({x: rnd(0, W), y: Hh * rnd(.68, .96), sp: rnd(4, 10) * D * (i % 2 ? 1 : -1), a: rnd(.35, .7), sc: rnd(1, 1.8)}));
  }
  // Размер — «покрыть экран», верх картинки прижат к верху; сдвиги ограничены запасом, край картинки не показывается
  function layout() {
    const iw = img.naturalWidth, ih = img.naturalHeight; if (!iw) return;
    const vw = innerWidth, vh = innerHeight;
    if (OPT.hero && vw > 900) {   // главная: картинка справа сверху, левый край и низ растворяются (маска в v2.css)
      const w = Math.max(vw * OPT.w, 760), h = w * ih / iw;
      box = {w, h, left: vw - w + OPT.shift * w, top: -OPT.lift * h, roomX: 12, roomY: 1e4, hero: true};
    } else {
      const s = Math.max(vw / iw, vh / ih) * 1.025, w = iw * s, h = ih * s;
      box = {w, h, left: (vw - w) / 2, top: 0, roomX: (w - vw) / 2, roomY: h - vh};
    }
    img.classList.toggle('hero', !!box.hero);
    img.style.width = box.w + 'px'; img.style.height = box.h + 'px';
  }
  function place() {
    if (!box) layout(); if (!box) return;
    const dx = Math.max(-box.roomX, Math.min(box.roomX, -mx * 10));
    const dy = box.hero ? -(scrollY * .25 + (my + 1) * 5) : -Math.max(0, Math.min(box.roomY, scrollY * .06 + (my + 1) * 5));
    img.style.transform = `translate3d(${(box.left + dx).toFixed(1)}px,${(box.top + dy).toFixed(1)}px,0)`;
  }
  function frame(now) {
    const t = now / 1000, dt = 1 / 60;
    mx += (tmx - mx) * .035; my += (tmy - my) * .035;
    place();
    c.clearRect(0, 0, W, Hh);
    for (const m of mist) {   // дымка плывёт внизу
      const w = spr.width * m.sc, h = spr.height * m.sc;
      m.x += m.sp * dt; if (m.x > W + w / 2) m.x = -w / 2; if (m.x < -w / 2) m.x = W + w / 2;
      c.globalAlpha = m.a; c.drawImage(spr, m.x - w / 2, m.y - h / 2, w, h);
    }
    c.globalAlpha = 1;
    for (const s of glints) {   // звезда иногда вспыхивает лучиками
      const a = Math.max(0, Math.sin(t * s.sp + s.ph)) ** 8; if (a < .02) continue;
      const x = s.x * W - mx * 4 * D, y = s.y * Hh - my * 3 * D, l = s.r * D * (1 + a);
      const gl = c.createRadialGradient(x, y, 0, x, y, l * 1.6); gl.addColorStop(0, `rgba(255,240,220,${.55 * a})`); gl.addColorStop(1, 'rgba(255,240,220,0)');
      c.fillStyle = gl; c.beginPath(); c.arc(x, y, l * 1.6, 0, 7); c.fill();
      c.strokeStyle = `rgba(255,245,230,${.9 * a})`; c.lineWidth = .8 * D;
      c.beginPath(); c.moveTo(x - l * 2.2, y); c.lineTo(x + l * 2.2, y); c.moveTo(x, y - l * 2.2); c.lineTo(x, y + l * 2.2); c.stroke();
    }
    for (const m of motes) {   // золотые искорки поднимаются
      m.y -= m.sp * dt; m.x += m.dr * dt; if (m.y < -10) { m.y = Hh + 10; m.x = rnd(0, W); }
      const a = .3 + .45 * Math.sin(t * 1.6 + m.ph) ** 2;
      c.fillStyle = `rgba(255,214,160,${a})`; c.shadowColor = 'rgba(255,200,140,.9)'; c.shadowBlur = 6 * D;
      c.beginPath(); c.arc(m.x + Math.sin(t * .8 + m.ph) * 6 * D, m.y, m.r, 0, 7); c.fill();
    }
    c.shadowBlur = 0;
    if (!document.hidden) requestAnimationFrame(frame);
  }
  const start = () => { build(); layout(); place(); if (!reduce) requestAnimationFrame(frame); };
  img.complete ? start() : img.addEventListener('load', start, {once: true});
  addEventListener('resize', () => { build(); layout(); place(); });
  addEventListener('scroll', () => { if (reduce) place(); }, {passive: true});
  addEventListener('pointermove', e => { tmx = e.clientX / innerWidth * 2 - 1; tmy = e.clientY / innerHeight * 2 - 1; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !reduce) requestAnimationFrame(frame); });
})();
