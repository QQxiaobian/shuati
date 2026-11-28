'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

const TYPE_LABELS = ['全部题型'].concat(U.TYPE_KEYS.map(k => U.typeName(k)));
const TYPE_KEYS = ['全部', ...U.TYPE_KEYS];
const RESULT_LABELS = ['全部', '答对', '答错', '未做'];
const JUDGE_LABELS = ['不限', '正确', '错误'];
const DIFF_LABELS = ['全部难度', '简单', '中等', '困难', '未设置'];
const DIFF_KEYS = ['全部', 'easy', 'mid', 'hard', 'none'];

Page({
  data: {
    bankId: '',
    bankName: '',
    total: 0,
    modeLabels: ['顺序练习', '随机练习', '背题模式'],
    modeIdx: 0,
    autoNext: true,
    shuffleOpts: false,
    reciteOnly: false,
    typeLabels: TYPE_LABELS,
    typeIdx: 0,
    resultLabels: RESULT_LABELS,
    resultIdx: 0,
    judgeLabels: JUDGE_LABELS,
    judgeIdx: 0,
    chapters: ['全部章节'],
    chapIdx: 0,
    diffLabels: DIFF_LABELS,
    diffIdx: 0,
    matchCount: 0,
    resumeP: null,
    resumeR: null
  },

  onLoad(options) {
    this.bankId = options.bankId || '';
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    const bank = store.bankById(this.bankId);
    if (!bank) {
      wx.showModal({
        title: '提示', content: '题库不存在或分享已失效', showCancel: false,
        success: () => wx.navigateBack()
      });
      return;
    }
    const chapters = ['全部章节'].concat(store.chaptersOf(this.bankId));
    this.setData({
      bankId: this.bankId,
      bankName: bank.name || '题库',
      total: store.questionsOfBank(this.bankId).length,
      chapters,
      chapIdx: Math.min(this.data.chapIdx, chapters.length - 1)
    });
    this.updateResume();
    this.update();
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

  filters() {
    return {
      type: TYPE_KEYS[this.data.typeIdx] || '全部',
      result: RESULT_LABELS[this.data.resultIdx] || '全部',
      judge: JUDGE_LABELS[this.data.judgeIdx] || '不限',
      chap: this.data.chapIdx === 0 ? '全部' : this.data.chapters[this.data.chapIdx],
      diff: DIFF_KEYS[this.data.diffIdx] || '全部'
    };
  },

  matched() {
    const f = this.filters();
    return store.questionsOfBank(this.bankId).filter(q => store.matchFilters(q, f));
  },

  update() {
    this.setData({ matchCount: this.matched().length });
  },

  onMode(e) { this.setData({ modeIdx: Number(e.detail.value) }); },
  onAutoNext(e) { this.setData({ autoNext: e.detail.value }); },
  onShuffle(e) { this.setData({ shuffleOpts: e.detail.value }); },
  onReciteOnly(e) { this.setData({ reciteOnly: e.detail.value }); },
  onType(e) { this.setData({ typeIdx: Number(e.detail.value) }); this.update(); },
  onResult(e) { this.setData({ resultIdx: Number(e.detail.value) }); this.update(); },
  onJudge(e) { this.setData({ judgeIdx: Number(e.detail.value) }); this.update(); },
  onChap(e) { this.setData({ chapIdx: Number(e.detail.value) }); this.update(); },
  onDiff(e) { this.setData({ diffIdx: Number(e.detail.value) }); this.update(); },

  start() {
    const modeIdx = this.data.modeIdx;
    const recite = modeIdx === 2;
    let qs = this.matched();
    if (!qs.length) return wx.showToast({ title: '当前筛选没有题目', icon: 'none' });
    if (modeIdx === 1) qs = U.shuffle(qs);
    else qs.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    const qids = qs.map(q => q.id);
    const shuffleOpts = this.data.shuffleOpts && !recite;
    app.globalData.ps = {
      scope: 'bank',
      bankId: this.bankId,
      mode: recite ? 'recite' : 'practice',
      qids,
      idx: 0,
      answers: {},
      startTs: U.nowTs(),
      autoNext: this.data.autoNext,
      shuffleOpts,
      optMap: shuffleOpts ? store.genOptMap(qids) : null,
      reciteOnly: this.data.reciteOnly,
      backUrl: '/pages/bank/bank?id=' + this.bankId
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  resume(e) {
    const mode = e.currentTarget.dataset.mode;
    const p = store.findProgress('bank', this.bankId, mode);
    if (!p || !Array.isArray(p.qids) || !p.qids.length) {
      return wx.showToast({ title: '没有可继续的进度', icon: 'none' });
    }
    app.globalData.ps = {
      scope: 'bank', bankId: this.bankId, mode,
      qids: p.qids, idx: p.idx || 0, answers: p.answers || {},
      startTs: p.startTs || U.nowTs(), autoNext: true,
      shuffleOpts: !!p.shuffleOpts, optMap: p.optMap || null, reciteOnly: !!p.reciteOnly,
      backUrl: '/pages/bank/bank?id=' + this.bankId
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  }
});
