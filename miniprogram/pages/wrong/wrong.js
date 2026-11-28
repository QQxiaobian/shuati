'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

const TYPE_LABELS = ['全部题型'].concat(U.TYPE_KEYS.map(k => U.typeName(k)));

Page({
  data: {
    status: 'unmastered',
    counts: { unmastered: 0, mastered: 0, invalid: 0 },
    items: [],
    banks: [],
    bankLabels: ['全部题库'],
    bankIdx: 0,
    typeLabels: TYPE_LABELS,
    typeIdx: 0,
    threshold: 2,
    selectedCount: 0,
    allChecked: false
  },

  onLoad() {
    this.sel = {};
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
    store.refreshWrongValidity();
    this.render();
  },

  async reload() {
    try {
      await store.refresh();
      store.refreshWrongValidity();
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
    const u = store.getUser() || {};
    const all = store.wrongList().filter(w => w.userId === u.id);
    const counts = {
      unmastered: all.filter(w => w.status === 'unmastered').length,
      mastered: all.filter(w => w.status === 'mastered').length,
      invalid: all.filter(w => w.status === 'invalid').length
    };
    const status = this.data.status;
    const inStatus = all.filter(w => w.status === status);

    const enriched = inStatus.map(w => ({ w, q: store.questionById(w.questionId) }));
    const bankMap = {};
    enriched.forEach(x => { if (x.q) bankMap[x.q.bankId] = store.bankNameOf(x.q.bankId); });
    const banks = Object.keys(bankMap).map(id => ({ id, name: bankMap[id] }));
    let bankIdx = this.data.bankIdx;
    if (bankIdx > banks.length) { bankIdx = 0; }
    const bankId = bankIdx > 0 && banks[bankIdx - 1] ? banks[bankIdx - 1].id : '';
    const typeKey = this.data.typeIdx > 0 ? U.TYPE_KEYS[this.data.typeIdx - 1] : '';

    const list = enriched.filter(x => {
      if (!x.q) return !bankId && !typeKey;
      if (bankId && x.q.bankId !== bankId) return false;
      if (typeKey && x.q.type !== typeKey) return false;
      return true;
    }).sort((a, b) => (b.w.lastWrongTs || 0) - (a.w.lastWrongTs || 0));

    const items = list.map(x => ({
      id: x.w.id,
      qid: x.q ? x.q.id : '',
      stem: x.q ? (x.q.stem || '') : '原题已删除',
      typeName: x.q ? U.typeName(x.q.type) : '-',
      bankName: x.q ? store.bankNameOf(x.q.bankId) : '题库已删除',
      wrongCount: x.w.wrongCount || 0,
      streak: x.w.streak || 0,
      mastered: x.w.status === 'mastered',
      invalid: x.w.status === 'invalid',
      checked: !!this.sel[x.w.id]
    }));

    const unmasteredPool = all.filter(w => w.status === 'unmastered')
      .map(w => ({ w, q: store.questionById(w.questionId) }))
      .filter(x => x.q && (!bankId || x.q.bankId === bankId) && (!typeKey || x.q.type === typeKey));
    this.currentUnmastered = unmasteredPool;

    const selectedCount = items.filter(i => i.checked).length;
    this.setData({
      banks,
      bankLabels: ['全部题库'].concat(banks.map(b => b.name)),
      bankIdx,
      items,
      counts,
      threshold: store.threshold(),
      selectedCount,
      allChecked: items.length > 0 && selectedCount === items.length
    });
  },

  onStatus(e) {
    this.sel = {};
    this.setData({ status: e.currentTarget.dataset.status, bankIdx: 0, typeIdx: 0 });
    this.render();
  },

  onBank(e) { this.sel = {}; this.setData({ bankIdx: Number(e.detail.value) }); this.render(); },
  onType(e) { this.sel = {}; this.setData({ typeIdx: Number(e.detail.value) }); this.render(); },

  toggleCheck(e) {
    const id = e.currentTarget.dataset.id;
    if (this.sel[id]) delete this.sel[id];
    else this.sel[id] = true;
    this.render();
  },

  toggleAll() {
    const items = this.data.items;
    const all = items.length > 0 && items.every(i => i.checked);
    this.sel = {};
    if (!all) items.forEach(i => { this.sel[i.id] = true; });
    this.render();
  },

  batchMaster() {
    const ids = Object.keys(this.sel);
    if (!ids.length) return;
    const toMastered = this.data.status === 'unmastered';
    ids.forEach(id => {
      const w = store.table('wrongBook').find(x => x.id === id);
      if (!w) return;
      w.status = toMastered ? 'mastered' : 'unmastered';
      if (!toMastered) w.streak = 0;
      store.put('wrongBook', w);
    });
    this.sel = {};
    this.render();
    wx.showToast({ title: toMastered ? '已标记为掌握' : '已恢复未掌握', icon: 'none' });
  },

  batchRemove() {
    const ids = Object.keys(this.sel);
    if (!ids.length) return;
    wx.showModal({
      title: '批量移除',
      content: '确认从错题本移除选中的 ' + ids.length + ' 条记录？移除后不可恢复。',
      success: res => {
        if (!res.confirm) return;
        ids.forEach(id => store.remove('wrongBook', id));
        this.sel = {};
        this.render();
        wx.showToast({ title: '已移除 ' + ids.length + ' 条', icon: 'none' });
      }
    });
  },

  startWrong() {
    const pool = this.currentUnmastered || [];
    if (!pool.length) return wx.showToast({ title: '当前没有未掌握错题', icon: 'none' });
    const bankId = this.data.bankIdx > 0 && this.data.banks[this.data.bankIdx - 1]
      ? this.data.banks[this.data.bankIdx - 1].id : null;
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
    const w = store.table('wrongBook').find(x => x.id === id);
    if (!w) return;
    if (w.status === 'mastered') {
      w.status = 'unmastered';
      w.streak = 0;
    } else {
      w.status = 'mastered';
    }
    store.put('wrongBook', w);
    this.render();
    wx.showToast({ title: w.status === 'mastered' ? '已标记为掌握' : '已恢复未掌握', icon: 'none' });
  },

  removeItem(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '移除错题',
      content: '确定从错题本中移除这道题吗？',
      success: res => {
        if (!res.confirm) return;
        delete this.sel[id];
        store.remove('wrongBook', id);
        this.render();
      }
    });
  },

  onPullDownRefresh() {
    this.reload();
  }
});
