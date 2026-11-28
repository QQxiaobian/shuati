'use strict';
const store = require('../../utils/store');
const api = require('../../utils/api');
const U = require('../../utils/util');

const SOURCE_TAG = { manual: '手动', import: '表格导入', builtin_copy: '内置副本' };

Page({
  data: {
    tab: 'mine',
    kw: '',
    sort: 'updated',
    sortLabels: ['按更新时间', '按题量'],
    sortIdx: 0,
    banks: [],
    builtinBanks: [],
    builtinCats: ['全部'],
    builtinCat: '全部',
    builtinKw: '',
    counts: { mine: 0, shared: 0, builtin: 0 },
    user: {},
    loading: false,
    showNew: false,
    newName: '',
    newDesc: '',
    showAccept: false,
    acceptText: '',
    accepting: false
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    this.setData({ user: store.getUser() || {} });
    this.render();
    if (!store.getDB()) this.reload();
  },

  render() {
    const db = store.getDB();
    if (!db) return;
    const questions = db.questions || [];
    const mine = store.myBanks();
    const shared = store.sharedBanks();
    const me = store.getUser() || {};

    const base = this.data.tab === 'shared' ? shared : mine;
    const kw = String(this.data.kw || '').trim().toLowerCase();
    let list = base.slice();
    if (kw) list = list.filter(b => String(b.name || '').toLowerCase().includes(kw));
    if (this.data.sort === 'count') {
      list.sort((a, b) => this.qCount(questions, b.id) - this.qCount(questions, a.id));
    } else {
      list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
    const banks = list.map(b => {
      const n = this.qCount(questions, b.id);
      return {
        id: b.id,
        name: b.name || '未命名题库',
        intro: b.intro || b.desc || '',
        count: n,
        chapters: store.chaptersOf(b.id).length,
        shared: (b.ownerId || '') !== (me.id || ''),
        ownerName: store.userNameOf(b.ownerId),
        updated: U.fmtTime(b.updatedAt).slice(0, 10),
        sourceTag: SOURCE_TAG[b.source] || '',
        shareCount: (b.ownerId || '') === (me.id || '')
          ? (db.shares || []).filter(s => s.bankId === b.id && s.status === 'active').length
          : 0
      };
    });

    const allBuiltin = (db.builtinBanks || []).filter(b => (b.status || 'up') === 'up');
    const cats = ['全部'].concat(db.builtinCategories || []);
    const cat = cats.indexOf(this.data.builtinCat) >= 0 ? this.data.builtinCat : '全部';
    const bkw = String(this.data.builtinKw || '').trim().toLowerCase();
    let bl = allBuiltin;
    if (cat !== '全部') bl = bl.filter(b => (b.category || '未分类') === cat);
    if (bkw) bl = bl.filter(b => String(b.name || '').toLowerCase().includes(bkw));
    const builtinBanks = bl.map(b => {
      let qs = b.questions;
      if (typeof qs === 'string') {
        try { qs = JSON.parse(qs); } catch (e) { qs = []; }
      }
      if (!Array.isArray(qs)) qs = [];
      return {
        id: b.id,
        name: b.name || '未命名内置题库',
        category: b.category || '未分类',
        intro: b.intro || '',
        count: qs.length,
        updated: U.fmtTime(b.updatedAt).slice(0, 10),
        imported: mine.some(x => x.builtinFrom === b.id),
        samples: qs.slice(0, 3).map(q => {
          const s = String(q.stem || '').replace(/\s+/g, ' ');
          return s.length > 42 ? s.slice(0, 42) + '…' : s;
        })
      };
    });

    this.setData({
      banks,
      builtinBanks,
      builtinCats: cats,
      builtinCat: cat,
      counts: { mine: mine.length, shared: shared.length, builtin: allBuiltin.length },
      user: me
    });
  },

  qCount(questions, id) {
    let n = 0;
    for (const q of questions) if (q.bankId === id) n++;
    return n;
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

  onTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
    this.render();
  },

  onKw(e) {
    this.setData({ kw: e.detail.value });
    this.render();
  },

  onSort(e) {
    const idx = Number(e.detail.value) || 0;
    this.setData({ sortIdx: idx, sort: idx === 1 ? 'count' : 'updated' });
    this.render();
  },

  onBuiltinCat(e) {
    this.setData({ builtinCat: e.currentTarget.dataset.cat });
    this.render();
  },

  onBuiltinKw(e) {
    this.setData({ builtinKw: e.detail.value });
    this.render();
  },

  openSearch() {
    wx.navigateTo({ url: '/pages/search/search' });
  },

  openBank(e) {
    wx.navigateTo({ url: '/pages/bank/bank?id=' + e.currentTarget.dataset.id });
  },

  quickPractice(e) {
    wx.navigateTo({ url: '/pages/practice-setup/practice-setup?bankId=' + e.currentTarget.dataset.id });
  },

  quickRemoveShare(e) {
    const id = e.currentTarget.dataset.id;
    const b = store.bankById(id);
    if (!b) return;
    wx.showModal({
      title: '移除共享',
      content: '移除后该题库将从你的列表消失（不影响所有者），相关错题会标记为已失效。',
      success: async res => {
        if (!res.confirm) return;
        const me = store.getUser();
        const s = store.shareFor(b, me.id || '');
        if (s) { s.status = 'removed'; store.put('shares', s); }
        store.table('wrongBook').filter(w => w.bankId === id).forEach(w => {
          if (w.status !== 'invalid') { w.status = 'invalid'; store.put('wrongBook', w); }
        });
        try {
          await store.flush();
          await store.refresh();
          this.render();
        } catch (err) {
          wx.showModal({ title: '移除失败', content: err.message, showCancel: false });
          return;
        }
        wx.showToast({ title: '已移除共享', icon: 'none' });
      }
    });
  },

  copyBuiltin(e) {
    const id = e.currentTarget.dataset.id;
    const db = store.getDB();
    const bb = (db.builtinBanks || []).find(x => x.id === id);
    if (!bb) return wx.showToast({ title: '内置题库不存在', icon: 'none' });
    const u = store.getUser();
    if (!u) return;

    let qs = bb.questions;
    if (typeof qs === 'string') {
      try { qs = JSON.parse(qs); } catch (err) { qs = []; }
    }
    if (!Array.isArray(qs)) qs = [];

    const mine = store.myBanks();
    const doCopy = () => {
      const now = U.nowTs();
      const baseName = bb.name || '内置题库';
      let name = baseName;
      let i = 2;
      while (mine.some(b => b.name === name)) name = baseName + '(' + (i++) + ')';
      const bank = {
        id: U.uid(), name, intro: bb.intro || '', ownerId: u.id,
        source: 'builtin_copy', builtinFrom: bb.id, createdAt: now, updatedAt: now
      };
      store.put('banks', bank);
      qs.forEach((q, idx) => {
        store.put('questions', {
          id: U.uid(), bankId: bank.id, type: q.type || 'single', stem: q.stem || '',
          options: (q.options || []).map(o => ({ k: o.k, t: o.t })),
          answer: q.answer || '', analysis: q.analysis || '',
          chapter: q.chapter || '', difficulty: q.difficulty || 'none',
          score: q.score || 0, order: idx, createdAt: now, updatedAt: now
        });
      });
      store.flush().catch(err => {
        wx.showModal({ title: '同步失败', content: err.message, showCancel: false });
      });
      this.setData({ tab: 'mine' });
      this.render();
      wx.showToast({ title: '已导入 ' + qs.length + ' 题', icon: 'success' });
    };

    if (mine.some(b => b.builtinFrom === id)) {
      wx.showModal({
        title: '已导入过该题库',
        content: '再次导入会创建一份新副本，是否继续？',
        success: r => { if (r.confirm) doCopy(); }
      });
    } else {
      doCopy();
    }
  },

  openNew() {
    this.setData({ showNew: true, newName: '', newDesc: '' });
  },

  closeNew() { this.setData({ showNew: false }); },

  onNewName(e) { this.setData({ newName: e.detail.value }); },
  onNewDesc(e) { this.setData({ newDesc: e.detail.value }); },

  createBank() {
    const name = String(this.data.newName || '').trim();
    if (!name) return wx.showToast({ title: '请输入题库名称', icon: 'none' });
    const u = store.getUser();
    if (!u) return;
    const now = U.nowTs();
    const bank = {
      id: U.uid(), name, intro: String(this.data.newDesc || '').trim(),
      ownerId: u.id, source: 'manual', createdAt: now, updatedAt: now
    };
    store.put('banks', bank);
    store.flush().catch(() => {});
    this.setData({ showNew: false, newName: '', newDesc: '' });
    wx.showToast({ title: '题库已创建', icon: 'success' });
    wx.navigateTo({ url: '/pages/bank/bank?id=' + bank.id });
  },

  openAccept() {
    this.setData({ showAccept: true, acceptText: '' });
  },

  closeAccept() { this.setData({ showAccept: false }); },

  onAcceptText(e) { this.setData({ acceptText: e.detail.value }); },

  async acceptShare() {
    if (this.data.accepting) return;
    const raw = String(this.data.acceptText || '').trim();
    if (!raw) return wx.showToast({ title: '请粘贴分享链接或令牌', icon: 'none' });
    let token = raw;
    const m = raw.match(/#\/share\/([A-Za-z0-9_-]+)/i) || raw.match(/[?&]token=([A-Za-z0-9_-]+)/i);
    if (m) token = m[1];
    else {
      const only = raw.match(/^[A-Za-z0-9_-]{10,}$/);
      if (only) token = only[0];
    }
    this.setData({ accepting: true });
    wx.showLoading({ title: '正在校验' });
    try {
      const r = await api.request('/api/share/resolve?token=' + encodeURIComponent(token));
      if (!r.ok) throw new Error(r.error || '分享链接无效');
      if (r.mine) {
        wx.hideLoading();
        this.setData({ showAccept: false });
        wx.navigateTo({ url: '/pages/bank/bank?id=' + r.bank.id });
        return;
      }
      if (!r.accepted) {
        const u = store.getUser();
        store.put('shares', {
          id: U.uid(), bankId: r.share.bankId, ownerId: r.share.ownerId,
          targetUserId: u.id, viaLink: r.share.linkToken, status: 'active', createdAt: U.nowTs()
        });
        await store.flush();
      }
      await store.refresh();
      wx.hideLoading();
      this.setData({ showAccept: false });
      wx.showToast({ title: '已加入共享题库', icon: 'success' });
      wx.navigateTo({ url: '/pages/bank/bank?id=' + r.bank.id });
    } catch (e) {
      wx.hideLoading();
      if (store.isAuthError(e)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '无法接受分享', content: e.message, showCancel: false });
    } finally {
      this.setData({ accepting: false });
    }
  },

  noop() {},

  onPullDownRefresh() {
    this.reload();
  }
});
