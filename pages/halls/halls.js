const store = require('../../utils/store');
const sync = require('../../utils/sync');
const imagesUtil = require('../../utils/images');
const format = require('../../utils/format');
const seed = require('../../data/seed.js');

let _seedShopIds = null;
function seedShopIds() {
  if (!_seedShopIds) _seedShopIds = new Set(seed.shops.map((s) => s.id));
  return _seedShopIds;
}

Page({
  data: {
    halls: [],
    hallId: 0,
    hallName: '',
    floors: [],
    closedFloors: [],
    floorNote: '',
    showFloorBar: false,
    floorId: 0,
    shops: [],
    status: '仅保存在本机',
    conflict: false,
    pending: null,
    /* 今天吃什么：step = pick 选食堂 / spinning 抽签中 / result 结果 */
    rnd: { show: false, step: 'pick', pool: [], poolName: '', flashName: '', result: null }
  },

  onShareAppMessage() {
    return { title: '华农食堂订餐 · 六大食堂菜单随手查', path: '/pages/halls/halls' };
  },

  onShareTimeline() {
    return { title: '华农食堂订餐 · 六大食堂菜单随手查' };
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    const saved = getApp().globalData.selectedHallId || 0;
    if (saved && saved !== this.data.hallId) this.setData({ hallId: saved });
    this.refresh();
    this._unsub = getApp().subscribe(() => this.refresh());
  },

  onHide() {
    this.unsubscribe();
    this.stopSpin();
  },
  onUnload() {
    this.unsubscribe();
    this.stopSpin();
  },

  noop() {},

  unsubscribe() {
    if (this._unsub) {
      this._unsub();
      this._unsub = null;
    }
  },

  refresh() {
    const app = getApp();
    const d = store.load();
    const halls = d.halls.slice().sort((a, b) => a.sort - b.sort);
    let hallId = this.data.hallId;
    if (!halls.some((h) => h.id === hallId)) hallId = halls.length ? halls[0].id : 0;
    const hall = halls.find((h) => h.id === hallId);
    const closedFloors = hall && Array.isArray(hall.closedFloors) ? hall.closedFloors : [];
    const floors = hall && Array.isArray(hall.floors) ? hall.floors.filter((f) => closedFloors.indexOf(f) < 0) : [];
    const showFloorBar = floors.length >= 2;
    const floorId = this.data.floorId || 0;
    const floorNote = closedFloors.length
      ? '🚧 ' + (closedFloors.length > 1 ? closedFloors.join('、') + '楼' : closedFloors[0] + '楼') + '暂未开放'
      : '';
    const shops = d.shops
      .filter((s) => s.hallId === hallId)
      .filter((s) => !showFloorBar || !floorId || (s.floor || 1) === floorId)
      .sort((a, b) => (a.floor || 1) - (b.floor || 1) || b.id - a.id)
      .map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description || '',
        imageId: s.imageId,
        floor: s.floor || 1,
        custom: !seedShopIds().has(s.id),
        dishCount: d.dishes.filter((x) => x.shopId === s.id).length,
        image: store.localImage('shops', s.id)
      }));
    app.globalData.selectedHallId = hallId;
    this.setData({
      halls,
      hallId,
      hallName: hall ? hall.name : '',
      floors,
      closedFloors,
      floorNote,
      showFloorBar,
      floorId,
      shops,
      status: app.globalData.status,
      conflict: app.globalData.conflict
    });
    shops.forEach((s, i) => {
      if (!s.image && s.imageId) {
        imagesUtil.resolve('shops', { id: s.id, imageId: s.imageId }).then((p) => {
          if (p) this.setData({ ['shops[' + i + '].image']: p });
        });
      }
    });
  },

  /* ----- 菜品搜索：跳转独立搜索页 ----- */

  goSearch() {
    wx.navigateTo({ url: '/pages/search/search' });
  },

  /* ----- 食堂侧栏 ----- */

  selectHall(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (id === this.data.hallId) return;
    this.setData({ hallId: id, floorId: 0 });
    this.refresh();
  },

  /* ----- 楼层筛选 ----- */

  selectFloor(e) {
    const floor = Number(e.currentTarget.dataset.floor) || 0;
    if (floor === this.data.floorId) return;
    this.setData({ floorId: floor });
    this.refresh();
  },

  /* ----- 店铺 ----- */

  openShop(e) {
    const { id, name, floor } = e.currentTarget.dataset;
    const f = this.data.showFloorBar ? (Number(floor) || 1) : 0;
    wx.navigateTo({
      url: '/pages/shop/shop?shopId=' + id + '&name=' + encodeURIComponent(name) + '&floor=' + f
    });
  },

  askDelete(e) {
    const id = Number(e.currentTarget.dataset.id);
    const shop = this.data.shops.find((s) => s.id === id);
    if (shop) this.setData({ pending: shop });
  },

  cancelDelete() { this.setData({ pending: null }); },

  confirmDelete() {
    const shop = this.data.pending;
    if (!shop) return;
    sync.markLocalChange();
    store.deleteShop(shop.id);
    this.setData({ pending: null });
    this.refresh();
    sync.scheduleSync();
  },

  /* ----- 今天吃什么（随机决定） ----- */

  /* 能否作为随机正餐结果：排除加料、饮品、称重、串类等"非一顿饭"的菜品 */
  isRandomMain(dish) {
    if (!dish.price || dish.price < 300) return false; /* 3元以下多为加料/鸡蛋/米饭一两/串类 */
    const cat = dish.category || '';
    if (/加料|加菜|饮品|饮料|称重|烧烤|烤串|单点|小食|糖水|包点/.test(cat)) return false;
    const text = dish.name + ' ' + (dish.description || '');
    if (/另加|元\/串|元\/两|元\/kg|元\/50|元\/根|元\/杯|元\/块/.test(text)) return false;
    /* 精确匹配饮品名，避免误伤名称带"可乐"的汉堡套餐 */
    if (/^(百事可乐|百事无糖|美年达|冰红茶|七喜|可乐)$/.test(dish.name)) return false;
    return true;
  },

  openRandom() {
    this.stopSpin();
    this.setData({ rnd: { show: true, step: 'pick', pool: [], poolName: '', flashName: '', result: null } });
  },

  closeRandom() {
    this.stopSpin();
    this.setData({ 'rnd.show': false });
  },

  pickRandomHall(e) {
    const hallId = Number(e.currentTarget.dataset.id) || 0;
    const d = store.load();
    const hallMap = {};
    d.halls.forEach((h) => { hallMap[h.id] = h; });
    const shops = d.shops.filter((s) => !hallId || s.hallId === hallId);
    const pool = [];
    shops.forEach((s) => {
      const hall = hallMap[s.hallId];
      const multi = hall && Array.isArray(hall.floors) && hall.floors.length >= 2;
      const where = hall
        ? (multi && s.floor ? hall.name + ' ' + s.floor + '楼' : hall.name)
        : '';
      d.dishes.forEach((dish) => {
        if (dish.shopId === s.id && this.isRandomMain(dish)) {
          pool.push({
            dishId: dish.id,
            name: dish.name,
            priceText: dish.price ? format.yuan(dish.price) : '',
            shopId: s.id,
            shopName: s.name,
            where
          });
        }
      });
    });
    if (!pool.length) {
      wx.showToast({ title: '这里还没有能随机到的菜，换个食堂吧', icon: 'none' });
      return;
    }
    const poolName = hallId === 0 ? '全部食堂' : (hallMap[hallId] ? hallMap[hallId].name : '');
    this.setData({ 'rnd.pool': pool, 'rnd.poolName': poolName });
    this.spin();
  },

  spin() {
    this.stopSpin();
    const pool = this.data.rnd.pool;
    if (!pool.length) return;
    this.setData({ 'rnd.step': 'spinning' });
    let n = 0;
    const total = 8;
    const tick = () => {
      n += 1;
      if (n >= total) {
        this._spinTimer = null;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        this.setData({ 'rnd.step': 'result', 'rnd.result': pick });
        return;
      }
      const flash = pool[Math.floor(Math.random() * pool.length)];
      this.setData({ 'rnd.flashName': flash.name });
      this._spinTimer = setTimeout(tick, 90 + n * 25);
    };
    tick();
  },

  spinAgain() { this.spin(); },

  stopSpin() {
    if (this._spinTimer) {
      clearTimeout(this._spinTimer);
      this._spinTimer = null;
    }
  },

  goRandomShop() {
    const r = this.data.rnd.result;
    if (!r) return;
    this.setData({ 'rnd.show': false });
    wx.navigateTo({
      url: '/pages/shop/shop?shopId=' + r.shopId + '&name=' + encodeURIComponent(r.shopName) +
        '&floor=0&dish=' + (r.dishId || 0) + '&hl=1'
    });
  },

  /* ----- 添加店铺功能已移除 ----- */
});
