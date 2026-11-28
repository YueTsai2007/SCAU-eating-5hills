const store = require('../../utils/store');
const format = require('../../utils/format');

Page({
  data: {
    /* 菜品搜索：先列有命中的食堂，点进去再挑菜 */
    focus: true,
    /* 自定义导航栏：状态栏高度(px)与结果区顶部偏移(px) */
    statusBarHeight: 20,
    bodyTop: 76,
    kw: '',
    searchStep: 'halls',
    searchHalls: [],
    selHallName: '',
    results: [],
    total: 0
  },

  SEARCH_PAGE: 40,

  onLoad() {
    let wi = null;
    try { wi = wx.getWindowInfo ? wx.getWindowInfo() : null; } catch (e) { wi = null; }
    if (!wi) { try { wi = wx.getSystemInfoSync(); } catch (e2) { wi = null; } }
    const sbh = wi && wi.statusBarHeight ? wi.statusBarHeight : 20;
    const ww = wi && wi.windowWidth ? wi.windowWidth : 375;
    /* 结果区 top = 状态栏 + 搜索条(20rpx边距 + 76rpx高 + 16rpx间隙) = 112rpx，与首页覆盖层一致 */
    this.setData({
      statusBarHeight: sbh,
      bodyTop: sbh + Math.round((112 * ww) / 750)
    });
  },

  onUnload() {
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
  },

  onSearch(e) {
    const kw = (e.detail.value || '').trim();
    this.setData({ kw });
    if (this._searchTimer) clearTimeout(this._searchTimer);
    if (!kw) {
      this._allResults = [];
      this._hallResults = [];
      this.setData({ searchStep: 'halls', searchHalls: [], selHallName: '', results: [], total: 0 });
      return;
    }
    this._searchTimer = setTimeout(() => this.doSearch(kw), 150);
  },

  doSearch(kw) {
    const d = store.load();
    const hallMap = {};
    d.halls.forEach((h) => { hallMap[h.id] = h; });
    const shopMap = {};
    d.shops.forEach((s) => { shopMap[s.id] = s; });
    const whereOf = (shop) => {
      const hall = hallMap[shop.hallId];
      const multi = hall && Array.isArray(hall.floors) && hall.floors.length >= 2;
      return hall ? (multi && shop.floor ? hall.name + ' ' + shop.floor + '楼' : hall.name) : '';
    };
    const results = [];
    d.dishes.forEach((dish) => {
      if (results.length >= 500) return; /* 兜底：极端高频词也不至于撑爆内存 */
      if (dish.name.indexOf(kw) < 0) return;
      const shop = shopMap[dish.shopId];
      let priceText = dish.price ? format.yuan(dish.price) : '';
      if (Array.isArray(dish.sizes) && dish.sizes.length) {
        let min = dish.price || 0;
        dish.sizes.forEach((s) => { if (s.price && (!min || s.price < min)) min = s.price; });
        priceText = format.yuan(min) + (dish.sizes.length > 1 || (dish.price && dish.sizes.some((s) => s.price !== dish.price)) ? ' 起' : '');
      }
      results.push({
        key: 'd' + dish.id,
        dishId: dish.id,
        name: dish.name,
        priceText,
        shopId: dish.shopId,
        shopName: shop ? shop.name : '',
        hallId: dish.shopId && shop ? shop.hallId : 0,
        hallName: shop && hallMap[shop.hallId] ? hallMap[shop.hallId].name : '',
        where: shop ? whereOf(shop) : '',
        hallSort: shop ? ((hallMap[shop.hallId] && hallMap[shop.hallId].sort) || 0) : 0,
        floorSort: shop ? (shop.floor || 1) : 0,
        shopSort: dish.shopId
      });
    });
    /* 按食堂 → 楼层 → 店铺排序，同一家店的菜挨在一起 */
    results.sort((a, b) => a.hallSort - b.hallSort || a.floorSort - b.floorSort ||
      a.shopSort - b.shopSort || (a.name < b.name ? -1 : 1));
    results.forEach((x) => {
      delete x.hallSort; delete x.floorSort; delete x.shopSort;
    });
    /* 第一步视图：有命中的食堂汇总 */
    const hallAgg = {};
    results.forEach((x) => {
      if (!hallAgg[x.hallId]) {
        hallAgg[x.hallId] = { hallId: x.hallId, hallName: x.hallName || '未知食堂', count: 0, shops: {} };
      }
      hallAgg[x.hallId].count += 1;
      hallAgg[x.hallId].shops[x.shopId] = true;
    });
    const searchHalls = Object.keys(hallAgg).map((k) => {
      const h = hallAgg[k];
      return { hallId: h.hallId, hallName: h.hallName, count: h.count, shopCount: Object.keys(h.shops).length };
    });
    this._allResults = results;
    this._hallResults = [];
    this.setData({ searchStep: 'halls', searchHalls, selHallName: '', results: [], total: results.length });
  },

  tapSearchHall(e) {
    const hallId = Number(e.currentTarget.dataset.hallId) || 0;
    const hall = this.data.searchHalls.find((h) => h.hallId === hallId);
    if (!hall) return;
    this._hallResults = (this._allResults || []).filter((x) => x.hallId === hallId);
    this.setData({
      searchStep: 'dishes',
      selHallName: hall.hallName,
      total: this._hallResults.length,
      results: this._hallResults.slice(0, this.SEARCH_PAGE)
    });
  },

  backToSearchHalls() {
    this._hallResults = [];
    this.setData({ searchStep: 'halls', selHallName: '', results: [], total: (this._allResults || []).length });
  },

  loadMoreResults() {
    if (this.data.searchStep !== 'dishes') return;
    const all = this._hallResults || [];
    if (this.data.results.length >= all.length) return;
    this.setData({ results: all.slice(0, this.data.results.length + this.SEARCH_PAGE) });
  },

  clearSearch() {
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
    this._allResults = [];
    this._hallResults = [];
    this.setData({ kw: '', searchStep: 'halls', searchHalls: [], selHallName: '', results: [], total: 0 });
  },

  openResult(e) {
    const { shopId, shopName, dishId } = e.currentTarget.dataset;
    wx.navigateTo({
      url: '/pages/shop/shop?shopId=' + shopId + '&name=' + encodeURIComponent(shopName) +
        '&floor=0&dish=' + (dishId || 0) + '&hl=1'
    });
  }
});
