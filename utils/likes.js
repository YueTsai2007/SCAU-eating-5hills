/**
 * 点赞/点踩（一票制，匿名设备 ID）—— 微信云开发版。
 *
 * 后端：云函数 cloudfunctions/likes（不需要 request 合法域名，真机直接可用）。
 *
 * 省额度设计：
 *  - 汇总数据（全部店铺+菜品的赞踩计数）本地缓存 24 小时，每天每台设备只拉 1 次
 *  - 投票本地即时生效（变色 +1），进待上报队列
 *  - 队列 30 秒去抖一次性批量上报，同一目标反复点只报最终状态（一票制）
 *  - 上报失败保留队列，下次触发时重试
 */
const config = require('../config');

const SUMMARY_KEY = 'hc_likes_summary';   // { fetchedAt, data: { 's:87': {up,down}, ... } }
const MY_VOTES_KEY = 'hc_my_votes';       // { 'd:833': 1 | -1 }
const VOTER_KEY = 'hc_voter_id';
const SUMMARY_TTL = 24 * 60 * 60 * 1000;
const FLUSH_DELAY = 30 * 1000;
const MAX_PENDING = 200;

let _cloudInited = false;
let _myVotes = null;      // 内存缓存
let _summary = null;      // 内存缓存 { fetchedAt, data }
let _pending = null;      // 待上报 map target -> value
let _flushTimer = null;
let _fetching = null;     // 进行中的 summary 拉取 Promise

/* ---------- 云调用 ---------- */

function callCloud(data) {
  if (!_cloudInited && wx.cloud) {
    const opt = {};
    if (config.CLOUD_ENV) opt.env = config.CLOUD_ENV;
    wx.cloud.init(opt);
    _cloudInited = true;
  }
  if (!wx.cloud) return Promise.reject({ errMsg: '基础库过低，不支持云开发' });
  return wx.cloud.callFunction({ name: 'likes', data }).then((res) => {
    const r = res && res.result;
    if (!r || !r.ok) throw { errMsg: (r && r.error) || '云函数返回异常' };
    return r;
  });
}

/* ---------- 本地存储 ---------- */

function voterId() {
  let id = wx.getStorageSync(VOTER_KEY);
  if (!id || typeof id !== 'string' || id.length < 8) {
    const bytes = [];
    for (let i = 0; i < 24; i++) bytes.push(Math.floor(Math.random() * 16).toString(16));
    id = 'v' + bytes.join('');
    try { wx.setStorageSync(VOTER_KEY, id); } catch (e) { /* ignore */ }
  }
  return id;
}

function myVotes() {
  if (_myVotes) return _myVotes;
  _myVotes = wx.getStorageSync(MY_VOTES_KEY) || {};
  return _myVotes;
}

function saveMyVotes() {
  try { wx.setStorageSync(MY_VOTES_KEY, _myVotes || {}); } catch (e) { /* ignore */ }
}

/* ---------- 汇总（每日一次） ---------- */

function cachedSummary() {
  if (_summary) return _summary;
  _summary = wx.getStorageSync(SUMMARY_KEY) || null;
  return _summary;
}

function mergeMine(data) {
  const mine = myVotes();
  const out = {};
  Object.keys(data).forEach((k) => { out[k] = { up: data[k].up || 0, down: data[k].down || 0 }; });
  Object.keys(mine).forEach((k) => {
    const v = mine[k];
    if (!out[k]) out[k] = { up: 0, down: 0 };
    if (v === 1) out[k].up += 1;
    if (v === -1) out[k].down += 1;
  });
  return out;
}

/**
 * 获取汇总。24 小时内直接用缓存；过期则拉取并与本地已投状态合并。
 * 返回 Promise<{ up, down, my }>（my: 0/1/-1）。
 */
function get(target) {
  const mine = myVotes()[target] || 0;
  const cached = cachedSummary();
  const fresh = cached && Date.now() - cached.fetchedAt < SUMMARY_TTL;
  if (fresh || _fetching) {
    const data = _fetching ? (cached ? cached.data : {}) : cached.data;
    const agg = (data && data[target]) || { up: 0, down: 0 };
    return Promise.resolve({ up: agg.up, down: agg.down, my: mine });
  }
  _fetching = requestSummary().then((data) => {
    _summary = { fetchedAt: Date.now(), data };
    try { wx.setStorageSync(SUMMARY_KEY, _summary); } catch (e) { /* ignore */ }
    const agg = data[target] || { up: 0, down: 0 };
    return { up: agg.up, down: agg.down, my: myVotes()[target] || 0 };
  }).catch(() => {
    _fetching = null;
    const agg = (cached && cached.data && cached.data[target]) || { up: 0, down: 0 };
    return { up: agg.up, down: agg.down, my: mine };
  });
  return _fetching;
}

function requestSummary() {
  return callCloud({ action: 'summary' }).then((r) => r.summary || {});
}

/* ---------- 投票（本地即时 + 批量上报） ---------- */

/**
 * 投票：value = 1 赞 / -1 踩 / 0 取消。
 * 本地立即更新计数并返回最新 { up, down, my }；30 秒后批量上报。
 */
function vote(target, value) {
  const votes = myVotes();
  const old = votes[target] || 0;
  const summary = cachedSummary();
  const agg = summary && summary.data && summary.data[target]
    ? { up: summary.data[target].up || 0, down: summary.data[target].down || 0 }
    : { up: 0, down: 0 };
  /* 本地聚合里先去掉自己旧状态的那票，再按新状态加回（已合并进缓存的情况） */
  const hadUp = summary && summary.fetchedAt && Date.now() - summary.fetchedAt < SUMMARY_TTL;
  if (hadUp) {
    if (old === 1) agg.up = Math.max(0, agg.up - 1);
    if (old === -1) agg.down = Math.max(0, agg.down - 1);
  }
  if (value === 1) agg.up += 1;
  if (value === -1) agg.down += 1;

  if (value === 0) delete votes[target]; else votes[target] = value;
  saveMyVotes();
  if (hadUp && summary) {
    summary.data[target] = agg;
    try { wx.setStorageSync(SUMMARY_KEY, summary); } catch (e) { /* ignore */ }
  }

  /* 入队（最终状态覆盖旧状态），安排上报 */
  if (!_pending) _pending = {};
  _pending[target] = value;
  if (_pending && Object.keys(_pending).length > MAX_PENDING) {
    flush();
  } else {
    if (_flushTimer) clearTimeout(_flushTimer);
    _flushTimer = setTimeout(flush, FLUSH_DELAY);
  }
  return { up: agg.up, down: agg.down, my: value };
}

function flush() {
  if (_flushTimer) { clearTimeout(_flushTimer); _flushTimer = null; }
  if (!_pending || !Object.keys(_pending).length) return;
  const payload = Object.keys(_pending).map((target) => ({ target, value: _pending[target] }));
  const batch = _pending;
  _pending = null;
  callCloud({ action: 'vote', voter: voterId(), votes: payload }).catch(() => {
    retryLater(batch);
  });
}

function retryLater(batch) {
  /* 失败回滚进队列，下次 vote 或 flushNow 重试 */
  if (!_pending) _pending = {};
  Object.keys(batch).forEach((k) => { _pending[k] = batch[k]; });
}

/** 退出页面等场景立即上报 */
function flushNow() { flush(); }

module.exports = { get, vote, flushNow, voterId };
