(function () {
  'use strict';

  const { http, ui, fmt, util, formModal } = window.OF;
  const h = fmt.escapeHTML;
  const TYPE_LABEL = { MENU_DISCOUNT: 'Giảm giá món', POINT_REDEMPTION: 'Đổi điểm lấy mã', ORDER_GIFT: 'Quà theo hóa đơn' };
  const STATE_LABEL = { ACTIVE: 'Đang áp dụng', UPCOMING: 'Sắp diễn ra', ENDED: 'Đã kết thúc', PAUSED: 'Đã tạm dừng' };
  const canManagePromotions = window.OF.auth.getUser()?.role === 'Admin';
  const state = { promotions: [], filter: 'ALL' };
  const $ = (id) => document.getElementById(id);

  function describe(promotion) {
    if (promotion.type === 'MENU_DISCOUNT') {
      const target = { ALL: 'Toàn thực đơn', FOOD: 'Món ăn', DRINK: 'Đồ uống', COMBO: 'Combo' }[promotion.target] || 'Toàn thực đơn';
      return `<strong>Giảm ${Number(promotion.discountPercent)}%</strong><span> · ${target}</span>`;
    }
    if (promotion.type === 'POINT_REDEMPTION') {
      return `<strong>${Number(promotion.pointsCost).toLocaleString('vi-VN')} điểm</strong><span> đổi mã giảm ${Number(promotion.rewardDiscountPercent)}%</span>`;
    }
    return `<strong>Đơn từ ${h(fmt.currency(promotion.minimumAmount))}</strong><span> · Tặng ${h(promotion.giftDescription)}</span>`;
  }

  function render() {
    const list = state.promotions.filter((promo) => state.filter === 'ALL' || promo.type === state.filter);
    $('promotionCount').textContent = `${state.promotions.length} chương trình · ${state.promotions.filter((p) => p.state === 'ACTIVE').length} đang áp dụng`;
    $('promotionGrid').innerHTML = list.length ? list.map((promo) => `
      <article class="promo-card promo-${promo.type.toLowerCase().replaceAll('_', '-')}">
        <div class="promo-card-top"><span class="promo-card-icon"><i class="bi ${{ MENU_DISCOUNT: 'bi-percent', POINT_REDEMPTION: 'bi-ticket-perforated', ORDER_GIFT: 'bi-gift' }[promo.type]}"></i></span><span class="promo-state state-${promo.state.toLowerCase()}">${STATE_LABEL[promo.state]}</span></div>
        <div class="promo-card-body"><span class="promo-type-label">${TYPE_LABEL[promo.type]}</span><h3>${h(promo.name)}</h3>${promo.description ? `<p>${h(promo.description)}</p>` : ''}<div class="promo-offer">${describe(promo)}</div></div>
        <div class="promo-dates"><span><i class="bi bi-calendar-event"></i> ${h(fmt.dateTime(promo.startAt))}</span><i class="bi bi-arrow-right"></i><span>${h(fmt.dateTime(promo.endAt))}</span></div>
        ${canManagePromotions ? `<div class="promo-card-actions"><button type="button" data-action="toggle" data-id="${h(promo.id)}"><i class="bi ${promo.isActive ? 'bi-pause-circle' : 'bi-play-circle'}"></i> ${promo.isActive ? 'Tạm dừng' : 'Bật lại'}</button><button type="button" data-action="edit" data-id="${h(promo.id)}"><i class="bi bi-pencil"></i> Sửa</button><button type="button" class="danger" data-action="delete" data-id="${h(promo.id)}" aria-label="Xóa chương trình"><i class="bi bi-trash"></i></button></div>` : ''}
      </article>`).join('') : `<div class="promo-empty"><i class="bi bi-ticket-perforated"></i><strong>Chưa có chương trình khuyến mãi</strong><span>Tạo ưu đãi đầu tiên để bắt đầu thu hút khách.</span></div>`;
  }

  function openForm(promotion = null) {
    const p = promotion || {};
    const start = p.startAt ? util.toDatetimeLocal(p.startAt) : util.toDatetimeLocal(new Date());
    const end = p.endAt ? util.toDatetimeLocal(p.endAt) : util.toDatetimeLocal(new Date(Date.now() + 7 * 86400000));
    const modal = formModal({
      title: promotion ? 'Chỉnh sửa chương trình' : 'Tạo chương trình khuyến mãi',
      size: 'md', submitText: promotion ? 'Lưu thay đổi' : 'Tạo chương trình',
      html: `
        <label class="pg-field"><span>Tên chương trình *</span><input class="pg-input" name="name" maxlength="120" required value="${h(p.name || '')}" placeholder="Ví dụ: Ưu đãi cuối tuần"></label>
        <label class="pg-field"><span>Loại chương trình *</span><select class="pg-select" name="type" id="promoFormType">${Object.entries(TYPE_LABEL).map(([value,label]) => `<option value="${value}" ${(p.type || 'MENU_DISCOUNT') === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        <label class="pg-field"><span>Mô tả (không bắt buộc)</span><textarea class="pg-input" name="description" rows="2" maxlength="2000" placeholder="Thông tin ngắn về ưu đãi">${h(p.description || '')}</textarea></label>
        <div class="pg-form-grid promo-type-fields" data-type="MENU_DISCOUNT"><label class="pg-field"><span>Áp dụng cho *</span><select class="pg-select" name="target"><option value="ALL">Toàn thực đơn</option><option value="FOOD">Món ăn</option><option value="DRINK">Đồ uống</option><option value="COMBO">Combo</option></select></label><label class="pg-field"><span>Mức giảm (%) *</span><input class="pg-input" name="discountPercent" type="number" min="1" max="100" value="${h(p.discountPercent || 10)}"></label></div>
        <div class="pg-form-grid promo-type-fields" data-type="POINT_REDEMPTION"><label class="pg-field"><span>Điểm cần đổi *</span><input class="pg-input" name="pointsCost" type="number" min="1" value="${h(p.pointsCost || 1000)}"></label><label class="pg-field"><span>Mã giảm (%) *</span><input class="pg-input" name="rewardDiscountPercent" type="number" min="1" max="100" value="${h(p.rewardDiscountPercent || 10)}"></label></div>
        <div class="pg-form-grid promo-type-fields" data-type="ORDER_GIFT"><label class="pg-field"><span>Hóa đơn tối thiểu (đ) *</span><input class="pg-input" name="minimumAmount" type="number" min="1" value="${h(p.minimumAmount || 300000)}"></label><label class="pg-field"><span>Quà tặng *</span><input class="pg-input" name="giftDescription" maxlength="180" value="${h(p.giftDescription || '')}" placeholder="Ví dụ: Tặng trà đào"></label></div>
        <div class="pg-form-grid"><label class="pg-field"><span>Bắt đầu *</span><input class="pg-input" name="startAt" type="datetime-local" required value="${h(start)}"></label><label class="pg-field"><span>Kết thúc *</span><input class="pg-input" name="endAt" type="datetime-local" required value="${h(end)}"></label></div>`,
      async onSubmit(form) {
        const data = new FormData(form);
        const type = String(data.get('type'));
        const payload = { name: String(data.get('name') || '').trim(), type, description: String(data.get('description') || '').trim(), startAt: data.get('startAt'), endAt: data.get('endAt'), isActive: p.isActive ?? true };
        if (type === 'MENU_DISCOUNT') Object.assign(payload, { target: data.get('target'), discountPercent: Number(data.get('discountPercent')) });
        if (type === 'POINT_REDEMPTION') Object.assign(payload, { pointsCost: Number(data.get('pointsCost')), rewardDiscountPercent: Number(data.get('rewardDiscountPercent')) });
        if (type === 'ORDER_GIFT') Object.assign(payload, { minimumAmount: Number(data.get('minimumAmount')), giftDescription: String(data.get('giftDescription') || '').trim() });
        await (promotion ? http.patch(`/promotions/${encodeURIComponent(promotion.id)}`, payload) : http.post('/promotions', payload));
        ui.toast(promotion ? 'Đã cập nhật chương trình.' : 'Đã tạo chương trình khuyến mãi.');
        await load();
      },
    });
    const typeSelect = modal.body.querySelector('#promoFormType');
    const updateFields = () => modal.body.querySelectorAll('.promo-type-fields').forEach((fields) => { fields.hidden = fields.dataset.type !== typeSelect.value; });
    if (promotion?.target) modal.body.querySelector('[name="target"]').value = promotion.target;
    typeSelect.addEventListener('change', updateFields);
    updateFields();
  }

  async function load() {
    $('promotionGrid').innerHTML = '<div class="promo-empty"><span class="loading-spinner"></span><span>Đang tải chương trình...</span></div>';
    try {
      state.promotions = await http.get('/promotions');
      render();
    } catch (error) {
      $('promotionGrid').innerHTML = `<div class="promo-empty"><strong>Không tải được chương trình</strong><span>${h(error.message || 'Hãy thử lại.')}</span></div>`;
    }
  }

  $('addPromotion').style.display = canManagePromotions ? '' : 'none';
  $('addPromotion').addEventListener('click', () => {
    if (canManagePromotions) openForm();
  });
  $('refreshPromotions').addEventListener('click', load);
  $('promotionFilters').addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    state.filter = button.dataset.filter;
    $('promotionFilters').querySelectorAll('button').forEach((item) => item.classList.toggle('active', item === button));
    render();
  });
  $('promotionGrid').addEventListener('click', async (event) => {
    if (!canManagePromotions) return;
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const promotion = state.promotions.find((item) => item.id === button.dataset.id);
    if (!promotion) return;
    try {
      if (button.dataset.action === 'edit') return openForm(promotion);
      if (button.dataset.action === 'toggle') {
        await http.patch(`/promotions/${encodeURIComponent(promotion.id)}`, { isActive: !promotion.isActive });
        ui.toast(promotion.isActive ? 'Đã tạm dừng chương trình.' : 'Đã bật chương trình.');
      } else if (button.dataset.action === 'delete') {
        if (!window.confirm(`Xóa chương trình “${promotion.name}”?`)) return;
        await http.delete(`/promotions/${encodeURIComponent(promotion.id)}`);
        ui.toast('Đã xóa chương trình.');
      }
      await load();
    } catch (error) { ui.toast(error.message || 'Không thể cập nhật chương trình.', 'error'); }
  });
  load();
})();
