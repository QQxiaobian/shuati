'use strict';
const store = require('../../utils/store');

Page({
  data: {
    banks: [],
    user: null,
    myId: '',
    loading: false
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    this.setData({ user: store.getUser() });
    this.render();
    if (!store.getDB()) this.reload();
  },

  render() {
    const db = store.getDB();
    if (!db) return;
    const questions = db.questions || [];
    const banks = (db.banks || []).map(b => ({
      id: b.id,
      name: b.name,
      desc: b.desc || '',
      category: b.category || '',
      ownerId: b.ownerId || '',
      count: questions.filter(q => q.bankId === b.id).length,
      chapters: new Set(questions.filter(q => q.bankId === b.id).map(q => q.chapter || '未设置章节')).size
    }));
    const u = store.getUser() || {};
    this.setData({ banks, user: store.getUser(), myId: u.id || '' });
  },

  async reload() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      await store.refresh();
      this.render();
    } catch (e) {
      if (store.isAuthError(e)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '同步失败', content: e.message, showCancel: false });
    } finally {
      this.setData({ loading: false });
      wx.stopPullDownRefresh();
    }
  },

  openBank(e) {
    wx.navigateTo({ url: '/pages/bank/bank?id=' + e.currentTarget.dataset.id });
  },

  onPullDownRefresh() {
    this.reload();
  }
});
