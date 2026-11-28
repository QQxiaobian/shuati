'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');

const TYPE_LABELS = U.TYPE_KEYS.map(k => U.typeName(k));
const DIFF_LABELS = ['简单', '中等', '困难', '未设置'];
const DIFF_KEYS = ['easy', 'mid', 'hard', 'none'];
const HINTS = {
  single: '填选项字母，如 A',
  multi: '填多个字母，如 ABD',
  judge: '填 正确 或 错误',
  blank: '多个可接受答案用 | 分隔',
  essay: '填参考答案（练习时用户自评）'
};

function normalizeChapter(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '未设置章节';
  return s.replace(/[>＞→►▶]+/g, '/').replace(/\s*\/\s*/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

function toHalf(s) {
  return String(s == null ? '' : s).replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
}

function normalizeJudge(raw) {
  const s = toHalf(raw).trim().toLowerCase().replace(/[\.、:：\)。]+$/, '');
  if (['对', '正确', '√', '✓', '✔', 't', 'true', '是', 'y', 'yes', 'right', '对的', '是正确'].includes(s)) return '正确';
  if (['错', '错误', '×', 'x', '✗', '✘', 'f', 'false', '否', 'n', 'no', 'wrong', '不对', '不正确'].includes(s)) return '错误';
  return null;
}

function parseChoiceLetters(raw) {
  const s = toHalf(raw).trim().replace(/^(参考答案|正确答案|答案)\s*[：:]\s*/, '');
  const m = s.toUpperCase().match(/[A-F]/g);
  if (!m) return null;
  return [...new Set(m)].sort();
}

Page({
  data: {
    isEdit: false,
    bankId: '',
    typeLabels: TYPE_LABELS,
    typeIdx: 0,
    showOptions: true,
    stem: '',
    options: [],
    answer: '',
    answerHint: HINTS.single,
    analysis: '',
    chapter: '',
    diffLabels: DIFF_LABELS,
    diffIdx: 3,
    saving: false
  },

  onLoad(options) {
    this.qid = options.id || '';
    this.bankId = options.bankId || '';
    const q = this.qid ? store.questionById(this.qid) : null;
    if (this.qid && !q) {
      wx.showModal({
        title: '提示', content: '题目不存在或已删除', showCancel: false,
        success: () => wx.navigateBack()
      });
      return;
    }
    if (q) this.bankId = q.bankId;
    const type = q ? q.type : 'single';
    const typeIdx = Math.max(0, U.TYPE_KEYS.indexOf(type));
    const opts = q && Array.isArray(q.options) && q.options.length
      ? q.options.map(o => ({ k: o.k, t: o.t }))
      : [{ k: 'A', t: '' }, { k: 'B', t: '' }, { k: 'C', t: '' }, { k: 'D', t: '' }];
    const diffIdx = q ? Math.max(0, DIFF_KEYS.indexOf(q.difficulty || 'none')) : 3;
    this.setData({
      isEdit: !!q,
      bankId: this.bankId,
      typeIdx,
      showOptions: type === 'single' || type === 'multi',
      answerHint: HINTS[type] || '',
      stem: q ? (q.stem || '') : '',
      options: opts,
      answer: q ? (q.answer || '') : '',
      analysis: q ? (q.analysis || '') : '',
      chapter: q && q.chapter && q.chapter !== '未设置章节' ? q.chapter : '',
      diffIdx
    });
  },

  onType(e) {
    const idx = Number(e.detail.value);
    const type = U.TYPE_KEYS[idx];
    const patch = {
      typeIdx: idx,
      showOptions: type === 'single' || type === 'multi',
      answerHint: HINTS[type] || ''
    };
    if (type === 'judge' && !['正确', '错误'].includes(this.data.answer)) patch.answer = '正确';
    if ((type === 'single' || type === 'multi') && this.data.options.length < 2) {
      patch.options = [{ k: 'A', t: '' }, { k: 'B', t: '' }];
    }
    this.setData(patch);
  },

  onStem(e) { this.setData({ stem: e.detail.value }); },
  onAnswer(e) { this.setData({ answer: e.detail.value }); },
  onAnalysis(e) { this.setData({ analysis: e.detail.value }); },
  onChapter(e) { this.setData({ chapter: e.detail.value }); },
  onDiff(e) { this.setData({ diffIdx: Number(e.detail.value) }); },

  onOption(e) {
    const i = Number(e.currentTarget.dataset.index);
    const options = this.data.options.slice();
    if (!options[i]) return;
    options[i] = { k: options[i].k, t: e.detail.value };
    this.setData({ options });
  },

  addOption() {
    if (this.data.options.length >= 6) {
      return wx.showToast({ title: '最多 6 个选项', icon: 'none' });
    }
    const options = this.data.options.concat([{ k: 'ABCDEF'[this.data.options.length], t: '' }]);
    this.setData({ options });
  },

  removeOption(e) {
    if (this.data.options.length <= 2) {
      return wx.showToast({ title: '至少保留 2 个选项', icon: 'none' });
    }
    const i = Number(e.currentTarget.dataset.index);
    const options = this.data.options.filter((_, idx) => idx !== i)
      .map((o, idx) => ({ k: 'ABCDEF'[idx], t: o.t }));
    this.setData({ options });
  },

  cancel() { wx.navigateBack(); },

  save() {
    if (this.data.saving) return;
    const type = U.TYPE_KEYS[this.data.typeIdx];
    const stem = String(this.data.stem || '').trim();
    if (!stem) return wx.showToast({ title: '题干不能为空', icon: 'none' });
    if (stem.length > 5000) return wx.showToast({ title: '题干不能超过 5000 字符', icon: 'none' });

    let options = [];
    let answer = String(this.data.answer || '').trim();
    if (type === 'single' || type === 'multi') {
      options = this.data.options
        .map(o => String(o.t || '').trim())
        .filter(Boolean)
        .map((t, i) => ({ k: 'ABCDEF'[i], t }));
      if (options.length < 2) return wx.showToast({ title: '至少需要 2 个选项', icon: 'none' });
      const texts = options.map(o => o.t);
      if (new Set(texts).size !== texts.length) return wx.showToast({ title: '选项内容不能重复', icon: 'none' });
      const letters = parseChoiceLetters(answer);
      if (!letters) return wx.showToast({ title: '答案必须是选项字母', icon: 'none' });
      if (type === 'single' && letters.length !== 1) return wx.showToast({ title: '单选题只能有 1 个答案', icon: 'none' });
      if (type === 'multi' && letters.length < 2) return wx.showToast({ title: '多选题至少需要 2 个答案', icon: 'none' });
      if (letters.some(l => !options.find(o => o.k === l))) {
        return wx.showToast({ title: '答案不在选项范围内', icon: 'none' });
      }
      answer = letters.join('');
    } else if (type === 'judge') {
      const j = normalizeJudge(answer);
      if (!j) return wx.showToast({ title: '判断题答案请填 正确/错误', icon: 'none' });
      answer = j;
    } else if (!answer) {
      return wx.showToast({ title: '答案不能为空', icon: 'none' });
    }

    const bank = store.bankById(this.bankId);
    if (!bank) return wx.showToast({ title: '题库不存在', icon: 'none' });
    const now = U.nowTs();
    const obj = {
      type, stem, options, answer,
      analysis: String(this.data.analysis || '').trim(),
      chapter: normalizeChapter(this.data.chapter),
      difficulty: DIFF_KEYS[this.data.diffIdx] || 'none'
    };

    this.setData({ saving: true });
    if (this.qid) {
      const q = store.questionById(this.qid);
      if (!q) return;
      Object.assign(q, obj, { updatedAt: now });
      store.put('questions', q);
    } else {
      const maxOrder = store.questionsOfBank(this.bankId)
        .reduce((m, x) => Math.max(m, Number(x.order) || 0), 0);
      store.put('questions', Object.assign({
        id: U.uid(), bankId: this.bankId, order: maxOrder + 1, createdAt: now, updatedAt: now
      }, obj));
    }
    bank.updatedAt = now;
    store.put('banks', bank);

    store.flush().catch(() => {});
    wx.showToast({ title: '题目已保存', icon: 'success' });
    setTimeout(() => wx.navigateBack(), 400);
  }
});
