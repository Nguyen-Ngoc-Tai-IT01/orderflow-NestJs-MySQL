
/* =====================================================
   ORDERFLOW - BẢNG ĐIỀU KHIỂN ĐƠN HÀNG & MASTER DATA
   File: public/js/dashboard.js
   Phụ trách: Tuyến & Hiệp
   ===================================================== */

(function () {
  'use strict';

  const {
    ORDER_STATUS,
    ORDER_STATUS_LABEL,
    normalizeStatus,
    api,
    auth,
    fmt,
    ui
  } = window.OF;

  const API_ORDERS = '/orders';
  const PAGE_LIMIT = 9;
  const POLL_INTERVAL = 15000;
  const MAX_ITEMS_ON_CARD = 4;
  const LATE_MINUTES = 15;
  const IS_EMPLOYEE = auth.getUser()?.role === 'Employee';
  const IS_MANAGER = auth.getUser()?.role === 'Manager';
  const EMPLOYEE_SECTIONS = new Set(['orderSection', 'tablesSection', 'menuSection', 'customersSection']);
  const MANAGER_SECTIONS = new Set(['orderSection']);

  const STATUS_KEYS = [
    ORDER_STATUS.PENDING,
    ORDER_STATUS.PREPARING,
    ORDER_STATUS.READY,
    ORDER_STATUS.SERVED,
  ];

  const STATUS_ACTIONS = {
    [ORDER_STATUS.PENDING]: [
      {
        to: ORDER_STATUS.PREPARING,
        label: 'Bắt đầu chế biến',
        icon: 'bi-fire',
        className: 'btn-primary',
        success: 'Đã chuyển đơn sang trạng thái đang chế biến.',
      },
      {
        to: ORDER_STATUS.CANCELLED,
        label: 'Hủy đơn',
        icon: 'bi-x-circle',
        className: 'btn-danger',
        confirm: true,
        success: 'Đã hủy đơn hàng.',
      },
    ],

    [ORDER_STATUS.PREPARING]: [
      {
        to: ORDER_STATUS.READY,
        label: 'Đánh dấu sẵn sàng',
        icon: 'bi-check2-circle',
        className: 'btn-primary',
        success: 'Đơn hàng đã sẵn sàng phục vụ.',
      },
      {
        to: ORDER_STATUS.CANCELLED,
        label: 'Hủy đơn',
        icon: 'bi-x-circle',
        className: 'btn-danger',
        confirm: true,
        success: 'Đã hủy đơn hàng.',
      },
    ],

    [ORDER_STATUS.READY]: [
      {
        to: ORDER_STATUS.SERVED,
        label: 'Đã phục vụ',
        icon: 'bi-bag-check',
        className: 'btn-primary',
        success: 'Đơn hàng đã được phục vụ.',
      },
    ],

    [ORDER_STATUS.SERVED]: [],
    [ORDER_STATUS.CANCELLED]: [],
  };

  const SORT_OPTIONS = {
    newest: { sortBy: 'createdAt', order: 'DESC' },
    oldest: { sortBy: 'createdAt', order: 'ASC' },
    highest: { sortBy: 'totalAmount', order: 'DESC' },
    lowest: { sortBy: 'totalAmount', order: 'ASC' },
  };

  /* =====================================================
     ẢNH MÓN ĂN - CHỈ LẤY TỪ DATABASE
     Không dùng ảnh mẫu, ảnh Internet hoặc ảnh theo tên món.
     ===================================================== */

  function getItemImage(item) {
    if (!item || typeof item !== 'object') {
      return '';
    }

    const image =
      item.imageUrl ||
      item.image_url ||
      item.menuItem?.imageUrl ||
      item.menuItem?.image_url ||
      '';

    if (typeof image !== 'string') {
      return '';
    }

    const imageUrl = image.trim();

    // Chỉ chấp nhận đường dẫn ảnh do hệ thống upload.
    if (!imageUrl.startsWith('/menu/images/')) {
      return '';
    }

    return imageUrl;
  }

  function renderItemImage(item, className = '') {
    const imageUrl = getItemImage(item);
    const safeClass = fmt.escapeHTML(className);

    if (!imageUrl) {
      return `
        <div class="${safeClass} image-empty">
          <i class="bi bi-image"></i>
        </div>
      `;
    }

    return `
      <img
        class="${safeClass}"
        src="${fmt.escapeHTML(imageUrl)}"
        alt="${fmt.escapeHTML(item?.name || 'Món ăn')}"
        loading="lazy"
        onerror="
          this.outerHTML =
            '<div class=&quot;${safeClass} image-empty&quot;>' +
            '<i class=&quot;bi bi-image&quot;></i></div>';
        "
      >
    `;
  }

  /* ===================== STATE ===================== */

  const state = {
    page: 1,
    status: 'ALL',
    search: '',
    sortBy: 'createdAt',
    order: 'DESC',
    orders: [],
    total: 0,
    totalPages: 1,
    error: '',
    counts: { ALL: 0, ACTIVE: 0 },
    loadSeq: 0,
    busyIds: new Set(),
    searchTimer: null,
    pollTimer: null,
  };

  STATUS_KEYS.forEach((key) => {
    state.counts[key] = 0;
  });

  const $ = (id) => document.getElementById(id);

  function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = value;
  }

  function shortCode(order) {
    const code = String(order.code || '');
    const match = code.match(/^(?:(mv|tb)-)?ORD-\d{8}-([0-9a-f]{8}|[0-9a-f-]{36})$/i);

    if (match) {
      const prefix = match[1] ? `${match[1].toLowerCase()}-` : '';
      return `${prefix}${match[2].replace(/-/g, '').slice(0, 4).toUpperCase()}`;
    }

    if (code) return code;

    return `#${String(order.id || '').slice(0, 8).toUpperCase()}`;
  }

  function isLate(order) {
    const status = normalizeStatus(order.status);

    if (
      status !== ORDER_STATUS.PENDING &&
      status !== ORDER_STATUS.PREPARING
    ) {
      return false;
    }

    const created = new Date(order.createdAt).getTime();

    if (Number.isNaN(created)) return false;

    return Date.now() - created > LATE_MINUTES * 60 * 1000;
  }

  function getActions(status) {
    const actions = STATUS_ACTIONS[status] || [];
    return IS_EMPLOYEE
      ? actions.filter((action) => action.to !== ORDER_STATUS.CANCELLED)
      : actions;
  }

  function statusBadge(status) {
    const normalized = normalizeStatus(status);

    return `
      <span class="status-badge status-${fmt.escapeHTML(normalized.toLowerCase())}">
        ${fmt.escapeHTML(
          ORDER_STATUS_LABEL[normalized] || normalized || 'Không rõ'
        )}
      </span>
    `;
  }

  /* =====================================================
     SPA ROUTING CHO CÁC TRANG
     ===================================================== */

  const PAGE_INFO = {
    overviewSection: {
      title: 'Tổng quan nhà hàng',
      desc: 'Tình hình hoạt động và doanh thu trong ngày.',
      showStats: false
    },

    orderSection: {
      title: 'Bảng điều khiển đơn hàng',
      desc: 'Theo dõi và quản lý đơn hàng nhà hàng.',
      showStats: true
    },

    tablesSection: {
      title: 'Quản lý Bàn ăn',
      desc: 'Thêm, sửa, xóa và theo dõi trạng thái bàn ăn.',
      showStats: false
    },

    menuSection: {
      title: 'Quản lý Thực đơn',
      desc: 'Quản lý danh sách món ăn, giá cả và danh mục.',
      showStats: false
    },

    staffSection: {
      title: 'Quản lý Nhân viên',
      desc: 'Danh sách nhân viên, tài khoản và phân quyền.',
      showStats: false
    },

    reservationsSection: {
      title: 'Quản lý Đặt bàn',
      desc: 'Theo dõi lịch đặt bàn trước.',
      showStats: false
    },

    customersSection: {
      title: 'Quản lý Khách hàng',
      desc: 'Danh sách khách hàng thân thiết.',
      showStats: false
    },

    reportsSection: {
      title: 'Báo cáo doanh thu',
      desc: 'Thống kê doanh thu nhà hàng.',
      showStats: false
    },

    settingsSection: {
      title: 'Cài đặt hệ thống',
      desc: 'Tùy chỉnh cấu hình hệ thống.',
      showStats: false
    }
  };

  const OVERVIEW_STATUS_ROWS = [
    { key: ORDER_STATUS.PENDING, label: 'Chờ xác nhận', className: 'pending' },
    { key: ORDER_STATUS.PREPARING, label: 'Đang chế biến', className: 'preparing' },
    { key: ORDER_STATUS.READY, label: 'Sẵn sàng', className: 'ready' },
    { key: ORDER_STATUS.SERVED, label: 'Đã phục vụ', className: 'served' },
    { key: ORDER_STATUS.CANCELLED, label: 'Đã hủy', className: 'cancelled' },
  ];

  function localDateValue(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function renderOverview(summary) {
    const statuses = summary.statuses || {};
    const totalStatusCount = Object.values(statuses).reduce((sum, count) => sum + (Number(count) || 0), 0);
    const tableSummary = summary.tables || {};
    setText('overviewRevenue', fmt.currency(summary.revenue));
    setText('overviewTotalOrders', Number(summary.totalOrders || 0).toLocaleString('vi-VN'));
    setText('overviewActiveOrders', Number(summary.activeOrders || 0).toLocaleString('vi-VN'));
    setText('overviewTableUsage', `${Number(tableSummary.occupied || 0)} / ${Number(tableSummary.total || 0)}`);
    setText('overviewTableCaption', `${Number(tableSummary.available || 0)} bàn trống · ${Number(tableSummary.reserved || 0)} bàn đã đặt`);
    setText('overviewServedOrders', `${Number(summary.servedOrders || 0).toLocaleString('vi-VN')} đơn`);

    const statusList = $('overviewStatusList');
    if (statusList) {
      statusList.innerHTML = OVERVIEW_STATUS_ROWS.map(({ key, label, className }) => {
        const count = Number(statuses[key]) || 0;
        const width = totalStatusCount ? Math.round((count / totalStatusCount) * 100) : 0;
        return `<div class="overview-status-row ${className}">
          <span class="overview-status-label"><i class="overview-status-dot"></i>${label}</span>
          <span class="overview-status-track"><span style="width:${width}%"></span></span>
          <strong class="overview-status-count">${count}</strong>
        </div>`;
      }).join('');
    }

    const chart = $('overviewRevenueChart');
    if (chart) {
      const hourly = Array.isArray(summary.hourlyRevenue) ? summary.hourlyRevenue : [];
      const maxRevenue = Math.max(0, ...hourly.map((item) => Number(item.revenue) || 0));
      if (!maxRevenue) {
        chart.innerHTML = '<div class="overview-chart-empty">Chưa có doanh thu từ đơn đã phục vụ hôm nay.</div>';
      } else {
        chart.innerHTML = hourly.map((item) => {
          const value = Number(item.revenue) || 0;
          const height = Math.max(3, Math.round((value / maxRevenue) * 100));
          const hour = Number(item.hour) || 0;
          const label = hour % 3 === 0 ? String(hour).padStart(2, '0') : '';
          return `<div class="overview-chart-bar-wrap ${value ? 'has-sales' : ''}" title="${String(hour).padStart(2, '0')}:00 · ${fmt.currency(value)} · ${Number(item.orderCount) || 0} đơn">
            <span class="overview-chart-bar" style="height:${height}%"></span><small class="overview-chart-hour">${label}</small>
          </div>`;
        }).join('');
      }
    }

    const topItems = $('overviewTopItems');
    const items = Array.isArray(summary.topItems) ? summary.topItems : [];
    if (topItems) {
      topItems.innerHTML = items.length ? items.map((item, index) => `
        <div class="overview-top-item">
          <div class="overview-top-item-main"><span class="overview-top-rank">${index + 1}</span><span><strong>${fmt.escapeHTML(item.name || 'Món ăn')}</strong><small>Đã bán ${Number(item.quantity) || 0} phần</small></span></div>
          <strong class="overview-top-sales">${fmt.escapeHTML(fmt.currency(item.revenue))}</strong>
        </div>`).join('') : '<div class="overview-empty"><i class="bi bi-emoji-smile"></i>Chưa có món nào được phục vụ hôm nay.</div>';
    }

    const recentOrders = $('overviewRecentOrders');
    const orders = Array.isArray(summary.recentOrders) ? summary.recentOrders : [];
    if (recentOrders) {
      recentOrders.innerHTML = orders.length ? orders.map((order) => {
        const status = normalizeStatus(order.status);
        const statusClass = String(status || '').toLowerCase();
        const context = order.orderType === 'Takeaway' ? 'Mang về' : `Bàn ${order.tableNumber || '--'}`;
        return `<div class="overview-recent-order">
          <div class="overview-recent-main"><span><a class="overview-order-code" href="/#orderSection" title="${fmt.escapeHTML(order.code || '')}">${fmt.escapeHTML(shortCode(order))}</a><small>${fmt.escapeHTML(context)} · ${fmt.escapeHTML(order.customerName || 'Khách lẻ')} · ${fmt.escapeHTML(fmt.timeAgo(order.createdAt))}</small></span></div>
          <span class="overview-order-status ${statusClass}">${fmt.escapeHTML(ORDER_STATUS_LABEL[status] || status)}</span>
        </div>`;
      }).join('') : '<div class="overview-empty"><i class="bi bi-receipt"></i>Chưa có đơn hàng nào hôm nay.</div>';
    }
  }

  async function loadOverview() {
    const date = localDateValue();
    const dateLabel = $('overviewDateLabel');
    const errorPanel = $('overviewError');
    if (dateLabel) dateLabel.textContent = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
    if (errorPanel) { errorPanel.hidden = true; errorPanel.textContent = ''; }
    try {
      const [summaryResponse, tableResponse] = await Promise.all([
        api.get(`/reports/dashboard?date=${encodeURIComponent(date)}`),
        api.get('/tables').catch(() => []),
      ]);
      const summary = summaryResponse || {};
      const tables = Array.isArray(tableResponse) ? tableResponse : tableResponse?.data || [];
      summary.tables = {
        total: tables.length,
        available: tables.filter((table) => table.status === 'AVAILABLE').length,
        occupied: tables.filter((table) => table.status === 'OCCUPIED').length,
        reserved: tables.filter((table) => table.status === 'RESERVED').length,
      };
      renderOverview(summary);
    } catch (error) {
      if (errorPanel) {
        errorPanel.textContent = error.message || 'Không thể tải dữ liệu tổng quan.';
        errorPanel.hidden = false;
      }
    }
  }

  function handleRouting() {
    const hash = window.location.hash || '#overviewSection';
    let targetId = hash.replace('#', '');

    if ((IS_EMPLOYEE && !EMPLOYEE_SECTIONS.has(targetId)) || (IS_MANAGER && !MANAGER_SECTIONS.has(targetId))) {
      targetId = 'orderSection';
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#orderSection`);
    }

    if (IS_EMPLOYEE || IS_MANAGER) {
      const allowedLinks = IS_EMPLOYEE
        ? new Set(['/#orderSection', '/tables.html', '/menu.html', '/customers.html'])
        : new Set(['/#orderSection', '/tables.html', '/menu.html', '/customers.html', '/staff.html', '/reports.html', '/promotions.html']);
      document.querySelectorAll('.sidebar-nav .nav-item').forEach((item) => {
        item.style.display = allowedLinks.has(item.getAttribute('href')) ? '' : 'none';
      });
      document.querySelectorAll('.sidebar-nav .nav-heading').forEach((heading, index) => {
        heading.style.display = index > 0 && !IS_MANAGER ? 'none' : '';
      });
      const profileName = document.querySelector('.profile-info strong');
      const profileRole = document.querySelector('.profile-info span');
      const profileAvatar = document.querySelector('.profile-avatar');
      const user = auth.getUser();
      const roleLabel = IS_EMPLOYEE ? 'Nhân viên' : IS_MANAGER ? 'Quản lý' : 'Quản trị viên';
      if (profileName) profileName.textContent = user?.username || roleLabel;
      if (profileRole) profileRole.textContent = roleLabel;
      if (profileAvatar) profileAvatar.textContent = (user?.username || 'N').slice(0, 1).toUpperCase();
    }

    if (!$(targetId)) {
      targetId = 'overviewSection';
    }

    document.querySelectorAll('.content-section-view').forEach((sec) => {
      sec.style.display = 'none';
    });

    const activeSec = $(targetId);

    if (activeSec) {
      activeSec.style.display = targetId === 'overviewSection' ? 'grid' : 'block';
    }

    const stats = $('statsGrid');

    if (stats) {
      stats.style.display =
        targetId === 'orderSection' ? 'grid' : 'none';
    }

    const info = PAGE_INFO[targetId] || PAGE_INFO.orderSection;

    setText('pageTitleText', info.title);
    setText('pageDescText', info.desc);

    const hasExplicitRoute = Boolean(window.location.hash);

    document.querySelectorAll('.sidebar-nav .nav-item').forEach((item) => {
      const href = item.getAttribute('href');

      item.classList.toggle(
        'active',
        href === `#${targetId}` ||
        href === `/#${targetId}` ||
        (targetId === 'overviewSection' && href === '/')
      );
    });

    if (hasExplicitRoute && activeSec) {
      requestAnimationFrame(() =>
        activeSec.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      );
    }

    if (targetId === 'overviewSection') {
      loadOverview();
      loadCounts();
    } else if (targetId === 'orderSection') {
      loadOrders();
      loadCounts();
    } else if (targetId === 'tablesSection') {
      fetchTablesMaster();
    } else if (targetId === 'menuSection') {
      fetchMenuMaster();
    } else if (targetId === 'staffSection') {
      fetchStaffMaster();
    }
  }

  window.addEventListener('hashchange', handleRouting);

  /* =====================================================
     MASTER DATA: TABLES, MENU, STAFF
     ===================================================== */

  // 1. TABLES

  async function fetchTablesMaster() {
    const tbody = $('tablesTableBody');

    if (!tbody) return;

    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="padding:24px;text-align:center;color:#6b7280;">
          Đang tải danh sách bàn ăn...
        </td>
      </tr>
    `;

    try {
      const res = await api.get('/tables');
      const data = Array.isArray(res) ? res : res?.data || [];

      renderTablesMaster(data);
    } catch (err) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="padding:24px;text-align:center;color:#dc2626;">
            ${fmt.escapeHTML(err.message || 'Không thể tải danh sách bàn ăn')}
          </td>
        </tr>
      `;
    }
  }

  function renderTablesMaster(tables) {
    const tbody = $('tablesTableBody');

    if (!tbody) return;

    if (!tables.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="padding:24px;text-align:center;color:#6b7280;">
            Chưa có bàn ăn nào
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = tables.map((t) => `
      <tr style="border-bottom:1px solid #f3f4f6;">
        <td style="padding:12px;font-weight:500;">
          #${fmt.escapeHTML(t.id)}
        </td>

        <td style="padding:12px;font-weight:600;color:#1f2937;">
          ${fmt.escapeHTML(t.name || ('Bàn ' + t.tableNumber))}
        </td>

        <td style="padding:12px;">
          ${fmt.escapeHTML(t.capacity || 4)} người
        </td>

        <td style="padding:12px;">
          <span style="
            padding:4px 10px;
            border-radius:99px;
            font-size:12px;
            font-weight:600;
            background:${t.status === 'available'
              ? '#d1fae5;color:#065f46;'
              : '#fed7aa;color:#9a3412;'}
          ">
            ${t.status === 'available' ? 'Trống' : 'Đang phục vụ'}
          </span>
        </td>

        <td style="padding:12px;text-align:right;">
          <button
            onclick="ui.toast('Sửa bàn ăn ID: ${fmt.escapeHTML(t.id)}', 'info')"
            style="color:#2563eb;background:none;border:none;cursor:pointer;margin-right:8px;"
          >
            <i class="fa-solid fa-pen"></i> Sửa
          </button>

          <button
            onclick="if(confirm('Xóa bàn này?')) ui.toast('Đã xóa bàn ID: ${fmt.escapeHTML(t.id)}', 'success')"
            style="color:#dc2626;background:none;border:none;cursor:pointer;"
          >
            <i class="fa-solid fa-trash"></i> Xóa
          </button>
        </td>
      </tr>
    `).join('');
  }

  window.openTableModal = () => {
    ui.toast('Mở form Thêm bàn ăn mới', 'info');
  };

  // 2. MENU

  async function fetchMenuMaster() {
    const tbody = $('menuTableBody');

    if (!tbody) return;

    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="padding:24px;text-align:center;color:#6b7280;">
          Đang tải danh sách thực đơn...
        </td>
      </tr>
    `;

    try {
      const res = await api.get('/menu');
      const data = Array.isArray(res) ? res : res?.data || [];

      renderMenuMaster(data);
    } catch (err) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="padding:24px;text-align:center;color:#dc2626;">
            ${fmt.escapeHTML(err.message || 'Không thể tải thực đơn')}
          </td>
        </tr>
      `;
    }
  }

  function renderMenuMaster(items) {
    const tbody = $('menuTableBody');

    if (!tbody) return;

    if (!items.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="padding:24px;text-align:center;color:#6b7280;">
            Chưa có món ăn nào
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = items.map((m) => `
      <tr style="border-bottom:1px solid #f3f4f6;">

        <td style="padding:12px;">
          ${renderItemImage(m, 'menu-item-thumb')}
        </td>

        <td style="padding:12px;font-weight:600;color:#1f2937;">
          ${fmt.escapeHTML(m.name)}
        </td>

        <td style="padding:12px;">
          ${fmt.escapeHTML(['drink', 'drinks', 'beverage', 'beverages', 'đồ uống'].includes(String(m.category || '').trim().toLocaleLowerCase('vi')) ? 'Đồ uống' : 'Món ăn')}
        </td>

        <td style="padding:12px;color:#059669;font-weight:700;">
          ${Number(m.price || 0).toLocaleString('vi-VN')}đ
        </td>

        <td style="padding:12px;">
          <span style="
            padding:4px 10px;
            border-radius:99px;
            font-size:12px;
            font-weight:600;
            background:${m.isAvailable ? '#d1fae5' : '#fee2e2'};
            color:${m.isAvailable ? '#065f46' : '#991b1b'};
          ">
            ${m.isAvailable ? 'Đang bán' : 'Ngừng bán'}
          </span>
        </td>

        <td style="padding:12px;text-align:right;">
          <button
            onclick="ui.toast('Sửa món ID: ${fmt.escapeHTML(m.id)}', 'info')"
            style="color:#2563eb;background:none;border:none;cursor:pointer;margin-right:8px;"
          >
            Sửa
          </button>

          <button
            onclick="if(confirm('Xóa món này?')) ui.toast('Đã xóa món ID: ${fmt.escapeHTML(m.id)}', 'success')"
            style="color:#dc2626;background:none;border:none;cursor:pointer;"
          >
            Xóa
          </button>
        </td>
      </tr>
    `).join('');
  }

  window.openMenuModal = () => {
    ui.toast('Mở form Thêm món ăn mới', 'info');
  };

  // 3. STAFF

  async function fetchStaffMaster() {
    const tbody = $('staffTableBody');

    if (!tbody) return;

    tbody.innerHTML = `
      <tr>
        <td colspan="4" style="padding:24px;text-align:center;color:#6b7280;">
          Đang tải nhân viên...
        </td>
      </tr>
    `;

    try {
      const res = await api.get('/users');
      const data = Array.isArray(res) ? res : res?.data || [];

      renderStaffMaster(data);
    } catch (err) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="padding:24px;text-align:center;color:#dc2626;">
            ${fmt.escapeHTML(err.message || 'Không thể tải nhân viên')}
          </td>
        </tr>
      `;
    }
  }

  function renderStaffMaster(users) {
    const tbody = $('staffTableBody');

    if (!tbody) return;

    if (!users.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="padding:24px;text-align:center;color:#6b7280;">
            Chưa có nhân viên
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = users.map((u) => `
      <tr style="border-bottom:1px solid #f3f4f6;">

        <td style="padding:12px;font-weight:600;color:#1f2937;">
          ${fmt.escapeHTML(u.name)}
        </td>

        <td style="padding:12px;color:#6b7280;">
          ${fmt.escapeHTML(u.email)}
        </td>

        <td style="padding:12px;">
          <span style="
            padding:4px 10px;
            border-radius:99px;
            font-size:12px;
            font-weight:600;
            background:#f3e8ff;
            color:#6b21a8;
          ">
            ${fmt.escapeHTML(u.role || 'Staff')}
          </span>
        </td>

        <td style="padding:12px;text-align:right;">
          <button
            onclick="ui.toast('Sửa nhân viên ID: ${fmt.escapeHTML(u.id)}', 'info')"
            style="color:#2563eb;background:none;border:none;cursor:pointer;margin-right:8px;"
          >
            Sửa
          </button>

          <button
            onclick="if(confirm('Xóa nhân viên?')) ui.toast('Đã xóa ID: ${fmt.escapeHTML(u.id)}', 'success')"
            style="color:#dc2626;background:none;border:none;cursor:pointer;"
          >
            Xóa
          </button>
        </td>
      </tr>
    `).join('');
  }

  window.openStaffModal = () => {
    ui.toast('Mở form Thêm nhân viên mới', 'info');
  };

  /* =====================================================
     API ORDERS
     ===================================================== */

  async function loadOrders({ silent = false } = {}) {
    const seq = ++state.loadSeq;

    if (!silent) {
      setLoading(true);
    }

    try {
      const params = new URLSearchParams({
        page: String(state.page),
        limit: String(PAGE_LIMIT),
        sortBy: state.sortBy,
        order: state.order,
      });

      if (state.status !== 'ALL') {
        params.set('status', state.status);
      } else {
        params.set('excludeServed', 'true');
      }

      if (state.search) {
        params.set('search', state.search);
      }

      const result = await api.get(
        `${API_ORDERS}?${params.toString()}`
      );

      if (seq !== state.loadSeq) return;

      const list = Array.isArray(result)
        ? result
        : result?.data || [];

      const meta = (!Array.isArray(result) && result?.meta) || {};

      const total = Number(meta.total ?? list.length) || 0;
      const totalPages = Math.max(
        1,
        Number(meta.totalPages) || 1
      );

      if (state.page > totalPages) {
        state.page = totalPages;
        return loadOrders({ silent });
      }

      state.orders = list;
      state.total = total;
      state.totalPages = totalPages;
      state.error = '';

      renderOrders();
      renderPagination();

    } catch (error) {
      if (seq !== state.loadSeq) return;
      if (silent) return;

      state.orders = [];
      state.total = 0;
      state.totalPages = 1;
      state.error = error.message;

      renderOrders();
      renderPagination();

    } finally {
      if (seq === state.loadSeq && !silent) {
        setLoading(false);
      }
    }
  }

  async function loadCounts() {
    const keys = ['ALL', 'ACTIVE', ...STATUS_KEYS];

    const results = await Promise.allSettled(
      keys.map((key) => {
        const params = new URLSearchParams({
          page: '1',
          limit: '1'
        });

        if (key === 'ACTIVE') {
          params.set('excludeServed', 'true');
        } else if (key !== 'ALL') {
          params.set('status', key);
        }

        return api.get(`${API_ORDERS}?${params.toString()}`);
      })
    );

    results.forEach((result, index) => {
      if (result.status !== 'fulfilled') return;

      const value = result.value;

      const total = Array.isArray(value)
        ? value.length
        : Number(value?.meta?.total ?? 0);

      state.counts[keys[index]] = total;
    });

    renderCounts();
  }

  function refreshAll({ silent = false } = {}) {
    return Promise.all([
      loadOrders({ silent }),
      loadCounts(),
      !window.location.hash || window.location.hash === '#overviewSection'
        ? loadOverview()
        : Promise.resolve(),
    ]);
  }

  function setLoading(isLoading) {
    const loading = $('orderLoading');
    const grid = $('orderGrid');
    const refresh = $('refreshOrders');

    if (loading) {
      loading.hidden = !(isLoading && !state.orders.length);
    }

    if (grid) {
      grid.classList.toggle('is-loading', isLoading);
    }

    if (refresh) {
      refresh.disabled = isLoading;
      refresh.classList.toggle('spinning', isLoading);
    }
  }

  function renderCounts() {
    const c = state.counts;

    setText('totalOrders', c.ALL);
    setText('pendingOrders', c.PENDING);
    setText('preparingOrders', c.PREPARING);
    setText('readyOrders', c.READY);

    setText('countAll', c.ACTIVE);
    setText('countPending', c.PENDING);
    setText('countPreparing', c.PREPARING);
    setText('countReady', c.READY);
    setText('countServed', c.SERVED);

    const unfinishedCount = c.PENDING + c.PREPARING;
    setText('sidebarOrderCount', unfinishedCount);
    $('sidebarOrderCount')?.classList.toggle('has-unfinished-orders', unfinishedCount > 0);
    $('sidebarOrderCount')?.closest('.nav-item')?.classList.toggle('has-unfinished-orders', unfinishedCount > 0);

    const dot = $('notificationDot');

    if (dot) {
      dot.hidden = !c.PENDING;
    }
  }

  function renderOrders() {
    const grid = $('orderGrid');

    if (!grid) return;

    grid.classList.toggle('is-served-list', state.status === ORDER_STATUS.SERVED);

    if (state.error) {
      grid.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon error">
            <i class="bi bi-wifi-off"></i>
          </div>

          <h3>Không thể tải dữ liệu</h3>

          <p>${fmt.escapeHTML(state.error)}</p>

          <button
            type="button"
            class="of-btn of-btn-primary retry-button"
            data-action="reload"
          >
            <i class="bi bi-arrow-clockwise"></i>
            Thử lại
          </button>
        </div>
      `;
      return;
    }

    if (!state.orders.length) {
      const filtering =
        state.search || state.status !== 'ALL';

      grid.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">
            <i class="bi bi-receipt"></i>
          </div>

          <h3>
            ${
              filtering
                ? 'Không tìm thấy đơn hàng'
                : 'Chưa có đơn hàng'
            }
          </h3>

          <p>
            ${
              filtering
                ? 'Không có đơn nào phù hợp với bộ lọc hoặc từ khóa hiện tại.'
                : 'Đơn hàng mới sẽ được hiển thị tại đây ngay khi được tạo.'
            }
          </p>
        </div>
      `;
      return;
    }

    grid.innerHTML = state.orders
      .map(state.status === ORDER_STATUS.SERVED ? renderServedOrderRow : renderOrderCard)
      .join('');
  }

  function renderServedOrderRow(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    const quantity = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    const isTakeaway = order.orderType === 'Takeaway';
    const label = isTakeaway ? 'Mang về' : `Bàn ${order.tableNumber || '--'}`;

    return `
      <article class="served-order-row">
        <div class="served-order-primary">
          <strong title="${fmt.escapeHTML(order.code || '')}">${fmt.escapeHTML(shortCode(order))}</strong>
          ${statusBadge(ORDER_STATUS.SERVED)}
          <span class="served-order-time"><i class="bi bi-clock"></i> ${fmt.escapeHTML(fmt.timeAgo(order.updatedAt || order.createdAt))}</span>
        </div>
        <div class="served-order-context">
          <span><i class="bi ${isTakeaway ? 'bi-bag' : 'bi-grid'}"></i> ${fmt.escapeHTML(label)}</span>
          <span><i class="bi bi-person"></i> ${fmt.escapeHTML(order.customerName || 'Khách lẻ')}</span>
        </div>
        <div class="served-order-summary">
          <span>${items.length} món · ${quantity} phần</span>
          <strong>${fmt.escapeHTML(fmt.currency(order.totalAmount))}</strong>
        </div>
        <button type="button" class="btn-detail" data-action="detail" data-id="${fmt.escapeHTML(order.id)}">
          <i class="bi bi-eye"></i> Chi tiết
        </button>
      </article>`;
  }

  /* =====================================================
     RENDER ORDER CARD
     ===================================================== */

  function renderOrderCard(order) {
    const id = order.id;
    const status = normalizeStatus(order.status);
    const items = Array.isArray(order.items) ? order.items : [];
    const busy = state.busyIds.has(id);
    const late = isLate(order);
    const isTakeaway = order.orderType === 'Takeaway';

    const isPreparing = status === ORDER_STATUS.PREPARING;
    const visibleItems = isPreparing ? items : items.slice(0, MAX_ITEMS_ON_CARD);
    const hiddenCount = items.length - visibleItems.length;
    const allItemsPrepared = items.length > 0 && items.every((item) => item.isPrepared);

    const totalQuantity = items.reduce(
      (sum, item) => sum + (Number(item.quantity) || 0),
      0
    );

    const itemRows = visibleItems.length
      ? visibleItems.map((item) => `
          <${isPreparing ? 'label' : 'div'} class="order-item-row ${isPreparing ? 'order-item-row-checkable' : ''} ${item.isPrepared ? 'is-item-prepared' : ''}">
            ${isPreparing ? `
              <input
                class="order-item-check"
                type="checkbox"
                data-order-item-check
                data-order-id="${fmt.escapeHTML(id)}"
                data-item-id="${fmt.escapeHTML(item.id)}"
                aria-label="Đánh dấu ${fmt.escapeHTML(item.name || 'món ăn')} đã hoàn thành"
                ${item.isPrepared ? 'checked' : ''}
                ${busy ? 'disabled' : ''}
              >` : ''}

            <span class="order-item-name">
              ${fmt.escapeHTML(item.name || 'Món ăn')}
              ${Array.isArray(item.comboComponents) && item.comboComponents.length
                ? `<small class="order-item-composition">Gồm: ${item.comboComponents.map((component) => `${fmt.escapeHTML(component.name)} × ${fmt.escapeHTML(component.quantity)}`).join(' · ')}</small>`
                : ''}

              ${
                item.note
                  ? `
                    <small class="order-item-note">
                      <i class="bi bi-chat-left-text"></i>
                      ${fmt.escapeHTML(item.note)}
                    </small>
                  `
                  : ''
              }
            </span>

            <span class="order-item-quantity">
              x${fmt.escapeHTML(item.quantity)}
            </span>
          </${isPreparing ? 'label' : 'div'}>
        `).join('')
      : `
        <div class="order-item-row">
          <span class="order-item-name">
            Chưa có thông tin món
          </span>
        </div>
      `;

    const actions = getActions(status);

    const actionButtons = actions.map((action) => {
      const disabled = busy || (action.to === ORDER_STATUS.READY && !allItemsPrepared);
      return `
      <button
        type="button"
        class="${action.className}"
        data-action="change-status"
        data-id="${fmt.escapeHTML(id)}"
        data-status="${action.to}"
        ${disabled ? 'disabled' : ''}
        ${action.to === ORDER_STATUS.READY && !allItemsPrepared ? 'title="Hãy đánh dấu hoàn thành tất cả món trước"' : ''}
      >
        <i class="bi ${action.icon}"></i>
        ${action.label}
      </button>`;
    }).join('');

    return `
      <article
        class="order-card ${busy ? 'is-busy' : ''} ${late ? 'is-late' : ''}"
        data-order-id="${fmt.escapeHTML(id)}"
      >

        <div class="order-card-header">
          <div>
            <h3
              class="order-number"
              title="${fmt.escapeHTML(order.code || '')}"
            >
              ${fmt.escapeHTML(shortCode(order))}
            </h3>

            <span
              class="order-time"
              title="${fmt.escapeHTML(fmt.dateTime(order.createdAt))}"
            >
              <i class="bi ${late ? 'bi-exclamation-circle-fill' : 'bi-clock'}"></i>
              ${fmt.escapeHTML(fmt.timeAgo(order.createdAt))}
            </span>
          </div>

          ${statusBadge(status)}
        </div>

        <div class="order-meta">

          <div class="order-meta-item">
            <i class="bi ${isTakeaway ? 'bi-bag' : 'bi-grid'}"></i>
            <span>
              ${isTakeaway ? 'Loại đơn' : 'Bàn'}
              <strong>
                ${isTakeaway ? 'Mang về' : fmt.escapeHTML(order.tableNumber || '--')}
              </strong>
            </span>
          </div>

          <div class="order-meta-item">
            <i class="bi bi-person"></i>
            <span>
              ${fmt.escapeHTML(order.customerName || 'Khách lẻ')}
            </span>
          </div>

        </div>

        <div class="order-items">

          <p class="order-items-title">
            Món ăn (${items.length} món · ${totalQuantity} phần${isPreparing ? ` · Hoàn thành ${items.filter((item) => item.isPrepared).length}/${items.length}` : ''})
          </p>

          ${itemRows}

          ${
            hiddenCount > 0
              ? `
                <button
                  type="button"
                  class="order-item-more"
                  data-action="detail"
                  data-id="${fmt.escapeHTML(id)}"
                >
                  + ${hiddenCount} món khác
                </button>
              `
              : ''
          }

        </div>

        ${
          order.note
            ? `
              <p class="order-note">
                <i class="bi bi-sticky"></i>
                ${fmt.escapeHTML(order.note)}
              </p>
            `
            : ''
        }

        <div class="order-card-footer">

          <div>
            <span class="order-total-label">Tổng tiền</span>

            <strong class="order-total">
              ${fmt.escapeHTML(fmt.currency(order.totalAmount))}
            </strong>
            ${Number(order.discountAmount) > 0 ? `<small class="order-promotion-note">Đã giảm ${fmt.escapeHTML(fmt.currency(order.discountAmount))}</small>` : ''}
            ${order.giftDescription ? `<small class="order-promotion-note gift"><i class="bi bi-gift"></i> ${fmt.escapeHTML(order.giftDescription)}</small>` : ''}
          </div>

          <button
            type="button"
            class="btn-detail"
            data-action="detail"
            data-id="${fmt.escapeHTML(id)}"
          >
            <i class="bi bi-eye"></i>
            Chi tiết
          </button>

        </div>

        ${
          actions.length
            ? `<div class="order-actions">${actionButtons}</div>`
            : ''
        }

      </article>
    `;
  }

  /* =====================================================
     PAGINATION
     ===================================================== */

  function renderPagination() {
    const {
      page,
      totalPages,
      total,
      orders
    } = state;

    setText('currentPage', page);

    if (!total) {
      setText('paginationInfo', 'Không có đơn hàng nào');
    } else {
      const from = (page - 1) * PAGE_LIMIT + 1;
      const to = from + orders.length - 1;

      setText(
        'paginationInfo',
        `Trang ${page}/${totalPages} · Hiển thị ${from}–${to} trên tổng ${total} đơn hàng`
      );
    }

    const prev = $('prevPage');
    const next = $('nextPage');

    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= totalPages;
  }

  /* =====================================================
     CHANGE ORDER STATUS
     ===================================================== */

  async function changeStatus(id, targetStatus) {
    if (state.busyIds.has(id)) return;

    const order = state.orders.find((item) => item.id === id);

    if (!order) return;

    const current = normalizeStatus(order.status);
    const target = normalizeStatus(targetStatus);

    if (IS_EMPLOYEE && target === ORDER_STATUS.CANCELLED) {
      ui.toast('Nhân viên không có quyền hủy đơn hàng.', 'error');
      return;
    }

    const action = getActions(current)
      .find((a) => a.to === target);

    if (!action) {
      ui.toast(
        'Không thể chuyển sang trạng thái này.',
        'error'
      );
      return;
    }

    if (action.confirm) {
      const ok = await ui.confirmDialog({
        title: 'Hủy đơn hàng?',

        message:
          `Bạn có chắc muốn hủy đơn ${shortCode(order)} (bàn ${order.tableNumber})? ` +
          'Đơn đã hủy sẽ không thể khôi phục.',

        confirmText: 'Hủy đơn',
        cancelText: 'Giữ lại',
        danger: true,
      });

      if (!ok) return;
    }

    state.busyIds.add(id);
    renderOrders();

    try {
      await api.patch(
        `${API_ORDERS}/${encodeURIComponent(id)}/status`,
        {
          status: target,
        }
      );

      ui.toast(action.success, 'success');

    } catch (error) {
      ui.toast(error.message, 'error', 5000);

    } finally {
      state.busyIds.delete(id);

      renderOrders();

      await refreshAll({ silent: true });
    }
  }

  async function setItemPrepared(orderId, itemId, isPrepared, checkbox) {
    const order = state.orders.find((item) => item.id === orderId);
    const orderItem = order?.items?.find((item) => item.id === itemId);
    if (!order || !orderItem || normalizeStatus(order.status) !== ORDER_STATUS.PREPARING) return;

    checkbox.disabled = true;
    try {
      const result = await api.patch(
        `${API_ORDERS}/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/prepared`,
        { isPrepared },
      );
      orderItem.isPrepared = result.isPrepared;
      renderOrders();
    } catch (error) {
      checkbox.checked = Boolean(orderItem.isPrepared);
      checkbox.disabled = false;
      ui.toast(error.message || 'Không thể cập nhật trạng thái món.', 'error', 5000);
    }
  }

  /* =====================================================
     ORDER DETAIL
     ===================================================== */

  async function showOrderDetail(id) {
    const modal = ui.openModal({
      title: 'Chi tiết đơn hàng',
      size: 'lg',

      html: `
        <div class="loading-state">
          <div class="loading-spinner"></div>
          <p>Đang tải chi tiết...</p>
        </div>
      `,
    });

    try {
      const result = await api.get(
        `${API_ORDERS}/${encodeURIComponent(id)}`
      );

      const order =
        result?.data && !result.id
          ? result.data
          : result;

      if (!order) {
        throw new Error('Không tìm thấy đơn hàng.');
      }

      modal.body.innerHTML = renderOrderDetail(order);

    } catch (error) {
      modal.body.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon error">
            <i class="bi bi-exclamation-triangle"></i>
          </div>

          <h3>Không thể tải chi tiết</h3>

          <p>${fmt.escapeHTML(error.message)}</p>
        </div>
      `;
    }
  }

  function renderOrderDetail(order) {
    const items = Array.isArray(order.items)
      ? order.items
      : [];

    const rows = items.length
      ? items.map((item) => {
          const price = Number(item.unitPrice) || 0;
          const quantity = Number(item.quantity) || 0;

          return `
            <tr>
              <td>
                <div class="detail-item-cell">

                  ${renderItemImage(item, 'detail-item-thumb')}

                  <div>
                    <strong>
                      ${fmt.escapeHTML(item.name || 'Món ăn')}
                    </strong>

                    ${
                      item.note
                        ? `
                          <small class="order-item-note">
                            ${fmt.escapeHTML(item.note)}
                          </small>
                        `
                        : ''
                    }
                  </div>

                </div>
              </td>

              <td class="text-center">
                ${quantity}
              </td>

              <td class="text-right">
                ${fmt.escapeHTML(fmt.currency(price))}
              </td>

              <td class="text-right">
                ${fmt.escapeHTML(fmt.currency(price * quantity))}
              </td>
            </tr>
          `;
        }).join('')
      : `
        <tr>
          <td colspan="4" class="text-center">
            Đơn hàng chưa có món nào.
          </td>
        </tr>
      `;

    return `
      <div class="detail-grid">

        <div>
          <span>Mã đơn</span>
          <strong class="break-all">
            ${fmt.escapeHTML(order.code || order.id)}
          </strong>
        </div>

        <div>
          <span>Trạng thái</span>
          ${statusBadge(order.status)}
        </div>

        <div>
          <span>${order.orderType === 'Takeaway' ? 'Loại đơn' : 'Bàn'}</span>
          <strong>
            ${order.orderType === 'Takeaway' ? 'Mang về' : fmt.escapeHTML(order.tableNumber || '--')}
          </strong>
        </div>

        <div>
          <span>Thanh toán</span>
          <strong>${order.paymentStatus === 'PAID' ? 'Đã thanh toán' : 'Chưa thanh toán'}${order.paymentMethod ? ` · ${({ CASH: 'Tiền mặt', TRANSFER: 'Chuyển khoản', CARD: 'Thẻ' })[order.paymentMethod] || ''}` : ''}</strong>
        </div>

        <div>
          <span>Khách hàng</span>
          <strong>
            ${fmt.escapeHTML(order.customerName || 'Khách lẻ')}
          </strong>
        </div>

        <div>
          <span>Tạo lúc</span>
          <strong>
            ${fmt.escapeHTML(fmt.dateTime(order.createdAt))}
          </strong>
        </div>

        <div>
          <span>Cập nhật</span>
          <strong>
            ${fmt.escapeHTML(fmt.dateTime(order.updatedAt))}
          </strong>
        </div>

      </div>

      ${
        order.note
          ? `
            <p class="order-note">
              <i class="bi bi-sticky"></i>
              ${fmt.escapeHTML(order.note)}
            </p>
          `
          : ''
      }

      <h3 class="detail-title">Danh sách món ăn</h3>

      <div class="detail-table-wrapper">
        <table class="detail-table">

          <thead>
            <tr>
              <th>Tên món</th>
              <th class="text-center">SL</th>
              <th class="text-right">Đơn giá</th>
              <th class="text-right">Thành tiền</th>
            </tr>
          </thead>

          <tbody>
            ${rows}
          </tbody>

        </table>
      </div>

      <div class="detail-total">
        <span>${Number(order.discountAmount) > 0 ? `Tạm tính ${fmt.escapeHTML(fmt.currency(order.subtotalAmount))} · Giảm ${fmt.escapeHTML(fmt.currency(order.discountAmount))}` : 'Tổng cộng'}${order.promotionSummary ? `<small class="order-promotion-note">${fmt.escapeHTML(order.promotionSummary)}</small>` : ''}${order.giftDescription ? `<small class="order-promotion-note gift">Quà tặng: ${fmt.escapeHTML(order.giftDescription)}</small>` : ''}</span>

        <strong>
          ${fmt.escapeHTML(fmt.currency(order.totalAmount))}
        </strong>
      </div>
    `;
  }

  /* =====================================================
     FILTER STATUS
     ===================================================== */

  function selectStatus(status) {
    const next =
      status === 'ALL'
        ? 'ALL'
        : normalizeStatus(status);

    state.status = next;
    state.page = 1;

    document.querySelectorAll('#orderTabs [data-status]')
      .forEach((tab) => {
        tab.classList.toggle(
          'active',
          tab.dataset.status === next
        );
      });

    loadOrders();
  }

  /* =====================================================
     SEARCH
     ===================================================== */

  function handleSearch(value) {
    clearTimeout(state.searchTimer);

    state.searchTimer = setTimeout(() => {
      const keyword = value.trim();

      if (keyword === state.search) return;

      state.search = keyword;
      state.page = 1;

      loadOrders();
    }, 400);
  }

  /* =====================================================
     SUPPORT
     ===================================================== */

  function openSupport() {
    ui.openModal({
      title: 'Hỗ trợ',
      size: 'sm',

      html: `
        <ul class="support-list">

          <li>
            <i class="bi bi-telephone"></i>

            <div>
              <strong>Hotline</strong>
              <span>1900 0000 (8:00 – 22:00)</span>
            </div>
          </li>

          <li>
            <i class="bi bi-envelope"></i>

            <div>
              <strong>Email</strong>
              <span>support@orderflow.vn</span>
            </div>
          </li>

          <li>
            <i class="bi bi-chat-dots"></i>

            <div>
              <strong>Báo lỗi hệ thống</strong>
              <span>
                Liên hệ quản trị viên của nhà hàng.
              </span>
            </div>
          </li>

        </ul>
      `,
    });
  }

  async function openCreateOrderModal() {
    const modal = ui.openModal({
      title: 'Tạo đơn hàng mới',
      size: 'lg',
      html: '<div class="create-order-loading">Đang tải thực đơn và bàn trống...</div>',
      footerHTML: `
        <button type="button" class="of-btn of-btn-ghost" data-create-cancel>Đóng</button>
        <button type="button" class="of-btn of-btn-primary" data-create-submit disabled>
          <i class="bi bi-credit-card"></i> Xác nhận thanh toán và tạo đơn
        </button>
      `,
    });

    try {
      const [menuResponse, tablesResponse] = await Promise.all([
        api.get('/menu?isAvailable=true'),
        api.get('/tables'),
      ]);
      const menuItems = Array.isArray(menuResponse)
        ? menuResponse
        : menuResponse?.data || [];
      const tables = (Array.isArray(tablesResponse)
        ? tablesResponse
        : tablesResponse?.data || []).filter((table) =>
        String(table.status).toUpperCase() === 'AVAILABLE',
      );

      const cart = new Map();
      const cartNotes = new Map();
      let orderType = 'Takeaway';
      let selectedTable = '';
      let customerName = '';
      let paymentMethod = 'CASH';

      const render = () => {
        const selectedItems = [...cart.entries()]
          .map(([id, quantity]) => ({ item: menuItems.find((item) => item.id === id), quantity }))
          .filter((entry) => entry.item);
        const total = selectedItems.reduce(
          (sum, entry) => sum + Number(entry.item.price || 0) * entry.quantity,
          0,
        );
        const menuHtml = menuItems.length
          ? menuItems.map((item) => {
              const quantity = cart.get(item.id) || 0;
              const image = getItemImage(item);
              return `
                <article class="create-menu-item">
                  ${image ? `<img src="${fmt.escapeHTML(image)}" alt="" class="create-menu-image">` : '<div class="create-menu-image create-menu-placeholder"><i class="bi bi-egg-fried"></i></div>'}
                  <div class="create-menu-info">
                    <strong>${fmt.escapeHTML(item.name)}</strong>
                    <span>${fmt.escapeHTML(fmt.currency(item.price))}</span>
                  </div>
                  <div class="create-menu-quantity">
                    <button type="button" data-cart="minus" data-id="${fmt.escapeHTML(item.id)}" aria-label="Giảm số lượng">−</button>
                    <span>${quantity}</span>
                    <button type="button" data-cart="plus" data-id="${fmt.escapeHTML(item.id)}" aria-label="Thêm món">+</button>
                  </div>
                </article>
              `;
            }).join('')
          : '<p class="create-order-empty">Chưa có món nào đang kinh doanh.</p>';

        const cartHtml = selectedItems.length
          ? selectedItems.map(({ item, quantity }) => `
              <div class="create-cart-row">
                <span class="create-cart-item-info"><span>${fmt.escapeHTML(item.name)} <small>× ${quantity}</small></span>
                  <input type="text" class="create-cart-note" data-cart-note="${fmt.escapeHTML(item.id)}" maxlength="255" value="${fmt.escapeHTML(cartNotes.get(item.id) || '')}" placeholder="Ghi chú (không bắt buộc)" aria-label="Ghi chú cho ${fmt.escapeHTML(item.name)}">
                </span>
                <strong>${fmt.escapeHTML(fmt.currency(Number(item.price || 0) * quantity))}</strong>
              </div>
            `).join('')
          : '<p class="create-order-empty">Chọn món để xem hóa đơn.</p>';

        modal.body.innerHTML = `
          <div class="create-order-type" role="group" aria-label="Loại đơn hàng">
            <button type="button" data-order-type="Takeaway" class="${orderType === 'Takeaway' ? 'active' : ''}">
              <i class="bi bi-bag"></i> Mang về
            </button>
            <button type="button" data-order-type="Dine-in" class="${orderType === 'Dine-in' ? 'active' : ''}">
              <i class="bi bi-grid"></i> Ăn tại bàn
            </button>
          </div>
          ${orderType === 'Dine-in' ? `
            <label class="create-order-field">Chọn bàn còn trống
              <select data-order-table>
                <option value="">-- Chọn bàn --</option>
                ${tables.map((table) => `<option value="${fmt.escapeHTML(table.tableNumber)}" ${selectedTable === table.tableNumber ? 'selected' : ''}>Bàn ${fmt.escapeHTML(table.tableNumber)} · ${Number(table.capacity || 0)} chỗ</option>`).join('')}
              </select>
              ${tables.length ? '' : '<small>Hiện không có bàn trống. Hãy chọn Mang về hoặc giải phóng một bàn.</small>'}
            </label>
          ` : '<p class="create-order-hint">Đơn mang về không cần chọn bàn.</p>'}
          <label class="create-order-field">Tên khách (không bắt buộc)
            <input type="text" maxlength="255" data-order-customer value="${fmt.escapeHTML(customerName)}" placeholder="Khách lẻ">
          </label>
          <div class="create-order-columns">
            <section>
              <h3>Thực đơn</h3>
              <div class="create-menu-list">${menuHtml}</div>
            </section>
            <section class="create-order-summary">
              <h3>Hóa đơn</h3>
              <div class="create-cart-list">${cartHtml}</div>
              <div class="create-order-total"><span>Tổng cộng</span><strong>${fmt.escapeHTML(fmt.currency(total))}</strong></div>
              <label class="create-order-field">Phương thức thanh toán
                <select data-order-payment>
                  <option value="CASH" ${paymentMethod === 'CASH' ? 'selected' : ''}>Tiền mặt</option>
                  <option value="TRANSFER" ${paymentMethod === 'TRANSFER' ? 'selected' : ''}>Chuyển khoản</option>
                  <option value="CARD" ${paymentMethod === 'CARD' ? 'selected' : ''}>Thẻ</option>
                </select>
              </label>
              <small class="create-order-hint">Khi xác nhận, hệ thống sẽ ghi nhận đơn đã thanh toán.</small>
            </section>
          </div>
        `;

        const submit = modal.footer.querySelector('[data-create-submit]');
        const tableNumber = selectedTable;
        submit.disabled = selectedItems.length === 0 || (orderType === 'Dine-in' && !tableNumber);
      };

      render();
      modal.body.addEventListener('click', (event) => {
        const typeButton = event.target.closest('[data-order-type]');
        if (typeButton) {
          orderType = typeButton.dataset.orderType;
          render();
          return;
        }
        const cartButton = event.target.closest('[data-cart]');
        if (cartButton) {
          const current = cart.get(cartButton.dataset.id) || 0;
          const next = current + (cartButton.dataset.cart === 'plus' ? 1 : -1);
          if (next > 0) cart.set(cartButton.dataset.id, next);
          else {
            cart.delete(cartButton.dataset.id);
            cartNotes.delete(cartButton.dataset.id);
          }
          render();
        }
      });
      modal.body.addEventListener('change', (event) => {
        if (event.target.matches('[data-order-table]')) {
          selectedTable = event.target.value;
          const submit = modal.footer.querySelector('[data-create-submit]');
          submit.disabled = cart.size === 0 || !event.target.value;
        }
        if (event.target.matches('[data-order-payment]')) {
          paymentMethod = event.target.value;
        }
      });
      modal.body.addEventListener('input', (event) => {
        if (event.target.matches('[data-order-customer]')) {
          customerName = event.target.value;
        }
        if (event.target.matches('[data-cart-note]')) {
          cartNotes.set(event.target.dataset.cartNote, event.target.value.slice(0, 255));
        }
      });
      modal.footer.addEventListener('click', async (event) => {
        if (event.target.closest('[data-create-cancel]')) {
          modal.close();
          return;
        }
        if (!event.target.closest('[data-create-submit]')) return;
        const submit = modal.footer.querySelector('[data-create-submit]');
        if (submit.disabled) return;
        submit.disabled = true;
        try {
          const tableNumber = selectedTable;
          const trimmedCustomerName = customerName.trim();
          const order = await api.post(API_ORDERS, {
            orderType,
            ...(orderType === 'Dine-in' ? { tableNumber } : {}),
            ...(trimmedCustomerName ? { customerName: trimmedCustomerName } : {}),
            paymentMethod,
            items: [...cart.entries()].map(([menuItemId, quantity]) => ({
              menuItemId,
              quantity,
              ...(cartNotes.get(menuItemId)?.trim() ? { note: cartNotes.get(menuItemId).trim() } : {}),
            })),
          });
          window.location.assign(`/receipt.html?orderId=${encodeURIComponent(order.id)}`);
        } catch (error) {
          ui.toast(error.message || 'Không thể tạo đơn hàng.', 'error');
          submit.disabled = false;
        }
      });
    } catch (error) {
      modal.body.innerHTML = `<p class="create-order-error">${fmt.escapeHTML(error.message || 'Không tải được thực đơn hoặc bàn.')}</p>`;
    }
  }

  /* =====================================================
     EVENT LISTENERS
     ===================================================== */

  function bindEvents() {
    const search = $('searchOrder');

    if (search) {
      search.addEventListener('input', (e) => {
        handleSearch(e.target.value);
      });

      search.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          clearTimeout(state.searchTimer);

          state.search = search.value.trim();
          state.page = 1;

          loadOrders();
        }
      });
    }

    const refreshOverview = $('refreshOverview');
    if (refreshOverview) refreshOverview.addEventListener('click', () => loadOverview());

    const tabs = $('orderTabs');

    if (tabs) {
      tabs.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-status]');

        if (tab) {
          selectStatus(tab.dataset.status);
        }
      });
    }

    const refresh = $('refreshOrders');

    if (refresh) {
      refresh.addEventListener('click', () => {
        refreshAll();
      });
    }

    const sort = $('sortOrders');

    if (sort) {
      sort.addEventListener('change', (e) => {
        const option =
          SORT_OPTIONS[e.target.value] ||
          SORT_OPTIONS.newest;

        state.sortBy = option.sortBy;
        state.order = option.order;
        state.page = 1;

        loadOrders();
      });
    }

    const prev = $('prevPage');

    if (prev) {
      prev.addEventListener('click', () => {
        if (state.page > 1) {
          state.page--;
          loadOrders();
        }
      });
    }

    const next = $('nextPage');

    if (next) {
      next.addEventListener('click', () => {
        if (state.page < state.totalPages) {
          state.page++;
          loadOrders();
        }
      });
    }

    const grid = $('orderGrid');

    if (grid) {
      grid.addEventListener('click', (e) => {
        const button = e.target.closest('[data-action]');

        if (!button || button.disabled) return;

        const {
          action,
          id,
          status
        } = button.dataset;

        if (action === 'detail' && id) {
          showOrderDetail(id);
        }

        if (action === 'change-status' && id) {
          changeStatus(id, status);
        }

        if (action === 'reload') {
          refreshAll();
        }
      });

      grid.addEventListener('change', (e) => {
        const checkbox = e.target.closest('[data-order-item-check]');
        if (!checkbox) return;
        setItemPrepared(
          checkbox.dataset.orderId,
          checkbox.dataset.itemId,
          checkbox.checked,
          checkbox,
        );
      });
    }

    const bell = $('notificationButton');

    if (bell) {
      bell.addEventListener('click', () => {
        selectStatus('PENDING');
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        refreshAll({ silent: true });
      }
    });
  }

  /* =====================================================
     AUTO POLLING
     ===================================================== */

  function startPolling() {
    clearInterval(state.pollTimer);

    state.pollTimer = setInterval(() => {
      if (document.hidden) return;

      refreshAll({ silent: true });
    }, POLL_INTERVAL);
  }

  /* =====================================================
     INIT
     ===================================================== */

  function init() {
    setText(
      'currentDate',
      new Date().toLocaleDateString('vi-VN', {
        weekday: 'long',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    );

    bindEvents();

    api.get('/auth/profile').then((profile) => {
      const name = document.querySelector('.profile-info strong');
      const avatar = document.querySelector('.profile-avatar');
      if (name) name.textContent = profile.fullName || profile.username || name.textContent;
      if (avatar) avatar.textContent = (profile.fullName || profile.username || 'A').trim().slice(0, 1).toLocaleUpperCase('vi');
    }).catch(() => {});

    try {
      const paidOrderCode = sessionStorage.getItem('orderflow_payment_success');
      if (paidOrderCode) {
        sessionStorage.removeItem('orderflow_payment_success');
        ui.toast(`Thanh toán đơn ${paidOrderCode} thành công. Đơn đã được thêm vào danh sách.`);
      }
    } catch { /* browser storage may be disabled */ }

    handleRouting();

    startPolling();
  }

  document.addEventListener('DOMContentLoaded', init);

})();
