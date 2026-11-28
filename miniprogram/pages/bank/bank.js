'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

const TYPE_LABELS = ['全部题型'].concat(U.TYPE_KEYS.map(k => U.typeName(k)));
const TYPE_KEYS = ['', ...U.TYPE_KEYS];
const DIFF_LABELS = ['全部难度', '简单', '中等', '困难', '未设置'];
const DIFF_KEYS = ['全部', 'easy', 'mid', 'hard', 'none'];
const PAGE_SIZE = 20;

Page({
  data: {
    bank: null,
    isOwn: false,
    ownerName: '',
    stats: { total: 0, single: 0, multi: 0, judge: 0, blank: 0, essay: 0 },
    typeLabels: TYPE_LABELS,
    typeIdx: 0,
    chapters: ['全部章节'],
    chapIdx: 0,
    diffLabels: DIFF_LABELS,
    diffIdx: 0,
    items: [],
    total: 0,
    page: 1,
    pageCount: 1,
    resumeP: null,
    resumeR: null,
    detail: { show: false },
    showEdit: false,
    editName: '',
    editIntro: ''
  },

  onLoad(options) {
    this.bankId = options.id;
    this.all = [];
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
    const chapters = ['全部章节'].concat(store.chaptersOf(this.bankId));
    this.setData({
      bank,
      isOwn: (bank.ownerId || '') === (u.id || ''),
      ownerName: store.userNameOf(bank.ownerId),
      chapters,
      chapIdx: Math.min(this.data.chapIdx, chapters.length - 1)
    });
    this.updateStats();
    this.updateResume();
    this.refresh();
    wx.stopPullDownRefresh();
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
    const all = this.filtered();
    this.all = all;
    const pageCount = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    const page = Math.min(Math.max(1, this.data.page), pageCount);
    const slice = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const items = slice.map((q, i) => ({
      id: q.id,
      no: (page - 1) * PAGE_SIZE + i + 1,
      stem: q.stem || '',
      typeName: U.typeName(q.type),
      chapter: q.chapter || '未设置章节',
      diffName: U.diffName(q.difficulty),
      fav: store.isFav(q.id)
    }));
    this.setData({ items, total: all.length, page, pageCount });
  },

  onType(e) { this.setData({ typeIdx: Number(e.detail.value), page: 1 }); this.refresh(); },
  onChap(e) { this.setData({ chapIdx: Number(e.detail.value), page: 1 }); this.refresh(); },
  onDiff(e) { this.setData({ diffIdx: Number(e.detail.value), page: 1 }); this.refresh(); },

  prevPage() {
    if (this.data.page <= 1) return;
    this.setData({ page: this.data.page - 1 });
    this.refresh();
  },

  nextPage() {
    if (this.data.page >= this.data.pageCount) return;
    this.setData({ page: this.data.page + 1 });
    this.refresh();
  },

  /* ---- 收藏 ---- */
  toggleStar(e) {
    const id = e.currentTarget.dataset.id;
    const q = store.questionById(id);
    if (!q) return;
    const on = store.toggleFav(q);
    this.refresh();
    if (this.data.detail.show && this.data.detail.id === id) {
      this.setData({ 'detail.fav': on });
    }
    wx.showToast({ title: on ? '已收藏' : '已取消收藏', icon: 'none' });
  },

  /* ---- 题目详情 ---- */
  openQuestion(e) {
    const q = store.questionById(e.currentTarget.dataset.id);
    if (!q) return;
    this.setData({
      detail: {
        show: true,
        id: q.id,
        stem: q.stem || '',
        typeName: U.typeName(q.type),
        chapter: q.chapter || '未设置章节',
        diffName: U.diffName(q.difficulty),
        answer: U.answerText(q),
        analysis: q.analysis || '暂无解析',
        options: (q.options || []).map(o => ({ k: o.k, t: o.t })),
        isChoice: q.type === 'single' || q.type === 'multi',
        fav: store.isFav(q.id)
      }
    });
  },

  closeDetail() { this.setData({ detail: { show: false } }); },

  practiceDetail() {
    const id = this.data.detail.id;
    if (!id) return;
    this.closeDetail();
    app.globalData.ps = {
      scope: 'one', bankId: this.bankId, mode: 'practice', qids: [id], idx: 0,
      answers: {}, startTs: U.nowTs(), autoNext: false, noProgress: true,
      backUrl: '/pages/bank/bank?id=' + this.bankId
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  favDetail() {
    const q = store.questionById(this.data.detail.id);
    if (!q) return;
    const on = store.toggleFav(q);
    this.setData({ 'detail.fav': on });
    this.refresh();
    wx.showToast({ title: on ? '已收藏' : '已取消收藏', icon: 'none' });
  },

  editDetail() {
    const id = this.data.detail.id;
    this.closeDetail();
    wx.navigateTo({ url: '/pages/question-edit/question-edit?id=' + id + '&bankId=' + this.bankId });
  },

  deleteDetail() {
    const id = this.data.detail.id;
    this.closeDetail();
    this.removeQuestion(id);
  },

  removeQuestion(id) {
    const q = store.questionById(id);
    if (!q) return;
    wx.showModal({
      title: '删除题目',
      content: '删除后该题将从题库移除，相关错题变为「已失效」。确定删除吗？',
      success: res => {
        if (!res.confirm) return;
        store.table('wrongBook').filter(w => w.questionId === id).forEach(w => {
          if (w.status !== 'invalid') { w.status = 'invalid'; store.put('wrongBook', w); }
        });
        store.table('favorites').filter(f => f.questionId === id).forEach(f => store.remove('favorites', f.id));
        store.remove('questions', id);
        const b = store.bankById(this.bankId);
        if (b) { b.updatedAt = U.nowTs(); store.put('banks', b); }
        this.updateStats();
        this.refresh();
        wx.showToast({ title: '题目已删除', icon: 'none' });
      }
    });
  },

  /* ---- 练习 / 考试 / 分享 ---- */
  startPractice() {
    if (!this.data.stats.total) return wx.showToast({ title: '题库暂无题目', icon: 'none' });
    wx.navigateTo({ url: '/pages/practice-setup/practice-setup?bankId=' + this.bankId });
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
      startTs: p.startTs || U.nowTs(), autoNext: true, shuffleOpts: !!p.shuffleOpts,
      optMap: p.optMap || null, reciteOnly: !!p.reciteOnly,
      backUrl: '/pages/bank/bank?id=' + this.bankId
    };
    wx.navigateTo({ url: '/pages/practice/practice' });
  },

  startExam() {
    wx.navigateTo({ url: '/pages/exam-create/exam-create?bank=' + this.bankId });
  },

  openShare() {
    wx.navigateTo({ url: '/pages/share/share?bankId=' + this.bankId });
  },

  addQuestion() {
    wx.navigateTo({ url: '/pages/question-edit/question-edit?bankId=' + this.bankId });
  },

  removeShare() {
    const b = this.data.bank;
    if (!b) return;
    wx.showModal({
      title: '移除共享',
      content: '移除后该题库将从你的列表消失（不影响所有者）。确定移除吗？',
      success: async res => {
        if (!res.confirm) return;
        const me = store.getUser();
        const s = store.shareFor(b, me.id);
        if (s) { s.status = 'removed'; store.put('shares', s); }
        store.table('wrongBook').filter(w => w.bankId === this.bankId).forEach(w => {
          if (w.status !== 'invalid') { w.status = 'invalid'; store.put('wrongBook', w); }
        });
        await store.flush().catch(() => {});
        wx.showToast({ title: '已移除共享', icon: 'none' });
        setTimeout(() => wx.navigateBack(), 300);
      }
    });
  },

  /* ---- 编辑 / 删除题库 ---- */
  openEdit() {
    const b = this.data.bank;
    this.setData({ showEdit: true, editName: b.name || '', editIntro: b.intro || b.desc || '' });
  },

  closeEdit() { this.setData({ showEdit: false }); },

  onEditName(e) { this.setData({ editName: e.detail.value }); },
  onEditIntro(e) { this.setData({ editIntro: e.detail.value }); },

  saveBank() {
    const name = String(this.data.editName || '').trim();
    if (!name) return wx.showToast({ title: '名称不能为空', icon: 'none' });
    const b = store.bankById(this.bankId);
    if (!b) return;
    b.name = name;
    b.intro = String(this.data.editIntro || '').trim();
    b.updatedAt = U.nowTs();
    store.put('banks', b);
    this.setData({ showEdit: false, bank: b });
    wx.showToast({ title: '已保存', icon: 'success' });
  },

  deleteBank() {
    const b = this.data.bank;
    if (!b) return;
    wx.showModal({
      title: '删除题库',
      content: '删除后不可恢复：全部分享立即失效，相关错题标记为已失效。请输入题库名称确认：',
      editable: true,
      placeholderText: b.name,
      success: async res => {
        if (!res.confirm) return;
        if (String(res.content || '').trim() !== b.name) {
          return wx.showToast({ title: '名称不一致，未删除', icon: 'none' });
        }
        store.questionsOfBank(this.bankId).forEach(q => store.remove('questions', q.id));
        store.sharesOfBank(this.bankId).forEach(s => store.remove('shares', s.id));
        store.table('wrongBook').filter(w => w.bankId === this.bankId).forEach(w => {
          if (w.status !== 'invalid') { w.status = 'invalid'; store.put('wrongBook', w); }
        });
        store.table('practiceProgress').filter(p => p.bankId === this.bankId).forEach(p => {
          store.remove('practiceProgress', p.id);
        });
        store.table('favorites').filter(f => f.bankId === this.bankId).forEach(f => {
          store.remove('favorites', f.id);
        });
        store.remove('banks', this.bankId);
        await store.flush().catch(() => {});
        wx.showToast({ title: '题库已删除', icon: 'none' });
        setTimeout(() => wx.navigateBack(), 400);
      }
    });
  },

  noop() {},

  onPullDownRefresh() {
    this.load();
  }
});
