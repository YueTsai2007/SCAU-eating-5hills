/**
 * 搜索长列表分段窗口：超过阈值后按块渲染，离屏块收成固定高度占位。
 */
const CHUNK_SIZE = 40;
const WINDOW_THRESHOLD = 120;
const ROW_RPX = 168;

function shouldWindow(count) {
  return (Number(count) || 0) > WINDOW_THRESHOLD;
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
      heightRpx: slice.length * ROW_RPX,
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
  shouldWindow,
  chunkList,
  applyVisibility,
  flattenVisible
};
