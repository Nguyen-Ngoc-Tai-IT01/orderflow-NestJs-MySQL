(function () {
  'use strict';

  const { auth, fmt, ui, http } = window.OF;
  const $ = (id) => document.getElementById(id);
  const ROLE_LABEL = { Admin: 'Quản trị viên', Manager: 'Quản lý', Employee: 'Nhân viên' };

  async function loadProfile() {
    try {
      const profile = await http.get('/auth/profile');
      $('profileDisplayName').textContent = profile.fullName || profile.username;
      $('profileAvatar').textContent = (profile.fullName || profile.username || 'A').trim().slice(0, 1).toLocaleUpperCase('vi');
      $('profileRole').textContent = ROLE_LABEL[profile.role] || profile.role;
      $('profileCreatedAt').textContent = fmt.date(profile.createdAt);
      $('profileFullName').value = profile.fullName || '';
      $('profileUsername').value = profile.username || '';
    } catch (error) {
      ui.toast(error.message || 'Không tải được thông tin tài khoản.', 'error');
    }
  }

  $('profileInfoForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const fullName = $('profileFullName').value.trim();
    if (!fullName) {
      ui.toast('Vui lòng nhập họ và tên.', 'error');
      return;
    }
    try {
      const profile = await http.patch('/auth/profile', { fullName });
      $('profileDisplayName').textContent = profile.fullName;
      $('profileAvatar').textContent = profile.fullName.trim().slice(0, 1).toLocaleUpperCase('vi');
      ui.toast('Đã cập nhật thông tin cá nhân.');
    } catch (error) {
      ui.toast(error.message || 'Không cập nhật được thông tin.', 'error');
    }
  });

  $('profilePasswordForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const currentPassword = form.elements.currentPassword.value;
    const newPassword = form.elements.newPassword.value;
    const confirmPassword = form.elements.confirmPassword.value;
    if (newPassword.length < 6) {
      ui.toast('Mật khẩu mới cần ít nhất 6 ký tự.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      ui.toast('Mật khẩu xác nhận không khớp.', 'error');
      return;
    }
    try {
      await http.patch('/auth/profile', { currentPassword, newPassword });
      form.reset();
      ui.toast('Đã đổi mật khẩu thành công.');
    } catch (error) {
      ui.toast(error.message || 'Không đổi được mật khẩu.', 'error');
    }
  });

  $('profileLogout').addEventListener('click', async () => {
    const accepted = await ui.confirmDialog({
      title: 'Đăng xuất?',
      message: 'Bạn sẽ cần đăng nhập lại để tiếp tục sử dụng OrderFlow.',
      confirmText: 'Đăng xuất',
      cancelText: 'Ở lại',
      danger: true,
    });
    if (accepted) auth.logout();
  });

  loadProfile();
})();
