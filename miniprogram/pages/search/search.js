'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

const TYPE_LABELS = ['全部题型'].concat(U.TYPE_KEYS.map(k => U.typeName(k)));
const TYPE_KEYS = ['全部', ...U.TYPE_KEYS];
const DIFF_LABELS = ['全部难度', '简单', '中等', '困难', '未设置'];
const DIFF_KEYS = ['全部', 'easy', 'mid', 'hard', 'none'];
const PAGE_SIZE = 20;

Page({
  data: {
    kw: '',
    bankLabels: ['全部题库'],
    bankIdx: 0,
    typeLabels: TYPE_LABELS,
    typeIdx: 0,
    chapters: ['全部章节'],
    chapIdx: 0,
    diffLabels: DIFF_LABELS,
    diffIdx: 0,
    results: [],
    total: 0,
    page: 1,
    pageCount: 1,
    searched: false
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    this.banks = store.readableBanks();
    const chapters = this.chaptersFor(0);
    this.setData({
      bankLabels: ['全部题库'].concat(this.banks.map(b => b.name || '未命名题库')),
      chapters,
      bankIdx: Math.min(this.data.bankIdx, this.banks.length),
      chapIdx: Math.min(this.data.chapIdx, chapters.length - 1)
    });
  },

  chaptersFor(bankIdx) {
    if (bankIdx > 0) {
      const b = this.banks[bankIdx - 1];
      return ['全部章节'].concat(b ? store.chaptersOf(b.id) : []);
    }
    const set = [];
    this.banks.forEach(b => store.chaptersOf(b.id).forEach(c => { if (set.indexOf(c) < 0) set.push(c); }));
    return ['全部章节'].concat(set.sort());
  },

  onKw(e) { this.setData({ kw: e.detail.value }); },

  onBank(e) {
    const idx = Number(e.detail.value);
    const chapters = this.chaptersFor(idx);
    this.setData({ bankIdx: idx, chapters, chapIdx: 0 });
    if (this.data.searched) this.doSearch(1);
  },

  onType(e) { this.setData({ typeIdx: Number(e.detail.value) }); if (this.data.searched) this.doSearch(1); },
  onChap(e) { this.setData({ chapIdx: Number(e.detail.value) }); if (this.data.searched) this.doSearch(1); },
  onDiff(e) { this.setData({ diffIdx: Number(e.detail.value) }); if (this.data.searched) this.doSearch(1); },

  search() {
    const kw = String(this.data.kw || '').trim();
    if (!kw) return wx.showToast({ title: '请输入关键词', icon: 'none' });
    this.doSearch(1);
  },

  doSearch(page) {
    const kw = String(this.data.kw || '').trim();
    if (!kw) return;
    const kws = kw.toLowerCase().split(/\s+/).filter(Boolean);
    const bankIdx = this.data.bankIdx;
    const bankId = bankIdx > 0 && this.banks[bankIdx - 1] ? this.banks[bankIdx - 1].id : '';
    const typeKey = TYPE_KEYS[this.data.typeIdx] || '全部';
    const diffKey = DIFF_KEYS[this.data.diffIdx] || '全部';
    const chap = this.data.chapIdx === 0 ? '全部' : this.data.chapters[this.data.chapIdx];

    const pool = [];
    this.banks.forEach(b => {
      if (bankId && b.id !== bankId) return;
      store.questionsOfBank(b.id).forEach(q => {
        if (typeKey !== '全部' && q.type !== typeKey) return;
        if (diffKey !== '全部' && (q.difficulty || 'none') !== diffKey) return;
        if (!U.chapterMatch(q.chapter, chap)) return;
        const hay = (String(q.stem || '') + ' '
          + (q.options || []).map(o => o.t || '').join(' ') + ' '
          + String(q.analysis || '')).toLowerCase();
        if (!kws.every(k => hay.includes(k))) return;
        pool.push({ q, bank: b });
      });
    });

    const total = pool.length;
    const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const p = Math.min(Math.max(1, page || 1), pageCount);
    const results = pool.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE).map(({ q, bank }) => ({
      id: q.id,
      bankId: bank.id,
      bankName: bank.name || '题库',
      typeName: U.typeName(q.type),
      chapter: q.chapter || '未设置章节',
      diffName: U.diffName(q.difficulty),
      stem: q.stem || '',
      options: (q.options || []).slice(0, 4).map(o => ({ k: o.k, t: o.t })),
      answer: U.answerText(q),
      analysis: q.analysis || '暂无解析',
      fav: store.isFav(q.id)
    }));
    this.setData({ results, total, page: p, pageCount, searched: true });
  },

  toggleFav(e) {
    const q = store.questionById(e.currentTarget.dataset.id);
    if (!q) return;
    const on = store.toggleFav(q);
    const results = this.data.results.map(r => r.id === q.id ? Object.assign({}, r, { fav: on }) : r);
    this.setData({ results });
    wx.showToast({ title: on ? '已收藏' : '已取消收藏', icon: 'none' });
  },

  practiceOne(e) {
    const qid = e.currentTarget.dataset.id;
    const q = store.questionById(qid);
    if (!q) return;
    app.globalData.ps = {
      scope: 'one', bankId: q.bankId, mode: 'practice', qids: [qid], idx: 0,
      answers: {}, startTs: U.nowTs(), autoNext: false, noProgress: true,
      backUrl: '/pages/search/search'
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  locateBank(e) {
    wx.navigateTo({ url: '/pages/bank/bank?id=' + e.currentTarget.dataset.id });
  },

  prevPage() { if (this.data.page > 1) this.doSearch(this.data.page - 1); },
  nextPage() { if (this.data.page < this.data.pageCount) this.doSearch(this.data.page + 1); }
});
