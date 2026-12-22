// Движение: шапка при прокрутке, «наверх», отклик после сохранения, цифры досчитываются.
(() => {
  const d = document.documentElement, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const top = () => scrollTo({top: 0, behavior: calm ? 'auto' : 'smooth'});

  // ---- шапка и «наверх»: классы на <html> по прокрутке
  let lastY = scrollY, queued = false;
  function onScroll() {
    const y = scrollY;
    d.classList.toggle('scrolled', y > 8);
    d.classList.toggle('far', y > innerHeight * 1.5);
    if (Math.abs(y - lastY) > 6) { d.classList.toggle('nav-hide', y > lastY && y > 120); lastY = y; }
    queued = false;
  }
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(onScroll); } }, {passive: true});
  onScroll();
  document.querySelector('.to-top')?.addEventListener('click', top);
  // нижняя панель: касание раздела, в котором уже находишься, — наверх (как в приложениях)
  document.querySelectorAll('.tabbar a.on').forEach(a => a.addEventListener('click', e => {
    if (location.pathname === new URL(a.href).pathname) { e.preventDefault(); top(); }
  }));

  // ---- свечение цветом обложки: размытая копия первой обложки в углу цветной карточки
  document.querySelectorAll('.s-card.soft').forEach(c => {
    const img = c.querySelector('img');
    if (!img) return;
    const glow = img.cloneNode(); glow.className = 'glow-img'; glow.alt = '';
    c.prepend(glow);
  });

  // ---- отклик после сохранения: что нажала — запоминаем перед отправкой, на новой странице проигрываем
  document.addEventListener('submit', e => {
    if (e.defaultPrevented) return;
    const f = e.target;
    const kind = f.matches('.fav-corner') ? 'fav' : f.matches('.rate') ? 'rate' : f.closest('.status-menu') ? 'status' : '';
    try { if (kind) sessionStorage.setItem('fx', kind); } catch {}
  });
  let fx = '';
  try { fx = sessionStorage.getItem('fx') || ''; sessionStorage.removeItem('fx'); } catch {}
  if (fx) {
    document.querySelector({fav: '.fav-round.on', rate: '.rate', status: '.status-menu summary'}[fx])?.classList.add('pop');
  }

  // ---- цифры досчитываются: на доске главной — когда видно, в статистике — при каждой смене периода
  const NUM = /^[\d\s  ]+(?:,\d+)?$/;
  const value = t => parseFloat(t.replace(/[\s  ]/g, '').replace(',', '.'));
  function countUp(el, from = 0) {
    const text = el.textContent.trim();
    if (calm || !NUM.test(text)) return;
    const to = value(text), dec = (text.split(',')[1] || '').length;
    if (!to || to === from) return;
    const fmt = v => v.toLocaleString('ru-RU', {minimumFractionDigits: dec, maximumFractionDigits: dec});
    const t0 = performance.now(), dur = 750;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), k = 1 - Math.pow(2, -10 * p);  // быстро в начале, мягко в конце
      el._mine = el.textContent = p < 1 ? fmt(from + (to - from) * k) : text;
      if (p < 1) requestAnimationFrame(step);
    };
    el._mine = el.textContent = fmt(from);
    requestAnimationFrame(step);
  }
  const seen = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { seen.unobserve(en.target); countUp(en.target); }
  }), {threshold: .6});
  document.querySelectorAll('.nt b').forEach(el => seen.observe(el));  // плитки на главной
  // статистика пишет цифры сама (и при смене года) — ловим запись и досчитываем от прежнего числа
  document.querySelectorAll('.kpi b').forEach(el => {
    let prev = 0;
    new MutationObserver(() => {
      if (el.textContent === el._mine) return;  // это пишем мы сами
      const text = el.textContent.trim();
      countUp(el, prev);
      prev = NUM.test(text) ? value(text) : 0;
    }).observe(el, {childList: true, characterData: true, subtree: true});
  });

  // ---- загрузка: сразу после нажатия — привидение на растущей стопке книг и надпись («Загружаю…» / «Сохраняю…»), пока не откроется новая страница.
  // Показ с задержкой — в CSS (.pl): быстрые переходы не мигают. Долго — сайт на бесплатном Render засыпает, так и пишем
  let pl = null, slow, stop;
  const loaded = () => { clearTimeout(slow); clearTimeout(stop); pl?.remove(); pl = null; };
  const loading = window.pageLoading = (text = 'Загружаю…') => {
    loaded();
    pl = document.createElement('div'); pl.className = 'pl';
    const book = (i, x, w, c) => `<g class="b${i}"><rect x="${x}" y="${172 - i * 20}" width="${w}" height="18" rx="4" fill="${c}"/><path d="M${x + 12} ${172 - i * 20}v18M${x + w - 12} ${172 - i * 20}v18" stroke="#26113f" stroke-opacity=".35" stroke-width="2.5"/></g>`;
    pl.innerHTML = `<svg viewBox="0 0 180 195" aria-hidden="true"><g class="top"><g transform="translate(40 74) scale(.84)"><path fill="#fff6ea" d="M60 8c-28 0-44 22-44 50v58c0 6 6 8 10 4l8-8 10 10c2 2 5 2 7 0l9-10 9 10c2 2 5 2 7 0l10-10 8 8c4 4 10 2 10-4V58c0-28-16-50-44-50z"/>
      <g fill="#ffb9a0" opacity=".8"><ellipse cx="31" cy="74" rx="7" ry="4"/><ellipse cx="89" cy="74" rx="7" ry="4"/></g><g fill="none" stroke="#26113f" stroke-width="3" stroke-linecap="round"><circle cx="44" cy="56" r="14"/><circle cx="76" cy="56" r="14"/><path d="M58 55h4M54 78q6 5 12 0"/></g>
      <g class="ey" fill="#26113f"><ellipse cx="44" cy="57" rx="4" ry="6"/><ellipse cx="76" cy="57" rx="4" ry="6"/></g></g></g>${book(0, 22, 136, '#c9b6ff')}${book(1, 34, 118, '#ffe19a')}${book(2, 26, 122, '#a8ecd0')}${book(3, 38, 108, '#ffb3d1')}</svg><p role="status"><span></span></p>`;
    const say = pl.querySelector('span'); say.textContent = text;
    document.body.append(pl);
    slow = setTimeout(() => { say.textContent = 'Ещё немного, сайт просыпается…'; }, 8000);
    stop = setTimeout(loaded, 90000);  // переход отменили — не висеть вечно
  };
  // на window — после всех обработчиков страницы: если переход отменён (preventDefault), загрузки нет
  addEventListener('click', e => {
    const a = e.target.closest?.('a[href]');
    if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (e.defaultPrevented && !a.matches('[data-back]')) return;  // «Назад» отменяет ссылку, но уходит по истории
    if ((a.target && a.target !== '_self') || a.hasAttribute('download') || a.origin !== location.origin) return;
    if (a.hash && a.pathname === location.pathname && a.search === location.search) return;  // якорь на этой же странице
    const tab = a.closest('.tabbar');
    if (tab) { tab.querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a)); }  // раздел подсвечивается сразу
    loading();
  });
  addEventListener('submit', e => {
    if (e.defaultPrevented || (e.target.target && e.target.target !== '_self')) return;
    e.target.closest('dialog[open]')?.close();  // окно закрываем сразу: видно страницу и «Сохраняю…», а не затемнение
    loading((e.target.method || '').toLowerCase() === 'post' ? 'Сохраняю…' : 'Ищу…');
  });
  addEventListener('pageshow', e => {  // «Назад» вернул страницу из памяти
    if (!e.persisted) return;
    loaded();
    document.querySelectorAll('.tabbar a').forEach(x => x.classList.toggle('on', x === tabOn));
  });
  const tabOn = document.querySelector('.tabbar a.on');
})();
