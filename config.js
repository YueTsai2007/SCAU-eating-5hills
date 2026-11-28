/**
 * 全局配置。
 *
 * CLOUD_ENV：微信云开发环境 ID（开通云开发后在「云开发控制台 → 设置」里复制）。
 *  - 点赞/点踩走云函数（likes），云函数不需要配 request 合法域名，真机直接可用。
 *  - 留空 = 使用默认环境。
 * API_BASE：Cloudflare Worker 地址（备用通道）。
 *  - 2026-11-28 已部署：https://huanongcanteen-api.huanongcanteen.workers.dev
 *  - ⚠️ workers.dev 在国内被 DNS 污染/SNI 阻断，真机不可达；仅开发者工具挂代理可测。
 *  - R2 图片桶暂未开通；如需图片上传可用云开发的云存储替代，无需域名。
 * SITE_GATE_TOKEN：仅旧 Sites 访客门禁需要；留空。
 */
module.exports = {
  CLOUD_ENV: 'cloud1-d6gso45dq416abc1a',
  API_BASE: 'https://huanongcanteen-api.huanongcanteen.workers.dev',
  SITE_GATE_TOKEN: '',
  VERSION: '1.0.0'
};
