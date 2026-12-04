'use strict';
/**
 * 轻量 JWT（HS256）实现。
 * 只依赖 Node 内置 crypto，不引入额外第三方库；用于无状态登录凭证：
 * 服务端不保存会话，令牌自身携带用户标识、角色与过期时间。
 */
const crypto = require('node:crypto');
const config = require('../config');
const { BizError } = require('./bizError');

const HEADER = { alg: 'HS256', typ: 'JWT' };

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signHmac(data) {
  return crypto.createHmac('sha256', config.tokenSecret).update(data).digest('base64url');
}

/**
 * 签发令牌
 * @param {object} payload 载荷（uid、role、username）
 * @param {number} [ttlSeconds] 有效期，默认取配置
 * @returns {string} JWT 字符串
 */
function signToken(payload, ttlSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const body = {
    ...payload,
    iat: now,
    exp: now + (ttlSeconds || config.tokenTtlSeconds),
  };
  const head = b64url(JSON.stringify(HEADER));
  const data = b64url(JSON.stringify(body));
  const signature = signHmac(`${head}.${data}`);
  return `${head}.${data}.${signature}`;
}

/**
 * 校验令牌并返回载荷；签名错误/格式错误/已过期均抛出统一业务异常。
 * @param {string} token
 * @returns {{uid:number, role:string, username:string, iat:number, exp:number}}
 */
function verifyToken(token) {
  if (typeof token !== 'string' || token.split('.').length !== 3) {
    throw new BizError('TOKEN_INVALID', '登录状态无效，请重新登录', 401);
  }
  const [head, data, signature] = token.split('.');
  const expected = signHmac(`${head}.${data}`);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new BizError('TOKEN_INVALID', '登录状态无效，请重新登录', 401);
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch {
    throw new BizError('TOKEN_INVALID', '登录状态无效，请重新登录', 401);
  }
  if (!payload || typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) {
    throw new BizError('TOKEN_EXPIRED', '登录已过期，请重新登录', 401);
  }
  return payload;
}

module.exports = { signToken, verifyToken };
