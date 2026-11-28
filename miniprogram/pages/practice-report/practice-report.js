'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const app = getApp();

Page({
  data: {
    ready: false,
    title: '练习报告',
    usedText: '',
    stats: { total: 0, right: 0, wrong: 0, undone: 0, acc: 0 },
    items: [],
    wrongCount: 0
  },

  onLoad() {
    const rep = app.globalData.practiceReport;
    if (!rep || !Array.isArray(rep.qids) || !rep.qids.length) {
      wx.showToast({ title: '练习数据已失效', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 600);
      return;
    }
    this.rep = rep;
    const answers = rep.answers || {};
    const items = rep.qids.map((qid, i) => {
      const q = store.questionById(qid);
      const a = answers[qid] || null;
      let result = '未做';
      let cls = 'gray';
      if (a) {
        if (q && q.type === 'essay') {
          if (a.selfDone) { result = a.self || '已自评'; cls = a.correct === false ? 'red' : 'amber'; }
          else { result = '待自评'; cls = 'amber'; }
        } else if (a.correct === true) {
          result = '答对';
          cls = 'green';
        } else if (a.correct === false) {
          result = '答错';
          cls = 'red';
        } else {
          result = '已作答';
          cls = 'blue';
        }
      }
      return {
        no: i + 1,
        qid,
        typeName: q ? U.typeName(q.type) : '—',
        stem: q ? (q.stem || '') : '原题已删除',
        result,
        cls,
        isWrong: !!(a && a.correct === false),
        undone: !a
      };
    });

    const graded = items.filter(x => {
      const q = store.questionById(x.qid);
      return q && q.type !== 'essay';
    });
    const right = graded.filter(x => {
      const a = answers[x.qid];
      return a && a.correct === true;
    }).length;
    const wrong = graded.filter(x => {
      const a = answers[x.qid];
      return a && a.correct === false;
    }).length;
    const undone = items.filter(x => x.undone).length;
    const acc = graded.length ? Math.round(right / graded.length * 1000) / 10 : 0;
    const used = Math.max(0, Math.round((U.nowTs() - (rep.startTs || U.nowTs())) / 1000));
    const wrongQids = items.filter(x => x.isWrong).map(x => x.qid);

    let title = '练习报告';
    if (rep.scope === 'wrong') title = '错题练习报告';
    else if (rep.scope === 'fav') title = '收藏练习报告';
    else if (rep.scope === 'one') title = '单题练习';

    this.wrongQids = wrongQids;
    this.setData({
      ready: true,
      title,
      usedText: Math.floor(used / 60) + ' 分 ' + (used % 60) + ' 秒',
      stats: { total: rep.qids.length, right, wrong, undone, acc },
      items,
      wrongCount: wrongQids.length
    });
  },

  rePractice() {
    if (!this.wrongQids || !this.wrongQids.length) return;
    app.globalData.ps = {
      scope: 'wrong',
      bankId: null,
      mode: 'practice',
      qids: this.wrongQids.slice(),
      idx: 0,
      answers: {},
      startTs: U.nowTs(),
      autoNext: true,
      backUrl: '/pages/wrong/wrong'
    };
    wx.redirectTo({ url: '/pages/practice/practice' });
  },

  back() {
    const rep = this.rep || {};
    if (rep.scope === 'wrong') return wx.switchTab({ url: '/pages/wrong/wrong' });
    if (rep.scope === 'fav') return wx.switchTab({ url: '/pages/favorites/favorites' });
    wx.navigateBack({
      fail: () => wx.switchTab({ url: '/pages/banks/banks' })
    });
  }
});
