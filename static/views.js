// «Книги», «Фанфики»: вид списка (карточки / лента) — запоминается в браузере.
// В ленте у описания вкладки «Аннотация | Подробнее» и «Читать полностью»
(() => {
  const lib = document.getElementById('lib');
  if (!lib) return;
  const buttons = document.querySelectorAll('.view-switch [data-view]');
  const mark = () => buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.view === lib.dataset.view));
  buttons.forEach(b => b.onclick = () => {
    lib.dataset.view = b.dataset.view;
    try { localStorage.setItem('libView', b.dataset.view); } catch {}
    mark();
  });
  mark();

  // Порядок: сервер отдаёт «сначала новые», по алфавиту — переставляем карточки внутри групп; выбор помнит браузер
  const sorts = document.querySelectorAll('.sort-switch [data-sort]');
  if (sorts.length) {
    const name = c => c.querySelector('.ttl').textContent.replace(/^[^\p{L}\p{N}]+/u, '');  // без кавычек в начале
    const lists = [...lib.querySelectorAll('.cards')].map(box => {
      const fresh = [...box.children];
      return {box, new: fresh, abc: fresh.map(c => [name(c), c]).sort((a, b) => a[0].localeCompare(b[0], 'ru', {numeric: true})).map(x => x[1])};
    });
    const sort = by => {
      lists.forEach(l => l.box.append(...l[by]));
      sorts.forEach(b => b.setAttribute('aria-pressed', b.dataset.sort === by));
    };
    sorts.forEach(b => b.onclick = () => {
      sort(b.dataset.sort);
      try { localStorage.setItem('libSort', b.dataset.sort); } catch {}
    });
    let by; try { by = localStorage.getItem('libSort'); } catch {}
    if (by === 'abc') sort(by);
  }

  // Свечение карточки в ленте — размытая копия её обложки (видна только в ленте)
  lib.querySelectorAll('.book-card').forEach(card => {
    const img = card.querySelector('.cover img');
    if (!img) return;
    const g = document.createElement('span'), i = new Image();
    g.className = 'fglow'; i.src = img.src; i.alt = ''; i.loading = 'lazy';
    g.append(i); card.prepend(g);
  });

  lib.addEventListener('click', e => {
    const box = e.target.closest('.feed-desc');
    if (!box) return;
    const desc = box.querySelector('.desc'), toggle = box.querySelector('.desc-toggle');
    const tab = e.target.closest('[data-tab]');
    if (tab) {
      box.querySelectorAll('[data-tab]').forEach(t => {
        const on = t === tab;
        t.classList.toggle('on', on); t.setAttribute('aria-selected', on);
      });
      desc.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== tab.dataset.tab);
    } else if (e.target === toggle) {
      const open = !desc.classList.toggle('clamp');
      toggle.textContent = open ? 'Свернуть' : 'Читать полностью';
      toggle.setAttribute('aria-expanded', open);
    }
  });
})();
