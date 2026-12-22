// Цвет названий книг и серий (--tc) в обоих видах сайта; подключается перед look.js / v2.js.
// Пастель сайта, ближайшая по оттенку к цвету обложки (считает сервер, /cover-tone — он скачивает картинку, поэтому только
// для видимых, по 4 сразу, и запоминаем навсегда). Серая обложка или её нет — свой постоянный цвет книги/серии (по номеру)
(() => {
  const io = 'IntersectionObserver' in window && new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { io.unobserve(e.target); e.target._ask?.(); }
  }), {rootMargin: '200px'});
  const bid = a => +((a?.getAttribute('href') || '').split('/')[2]) || 0;   // номер из ссылки /book/5, /series/3
  const PAST = [['#ffe08f', 45], ['#a6ecd0', 156], ['#b5dbff', 209], ['#dacbff', 257], ['#ffcdb5', 19], ['#ffc6e2', 330]];
  const near = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
    if (mx < .1 || c / mx < .25) return null;  // серая или почти чёрная обложка (насыщенность — от яркости: тёмно-фиолетовая — цветная)
    const h = ((mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4) * 60 + 360) % 360;
    const dist = x => Math.min(Math.abs(h - x), 360 - Math.abs(h - x));
    return PAST.reduce((a, p) => dist(p[1]) < dist(a[1]) ? p : a)[0];
  };
  const store = (() => { try { return localStorage; } catch { return null; } })();
  const queue = []; let busy = 0;
  const pump = () => {
    while (busy < 4 && queue.length) {
      const [url, done] = queue.shift(); busy++;
      fetch('/cover-tone?u=' + encodeURIComponent(url)).then(r => r.json())
        .then(j => { const c = (j.rgb && near(j.rgb)) || '-'; store?.setItem('tc:' + url, c); done(c); })
        .catch(() => {}).finally(() => { busy--; pump(); });
    }
  };
  // el — название, id — номер книги/серии, img — обложка; lazy — спрашивать сервер, только когда карточка на экране
  // props — какие переменные ставить (у очереди «Следующие» ещё --kp: им же подсвечены номер и тень обложки)
  const tint = (el, id, img, lazy, props = ['--tc']) => {
    const put = c => props.forEach(p => el.style.setProperty(p, c));
    const set = c => { if (c && c !== '-') put(c); };
    put(PAST[id % PAST.length][0]);
    const url = img && img.src.startsWith('http') ? img.src : '';
    if (!url) return;
    const saved = store?.getItem('tc:' + url);
    if (saved) return set(saved);
    const ask = () => { queue.push([url, set]); pump(); };
    if (lazy && io) { el._ask = ask; io.observe(el); } else ask();
  };
  // «Окровавленный,распутный» — без пробела после запятой браузер строку не переносит: разрешаем перенос
  document.querySelectorAll('.st-b h3, .ni h3 a, .title-block h1, .bp-title h1').forEach(el => {
    const p = el.textContent.split(/(?<=[^\s\d][,;/])(?=\S)/);
    if (p.length > 1 && !el.children.length) el.replaceChildren(...p.flatMap((x, i) => i ? [document.createElement('wbr'), x] : [x]));
  });
  window.bookTint = {tint, bid};
})();
