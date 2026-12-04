'use strict';
/**
 * 统一响应封装。
 * 成功：{ code: 0, message: 'ok', data: ... }
 * 失败：{ code: '业务错误码', message: '中文提示' }
 * 前端 api.js 只需判断 code === 0，即可与后端契约保持一致。
 */
function ok(res, data, message = 'ok') {
  res.json({ code: 0, message, data });
}

function fail(res, code, message, status = 400) {
  res.status(status).json({ code, message });
}

/** 分页结果封装 */
function page(list, total, pageNo, pageSize) {
  return { list, total, pageNo, pageSize };
}

module.exports = { ok, fail, page };
