'use strict';
/* ================= 数据层：全量同步 + 增量写回 ================= */
const api = require('./api');
const U = require('./util');

let db = null;
let user = null;
let dirty = { upserts: {}, deletes: {} };
let timer = null;
let chain = Promise.resolve();

function init() {
  user = wx.getStorageSync('user') || null;
}

function hasToken() {
  return !!api.token();
}

function getUser() {
  if (user) return user;
  user = wx.getStorageSync('user') || null;
  return user;
}

function setUser(u) {
  user = u ? {
    id: u.id,
    username: u.username,
    nickname: u.nickname || '',
    role: u.role || 'user',
    status: u.status || 'active',
    createdAt: u.createdAt || 0
  } : null;
  if (user) wx.setStorageSync('user', user);
  else wx.removeStorageSync('user');
}

function getDB() { return db; }
function settings() { return (db && db.settings) || {}; }
function threshold() { return Number(settings().wrongThreshold) || 2; }

/* ---------------- 认证 ---------------- */
async function login(username, password) {
  const r = await api.request('/api/auth', {
    method: 'POST', auth: false,
    data: { action: 'login', username, pwd: U.hashPwd(password) }
  });
  if (!r.ok) throw new Error(r.error || '登录失败');
  if (!r.token) throw new Error('服务器未返回登录令牌，请确认 NAS 后端已更新到最新版本');
  api.setToken(r.token);
  setUser(r.user);
  db = r.db;
  dirty = { upserts: {}, deletes: {} };
  return r;
}

async function register(username, nickname, password) {
  const r = await api.request('/api/auth', {
    method: 'POST', auth: false,
    data: { action: 'register', username, nickname, pwd: U.hashPwd(password) }
  });
  if (!r.ok) throw new Error(r.error || '注册失败');
  return r;
}

async function logout() {
  try { await api.request('/api/auth', { method: 'POST', data: { action: 'logout' } }); } catch (e) { /* 忽略 */ }
  clear();
}

function clear() {
  api.setToken('');
  setUser(null);
  db = null;
  dirty = { upserts: {}, deletes: {} };
  if (timer) { clearTimeout(timer); timer = null; }
}

async function refresh() {
  const r = await api.request('/api/sync');
  if (!r.ok) throw new Error(r.error || '同步失败');
  db = r.db;
  setUser(r.user);
  return db;
}

function isAuthError(e) {
  return !!e && e.code === 401;
}

/* ---------------- 增量队列 ---------------- */
function queueUpsert(tableName, row) {
  if (!row || !row.id) return;
  const up = dirty.upserts[tableName] = dirty.upserts[tableName] || [];
  const i = up.findIndex(x => x.id === row.id);
  if (i >= 0) up[i] = row;
  else up.push(row);
  const del = dirty.deletes[tableName];
  if (del) {
    const j = del.indexOf(row.id);
    if (j >= 0) del.splice(j, 1);
  }
}

function queueDelete(tableName, id) {
  if (!id) return;
  const up = dirty.upserts[tableName];
  if (up) {
    const i = up.findIndex(x => x.id === id);
    if (i >= 0) up.splice(i, 1);
  }
  const del = dirty.deletes[tableName] = dirty.deletes[tableName] || [];
  if (del.indexOf(id) < 0) del.push(id);
}

function hasDirty() {
  for (const k in dirty.upserts) if (dirty.upserts[k] && dirty.upserts[k].length) return true;
  for (const k in dirty.deletes) if (dirty.deletes[k] && dirty.deletes[k].length) return true;
  return false;
}

function takeDirty() {
  const d = dirty;
  dirty = { upserts: {}, deletes: {} };
  return d;
}

function mergeDirty(d) {
  for (const t in (d.upserts || {})) (d.upserts[t] || []).forEach(row => queueUpsert(t, row));
  for (const t in (d.deletes || {})) (d.deletes[t] || []).forEach(id => queueDelete(t, id));
}

async function doPush() {
  for (let guard = 0; guard < 30 && hasDirty(); guard++) {
    const payload = takeDirty();
    try {
      const r = await api.request('/api/sync', { method: 'POST', data: payload });
      if (!r.ok) throw new Error(r.error || '同步失败');
    } catch (e) {
      mergeDirty(payload);
      throw e;
    }
  }
}

/* 立即推送未保存修改 */
function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  chain = chain.catch(() => {}).then(() => doPush());
  return chain;
}

/* 防抖保存（350ms 内的多次修改合并成一次推送） */
function save() {
  if (!hasToken()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    flush().catch(e => { console.warn('[sync] 保存失败', e); });
  }, 350);
}

/* ---------------- 本地表读写 ---------------- */
function table(name) {
  if (!db) return [];
  if (!Array.isArray(db[name])) db[name] = [];
  return db[name];
}

function put(tableName, row) {
  if (!db) return;
  const list = table(tableName);
  const i = list.findIndex(x => x.id === row.id);
  if (i >= 0) list[i] = row;
  else list.push(row);
  queueUpsert(tableName, row);
  save();
}

function remove(tableName, id) {
  if (!db) return;
  db[tableName] = (db[tableName] || []).filter(x => x.id !== id);
  queueDelete(tableName, id);
  save();
}

/* ---------------- 领域辅助 ---------------- */
function bankById(id) { return table('banks').find(b => b.id === id) || null; }
function questionById(id) { return table('questions').find(q => q.id === id) || null; }
function questionsOfBank(bankId) { return table('questions').filter(q => q.bankId === bankId); }
function chaptersOf(bankId) {
  const set = [];
  questionsOfBank(bankId).forEach(q => {
    const c = q.chapter || '未设置章节';
    if (set.indexOf(c) < 0) set.push(c);
  });
  return set.sort();
}
function myPapers() {
  const u = getUser();
  return table('papers').filter(p => u && p.userId === u.id);
}
function sharedPapers() {
  const u = getUser();
  return table('papers').filter(p => !u || p.userId !== u.id);
}
function myRecords() {
  const u = getUser();
  return table('examRecords').filter(r => u && r.userId === u.id);
}
function wrongList() {
  return table('wrongBook');
}
function bankNameOf(id) {
  const b = bankById(id);
  return b ? b.name : '未知题库';
}

/* ---------------- 答题与错题 ---------------- */
function recordAnswer(q, content, correct, source) {
  const u = getUser();
  if (!u || !q) return null;
  const row = {
    id: U.uid(), userId: u.id, questionId: q.id, bankId: q.bankId,
    content, correct, source: source || 'practice', ts: U.nowTs()
  };
  put('answers', row);
  if (correct === false) wrongOn(q);
  return row;
}

function findWrong(qid) {
  return table('wrongBook').find(w => w.questionId === qid) || null;
}

function wrongOn(q) {
  const u = getUser();
  if (!u || !q) return null;
  let w = findWrong(q.id);
  if (!w) {
    w = {
      id: U.uid(), userId: u.id, questionId: q.id, bankId: q.bankId,
      wrongCount: 0, streak: 0, status: 'unmastered', lastWrongTs: 0
    };
  }
  w.wrongCount = (w.wrongCount || 0) + 1;
  w.streak = 0;
  w.status = 'unmastered';
  w.lastWrongTs = U.nowTs();
  put('wrongBook', w);
  return w;
}

/* 错题练习答对：连续答对达到阈值标记已掌握，返回是否已掌握 */
function wrongCorrect(q) {
  const w = findWrong(q.id);
  if (!w) return false;
  w.streak = (w.streak || 0) + 1;
  if (w.streak >= threshold()) w.status = 'mastered';
  put('wrongBook', w);
  return w.status === 'mastered';
}

/* ---------------- 练习进度 ---------------- */
function progressId(scope, bankId, mode) {
  const u = getUser();
  const uid = u ? u.id : 'anon';
  const m = mode === 'recite' ? 'recite' : (mode === 'one' ? 'one' : 'practice');
  const s = scope || 'bank';
  return 'pp_' + uid + '_' + s + '_' + (bankId || 'all') + '_' + m;
}

function findProgress(scope, bankId, mode) {
  const id = progressId(scope, bankId, mode);
  return table('practiceProgress').find(p => p.id === id) || null;
}

function saveProgress(ps) {
  const u = getUser();
  if (!u || !ps || ps.noProgress) return;
  const row = {
    id: progressId(ps.scope, ps.bankId, ps.mode),
    userId: u.id, scope: ps.scope || 'bank', bankId: ps.bankId || null,
    mode: ps.mode === 'recite' ? 'recite' : 'practice',
    qids: ps.qids || [], idx: ps.idx || 0, answers: ps.answers || {},
    startTs: ps.startTs || U.nowTs(), savedAt: U.nowTs()
  };
  put('practiceProgress', row);
}

function clearProgress(scope, bankId, mode) {
  const id = progressId(scope, bankId, mode);
  if (table('practiceProgress').some(p => p.id === id)) remove('practiceProgress', id);
}

module.exports = {
  init, hasToken, getUser, login, register, logout, clear, refresh, isAuthError,
  getDB, settings, threshold,
  flush, save, put, remove, table,
  bankById, questionById, questionsOfBank, chaptersOf, bankNameOf,
  myPapers, sharedPapers, myRecords, wrongList,
  recordAnswer, wrongOn, wrongCorrect, findWrong,
  findProgress, saveProgress, clearProgress
};
