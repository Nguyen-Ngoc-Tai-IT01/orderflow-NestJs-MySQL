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
    foodGroupFilter: 'ALL',
    search: '',
    error: '',
    busy: new Set(),
    canManage: window.OF.auth.getUser()?.role === 'Admin',
    canToggle: ['Admin', 'Manager'].includes(window.OF.auth.getUser()?.role),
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
    $('addMenuLabel').textContent = state.category === 'Combo' ? 'Tạo combo' : 'Thêm món';
    $('addMenu').style.display = state.canManage ? '' : 'none';
    const foodGroupFilter = $('foodGroupFilter');
    foodGroupFilter.hidden = state.category !== 'Món ăn';
    foodGroupFilter.querySelectorAll('[data-food-group-filter]').forEach((button) => {
      const active = button.dataset.foodGroupFilter === state.foodGroupFilter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
      const countTarget = button.querySelector('[data-group-count]');
      if (countTarget) {
        const group = button.dataset.foodGroupFilter;
        const count = state.items.filter((item) => !item.isCombo
          && normalizeCategory(item.category) === 'Món ăn'
          && (group === 'ALL' || (item.foodGroup || 'Món chính') === group)).length;
        countTarget.textContent = String(count);
      }
    });
  }

  function filtered() {
    const keyword = util.normalize(state.search);

    return state.items
      .filter((item) => {
        const category = item.isCombo ? 'Combo' : normalizeCategory(item.category);
        if (category !== state.category) return false;
        if (category === 'Món ăn' && state.foodGroupFilter !== 'ALL'
          && (item.foodGroup || 'Món chính') !== state.foodGroupFilter) return false;
        if (!keyword) return true;

        return util.normalize(item.name).includes(keyword);
      })
      .sort((a, b) => Number(b.isAvailable) - Number(a.isAvailable));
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
    const originalPrice = item.isCombo ? Number(item.originalPrice) || 0 : price;
    const hasPriceCompare = item.isCombo || discountPercent > 0;
    const savingsPercent = originalPrice > salePrice && originalPrice > 0
      ? Math.round((originalPrice - salePrice) * 100 / originalPrice)
      : 0;
    const priceMarkup = hasPriceCompare
      ? `<div class="pg-menu-pricing">
          <span class="pg-menu-price-original">${item.isCombo ? 'Giá lẻ ' : ''}${h(fmt.currency(originalPrice))}</span>
          <strong class="pg-menu-price-sale">${item.isCombo ? 'Giá combo ' : ''}${h(fmt.currency(salePrice))}</strong>
          ${savingsPercent ? `<span class="pg-menu-discount-badge">Tiết kiệm ${savingsPercent}%</span>` : ''}
        </div>`
      : `<strong class="pg-menu-price">${h(fmt.currency(price))}</strong>`;
    const composition = item.isCombo && Array.isArray(item.comboItems)
      ? `<p class="pg-menu-composition"><i class="bi bi-basket2"></i> ${item.comboItems.map((component) => `${h(component.item?.name || 'Món ăn')} × ${Number(component.quantity) || 1}`).join(' · ')}</p>`
      : '';
    const toggleButton = `<button type="button" class="of-btn of-btn-sm ${item.isAvailable ? 'of-btn-ghost' : 'of-btn-primary'}" data-action="toggle" data-id="${id}" ${busy}>
      <i class="bi ${item.isAvailable ? 'bi-slash-circle' : 'bi-arrow-counterclockwise'}"></i>
      <span>${item.isAvailable ? 'Ngừng bán' : 'Tiếp tục bán'}</span>
    </button>`;
    const actions = !item.isAvailable
      ? state.canToggle ? `<div class="pg-menu-actions is-single-action">${toggleButton}</div>` : ''
      : state.canManage
        ? `<div class="pg-menu-actions"><button type="button" class="of-btn of-btn-sm of-btn-ghost" data-action="edit" data-id="${id}" ${busy}><i class="bi bi-pencil"></i><span>Sửa</span></button>${toggleButton}</div>`
        : state.canToggle ? `<div class="pg-menu-actions is-single-action">${toggleButton}</div>` : '';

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
          <span class="pg-menu-category">${h(item.isCombo ? 'Combo' : item.category === 'Món ăn' ? `Món ăn · ${item.foodGroup || 'Món chính'}` : normalizeCategory(item.category))}</span>
          <h3>${h(item.name)}</h3>
          ${composition}
          ${priceMarkup}

          ${actions}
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

  function bindImagePreview(form) {
    const preview = form.querySelector('#menuPreview');
    if (!preview) return;
    let objectUrl = '';
    const setPreview = (src) => {
      preview.onerror = () => { preview.onerror = null; preview.src = util.PLACEHOLDER_IMG; };
      preview.src = src;
    };
    form.elements.image.addEventListener('change', () => {
      const file = form.elements.image.files[0];
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (file) { objectUrl = URL.createObjectURL(file); setPreview(objectUrl); }
    });
    form.elements.imageUrl.addEventListener('change', () => {
      if (!form.elements.image.files[0]) setPreview(util.imageSrc(form.elements.imageUrl.value));
    });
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

            <label class="pg-field" id="foodGroupField" ${selectedCategory === 'Món ăn' ? '' : 'hidden'}>
              <span>Nhóm món ăn *</span>
              <select class="pg-input" name="foodGroup">
                <option value="Món chính" ${(item?.foodGroup || 'Món chính') === 'Món chính' ? 'selected' : ''}>Món chính</option>
                <option value="Món ngọt" ${item?.foodGroup === 'Món ngọt' ? 'selected' : ''}>Món ngọt</option>
              </select>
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
        const foodGroup = String(data.get('foodGroup') || '').trim();
        const imageUrl = String(data.get('imageUrl') || '').trim();
        const price = Number(data.get('price'));
        const file = data.get('image');
        const isAvailable = form.elements.isAvailable.checked;

        if (!name) throw new Error('Vui lòng nhập tên món.');
        if (!MENU_CATEGORIES.includes(category)) throw new Error('Vui lòng chọn loại món.');
        if (category === 'Món ăn' && !['Món chính', 'Món ngọt'].includes(foodGroup)) {
          throw new Error('Vui lòng chọn nhóm món chính hoặc món ngọt.');
        }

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

        const body = {
          name,
          price,
          category,
          foodGroup: category === 'Món ăn' ? foodGroup : null,
          isAvailable,
          isCombo: false,
        };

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

    const form = modal.body.querySelector('form');
    bindImagePreview(form);
    const foodGroupField = form.querySelector('#foodGroupField');
    form.querySelectorAll('input[name="category"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        foodGroupField.hidden = radio.value !== 'Món ăn';
      });
    });
  }

  function comboForm(item = null) {
    const editing = Boolean(item);
    const selectedComponents = new Map((item?.comboItems || []).map((component) => [
      component.menuItemId,
      Number(component.quantity) || 1,
    ]));
    const options = state.items.filter((candidate) =>
      !candidate.isCombo && (candidate.isAvailable || selectedComponents.has(candidate.id)),
    );
    const renderComponent = (candidate) => {
      const selected = selectedComponents.has(candidate.id);
      return `<label class="combo-component-option ${selected ? 'is-selected' : ''}">
        <input type="checkbox" name="comboItemId" value="${h(candidate.id)}" ${selected ? 'checked' : ''}>
        <span class="combo-component-name"><strong>${h(candidate.name)}</strong><small>${h(fmt.currency(candidate.price))} mỗi món${candidate.isAvailable ? '' : ' · Ngừng bán'}</small></span>
        <span class="combo-component-quantity"><span>Số lượng</span><input type="number" name="quantity_${h(candidate.id)}" min="1" step="1" value="${selectedComponents.get(candidate.id) || 1}" ${selected ? '' : 'disabled'}></span>
      </label>`;
    };
    const componentGroups = ['Món ăn', 'Đồ uống'].map((category) => {
      const groupedItems = options.filter((candidate) => normalizeCategory(candidate.category) === category);
      return `<section class="combo-component-group" data-combo-group="${category}" ${category === 'Đồ uống' ? 'hidden' : ''}>
        <h4>${category}<span>${groupedItems.length}</span></h4>
        ${groupedItems.length ? groupedItems.map(renderComponent).join('') : '<p class="combo-component-filter-empty">Chưa có món thuộc nhóm này.</p>'}
      </section>`;
    }).join('');
    const componentList = options.length ? componentGroups : '<div class="combo-components-empty">Hãy tạo món ăn hoặc đồ uống trước khi tạo combo.</div>';
    const foodCount = options.filter((candidate) => normalizeCategory(candidate.category) === 'Món ăn').length;
    const drinkCount = options.filter((candidate) => normalizeCategory(candidate.category) === 'Đồ uống').length;
    const modal = formModal({
      title: editing ? 'Sửa combo' : 'Tạo combo mới',
      size: 'lg',
      submitText: editing ? 'Lưu combo' : 'Tạo combo',
      html: `<div class="pg-form-grid combo-form-grid">
        <div class="pg-form" style="gap:14px">
          <label class="pg-field"><span>Tên combo *</span><input class="pg-input" name="name" maxlength="150" value="${h(item?.name || '')}" required></label>
          <label class="pg-field"><span>Giá combo (VNĐ) *</span><input class="pg-input" name="price" type="number" min="0" step="500" value="${item ? Number(item.price) : ''}" required></label>
          <label class="pg-switch"><input type="checkbox" name="isAvailable" ${!item || item.isAvailable ? 'checked' : ''}><span class="pg-switch-track"></span><span>Đang bán</span></label>
          <div class="combo-original-preview"><span>Tổng giá các món lẻ</span><strong id="comboOriginalPreview">0 ₫</strong><small>Giá combo nhập ở trên sẽ hiển thị cạnh tổng giá này.</small></div>
        </div>
        <div class="pg-form" style="gap:9px">
          <div class="combo-components-heading"><strong>Chọn món có sẵn</strong><small>Chọn món và điều chỉnh số lượng trong combo.</small></div>
          <div class="combo-component-tabs" role="tablist" aria-label="Lọc nhóm món trong combo">
            <button type="button" class="is-active" role="tab" aria-selected="true" data-combo-category="Món ăn">Món ăn <span>${foodCount}</span></button>
            <button type="button" role="tab" aria-selected="false" data-combo-category="Đồ uống">Đồ uống <span>${drinkCount}</span></button>
          </div>
          <input class="pg-input combo-component-search" type="search" id="comboComponentSearch" placeholder="Tìm món theo tên..." aria-label="Tìm món trong nhóm đang chọn">
          <div class="combo-component-list" id="comboComponentList">${componentList}</div>
          <img class="pg-image-preview" id="menuPreview" src="${h(util.imageSrc(item?.imageUrl))}" alt="Xem trước ảnh combo">
          <label class="pg-field"><span>Tải ảnh combo (không bắt buộc)</span><input class="pg-input" type="file" name="image" accept="image/jpeg,image/png,image/webp,image/gif"></label>
          <label class="pg-field"><span>Hoặc link ảnh</span><input class="pg-input" name="imageUrl" maxlength="2048" placeholder="https://..." value="${h(item?.imageUrl || '')}"></label>
        </div>
      </div>`,
      async onSubmit(form) {
        const data = new FormData(form);
        const name = String(data.get('name') || '').trim();
        const priceValue = data.get('price');
        const price = Number(priceValue);
        const imageUrl = String(data.get('imageUrl') || '').trim();
        const file = data.get('image');
        const componentIds = data.getAll('comboItemId').map(String);
        const comboItems = componentIds.map((menuItemId) => ({
          menuItemId,
          quantity: Number(form.elements[`quantity_${menuItemId}`].value),
        }));
        if (!name) throw new Error('Vui lòng nhập tên combo.');
        if (priceValue === '' || !Number.isFinite(price) || price < 0) throw new Error('Giá combo phải là số không âm.');
        if (!comboItems.length) throw new Error('Hãy chọn ít nhất một món cho combo.');
        if (comboItems.some((component) => !Number.isInteger(component.quantity) || component.quantity < 1)) throw new Error('Số lượng mỗi món phải từ 1 trở lên.');
        if (imageUrl && !/^https?:\/\/|^\//i.test(imageUrl)) throw new Error('Link ảnh phải bắt đầu bằng http://, https:// hoặc /.');
        if (file && file.size > 0 && !IMAGE_TYPES.includes(file.type)) throw new Error('Chỉ chấp nhận ảnh JPEG, PNG, WebP hoặc GIF.');
        if (file && file.size > MAX_IMAGE_SIZE) throw new Error('Ảnh vượt quá 5MB.');
        const duplicate = state.items.some((candidate) => candidate.id !== item?.id && candidate.name.trim().toLowerCase() === name.toLowerCase());
        if (duplicate) throw new Error(`Tên "${name}" đã có trong thực đơn.`);
        const body = { name, price, category: 'Món ăn', isCombo: true, isAvailable: form.elements.isAvailable.checked, comboItems };
        if (editing || imageUrl) body.imageUrl = imageUrl;
        const saved = editing
          ? await http.patch(`/menu/${encodeURIComponent(item.id)}`, body)
          : await http.post('/menu', body);
        if (file && file.size > 0) {
          const upload = new FormData();
          upload.append('image', file);
          try { await http.upload(`/menu/${encodeURIComponent(saved.id)}/image`, upload); }
          catch (error) { await load({ silent: true }); ui.toast(`Đã lưu combo nhưng tải ảnh lỗi: ${error.message}`, 'warning', 6000); return; }
        }
        ui.toast(editing ? `Đã cập nhật combo "${name}".` : `Đã tạo combo "${name}".`);
        state.category = 'Combo';
        await load({ silent: true });
      },
    });
    const form = modal.body.querySelector('form');
    bindImagePreview(form);
    const componentTabs = form.querySelectorAll('[data-combo-category]');
    componentTabs.forEach((tab) => tab.addEventListener('click', () => {
      const category = tab.dataset.comboCategory;
      componentTabs.forEach((candidate) => {
        const active = candidate === tab;
        candidate.classList.toggle('is-active', active);
        candidate.setAttribute('aria-selected', String(active));
      });
      form.querySelectorAll('.combo-component-group').forEach((group) => {
        group.hidden = group.dataset.comboGroup !== category;
      });
      filterComboComponents();
    }));
    form.querySelector('#comboComponentSearch').addEventListener('input', filterComboComponents);
    const updateOriginalPreview = () => {
      const total = [...form.querySelectorAll('input[name="comboItemId"]:checked')].reduce((sum, checkbox) => {
        const quantity = Number(form.elements[`quantity_${checkbox.value}`].value) || 0;
        return sum + (Number(checkbox.closest('.combo-component-option').dataset.price) || 0) * quantity;
      }, 0);
      $('comboOriginalPreview').textContent = fmt.currency(total);
    };
    form.querySelectorAll('.combo-component-option').forEach((option) => {
      const checkbox = option.querySelector('input[name="comboItemId"]');
      const quantity = option.querySelector('input[type="number"]');
      option.dataset.price = String(Number(state.items.find((candidate) => candidate.id === checkbox.value)?.price) || 0);
      checkbox.addEventListener('change', () => {
        quantity.disabled = !checkbox.checked;
        option.classList.toggle('is-selected', checkbox.checked);
        updateOriginalPreview();
      });
      quantity.addEventListener('input', updateOriginalPreview);
    });
    updateOriginalPreview();

    function filterComboComponents() {
      const activeCategory = form.querySelector('[data-combo-category].is-active')?.dataset.comboCategory;
      const keyword = util.normalize(form.querySelector('#comboComponentSearch').value);
      form.querySelectorAll('.combo-component-group').forEach((group) => {
        let visibleCount = 0;
        group.querySelectorAll('.combo-component-option').forEach((option) => {
          const matches = group.dataset.comboGroup === activeCategory
            && (!keyword || util.normalize(option.querySelector('.combo-component-name strong').textContent).includes(keyword));
          option.hidden = !matches;
          if (matches) visibleCount += 1;
        });
        const empty = group.querySelector('.combo-component-filter-empty');
        if (group.dataset.comboGroup === activeCategory && visibleCount === 0) {
          if (!empty) group.insertAdjacentHTML('beforeend', '<p class="combo-component-filter-empty">Không tìm thấy món phù hợp.</p>');
        } else if (empty) empty.remove();
      });
    }
  }

  /* ---------------- Sự kiện ---------------- */
  function bind() {
    $('refreshButton').addEventListener('click', () => load());
    $('addMenu').addEventListener('click', () => {
      if (!state.canManage) return;
      state.category === 'Combo' ? comboForm() : menuForm();
    });

    $('menuCategoryTabs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-menu-category]');
      if (!button) return;
      state.category = button.dataset.menuCategory;
      renderFilters();
      render();
    });

    $('foodGroupFilter').addEventListener('click', (event) => {
      const button = event.target.closest('[data-food-group-filter]');
      if (!button) return;
      state.foodGroupFilter = button.dataset.foodGroupFilter;
      renderFilters();
      render();
    });

    $('menuGrid').addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button || button.disabled) return;

      const { action, id } = button.dataset;

      if ((!state.canManage && action === 'edit') || (!state.canToggle && action === 'toggle')) return;

      if (action === 'reload') return load();

      const item = state.items.find((m) => m.id === id);
      if (!item) return;

      if (action === 'edit') item.isCombo ? comboForm(item) : menuForm(item);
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
