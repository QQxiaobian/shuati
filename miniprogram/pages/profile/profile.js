'use strict';
const store = require('../../utils/store');
const api = require('../../utils/api');

Page({
  data: {
    user: {},
    avatar: '?',
    server: '',
    syncing: false,
    version: '1.2.1',
    favCount: 0,
    stats: { banks: 0, questions: 0, wrong: 0, records: 0 }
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
  goFavorites() { wx.navigateTo({ url: '/pages/favorites/favorites' }); },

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
