/**
 * 轻量交互反馈：触感与弹层离场。
 * 只使用微信小程序 API，失败时静默忽略。
 */
const EXIT_MS = 200;

function hapticLight() {
  try { wx.vibrateShort({ type: 'light' }); } catch (_) { /* 设备或不支持时忽略 */ }
}

function hapticMedium() {
  try { wx.vibrateShort({ type: 'medium' }); } catch (_) {
    try { wx.vibrateShort({ type: 'light' }); } catch (e) { /* 设备或不支持时忽略 */ }
  }
}

function readPath(obj, path) {
  if (!path || path.indexOf('.') < 0) return obj ? obj[path] : undefined;
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length; i++) {
    if (cur == null) return undefined;
    cur = cur[parts[i]];
  }
  return cur;
}

function clearTimer(page, key) {
  if (page[key]) {
    clearTimeout(page[key]);
    page[key] = null;
  }
}

/** 先打上 leaving，再在离场动画结束后真正卸掉节点。 */
function playExit(page, leavingKey, timerKey, finish) {
  if (readPath(page.data, leavingKey)) return;
  const patch = {};
  patch[leavingKey] = true;
  page.setData(patch);
  clearTimer(page, timerKey);
  page[timerKey] = setTimeout(() => {
    page[timerKey] = null;
    finish();
  }, EXIT_MS);
}

module.exports = { hapticLight, hapticMedium, playExit, clearTimer, EXIT_MS };
