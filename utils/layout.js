/**
 * 窗口断点、胶囊避让、玻璃降级与趋势标签疏化。
 * 不依赖页面实例；微信 API 缺失时回落到安全默认值，便于脚本校验。
 */
const CLOUD_TIMEOUT_MS = 4500;
const EDGE_GUARD_PX = 24;

const DEFAULT_WINDOW = {
  windowWidth: 375,
  windowHeight: 667,
  screenHeight: 667,
  statusBarHeight: 20,
  pixelRatio: 2,
  safeArea: { top: 20, bottom: 667, left: 0, right: 375 }
};

function wxApi() {
  return typeof wx !== 'undefined' ? wx : null;
}

function getWindowInfo() {
  const api = wxApi();
  try {
    if (api && typeof api.getWindowInfo === 'function') {
      const info = api.getWindowInfo();
      if (info && info.windowWidth) return info;
    }
  } catch (e) { /* 低版本回落 */ }
  try {
    if (api && typeof api.getSystemInfoSync === 'function') {
      const info = api.getSystemInfoSync();
      if (info && info.windowWidth) return info;
    }
  } catch (e2) { /* 继续用默认值 */ }
  return Object.assign({}, DEFAULT_WINDOW);
}

function defaultMenuButton(win) {
  const width = (win && win.windowWidth) || DEFAULT_WINDOW.windowWidth;
  const status = (win && win.statusBarHeight) || DEFAULT_WINDOW.statusBarHeight;
  return {
    width: 87,
    height: 32,
    top: status + 6,
    bottom: status + 38,
    left: width - 97,
    right: width - 10
  };
}

function getMenuButton(win) {
  const api = wxApi();
  try {
    if (api && typeof api.getMenuButtonBoundingClientRect === 'function') {
      const rect = api.getMenuButtonBoundingClientRect();
      if (rect && rect.width && rect.height && rect.left) return rect;
    }
  } catch (e) { /* 使用默认胶囊 */ }
  return defaultMenuButton(win || getWindowInfo());
}

function breakpointOf(width) {
  const w = Number(width) || DEFAULT_WINDOW.windowWidth;
  if (w <= 360) return 'compact';
  if (w <= 599) return 'phone';
  if (w <= 899) return 'foldable';
  return 'tablet';
}

function getNavMetrics() {
  const win = getWindowInfo();
  const menu = getMenuButton(win);
  const windowWidth = win.windowWidth || DEFAULT_WINDOW.windowWidth;
  const windowHeight = win.windowHeight || DEFAULT_WINDOW.windowHeight;
  const statusBarHeight = win.statusBarHeight || DEFAULT_WINDOW.statusBarHeight;
  const gap = Math.max(4, (menu.top || statusBarHeight) - statusBarHeight);
  const navBarHeight = gap * 2 + (menu.height || 32);
  const capsuleRightPad = Math.max(12, windowWidth - (menu.left || (windowWidth - 97)) + 8);
  const screenHeight = win.screenHeight || windowHeight;
  const safeBottom = win.safeArea && win.safeArea.bottom != null
    ? Math.max(0, screenHeight - win.safeArea.bottom)
    : 0;
  return {
    windowWidth,
    windowHeight,
    statusBarHeight,
    navBarHeight,
    headerHeight: statusBarHeight + navBarHeight,
    menuButton: menu,
    capsuleRightPad,
    searchRowTop: menu.top || (statusBarHeight + 6),
    searchRowHeight: menu.height || 32,
    breakpoint: breakpointOf(windowWidth),
    safeAreaBottom: safeBottom,
    wide: windowWidth >= 600,
    shopSplit: windowWidth >= 720,
    cartSplit: windowWidth >= 720,
    statsBento: windowWidth >= 680,
    searchGrid: windowWidth >= 640
  };
}

function shouldDowngradeGlass(info) {
  const level = info && info.benchmarkLevel;
  return typeof level === 'number' && level > 0 && level < 20;
}

function detectGlassDowngrade(done) {
  const cb = typeof done === 'function' ? done : function () {};
  const api = wxApi();
  if (!api || typeof api.getDeviceBenchmarkInfo !== 'function') {
    cb(false, { benchmarkLevel: -1 });
    return;
  }
  try {
    api.getDeviceBenchmarkInfo({
      success(res) {
        cb(shouldDowngradeGlass(res), res || {});
      },
      fail() {
        cb(false, { benchmarkLevel: -1 });
      }
    });
  } catch (e) {
    cb(false, { benchmarkLevel: -1 });
  }
}

function onWindowResize(handler) {
  const api = wxApi();
  if (!api || typeof api.onWindowResize !== 'function' || typeof handler !== 'function') {
    return function () {};
  }
  api.onWindowResize(handler);
  return function () {
    if (typeof api.offWindowResize === 'function') api.offWindowResize(handler);
  };
}

function pageLayoutData(extra) {
  const metrics = getNavMetrics();
  let noGlass = false;
  try {
    const app = typeof getApp === 'function' ? getApp() : null;
    noGlass = !!(app && app.globalData && app.globalData.noGlass);
  } catch (e) { /* 非页面栈 */ }
  return Object.assign({
    layoutBp: metrics.breakpoint,
    layoutWide: metrics.wide,
    shopSplit: metrics.shopSplit,
    cartSplit: metrics.cartSplit,
    statsBento: metrics.statsBento,
    searchGrid: metrics.searchGrid,
    windowWidth: metrics.windowWidth,
    statusBarHeight: metrics.statusBarHeight,
    navBarHeight: metrics.navBarHeight,
    headerHeight: metrics.headerHeight,
    navPadRight: metrics.capsuleRightPad,
    noGlass: noGlass
  }, extra || {});
}

function bindPage(page, apply) {
  if (!page) return function () {};
  const sync = function () {
    const data = pageLayoutData();
    if (typeof apply === 'function') apply(data);
    else if (page.setData) page.setData(data);
  };
  sync();
  const off = onWindowResize(sync);
  page._layoutOff = off;
  return off;
}

function unbindPage(page) {
  if (page && typeof page._layoutOff === 'function') {
    page._layoutOff();
    page._layoutOff = null;
  }
}

function todayKey(now) {
  const d = now || new Date();
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/**
 * 月视图 28–31 根柱时疏化数值标签，避免互相重叠。
 * 始终保留峰值、今天/最近有数据的柱、首尾、等距高亮，以及当前点中的柱。
 */
function thinTrendLabels(bars, opts) {
  const list = Array.isArray(bars) ? bars : [];
  const options = opts || {};
  const dense = list.length >= 20;
  const activeKey = options.activeKey || '';
  const today = options.todayKey || '';
  let latestIdx = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && (list[i].spendCents || list[i].valueText)) {
      latestIdx = i;
      break;
    }
  }
  if (latestIdx < 0) latestIdx = list.length - 1;
  const step = list.length >= 28 ? 5 : 4;
  return list.map((bar, i) => {
    const item = bar || {};
    const show = !dense
      || !!item.peak
      || (today && item.key === today)
      || (activeKey && item.key === activeKey)
      || i === latestIdx
      || i === 0
      || i === list.length - 1
      || (i % step === 0);
    return Object.assign({}, item, {
      showValue: !!(show && item.valueText),
      active: !!(activeKey && item.key === activeKey)
    });
  });
}

function isEdgeBackGesture(x, windowWidth, edge) {
  const w = Number(windowWidth) || DEFAULT_WINDOW.windowWidth;
  const guard = edge == null ? EDGE_GUARD_PX : Number(edge);
  const px = Number(x) || 0;
  return px <= guard || px >= (w - guard);
}

function withTimeout(promise, ms, message) {
  const timeout = ms || CLOUD_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject({ errMsg: message || '网络超时，请稍后再试' });
    }, timeout);
    Promise.resolve(promise).then((value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    }, (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

module.exports = {
  CLOUD_TIMEOUT_MS,
  EDGE_GUARD_PX,
  DEFAULT_WINDOW,
  getWindowInfo,
  getMenuButton,
  breakpointOf,
  getNavMetrics,
  shouldDowngradeGlass,
  detectGlassDowngrade,
  onWindowResize,
  pageLayoutData,
  bindPage,
  unbindPage,
  todayKey,
  thinTrendLabels,
  isEdgeBackGesture,
  withTimeout
};
