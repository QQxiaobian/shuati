'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

const TYPE_LABELS = ['全部题型'].concat(U.TYPE_KEYS.map(k => U.typeName(k)));

Page({
  data: {
    items: [],
    stats: { unmastered: 0, mastered: 0 },
    banks: [],
    bankLabels: ['全部题库'],
    bankIdx: 0,
    typeLabels: TYPE_LABELS,
    typeIdx: 0,
    showMastered: false,
    threshold: 2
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
    this.render();
  },

  async reload() {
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
      wx.stopPullDownRefresh();
    }
  },

  render() {
    const all = store.wrongList().filter(w => w.status !== 'invalid');
    const enriched = [];
    all.forEach(w => {
      const q = store.questionById(w.questionId);
      if (q) enriched.push({ w, q });
    });

    const bankMap = {};
    enriched.forEach(x => { bankMap[x.q.bankId] = store.bankNameOf(x.q.bankId); });
    const banks = Object.keys(bankMap).map(id => ({ id, name: bankMap[id] }));

    let bankIdx = this.data.bankIdx;
    if (bankIdx > banks.length) bankIdx = 0;
    const bankId = bankIdx > 0 ? banks[bankIdx - 1].id : '';
    const typeKey = this.data.typeIdx > 0 ? U.TYPE_KEYS[this.data.typeIdx - 1] : '';
    const showMastered = this.data.showMastered;

    const pool = enriched.filter(x => {
      if (bankId && x.q.bankId !== bankId) return false;
      if (typeKey && x.q.type !== typeKey) return false;
      return true;
    });

    const unmasteredPool = pool.filter(x => x.w.status !== 'mastered');
    this.currentUnmastered = unmasteredPool;

    const items = pool
      .filter(x => showMastered || x.w.status !== 'mastered')
      .sort((a, b) => (b.w.lastWrongTs || 0) - (a.w.lastWrongTs || 0))
      .map(x => ({
        id: x.w.id,
        qid: x.q.id,
        stem: x.q.stem || '',
        typeName: U.typeName(x.q.type),
        bankName: store.bankNameOf(x.q.bankId),
        wrongCount: x.w.wrongCount || 0,
        streak: x.w.streak || 0,
        mastered: x.w.status === 'mastered'
      }));

    this.setData({
      banks,
      bankLabels: ['全部题库'].concat(banks.map(b => b.name)),
      bankIdx,
      items,
      threshold: store.threshold(),
      stats: {
        unmastered: enriched.filter(x => x.w.status !== 'mastered').length,
        mastered: enriched.filter(x => x.w.status === 'mastered').length
      }
    });
  },

  onBank(e) { this.setData({ bankIdx: Number(e.detail.value) }); this.render(); },
  onType(e) { this.setData({ typeIdx: Number(e.detail.value) }); this.render(); },
  onShowMastered(e) { this.setData({ showMastered: e.detail.value }); this.render(); },

  startWrong() {
    const pool = this.currentUnmastered || [];
    if (!pool.length) return wx.showToast({ title: '当前没有未掌握错题', icon: 'none' });
    const bankId = this.data.bankIdx > 0 ? this.data.banks[this.data.bankIdx - 1].id : null;
    app.globalData.ps = {
      scope: 'wrong',
      bankId,
      mode: 'practice',
      qids: U.shuffle(pool.map(x => x.q.id)),
      idx: 0,
      answers: {},
      startTs: U.nowTs(),
      autoNext: true,
      backUrl: '/pages/wrong/wrong'
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  practiceOne(e) {
    const qid = e.currentTarget.dataset.qid;
    const q = store.questionById(qid);
    if (!q) return;
    app.globalData.ps = {
      scope: 'one',
      bankId: q.bankId,
      mode: 'practice',
      qids: [qid],
      idx: 0,
      answers: {},
      startTs: U.nowTs(),
      autoNext: false,
      noProgress: true,
      backUrl: '/pages/wrong/wrong'
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  toggleMaster(e) {
    const id = e.currentTarget.dataset.id;
    const mastered = Number(e.currentTarget.dataset.mastered) === 1;
    const w = store.table('wrongBook').find(x => x.id === id);
    if (!w) return;
    w.status = mastered ? 'unmastered' : 'mastered';
    if (!mastered) w.streak = 0;
    store.put('wrongBook', w);
    this.render();
    wx.showToast({ title: mastered ? '已重置为未掌握' : '已标记为掌握', icon: 'none' });
  },

  removeItem(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '移除错题',
      content: '确定从错题本中移除这道题吗？',
      success: res => {
        if (!res.confirm) return;
        store.remove('wrongBook', id);
        this.render();
      }
    });
  },

  onPullDownRefresh() {
    this.reload();
  }
});
