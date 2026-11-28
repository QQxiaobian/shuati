'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

Page({
  data: {
    scoreText: '—',
    totalScore: 0,
    passScore: 0,
    passed: false,
    statusText: '',
    statusCls: 'gray',
    correctCount: 0,
    essayCount: 0,
    rows: []
  },

  onLoad(options) {
    this.recordId = options.recordId || '';
    const fb = app.globalData.result;
    this.fallback = (fb && fb.recordId === this.recordId) ? fb : null;
    this.load();
  },

  async load() {
    wx.showLoading({ title: '加载成绩' });
    try {
      await store.refresh();
    } catch (e) {
      // 离线时使用本地缓存数据
    }
    wx.hideLoading();
    this.render();
  },

  render() {
    const rec = store.table('examRecords').find(r => r.id === this.recordId);
    const paper = rec ? store.table('papers').find(p => p.id === rec.paperId) : null;
    const fb = this.fallback || {};

    const status = (rec && rec.status) || fb.status || 'submitted';
    let statusText = '已交卷';
    let statusCls = 'green';
    if (status === 'ongoing') { statusText = '进行中'; statusCls = 'amber'; }
    else if (status === 'timeout') { statusText = '超时自动交卷'; statusCls = 'amber'; }

    const score = (rec && rec.score != null) ? rec.score : fb.score;
    const qs = (rec && Array.isArray(rec.questions) && rec.questions.length)
      ? rec.questions
      : ((paper && Array.isArray(paper.questions)) ? paper.questions : []);
    const answers = (rec && rec.answers && typeof rec.answers === 'object') ? rec.answers : {};

    let correctCount = 0;
    let essayCount = 0;
    const rows = qs.map((q, i) => {
      const a = answers[q.qid];
      const content = a ? String(a.content || '') : '';
      let status = '未做';
      let cls = 'gray';
      if (q.type === 'essay') {
        essayCount++;
        status = '待自评';
        cls = 'amber';
      } else if (a) {
        if (typeof q.answer === 'string') {
          const right = U.gradeAnswer(q, content);
          if (right) { correctCount++; status = '答对'; cls = 'green'; }
          else { status = '答错'; cls = 'red'; }
        } else {
          status = '已作答';
          cls = 'blue';
        }
      }
      return {
        no: i + 1,
        stem: q.stem || '',
        typeName: U.typeName(q.type),
        status,
        cls,
        content,
        answer: q.type === 'essay' || typeof q.answer === 'string' ? U.answerText(q) : '',
        analysis: q.analysis || ''
      };
    });

    const totalScore = (paper && paper.totalScore) || Math.round(qs.reduce((s, q) => s + (Number(q.score) || 0), 0) * 10) / 10;
    const passScore = (paper && paper.passScore) || 0;
    const passed = score != null && passScore > 0 && score >= passScore;

    this.setData({
      scoreText: score == null ? '—' : String(score),
      totalScore,
      passScore,
      passed,
      statusText,
      statusCls,
      correctCount,
      essayCount,
      rows
    });
  },

  backExams() {
    app.globalData.result = null;
    wx.switchTab({ url: '/pages/exams/exams' });
  }
});
