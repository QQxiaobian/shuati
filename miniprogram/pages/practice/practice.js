'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

Page({
  data: {
    ready: false,
    mode: 'practice',
    q: null,
    idx: 0,
    total: 0,
    percent: 0,
    answeredCount: 0,
    bankName: '',
    inputText: '',
    multiSel: '',
    reciteOnly: false,
    feedback: { show: false, right: false, answer: '', analysis: '', essayPending: false },
    sheet: []
  },

  onLoad() {
    const ps = app.globalData.ps;
    if (!ps || !Array.isArray(ps.qids) || !ps.qids.length) {
      wx.showToast({ title: '练习会话已失效', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 600);
      return;
    }
    ps.qids = ps.qids.filter(id => store.questionById(id));
    if (!ps.qids.length) {
      wx.showModal({
        title: '提示', content: '题目已删除或题库分享失效', showCancel: false,
        success: () => wx.navigateBack()
      });
      return;
    }
    if (!ps.answers || typeof ps.answers !== 'object') ps.answers = {};
    if (ps.idx >= ps.qids.length) ps.idx = ps.qids.length - 1;
    if (ps.idx < 0) ps.idx = 0;
    if (ps.shuffleOpts && !ps.optMap) ps.optMap = store.genOptMap(ps.qids);

    this.ps = ps;
    this.inputs = {};
    this.selByQ = {};
    this.finished = false;

    const mode = ps.mode === 'recite' ? 'recite' : 'practice';
    let bankName = '练习';
    if (ps.scope === 'wrong') bankName = '错题练习';
    else if (ps.scope === 'fav') bankName = '收藏练习';
    else if (ps.scope === 'one') bankName = '单题练习';
    else if (ps.bankId) bankName = store.bankNameOf(ps.bankId);

    this.setData({ ready: true, mode, bankName, reciteOnly: !!ps.reciteOnly });
    this.refresh();
  },

  onUnload() {
    if (this.ps && !this.finished) store.saveProgress(this.ps);
  },

  refresh() {
    const ps = this.ps;
    if (!ps) return;
    const total = ps.qids.length;
    const idx = ps.idx;
    const qid = ps.qids[idx];
    const q = store.questionById(qid);
    if (!q) return;
    this.currentQ = q;

    const answered = ps.answers[qid] || null;
    const recite = ps.mode === 'recite';
    const reveal = !!answered || recite;
    const reciteOnly = !!ps.reciteOnly;
    const optOrder = (ps.shuffleOpts && ps.optMap && ps.optMap[qid]) || null;

    let options = [];
    if (q.type === 'single' || q.type === 'multi') {
      const idxs = optOrder || (q.options || []).map((_, i) => i);
      const sel = answered ? String(answered.content || '') : (this.selByQ[qid] || '');
      options = idxs.map((origIdx, pos) => {
        const o = (q.options || [])[origIdx];
        if (!o) return null;
        const isRight = String(q.answer || '').includes(o.k);
        if (recite && reciteOnly && !isRight) return null;
        let cls = '';
        if (reveal) {
          if (isRight) cls = 'right';
          else if (sel.includes(o.k)) cls = 'wrong';
        } else if (sel.includes(o.k)) {
          cls = 'sel';
        }
        return { k: o.k, t: o.t, disp: U.letterAt(pos), cls };
      }).filter(Boolean);
    } else if (q.type === 'judge') {
      const order = optOrder || ['正确', '错误'];
      const sel = answered ? String(answered.content || '') : '';
      options = order.map(v => {
        const isRight = q.answer === v;
        if (recite && reciteOnly && !isRight) return null;
        let cls = '';
        if (reveal) {
          if (isRight) cls = 'right';
          else if (answered && sel === v) cls = 'wrong';
        } else if (sel === v) {
          cls = 'sel';
        }
        return { k: v, t: v, disp: v === '正确' ? '✓' : '✗', cls };
      }).filter(Boolean);
    }
    this.currentOptions = options;

    let feedback = { show: false, right: false, answer: '', analysis: q.analysis || '暂无解析', essayPending: false };
    if (recite) {
      feedback = {
        show: true, right: true,
        answer: U.answerText(q), analysis: q.analysis || '暂无解析',
        essayPending: false
      };
    } else if (answered) {
      feedback = {
        show: true,
        right: answered.correct === true,
        answer: U.answerText(q),
        analysis: q.analysis || '暂无解析',
        essayPending: q.type === 'essay' && !answered.selfDone
      };
    }

    const inputText = answered ? String(answered.content || '') : (this.inputs[qid] || '');
    this.inputText = inputText;

    const sheet = ps.qids.map((id, i) => {
      const a = ps.answers[id];
      let cls = '';
      if (a) cls = a.correct === false ? 'wrong' : 'done';
      return { i, cls: cls + (i === idx ? ' cur' : '') };
    });

    this.setData({
      q: {
        id: q.id,
        type: q.type,
        typeName: U.typeName(q.type),
        stem: q.stem || '',
        chapter: q.chapter || '未设置章节',
        diffName: U.diffName(q.difficulty),
        isChoice: q.type === 'single' || q.type === 'multi',
        isMulti: q.type === 'multi',
        isJudge: q.type === 'judge',
        isText: q.type === 'blank' || q.type === 'essay',
        isEssay: q.type === 'essay',
        fav: store.isFav(q.id),
        options
      },
      mode: recite ? 'recite' : 'practice',
      idx,
      total,
      isLast: idx >= total - 1,
      answered: !!answered,
      percent: Math.round(((idx + 1) / total) * 100),
      answeredCount: Object.keys(ps.answers).filter(k => ps.answers[k]).length,
      inputText,
      multiSel: this.selByQ[qid] || '',
      reciteOnly,
      feedback,
      sheet
    });
  },

  onInput(e) {
    const v = e.detail.value;
    this.inputText = v;
    if (this.currentQ) this.inputs[this.currentQ.id] = v;
  },

  tapOption(e) {
    const q = this.currentQ;
    if (!q || this.ps.mode === 'recite') return;
    if (this.ps.answers[q.id]) return;
    const opt = this.currentOptions[Number(e.currentTarget.dataset.idx)];
    if (!opt) return;
    if (q.type === 'single' || q.type === 'judge') {
      this.submitAnswer(opt.k);
      return;
    }
    let sel = this.selByQ[q.id] || '';
    if (sel.includes(opt.k)) sel = sel.split('').filter(c => c !== opt.k).join('');
    else sel = [...sel + opt.k].sort().join('');
    this.selByQ[q.id] = sel;
    this.refresh();
  },

  submitText() {
    this.submitAnswer(this.inputText);
  },

  submitMulti() {
    const q = this.currentQ;
    if (!q) return;
    this.submitAnswer(this.selByQ[q.id] || '');
  },

  submitAnswer(content) {
    const q = this.currentQ;
    if (!q || this.ps.answers[q.id]) return;
    const text = String(content || '').trim();
    if (!text) return wx.showToast({ title: '请先作答', icon: 'none' });
    const ps = this.ps;

    if (q.type === 'essay') {
      ps.answers[q.id] = { content: text, correct: null };
      this.inputs[q.id] = text;
      store.saveProgress(ps);
      this.refresh();
      return;
    }

    const correct = U.gradeAnswer(q, text);
    ps.answers[q.id] = { content: text, correct };
    this.inputs[q.id] = text;
    store.recordAnswer(q, text, correct, 'practice');
    if (correct === true && ps.scope === 'wrong') {
      if (store.wrongCorrect(q)) {
        wx.showToast({ title: '连续答对达标，已掌握', icon: 'none' });
      }
    }
    store.saveProgress(ps);
    const idx0 = ps.idx;
    this.refresh();

    if (correct === true && (ps.autoNext || q.type === 'single' || q.type === 'judge')) {
      setTimeout(() => {
        if (!this.ps || this.ps.idx !== idx0 || !this.ps.answers[q.id]) return;
        this.advance();
      }, 650);
    }
  },

  selfOk() {
    const q = this.currentQ;
    if (!q || !this.ps) return;
    const a = this.ps.answers[q.id];
    if (!a) return;
    store.recordAnswer(q, a.content, null, 'practice');
    a.selfDone = true;
    a.self = '已掌握';
    store.saveProgress(this.ps);
    this.refresh();
    wx.showToast({ title: '已记录：已掌握', icon: 'none' });
  },

  selfBad() {
    const q = this.currentQ;
    if (!q || !this.ps) return;
    const a = this.ps.answers[q.id];
    if (!a) return;
    store.recordAnswer(q, a.content, false, 'practice');
    a.selfDone = true;
    a.self = '加入错题本';
    a.correct = false;
    store.saveProgress(this.ps);
    this.refresh();
    wx.showToast({ title: '已加入错题本', icon: 'none' });
  },

  toggleFav() {
    const q = this.currentQ;
    if (!q) return;
    const on = store.toggleFav(q);
    this.refresh();
    wx.showToast({ title: on ? '已收藏' : '已取消收藏', icon: 'none' });
  },

  toggleReciteOnly(e) {
    if (!this.ps) return;
    this.ps.reciteOnly = !!e.detail.value;
    store.saveProgress(this.ps);
    this.refresh();
  },

  advance() {
    if (!this.ps) return;
    if (this.ps.idx < this.ps.qids.length - 1) {
      this.ps.idx++;
      store.saveProgress(this.ps);
      this.refresh();
    } else {
      this.finish();
    }
  },

  next() { this.advance(); },

  prev() {
    if (!this.ps || this.ps.idx <= 0) return;
    this.ps.idx--;
    store.saveProgress(this.ps);
    this.refresh();
  },

  skip() { this.advance(); },

  jump(e) {
    if (!this.ps) return;
    this.ps.idx = Number(e.currentTarget.dataset.i);
    store.saveProgress(this.ps);
    this.refresh();
  },

  toggleMode() {
    if (!this.ps) return;
    store.saveProgress(this.ps);
    this.ps.mode = this.ps.mode === 'recite' ? 'practice' : 'recite';
    store.saveProgress(this.ps);
    this.setData({ mode: this.ps.mode, reciteOnly: !!this.ps.reciteOnly });
    this.refresh();
  },

  finish() {
    const ps = this.ps;
    if (!ps) return;
    const total = ps.qids.length;
    const answered = ps.qids.filter(id => ps.answers[id]).length;
    this.finished = true;
    const reciteDone = ps.mode === 'recite';
    if (!ps.noProgress && (reciteDone || answered >= total)) {
      store.clearProgress(ps.scope, ps.bankId, ps.mode);
    }
    this.ps = null;
    app.globalData.ps = null;
    if (reciteDone) {
      wx.showModal({
        title: '背题完成',
        content: '本次共浏览 ' + total + ' 题',
        showCancel: false,
        success: () => this.back()
      });
      return;
    }
    app.globalData.practiceReport = {
      scope: ps.scope,
      bankId: ps.bankId || null,
      mode: ps.mode,
      qids: ps.qids.slice(),
      answers: JSON.parse(JSON.stringify(ps.answers || {})),
      startTs: ps.startTs || U.nowTs(),
      backUrl: ps.backUrl || '',
      noProgress: !!ps.noProgress
    };
    wx.redirectTo({ url: '/pages/practice-report/practice-report' });
  },

  exit() {
    const ps = this.ps;
    if (!ps) return this.back();
    if (!ps.noProgress) {
      const total = ps.qids.length;
      const answered = ps.qids.filter(id => ps.answers[id]).length;
      if (ps.mode === 'recite') {
        store.saveProgress(ps);
      } else if (answered > 0 && answered < total) {
        store.saveProgress(ps);
        wx.showToast({ title: '进度已保存', icon: 'none' });
      } else if (answered === 0) {
        store.clearProgress(ps.scope, ps.bankId, ps.mode);
      }
    }
    this.finished = true;
    this.ps = null;
    app.globalData.ps = null;
    this.back();
  },

  back() {
    wx.navigateBack({
      fail: () => wx.switchTab({ url: '/pages/banks/banks' })
    });
  }
});
