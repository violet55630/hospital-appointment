'use strict';
/**
 * 认证与授权中间件。
 * 采用"无状态 JWT + 每次请求回查用户状态"的方式：
 * 令牌本身不可撤销，但账号被停用后下一次请求即被拦截（status != ACTIVE）。
 */
const db = require('../db');
const { verifyToken } = require('../utils/jwt');
const { BizError } = require('../utils/bizError');

/**
 * 解析 Authorization: Bearer <token>，校验通过后挂载 req.user / req.doctor
 */
function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return next(new BizError('UNAUTHORIZED', '请先登录', 401));
  }
  let payload;
  try {
    payload = verifyToken(token);
  } catch (err) {
    return next(err);
  }
  const user = db.get('SELECT * FROM users WHERE id = ?', payload.uid);
  if (!user) return next(new BizError('UNAUTHORIZED', '账号不存在，请重新登录', 401));
  if (user.status !== 'ACTIVE') return next(new BizError('ACCOUNT_DISABLED', '账号已被停用，请联系管理员', 403));

  req.user = {
    id: user.id,
    username: user.username,
    role: user.role,
    realName: user.real_name,
  };
  if (user.role === 'DOCTOR') {
    const doctor = db.get(
      `SELECT d.*, dept.name AS department_name FROM doctors d
       JOIN departments dept ON dept.id = d.department_id WHERE d.user_id = ?`,
      user.id,
    );
    if (!doctor) return next(new BizError('DOCTOR_PROFILE_MISSING', '医生档案不存在，请联系管理员', 403));
    req.user.doctorId = doctor.id;
    req.user.departmentId = doctor.department_id;
    req.user.departmentName = doctor.department_name;
  }
  return next();
}

/**
 * 角色校验中间件工厂
 * @param {...string} roles 允许访问的角色
 */
function requireRole(...roles) {
  return function roleGuard(req, res, next) {
    if (!req.user) return next(new BizError('UNAUTHORIZED', '请先登录', 401));
    if (!roles.includes(req.user.role)) {
      return next(new BizError('FORBIDDEN', '当前角色无权执行该操作', 403));
    }
    return next();
  };
}

/** 医生档案必填校验：医生端接口统一使用 */
function requireDoctor(req, res, next) {
  if (!req.user || req.user.role !== 'DOCTOR' || !req.user.doctorId) {
    return next(new BizError('FORBIDDEN', '仅医生可访问该功能', 403));
  }
  return next();
}

module.exports = { authenticate, requireRole, requireDoctor };
