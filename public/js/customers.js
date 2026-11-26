(function () {
  'use strict';

  const { fmt, ui, http, util, formModal } = window.OF;
  const h = fmt.escapeHTML;
  const PAGE_SIZE = 100;
  const MAX_PAGES = 20;
  const MEMBER_CHECKOUT_DRAFT_KEY = 'orderflow_checkout_member_draft';
  const MEMBER_CHECKOUT_NOTICE_KEY = 'orderflow_checkout_member_notice';
  const TIER_LABEL = { SILVER: 'Bạc', GOLD: 'Vàng', PLATINUM: 'Bạch kim' };
  const state = { customers: [], tab: 'ALL', sort: 'spent', search: '', error: '', truncated: false, totalOrders: 0 };
  const $ = (id) => document.getElementById(id);

  function normalizePhone(value) {
    const digits = String(value || '').replace(/\D/g, '');
    return digits.startsWith('84') && digits.length === 11 ? `0${digits.slice(2)}` : digits;
  }

  async function fetchAllOrders() {
    const orders = [];
    let page = 1;
    let totalPages = 1;
    let total = 0;
    do {
      const result = await http.get('/orders', { page, limit: PAGE_SIZE, sortBy: 'createdAt', order: 'DESC' });
      const list = Array.isArray(result) ? result : result?.data || [];
      orders.push(...list);
      totalPages = Number(result?.meta?.totalPages || 1);
      total = Number(result?.meta?.total || orders.length);
      $('tableFooter').textContent = `Đang tải dữ liệu đơn... ${orders.length}/${total}`;
      page += 1;
    } while (page <= totalPages && page <= MAX_PAGES);
    return { orders, total, truncated: page <= totalPages };
  }

  function buildCustomers(customers, orders, tables) {
    const orderMap = new Map(customers.map((customer) => [customer.id, {
      ...customer, orders: [], served: 0, cancelled: 0, spent: 0, lastAt: null,
      dishes: new Map(), reservation: null,
    }]));
    const byPhone = new Map([...orderMap.values()].map((customer) => [normalizePhone(customer.phone), customer]));

    orders.forEach((order) => {
      const customer = orderMap.get(order.customerId);
      if (!customer) return;
      customer.orders.push(order);
      if (order.status === 'SERVED') {
        customer.served += 1;
        customer.spent += Number(order.totalAmount) || 0;
      }
      if (order.status === 'CANCELLED') customer.cancelled += 1;
      const created = new Date(order.createdAt).getTime();
      if (!customer.lastAt || created > customer.lastAt) customer.lastAt = created;
      if (order.status !== 'CANCELLED') {
        (order.items || []).forEach((item) => customer.dishes.set(item.name, (customer.dishes.get(item.name) || 0) + (Number(item.quantity) || 0)));
      }
    });

    tables.forEach((table) => {
      if (!table.customerPhone || !['RESERVED', 'OCCUPIED'].includes(table.status)) return;
      const customer = byPhone.get(normalizePhone(table.customerPhone));
      if (customer && table.status === 'RESERVED') {
        customer.reservation = { tableNumber: table.tableNumber, at: table.reservationAt, partySize: table.partySize };
      }
    });

    return [...orderMap.values()].map((customer) => {
      const favorite = [...customer.dishes.entries()].sort((a, b) => b[1] - a[1])[0];
      return { ...customer, favorite: favorite ? `${favorite[0]} (×${favorite[1]})` : '' };
    });
  }

  async function load() {
    util.setLoading(true);
    try {
      const [customers, orderResult, tables] = await Promise.all([
        http.get('/customers'),
        fetchAllOrders(),
        http.get('/tables').catch(() => []),
      ]);
      state.customers = buildCustomers(
        Array.isArray(customers) ? customers : [],
        orderResult.orders,
        Array.isArray(tables) ? tables : [],
      );
      state.truncated = orderResult.truncated;
      state.totalOrders = orderResult.total;
      state.error = '';
    } catch (error) {
      state.customers = [];
      state.error = error.message || 'Không tải được danh sách thành viên.';
    } finally {
      util.setLoading(false);
    }
    render();
  }

  function filtered() {
    const keyword = util.normalize(state.search);
    const list = state.customers.filter((customer) => {
      if (state.tab !== 'ALL' && customer.tier !== state.tab) return false;
      if (!keyword) return true;
      return [customer.name, customer.phone].map(util.normalize).some((value) => value.includes(keyword));
    });
    const sorters = {
      spent: (a, b) => b.spent - a.spent,
      orders: (a, b) => b.orders.length - a.orders.length,
      recent: (a, b) => (b.lastAt || 0) - (a.lastAt || 0),
      name: (a, b) => a.name.localeCompare(b.name, 'vi'),
      points: (a, b) => b.lifetimePoints - a.lifetimePoints,
    };
    return list.sort(sorters[state.sort] || sorters.spent);
  }

  function renderStats() {
    const all = state.customers;
    $('statSilver').textContent = all.filter((customer) => customer.tier === 'SILVER').length;
    $('statGold').textContent = all.filter((customer) => customer.tier === 'GOLD').length;
    $('statPlatinum').textContent = all.filter((customer) => customer.tier === 'PLATINUM').length;
    $('countAll').textContent = all.length;
    $('countSilver').textContent = all.filter((customer) => customer.tier === 'SILVER').length;
    $('countGold').textContent = all.filter((customer) => customer.tier === 'GOLD').length;
    $('countPlatinum').textContent = all.filter((customer) => customer.tier === 'PLATINUM').length;
  }

  function progressMarkup(customer) {
    const nextTier = customer.nextTier ? TIER_LABEL[customer.nextTier] : null;
    const progressText = nextTier
      ? `Còn ${Number(customer.pointsToNextTier).toLocaleString('vi-VN')} điểm lên ${nextTier}`
      : 'Đã đạt hạng cao nhất';
    return `
      <div class="customer-tier-progress tier-card-${h(customer.tier.toLowerCase())}">
        <div class="customer-tier-top">
          <span class="customer-tier-badge"><i class="bi ${customer.tier === 'PLATINUM' ? 'bi-gem' : 'bi-award-fill'}"></i> ${h(customer.tierLabel)}</span>
          <strong>${Number(customer.lifetimePoints).toLocaleString('vi-VN')} điểm hạng</strong>
        </div>
        <div class="customer-tier-track"><span class="tier-${h(customer.tier.toLowerCase())}" style="width:${Math.max(0, Math.min(100, Number(customer.progressPercent) || 0))}%"></span></div>
        <small><i class="bi bi-arrow-up-right"></i> ${h(progressText)}</small>
      </div>`;
  }

  function membershipCardMarkup(customer, memberPoints) {
    const tierClass = customer.tier.toLowerCase();
    const nextTier = customer.nextTier ? TIER_LABEL[customer.nextTier] : null;
    const progressText = nextTier
      ? `Còn ${Number(customer.pointsToNextTier).toLocaleString('vi-VN')} điểm để lên ${nextTier}`
      : 'Bạn đã đạt hạng thành viên cao nhất';
    const icon = customer.tier === 'PLATINUM' ? 'bi-gem' : 'bi-award-fill';

    return `
      <section class="customer-membership-card member-card-${h(tierClass)}">
        <div class="member-card-top">
          <span class="member-card-brand"><i class="bi bi-shop-window"></i> ORDERFLOW <small>THÀNH VIÊN</small></span>
          <span class="member-card-icon"><i class="bi ${icon}"></i></span>
        </div>
        <div class="member-card-person">
          <span>THẺ KHÁCH HÀNG THÂN THIẾT</span>
          <strong>${h(customer.name)}</strong>
          <small><i class="bi bi-telephone"></i> ${h(customer.phone)}</small>
        </div>
        <div class="member-card-rank">
          <strong>Hạng ${h(customer.tierLabel)}</strong>
          <div class="member-card-point-balances">
            <span><small>ĐIỂM HẠNG</small><b>${Number(customer.lifetimePoints).toLocaleString('vi-VN')}</b></span>
            <span><small>ĐIỂM THÀNH VIÊN</small><b>${memberPoints == null ? '—' : Number(memberPoints).toLocaleString('vi-VN')}</b></span>
          </div>
        </div>
        <div class="member-card-track"><span style="width:${Math.max(0, Math.min(100, Number(customer.progressPercent) || 0))}%"></span></div>
        <div class="member-card-footer">
          <span>${h(progressText)}</span>
          <small>Điểm hạng chỉ tăng · Điểm thành viên dùng đổi ưu đãi</small>
        </div>
      </section>`;
  }

  function renderRow(customer) {
    const reservation = customer.reservation;
    return `
      <tr>
        <td><div class="pg-cell-main"><div class="pg-avatar ${customer.tier === 'PLATINUM' ? 'purple' : ''}">${h(util.initial(customer.name))}</div><div><strong>${h(customer.name)}</strong><small>${h(customer.phone)}</small></div></div></td>
        <td>${progressMarkup(customer)}</td>
        <td class="center"><strong>${customer.orders.length}</strong></td>
        <td class="center">${customer.served} / <span style="color:var(--red)">${customer.cancelled}</span></td>
        <td class="num"><strong>${h(fmt.currency(customer.spent))}</strong></td>
        <td class="pg-muted">${customer.lastAt ? h(fmt.dateTime(customer.lastAt)) : '--'}</td>
        <td>${customer.favorite ? h(customer.favorite) : '<span class="pg-muted">--</span>'}</td>
        <td>${reservation ? `<span class="pg-badge pg-badge-info">Bàn ${h(reservation.tableNumber)} · ${h(util.time(reservation.at))}</span>` : '<span class="pg-muted">--</span>'}</td>
        <td><div class="pg-row-actions"><button type="button" class="pg-icon-btn" data-action="detail" data-id="${h(customer.id)}" title="Xem chi tiết" aria-label="Xem chi tiết"><i class="bi bi-eye"></i></button></div></td>
      </tr>`;
  }

  function render() {
    renderStats();
    const body = $('customerBody');
    const footer = $('tableFooter');
    if (state.error) {
      body.innerHTML = `<tr><td colspan="9">${util.errorState(h(state.error))}</td></tr>`;
      footer.textContent = '';
      return;
    }
    const list = filtered();
    if (!list.length) {
      const filtering = state.search || state.tab !== 'ALL';
      body.innerHTML = `<tr><td colspan="9">${util.emptyState(filtering ? 'Không tìm thấy khách hàng' : 'Chưa có khách hàng thành viên', filtering ? 'Thử đổi bộ lọc hoặc từ khóa tìm kiếm.' : 'Thêm thành viên tại đây hoặc nhập tên và số điện thoại khi tạo đơn.', 'bi-people')}</td></tr>`;
      footer.textContent = '';
      return;
    }
    body.innerHTML = list.map(renderRow).join('');
    footer.textContent = `Hiển thị ${list.length} / ${state.customers.length} thành viên` + (state.truncated ? ` · thống kê đơn trong ${MAX_PAGES * PAGE_SIZE} đơn gần nhất` : '');
  }

  function customerForm({ name = '', phone = '', checkoutReturnUrl = '' } = {}) {
    formModal({
      title: 'Thêm khách hàng thành viên',
      size: 'sm',
      submitText: 'Thêm thành viên',
      html: `
        <label class="pg-field"><span>Họ tên *</span><input class="pg-input" name="name" maxlength="150" required placeholder="Nguyễn Văn A" value="${h(name)}"></label>
        <label class="pg-field"><span>Số điện thoại *</span><input class="pg-input" name="phone" type="tel" maxlength="24" required placeholder="09xxxxxxxx" value="${h(phone)}"></label>
        <p class="pg-muted">Thành viên mới bắt đầu ở hạng Bạc. Điểm tích lũy không bị trừ khi sử dụng dịch vụ.</p>`,
      async onSubmit(form) {
        const data = new FormData(form);
        const name = String(data.get('name') || '').trim();
        const phone = String(data.get('phone') || '').trim();
        if (!name || !phone) throw new Error('Vui lòng nhập họ tên và số điện thoại.');
        const customer = await http.post('/customers', { name, phone });
        if (checkoutReturnUrl.startsWith('/order-create.html')) {
          try {
            const checkoutDraft = JSON.parse(sessionStorage.getItem(MEMBER_CHECKOUT_DRAFT_KEY) || '{}');
            checkoutDraft.customerName = customer.name || name;
            checkoutDraft.customerPhone = customer.phone || phone;
            checkoutDraft.customerMode = 'NEW';
            sessionStorage.setItem(MEMBER_CHECKOUT_DRAFT_KEY, JSON.stringify(checkoutDraft));
            sessionStorage.setItem(MEMBER_CHECKOUT_NOTICE_KEY, customer.name || name);
          } catch { /* Storage may be unavailable. */ }
          window.location.assign(checkoutReturnUrl);
          return;
        }
        ui.toast(`Đã thêm thành viên ${name}.`);
        await load();
      },
    });
  }

  async function showDetail(customer) {
    let rewardInfo = { availablePoints: null, rewards: [], vouchers: [] };
    try { rewardInfo = await http.get(`/promotions/rewards/${encodeURIComponent(customer.id)}`); } catch { /* Keep member details visible if promotions are unavailable. */ }
    const recent = [...customer.orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 20);
    const modal = ui.openModal({
      title: customer.name,
      size: 'lg',
      html: `
        ${membershipCardMarkup(customer, rewardInfo.availablePoints)}
        <div class="pg-kv">
          <div><span>Số đơn đã tạo</span><strong>${customer.orders.length}</strong></div>
          <div><span>Tổng chi tiêu đã phục vụ</span><strong>${h(fmt.currency(customer.spent))}</strong></div>
        </div>
        <section class="customer-rewards-panel">
          <div class="customer-rewards-heading"><div><h3><i class="bi bi-ticket-perforated"></i> Ưu đãi thành viên</h3><p>Điểm thành viên có thể đổi: <strong>${rewardInfo.availablePoints == null ? 'Chưa tải' : Number(rewardInfo.availablePoints).toLocaleString('vi-VN')}</strong></p></div></div>
          ${rewardInfo.rewards?.length ? `<div class="customer-reward-list">${rewardInfo.rewards.map((reward) => `<article class="customer-reward-option"><div><strong>${h(reward.name)}</strong><span>Đổi ${Number(reward.pointsCost).toLocaleString('vi-VN')} điểm · Mã giảm ${Number(reward.rewardDiscountPercent)}%</span>${reward.description ? `<small>${h(reward.description)}</small>` : ''}</div><button type="button" data-redeem-promotion="${h(reward.id)}" ${reward.canRedeem ? '' : 'disabled'}>Đổi điểm</button></article>`).join('')}</div>` : '<p class="customer-rewards-empty">Chưa có chương trình đổi điểm đang áp dụng.</p>'}
          ${rewardInfo.vouchers?.length ? `<div class="customer-voucher-list"><strong>Mã ưu đãi của khách</strong>${rewardInfo.vouchers.map((voucher) => `<div class="customer-voucher-row ${voucher.status === 'USED' ? 'is-used' : ''}"><code>${h(voucher.code)}</code><span>Giảm ${Number(voucher.discountPercent)}% · ${voucher.status === 'USED' ? 'Đã sử dụng' : 'Chưa sử dụng'}</span>${voucher.status === 'AVAILABLE' ? '<small>Dùng mã này tại màn hình thanh toán.</small>' : ''}</div>`).join('')}</div>` : ''}
        </section>
        <h3 class="detail-title">Đơn hàng gần đây ${recent.length < customer.orders.length ? `(${recent.length}/${customer.orders.length})` : ''}</h3>
        ${recent.length ? `<div class="pg-table-wrap pg-scroll"><table class="pg-table"><thead><tr><th>Thời gian</th><th>Bàn / Loại đơn</th><th>Trạng thái</th><th class="num">Tổng tiền</th></tr></thead><tbody>${recent.map((order) => `<tr><td class="pg-muted">${h(fmt.dateTime(order.createdAt))}</td><td>${h(order.orderType === 'Takeaway' ? 'Mang về' : `Bàn ${order.tableNumber || '--'}`)}</td><td>${h(STATUS_LABEL[order.status] || order.status)}</td><td class="num"><strong>${h(fmt.currency(order.totalAmount))}</strong></td></tr>`).join('')}</tbody></table></div>` : '<p class="pg-muted">Thành viên chưa có đơn hàng.</p>'}`,
    });
    modal.body.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-redeem-promotion]');
      if (!button || button.disabled) return;
      button.disabled = true;
      try {
        const voucher = await http.post(`/promotions/${encodeURIComponent(button.dataset.redeemPromotion)}/redeem`, { customerId: customer.id });
        ui.toast(`Đổi điểm thành công. Mã giảm giá: ${voucher.code}`);
        modal.close();
        await load();
        await showDetail(customer);
      } catch (error) {
        ui.toast(error.message || 'Không đổi được điểm lúc này.', 'error');
        button.disabled = false;
      }
    });
  }

  const STATUS_LABEL = { PENDING: 'Chờ xác nhận', PREPARING: 'Đang chế biến', READY: 'Sẵn sàng', SERVED: 'Đã phục vụ', CANCELLED: 'Đã hủy' };

  function bind() {
    $('pageTabs').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-tab]');
      if (!tab) return;
      state.tab = tab.dataset.tab;
      document.querySelectorAll('#pageTabs .tab-button').forEach((button) => button.classList.toggle('active', button === tab));
      render();
    });
    $('sortCustomers').addEventListener('change', (event) => { state.sort = event.target.value; render(); });
    $('refreshButton').addEventListener('click', load);
    $('addCustomerButton').addEventListener('click', customerForm);
    $('customerBody').addEventListener('click', (event) => {
      const button = event.target.closest('[data-action="detail"]');
      if (button) {
        const customer = state.customers.find((item) => item.id === button.dataset.id);
        if (customer) showDetail(customer);
      }
    });
    util.onSearch((query) => { state.search = query; render(); });
  }

  bind();
  load();

  if (new URLSearchParams(window.location.search).get('createForCheckout') === '1') {
    try {
      const draft = JSON.parse(sessionStorage.getItem(MEMBER_CHECKOUT_DRAFT_KEY) || 'null');
      if (draft?.returnUrl?.startsWith('/order-create.html')) {
        customerForm({
          name: draft.customerName || '',
          phone: draft.customerPhone || '',
          checkoutReturnUrl: draft.returnUrl,
        });
      } else {
        ui.toast('Không tìm thấy đơn tạm để quay lại thanh toán.', 'error');
      }
    } catch {
      ui.toast('Không thể mở biểu mẫu thành viên cho đơn này.', 'error');
    }
  }
})();
