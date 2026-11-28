'use strict';
const store = require('../../utils/store');
const api = require('../../utils/api');
const U = require('../../utils/util');

Page({
  data: {
    bankId: '',
    bankName: '',
    tab: 'user',
    kw: '',
    results: [],
    linkToken: '',
    linkUrl: '',
    shares: [],
    searched: false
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
    this.setData({ bankId: this.bankId, bankName: bank.name || '题库' });
    this.render();
  },

  render() {
    const shares = store.sharesOfBank(this.bankId);
    const linkShare = shares.find(s => s.linkToken);
    const token = linkShare ? linkShare.linkToken : '';
    const linkUrl = token ? api.baseUrl() + '/#/share/' + token : '';
    const list = shares.map(s => ({
      id: s.id,
      isLink: !!s.linkToken,
      name: s.linkToken ? '🔗 链接分享' : '👤 ' + store.userNameOf(s.targetUserId),
      time: U.fmtTime(s.createdAt).slice(0, 10)
    }));
    this.setData({ linkToken: token, linkUrl, shares: list });
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  onKw(e) { this.setData({ kw: e.detail.value }); },

  searchUsers() {
    const kw = String(this.data.kw || '').trim().toLowerCase();
    if (!kw) return wx.showToast({ title: '请输入用户名或昵称', icon: 'none' });
    const me = store.getUser() || {};
    const active = store.sharesOfBank(this.bankId);
    const results = store.table('users')
      .filter(u => u.id !== me.id && (u.status || 'active') === 'active')
      .filter(u => String(u.username || '').toLowerCase().includes(kw)
        || String(u.nickname || '').toLowerCase().includes(kw))
      .map(u => ({
        id: u.id,
        name: u.nickname || u.username,
        username: u.username,
        shared: active.some(s => s.targetUserId === u.id)
      }));
    this.setData({ results, searched: true });
  },

  shareTo(e) {
    const targetUserId = e.currentTarget.dataset.id;
    const me = store.getUser();
    if (!me) return;
    store.put('shares', {
      id: U.uid(), bankId: this.bankId, ownerId: me.id,
      targetUserId, status: 'active', createdAt: U.nowTs()
    });
    store.flush().catch(() => {});
    this.render();
    this.searchUsers();
    wx.showToast({ title: '已分享', icon: 'success' });
  },

  genLink() {
    if (this.data.linkToken) return;
    const me = store.getUser();
    if (!me) return;
    store.put('shares', {
      id: U.uid(), bankId: this.bankId, ownerId: me.id,
      linkToken: U.uid() + U.uid(), status: 'active', createdAt: U.nowTs()
    });
    store.flush().catch(() => {});
    this.render();
    wx.showToast({ title: '链接已生成', icon: 'success' });
  },

  copyLink() {
    if (!this.data.linkUrl) return;
    wx.setClipboardData({ data: this.data.linkUrl });
  },

  copyToken() {
    if (!this.data.linkToken) return;
    wx.setClipboardData({ data: this.data.linkToken });
  },

  resetLink() {
    const linkShare = store.sharesOfBank(this.bankId).find(s => s.linkToken);
    if (!linkShare) return;
    linkShare.linkToken = U.uid() + U.uid();
    store.put('shares', linkShare);
    store.flush().catch(() => {});
    this.render();
    wx.showToast({ title: '链接已重置', icon: 'none' });
  },

  revokeLink() {
    const linkShare = store.sharesOfBank(this.bankId).find(s => s.linkToken);
    if (!linkShare) return;
    linkShare.status = 'revoked';
    store.put('shares', linkShare);
    store.flush().catch(() => {});
    this.render();
    wx.showToast({ title: '链接已撤销', icon: 'none' });
  },

  revokeShare(e) {
    const id = e.currentTarget.dataset.id;
    const s = store.sharesOfBank(this.bankId).find(x => x.id === id);
    if (!s) return;
    wx.showModal({
      title: '撤销分享',
      content: '撤销后对方将无法再访问该题库，确定撤销吗？',
      success: res => {
        if (!res.confirm) return;
        s.status = 'revoked';
        store.put('shares', s);
        store.flush().catch(() => {});
        this.render();
        wx.showToast({ title: '已撤销', icon: 'none' });
      }
    });
  }
});
