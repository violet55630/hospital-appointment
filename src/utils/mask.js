'use strict';
/**
 * 脱敏工具：列表类接口返回手机号、身份证号时按隐私保护要求做掩码处理
 * （NFR-06 安全性：避免医务人员在非必要场景看到患者完整敏感信息）。
 */

/** 138****8000 */
function maskPhone(phone) {
  const s = String(phone || '');
  if (s.length !== 11) return s;
  return `${s.slice(0, 3)}****${s.slice(7)}`;
}

/** 3301**********1234 */
function maskIdCard(idCard) {
  const s = String(idCard || '');
  if (s.length < 8) return s;
  return `${s.slice(0, 4)}${'*'.repeat(Math.max(0, s.length - 8))}${s.slice(-4)}`;
}

module.exports = { maskPhone, maskIdCard };
