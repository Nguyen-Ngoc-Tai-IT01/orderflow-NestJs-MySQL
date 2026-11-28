(function () {
  'use strict';

  const { api, fmt } = window.OF;
  const escape = fmt.escapeHTML;
  const state = { items: [], search: '' };
  const sections = document.getElementById('menuSections');
  const status = document.getElementById('menuStatus');
  const search = document.getElementById('menuSearch');
  const paymentOverlay = document.getElementById('customerPaymentOverlay');
  let activePaymentCode = '';
  let lastPaymentCode = '';
  const menuGroups = [
    { id: 'main', title: 'Món chính', eyebrow: 'TỪ BẾP NHÀ', icon: 'bi-egg-fried', matches: (item) => itemCategory(item) === 'FOOD' && itemFoodGroup(item) === 'Món chính' },
    { id: 'sweets', title: 'Món ngọt', eyebrow: 'NGỌT NGÀO SAU BỮA', icon: 'bi-cake2', matches: (item) => itemCategory(item) === 'FOOD' && itemFoodGroup(item) === 'Món ngọt' },
    { id: 'drinks', title: 'Đồ uống', eyebrow: 'THỨC UỐNG', icon: 'bi-cup-hot', matches: (item) => itemCategory(item) === 'DRINK' },
    { id: 'combos', title: 'Combo', eyebrow: 'KẾT HỢP YÊU THÍCH', icon: 'bi-box2-heart', matches: (item) => itemCategory(item) === 'COMBO' },
  ];
  const placeholder = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#edf3ef"/><text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" font-size="56" fill="#72a58a">✿</text></svg>');

  function itemCategory(item) {
    if (item.isCombo) return 'COMBO';
    const category = String(item.category || '').trim().toLocaleLowerCase('vi');
    return ['drink', 'drinks', 'beverage', 'beverages', 'đồ uống', 'do uong'].includes(category) ? 'DRINK' : 'FOOD';
  }

  function searchable(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('vi');
  }

  function itemFoodGroup(item) {
    return item.foodGroup === 'Món ngọt' ? 'Món ngọt' : 'Món chính';
  }

  function safeImageUrl(value) {
    const url = String(value || '').trim();
    return /^https?:\/\//i.test(url) || /^\/[^/]/.test(url) ? url : placeholder;
  }

  function showPayment(payment) {
    if (!payment || !payment.code) return;
    activePaymentCode = String(payment.code);
    lastPaymentCode = activePaymentCode;
    document.getElementById('customerPaymentHeading').hidden = false;
    document.getElementById('customerPaymentBody').hidden = false;
    document.getElementById('customerPaymentFooter').hidden = false;
    document.getElementById('customerPaymentSuccess').hidden = true;
    const qr = document.getElementById('customerPaymentQr');
    const qrEmpty = document.getElementById('customerPaymentQrEmpty');
    const hasQr = Boolean(payment.configured && payment.imageUrl);
    qr.hidden = !hasQr;
    qrEmpty.hidden = hasQr;
    if (hasQr) qr.src = safeImageUrl(payment.imageUrl);
    document.getElementById('customerPaymentOrderLabel').textContent = payment.orderLabel || 'Đơn hàng mới';
    document.getElementById('customerPaymentCode').textContent = activePaymentCode;
    document.getElementById('customerPaymentAmount').textContent = fmt.currency(payment.amount);

    const account = document.getElementById('customerPaymentAccount');
    const nameRow = document.getElementById('customerPaymentAccountNameRow');
    const numberRow = document.getElementById('customerPaymentAccountNumberRow');
    nameRow.hidden = !payment.accountName;
    numberRow.hidden = !payment.accountNumber;
    document.getElementById('customerPaymentAccountName').textContent = payment.accountName || '';
    document.getElementById('customerPaymentAccountNumber').textContent = payment.accountNumber || '';
    account.hidden = nameRow.hidden && numberRow.hidden;

    paymentOverlay.hidden = false;
    document.body.classList.add('payment-dialog-open');
  }

  function showPaymentThanks(code) {
    const completedCode = String(code || '');
    if (!completedCode) return;
    if ((lastPaymentCode && completedCode !== lastPaymentCode)
      || (activePaymentCode && completedCode !== activePaymentCode)) return;
    activePaymentCode = completedCode;
    lastPaymentCode = completedCode;
    document.getElementById('customerPaymentHeading').hidden = true;
    document.getElementById('customerPaymentBody').hidden = true;
    document.getElementById('customerPaymentFooter').hidden = true;
    document.getElementById('customerPaymentSuccessCode').textContent = `Mã đơn ${completedCode}`;
    document.getElementById('customerPaymentSuccess').hidden = false;
    paymentOverlay.hidden = false;
    document.body.classList.add('payment-dialog-open');
  }

  function closePayment(code = '', forgetOrder = true) {
    if (code && code !== activePaymentCode && code !== lastPaymentCode) return;
    paymentOverlay.hidden = true;
    document.body.classList.remove('payment-dialog-open');
    activePaymentCode = '';
    if (forgetOrder) lastPaymentCode = '';
  }

  function connectCustomerDisplay() {
    if (!('EventSource' in window)) return;
    const events = new EventSource('/customer-display/events');
    events.addEventListener('payment-required', (event) => {
      try { showPayment(JSON.parse(event.data)); } catch { /* Bỏ qua sự kiện không hợp lệ. */ }
    });
    events.addEventListener('payment-received', (event) => {
      try { showPaymentThanks(JSON.parse(event.data).code); } catch { /* Bỏ qua sự kiện không hợp lệ. */ }
    });
    events.addEventListener('payment-dismissed', (event) => {
      try { closePayment(JSON.parse(event.data).code); } catch { /* Bỏ qua sự kiện không hợp lệ. */ }
    });
  }

  function updateCounts() {
    for (const group of menuGroups) {
      const count = state.items.filter(group.matches).length;
      const target = document.querySelector(`[data-count="${group.id}"]`);
      if (target) target.textContent = String(count);
    }
  }

  function render() {
    const term = searchable(state.search.trim());
    const matchesSearch = state.items.filter((item) => searchable(item.name).includes(term));
    for (const group of menuGroups) {
      const count = matchesSearch.filter(group.matches).length;
      const button = document.querySelector(`[data-scroll-group="${group.id}"]`);
      if (button) {
        button.hidden = count === 0;
        const badge = button.querySelector('[data-count]');
        if (badge) badge.textContent = String(count);
      }
    }
    status.textContent = '';
    if (!matchesSearch.length) {
      sections.innerHTML = `<div class="menu-empty"><i class="bi bi-emoji-smile"></i><strong>${term ? 'Không tìm thấy món phù hợp' : 'Thực đơn đang được cập nhật'}</strong><span>${term ? 'Thử tìm bằng từ khóa khác nhé.' : 'Các món sẽ sớm được phục vụ.'}</span></div>`;
      return;
    }

    sections.innerHTML = menuGroups.map((group) => {
      const items = matchesSearch.filter(group.matches);
      if (!items.length) return '';
      const cards = items.map((item) => {
        const composition = Array.isArray(item.comboItems) ? item.comboItems.map((part) => `${escape(part.item?.name || 'Món ăn')} × ${Number(part.quantity) || 1}`).join(' · ') : '';
        return `
          <article class="menu-card">
            <img class="menu-card-image" src="${escape(safeImageUrl(item.imageUrl))}" alt="${escape(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${placeholder}'">
            <div class="menu-card-info">
              <span class="menu-card-type">${escape(group.title)}</span>
              <h3>${escape(item.name || group.title)}</h3>
              ${composition ? `<p class="menu-card-description">${composition}</p>` : ''}
              <strong class="menu-card-price">${escape(fmt.currency(item.price))}</strong>
            </div>
          </article>`;
      }).join('');
      return `
        <section class="menu-section" id="menu-group-${group.id}" aria-labelledby="menu-title-${group.id}">
          <div class="menu-section-heading">
            <div><span class="menu-section-eyebrow"><i class="bi ${group.icon}"></i> ${group.eyebrow}</span><h2 id="menu-title-${group.id}">${group.title}</h2></div>
            <span class="menu-section-count">${items.length} món</span>
          </div>
          <div class="menu-grid">${cards}</div>
        </section>`;
    }).join('');
  }

  async function load() {
    status.textContent = 'Đang tải thực đơn...';
    sections.innerHTML = '';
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
    const button = event.target.closest('[data-scroll-group]');
    if (!button) return;
    document.querySelectorAll('[data-scroll-group]').forEach((tab) => tab.classList.toggle('is-active', tab === button));
    const target = document.getElementById(`menu-group-${button.dataset.scrollGroup}`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  paymentOverlay.addEventListener('click', (event) => {
    if (event.target.closest('.customer-payment-continue')) closePayment('', true);
    else if (event.target.closest('[data-close-payment]')) closePayment('', false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !paymentOverlay.hidden) closePayment('', false);
  });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      document.querySelectorAll('[data-scroll-group]').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.scrollGroup === visible.target.id.replace('menu-group-', ''));
      });
    }, { rootMargin: '-20% 0px -65% 0px', threshold: [0, 0.2, 0.5] });
    const observeSections = () => {
      observer.disconnect();
      sections.querySelectorAll('.menu-section').forEach((section) => observer.observe(section));
    };
    const renderSections = render;
    render = function () {
      renderSections();
      observeSections();
    };
  }
  search.addEventListener('input', () => { state.search = search.value; render(); });
  connectCustomerDisplay();
  load();
})();
