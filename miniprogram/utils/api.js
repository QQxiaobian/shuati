'use strict';
/* ================= 网络层：服务器地址可配置 + Token 认证 ================= */

const DEFAULT_BASE = 'https://huihui.work.gd:8200';

function normalize(u) {
  let s = String(u || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s.replace(/\/+$/, '');
}

function baseUrl() {
  return normalize(wx.getStorageSync('baseUrl') || DEFAULT_BASE) || DEFAULT_BASE;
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
          reject(new Error('服务器域名未加入小程序合法域名，请在开发者工具中勾选「不校验合法域名」或在小程序后台配置'));
        } else if (/timeout/i.test(msg)) {
          reject(new Error('连接服务器超时，请检查服务器地址与网络'));
        } else {
          reject(new Error('无法连接服务器：' + msg));
        }
      }
    });
  });
}

module.exports = { DEFAULT_BASE, normalize, baseUrl, setBaseUrl, token, setToken, request };
