'use strict';
/* ================= 通用工具（判分/哈希/格式化） ================= */

/* 与 Web 端完全一致的密码哈希（cyrb53 + 盐） */
function hashPwd(s) {
  const salt = 'shutibao::';
  let h1 = 0xdeadbeef ^ 0x9e3779b9, h2 = 0x41c6ce57 ^ 0x9e3779b9;
  const str = salt + s;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

function nowTs() {
  return Date.now();
}

function shuffle(a) {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

const TYPES = { single: '单选题', multi: '多选题', judge: '判断题', blank: '填空题', essay: '简答题' };
const TYPE_KEYS = Object.keys(TYPES);
const DIFFS = { easy: '简单', mid: '中等', hard: '困难', none: '未设置' };

function typeName(t) { return TYPES[t] || '题目'; }
function diffName(d) { return DIFFS[d] || '未设置'; }

function toHalf(s) {
  return String(s ?? '').replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
}

function splitAccepted(raw) {
  return String(raw ?? '').split('|').map(s => s.trim()).filter(Boolean);
}

/* 判分：与 Web 端 / 服务端保持同一规则 */
function gradeAnswer(q, userContent) {
  if (!q) return false;
  const type = q.type;
  if (type === 'essay') return null;
  if (type === 'single') return String(userContent).toUpperCase() === String(q.answer).toUpperCase();
  if (type === 'judge') return userContent === q.answer;
  if (type === 'multi') {
    const u = [...String(userContent)].sort().join('');
    const a = [...String(q.answer)].sort().join('');
    return u === a;
  }
  if (type === 'blank') {
    const norm = s => String(s).trim().toLowerCase();
    return splitAccepted(q.answer).some(acc => acc !== '' && norm(acc) === norm(userContent));
  }
  return false;
}

/* 章节匹配：父章节包含子章节 */
function chapterMatch(qChapter, sel) {
  if (!sel || sel === '全部') return true;
  const qc = qChapter || '未设置章节';
  return qc === sel || qc.startsWith(sel + '/');
}

function answerText(q) {
  if (!q) return '';
  if (q.type === 'judge') return q.answer;
  if (q.type === 'blank') return splitAccepted(q.answer).join(' / ');
  return q.answer || '';
}

function letterAt(i) {
  return i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
}

function fmtTime(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = n => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(ss)}` : `${p(m)}:${p(ss)}`;
}

module.exports = {
  hashPwd, uid, nowTs, shuffle,
  TYPES, TYPE_KEYS, DIFFS, typeName, diffName,
  toHalf, splitAccepted, gradeAnswer, chapterMatch, answerText, letterAt, fmtTime, fmtClock
};
