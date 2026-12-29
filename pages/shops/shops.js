const store = require('../../utils/store');
const sync = require('../../utils/sync');
const imagesUtil = require('../../utils/images');
const shopImage = require('../../utils/shop-image');

Page({
  data: {
    hallId: 1,
    hallName: '',
    shops: []
  },

  onLoad(query) {
    const hallId = Number(query.hallId) || 1;
    const hallName = decodeURIComponent(query.name || '店铺');
    this.setData({ hallId, hallName });
    wx.setNavigationBarTitle({ title: hallName });
  },

  onShow() {
    this.refresh();
    this._unsub = getApp().subscribe(() => this.refresh());
  },

  onHide() { this.unsubscribe(); },
  onUnload() { this.unsubscribe(); },

  noop() {},

  unsubscribe() {
    if (this._unsub) {
      this._unsub();
      this._unsub = null;
    }
  },

  refresh() {
    const d = store.load();
    const list = d.shops
      .filter((s) => s.hallId === this.data.hallId)
      .sort((a, b) => b.id - a.id);
    const shops = list.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description || '',
      imageId: s.imageId,
      dishCount: d.dishes.filter((x) => x.shopId === s.id).length,
      image: store.localImage('shops', s.id) || shopImage.get(s.name, s.description)
    }));
    this.setData({ shops });
    shops.forEach((s, i) => {
      if (s.imageId && !store.localImage('shops', s.id)) {
        imagesUtil.resolve('shops', { id: s.id, imageId: s.imageId }).then((p) => {
          if (p) this.setData({ ['shops[' + i + '].image']: p });
        });
      }
    });
  },

  /* 添加店铺功能已移除 */

  openShop(e) {
    const { id, name } = e.currentTarget.dataset;
    wx.navigateTo({
      url: '/pages/shop/shop?shopId=' + id + '&name=' + encodeURIComponent(name)
    });
  }
});
