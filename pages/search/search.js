const store = require('../../utils/store');
const format = require('../../utils/format');
const searchUtil = require('../../utils/search');
const filters = require('../../utils/filters');
const prefsUtil = require('../../utils/prefs');

Page({
  data: {
    focus: true,
    statusBarHeight: 20,
    bodyTop: 76,
    kw: '',
    searchStep: 'halls',
    searchHalls: [],
    selHallName: '',
    results: [],
    total: 0,
    hasMore: false,
    searching: false,
    loadingMore: false,
    priceBand: '',
    tag: '',
    filterOn: false
  },

  SEARCH_PAGE: 40,
  SEARCH_DELAY: 150,

  onLoad(query) {
    let wi = null;
    try { wi = wx.getWindowInfo ? wx.getWindowInfo() : null; } catch (e) { wi = null; }
    if (!wi) { try { wi = wx.getSystemInfoSync(); } catch (e2) { wi = null; } }
    const sbh = wi && wi.statusBarHeight ? wi.statusBarHeight : 20;
    const ww = wi && wi.windowWidth ? wi.windowWidth : 375;
    const priceBand = query && query.price ? query.price : '';
    const tag = query && query.tag ? query.tag : '';
    this.setData({
      statusBarHeight: sbh,
      bodyTop: sbh + Math.round((168 * ww) / 750),
      priceBand,
      tag,
      filterOn: !!(priceBand || tag),
      focus: !(priceBand || tag)
    });
    if (priceBand || tag) this.doSearch('');
  },

  onShow() {
    if (this.data.kw || this.data.filterOn) this.decorateResults();
  },

  onUnload() {
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
  },

  onSearch(e) {
    const kw = (e.detail.value || '').trim();
    if (kw !== this.data.kw) this.setData({ kw });
    if (this._searchTimer) clearTimeout(this._searchTimer);
    if (!kw && !this.data.filterOn) {
      this._allResults = [];
      this._hallResults = [];
      this.setData({ searchStep: 'halls', searchHalls: [], selHallName: '', results: [], total: 0, hasMore: false, searching: false, loadingMore: false });
      return;
    }
    if (!this.data.searching) this.setData({ searching: true });
    this._searchTimer = setTimeout(() => this.doSearch(kw), this.SEARCH_DELAY);
  },

  currentFilters() {
    return { priceBand: this.data.priceBand, tag: this.data.tag };
  },

  decorateList(list) {
    const prefs = store.getPrefs();
    return (list || []).map((item) => Object.assign({}, item, {
      mark: prefsUtil.markOf(prefs, 'dishes', item.dishId),
      note: prefsUtil.noteOf(prefs, 'dishes', item.dishId)
    }));
  },

  decorateResults() {
    if (this._allResults) this._allResults = this.decorateList(this._allResults);
    if (this._hallResults) this._hallResults = this.decorateList(this._hallResults);
    if (this.data.results && this.data.results.length) {
      this.setData({ results: this.decorateList(this.data.results) });
    }
  },

  doSearch(kw) {
    const d = store.load();
    const found = searchUtil.searchDishes(d, kw || '', format.yuan);
    const idx = store.getIndex();
    const filtered = filters.filterSearchRows(
      found.results.map((item) => Object.assign({}, item, { dish: idx.dishById[item.dishId] })),
      idx.shopById,
      this.currentFilters()
    ).map((item) => {
      const next = Object.assign({}, item);
      delete next.dish;
      return next;
    });
    const hallAgg = {};
    filtered.forEach((x) => {
      if (!hallAgg[x.hallId]) hallAgg[x.hallId] = { hallId: x.hallId, hallName: x.hallName || '未知食堂', count: 0, shops: {} };
      hallAgg[x.hallId].count += 1;
      hallAgg[x.hallId].shops[x.shopId] = true;
    });
    const searchHalls = Object.keys(hallAgg).map((k) => {
      const h = hallAgg[k];
      return { hallId: h.hallId, hallName: h.hallName, count: h.count, shopCount: Object.keys(h.shops).length };
    });
    this._allResults = this.decorateList(filtered);
    this._hallResults = [];
    this.setData({
      searchStep: 'halls',
      searchHalls,
      selHallName: '',
      results: [],
      total: filtered.length,
      hasMore: false,
      searching: false,
      loadingMore: false
    });
  },

  setPriceBand(e) {
    const band = e.currentTarget.dataset.band || '';
    const next = this.data.priceBand === band ? '' : band;
    this.setData({ priceBand: next, filterOn: !!(next || this.data.tag) });
    this.doSearch(this.data.kw);
  },

  setTag(e) {
    const tag = e.currentTarget.dataset.tag || '';
    const next = this.data.tag === tag ? '' : tag;
    this.setData({ tag: next, filterOn: !!(this.data.priceBand || next) });
    this.doSearch(this.data.kw);
  },

  goBack() {
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/halls/halls' }) });
  },

  tapSearchHall(e) {
    const hallId = Number(e.currentTarget.dataset.hallId) || 0;
    const hall = this.data.searchHalls.find((h) => h.hallId === hallId);
    if (!hall) return;
    this._hallResults = (this._allResults || []).filter((x) => x.hallId === hallId);
    const first = this._hallResults.slice(0, this.SEARCH_PAGE);
    this.setData({
      searchStep: 'dishes',
      selHallName: hall.hallName,
      total: this._hallResults.length,
      results: first,
      hasMore: first.length < this._hallResults.length
    });
  },

  backToSearchHalls() {
    this._hallResults = [];
    this.setData({
      searchStep: 'halls',
      selHallName: '',
      results: [],
      total: (this._allResults || []).length,
      hasMore: false
    });
  },

  loadMoreResults() {
    if (this.data.searchStep !== 'dishes') return;
    const all = this._hallResults || [];
    const start = this.data.results.length;
    if (start >= all.length) {
      if (this.data.hasMore) this.setData({ hasMore: false });
      return;
    }
    if (this.data.loadingMore) return;
    this.setData({ loadingMore: true }, () => {
      const batch = all.slice(start, start + this.SEARCH_PAGE);
      const patch = { hasMore: start + batch.length < all.length, loadingMore: false };
      batch.forEach((item, i) => { patch['results[' + (start + i) + ']'] = item; });
      this.setData(patch);
    });
  },

  onReachBottom() {
    this.loadMoreResults();
  },

  clearSearch() {
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
    this._allResults = [];
    this._hallResults = [];
    this.setData({ kw: '', searchStep: 'halls', searchHalls: [], selHallName: '', results: [], total: 0, hasMore: false, searching: false, loadingMore: false });
    if (this.data.filterOn) this.doSearch('');
  },

  openResult(e) {
    const { shopId, shopName, dishId } = e.currentTarget.dataset;
    wx.navigateTo({
      url: '/pages/shop/shop?shopId=' + shopId + '&name=' + encodeURIComponent(shopName) +
        '&floor=0&dish=' + (dishId || 0) + '&hl=1'
    });
  }
});
