(function () {
  'use strict';

  const { api, fmt } = window.OF;
  const escape = fmt.escapeHTML;
  const state = { items: [], category: 'FOOD', search: '' };
  const grid = document.getElementById('menuGrid');
  const status = document.getElementById('menuStatus');
  const search = document.getElementById('menuSearch');
  const placeholder = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#edf3ef"/><text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" font-size="56" fill="#72a58a">✿</text></svg>');

  function itemCategory(item) {
    if (item.isCombo) return 'COMBO';
    const category = String(item.category || '').trim().toLocaleLowerCase('vi');
    return ['drink', 'drinks', 'beverage', 'beverages', 'đồ uống', 'do uong'].includes(category) ? 'DRINK' : 'FOOD';
  }

  function searchable(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('vi');
  }

  function safeImageUrl(value) {
    const url = String(value || '').trim();
    return /^https?:\/\//i.test(url) || /^\/[^/]/.test(url) ? url : placeholder;
  }

  function updateCounts() {
    for (const category of ['FOOD', 'DRINK', 'COMBO']) {
      const count = state.items.filter((item) => itemCategory(item) === category).length;
      const target = document.querySelector(`[data-count="${category}"]`);
      if (target) target.textContent = String(count);
    }
  }

  function render() {
    document.querySelectorAll('[data-category]').forEach((button) => {
      const active = button.dataset.category === state.category;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });

    const term = searchable(state.search.trim());
    const items = state.items.filter((item) => itemCategory(item) === state.category && searchable(item.name).includes(term));
    status.textContent = '';
    if (!items.length) {
      grid.innerHTML = `<div class="menu-empty"><i class="bi bi-emoji-smile"></i><strong>${term ? 'Không tìm thấy món phù hợp' : 'Chưa có món đang bán'}</strong><span>${term ? 'Thử tìm bằng từ khóa khác nhé.' : 'Danh mục này hiện chưa có món.'}</span></div>`;
      return;
    }

    grid.innerHTML = items.map((item) => {
      const composition = Array.isArray(item.comboItems) ? item.comboItems.map((part) => `${escape(part.item?.name || 'Món ăn')} × ${Number(part.quantity) || 1}`).join(' · ') : '';
      return `
        <article class="menu-card">
          <img class="menu-card-image" src="${escape(safeImageUrl(item.imageUrl))}" alt="${escape(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${placeholder}'">
          <div class="menu-card-info">
            <h2>${escape(item.name || 'Món ăn')}</h2>
            ${composition ? `<p class="menu-card-description">Gồm: ${composition}</p>` : '<p class="menu-card-description"></p>'}
            <strong class="menu-card-price">${escape(fmt.currency(item.price))}</strong>
          </div>
        </article>`;
    }).join('');
  }

  async function load() {
    status.textContent = 'Đang tải thực đơn...';
    grid.innerHTML = '';
    try {
      const data = await api.get('/menu?isAvailable=true');
      state.items = Array.isArray(data) ? data : [];
      updateCounts();
      render();
    } catch (error) {
      status.innerHTML = `<span>${escape(error.message || 'Không tải được thực đơn.')}</span> <button type="button" id="retryMenu">Thử lại</button>`;
      document.getElementById('retryMenu')?.addEventListener('click', load, { once: true });
    }
  }

  document.querySelector('.menu-tabs').addEventListener('click', (event) => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    state.category = button.dataset.category;
    render();
  });
  search.addEventListener('input', () => { state.search = search.value; render(); });
  load();
})();
