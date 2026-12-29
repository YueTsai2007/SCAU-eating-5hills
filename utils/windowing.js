/**
 * 搜索长列表分段窗口：超过阈值后按块渲染，离屏块收成固定高度占位。
 */
/* 能被 2 和 3 整除，宽屏多列时每段末行不留空格 */
const CHUNK_SIZE = 42;
const WINDOW_THRESHOLD = 120;
const ROW_RPX = 168;
const WIDE_ROW_PX = 82;

function shouldWindow(count) {
  return (Number(count) || 0) > WINDOW_THRESHOLD;
}

/** 收起段的占位高度，要与该宽度下的实际列数和行高一致，否则滚动会跳。断点同 search.wxss。 */
function placeholderHeight(count, windowWidth) {
  const width = Number(windowWidth) || 375;
  const n = Number(count) || 0;
  if (width < 600) return n * ROW_RPX + 'rpx';
  const cols = width >= 960 ? 3 : (width >= 640 ? 2 : 1);
  return Math.ceil(n / cols) * WIDE_ROW_PX + 'px';
}

function chunkList(list, size) {
  const items = Array.isArray(list) ? list : [];
  const n = size > 0 ? size : CHUNK_SIZE;
  const chunks = [];
  for (let i = 0; i < items.length; i += n) {
    const slice = items.slice(i, i + n);
    chunks.push({
      key: 'chunk-' + chunks.length,
      index: chunks.length,
      start: i,
      items: slice,
      count: slice.length,
      visible: chunks.length < 3
    });
  }
  return chunks;
}

function applyVisibility(chunks, visibleIndexes) {
  const list = Array.isArray(chunks) ? chunks : [];
  const vis = {};
  (visibleIndexes || []).forEach((i) => {
    const n = Number(i);
    if (!isFinite(n)) return;
    vis[n] = true;
    vis[n - 1] = true;
    vis[n + 1] = true;
  });
  const hasVis = Object.keys(vis).length > 0;
  return list.map((chunk, i) => {
    const visible = hasVis ? !!vis[i] : i < 3;
    return Object.assign({}, chunk, { visible: visible });
  });
}

function flattenVisible(chunks) {
  const out = [];
  (chunks || []).forEach((chunk) => {
    if (chunk && chunk.visible) {
      (chunk.items || []).forEach((item) => out.push(item));
    }
  });
  return out;
}

module.exports = {
  CHUNK_SIZE,
  WINDOW_THRESHOLD,
  ROW_RPX,
  placeholderHeight,
  shouldWindow,
  chunkList,
  applyVisibility,
  flattenVisible
};
