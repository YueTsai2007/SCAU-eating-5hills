const store = require('../../utils/store');
const format = require('../../utils/format');
const config = require('../../config');

Page({
  data: {
    version: config.VERSION,
    shopCount: 0,
    dishCount: 0,
    seedText: ''
  },

  onShareAppMessage() {
    return { title: '华农食堂订餐 · 六大食堂菜单随手查', path: '/pages/halls/halls' };
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    this.refresh();
  },

  refresh() {
    const d = store.load();
    this.setData({
      shopCount: d.shops.length,
      dishCount: d.dishes.length
    });
  }
});
