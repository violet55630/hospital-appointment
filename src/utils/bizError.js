'use strict';
/**
 * 业务异常。
 * 与程序缺陷（Error）区分开：BizError 表示"可预期的业务规则不满足"，
 * 由统一异常处理中间件转换为 { code, message } 响应，不产生堆栈噪音。
 */
class BizError extends Error {
  /**
   * @param {string} code 业务错误码（前端据此做差异化提示）
   * @param {string} message 面向用户的中文提示
   * @param {number} [status] HTTP 状态码
   */
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'BizError';
    this.code = code;
    this.status = status;
  }
}

/** 断言工具：条件为假时抛出业务异常 */
function assert(condition, code, message, status) {
  if (!condition) throw new BizError(code, message, status);
}

module.exports = { BizError, assert };
