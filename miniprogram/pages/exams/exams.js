'use strict';
const store = require('../../utils/store');
const U = require('../../utils/util');
const api = require('../../utils/api');
const app = getApp();

Page({
  data: {
    mine: [],
    shared: [],
    records: []
  },

  onShow() {
    if (!store.hasToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    if (!store.getDB()) {
      this.reload();
      return;
    }
    if (app.globalData.examsDirty) {
      app.globalData.examsDirty = false;
      this.reload();
      return;
    }
    this.render();
  },

  async reload() {
    try {
      await store.refresh();
      this.render();
    } catch (e) {
      if (store.isAuthError(e)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '同步失败', content: e.message, showCancel: false });
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  render() {
    const u = store.getUser() || {};
    const papers = store.table('papers');
    const paperMap = {};
    papers.forEach(p => { paperMap[p.id] = p; });

    const view = p => ({
      id: p.id,
      name: p.name || '未命名试卷',
      total: p.total || (p.questions || []).length,
      totalScore: p.totalScore || 0,
      duration: (p.config && p.config.duration) || 90,
      time: U.fmtTime(p.createdAt),
      isMine: p.userId === u.id,
      ownerName: (store.table('users').find(x => x.id === p.userId) || {}).nickname || '其他用户'
    });

    const mine = papers.filter(p => p.userId === u.id).map(view);
    const shared = papers.filter(p => p.userId !== u.id).map(view);

    const records = store.myRecords()
      .slice()
      .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
      .slice(0, 20)
      .map(r => {
        const p = paperMap[r.paperId];
        let statusText = '已交卷';
        let cls = 'green';
        if (r.status === 'ongoing') { statusText = '进行中'; cls = 'amber'; }
        else if (r.status === 'timeout') { statusText = '超时交卷'; cls = 'amber'; }
        return {
          id: r.id,
          paperId: r.paperId,
          status: r.status || 'submitted',
          name: p ? p.name : '试卷已删除',
          time: U.fmtTime(r.submittedAt || r.startedAt),
          statusText,
          cls,
          scoreText: r.score == null ? '—' : (r.score + ' 分')
        };
      });

    this.setData({ mine, shared, records });
  },

  create() {
    wx.navigateTo({ url: '/pages/exam-create/exam-create' });
  },

  async startPaper(e) {
    const id = e.currentTarget.dataset.id;
    if (!id || this.starting) return;
    this.starting = true;
    wx.showLoading({ title: '正在准备试卷' });
    try {
      const r = await api.request('/api/exam/create', { method: 'POST', data: { paperId: id } });
      if (!r.ok) {
        let msg = r.error || '无法开始考试';
        if (Array.isArray(r.gaps) && r.gaps.length) {
          msg += '：' + r.gaps.map(g => U.typeName(g.t) + '需 ' + g.want + ' 题，仅有 ' + g.have + ' 题').join('；');
        }
        throw new Error(msg);
      }
      app.globalData.exam = { paper: r.paper, record: r.record, reused: !!r.reused, random: !!r.random };
      wx.hideLoading();
      wx.navigateTo({ url: '/pages/exam/exam' });
    } catch (err) {
      wx.hideLoading();
      if (store.isAuthError(err)) {
        store.clear();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      wx.showModal({ title: '无法开始考试', content: err.message, showCancel: false });
    } finally {
      this.starting = false;
    }
  },

  renamePaper(e) {
    const id = e.currentTarget.dataset.id;
    const p = store.table('papers').find(x => x.id === id);
    if (!p) return;
    wx.showModal({
      title: '试卷改名',
      editable: true,
      content: '当前名称：' + (p.name || '未命名试卷'),
      placeholderText: '请输入新的试卷名称',
      success: res => {
        if (!res.confirm) return;
        const name = String(res.content || '').trim();
        if (!name) return wx.showToast({ title: '名称不能为空', icon: 'none' });
        p.name = name;
        store.put('papers', p);
        store.flush().catch(() => {});
        this.render();
        wx.showToast({ title: '已保存', icon: 'success' });
      }
    });
  },

  deletePaper(e) {
    const id = e.currentTarget.dataset.id;
    const p = store.table('papers').find(x => x.id === id);
    if (!p) return;
    wx.showModal({
      title: '删除试卷',
      content: '删除后该试卷不可恢复，历史考试记录仍会保留。确定删除「' + (p.name || '未命名试卷') + '」吗？',
      success: res => {
        if (!res.confirm) return;
        store.table('paperShares').filter(s => s.paperId === id).forEach(s => store.remove('paperShares', s.id));
        store.remove('papers', id);
        store.flush().catch(() => {});
        this.render();
        wx.showToast({ title: '试卷已删除', icon: 'none' });
      }
    });
  },

  openRecord(e) {
    const { paper, record, status } = e.currentTarget.dataset;
    if (status === 'ongoing') {
      this.startPaper({ currentTarget: { dataset: { id: paper } } });
      return;
    }
    wx.navigateTo({ url: '/pages/result/result?recordId=' + record });
  },

  onPullDownRefresh() {
    this.reload();
  }
});
