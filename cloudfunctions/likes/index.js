/**
 * 云函数：likes —— 点赞/点踩（每日一票制，匿名设备 ID）。
 *
 * 集合（需在云开发控制台预先创建）：
 *  - votes       { voter, target, day, value(1/-1), updatedAt }
 *  - vote_counts { target, up, down }
 *
 * action:
 *  - summary  → 全量赞踩计数 { ok, summary: { 's:1': {up,down}, ... } }
 *  - vote     → 批量投票 { ok }，payload: { voter, votes: [{target, value}] }
 *
 * 每日一票制：每人每目标每天一票（day = UTC+8 日期）。
 *   - 当天内改票/取消按旧值算增量，不重复计数；
 *   - 跨天后旧票查不到（day 不同），再点即净增 1，赞踩总数持续累积。
 * 与 Cloudflare Worker 版逻辑对等，价值规则一致（target: s:店铺 / d:菜品 / a:作者）。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const VOTES = 'votes';
const COUNTS = 'vote_counts';
const TARGET_RE = /^(s|d|a):[0-9a-zA-Z_-]{1,64}$/;
const VOTER_RE = /^v[0-9a-f]{24}$/;
const MAX_ITEMS = 50;
const PAGE = 1000; // 云函数端单次查询上限

function fail(error) { return { ok: false, error }; }

/** 当前日期（UTC+8），格式 YYYY-MM-DD */
function today() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

async function summary() {
  const out = {};
  let skip = 0;
  for (;;) {
    const res = await db.collection(COUNTS).skip(skip).limit(PAGE).get();
    for (const doc of res.data) out[doc.target] = { up: doc.up || 0, down: doc.down || 0 };
    if (res.data.length < PAGE) break;
    skip += PAGE;
  }
  return { ok: true, summary: out };
}

async function vote(event) {
  const voter = typeof event.voter === 'string' ? event.voter : '';
  const rawVotes = Array.isArray(event.votes) ? event.votes : [];
  if (!VOTER_RE.test(voter)) return fail('投票者标识无效');
  if (!rawVotes.length || rawVotes.length > MAX_ITEMS) return fail('投票内容无效');

  /* 校验 + 同请求内同一目标只保留最后一票 */
  const map = new Map();
  for (const item of rawVotes) {
    if (!item || typeof item !== 'object') return fail('投票内容无效');
    const { target, value } = item;
    if (typeof target !== 'string' || !TARGET_RE.test(target)) return fail('投票内容无效');
    if (value !== 1 && value !== 0 && value !== -1) return fail('投票内容无效');
    map.set(target, value);
  }

  const now = Date.now();
  const day = today();
  for (const [target, value] of map) {
    /* 读当天旧票（跨天则查不到，prev 视为 0） */
    const old = await db.collection(VOTES).where({ voter, target, day }).limit(1).get();
    const prev = old.data.length ? old.data[0].value : 0;
    const dUp = (value === 1 ? 1 : 0) - (prev === 1 ? 1 : 0);
    const dDown = (value === -1 ? 1 : 0) - (prev === -1 ? 1 : 0);

    /* 写新票（0 = 取消，删记录） */
    if (value === 0) {
      if (old.data.length) {
        await db.collection(VOTES).doc(old.data[0]._id).remove();
      }
    } else if (old.data.length) {
      await db.collection(VOTES).doc(old.data[0]._id).update({ data: { value, updatedAt: now } });
    } else {
      await db.collection(VOTES).add({ data: { voter, target, day, value, updatedAt: now } });
    }

    /* 聚合计数原子增量 */
    if (dUp || dDown) {
      const inc = {};
      if (dUp) inc.up = _.inc(dUp);
      if (dDown) inc.down = _.inc(dDown);
      const cnt = await db.collection(COUNTS).where({ target }).limit(1).get();
      if (cnt.data.length) {
        await db.collection(COUNTS).doc(cnt.data[0]._id).update({ data: inc });
      } else {
        await db.collection(COUNTS).add({ data: { target, up: dUp > 0 ? 1 : 0, down: dDown > 0 ? 1 : 0 } });
      }
    }
  }
  return { ok: true };
}

exports.main = async (event) => {
  try {
    if (event.action === 'summary') return await summary();
    if (event.action === 'vote') return await vote(event);
    return fail('未知操作');
  } catch (e) {
    console.error('likes error', e);
    return fail('服务异常，请稍后再试');
  }
};
