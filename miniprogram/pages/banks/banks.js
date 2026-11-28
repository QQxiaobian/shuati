'use strict';
const store = require('../../utils/store');
const api = require('../../utils/api');
const U = require('../../utils/util');

Page({
  data: {
    tab: 'mine',
    kw: '',
    sort: 'updated',
    sortLabels: ['按更新时间', '按题量'],
    sortIdx: 0,
    banks: [],
    counts: { mine: 0, shared: 0 },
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
        shared: (b.ownerId || '') !== ((store.getUser() || {}).id || ''),
        ownerName: store.userNameOf(b.ownerId),
        updated: U.fmtTime(b.updatedAt).slice(0, 10)
      };
    });
    this.setData({
      banks,
      counts: { mine: mine.length, shared: shared.length },
      user: store.getUser() || {}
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

  openBank(e) {
    wx.navigateTo({ url: '/pages/bank/bank?id=' + e.currentTarget.dataset.id });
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
