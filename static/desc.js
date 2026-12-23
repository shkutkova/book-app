// Описание на странице книги: текст виден целиком; есть и аннотация, и своё — вкладки «Аннотация | Подробнее»
(() => {
  const tabs = document.querySelectorAll('.desc-tabs [data-tab]'), panes = document.querySelectorAll('#desc [data-pane]');
  tabs.forEach(tab => tab.onclick = () => {
    tabs.forEach(t => { t.classList.toggle('on', t === tab); t.setAttribute('aria-selected', t === tab); });
    panes.forEach(p => p.hidden = p.dataset.pane !== tab.dataset.tab);
  });
})();
