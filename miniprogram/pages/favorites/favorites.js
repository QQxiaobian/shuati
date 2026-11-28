'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

Page({
  data: {
    groups: [],
    total: 0
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    if (!store.getDB()) {
      this.reload();
      return;
    }
    this.load();
  },

  async reload() {
    try {
      await store.refresh();
      this.load();
    } catch (e) {
      if (store.isAuthError(e)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '同步失败', content: e.message, showCancel: false });
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  onPullDownRefresh() {
    this.reload();
  },

  load() {
    const favs = store.myFavorites().filter(f => {
      const q = store.questionById(f.questionId);
      const b = q && store.bankById(q.bankId);
      return q && b && store.canReadBank(b);
    });
    const groups = [];
    const byBank = {};
    favs.forEach(f => {
      const q = store.questionById(f.questionId);
      const b = store.bankById(q.bankId);
      if (!byBank[q.bankId]) {
        byBank[q.bankId] = { bankId: q.bankId, bankName: b.name || '题库', items: [] };
        groups.push(byBank[q.bankId]);
      }
      byBank[q.bankId].items.push({
        id: f.id,
        qid: q.id,
        stem: q.stem || '',
        typeName: U.typeName(q.type),
        chapter: q.chapter || '未设置章节',
        time: U.fmtTime(f.createdAt).slice(0, 10)
      });
    });
    groups.forEach(g => {
      const p = store.findProgress('fav', g.bankId, 'practice');
      const r = store.findProgress('fav', g.bankId, 'recite');
      g.count = g.items.length;
      g.pText = p && p.qids && p.qids.length ? '继续刷题（' + ((p.idx || 0) + 1) + '/' + p.qids.length + '）' : '刷题';
      g.rText = r && r.qids && r.qids.length ? '继续背题（' + ((r.idx || 0) + 1) + '/' + r.qids.length + '）' : '背题';
    });
    this.setData({ groups, total: favs.length });
  },

  startGroup(e) {
    const bankId = e.currentTarget.dataset.bank || '';
    const mode = e.currentTarget.dataset.mode === 'recite' ? 'recite' : 'practice';
    const saved = store.findProgress('fav', bankId || null, mode);
    if (saved && Array.isArray(saved.qids) && saved.qids.length) {
      app.globalData.ps = {
        scope: 'fav', bankId: bankId || null, mode,
        qids: saved.qids, idx: saved.idx || 0, answers: saved.answers || {},
        startTs: saved.startTs || U.nowTs(), autoNext: false,
        backUrl: '/pages/favorites/favorites'
      };
      wx.navigateTo({ url: '/pages/practice/practice' });
      return;
    }
    const qids = store.myFavorites().filter(f => {
      const q = store.questionById(f.questionId);
      const b = q && store.bankById(q.bankId);
      return q && b && store.canReadBank(b) && (!bankId || q.bankId === bankId);
    }).map(f => f.questionId);
    if (!qids.length) return wx.showToast({ title: '没有可练习的收藏题目', icon: 'none' });
    app.globalData.ps = {
      scope: 'fav', bankId: bankId || null, mode, qids, idx: 0, answers: {},
      startTs: U.nowTs(), autoNext: false, backUrl: '/pages/favorites/favorites'
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  practiceOne(e) {
    const qid = e.currentTarget.dataset.qid;
    const q = store.questionById(qid);
    if (!q) return;
    app.globalData.ps = {
      scope: 'one', bankId: q.bankId, mode: 'practice', qids: [qid], idx: 0,
      answers: {}, startTs: U.nowTs(), autoNext: false, noProgress: true,
      backUrl: '/pages/favorites/favorites'
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  removeFav(e) {
    const qid = e.currentTarget.dataset.qid;
    const q = store.questionById(qid);
    if (!q) return;
    store.toggleFav(q);
    this.load();
    wx.showToast({ title: '已取消收藏', icon: 'none' });
  },

  locateBank(e) {
    wx.navigateTo({ url: '/pages/bank/bank?id=' + e.currentTarget.dataset.id });
  }
});
