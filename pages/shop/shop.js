const store = require('../../utils/store');
const sync = require('../../utils/sync');
const imagesUtil = require('../../utils/images');
const format = require('../../utils/format');

Page({
  data: {
    shopId: 0,
    shopName: '',
    shopDescription: '',
    shopImage: '',
    floorText: '',
    category: '全部',
    categories: ['全部'],
    groups: [],
    notice: '',
    showForm: false,
    form: { name: '', category: '', description: '', priceYuan: '', imagePath: '' },
    modal: null
  },

  onShareAppMessage() {
    const name = this.data.shopName || '华农食堂';
    const where = this.data.floorText ? ' ' + this.data.floorText : '';
    return {
      title: name + where + '的菜单 · 华农食堂',
      path: '/pages/shop/shop?shopId=' + this.data.shopId +
        '&name=' + encodeURIComponent(name) + '&floor=' + (this.data.floorId || 0)
    };
  },

  onLoad(query) {
    const shopId = Number(query.shopId) || 0;
    const shopName = decodeURIComponent(query.name || '店铺');
    const floor = Number(query.floor) || 0;
    this.setData({ shopId, shopName, floorId: floor, floorText: floor ? floor + '楼' : '' });
    /* 随机跳转：定位到指定菜品 */
    this._jumpDishId = Number(query.dish) || 0;
    /* 自定义导航：假导航栏需避开状态栏 */
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    this.setData({ statusBarHeight: win.statusBarHeight || 20 });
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
    const shop = d.shops.find((s) => s.id === this.data.shopId);
    const sorted = d.dishes
      .filter((x) => x.shopId === this.data.shopId)
      .sort((a, b) => b.id - a.id);
    const groups = [];
    sorted.forEach((x) => {
      const cat = x.category || '推荐';
      let g = groups.find((y) => y.category === cat);
      if (!g) {
        g = { category: cat, dishes: [] };
        groups.push(g);
      }
      const inCart = d.cart
        .filter((l) => l.dishId === x.id)
        .reduce((s, l) => s + l.quantity, 0);
      const sizes = Array.isArray(x.sizes) && x.sizes.length ? x.sizes : null;
      g.dishes.push({
        id: x.id,
        name: x.name,
        description: x.description || '',
        price: x.price,
        priceText: sizes && sizes.length > 1
          ? sizes.map((s) => format.yuan(s.price)).join(' / ')
          : format.yuan(x.price),
        sizes,
        imageId: x.imageId,
        image: store.localImage('dishes', x.id),
        inCart
      });
    });

    const categories = ['全部'].concat(groups.map((g) => g.category));
    let category = this.data.category;
    if (!categories.includes(category)) category = '全部';
    const visible = category === '全部'
      ? groups
      : groups.filter((g) => g.category === category);

    this.setData({
      shopDescription: shop ? shop.description : '',
      shopImage: shop ? store.localImage('shops', shop.id) : '',
      notice: shop ? (shop.notice || '') : '',
      categories,
      category,
      groups: visible
    });
    if (shop && shop.imageId && !this.data.shopImage) {
      imagesUtil.resolve('shops', shop).then((p) => {
        if (p) this.setData({ shopImage: p });
      });
    }
    visible.forEach((g) => {
      g.dishes.forEach((x, i) => {
        if (!x.image && x.imageId) {
          imagesUtil.resolve('dishes', { id: x.id, imageId: x.imageId }).then((p) => {
            if (p) this.setData({ ['groups[' + visible.indexOf(g) + '].dishes[' + i + '].image']: p });
          });
        }
      });
    });

    /* 随机跳转：滚动到指定菜品并弹出加购弹窗 */
    if (this._jumpDishId) {
      const id = this._jumpDishId;
      this._jumpDishId = 0;
      if (this.findDish(id)) {
        this.setData({ scrollInto: 'dish' + id });
        this.openDish({ currentTarget: { dataset: { id: String(id) } } });
      }
    }
  },

  /* ----- 分类筛选 ----- */

  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/halls/halls' }) }); },

  setCategory(e) {
    const category = e.currentTarget.dataset.category;
    if (category === this.data.category) return;
    this.setData({ category });
    this.refresh();
  },

  /* ----- 加购弹窗 ----- */

  openDish(e) {
    const id = Number(e.currentTarget.dataset.id);
    const dish = this.findDish(id);
    if (!dish) return;
    const sizes = dish.sizes
      ? dish.sizes.map((s) => ({ name: s.name, price: s.price, priceText: format.yuan(s.price) }))
      : null;
    this.setData({
      modal: {
        id, name: dish.name, quantity: 1,
        sizes,
        size: sizes ? sizes[0].name : '',
        price: sizes ? sizes[0].price : dish.price
      }
    });
  },

  findDish(id) {
    let found = null;
    this.data.groups.forEach((g) => {
      g.dishes.forEach((x) => { if (x.id === id) found = x; });
    });
    return found;
  },

  closeModal() { this.setData({ modal: null }); },

  modalMinus() {
    const m = this.data.modal;
    if (m.quantity > 1) this.setData({ 'modal.quantity': m.quantity - 1 });
  },

  modalPlus() {
    this.setData({ 'modal.quantity': this.data.modal.quantity + 1 });
  },

  tapSize(e) {
    const name = e.currentTarget.dataset.size;
    const s = (this.data.modal.sizes || []).find((x) => x.name === name);
    if (!s) return;
    this.setData({ 'modal.size': name, 'modal.price': s.price });
  },

  confirmAdd() {
    const m = this.data.modal;
    if (!m) return;
    sync.markLocalChange();
    store.changeCartQuantity(m.id, '', m.quantity, m.size || '');
    this.setData({ modal: null });
    this.refresh();
    sync.scheduleSync();
    wx.showToast({ title: '已存入想吃清单', icon: 'success' });
  },

  quickAdd(e) {
    const id = Number(e.currentTarget.dataset.id);
    const dish = this.findDish(id);
    // 多规格菜品（如小份/大份）必须先弹窗选规格
    if (dish && dish.sizes && dish.sizes.length) {
      this.openDish(e);
      return;
    }
    sync.markLocalChange();
    store.changeCartQuantity(id, '', 1);
    this.refresh();
    sync.scheduleSync();
    wx.showToast({ title: '已存入想吃清单', icon: 'success' });
  },

  /* ----- 添加菜品 ----- */

  toggleForm() {
    this.setData({
      showForm: !this.data.showForm,
      form: { name: '', category: '', description: '', priceYuan: '', imagePath: '' }
    });
  },

  closeForm() { this.setData({ showForm: false }); },

  onFormInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['form.' + field]: e.detail.value });
  },

  saveDish() {
    const f = this.data.form;
    const name = f.name.trim();
    const priceCents = Math.round(parseFloat(f.priceYuan) * 100);
    if (!name) {
      wx.showToast({ title: '请输入菜品名称', icon: 'none' });
      return;
    }
    if (!isFinite(priceCents) || priceCents <= 0) {
      wx.showToast({ title: '请输入有效价格', icon: 'none' });
      return;
    }
    sync.markLocalChange();
    const id = store.addDish(this.data.shopId, name, f.category.trim(), f.description.trim(), priceCents);
    if (f.imagePath) store.setLocalImage('dishes', id, f.imagePath);
    this.setData({ showForm: false, form: { name: '', category: '', description: '', priceYuan: '', imagePath: '' } });
    this.refresh();
    sync.scheduleSync();
    wx.showToast({ title: '已添加', icon: 'success' });
  }
});
