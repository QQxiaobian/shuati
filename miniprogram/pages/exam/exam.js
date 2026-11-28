'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const api = require('../../utils/api');
const app = getApp();

Page({
  data: {
    ready: false,
    q: null,
    idx: 0,
    total: 0,
    percent: 0,
    answeredCount: 0,
    remainingText: '--:--',
    urgent: false,
    inputText: '',
    sheet: []
  },

  onLoad() {
    const exam = app.globalData.exam;
    if (!exam || !exam.paper || !exam.record) {
      wx.showToast({ title: '考试会话已失效', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 600);
      return;
    }
    this.paper = exam.paper;
    this.record = exam.record;
    this.questions = Array.isArray(this.paper.questions) ? this.paper.questions : [];
    if (!this.questions.length) {
      wx.showModal({
        title: '提示', content: '试卷没有题目', showCancel: false,
        success: () => wx.navigateBack()
      });
      return;
    }
    if (!this.record.deadline) {
      this.record.deadline = Date.now() + ((this.paper.config && this.paper.config.duration) || 90) * 60000;
    }
    this.answers = (this.record.answers && typeof this.record.answers === 'object' && !Array.isArray(this.record.answers))
      ? this.record.answers : {};
    this.record.answers = this.answers;
    this.inputs = {};
    this.submitted = false;
    this.submitting = false;
    this.autoTried = false;

    this.setData({ ready: true });
    this.refresh();

    // 极端情况下（例如从通知直接进入）本地还没有数据，先拉取一次，保证作答能写回服务器
    if (!store.getDB()) {
      store.refresh().then(() => {
        if (!this.submitted) {
          this.record.answers = this.answers;
          store.put('examRecords', this.record);
        }
      }).catch(() => {});
    }

    this.tick();
    this.timer = setInterval(() => this.tick(), 1000);
  },

  onUnload() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (!this.submitted) store.save();
  },

  tick() {
    if (!this.record || this.submitted) return;
    const left = Math.max(0, Math.floor((Number(this.record.deadline || 0) - Date.now()) / 1000));
    this.setData({ remainingText: U.fmtClock(left), urgent: left <= 300 });
    if (left <= 0 && !this.autoTried) {
      this.autoTried = true;
      this.submit(true);
    }
  },

  refresh() {
    if (!this.questions || !this.questions.length) return;
    const idx = this.idx = Math.max(0, Math.min(this.idx || 0, this.questions.length - 1));
    const q = this.questions[idx];
    const qid = q.qid;
    const a = this.answers[qid];
    const content = a ? String(a.content || '') : '';
    this.currentQ = q;

    let options = [];
    if (q.type === 'single' || q.type === 'multi') {
      options = (q.options || []).map((o, i) => ({
        k: o.k, t: o.t, disp: U.letterAt(i),
        cls: content.includes(o.k) ? 'sel' : ''
      }));
    } else if (q.type === 'judge') {
      options = ['正确', '错误'].map((v, i) => ({
        k: v, t: v, disp: i === 0 ? '✓' : '✗',
        cls: content === v ? 'sel' : ''
      }));
    }
    this.currentOptions = options;

    const sheet = this.questions.map((qq, i) => {
      let cls = this.answers[qq.qid] ? 'done' : '';
      return { i, cls: cls + (i === idx ? ' cur' : '') };
    });

    this.setData({
      q: {
        qid,
        typeName: U.typeName(q.type),
        stem: q.stem || '',
        chapter: q.chapter || '未设置章节',
        score: q.score,
        isChoice: q.type === 'single' || q.type === 'multi',
        isMulti: q.type === 'multi',
        isJudge: q.type === 'judge',
        isText: q.type === 'blank' || q.type === 'essay',
        isEssay: q.type === 'essay',
        options
      },
      idx,
      total: this.questions.length,
      percent: Math.round(((idx + 1) / this.questions.length) * 100),
      answeredCount: Object.keys(this.answers).length,
      inputText: content || this.inputs[qid] || '',
      sheet
    });
  },

  tapOption(e) {
    if (this.submitted) return;
    const q = this.currentQ;
    if (!q) return;
    const opt = this.currentOptions[Number(e.currentTarget.dataset.idx)];
    if (!opt) return;
    if (q.type === 'multi') {
      const cur = this.answers[q.qid] ? String(this.answers[q.qid].content || '') : '';
      let sel;
      if (cur.includes(opt.k)) sel = cur.split('').filter(c => c !== opt.k).join('');
      else sel = [...cur + opt.k].sort().join('');
      this.saveAnswer(q.qid, sel);
    } else {
      this.saveAnswer(q.qid, opt.k);
    }
  },

  onInput(e) {
    if (this.submitted) return;
    const q = this.currentQ;
    if (!q) return;
    const v = e.detail.value;
    this.inputs[q.qid] = v;
    this.saveAnswer(q.qid, v, true);
  },

  saveAnswer(qid, content, silent) {
    if (!content) delete this.answers[qid];
    else this.answers[qid] = { content, ts: Date.now() };
    this.record.answers = this.answers;
    // 只同步作答内容，题目快照由服务端保存，避免频繁上传整份试卷
    store.put('examRecords', {
      id: this.record.id,
      paperId: this.record.paperId,
      userId: this.record.userId,
      answers: this.answers,
      startedAt: this.record.startedAt,
      deadline: this.record.deadline,
      status: 'ongoing'
    });
    if (silent) {
      this.setData({ answeredCount: Object.keys(this.answers).length, inputText: String(content || '') });
    } else {
      this.refresh();
    }
  },

  prev() {
    if (this.idx <= 0) return;
    this.idx--;
    this.refresh();
  },

  next() {
    if (this.idx >= this.questions.length - 1) return;
    this.idx++;
    this.refresh();
  },

  jump(e) {
    this.idx = Number(e.currentTarget.dataset.i) || 0;
    this.refresh();
  },

  confirmSubmit() {
    if (this.submitted || this.submitting) return;
    wx.showModal({
      title: '确认交卷',
      content: '交卷后不能再修改答案，确定交卷吗？',
      success: res => { if (res.confirm) this.submit(false); }
    });
  },

  async submit(auto) {
    if (this.submitted || this.submitting) return;
    this.submitting = true;
    wx.showLoading({ title: auto ? '时间到，正在交卷' : '正在交卷', mask: true });
    try {
      await store.flush();
      const r = await api.request('/api/exam/submit', { method: 'POST', data: { recordId: this.record.id } });
      if (!r.ok) throw new Error(r.error || '交卷失败');
      this.submitted = true;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      app.globalData.examsDirty = true;
      app.globalData.exam = null;
      app.globalData.result = { recordId: this.record.id, score: r.score, status: r.status || 'submitted' };
      wx.hideLoading();
      wx.redirectTo({ url: '/pages/result/result?recordId=' + this.record.id });
    } catch (e) {
      wx.hideLoading();
      if (store.isAuthError(e)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '交卷失败', content: e.message + '，请检查网络后重试', showCancel: false });
    } finally {
      this.submitting = false;
    }
  },

  exit() {
    if (this.submitting) return;
    wx.showModal({
      title: '退出考试',
      content: '作答已保存到服务器，可稍后在「考试」页继续作答。确定退出吗？',
      success: res => {
        if (!res.confirm) return;
        wx.showLoading({ title: '正在保存', mask: true });
        store.flush()
          .catch(() => {})
          .then(() => {
            wx.hideLoading();
            wx.navigateBack();
          });
      }
    });
  }
});
