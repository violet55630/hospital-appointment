'use strict';
/**
 * 口令加密工具。
 * 采用 PBKDF2-HMAC-SHA256 + 随机盐，满足 NFR“用户口令加密存储”的底线要求：
 *  - 数据库中不保存明文口令；
 *  - 相同口令因盐不同而得到不同摘要，无法通过彩虹表批量还原；
 *  - 迭代次数可在配置文件调整，用于对抗逐年增强的算力。
 */
const crypto = require('node:crypto');
const config = require('../config');

const KEY_LEN = 64;
const DIGEST = 'sha256';
const PREFIX = 'pbkdf2';

/**
 * 生成口令摘要，格式：pbkdf2$迭代次数$盐$摘要
 * @param {string} plain 明文口令
 * @returns {string} 可安全入库的摘要串
 */
function hashPassword(plain) {
  if (typeof plain !== 'string' || plain.length < 6) {
    throw new Error('口令长度不得少于 6 位');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .pbkdf2Sync(plain, salt, config.pbkdf2Iterations, KEY_LEN, DIGEST)
    .toString('hex');
  return [PREFIX, config.pbkdf2Iterations, salt, derived].join('$');
}

/**
 * 校验明文口令是否与摘要匹配。
 * 使用 timingSafeEqual 做定长比较，避免通过响应时间侧信道猜测口令。
 * @param {string} plain 明文口令
 * @param {string} stored 数据库中的摘要串
 * @returns {boolean}
 */
function verifyPassword(plain, stored) {
  if (typeof plain !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PREFIX) return false;
  const iterations = Number(parts[1]);
  const salt = parts[2];
  const expected = Buffer.from(parts[3], 'hex');
  if (!Number.isInteger(iterations) || iterations <= 0 || expected.length !== KEY_LEN) {
    return false;
  }
  const actual = crypto.pbkdf2Sync(plain, salt, iterations, KEY_LEN, DIGEST);
  return crypto.timingSafeEqual(actual, expected);
}

module.exports = { hashPassword, verifyPassword };
