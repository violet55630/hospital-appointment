'use strict';
/**
 * 全局配置。
 * 所有可外部覆盖的参数都支持环境变量，便于部署（见第 6 章“部署与运维说明”）。
 */
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

module.exports = {
  /** 项目根目录 */
  root: ROOT,
  /** 前端静态资源目录 */
  publicDir: path.join(ROOT, 'public'),
  /** HTTP 监听端口 */
  port: Number(process.env.PORT || 3000),
  /** SQLite 数据库文件路径（测试时通过 DB_FILE 指向临时文件） */
  dbFile: process.env.DB_FILE || path.join(ROOT, 'data', 'hospital.db'),
  /** 令牌签名密钥（生产环境务必通过环境变量注入） */
  tokenSecret: process.env.TOKEN_SECRET || 'hospital-appointment-system-2025-dev-secret',
  /** 令牌有效期（秒），默认 12 小时 */
  tokenTtlSeconds: Number(process.env.TOKEN_TTL || 12 * 60 * 60),
  /** 口令 PBKDF2 迭代次数，用于降低离线暴力破解速度 */
  pbkdf2Iterations: Number(process.env.PBKDF2_ITERATIONS || 120000),
  /** 运行环境标识 */
  env: process.env.NODE_ENV || 'development',
  /** 是否输出访问日志 */
  accessLog: process.env.ACCESS_LOG !== '0',
};
