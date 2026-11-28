(function () {
  'use strict';

  const { fmt, http, ui, util } = window.OF;
  const h = fmt.escapeHTML;
  const params = new URLSearchParams(window.location.search);
  const MEMBER_CHECKOUT_DRAFT_KEY = 'orderflow_checkout_member_draft';
  const MEMBER_CHECKOUT_NOTICE_KEY = 'orderflow_checkout_member_notice';
  const requestedType = params.get('orderType');
  let orderType = requestedType === 'Takeaway' ? 'Takeaway' : 'Dine-in';
  let tableNumber = params.get('tableNumber') || '';
  const resumeId = params.get('resume');
  const state = {
    items: [],
    promotions: [],
    cart: new Map(),
    cartNotes: new Map(),
    category: 'FOOD',
    customerName: '',
    customerPhone: '',
    member: null,
    memberMatches: [],
    memberSelected: false,
    customerMode: 'MEMBER',
    autoSelectMember: false,
    paymentMethod: '',
    promotionCode: '',
    memberRewards: null,
    appliedReward: null,
    order: null,
  };
  let memberLookupTimer = null;
  let memberLookupVersion = 0;
  let memberRewardsVersion = 0;
  let qrRequestVersion = 0;
  const $ = (id) => document.getElementById(id);

  function normalizeCategory(category) {
    const value = String(category || '').trim().toLocaleLowerCase('vi');
    return ['drink', 'drinks', 'beverage', 'beverages', 'đồ uống', 'do uong'].includes(value)
      ? 'DRINK'
      : 'FOOD';
  }

  function renderMemberPreview(message = '') {
    const preview = $('customerMemberPreview');
    if (!preview) return;
    const phoneField = $('customerPhoneField');
    if (phoneField) phoneField.hidden = state.customerMode === 'MEMBER' && state.memberSelected;
    renderMemberRewards();
    preview.hidden = !message && !state.member && !state.memberMatches.length;
    if (state.member) {
      const member = state.member;
      if (!state.memberSelected) {
        preview.innerHTML = `
          <button type="button" class="checkout-member-result" data-select-member>
            <span><strong>${h(member.name)}</strong><small>${h(member.phone)} · Hạng ${h(member.tierLabel)}</small></span>
            <span>Chọn khách này <i class="bi bi-chevron-right"></i></span>
          </button>`;
      } else {
        const nextTierLabel = { GOLD: 'Vàng', PLATINUM: 'Bạch kim' }[member.nextTier];
        const progress = member.nextTier
          ? `Còn ${Number(member.pointsToNextTier).toLocaleString('vi-VN')} điểm lên ${nextTierLabel}`
          : 'Đã đạt hạng cao nhất';
        const canAttach = Boolean(state.order && state.order.customerId !== member.id);
        preview.innerHTML = `
          <div class="checkout-member-selected">
            <strong><i class="bi bi-person-check"></i> ${h(member.name)} · ${h(member.phone)}</strong>
            <span>Điểm hạng: ${Number(member.lifetimePoints).toLocaleString('vi-VN')} (chỉ tăng) · Điểm thành viên: ${state.memberRewards?.availablePoints == null ? 'đang tải' : Number(state.memberRewards.availablePoints).toLocaleString('vi-VN')} · ${h(progress)}</span>
            <div class="checkout-member-progress"><span style="width:${Math.max(0, Math.min(100, Number(member.progressPercent) || 0))}%"></span></div>
            <div class="checkout-member-actions">
              <button type="button" data-change-member>Đổi khách hàng</button>
              ${canAttach ? '<button type="button" data-attach-member><i class="bi bi-person-check"></i> Gắn vào đơn</button>' : ''}
            </div>
          </div>`;
      }
    } else if (state.memberMatches.length) {
      preview.innerHTML = `
        <strong>Tìm thấy ${state.memberMatches.length} khách hàng</strong>
        ${state.memberMatches.slice(0, 8).map((member) => `
          <button type="button" class="checkout-member-result" data-select-member="${h(member.id)}">
            <span><strong>${h(member.name)}</strong><small>${h(member.phone)} · Hạng ${h(member.tierLabel || 'Bạc')}</small></span>
            <span>Chọn khách này <i class="bi bi-chevron-right"></i></span>
          </button>`).join('')}
        ${state.memberMatches.length > 8 ? '<small>Nhập thêm số điện thoại để thu hẹp kết quả.</small>' : ''}`;
    } else {
      preview.innerHTML = message ? `<span>${h(message)}</span>` : '';
    }
    updateCreateOrderButton();
  }

  function renderMemberRewards() {
    const panel = $('checkoutRewardsPanel');
    const balance = $('checkoutRewardsBalance');
    const content = $('checkoutRewardsContent');
    if (!panel || !balance || !content) return;
    const visible = state.customerMode === 'MEMBER' && state.memberSelected && Boolean(state.member);
    panel.hidden = !visible;
    if (!visible) return;
    if (!state.memberRewards) {
      balance.textContent = '';
      content.innerHTML = '<span class="checkout-rewards-muted">Đang tải ưu đãi thành viên…</span>';
      return;
    }
    if (state.memberRewards.error) {
      balance.textContent = 'Chưa tải được điểm';
      content.innerHTML = `<span class="checkout-rewards-muted">${h(state.memberRewards.error)}</span>`;
      return;
    }

    const { availablePoints = 0, rewards = [], vouchers = [] } = state.memberRewards;
    const availableVouchers = vouchers.filter((voucher) => voucher.status === 'AVAILABLE');
    balance.textContent = `${Number(availablePoints).toLocaleString('vi-VN')} điểm thành viên khả dụng`;
    const offerCards = rewards.length ? rewards.map((reward) => {
      const current = state.promotionCode && availableVouchers.find((voucher) => voucher.code === state.promotionCode);
      const selected = current && current.promotionId === reward.id;
      const remaining = Math.max(0, Number(reward.pointsCost) - Number(availablePoints));
      return `<article class="checkout-reward-option">
        <div><strong>${h(reward.name)}</strong><span>${h(reward.description || `Giảm ${Number(reward.rewardDiscountPercent)}%`)}</span></div>
        <div class="checkout-reward-cost"><b>${Number(reward.pointsCost).toLocaleString('vi-VN')} điểm</b><span>Giảm ${Number(reward.rewardDiscountPercent)}%</span></div>
        <button type="button" data-redeem-promotion="${h(reward.id)}" ${!reward.canRedeem || selected ? 'disabled' : ''}>
          ${selected ? 'Đang áp dụng' : reward.canRedeem ? 'Đổi điểm và dùng mã' : `Còn thiếu ${remaining.toLocaleString('vi-VN')} điểm`}
        </button>
      </article>`;
    }).join('') : '<span class="checkout-rewards-muted">Hiện chưa có ưu đãi đổi điểm.</span>';

    const voucherCards = availableVouchers.length ? `
      <div class="checkout-available-vouchers">
        <strong>Mã đã đổi còn sử dụng</strong>
        ${availableVouchers.map((voucher) => `<button type="button" data-use-voucher="${h(voucher.code)}" class="${state.promotionCode === voucher.code ? 'is-selected' : ''}">
          <span><b>${h(voucher.code)}</b><small>${Number(voucher.discountPercent)}% · đã dùng ${Number(voucher.pointsSpent).toLocaleString('vi-VN')} điểm</small></span>
          <span>${state.promotionCode === voucher.code ? 'Đang áp dụng' : 'Dùng mã này'}</span>
        </button>`).join('')}
      </div>` : '';
    content.innerHTML = `${offerCards}${voucherCards}`;
  }

  async function loadMemberRewards() {
    if (!state.member || !state.memberSelected) return;
    const memberId = state.member.id;
    const version = ++memberRewardsVersion;
    state.memberRewards = null;
    renderMemberRewards();
    try {
      const rewards = await http.get(`/promotions/rewards/${encodeURIComponent(memberId)}`);
      if (version !== memberRewardsVersion || String(state.member?.id) !== String(memberId)) return;
      state.memberRewards = rewards;
      renderMemberPreview();
    } catch (error) {
      if (version !== memberRewardsVersion) return;
      state.memberRewards = { availablePoints: null, rewards: [], vouchers: [], error: error.message || 'Không tải được ưu đãi điểm.' };
      renderMemberPreview();
    }
  }

  async function redeemMemberReward(promotionId) {
    const reward = state.memberRewards?.rewards?.find((item) => String(item.id) === String(promotionId));
    if (!reward || !state.member || !state.memberSelected || !reward.canRedeem) return;
    const customerId = state.member.id;
    const confirmed = await ui.confirmDialog({
      title: 'Đổi điểm lấy ưu đãi?',
      message: `Dùng ${Number(reward.pointsCost).toLocaleString('vi-VN')} điểm để đổi mã giảm ${Number(reward.rewardDiscountPercent)}%. Nếu chưa thanh toán đơn này, mã vẫn được giữ để dùng cho lần sau.`,
      confirmText: 'Đổi điểm và dùng mã',
      cancelText: 'Để sau',
    });
    if (!confirmed) return;
    if (!state.memberSelected || String(state.member?.id) !== String(customerId)) return;
    const buttons = document.querySelectorAll('[data-redeem-promotion]');
    buttons.forEach((button) => { button.disabled = true; });
    try {
      const voucher = await http.post(`/promotions/${encodeURIComponent(promotionId)}/redeem`, { customerId });
      if (!state.memberSelected || String(state.member?.id) !== String(customerId)) {
        ui.toast('Mã đã đổi được lưu cho thành viên đã chọn trước đó; hãy chọn lại thành viên để sử dụng.', 'info');
        return;
      }
      state.promotionCode = String(voucher.code || '').toUpperCase();
      state.appliedReward = { ...reward, code: state.promotionCode };
      await loadMemberRewards();
      ui.toast(`Đã đổi điểm. Mã ${state.promotionCode} sẽ được áp dụng khi tạo đơn.`, 'success');
    } catch (error) {
      ui.toast(error.message || 'Không đổi được điểm lúc này.', 'error');
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  function updateCreateOrderButton() {
    const button = $('createPaymentOrder');
    if (button) button.disabled = !(state.paymentMethod && state.cart.size > 0);
  }

  function rewardMessage(order) {
    if (!state.member || !state.memberSelected) return '';
    const points = Math.floor((Number(order.subtotalAmount) || 0) / 100);
    return `<p class="checkout-member-reward">Sau khi thanh toán, đơn sẽ cộng ${points.toLocaleString('vi-VN')} điểm hạng và ${points.toLocaleString('vi-VN')} điểm thành viên.</p>`;
  }

  function orderBenefitsMarkup(order) {
    const rows = [];
    if (Number(order.discountAmount) > 0) {
      rows.push(`<p class="payment-benefit"><i class="bi bi-tag-fill"></i> Đã giảm ${h(fmt.currency(order.discountAmount))}${order.promotionSummary ? ` · ${h(order.promotionSummary)}` : ''}</p>`);
    }
    if (order.giftDescription) rows.push(`<p class="payment-benefit gift"><i class="bi bi-gift-fill"></i> Quà tặng: ${h(order.giftDescription)}</p>`);
    return rows.join('');
  }

  async function lookupMember(phoneValue, version) {
    const digits = String(phoneValue || '').replace(/\D/g, '');
    if (digits.length < 3) {
      state.member = null;
      state.memberMatches = [];
      state.memberSelected = false;
      renderMemberPreview(digits ? 'Nhập ít nhất 3 số để tìm khách hàng.' : '');
      return;
    }
    try {
      const previousMemberId = state.member?.id;
      const preserveSelection = state.memberSelected;
      const autoSelect = state.autoSelectMember && state.customerMode === 'NEW';
      const result = await http.get('/customers', { q: digits });
      if (version !== memberLookupVersion) return;
      const members = Array.isArray(result) ? result : Array.isArray(result?.data) ? result.data : [];
      state.memberMatches = members;
      const exactMember = members.find((member) => String(member.phone || '').replace(/\D/g, '') === digits);
      state.member = autoSelect || preserveSelection ? (exactMember || members.find((member) => member.id === previousMemberId) || null) : null;
      state.memberSelected = Boolean(state.member && (autoSelect || (preserveSelection && previousMemberId === state.member.id)));
      state.autoSelectMember = false;
      if (state.member) {
        if (state.memberSelected) {
          state.customerName = state.member.name;
          $('customerName').value = state.member.name;
        }
        if (autoSelect && state.memberSelected) setCustomerMode('MEMBER', { reset: false });
        renderMemberPreview();
        if (state.memberSelected) loadMemberRewards();
      } else if (members.length) {
        renderMemberPreview();
      } else {
        renderMemberPreview('Không tìm thấy thành viên bằng số điện thoại này. Chọn “Khách hàng mới” để đăng ký.');
      }
    } catch {
      if (version === memberLookupVersion) {
        state.member = null;
        state.memberMatches = [];
        renderMemberPreview('Không tìm được hồ sơ lúc này; tên và số điện thoại vẫn được lưu cùng đơn.');
      }
    }
  }

  function goToCreateMember() {
    const returnUrl = new URL(window.location.href);
    returnUrl.searchParams.set('memberReturn', '1');
    const draft = {
      returnUrl: `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`,
      customerName: state.customerName,
      customerPhone: state.customerPhone,
      cart: [...state.cart.entries()],
      cartNotes: [...state.cartNotes.entries()],
      category: state.category,
      paymentMethod: state.paymentMethod,
      promotionCode: state.promotionCode,
      customerMode: 'NEW',
    };
    try {
      sessionStorage.setItem(MEMBER_CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      ui.toast('Không lưu được đơn tạm để mở trang thành viên.', 'error');
      return;
    }
    window.location.assign('/customers.html?createForCheckout=1');
  }

  function setCustomerMode(mode, { reset = true } = {}) {
    state.customerMode = mode === 'NEW' ? 'NEW' : 'MEMBER';
    if (reset) {
      const switchingFromSelectedMember = state.memberSelected;
      state.member = null;
      state.memberMatches = [];
      state.memberSelected = false;
      state.memberRewards = null;
      state.appliedReward = null;
      memberRewardsVersion += 1;
      state.autoSelectMember = false;
      state.customerName = '';
      $('customerName').value = '';
      if (state.customerMode === 'NEW' && switchingFromSelectedMember) {
        state.customerPhone = '';
        $('customerPhone').value = '';
      }
      renderMemberPreview();
    }
    $('memberSearchPanel').hidden = state.customerMode !== 'MEMBER';
    $('newCustomerPanel').hidden = state.customerMode !== 'NEW';
    document.querySelectorAll('[data-customer-mode]').forEach((button) => {
      const active = button.dataset.customerMode === state.customerMode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    updateCreateOrderButton();
    if (reset && state.customerMode === 'MEMBER' && state.customerPhone.replace(/\D/g, '').length >= 3) {
      const version = ++memberLookupVersion;
      lookupMember(state.customerPhone, version);
    }
  }

  function selectMember(memberId) {
    if (memberId) state.member = state.memberMatches.find((member) => String(member.id) === String(memberId)) || null;
    if (!state.member) return;
    state.memberSelected = true;
    state.customerName = state.member.name;
    state.customerPhone = state.member.phone;
    $('customerName').value = state.member.name;
    $('customerPhone').value = state.member.phone;
    renderMemberPreview();
    loadMemberRewards();
  }

  async function attachMemberToOrder() {
    if (!state.order || !state.member) return;
    try {
      state.order = await http.patch(`/orders/${encodeURIComponent(state.order.id)}/customer`, {
        customerName: state.member.name,
        customerPhone: state.member.phone,
      });
      renderMemberPreview();
      ui.toast('Đã gắn thành viên vào đơn. Điểm sẽ được cộng khi thanh toán thành công.');
    } catch (error) {
      ui.toast(error.message || 'Không thể gắn thành viên vào đơn.', 'error');
    }
  }

  function categoryItems() {
    return state.items.filter((item) => {
      if (state.category === 'COMBO') return Boolean(item.isCombo);
      if (item.isCombo) return false;
      return normalizeCategory(item.category) === state.category;
    });
  }

  function discountForItem(item) {
    const category = normalizeCategory(item.category);
    return state.promotions
      .filter((promotion) => promotion.type === 'MENU_DISCOUNT' && promotion.state === 'ACTIVE')
      .reduce((best, promotion) => {
        const target = promotion.target || 'ALL';
        const matches = target === 'ALL'
          || (target === 'COMBO' && Boolean(item.isCombo))
          || (target === 'FOOD' && !item.isCombo && category === 'FOOD')
          || (target === 'DRINK' && !item.isCombo && category === 'DRINK');
        return matches ? Math.max(best, Number(promotion.discountPercent) || 0) : best;
      }, 0);
  }

  function discountedPrice(item) {
    const price = Number(item.price) || 0;
    const percent = discountForItem(item);
    return Math.max(0, price - Math.round(price * percent / 100));
  }

  function renderMenu() {
    const grid = $('menuGrid');
    const list = categoryItems();
    if (!list.length) {
      grid.innerHTML = `<p class="checkout-cart-empty">${state.category === 'COMBO' ? 'Chưa có combo. Tạo combo trong trang Thực đơn để hiển thị tại đây.' : 'Chưa có món nào thuộc loại này.'}</p>`;
      return;
    }

    grid.innerHTML = list.map((item) => {
      const image = item.imageUrl ? util.imageSrc(item.imageUrl) : '';
      const percent = discountForItem(item);
      const price = Number(item.price) || 0;
      const finalPrice = discountedPrice(item);
      const originalPrice = item.isCombo ? Number(item.originalPrice) || 0 : price;
      const priceMarkup = item.isCombo
        ? `<span class="checkout-menu-prices"><s>${h(fmt.currency(originalPrice))}</s><strong>${h(fmt.currency(finalPrice))}</strong></span><small class="checkout-menu-composition">${(item.comboItems || []).map((part) => `${h(part.item?.name || 'Món ăn')} × ${Number(part.quantity) || 1}`).join(' · ')}</small>`
        : percent
          ? `<span class="checkout-menu-prices"><s>${h(fmt.currency(price))}</s><strong>${h(fmt.currency(finalPrice))}</strong></span>`
          : `<span>${h(fmt.currency(price))}</span>`;
      return `
        <article class="checkout-menu-card">
          ${percent ? `<span class="checkout-menu-discount">-${percent}%</span>` : ''}
          ${image ? `<img src="${h(image)}" alt="${h(item.name)}" onerror="this.hidden=true">` : '<div class="checkout-menu-placeholder"><i class="bi bi-egg-fried"></i></div>'}
          <div class="checkout-menu-info">
            <strong>${h(item.name)}</strong>
            ${priceMarkup}
          </div>
          <div class="checkout-menu-add">
            <button type="button" data-add-item="${h(item.id)}"><i class="bi bi-plus-lg"></i> Thêm</button>
          </div>
        </article>`;
    }).join('');
  }

  function renderCart() {
    const selected = [...state.cart.entries()]
      .map(([id, quantity]) => ({ item: state.items.find((item) => item.id === id), quantity }))
      .filter((row) => row.item);
    const total = selected.reduce((sum, row) => sum + discountedPrice(row.item) * row.quantity, 0);

    $('cartItems').innerHTML = selected.length
      ? selected.map(({ item, quantity }) => `
          <div class="checkout-cart-row">
            <div class="checkout-cart-item-info"><strong>${h(item.name)}</strong>
              <input type="text" class="checkout-cart-note" data-cart-note="${h(item.id)}" maxlength="255" value="${h(state.cartNotes.get(item.id) || '')}" placeholder="Ghi chú cho món (không bắt buộc)" aria-label="Ghi chú cho ${h(item.name)}">
              <div class="checkout-cart-controls">
                <button type="button" data-cart="minus" data-id="${h(item.id)}" aria-label="Giảm">−</button>
                <span>${quantity}</span>
                <button type="button" data-cart="plus" data-id="${h(item.id)}" aria-label="Tăng">+</button>
              </div>
            </div>
            <strong>${h(fmt.currency(discountedPrice(item) * quantity))}</strong>
          </div>`).join('')
      : '<p class="checkout-cart-empty">Chưa chọn món.</p>';

    $('orderTotal').textContent = fmt.currency(total);
    $('paymentTotal').textContent = fmt.currency(state.order?.totalAmount ?? total);
    $('continuePayment').disabled = selected.length === 0;
    return total;
  }

  function showPaymentInfo(order, method) {
    state.order = order;
    state.paymentMethod = method;
    $('menuStep').hidden = true;
    $('paymentStep').hidden = false;
    $('paymentTotal').textContent = fmt.currency(order.totalAmount);
    $('paymentMethodChoices').hidden = false;
    $('createPaymentOrder').hidden = true;
    $('backToMenu').hidden = true;
    $('paymentPending').hidden = false;
    document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
      radio.checked = radio.value === method;
    });

    const confirm = $('confirmPayment');
    if (method === 'CASH') {
      qrRequestVersion += 1;
      $('paymentDescription').textContent = 'Nhân viên nhận tiền mặt và xác nhận sau khi đã thu đủ.';
      $('paymentInfo').innerHTML = `
        <i class="bi bi-cash-coin" style="font-size:42px;color:var(--primary)"></i>
        <strong>Thanh toán tiền mặt</strong>
        ${orderBenefitsMarkup(order)}
        <p>Vui lòng nhận ${h(fmt.currency(order.totalAmount))} từ khách. Sau khi nhận đủ, nhân viên bấm xác nhận bên dưới.</p>
        ${rewardMessage(order)}`;
      confirm.textContent = 'Đã nhận đủ tiền mặt';
      confirm.disabled = false;
    } else {
      $('paymentDescription').textContent = 'Khách quét QR. Nhân viên xác nhận sau khi kiểm tra tiền đã vào tài khoản.';
      confirm.textContent = 'Đã nhận chuyển khoản';
      confirm.disabled = false;
      loadTransferQr(order);
    }
  }

  async function loadTransferQr(order) {
    const requestVersion = ++qrRequestVersion;
    const info = $('paymentInfo');
    const customerDisplayActions = `
      <div class="customer-display-actions">
        <button type="button" class="of-btn of-btn-sm of-btn-ghost customer-display-trigger" data-show-customer-payment><i class="bi bi-display"></i> Hiển thị QR cho khách hàng</button>
        <button type="button" class="of-btn of-btn-sm of-btn-ghost customer-display-trigger" data-hide-customer-payment><i class="bi bi-eye-slash"></i> Ẩn cửa sổ QR</button>
      </div>`;
    info.innerHTML = '<p>Đang tải mã QR thanh toán...</p>';
    try {
      const result = await http.get(`/orders/${encodeURIComponent(order.id)}/payment-qr`);
      if (requestVersion !== qrRequestVersion || state.paymentMethod !== 'TRANSFER') return;
      if (!result.configured) {
        info.innerHTML = `
          <i class="bi bi-qr-code" style="font-size:42px;color:var(--primary)"></i>
          <strong>Chưa cấu hình ảnh QR chuyển khoản</strong>
          ${orderBenefitsMarkup(order)}
          <p>Đặt ảnh QR ngân hàng tại <code>public/payment-qr.png</code> hoặc cấu hình đường dẫn bằng PAYMENT_QR_IMAGE_PATH.</p>
          <p>Khách nhập số tiền và nội dung chuyển khoản theo thông tin bên dưới.</p>
          ${rewardMessage(order)}
          <p class="payment-warning">Nhân viên chỉ xác nhận sau khi kiểm tra tiền đã vào tài khoản.</p>
          <span class="payment-amount">${h(fmt.currency(order.totalAmount))}</span>
          <span>Nội dung chuyển khoản</span><code>${h(order.code)}</code>${customerDisplayActions}`;
        return;
      }
      info.innerHTML = `
        <strong>Quét mã QR để chuyển khoản</strong>
        ${orderBenefitsMarkup(order)}
        <img src="${h(result.imageUrl)}" alt="Mã QR thanh toán">
        ${result.accountName ? `<p>Chủ tài khoản: <strong>${h(result.accountName)}</strong></p>` : ''}
        ${result.accountNumber ? `<p>Số tài khoản: <strong>${h(result.accountNumber)}</strong></p>` : ''}
        <span class="payment-amount">${h(fmt.currency(order.totalAmount))}</span>
        <span>Nhập số tiền trên và nội dung chuyển khoản</span><code>${h(order.code)}</code>
        ${rewardMessage(order)}
        <p class="payment-warning">Nhân viên xác nhận sau khi kiểm tra tiền đã vào tài khoản.</p>
        ${customerDisplayActions}`;
      const image = info.querySelector('img');
      image.addEventListener('error', () => {
        info.innerHTML = `<strong>Không tìm thấy ảnh QR tại cấu hình.</strong><p>Đặt ảnh tại public/payment-qr.png hoặc kiểm tra PAYMENT_QR_IMAGE_PATH.</p><p>Khách nhập số tiền và nội dung chuyển khoản theo thông tin bên dưới.</p><span class="payment-amount">${h(fmt.currency(order.totalAmount))}</span><code>${h(order.code)}</code>${customerDisplayActions}`;
      }, { once: true });
    } catch (error) {
      if (requestVersion !== qrRequestVersion || state.paymentMethod !== 'TRANSFER') return;
      info.innerHTML = `<p class="payment-warning">${h(error.message || 'Không tải được thông tin thanh toán.')}</p>`;
    }
  }

  async function createDraftOrder() {
    const selected = [...state.cart.entries()].map(([menuItemId, quantity]) => ({
      menuItemId,
      quantity,
      ...(state.cartNotes.get(menuItemId)?.trim() ? { note: state.cartNotes.get(menuItemId).trim() } : {}),
    }));
    const selectedMember = state.member && state.memberSelected ? state.member : null;
    return http.post('/orders', {
      orderType,
      ...(orderType === 'Dine-in' ? { tableNumber } : {}),
      ...(selectedMember ? { customerName: selectedMember.name, customerPhone: selectedMember.phone } : {}),
      paymentMethod: state.paymentMethod,
      deferPayment: true,
      ...(state.promotionCode.trim() ? { promotionCode: state.promotionCode.trim().toUpperCase() } : {}),
      items: selected,
    });
  }

  async function cancelPendingOrder() {
    const order = state.order;
    if (!order) return window.location.assign('/tables.html');
    const confirmed = await ui.confirmDialog({
      title: 'Hủy đơn chưa thanh toán?',
      message: 'Đơn sẽ bị hủy và bàn được trả về trạng thái trống.',
      confirmText: 'Hủy đơn',
      cancelText: 'Quay lại thanh toán',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await http.patch(`/orders/${encodeURIComponent(order.id)}/status`, { status: 'CANCELLED' });
      window.location.assign('/tables.html');
    } catch (error) {
      ui.toast(error.message || 'Không thể hủy đơn.', 'error');
    }
  }

  async function confirmPayment() {
    const button = $('confirmPayment');
    button.disabled = true;
    try {
      if (state.member && state.memberSelected) {
        await lookupMember(state.member.phone, ++memberLookupVersion);
        if (!state.member || !state.memberSelected) throw new Error('Không xác nhận được hồ sơ thành viên, vui lòng chọn lại.');
        if (state.order.customerId !== state.member.id) {
          state.order = await http.patch(`/orders/${encodeURIComponent(state.order.id)}/customer`, {
            customerName: state.member.name,
            customerPhone: state.member.phone,
          });
        }
      }
      const order = await http.patch(`/orders/${encodeURIComponent(state.order.id)}/payment`, {
        paymentMethod: state.paymentMethod,
      });
      try { sessionStorage.setItem('orderflow_payment_success', order.code); } catch { /* browser storage may be disabled */ }
      window.location.assign(`/receipt.html?orderId=${encodeURIComponent(order.id)}`);
    } catch (error) {
      ui.toast(error.message || 'Chưa thể xác nhận thanh toán.', 'error');
      button.disabled = false;
    }
  }

  async function changePaymentMethod(method) {
    state.paymentMethod = method;
    if (!state.order) {
      updateCreateOrderButton();
      return;
    }

    const savedOrder = state.order;
    const savedMethod = savedOrder.paymentMethod || '';
    if (method === 'CASH') {
      qrRequestVersion += 1;
      $('paymentInfo').innerHTML = '<p>Đang chuyển sang thanh toán tiền mặt...</p>';
    }
    document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => { radio.disabled = true; });
    try {
      const order = await http.patch(`/orders/${encodeURIComponent(state.order.id)}/payment-method`, {
        paymentMethod: method,
      });
      showPaymentInfo(order, method);
    } catch (error) {
      state.paymentMethod = savedMethod;
      document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
        radio.checked = radio.value === savedMethod;
      });
      if (savedMethod) showPaymentInfo(savedOrder, savedMethod);
      ui.toast(error.message || 'Không thể đổi phương thức thanh toán.', 'error');
    } finally {
      document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => { radio.disabled = false; });
    }
  }

  async function resumeOrder(id) {
    const order = await http.get(`/orders/${encodeURIComponent(id)}`);
    if (order.paymentStatus === 'PAID') {
      return window.location.assign(`/receipt.html?orderId=${encodeURIComponent(order.id)}`);
    }
    orderType = order.orderType;
    tableNumber = order.tableNumber;
    state.promotionCode = order.voucherCode || '';
    $('orderContext').innerHTML = `<i class="bi ${order.orderType === 'Takeaway' ? 'bi-bag' : 'bi-grid'}"></i><strong>${order.orderType === 'Takeaway' ? 'Mang về' : `Bàn ${h(order.tableNumber)}`}</strong>`;
    if (!state.customerName) state.customerName = order.customerName || '';
    $('customerName').value = state.customerName;
    if (!['CASH', 'TRANSFER'].includes(order.paymentMethod)) {
      $('paymentMethodChoices').hidden = false;
      $('createPaymentOrder').hidden = true;
      $('backToMenu').hidden = true;
      $('paymentPending').hidden = true;
      state.order = order;
      state.paymentMethod = '';
      $('paymentTotal').textContent = fmt.currency(order.totalAmount);
      $('paymentDescription').textContent = 'Chọn hình thức thanh toán cho đơn hàng.';
      document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => { radio.checked = false; });
      if (state.customerPhone) await lookupMember(state.customerPhone, ++memberLookupVersion);
      return;
    }
    showPaymentInfo(order, order.paymentMethod);
    if (state.customerPhone) await lookupMember(state.customerPhone, ++memberLookupVersion);
  }

  function bindMemberFields() {
    $('customerPhone').addEventListener('input', (event) => {
      state.customerPhone = event.target.value;
      state.member = null;
      state.memberMatches = [];
      state.memberSelected = false;
      state.memberRewards = null;
      state.appliedReward = null;
      memberRewardsVersion += 1;
      state.customerName = '';
      state.promotionCode = '';
      $('customerName').value = '';
      const digits = state.customerPhone.replace(/\D/g, '');
      renderMemberPreview(digits.length >= 3 ? 'Đang tìm hồ sơ thành viên...' : (digits ? 'Nhập ít nhất 3 số để tìm khách hàng.' : ''));
      updateCreateOrderButton();
      clearTimeout(memberLookupTimer);
      const version = ++memberLookupVersion;
      memberLookupTimer = setTimeout(() => lookupMember(state.customerPhone, version), 350);
    });
    $('customerPhone').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      clearTimeout(memberLookupTimer);
      lookupMember(state.customerPhone, ++memberLookupVersion);
    });
    $('customerMemberPreview').addEventListener('click', (event) => {
      const selectedMember = event.target.closest('[data-select-member]');
      if (selectedMember) selectMember(selectedMember.dataset.selectMember);
      if (event.target.closest('[data-change-member]')) {
        state.memberSelected = false;
        state.member = null;
        state.memberMatches = [];
        state.memberRewards = null;
        state.appliedReward = null;
        memberRewardsVersion += 1;
        state.customerName = '';
        state.customerPhone = '';
        state.promotionCode = '';
        $('customerName').value = '';
        $('customerPhone').value = '';
        renderMemberPreview();
      }
      if (event.target.closest('[data-attach-member]')) attachMemberToOrder();
    });
    $('checkoutRewardsContent').addEventListener('click', (event) => {
      const redeemButton = event.target.closest('[data-redeem-promotion]');
      if (redeemButton) {
        redeemMemberReward(redeemButton.dataset.redeemPromotion);
        return;
      }
      const voucherButton = event.target.closest('[data-use-voucher]');
      if (voucherButton) {
        state.promotionCode = voucherButton.dataset.useVoucher.toUpperCase();
        state.appliedReward = null;
        renderMemberRewards();
        ui.toast(`Đã chọn mã ${state.promotionCode} cho đơn hàng.`, 'success');
      }
    });
    $('customerModeChoices').addEventListener('click', (event) => {
      const button = event.target.closest('[data-customer-mode]');
      if (button) setCustomerMode(button.dataset.customerMode);
    });
    $('registerMemberButton').addEventListener('click', goToCreateMember);
  }

  async function init() {
    $('confirmPayment').addEventListener('click', confirmPayment);
    $('cancelUnpaidOrder').addEventListener('click', cancelPendingOrder);
    $('paymentInfo').addEventListener('click', async (event) => {
      const button = event.target.closest('[data-show-customer-payment], [data-hide-customer-payment]');
      if (!button || !state.order) return;
      button.disabled = true;
      try {
        const endpoint = `/orders/${encodeURIComponent(state.order.id)}/customer-display`;
        if (button.matches('[data-hide-customer-payment]')) {
          await http.delete(endpoint);
          ui.toast('Đã ẩn cửa sổ QR trên trang khách hàng.');
        } else {
          await http.post(endpoint, {});
          ui.toast('Đã hiển thị QR thanh toán trên trang khách hàng.');
        }
      } catch (error) {
        ui.toast(error.message || 'Không thể hiển thị QR cho khách hàng.', 'error');
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    });
    bindMemberFields();

    let returnedMemberDraft = null;
    if (params.get('memberReturn') === '1') {
      try {
        const savedDraft = sessionStorage.getItem(MEMBER_CHECKOUT_DRAFT_KEY);
        if (savedDraft) returnedMemberDraft = JSON.parse(savedDraft);
        sessionStorage.removeItem(MEMBER_CHECKOUT_DRAFT_KEY);
      } catch { /* Session storage may be unavailable. */ }
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('memberReturn');
      window.history.replaceState(null, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
      if (returnedMemberDraft) {
        state.customerName = returnedMemberDraft.customerName || '';
        state.customerPhone = returnedMemberDraft.customerPhone || '';
        state.cart = new Map(Array.isArray(returnedMemberDraft.cart) ? returnedMemberDraft.cart : []);
        state.cartNotes = new Map(Array.isArray(returnedMemberDraft.cartNotes) ? returnedMemberDraft.cartNotes : []);
        state.category = returnedMemberDraft.category || 'FOOD';
        state.paymentMethod = returnedMemberDraft.paymentMethod || '';
        state.promotionCode = returnedMemberDraft.promotionCode || '';
        state.customerMode = returnedMemberDraft.customerMode || 'NEW';
        state.autoSelectMember = state.customerMode === 'NEW';
        $('customerName').value = state.customerName;
        $('customerPhone').value = state.customerPhone;
      }
    }
    setCustomerMode(state.customerMode, { reset: false });

    if (orderType === 'Dine-in' && !tableNumber && !resumeId) {
      return window.location.assign('/tables.html');
    }
    $('orderContext').innerHTML = `<i class="bi ${orderType === 'Takeaway' ? 'bi-bag' : 'bi-grid'}"></i><strong>${orderType === 'Takeaway' ? 'Mang về' : `Bàn ${h(tableNumber)}`}</strong>`;
    $('paymentTotal').textContent = '0 ₫';

    if (resumeId) {
      $('menuStep').hidden = true;
      $('paymentStep').hidden = false;
      $('paymentMethodChoices').hidden = true;
      $('createPaymentOrder').hidden = true;
      $('backToMenu').hidden = true;
      $('paymentPending').hidden = false;
      try { await resumeOrder(resumeId); }
      catch (error) { ui.toast(error.message || 'Không tìm thấy đơn cần thanh toán.', 'error'); }
      return;
    }

    try {
      const [data, promotions] = await Promise.all([
        http.get('/menu?isAvailable=true'),
        http.get('/promotions').catch(() => []),
      ]);
      state.items = Array.isArray(data) ? data : [];
      state.promotions = Array.isArray(promotions) ? promotions : [];
      $('menuLoading').hidden = true;
      document.querySelectorAll('#categoryTabs button').forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.category === state.category);
      });
      renderMenu();
      renderCart();
      if (returnedMemberDraft) {
        $('customerName').value = state.customerName;
        $('customerPhone').value = state.customerPhone;
        if (state.customerPhone) await lookupMember(state.customerPhone, ++memberLookupVersion);
        document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
          radio.checked = radio.value === state.paymentMethod;
        });
        updateCreateOrderButton();
        $('menuStep').hidden = true;
        $('paymentStep').hidden = false;
        $('paymentDescription').textContent = 'Chọn hình thức thanh toán cho đơn hàng.';
        $('paymentTotal').textContent = fmt.currency(renderCart());
      }
      try {
        const notice = sessionStorage.getItem(MEMBER_CHECKOUT_NOTICE_KEY);
        if (notice) {
          sessionStorage.removeItem(MEMBER_CHECKOUT_NOTICE_KEY);
          ui.toast(`Đã tạo thẻ thành viên ${notice}; đơn hàng đã được khôi phục.`);
        }
      } catch { /* Session storage may be unavailable. */ }
    } catch (error) {
      $('menuLoading').innerHTML = `<p class="create-order-error">${h(error.message || 'Không tải được thực đơn.')}</p>`;
    }

    $('categoryTabs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-category]');
      if (!button) return;
      state.category = button.dataset.category;
      document.querySelectorAll('#categoryTabs button').forEach((tab) => tab.classList.toggle('active', tab === button));
      renderMenu();
    });
    $('menuGrid').addEventListener('click', (event) => {
      const add = event.target.closest('[data-add-item]');
      if (!add) return;
      state.cart.set(add.dataset.addItem, (state.cart.get(add.dataset.addItem) || 0) + 1);
      renderCart();
    });
    $('cartItems').addEventListener('click', (event) => {
      const button = event.target.closest('[data-cart]');
      if (!button) return;
      const current = state.cart.get(button.dataset.id) || 0;
      const next = current + (button.dataset.cart === 'plus' ? 1 : -1);
      if (next > 0) state.cart.set(button.dataset.id, next);
      else {
        state.cart.delete(button.dataset.id);
        state.cartNotes.delete(button.dataset.id);
      }
      renderCart();
    });
    $('cartItems').addEventListener('input', (event) => {
      const input = event.target.closest('[data-cart-note]');
      if (!input) return;
      state.cartNotes.set(input.dataset.cartNote, input.value.slice(0, 255));
    });
    $('continuePayment').addEventListener('click', () => {
      $('paymentTotal').textContent = fmt.currency(renderCart());
      $('menuStep').hidden = true;
      $('paymentStep').hidden = false;
      $('paymentDescription').textContent = 'Chọn hình thức thanh toán cho đơn hàng.';
    });
    $('backToMenu').addEventListener('click', () => {
      $('paymentStep').hidden = true;
      $('menuStep').hidden = false;
    });
    document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        changePaymentMethod(radio.value);
      });
    });
    $('createPaymentOrder').addEventListener('click', async () => {
      const button = $('createPaymentOrder');
      button.disabled = true;
      try {
        const order = await createDraftOrder();
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('resume', order.id);
        window.history.replaceState(null, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
        showPaymentInfo(order, state.paymentMethod);
      } catch (error) {
        ui.toast(error.message || 'Không thể tạo đơn.', 'error');
        button.disabled = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
