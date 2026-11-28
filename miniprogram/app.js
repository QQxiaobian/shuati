'use strict';
const store = require('./utils/store');

App({
  globalData: {
    ps: null,     // 当前练习会话
    exam: null,   // 当前考试会话
    result: null  // 交卷后跳转成绩页的参数
  },
  onLaunch() {
    store.init();
  }
});
