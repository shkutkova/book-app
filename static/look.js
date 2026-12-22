// Вид сайта (стили — look.css): фон от цвета обложки и прокрутки, цвет названий,
// веер «Читаю сейчас», очередь «Следующие» с перетаскиванием, привидение-помощник, глаза в названии сайта.
(() => {
  const d = document.documentElement;

  // у каждого названия свой пастельный цвет — по обложке, у книги он везде один (tint.js); для контура (look.css)
  const {tint, bid} = window.bookTint, all = s => document.querySelectorAll(s);
  const h1 = document.querySelector('.title-block h1');
  if (h1) tint(h1, +location.pathname.split('/')[2] || 0, document.querySelector('.bp-cover img, .series-books .mini img'));
  const fc = all('.fc');  // веер: названия идут в том же порядке, что обложки
  all('.st-b h3').forEach((t, i) => fc[i] && tint(t, +fc[i].dataset.id || 0, fc[i].querySelector('img')));
  all('.qc').forEach(q => tint(q.querySelector(':scope>b'), +q.dataset.id || 0, q.querySelector('img'), true));
  all('.book-card').forEach(c => { const t = c.querySelector('.ttl'); if (t) tint(t, bid(c.closest('a') || c.querySelector('a[href^="/book/"]')), c.querySelector('.cover img'), true); });
  all('.s-card.soft').forEach(c => { const t = c.querySelector(':scope>b'); if (t) tint(t, bid(c), c.querySelector('img'), true); });
  all('.book-link').forEach(a => tint(a, bid(a), a.closest('tr')?.querySelector('img'), true));

  // ---- прокрутка: --sc от 0 (верх) до 1 (низ) — по ней фон сдвигается и меняет оттенок
  const onScroll = () => d.style.setProperty('--sc', (scrollY / Math.max(1, d.scrollHeight - innerHeight)).toFixed(3));
  addEventListener('scroll', onScroll, {passive: true}); onScroll();

  // ---- фон: основа — лиловый и голубой, третье пятно — цвет обложки. Его считает сервер (/cover-tone):
  // браузеру чужую картинку читать нельзя. Цвет смягчаем — не кислотный и не тёмный; нет картинки или она серая — запасной тон
  const SOFT = ['#8f6cf0', '#4f97f0', '#1fb3cc', '#7fc24a', '#a3a35a', '#d98cc0'];  // лиловый, голубой, лазурный, салатовый, оливковый, пыльно-розовый
  const soften = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
    if (c < .1) return null;
    const h = ((mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4) * 60 + 360) % 360;
    const warm = h > 25 && h < 70;  // жёлто-оранжевые приглушаем сильнее, чтобы фон не желтел
    return `hsl(${Math.round(h)} ${warm ? 42 : 58}% ${warm ? 54 : 60}%)`;
  };
  const toneOf = async el => {
    const fb = SOFT[(+el.dataset.id || 0) % 6], url = el.dataset.cover;
    if (!url) return fb;
    try { const j = await (await fetch('/cover-tone?u=' + encodeURIComponent(url))).json(); return (j.rgb && soften(j.rgb)) || fb; }
    catch { return fb; }
  };
  const amb = c => d.style.setProperty('--amb', c);
  const seg = location.pathname.split('/')[1] || '';
  let base = SOFT[({books: 2, fanfics: 5, series: 4, stats: 3, add: 1, workshop: 2})[seg] ?? 0];  // у раздела свой тон
  amb(base);
  document.querySelectorAll('.fc, .qc').forEach(el => toneOf(el).then(c => {
    el.dataset.k = c; el.style.setProperty('--k', c);
    if (el.matches('.fc.act')) amb(base = c);
  }));
  document.querySelectorAll('.qc').forEach(c => {  // наведение на карточку очереди — фон временно её цвета
    c.addEventListener('mouseenter', () => { if (c.dataset.k) amb(c.dataset.k); });
    c.addEventListener('mouseleave', () => amb(base));
  });
  if (seg === 'book' || seg === 'series') {  // страница книги или серии — цвет первой обложки на ней
    const im = document.querySelector('.wrap img[src^="http"]');
    if (im) toneOf({dataset: {id: location.pathname.split('/')[2], cover: im.src}}).then(c => amb(base = c));
  }

  // ---- веер «Читаю сейчас»: нажатая обложка выходит вперёд, остальные раскладываются слева и справа от неё
  const fan = [...document.querySelectorAll('.fc')], texts = [...document.querySelectorAll('.st-b')];
  const pick = i => {
    let n = 0;
    fan.forEach((f, j) => {
      const on = j === i;
      f.classList.toggle('act', on); texts[j]?.classList.toggle('act', on);
      if (on) { f.style.removeProperty('--s'); f.style.removeProperty('--d'); return; }
      f.style.setProperty('--s', n % 2 ? 1 : -1); f.style.setProperty('--d', (n >> 1) + 1); n++;
    });
    if (fan[i].dataset.k) amb(base = fan[i].dataset.k);
  };
  fan.forEach((f, i) => f.addEventListener('click', () => f.classList.contains('act') ? (window.pageLoading?.(), location.assign(f.dataset.href)) : pick(i)));

  // ---- очередь «Следующие»: перетаскивание меняет порядок (номера пересчитываются сами), порядок сохраняется как у полки
  const q = document.querySelector('.q-row');
  if (q && window.Sortable) {
    let dragged = 0;
    q.addEventListener('click', e => { if (Date.now() - dragged < 400) e.preventDefault(); }, true);
    Sortable.create(q, {
      draggable: '.qc', forceFallback: true, fallbackTolerance: 4, delay: 220, delayOnTouchOnly: true, animation: 160, ghostClass: 'drag-ghost',
      onEnd: e => {
        dragged = Date.now();
        if (e.oldIndex === e.newIndex) return;
        const items = [...q.querySelectorAll('[data-key]')].map(x => x.dataset.key);
        fetch('/shelf/order', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({shelf: 'want', items})})
          .then(r => { if (!r.ok) throw r; window.bookAppChanged?.(); })
          .catch(() => alert('Не получилось сохранить порядок очереди. Обнови страницу и попробуй ещё раз.'));
      },
    });
  }

  // ---- привидение: по нажатию советует фанфик из «Хочу прочитать» — по оценкам, избранному и отмеченному в отзывах; лучшие первыми.
  // Подбор считает сервер (/advice), спрашиваем один раз на страницу и только по нажатию
  const ghost = document.getElementById('ghost'), bubble = document.getElementById('say'), box = document.getElementById('advice');
  if (ghost) {
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const btn = (cls, text, on) => { const b = mk('button', cls, text); b.type = 'button'; b.onclick = on; return b; };
    let items = null, n = 0;
    const hush = () => bubble.classList.add('off');
    const close = () => { box.hidden = true; ghost.setAttribute('aria-expanded', 'false'); };
    const note = text => box.replaceChildren(btn('gh-x', '×', close), mk('p', 'gh-note', text));
    const show = () => {
      const b = items[n % items.length];
      const cover = mk('a', 'gh-c'); cover.href = `/book/${b.id}`; cover.tabIndex = -1;
      if (b.c) { const im = mk('img'); im.src = b.c; im.alt = ''; cover.append(im); } else cover.append(mk('span', `img tone-${b.id % 6}`, b.t));
      const title = mk('a', 'gh-t', b.t), text = mk('div', 'gh-b'), row = mk('div', 'gh-r'), card = mk('div', 'gh-card');
      title.href = cover.href;
      text.append(title, mk('p', 'gh-a', [b.a, b.pages && `${b.pages} стр.`].filter(Boolean).join(', ')), mk('p', 'gh-w', b.why)); card.append(cover, text);
      if (items.length > 1) row.append(btn('main', 'Другой', () => { n++; show(); }));
      if (!b.added) row.append(btn('', 'В следующие', e => {   // та же отметка, что на странице книги; ответ — переход, он не нужен
        const t = e.currentTarget; window.busy?.(t, true);
        fetch(`/book/${b.id}/next`, {method: 'POST', body: new URLSearchParams({is_next: 'on'}), redirect: 'manual'})
          .then(r => { if (r.type !== 'opaqueredirect') throw r; b.added = true; window.bookAppChanged?.(); show(); })
          .catch(() => { window.busy?.(t, false); t.textContent = 'Не вышло, ещё раз'; });
      }));
      if (b.added) row.append(mk('span', 'gh-ok', 'Добавлено в «Следующие»'));
      box.replaceChildren(btn('gh-x', '×', close), mk('p', 'gh-h', 'Почитай этот фанфик'), card, row);
      box.querySelector('.gh-x').setAttribute('aria-label', 'Закрыть советы');
    };
    const open = async () => {
      hush(); box.hidden = false; ghost.setAttribute('aria-expanded', 'true');
      if (items?.length) return show();
      note('Ищу на твоих полках…');
      try {
        const r = await fetch('/advice'); if (!r.ok) throw r;
        items = (await r.json()).items;
        items.length ? show() : note('Пока советовать нечего. Нужны фанфики в «Хочу прочитать» и оценки у прочитанных.');
      } catch { items = null; note('Не получилось заглянуть на полки. Нажми на меня ещё раз чуть позже.'); }
    };
    ghost.addEventListener('click', () => {
      ghost.classList.remove('hop'); void ghost.offsetWidth; ghost.classList.add('hop');
      box.hidden ? open() : close();
    });
    addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) { close(); ghost.focus(); } });
    document.addEventListener('click', e => { if (!box.hidden && !e.composedPath().some(x => x.classList?.contains('bot'))) close(); });
    // на главной раз за заход зовёт за советом
    let asked = true; try { asked = sessionStorage.ghostAsked; sessionStorage.ghostAsked = 1; } catch {}
    if (!asked && location.pathname === '/') {
      bubble.textContent = 'Подобрать, что почитать?'; bubble.classList.remove('off'); bubble.classList.add('pop');
      bubble.addEventListener('click', open); setTimeout(hush, 9000);
    }
    // глаза привидения и «oo» в названии сайта следят за курсором
    const eyes = ghost.querySelector('.eyes'), pupils = [...document.querySelectorAll('.wm .oo b')];
    const look = (el, e, r) => {
      const b = el.getBoundingClientRect(), dx = e.clientX - b.x - b.width / 2, dy = e.clientY - b.y - b.height / 2, l = Math.hypot(dx, dy) || 1;
      return [dx / l * r, dy / l * r];
    };
    addEventListener('pointermove', e => {
      const [x, y] = look(ghost, e, 3.5); eyes.style.transform = `translate(${x}px,${y}px)`;
      pupils.forEach(p => { const [px, py] = look(p.parentNode, e, 2.2); p.style.translate = `${px}px ${py}px`; });
    }, {passive: true});
  }
})();
