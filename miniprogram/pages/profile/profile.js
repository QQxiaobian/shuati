'use strict';
const store = require('../../utils/store');
const api = require('../../utils/api');
const U = require('../../utils/util');

Page({
  data: {
    user: {},
    avatar: '?',
    server: '',
    syncing: false,
    version: '1.2.3',
    favCount: 0,
    stats: { banks: 0, questions: 0, wrong: 0, records: 0 },
    showPwd: false,
    pwdOld: '',
    pwdNew: '',
    pwdNew2: '',
    pwdLoading: false
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    const u = store.getUser() || {};
    this.setData({
      user: u,
      avatar: String(u.nickname || u.username || '?').slice(0, 1),
      server: api.baseUrl()
    });
    this.renderStats();
  },

  renderStats() {
    const db = store.getDB() || {};
    const u = store.getUser() || {};
    const banks = (db.banks || []).filter(b => b.ownerId === u.id).length;
    const questions = (db.questions || []).filter(q => {
      const b = (db.banks || []).find(x => x.id === q.bankId);
      return b && b.ownerId === u.id;
    }).length;
    const wrong = store.wrongList().filter(w => w.status === 'unmastered').length;
    const records = store.myRecords().length;
    this.setData({
      stats: { banks, questions, wrong, records },
      favCount: store.myFavorites().length,
      user: u,
      avatar: String(u.nickname || u.username || '?').slice(0, 1)
    });
  },

  goSearch() { wx.navigateTo({ url: '/pages/search/search' }); },
  goFavorites() { wx.switchTab({ url: '/pages/favorites/favorites' }); },

  editNickname() {
    const u = store.getUser() || {};
    wx.showModal({
      title: '修改昵称',
      editable: true,
      content: '当前昵称：' + (u.nickname || '未设置'),
      placeholderText: '请输入 1–30 个字符',
      success: async res => {
        if (!res.confirm) return;
        const nick = String(res.content || '').trim();
        if (!nick) return wx.showToast({ title: '昵称不能为空', icon: 'none' });
        if (Array.from(nick).length > 30) {
          return wx.showToast({ title: '昵称最多 30 个字符', icon: 'none' });
        }
        store.put('users', Object.assign({}, u, { nickname: nick }));
        try {
          await store.flush();
          await store.refresh();
          this.onShow();
          wx.showToast({ title: '昵称已保存', icon: 'success' });
        } catch (e) {
          if (store.isAuthError(e)) {
            store.clear();
            wx.reLaunch({ url: '/pages/login/login' });
            return;
          }
          wx.showModal({ title: '保存失败', content: e.message, showCancel: false });
        }
      }
    });
  },

  openPwd() {
    this.setData({ showPwd: true, pwdOld: '', pwdNew: '', pwdNew2: '', pwdLoading: false });
  },

  closePwd() {
    if (this.data.pwdLoading) return;
    this.setData({ showPwd: false });
  },

  onPwdOld(e) { this.setData({ pwdOld: e.detail.value }); },
  onPwdNew(e) { this.setData({ pwdNew: e.detail.value }); },
  onPwdNew2(e) { this.setData({ pwdNew2: e.detail.value }); },
  noop() {},

  async submitPwd() {
    if (this.data.pwdLoading) return;
    const u = store.getUser() || {};
    const oldP = String(this.data.pwdOld || '');
    const p1 = String(this.data.pwdNew || '');
    const p2 = String(this.data.pwdNew2 || '');
    if (p1.length < 8 || p1.length > 64 || !/[A-Za-z]/.test(p1) || !/[0-9]/.test(p1)) {
      return wx.showToast({ title: '新密码需 8–64 位且含字母和数字', icon: 'none' });
    }
    if (p1 === u.username) return wx.showToast({ title: '密码不能与用户名相同', icon: 'none' });
    if (p1 !== p2) return wx.showToast({ title: '两次输入不一致', icon: 'none' });
    this.setData({ pwdLoading: true });
    try {
      const r = await api.request('/api/auth', {
        method: 'POST',
        data: { action: 'changepwd', old: U.hashPwd(oldP), pwd: U.hashPwd(p1) }
      });
      if (!r.ok) throw new Error(r.error || '修改失败');
      wx.showModal({
        title: '密码已修改',
        content: '请使用新密码重新登录。',
        showCancel: false,
        success: () => {
          store.clear();
          wx.reLaunch({ url: '/pages/login/login' });
        }
      });
    } catch (e) {
      if (store.isAuthError(e)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '修改失败', content: e.message, showCancel: false });
    } finally {
      this.setData({ pwdLoading: false });
    }
  },

  onServer(e) {
    this.setData({ server: e.detail.value });
  },

  saveServer() {
    const raw = String(this.data.server || '').trim();
    if (!raw) return wx.showToast({ title: '请填写服务器地址', icon: 'none' });
    if (!/^https?:\/\//i.test(raw)) {
      return wx.showToast({ title: '地址需以 http:// 或 https:// 开头', icon: 'none' });
    }
    const saved = api.setBaseUrl(raw);
    this.setData({ server: saved });
    wx.showModal({
      title: '服务器地址已保存',
      content: '连接新服务器需要重新登录。',
      showCancel: false,
      success: () => {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
      }
    });
  },

  resetServer() {
    const saved = api.setBaseUrl(api.DEFAULT_BASE);
    this.setData({ server: saved });
    wx.showModal({
      title: '已恢复默认地址',
      content: '连接默认服务器需要重新登录。',
      showCancel: false,
      success: () => {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
      }
    });
  },

  async syncNow() {
    if (this.data.syncing) return;
    this.setData({ syncing: true });
    try {
      await store.refresh();
      this.renderStats();
      wx.showToast({ title: '已同步', icon: 'success' });
    } catch (e) {
      if (store.isAuthError(e)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '同步失败', content: e.message, showCancel: false });
    } finally {
      this.setData({ syncing: false });
    }
  },

  logout() {
    wx.showModal({
      title: '退出登录',
      content: '确定退出当前账号吗？本地未同步的修改会先尝试保存。',
      success: async res => {
        if (!res.confirm) return;
        try { await store.flush(); } catch (e) { /* 离线也允许退出 */ }
        await store.logout();
        wx.reLaunch({ url: '/pages/login/login' });
      }
    });
  }
});
