'use strict';
const api = require('../../utils/api');
const store = require('../../utils/store');

Page({
  data: {
    server: '',
    username: '',
    password: '',
    nickname: '',
    mode: 'login',
    loading: false
  },

  onLoad() {
    this.setData({ server: api.baseUrl() });
  },

  onShow() {
    if (store.hasToken()) {
      wx.reLaunch({ url: '/pages/banks/banks' });
    }
  },

  onServer(e) { this.setData({ server: e.detail.value }); },
  onUsername(e) { this.setData({ username: e.detail.value }); },
  onPassword(e) { this.setData({ password: e.detail.value }); },
  onNickname(e) { this.setData({ nickname: e.detail.value }); },

  toggleMode() {
    this.setData({ mode: this.data.mode === 'login' ? 'register' : 'login' });
  },

  async submit() {
    if (this.data.loading) return;
    const server = String(this.data.server || '').trim();
    const username = String(this.data.username || '').trim();
    const password = String(this.data.password || '');
    const nickname = String(this.data.nickname || '').trim();

    if (!server) return this.tip('请填写服务器地址');
    if (!/^https?:\/\//i.test(server)) {
      return this.tip('服务器地址需以 http:// 或 https:// 开头');
    }
    if (!username || !password) return this.tip('请输入用户名和密码');
    if (!/^[\u4e00-\u9fa5A-Za-z0-9_]{3,32}$/u.test(username)) {
      return this.tip('用户名需 3–32 位，仅含中文、字母、数字、下划线');
    }

    api.setBaseUrl(server);
    this.setData({ loading: true });
    try {
      if (this.data.mode === 'register') {
        await store.register(username, nickname, password);
      }
      await store.login(username, password);
      wx.reLaunch({ url: '/pages/banks/banks' });
    } catch (e) {
      wx.showModal({ title: '提示', content: e.message || '操作失败', showCancel: false });
    } finally {
      this.setData({ loading: false });
    }
  },

  showHelp() {
    wx.showModal({
      title: '体验版 HTTP 登录设置',
      content:
        '1. 手机打开体验版，点右上角「···」→「开发调试」开启；\n' +
        '2. 从最近任务中完全关闭小程序，再重新进入；\n' +
        '3. 服务器地址填写 http://huihui.work.gd:8200（注意是 http）；\n' +
        '4. 仍失败请确认手机网络能访问该地址。\n\n' +
        '长期方案：为 NAS 配置 HTTPS 443，并在小程序后台配置 request 合法域名。',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  tip(msg) {
    wx.showToast({ title: msg, icon: 'none' });
  }
});
