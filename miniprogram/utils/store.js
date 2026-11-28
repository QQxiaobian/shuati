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

/* ---------------- 用户与题库可见性 ---------------- */
function findUser(id) { return table('users').find(x => x.id === id) || null; }
function userNameOf(id) {
  const u = findUser(id);
  return u ? (u.nickname || u.username || '未知用户') : '未知用户';
}
function isOwner(bank) {
  const u = getUser();
  return !!(u && bank && bank.ownerId === u.id);
}
function shareFor(bank, uid) {
  const id = uid || (getUser() || {}).id;
  if (!bank || !id) return null;
  return table('shares').find(s => s.bankId === bank.id && s.status === 'active' && s.targetUserId === id) || null;
}
function canReadBank(bank) {
  const u = getUser();
  if (!u || !bank) return false;
  if (bank.ownerId === u.id) return true;
  const s = shareFor(bank, u.id);
  if (!s) return false;
  const owner = findUser(bank.ownerId);
  return !!(owner && (owner.status || 'active') === 'active');
}
function myBanks() {
  const u = getUser();
  return table('banks').filter(b => u && b.ownerId === u.id);
}
function sharedBanks() {
  const u = getUser();
  return table('banks').filter(b => u && b.ownerId !== u.id && canReadBank(b));
}
function readableBanks() { return [...myBanks(), ...sharedBanks()]; }
function sharesOfBank(bankId) {
  return table('shares').filter(s => s.bankId === bankId && s.status === 'active');
}

/* ---------------- 收藏 ---------------- */
function isFav(qid) {
  const u = getUser();
  return !!(u && table('favorites').some(f => f.userId === u.id && f.questionId === qid));
}
function toggleFav(q) {
  const u = getUser();
  if (!u || !q) return false;
  const ex = table('favorites').find(f => f.userId === u.id && f.questionId === q.id);
  if (ex) { remove('favorites', ex.id); return false; }
  put('favorites', {
    id: U.uid(), userId: u.id, questionId: q.id, bankId: q.bankId, createdAt: U.nowTs()
  });
  return true;
}
function myFavorites() {
  const u = getUser();
  if (!u) return [];
  return table('favorites').filter(f => f.userId === u.id).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
function latestAnswer(qid) {
  const u = getUser();
  if (!u) return null;
  const list = table('answers').filter(a => a.userId === u.id && a.questionId === qid);
  return list.length ? list[list.length - 1] : null;
}

/* 题目删除 / 分享撤销后，把本人相关错题标记为已失效 */
function refreshWrongValidity() {
  const u = getUser();
  if (!u) return;
  table('wrongBook').forEach(w => {
    if (w.userId !== u.id || w.status === 'invalid') return;
    const q = questionById(w.questionId);
    const b = q && bankById(q.bankId);
    if (!q || !b || !canReadBank(b)) {
      w.status = 'invalid';
      put('wrongBook', w);
    }
  });
}

/* 五维筛选：type/diff/chap/judge/result */
function matchFilters(q, filters) {
  const f = filters || {};
  if (f.type && f.type !== '全部' && q.type !== f.type) return false;
  if (f.diff && f.diff !== '全部' && (q.difficulty || 'none') !== f.diff) return false;
  if (f.chap && f.chap !== '全部' && !U.chapterMatch(q.chapter, f.chap)) return false;
  if (f.judge && f.judge !== '不限' && q.type === 'judge' && q.answer !== f.judge) return false;
  if (f.result && f.result !== '全部') {
    const a = latestAnswer(q.id);
    if (f.result === '未做' && a) return false;
    if (f.result === '答对' && (!a || a.correct !== true)) return false;
    if (f.result === '答错' && (!a || a.correct !== false)) return false;
  }
  return true;
}

/* 选项乱序映射：qid -> [原始下标...]（选择题）或 ['正确','错误']（判断题） */
function genOptMap(qids) {
  const m = {};
  (qids || []).forEach(qid => {
    const q = questionById(qid);
    if (!q) return;
    if (q.type === 'single' || q.type === 'multi') {
      m[qid] = U.shuffle((q.options || []).map((_, i) => i));
    } else if (q.type === 'judge') {
      m[qid] = Math.random() < 0.5 ? ['正确', '错误'] : ['错误', '正确'];
    }
  });
  return m;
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
    autoNext: !!ps.autoNext, shuffleOpts: !!ps.shuffleOpts,
    optMap: ps.optMap || null, reciteOnly: !!ps.reciteOnly,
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
  findUser, userNameOf, isOwner, shareFor, canReadBank,
  myBanks, sharedBanks, readableBanks, sharesOfBank,
  isFav, toggleFav, myFavorites, latestAnswer, refreshWrongValidity,
  matchFilters, genOptMap,
  myPapers, sharedPapers, myRecords, wrongList,
  recordAnswer, wrongOn, wrongCorrect, findWrong,
  findProgress, saveProgress, clearProgress
};
