'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const api = require('../../utils/api');
const app = getApp();

const DIFF_OPTIONS = [
  { key: 'easy', label: '简单' },
  { key: 'mid', label: '中等' },
  { key: 'hard', label: '困难' },
  { key: 'none', label: '未设置' }
];

Page({
  data: {
    name: '',
    banks: [],
    selectedBanks: [],
    counts: { single: 10, multi: 5, judge: 10, blank: 5, essay: 0 },
    scores: { single: 2, multi: 3, judge: 1, blank: 2, essay: 0 },
    chapOptions: [],
    chaps: [],
    diffOptions: DIFF_OPTIONS.map(d => ({ key: d.key, label: d.label, checked: false })),
    diffs: [],
    duration: 90,
    passPct: 60,
    randomOnRetake: false,
    shuffleOpts: false,
    totalCount: 30,
    totalScore: 55,
    submitting: false
  },

  onLoad(options) {
    this.presetBank = (options && options.bank) || '';
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    if (store.getDB()) this.render();
    else this.load();
  },

  async load() {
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
    }
  },

  render() {
    const db = store.getDB();
    if (!db) return;
    const questions = db.questions || [];
    let selected = this.data.selectedBanks.slice();
    if (!selected.length && this.presetBank) selected = [this.presetBank];
    const banks = store.readableBanks().map(b => ({
      id: b.id,
      name: b.name,
      count: questions.filter(q => q.bankId === b.id).length,
      checked: selected.indexOf(b.id) >= 0
    }));
    const valid = selected.filter(id => banks.some(b => b.id === id));
    this.setData({ banks, selectedBanks: valid }, () => {
      this.updateChapters();
      this.updateTotal();
    });
  },

  updateChapters() {
    const set = [];
    this.data.selectedBanks.forEach(id => {
      store.questionsOfBank(id).forEach(q => {
        const c = q.chapter || '未设置章节';
        if (set.indexOf(c) < 0) set.push(c);
      });
    });
    set.sort();
    const chaps = this.data.chaps.filter(c => set.indexOf(c) >= 0);
    const chapOptions = set.map(c => ({ name: c, checked: chaps.indexOf(c) >= 0 }));
    this.setData({ chapOptions, chaps });
  },

  onName(e) { this.setData({ name: e.detail.value }); },

  onBanks(e) {
    this.setData({ selectedBanks: e.detail.value || [] }, () => {
      this.updateChapters();
      this.updateTotal();
    });
  },

  onChaps(e) {
    this.setData({ chaps: e.detail.value || [] });
  },

  onDiffs(e) {
    const diffs = e.detail.value || [];
    this.setData({
      diffs,
      diffOptions: DIFF_OPTIONS.map(d => ({ key: d.key, label: d.label, checked: diffs.indexOf(d.key) >= 0 }))
    });
  },

  onCount(e) {
    const type = e.currentTarget.dataset.type;
    const n = Math.max(0, parseInt(e.detail.value, 10) || 0);
    const patch = {};
    patch['counts.' + type] = n;
    this.setData(patch, () => this.updateTotal());
  },

  onScore(e) {
    const type = e.currentTarget.dataset.type;
    const n = Math.max(0, parseFloat(e.detail.value) || 0);
    const patch = {};
    patch['scores.' + type] = n;
    this.setData(patch, () => this.updateTotal());
  },

  onDuration(e) { this.setData({ duration: e.detail.value }); },
  onPassPct(e) { this.setData({ passPct: e.detail.value }); },
  onRandom(e) { this.setData({ randomOnRetake: e.detail.value }); },
  onShuffle(e) { this.setData({ shuffleOpts: e.detail.value }); },

  updateTotal() {
    const c = this.data.counts;
    const s = this.data.scores;
    const n = k => Math.max(0, parseInt(c[k], 10) || 0);
    const sc = k => Math.max(0, Number(s[k]) || 0);
    const totalCount = n('single') + n('multi') + n('judge') + n('blank') + n('essay');
    const totalScore = n('single') * sc('single') + n('multi') * sc('multi')
      + n('judge') * sc('judge') + n('blank') * sc('blank');
    this.setData({ totalCount, totalScore: Math.round(totalScore * 10) / 10 });
  },

  async submit() {
    if (this.data.submitting) return;
    if (!this.data.selectedBanks.length) {
      return wx.showToast({ title: '请至少选择一个题库', icon: 'none' });
    }
    if (!this.data.totalCount) {
      return wx.showToast({ title: '总题量至少为 1 题', icon: 'none' });
    }

    this.setData({ submitting: true });
    wx.showLoading({ title: '正在组卷' });
    try {
      const payload = {
        name: String(this.data.name || '').trim(),
        banks: this.data.selectedBanks,
        counts: this.data.counts,
        scores: this.data.scores,
        chaps: this.data.chaps,
        diffs: this.data.diffs,
        duration: Number(this.data.duration) || 90,
        passPct: Number(this.data.passPct) || 60,
        randomOnRetake: !!this.data.randomOnRetake,
        shuffleOpts: !!this.data.shuffleOpts
      };
      const r = await api.request('/api/exam/create', { method: 'POST', data: payload });
      if (!r.ok) {
        let msg = r.error || '组卷失败';
        if (Array.isArray(r.gaps) && r.gaps.length) {
          msg += '：' + r.gaps.map(g => U.typeName(g.t) + '需 ' + g.want + ' 题，仅有 ' + g.have + ' 题').join('；');
        }
        throw new Error(msg);
      }
      const r2 = await api.request('/api/exam/create', { method: 'POST', data: { paperId: r.paper.id } });
      if (!r2.ok) throw new Error(r2.error || '开始考试失败');
      app.globalData.examsDirty = true;
      app.globalData.exam = { paper: r2.paper, record: r2.record, reused: !!r2.reused, random: !!r2.random };
      wx.hideLoading();
      wx.redirectTo({ url: '/pages/exam/exam' });
    } catch (e) {
      wx.hideLoading();
      if (store.isAuthError(e)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '无法组卷', content: e.message, showCancel: false });
    } finally {
      this.setData({ submitting: false });
    }
  }
});
