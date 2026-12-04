'use strict';
/**
 * 全局异常处理与 404 处理。
 * 原则：业务异常（BizError）返回可读的中文提示与稳定错误码；
 *       未知异常统一脱敏为"服务器错误"，堆栈只写服务端日志，避免泄露内部实现。
 */
const { BizError } = require('../utils/bizError');
const { fail } = require('../utils/response');
const config = require('../config');

/** 数据库约束错误映射，避免把 SQL 细节返回给前端 */
function mapSqliteError(err) {
  const message = String(err && err.message ? err.message : '');
  if (message.includes('UNIQUE constraint failed')) {
    return new BizError('DUPLICATE_RECORD', '数据已存在，请勿重复提交', 409);
  }
  if (message.includes('FOREIGN KEY constraint failed')) {
    return new BizError('REFERENCE_ERROR', '存在关联数据，操作被拒绝', 409);
  }
  if (message.includes('CHECK constraint failed')) {
    return new BizError('DATA_INVALID', '数据取值不合法', 400);
  }
  return null;
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof BizError) {
    return fail(res, err.code, err.message, err.status);
  }
  if (err && err.type === 'entity.parse.failed') {
    return fail(res, 'INVALID_JSON', '请求体不是合法的 JSON', 400);
  }
  if (err && err.type === 'entity.too.large') {
    return fail(res, 'PAYLOAD_TOO_LARGE', '请求体过大', 413);
  }
  const mapped = mapSqliteError(err);
  if (mapped) return fail(res, mapped.code, mapped.message, mapped.status);

  // 未知异常：记录完整堆栈，返回脱敏信息
  if (config.accessLog) {
    console.error(`[error] ${req.method} ${req.originalUrl}\n`, err && err.stack ? err.stack : err);
  }
  return fail(res, 'INTERNAL_ERROR', '服务器处理请求时发生错误，请稍后重试', 500);
}

/** 未匹配到路由 */
function notFoundHandler(req, res) {
  return fail(res, 'NOT_FOUND', `接口不存在：${req.method} ${req.originalUrl}`, 404);
}

module.exports = { errorHandler, notFoundHandler };
