(function () {
  'use strict';

  const { fmt, api } = window.OF;
  const escape = fmt.escapeHTML;
  const content = document.getElementById('receiptContent');
  const actions = document.getElementById('receiptActions');
  const orderId = new URLSearchParams(window.location.search).get('orderId');
  const paymentLabels = { CASH: 'Tiền mặt', TRANSFER: 'Chuyển khoản', CARD: 'Thẻ' };

  function dateTime(value) {
    const date = new Date(value || Date.now());
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).format(date);
  }

  function renderOrder(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    const itemRows = items.map((item) => `
      <div class="receipt-item">
        <span class="receipt-item-name">${escape(item.name || 'Món ăn')} × ${Number(item.quantity) || 0}</span>
        <span class="receipt-item-price">${escape(fmt.currency((Number(item.unitPrice) || 0) * (Number(item.quantity) || 0)))}</span>
        ${item.note ? `<small class="receipt-item-note">Ghi chú: ${escape(item.note)}</small>` : ''}
      </div>`).join('');
    const subtotal = Number(order.subtotalAmount) || Number(order.totalAmount) || 0;
    const discount = Number(order.discountAmount) || 0;
    const place = order.orderType === 'Takeaway' ? 'Mang về' : `Bàn ${order.tableNumber || '—'}`;

    content.className = '';
    content.innerHTML = `
      <article class="receipt">
        <header class="receipt-header">
          <p class="receipt-brand">OrderFlow</p>
          <h1>HÓA ĐƠN THANH TOÁN</h1>
          <span class="receipt-code">${escape(order.code || order.id)}</span>
        </header>
        <section class="receipt-meta">
          <div><span>Thời gian</span><strong>${escape(dateTime(order.updatedAt || order.createdAt))}</strong></div>
          <div><span>Hình thức</span><strong>${escape(place)}</strong></div>
          <div><span>Khách hàng</span><strong>${escape(order.customerName || 'Khách lẻ')}</strong></div>
          ${order.customerPhone ? `<div><span>Số điện thoại</span><strong>${escape(order.customerPhone)}</strong></div>` : ''}
          <div><span>Thanh toán</span><strong>${escape(paymentLabels[order.paymentMethod] || order.paymentMethod || '—')}</strong></div>
          <div><span>Trạng thái</span><strong>Đã thanh toán</strong></div>
        </section>
        <section class="receipt-items">
          <h2>MÓN ĐÃ GỌI</h2>
          ${itemRows || '<p>Không có thông tin món.</p>'}
        </section>
        <section class="receipt-totals">
          <div><span>Tạm tính</span><strong>${escape(fmt.currency(subtotal))}</strong></div>
          ${discount > 0 ? `<div class="receipt-discount"><span>Giảm giá${order.promotionSummary ? ` · ${escape(order.promotionSummary)}` : ''}</span><strong>−${escape(fmt.currency(discount))}</strong></div>` : ''}
          <div class="receipt-grand-total"><span>Tổng thanh toán</span><strong>${escape(fmt.currency(order.totalAmount))}</strong></div>
          ${order.giftDescription ? `<div><span>Quà tặng</span><strong>${escape(order.giftDescription)}</strong></div>` : ''}
        </section>
        <footer class="receipt-footer">Cảm ơn quý khách và hẹn gặp lại!</footer>
      </article>`;
    actions.hidden = false;
  }

  async function init() {
    if (!orderId) {
      content.className = 'receipt-error';
      content.textContent = 'Thiếu mã đơn hàng để in hóa đơn.';
      actions.hidden = false;
      return;
    }

    try {
      const order = await api.get(`/orders/${encodeURIComponent(orderId)}`);
      if (order.paymentStatus !== 'PAID') {
        throw new Error('Đơn hàng chưa được xác nhận thanh toán.');
      }
      renderOrder(order);
    } catch (error) {
      content.className = 'receipt-error';
      content.textContent = error.message || 'Không tải được hóa đơn.';
      actions.hidden = false;
    }
  }

  document.getElementById('printReceipt').addEventListener('click', () => window.print());
  init();
})();
