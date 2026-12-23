// Статистика: графики из прочтений (старый и новый вид — stats.html, stats_v2.html). Данные — READS и THIS_YEAR со страницы.
// Блока нет на странице (в новом виде их меньше) — он просто пропускается.
// Каждый элемент — одно прочтение: d — дата окончания (null — «прочитано» без даты),
// id/t/c — книга, p — страницы, r — оценка, g — жанр, a — авторы
const MONTHS = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
const MONTHS_NAME = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const MONTHS_FULL = ['январе','феврале','марте','апреле','мае','июне','июле','августе','сентябре','октябре','ноябре','декабре'];
const SLOTS = ['--c1','--c2','--c3','--c4','--c5','--c6'];
// Пастель для столбиков: у каждого графика своя гамма [начальный оттенок, размах], внутри — плавный переход,
// у столбика сверху светлее
const HUES = {time: [250, 100]};  // сирень→роза
const pastel = (i, n, [from, span]) => {
  const h = (from + i * span / Math.max(n - 1, 1)) % 360;
  return [`hsl(${h} 70% 86%)`, `hsl(${h} 48% 72%)`];
};
// Авторы — цвета заметно разные: пастель приложения
const AUTHOR_COLORS = [['#e6dbff','#a98bff'],['#ffd9e8','#ff86b4'],['#fff0c2','#f2b93f'],['#d5f5e8','#47c99b'],['#d6ecff','#5aa9ff']];
const paint = (e, [top, base]) => { e.style.setProperty('--top', top); e.style.setProperty('--series', base); };

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
};
const books = n => `${n} ${plural(n, 'книга', 'книги', 'книг')}`;
const num = n => n.toLocaleString('ru-RU');
const dec = (n, d) => n.toLocaleString('ru-RU', {minimumFractionDigits: d, maximumFractionDigits: d});
const yearOf = r => r.d ? +r.d.slice(0, 4) : null;

// Цвет жанра закреплён за жанром (по месту за всё время), а не за местом в выбранном периоде:
// при смене года цвета не перескакивают. Всё, что не влезло, — серым («Всё» — одной долей «Остальное»,
// отдельно книги или фанфики — каждый жанр своей строкой).
const genreColors = reads => {
  const count = {};
  for (const b of unique(reads)) if (b.g) count[b.g] = (count[b.g] || 0) + 1;
  const names = Object.keys(count).sort((x, y) => count[y] - count[x] || x.localeCompare(y));
  const colored = names.length <= SLOTS.length ? names : names.slice(0, SLOTS.length - 1);
  return Object.fromEntries(colored.map((g, i) => [g, `var(${SLOTS[i]})`]));
};
const GENRE_COLORS = {all: genreColors(READS), book: genreColors(READS.filter(r => r.k !== 'fanfic')), fanfic: genreColors(READS.filter(r => r.k === 'fanfic'))};

// Одна книга — один раз (для жанров и авторов): берётся последнее прочтение
function unique(list) {
  const m = new Map();
  for (const r of list) m.set(r.id, r);
  return [...m.values()];
}

// ---------- выбор периода
const years = [...new Set(READS.map(yearOf).filter(Boolean).concat(THIS_YEAR))].sort((a, b) => b - a);
// Год — кнопками (как фильтры в списках), «Всё время» — последней
let period = THIS_YEAR, mode = 'books';
for (const y of [...years, 'all']) {
  const b = el('button', y === period ? 'on' : '', y === 'all' ? 'Всё время' : y); b.type = 'button';
  b.setAttribute('aria-pressed', y === period);
  b.onclick = () => {
    period = y;
    $('period').querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    draw();
  };
  $('period').append(b);
}
for (const [id, m] of [['by-books', 'books'], ['by-pages', 'pages']]) {
  if (!$(id)) continue;
  $(id).onclick = () => {
    mode = m;
    for (const [bid, bm] of [['by-books', 'books'], ['by-pages', 'pages']]) {
      $(bid).classList.toggle('on', bm === m); $(bid).setAttribute('aria-pressed', bm === m);
    }
    drawTime();
  };
}
const inPeriod = () => period === 'all' ? READS : READS.filter(r => yearOf(r) === period);

// ---------- общие куски
function coverLink(b) {
  const a = el('a', 'cover'); a.href = `/book/${b.id}`; a.title = b.t;
  if (b.c) { const i = el('img'); i.src = b.c; i.alt = ''; i.loading = 'lazy'; a.append(i); }
  else a.append(el('span', 'img tone-' + (b.id % 6), b.t));
  a.append(el('span', 't', b.t));
  return a;
}

// Под графиком — обложки выбранного столбика; повторный клик закрывает
function picker(box) {
  let current = null;
  if (!box) return () => {};
  return (key, title, list, btn) => {
    box.parentElement.querySelectorAll('[aria-pressed="true"].mark').forEach(b => b.setAttribute('aria-pressed', 'false'));
    if (current === key) { current = null; box.replaceChildren(); return; }
    current = key; btn.setAttribute('aria-pressed', 'true');
    const row = el('div', 'row'); list.forEach(b => row.append(coverLink(b)));
    box.replaceChildren(el('h3', '', title), row);
  };
}

// Столбики: items = [{label, value, list, title}]. Цифра — над своим столбиком.
function bars(chart, items, pick, unit, hues) {
  const max = Math.max(1, ...items.map(i => i.value));
  chart.replaceChildren();
  for (const it of items) {
    const col = el('button', 'col mark'); col.type = 'button';
    col.disabled = !it.list.length; col.setAttribute('aria-pressed', 'false');
    col.setAttribute('aria-label', `${it.title}: ${unit(it.value)}`);
    const track = el('span', 'track');
    const fill = el('span', 'fill'); fill.style.height = (it.value / max * 100) + '%';
    paint(fill, pastel(items.indexOf(it), items.length, hues));
    if (it.value) fill.append(el('span', 'val', num(it.value)));
    track.append(fill);
    col.append(track, el('small', '', it.label));
    if (it.list.length) {
      const tip = el('span', 'tip');
      tip.append(el('strong', '', `${it.title}: ${unit(it.value)}`));
      const ol = el('ol'); it.list.slice(0, 8).forEach(r => ol.append(el('li', '', r.t)));
      if (it.list.length > 8) ol.append(el('li', 'muted', `и ещё ${it.list.length - 8}`));
      tip.append(ol); fill.append(tip);
      col.onclick = () => pick(it.label, `${it.title}: ${books(it.list.length)}`, it.list, col);
    }
    chart.append(col);
  }
}

function empty(chart, text = 'За этот период прочитанного нет') {
  chart.replaceChildren(el('p', 'muted empty', text));
}

// ---------- плитки
function drawTiles(list) {
  const u = unique(list), rated = u.filter(b => b.r != null);
  const pages = list.reduce((s, r) => s + r.p, 0);
  // Темп: дней в периоде (до сегодня) на одно прочтение
  const today = new Date(), dated = list.filter(r => r.d);
  let days = null;
  if (dated.length) {
    const start = period === 'all' ? new Date(dated[0].d) : new Date(period, 0, 1);
    const end = period === 'all' || period === THIS_YEAR ? today : new Date(period, 11, 31);
    days = Math.max(1, Math.round((end - start) / 864e5));
  }
  $('k-books').textContent = num(list.length);
  $('k-books-t').textContent = plural(list.length, 'книга прочитана', 'книги прочитано', 'книг прочитано');
  $('k-pages').textContent = num(pages);
  if ($('k-pages-t')) $('k-pages-t').textContent = plural(pages, 'страница', 'страницы', 'страниц');
  $('k-rating').textContent = rated.length ? dec(rated.reduce((s, b) => s + b.r, 0) / rated.length, 1) : '—';
  // «книга каждые N дней»: дни периода ÷ число прочтений (как часто дочитываю, а не сколько читаю одну)
  const every = days && dated.length ? days / dated.length : null;
  $('k-days').textContent = every ? dec(every, 1) : '—';
  if ($('k-days-t')) $('k-days-t').textContent = every ? 'дня' : 'дней';  // всегда с дробью: «3,0 дня», «1,5 дня»
}

// ---------- по месяцам / по годам
const pickTime = picker($('time-picked'));
function drawTime() {
  const value = list => mode === 'books' ? list.length : list.reduce((s, r) => s + r.p, 0);
  const unit = v => mode === 'books' ? books(v) : `${num(v)} стр.`;
  let items;
  if (period === 'all') {
    $('time-title').textContent = 'По годам';
    items = years.slice().reverse().map(y => {
      const list = READS.filter(r => yearOf(r) === y);
      return {label: String(y), title: `${y}`, list, value: value(list)};
    });
  } else {
    $('time-title').textContent = `По месяцам · ${period}`;
    items = MONTHS.map((m, i) => {
      const list = READS.filter(r => yearOf(r) === period && +r.d.slice(5, 7) === i + 1);
      return {label: m, title: `${m} ${period}`, list, value: value(list)};
    });
  }
  bars($('time-chart'), items, pickTime, unit, HUES.time);
  $('time-picked').replaceChildren();
  // Тот же выбор, что клик по столбику, — но списком: удобно на телефоне
  const sel = $('month-pick');
  sel.replaceChildren(new Option(period === 'all' ? 'Год' : 'Месяц', ''));
  items.forEach((it, i) => { if (it.list.length) sel.append(new Option(period === 'all' ? it.label : MONTHS_NAME[i], i)); });
  sel.onchange = () => {
    const i = sel.value; if (i === '') return $('time-picked').replaceChildren();
    const col = $('time-chart').children[i], it = items[i];
    if (col.getAttribute('aria-pressed') !== 'true') pickTime(it.label, `${it.title}: ${books(it.list.length)}`, it.list, col);
  };
  const best = items.reduce((a, b) => b.value > a.value ? b : a, items[0]);
  $('time-lead').textContent = !best.value ? 'Пока пусто' : period === 'all'
    ? `Больше всего — в ${best.label} году: ${unit(best.value)}`
    : `Больше всего — в ${MONTHS_FULL[MONTHS.indexOf(best.label)]}: ${unit(best.value)}`;
}

// Год за годом: клетка на месяц, цифра видна всегда, цвет только подкрашивает
function drawTable() {
  const t = $('year-table');
  t.replaceChildren(el('span', 'h'), ...MONTHS.map(m => el('span', 'h', m)), el('span', 'h', 'Всего'));
  for (const y of years) {
    const months = MONTHS.map((_, i) => READS.filter(r => yearOf(r) === y && +r.d.slice(5, 7) === i + 1).length);
    const max = Math.max(1, ...months);
    t.append(el('span', 'y', y));
    months.forEach((n, i) => {
      const c = el('span', 'c' + (n ? '' : ' zero'), n || '');
      c.title = `${MONTHS_NAME[i]} ${y}: ${books(n)}`;
      if (n) c.style.background = `color-mix(in oklab, var(--c1) ${25 + 75 * n / max}%, #ffffff0d)`;
      t.append(c);
    });
    t.append(el('span', 'total', months.reduce((s, n) => s + n, 0)));
  }
}

// ---------- жанры: кольцо
const pickGenre = picker($('genre-picked'));
// «Всё / Книги / Фанфики» над графиком: жанры и авторы у них разные
function kindSwitch(chart, label, redraw) {
  let kind = 'all';
  if (chart) {
    const seg = el('div', 'seg small genre-kind'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
    for (const [k, t] of [['all', 'Всё'], ['book', 'Книги'], ['fanfic', 'Фанфики']]) {
      const b = el('button', '', t); b.type = 'button'; b.setAttribute('aria-pressed', k === kind);
      b.onclick = () => { kind = k; seg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); redraw(inPeriod()); };
      seg.append(b);
    }
    chart.before(seg);
  }
  return () => kind;
}
const ofKind = (list, kind) => list.filter(r => kind === 'all' || (r.k === 'fanfic') === (kind === 'fanfic'));
const works = (kind, n) => kind === 'fanfic' ? plural(n, 'фанфик', 'фанфика', 'фанфиков') : plural(n, 'книга', 'книги', 'книг');
const genreKindOf = kindSwitch($('genre-chart'), 'Чьи жанры', list => drawGenres(list));
function drawGenres(list) {
  const genreKind = genreKindOf(), GENRE_COLOR = GENRE_COLORS[genreKind];
  const word = n => works(genreKind, n);
  const u = ofKind(unique(list), genreKind), box = $('genre-chart');
  $('genre-picked').replaceChildren();
  if (!u.length) { $('genre-lead').textContent = ''; return empty(box); }
  const groups = {};
  for (const b of u) {
    const key = !b.g ? 'Без жанра' : GENRE_COLOR[b.g] || genreKind !== 'all' ? b.g : 'Остальное';
    (groups[key] ??= []).push(b);
  }
  const rows = Object.entries(groups).map(([name, list]) => ({
    name, list, color: GENRE_COLOR[name] || (name === 'Без жанра' ? 'var(--none)' : 'var(--other)'),
  })).sort((a, b) => (a.color.startsWith('var(--c') ? 0 : 1) - (b.color.startsWith('var(--c') ? 0 : 1) || b.list.length - a.list.length);
  const top = rows.find(r => GENRE_COLOR[r.name]);
  $('genre-lead').textContent = top ? `Чаще всего — ${top.name}` : '';

  // Кольцо из дуг: длина дуги = доля, между дугами зазор 2px
  const R = 70, C = 2 * Math.PI * R, GAP = rows.length > 1 ? 3 : 0, NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 180 180'); svg.setAttribute('class', 'donut');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', rows.map(r => `${r.name}: ${r.list.length} ${word(r.list.length)}`).join(', '));
  let offset = 0;
  const legend = el('ul', 'legend'), arcs = [], items = [];
  for (const r of rows) {
    const len = r.list.length / u.length * C;
    const arc = document.createElementNS(NS, 'circle');
    Object.entries({cx: 90, cy: 90, r: R, fill: 'none', 'stroke-width': 22,
      'stroke-dasharray': `${Math.max(len - GAP, 0.5)} ${C}`, 'stroke-dashoffset': -offset,
      transform: 'rotate(-90 90 90)'}).forEach(([k, v]) => arc.setAttribute(k, v));
    arc.style.stroke = r.color;
    svg.append(arc); arcs.push(arc); offset += len;

    const pct = Math.round(r.list.length / u.length * 100);
    const li = el('li'); const btn = el('button', 'mark'); btn.type = 'button'; btn.setAttribute('aria-pressed', 'false');
    const sw = el('i', 'swatch'); sw.style.background = r.color;
    btn.append(sw, el('span', 'name', r.name), el('span', 'num', `${pct}% · ${r.list.length}`));
    btn.onclick = () => pickGenre(r.name, `${r.name}: ${r.list.length} ${word(r.list.length)}`, r.list, btn);
    li.append(btn); legend.append(li); items.push(li);
  }
  const center = el('div', 'donut-center');
  const cNum = el('b', '', num(u.length)), cText = el('span', '', word(u.length));
  center.append(cNum, cText);
  // Наведение на дугу или строку легенды: этот жанр ярче, остальные гаснут, в центре — название и доля
  const hot = i => {
    box.classList.toggle('hovering', i != null);
    arcs.forEach((a, j) => a.classList.toggle('hot', j === i));
    items.forEach((l, j) => l.classList.toggle('hot', j === i));
    if (i == null) { cNum.textContent = num(u.length); cText.textContent = word(u.length); return; }
    cNum.textContent = Math.round(rows[i].list.length / u.length * 100) + '%'; cText.textContent = rows[i].name;
  };
  const ends = []; { let acc = 0; for (const r of rows) ends.push(acc += r.list.length / u.length); }
  const at = e => {
    const b = svg.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2;
    const d = Math.hypot(x, y) / (b.width / 180);       // в единицах viewBox
    if (d < R - 16 || d > R + 16) return null;          // мимо кольца
    const turn = ((Math.atan2(y, x) + Math.PI / 2) / (2 * Math.PI) + 1) % 1;  // 0 — сверху, по часовой
    return ends.findIndex(v => turn <= v);
  };
  svg.onmousemove = e => hot(at(e));
  svg.onmouseleave = () => hot(null);
  svg.onclick = e => { const i = at(e); if (i != null) items[i].querySelector('button').click(); };
  items.forEach((l, i) => { l.onmouseenter = () => hot(i); l.onmouseleave = () => hot(null); });
  const ring = el('div', 'donut-ring'); ring.append(svg, center);
  box.replaceChildren(ring, legend);
}

// ---------- авторы: топ-5 по числу разных книг
const pickAuthor = picker($('author-picked'));
const authorKindOf = kindSwitch($('author-chart'), 'Чьи авторы', list => drawAuthors(list));
function drawAuthors(list) {
  const by = {}, kind = authorKindOf();
  for (const b of ofKind(unique(list), kind)) for (const a of (b.a || '').split(', ').filter(Boolean)) (by[a] ??= []).push(b);
  const top = Object.entries(by).sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0])).slice(0, 5);
  const box = $('author-chart'); box.replaceChildren(); $('author-picked').replaceChildren();
  if (!top.length) { $('author-lead').textContent = ''; return empty(box); }
  $('author-lead').textContent = `Больше всего ${kind === 'fanfic' ? 'фанфиков' : 'книг'} — ${top[0][0]}`;
  const max = top[0][1].length;
  for (const [name, l] of top) {
    const li = el('li'); const btn = el('button', 'mark'); btn.type = 'button'; btn.setAttribute('aria-pressed', 'false');
    const bar = el('span', 'hbar'); const fill = el('i'); fill.style.width = (l.length / max * 100) + '%'; bar.append(fill);
    paint(fill, AUTHOR_COLORS[top.findIndex(t => t[0] === name) % AUTHOR_COLORS.length]);
    btn.append(el('span', 'name', name), bar, el('span', 'num', l.length));
    btn.onclick = () => pickAuthor(name, `${name}: ${l.length} ${works(kind, l.length)}`, l, btn);
    li.append(btn); box.append(li);
  }
}

// обложка для календаря и списка месяцев; нет картинки — цветная с названием
const cover = b => {
  if (!b.c) return el('span', 'mc-c tone-' + (b.id % 6), b.t);
  const i = el('img', 'mc-c'); i.src = b.c; i.alt = ''; i.loading = 'lazy'; return i;
};

// ---------- прочитанное по месяцам: новые сверху, пустые месяцы пропускаются
const ROW_COLORS = ['lilac', 'sky', 'mint', 'butter', 'peach', 'pink'];
function drawMonths(list) {
  const by = {};
  for (const r of list) if (r.d) (by[r.d.slice(0, 7)] ??= []).push(r);
  const keys = Object.keys(by).sort().reverse();
  $('ml-title').textContent = 'Прочитанное по месяцам' + (period === 'all' ? '' : ` · ${period}`);
  $('ml-lead').textContent = keys.length ? 'Нажми на обложку — откроется книга' : 'За этот период прочитанного нет';
  $('ml').replaceChildren(...keys.map(k => {
    const m = +k.slice(5) - 1, row = el('section', 'ml-r c-' + ROW_COLORS[m % 6]), head = el('div'), box = el('div', 'ml-c');
    const pages = by[k].reduce((s, r) => s + r.p, 0);
    head.append(el('h3', '', MONTHS_NAME[m] + (period === 'all' ? ` ${k.slice(0, 4)}` : '')), el('small', '', books(by[k].length)));
    if (pages) head.append(el('small', '', `${num(pages)} стр.`));
    for (const r of by[k]) {
      const a = el('a'); a.href = `/book/${r.id}`; a.title = r.t; a.setAttribute('aria-label', r.t);
      a.append(cover(r)); box.append(a);
    }
    row.append(head, box); return row;
  }));
}

// ---------- календарь месяца: обложка — в тот день, когда книга дочитана
const MONTHS_OF = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const Cal = (() => {
  if (!$('mc-grid')) return null;
  const now = new Date(), today = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const done = READS.filter(r => r.d), on = day => done.filter(r => r.d === day);
  const num = s => +s.slice(0, 4) * 12 + +s.slice(5, 7) - 1;   // номер месяца от нулевого года
  const last = num(today), first = Math.min(last, ...done.map(r => num(r.d)));
  let month = last;

  const note = b => {
    const n = b.s ? Math.round((Date.parse(b.d) - Date.parse(b.s)) / 864e5) + 1 : 0;
    return n ? `Дочитала за ${n} ${plural(n, 'день', 'дня', 'дней')}` : 'Дочитала';
  };
  // Окошко с книгами дня: у нажатой клетки, прокручивается вместе со страницей.
  // Закрыть — та же клетка, нажатие мимо, крестик или Esc
  const pop = $('mc-day');
  let open = null;
  const close = () => { if (!open) return; open.setAttribute('aria-expanded', 'false'); open = null; pop.hidePopover(); };
  function show(day, btn) {
    if (open === btn) return close();
    close();
    const title = `${+day.slice(8)} ${MONTHS_OF[month % 12]}`, x = el('button', 'mc-x', '×'), ul = el('ul');
    x.type = 'button'; x.setAttribute('aria-label', 'Закрыть'); x.onclick = () => { const b = open; close(); b?.focus(); };
    for (const b of on(day)) {
      const li = el('li'), a = el('a'), t = el('span'); a.href = `/book/${b.id}`;
      t.append(el('b', '', b.t));
      if (b.a) t.append(el('small', '', b.a));
      const facts = [b.r != null && `★ ${b.r.toLocaleString('ru-RU')}`, b.p && `${b.p.toLocaleString('ru-RU')} стр.`, b.g].filter(Boolean);
      if (facts.length) t.append(el('small', '', facts.join(' · ')));
      t.append(el('small', 'fin', note(b)));
      a.append(cover(b), t); li.append(a); ul.append(li);
    }
    pop.setAttribute('aria-label', title);
    pop.replaceChildren(el('h3', '', title), x, ul);
    pop.showPopover(); open = btn; btn.setAttribute('aria-expanded', 'true');
    // под клеткой по центру; не влезает вниз — над ней; не выходит за левый край календаря (там меню) и за экран
    const c = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, vw = document.documentElement.clientWidth;
    const bar = document.querySelector('.tabbar')?.offsetHeight || 0;
    const up = c.bottom + 8 + h > innerHeight - bar && c.top - 8 - h > 0;
    const lo = Math.max(10, Math.min($('mc-grid').getBoundingClientRect().left, vw - w - 10));
    pop.style.left = Math.max(lo, Math.min(c.left + c.width / 2 - w / 2, vw - w - 10)) + scrollX + 'px';
    pop.style.top = (up ? c.top - 8 - h : c.bottom + 8) + scrollY + 'px';
    pop.focus({preventScroll: true});
  }
  document.addEventListener('click', e => { if (open && !pop.contains(e.target) && !open.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { const b = open; close(); b.focus(); } });
  addEventListener('resize', close);
  function render() {
    close();
    const y = Math.floor(month / 12), m = month % 12, grid = $('mc-grid');
    const pad = (new Date(y, m, 1).getDay() + 6) % 7, count = new Date(y, m + 1, 0).getDate();
    $('mc-title').textContent = `${MONTHS_NAME[m]} ${y}`;
    $('mc-prev').disabled = month <= first; $('mc-next').disabled = month >= last;
    grid.replaceChildren(...Array.from({length: pad}, () => el('span', 'mc-d')));
    for (let d = 1; d <= count; d++) {
      const day = iso(y, m, d), list = on(day);
      const cell = el(list.length ? 'button' : 'span', 'mc-d' + (day === today ? ' today' : '') + (day > today ? ' fut' : ''));
      cell.append(el('i', '', d));
      if (list.length) {
        cell.type = 'button';
        cell.setAttribute('aria-label', `${d} ${MONTHS_OF[m]}: ${list.map(b => b.t).join(', ')}`);
        const box = el('span', 'mc-b'); box.append(cover(list[0]));
        if (list.length > 1) box.append(el('span', 'mc-n', `+${list.length - 1}`));
        cell.append(box);
        cell.setAttribute('aria-expanded', 'false');
        cell.onclick = () => show(day, cell);
      }
      grid.append(cell);
    }
    const fin = done.filter(r => num(r.d) === month).length;
    $('mc-lead').textContent = fin ? `Дочитано: ${books(fin)}. Нажми на обложку — расскажу о книге` : 'В этом месяце ничего не дочитано';
  }
  const go = n => { month = Math.min(last, Math.max(first, n)); render(); };
  $('mc-prev').onclick = () => go(month - 1);
  $('mc-next').onclick = () => go(month + 1);
  return {year: y => go(y * 12 + 11)};   // выбран год сверху — его последний месяц (у текущего — нынешний)
})();

function draw() {
  const list = inPeriod();
  const has = id => document.getElementById(id);
  if (has('k-books')) drawTiles(list);
  if (has('time-chart')) drawTime();
  if (Cal && period !== 'all') Cal.year(period);
  if (has('ml')) drawMonths(list);
  if (has('genre-chart')) drawGenres(list);
  if (has('author-chart')) drawAuthors(list);
}
draw(); if ($('year-table')) drawTable();
