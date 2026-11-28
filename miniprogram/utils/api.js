'use strict';
/* ================= 网络层：服务器地址可配置 + Token 认证 ================= */

const DEFAULT_BASE = 'http://huihui.work.gd:8200';
const OLD_DEFAULT_BASE = 'https://huihui.work.gd:8200';

function normalize(u) {
  let s = String(u || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s.replace(/\/+$/, '');
}

function baseUrl() {
  const stored = wx.getStorageSync('baseUrl') || '';
  // 兼容旧版本默认值：该 NAS 当前仅提供 HTTP，自动迁移，避免继续用 HTTPS 连接失败
  if (stored === OLD_DEFAULT_BASE) {
    wx.setStorageSync('baseUrl', DEFAULT_BASE);
    return DEFAULT_BASE;
  }
  return normalize(stored || DEFAULT_BASE) || DEFAULT_BASE;
}

function setBaseUrl(u) {
  const v = normalize(u);
  wx.setStorageSync('baseUrl', v || DEFAULT_BASE);
  return wx.getStorageSync('baseUrl');
}

function token() {
  return wx.getStorageSync('token') || '';
}

function setToken(t) {
  if (t) wx.setStorageSync('token', t);
  else wx.removeStorageSync('token');
}

/* 统一请求：带 Authorization: Bearer <token> 与 x-client 标记 */
function request(path, opts) {
  const o = opts || {};
  return new Promise((resolve, reject) => {
    const header = { 'content-type': 'application/json', 'x-client': 'miniprogram' };
    if (o.auth !== false && token()) header.Authorization = 'Bearer ' + token();
    wx.request({
      url: baseUrl() + path,
      method: o.method || 'GET',
      data: o.data,
      header,
      timeout: 20000,
      success(res) {
        const body = (res.data && typeof res.data === 'object') ? res.data : {};
        if (res.statusCode === 401 || body.error === 'unauthorized') {
          const err = new Error('登录已过期，请重新登录');
          err.code = 401;
          reject(err);
          return;
        }
        if (res.statusCode >= 400) {
          reject(new Error(body.error || ('服务器错误 HTTP ' + res.statusCode)));
          return;
        }
        resolve(body);
      },
      fail(e) {
        const msg = (e && e.errMsg) || '';
        if (/url not in domain list/i.test(msg)) {
          reject(new Error(
            '微信拦截了该服务器域名。\n\n' +
            '体验版请在手机右上角「···」→「开发调试」开启，然后完全关闭小程序再重新进入。\n\n' +
            '长期使用请为 NAS 配置 HTTPS 443，并在小程序后台把域名加入 request 合法域名。'
          ));
        } else if (/(ssl|handshake|certificate|err_cert|ERR_SSL)/i.test(msg)) {
          reject(new Error(
            'HTTPS 连接失败。\n\n如果 NAS 只提供 HTTP，请把服务器地址改为 http:// 开头（体验版需先开启「开发调试」）。'
          ));
        } else if (/timeout/i.test(msg)) {
          reject(new Error('连接服务器超时，请检查服务器地址、端口与网络是否可达'));
        } else {
          reject(new Error('无法连接服务器：' + msg));
        }
      }
    });
  });
}

module.exports = { DEFAULT_BASE, normalize, baseUrl, setBaseUrl, token, setToken, request };
