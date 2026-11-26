/* =====================================================
   ORDERFLOW - TRANG THỰC ĐƠN
   File: public/js/menu.js
   API: GET/POST /menu, PATCH /menu/:id,
        POST /menu/:id/image (multipart, field "image")
   Lưu ý: DELETE /menu/:id ở backend chỉ là "ngừng bán"
   (isAvailable = false), nên trang này dùng nút Ngừng bán / Bán lại.
   ===================================================== */
(function () {
  'use strict';

  const { fmt, ui, http, util, formModal } = window.OF;
  const h = fmt.escapeHTML;

  const MENU_CATEGORIES = ['Món ăn', 'Đồ uống'];
  const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
  const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

  const state = {
    items: [],
    promotions: [],
    category: 'Món ăn',
    search: '',
    error: '',
    busy: new Set(),
  };

  const $ = (id) => document.getElementById(id);

  function normalizeCategory(category) {
    const value = String(category || '').trim().toLocaleLowerCase('vi');
    const drinkCategories = ['drink', 'drinks', 'beverage', 'beverages', 'đồ uống', 'do uong'];
    return drinkCategories.includes(value) ? 'Đồ uống' : 'Món ăn';
  }

  /* ---------------- Tải dữ liệu ---------------- */
  async function load({ silent = false } = {}) {
    if (!silent) util.setLoading(true);

    try {
      const [data, promotions] = await Promise.all([
        http.get('/menu'),
        http.get('/promotions').catch(() => []),
      ]);
      state.items = Array.isArray(data) ? data : [];
      state.promotions = Array.isArray(promotions) ? promotions : [];
      state.error = '';
    } catch (error) {
      if (silent) return;
      state.items = [];
      state.error = error.message;
    } finally {
      if (!silent) util.setLoading(false);
    }

    renderFilters();
    render();
  }

  function categories() {
    return [...new Set(state.items.map((item) => item.isCombo ? 'Combo' : normalizeCategory(item.category)))];
  }

  /* ---------------- Hiển thị ---------------- */
  function renderFilters() {
    $('menuCategoryTabs').querySelectorAll('[data-menu-category]').forEach((button) => {
      const active = button.dataset.menuCategory === state.category;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function filtered() {
    const keyword = util.normalize(state.search);

    return state.items.filter((item) => {
      const category = item.isCombo ? 'Combo' : normalizeCategory(item.category);
      if (category !== state.category) return false;
      if (!keyword) return true;

      return util.normalize(item.name).includes(keyword);
    });
  }

  function renderStats() {
    const on = state.items.filter((item) => item.isAvailable).length;

    $('statTotal').textContent = state.items.length;
    $('statOn').textContent = on;
    $('statOff').textContent = state.items.length - on;
    $('statCategories').textContent = categories().length;
  }

  function discountForItem(item) {
    const category = normalizeCategory(item.category);
    return state.promotions
      .filter((promotion) => promotion.type === 'MENU_DISCOUNT' && promotion.state === 'ACTIVE')
      .reduce((best, promotion) => {
        const target = promotion.target || 'ALL';
        const matches = target === 'ALL'
          || (target === 'COMBO' && Boolean(item.isCombo))
          || (target === 'FOOD' && !item.isCombo && category === 'Món ăn')
          || (target === 'DRINK' && !item.isCombo && category === 'Đồ uống');
        return matches ? Math.max(best, Number(promotion.discountPercent) || 0) : best;
      }, 0);
  }

  function renderCard(item) {
    const id = h(item.id);
    const busy = state.busy.has(item.id) ? 'disabled' : '';
    const discountPercent = discountForItem(item);
    const price = Number(item.price) || 0;
    const salePrice = Math.max(0, price - Math.round(price * discountPercent / 100));
    const priceMarkup = discountPercent
      ? `<div class="pg-menu-pricing"><span class="pg-menu-price-original">${h(fmt.currency(price))}</span><strong class="pg-menu-price-sale">${h(fmt.currency(salePrice))}</strong><span class="pg-menu-discount-badge">-${discountPercent}%</span></div>`
      : `<strong class="pg-menu-price">${h(fmt.currency(price))}</strong>`;

    return `
      <article class="pg-menu-card ${item.isAvailable ? '' : 'is-off'}">
        <div class="pg-menu-img">
          <img src="${h(util.imageSrc(item.imageUrl))}" alt="${h(item.name)}"
               loading="lazy" referrerpolicy="no-referrer"
               onerror="this.onerror=null;this.src='${util.PLACEHOLDER_IMG}'">
          <span class="pg-badge ${item.isAvailable ? 'pg-badge-success' : 'pg-badge-muted'}">
            ${item.isAvailable ? 'Đang bán' : 'Ngừng bán'}
          </span>
        </div>

        <div class="pg-menu-body">
          <span class="pg-menu-category">${h(item.isCombo ? 'Combo' : normalizeCategory(item.category))}</span>
          <h3>${h(item.name)}</h3>
          ${priceMarkup}

          <div class="pg-menu-actions">
            <button type="button" class="of-btn of-btn-sm of-btn-ghost"
                    data-action="edit" data-id="${id}" ${busy}>
              <i class="bi bi-pencil"></i><span>Sửa</span>
            </button>
            <button type="button"
                    class="of-btn of-btn-sm ${item.isAvailable ? 'of-btn-ghost' : 'of-btn-primary'}"
                    data-action="toggle" data-id="${id}" ${busy}>
              <i class="bi ${item.isAvailable ? 'bi-slash-circle' : 'bi-arrow-counterclockwise'}"></i>
              <span>${item.isAvailable ? 'Ngừng bán' : 'Bán lại'}</span>
            </button>
          </div>
        </div>
      </article>`;
  }

  function render() {
    renderStats();

    const grid = $('menuGrid');

    if (state.error) {
      grid.innerHTML = util.errorState(state.error);
      return;
    }

    const list = filtered();

    if (!list.length) {
      const filtering = state.search || state.category;

      grid.innerHTML = util.emptyState(
        filtering ? 'Không tìm thấy món nào' : 'Thực đơn đang trống',
        filtering
          ? 'Thử đổi bộ lọc hoặc từ khóa tìm kiếm.'
          : 'Bấm "Thêm món" để tạo món đầu tiên.',
        'bi-cup-hot',
      );
      return;
    }

    grid.innerHTML = list.map(renderCard).join('');
  }

  /* ---------------- Bật / tắt bán ---------------- */
  async function toggle(item) {
    const next = !item.isAvailable;

    if (!next) {
      const ok = await ui.confirmDialog({
        title: 'Ngừng bán món?',
        message: `"${item.name}" sẽ bị ẩn khỏi thực đơn gọi món. Bạn có thể bán lại bất cứ lúc nào.`,
        confirmText: 'Ngừng bán',
      });

      if (!ok) return;
    }

    state.busy.add(item.id);
    render();

    try {
      await http.patch(`/menu/${encodeURIComponent(item.id)}`, { isAvailable: next });
      ui.toast(next ? `Đã bán lại "${item.name}".` : `Đã ngừng bán "${item.name}".`);
    } catch (error) {
      ui.toast(error.message, 'error', 5000);
    } finally {
      state.busy.delete(item.id);
      await load({ silent: true });
    }
  }

  /* ---------------- Form thêm / sửa món ---------------- */
  function menuForm(item = null) {
    const editing = Boolean(item);

    const selectedCategory = item ? normalizeCategory(item.category) : 'Món ăn';

    const modal = formModal({
      title: editing ? 'Sửa món' : 'Thêm món mới',
      size: 'lg',
      submitText: editing ? 'Lưu thay đổi' : 'Thêm món',
      html: `
        <div class="pg-form-grid">
          <div class="pg-form" style="gap:14px">
            <label class="pg-field">
              <span>Tên món *</span>
              <input class="pg-input" name="name" maxlength="150"
                     value="${h(item?.name || '')}" required>
            </label>

            <label class="pg-field">
              <span>Giá bán (VNĐ) *</span>
              <input class="pg-input" type="number" name="price" min="0" step="500"
                     value="${item ? Number(item.price) : ''}" required>
            </label>

            <div class="pg-field">
              <span>Loại món *</span>
              <div class="pg-radio-group pg-category-options">
                <label class="pg-radio pg-category-choice">
                  <input type="radio" name="category" value="Món ăn" ${selectedCategory === 'Món ăn' ? 'checked' : ''} required>
                  <i class="bi bi-egg-fried"></i><span>Món ăn</span>
                </label>
                <label class="pg-radio pg-category-choice">
                  <input type="radio" name="category" value="Đồ uống" ${selectedCategory === 'Đồ uống' ? 'checked' : ''} required>
                  <i class="bi bi-cup-hot"></i><span>Đồ uống</span>
                </label>
              </div>
            </div>

            <label class="pg-switch">
              <input type="checkbox" name="isCombo" ${item?.isCombo ? 'checked' : ''}>
              <span class="pg-switch-track"></span>
              <span>Đây là combo</span>
            </label>

            <label class="pg-switch">
              <input type="checkbox" name="isAvailable" ${!item || item.isAvailable ? 'checked' : ''}>
              <span class="pg-switch-track"></span>
              <span>Đang bán</span>
            </label>
          </div>

          <div class="pg-form" style="gap:14px">
            <img class="pg-image-preview" id="menuPreview"
                 src="${h(util.imageSrc(item?.imageUrl))}" alt="Xem trước ảnh món">

            <label class="pg-field">
              <span>Tải ảnh lên (JPG, PNG, WebP, GIF ≤ 5MB)</span>
              <input class="pg-input" type="file" name="image"
                     accept="image/jpeg,image/png,image/webp,image/gif"
                     style="padding-top:7px">
            </label>

            <label class="pg-field">
              <span>Hoặc dán link ảnh</span>
              <input class="pg-input" name="imageUrl" maxlength="2048"
                     placeholder="https://..." value="${h(item?.imageUrl || '')}">
              <small>Nếu chọn file, ảnh tải lên sẽ được dùng thay cho link.</small>
            </label>
          </div>
        </div>`,

      async onSubmit(form) {
        const data = new FormData(form);
        const name = String(data.get('name') || '').trim();
        const category = String(data.get('category') || '').trim();
        const imageUrl = String(data.get('imageUrl') || '').trim();
        const price = Number(data.get('price'));
        const file = data.get('image');
        const isAvailable = form.elements.isAvailable.checked;

        if (!name) throw new Error('Vui lòng nhập tên món.');
        if (!MENU_CATEGORIES.includes(category)) throw new Error('Vui lòng chọn loại món.');

        if (data.get('price') === '' || !Number.isFinite(price) || price < 0) {
          throw new Error('Giá bán phải là số không âm.');
        }

        if (imageUrl && !/^https?:\/\/|^\//i.test(imageUrl)) {
          throw new Error('Link ảnh phải bắt đầu bằng http://, https:// hoặc /.');
        }

        if (file && file.size > 0) {
          if (!IMAGE_TYPES.includes(file.type)) {
            throw new Error('Chỉ chấp nhận ảnh JPEG, PNG, WebP hoặc GIF.');
          }

          if (file.size > MAX_IMAGE_SIZE) {
            throw new Error('Ảnh vượt quá 5MB.');
          }
        }

        const duplicate = state.items.some(
          (m) =>
            m.id !== item?.id &&
            m.name.trim().toLowerCase() === name.toLowerCase(),
        );

        if (duplicate) throw new Error(`Món "${name}" đã tồn tại trong thực đơn.`);

        const isCombo = form.elements.isCombo.checked;
        const body = { name, price, category, isAvailable, isCombo };

        if (editing) body.imageUrl = imageUrl;
        else if (imageUrl) body.imageUrl = imageUrl;

        let saved;

        if (editing) {
          saved = await http.patch(`/menu/${encodeURIComponent(item.id)}`, body);
        } else {
          saved = await http.post('/menu', body);
        }

        // Tải ảnh lên (nếu có chọn file)
        if (file && file.size > 0) {
          const upload = new FormData();
          upload.append('image', file);

          try {
            await http.upload(`/menu/${encodeURIComponent(saved.id)}/image`, upload);
          } catch (error) {
            await load({ silent: true });
            ui.toast(`Đã lưu món nhưng tải ảnh lỗi: ${error.message}`, 'warning', 6000);
            return;
          }
        }

        ui.toast(editing ? 'Đã cập nhật món.' : `Đã thêm món "${name}".`);
        await load({ silent: true });
      },
    });

    // Xem trước ảnh khi chọn file hoặc dán link
    const form = modal.body.querySelector('form');
    const preview = form.querySelector('#menuPreview');
    let objectUrl = '';

    const setPreview = (src) => {
      preview.onerror = () => {
        preview.onerror = null;
        preview.src = util.PLACEHOLDER_IMG;
      };
      preview.src = src;
    };

    form.elements.image.addEventListener('change', () => {
      const file = form.elements.image.files[0];

      if (objectUrl) URL.revokeObjectURL(objectUrl);

      if (file) {
        objectUrl = URL.createObjectURL(file);
        setPreview(objectUrl);
      }
    });

    form.elements.imageUrl.addEventListener('change', () => {
      if (!form.elements.image.files[0]) {
        setPreview(util.imageSrc(form.elements.imageUrl.value));
      }
    });
  }

  /* ---------------- Sự kiện ---------------- */
  function bind() {
    $('refreshButton').addEventListener('click', () => load());
    $('addMenu').addEventListener('click', () => menuForm());

    $('menuCategoryTabs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-menu-category]');
      if (!button) return;
      state.category = button.dataset.menuCategory;
      renderFilters();
      render();
    });

    $('menuGrid').addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button || button.disabled) return;

      const { action, id } = button.dataset;

      if (action === 'reload') return load();

      const item = state.items.find((m) => m.id === id);
      if (!item) return;

      if (action === 'edit') menuForm(item);
      if (action === 'toggle') toggle(item);
    });

    util.onSearch((query) => {
      state.search = query;
      render();
    });
  }

  bind();
  load();
})();
