'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

const TYPE_LABELS = ['全部'].concat(U.TYPE_KEYS.map(k => U.typeName(k)));
const TYPE_KEYS = ['', ...U.TYPE_KEYS];
const DIFF_KEYS = ['全部', 'easy', 'mid', 'hard', 'none'];
const DIFF_LABELS = ['全部', '简单', '中等', '困难', '未设置'];

Page({
  data: {
    bank: null,
    isShared: false,
    stats: { total: 0, single: 0, multi: 0, judge: 0, blank: 0, essay: 0 },
    typeLabels: TYPE_LABELS,
    typeIdx: 0,
    chapters: ['全部'],
    chapIdx: 0,
    diffLabels: DIFF_LABELS,
    diffIdx: 0,
    mode: 'seq',
    autoNext: true,
    matchCount: 0,
    preview: [],
    resumeP: null,
    resumeR: null
  },

  onLoad(options) {
    this.bankId = options.id;
    this.filteredList = [];
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    this.load();
  },

  load() {
    const bank = store.bankById(this.bankId);
    if (!bank) {
      wx.showModal({
        title: '提示', content: '题库不存在或分享已失效', showCancel: false,
        success: () => wx.navigateBack()
      });
      return;
    }
    const u = store.getUser() || {};
    const chapters = ['全部'].concat(store.chaptersOf(this.bankId));
    this.setData({
      bank,
      isShared: (bank.ownerId || '') !== (u.id || ''),
      chapters,
      chapIdx: Math.min(this.data.chapIdx, chapters.length - 1)
    });
    this.updateStats();
    this.updateResume();
    this.refresh();
  },

  updateStats() {
    const qs = store.questionsOfBank(this.bankId);
    const stats = { total: qs.length, single: 0, multi: 0, judge: 0, blank: 0, essay: 0 };
    qs.forEach(q => { if (stats[q.type] !== undefined) stats[q.type]++; });
    this.setData({ stats });
  },

  updateResume() {
    const fmt = p => (p && Array.isArray(p.qids) && p.qids.length)
      ? { idx: (p.idx || 0) + 1, total: p.qids.length, answered: Object.keys(p.answers || {}).length }
      : null;
    this.setData({
      resumeP: fmt(store.findProgress('bank', this.bankId, 'practice')),
      resumeR: fmt(store.findProgress('bank', this.bankId, 'recite'))
    });
  },

  filtered() {
    const typeKey = TYPE_KEYS[this.data.typeIdx] || '';
    const diffKey = DIFF_KEYS[this.data.diffIdx] || '全部';
    const chap = this.data.chapIdx === 0 ? '全部' : this.data.chapters[this.data.chapIdx];
    return store.questionsOfBank(this.bankId).filter(q => {
      if (typeKey && q.type !== typeKey) return false;
      if (diffKey !== '全部' && (q.difficulty || 'none') !== diffKey) return false;
      if (!U.chapterMatch(q.chapter, chap)) return false;
      return true;
    }).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  },

  refresh() {
    const list = this.filtered();
    this.filteredList = list;
    this.setData({
      matchCount: list.length,
      preview: list.slice(0, 80).map((q, i) => ({
        id: q.id,
        no: i + 1,
        typeName: U.typeName(q.type),
        stem: q.stem || '',
        chapter: q.chapter || '未设置章节'
      }))
    });
  },

  onType(e) { this.setData({ typeIdx: Number(e.detail.value) }); this.refresh(); },
  onChap(e) { this.setData({ chapIdx: Number(e.detail.value) }); this.refresh(); },
  onDiff(e) { this.setData({ diffIdx: Number(e.detail.value) }); this.refresh(); },
  onMode(e) { this.setData({ mode: e.detail.value }); },
  onAutoNext(e) { this.setData({ autoNext: e.detail.value }); },

  start() {
    const list = this.filtered();
    if (!list.length) return wx.showToast({ title: '当前筛选没有题目', icon: 'none' });
    const mode = this.data.mode;
    let qids = list.map(q => q.id);
    if (mode === 'rand') qids = U.shuffle(qids);
    app.globalData.ps = {
      scope: 'bank',
      bankId: this.bankId,
      mode: mode === 'recite' ? 'recite' : 'practice',
      qids,
      idx: 0,
      answers: {},
      startTs: U.nowTs(),
      autoNext: this.data.autoNext,
      backUrl: '/pages/bank/bank?id=' + this.bankId
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  resume(e) {
    const mode = e.currentTarget.dataset.mode;
    const p = store.findProgress('bank', this.bankId, mode);
    if (!p || !Array.isArray(p.qids) || !p.qids.length) {
      wx.showToast({ title: '没有可继续的进度', icon: 'none' });
      return;
    }
    app.globalData.ps = {
      scope: 'bank',
      bankId: this.bankId,
      mode,
      qids: p.qids,
      idx: p.idx || 0,
      answers: p.answers || {},
      startTs: p.startTs || U.nowTs(),
      autoNext: this.data.autoNext,
      backUrl: '/pages/bank/bank?id=' + this.bankId
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  openQuestion(e) {
    const id = e.currentTarget.dataset.id;
    app.globalData.ps = {
      scope: 'one',
      bankId: this.bankId,
      mode: 'practice',
      qids: [id],
      idx: 0,
      answers: {},
      startTs: U.nowTs(),
      autoNext: false,
      noProgress: true,
      backUrl: '/pages/bank/bank?id=' + this.bankId
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  }
});
