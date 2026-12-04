'use strict';
/**
 * 认证与账户服务（对应 FR-01 注册登录、FR-11 个人中心）。
 * 覆盖：患者自助注册、三类角色统一登录、令牌签发、资料修改、口令修改。
 */
const db = require('../db');
const { hashPassword, verifyPassword } = require('../utils/password');
const { signToken } = require('../utils/jwt');
const { BizError, assert } = require('../utils/bizError');
const audit = require('./auditService');
const { maskPhone, maskIdCard } = require('../utils/mask');

const ROLE_LABEL = { PATIENT: '患者', DOCTOR: '医生', ADMIN: '管理员' };

/** 用户名规则：字母开头，4~20 位字母数字下划线 */
const USERNAME_RE = /^[a-zA-Z][a-zA-Z0-9_]{3,19}$/;

/**
 * 用户行 -> 对外视图。严格剔除 password_hash，避免口令摘要泄露到前端。
 * @param {object} row users 表行（可携带 doctor_* 联查字段）
 * @param {{withDoctor?:boolean, mask?:boolean}} options
 */
function toPublicUser(row, options = {}) {
  if (!row) return null;
  const user = {
    id: row.id,
    username: row.username,
    role: row.role,
    roleLabel: ROLE_LABEL[row.role] || row.role,
    realName: row.real_name,
    gender: row.gender || '',
    birthDate: row.birth_date || '',
    phone: options.mask ? maskPhone(row.phone) : row.phone || '',
    idCard: options.mask ? maskIdCard(row.id_card) : row.id_card || '',
    avatarColor: row.avatar_color || 'teal',
    status: row.status,
    createdAt: row.created_at,
  };
  if (options.withDoctor && row.doctor_id) {
    user.doctor = {
      id: row.doctor_id,
      departmentId: row.doctor_department_id,
      departmentName: row.doctor_department_name || '',
      title: row.doctor_title,
      specialty: row.doctor_specialty || '',
      intro: row.doctor_intro || '',
      consultFee: row.doctor_consult_fee,
      status: row.doctor_status,
    };
  }
  return user;
}

/** 按 id 读取用户（可附带医生执业信息） */
function findById(id) {
  const row = db.get(
    `SELECT u.*, d.id AS doctor_id, d.department_id AS doctor_department_id,
            dept.name AS doctor_department_name, d.title AS doctor_title,
            d.specialty AS doctor_specialty, d.intro AS doctor_intro,
            d.consult_fee AS doctor_consult_fee, d.status AS doctor_status
     FROM users u
     LEFT JOIN doctors d ON d.user_id = u.id
     LEFT JOIN departments dept ON dept.id = d.department_id
     WHERE u.id = ?`,
    id,
  );
  return row || null;
}

/** 按用户名读取用户 */
function findByUsername(username) {
  return db.get('SELECT * FROM users WHERE username = ?', username);
}

/**
 * 患者自助注册
 * @param {{username:string, password:string, realName:string, phone?:string,
 *          gender?:string, birthDate?:string, idCard?:string}} payload
 */
function register(payload) {
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');
  const realName = String(payload.realName || '').trim();
  const phone = String(payload.phone || '').trim();

  assert(USERNAME_RE.test(username), 'USERNAME_INVALID', '用户名需以字母开头，4~20 位字母、数字或下划线');
  assert(password.length >= 6 && password.length <= 32, 'PASSWORD_INVALID', '口令长度需为 6~32 位');
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  assert(hasLetter && hasDigit, 'PASSWORD_WEAK', '口令需同时包含字母与数字');
  assert(realName.length >= 2 && realName.length <= 20, 'REALNAME_INVALID', '请填写 2~20 个字符的真实姓名');
  assert(!phone || /^1\d{10}$/.test(phone), 'PHONE_INVALID', '手机号格式不正确');
  if (payload.gender) {
    assert(['M', 'F'].includes(payload.gender), 'GENDER_INVALID', '性别取值不合法');
  }
  if (payload.idCard) {
    assert(/^\d{17}[\dXx]$/.test(payload.idCard), 'IDCARD_INVALID', '身份证号格式不正确');
  }
  if (payload.birthDate) {
    assert(/^\d{4}-\d{2}-\d{2}$/.test(payload.birthDate), 'BIRTHDATE_INVALID', '出生日期格式应为 YYYY-MM-DD');
  }

  assert(!findByUsername(username), 'USERNAME_EXISTS', '该用户名已被注册');
  if (phone) {
    assert(!db.get('SELECT id FROM users WHERE phone = ?', phone), 'PHONE_EXISTS', '该手机号已被注册');
  }

  const now = db.nowIso();
  const created = db.run(
    `INSERT INTO users (username, password_hash, role, real_name, gender, birth_date, phone, id_card,
                        avatar_color, status, created_at, updated_at)
     VALUES (?, ?, 'PATIENT', ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
    username,
    hashPassword(password),
    realName,
    payload.gender || null,
    payload.birthDate || null,
    phone || null,
    payload.idCard || null,
    pickAvatarColor(username),
    now,
    now,
  );
  const userId = Number(created.lastInsertRowid);
  audit.record({
    userId,
    username,
    role: 'PATIENT',
    action: 'USER_REGISTER',
    targetType: 'USER',
    targetId: userId,
    detail: `新患者注册：${realName}`,
    ip: payload.ip,
  });
  return toPublicUser(findById(userId), { withDoctor: false });
}

/**
 * 登录：校验口令 -> 校验账号状态 -> 签发 JWT
 * @param {{username:string, password:string, ip?:string}} payload
 */
function login(payload) {
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');
  assert(username && password, 'CREDENTIAL_REQUIRED', '请输入用户名与口令');

  const row = findByUsername(username);
  // 用户名不存在与口令错误返回同一提示，避免用户名枚举
  assert(row, 'LOGIN_FAILED', '用户名或口令错误', 401);
  assert(verifyPassword(password, row.password_hash), 'LOGIN_FAILED', '用户名或口令错误', 401);
  assert(row.status === 'ACTIVE', 'ACCOUNT_DISABLED', '账号已被停用，请联系管理员', 403);

  const token = signToken({ uid: row.id, role: row.role, username: row.username });
  const user = toPublicUser(findById(row.id), { withDoctor: row.role === 'DOCTOR' });
  audit.record({
    userId: row.id,
    username: row.username,
    role: row.role,
    action: 'USER_LOGIN',
    targetType: 'USER',
    targetId: row.id,
    detail: `${ROLE_LABEL[row.role]}登录`,
    ip: payload.ip,
  });
  return { token, user };
}

/** 修改个人资料 */
function updateProfile(userId, payload) {
  const row = db.get('SELECT * FROM users WHERE id = ?', userId);
  assert(row, 'USER_NOT_FOUND', '用户不存在', 404);

  const realName = payload.realName === undefined ? row.real_name : String(payload.realName).trim();
  const phone = payload.phone === undefined ? row.phone : String(payload.phone).trim();
  assert(realName.length >= 2 && realName.length <= 20, 'REALNAME_INVALID', '请填写 2~20 个字符的真实姓名');
  assert(!phone || /^1\d{10}$/.test(phone), 'PHONE_INVALID', '手机号格式不正确');
  if (phone) {
    const dup = db.get('SELECT id FROM users WHERE phone = ? AND id <> ?', phone, userId);
    assert(!dup, 'PHONE_EXISTS', '该手机号已被其他账号使用');
  }
  if (payload.gender) assert(['M', 'F'].includes(payload.gender), 'GENDER_INVALID', '性别取值不合法');

  db.run(
    `UPDATE users SET real_name = ?, phone = ?, gender = ?, birth_date = ?, id_card = ?,
            avatar_color = ?, updated_at = ? WHERE id = ?`,
    realName,
    phone || null,
    payload.gender || row.gender,
    payload.birthDate || row.birth_date,
    payload.idCard || row.id_card,
    payload.avatarColor || row.avatar_color,
    db.nowIso(),
    userId,
  );
  audit.record({
    userId,
    username: row.username,
    role: row.role,
    action: 'USER_UPDATE_PROFILE',
    targetType: 'USER',
    targetId: userId,
    detail: '修改个人资料',
  });
  return toPublicUser(findById(userId), { withDoctor: row.role === 'DOCTOR' });
}

/** 修改口令（需校验原口令） */
function changePassword(userId, { oldPassword, newPassword }) {
  const row = db.get('SELECT * FROM users WHERE id = ?', userId);
  assert(row, 'USER_NOT_FOUND', '用户不存在', 404);
  assert(verifyPassword(String(oldPassword || ''), row.password_hash), 'OLD_PASSWORD_WRONG', '原口令不正确');
  const pwd = String(newPassword || '');
  assert(pwd.length >= 6 && pwd.length <= 32, 'PASSWORD_INVALID', '新口令长度需为 6~32 位');
  assert(pwd !== String(oldPassword || ''), 'PASSWORD_SAME', '新口令不能与原口令相同');
  db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(pwd), db.nowIso(), userId);
  audit.record({
    userId,
    username: row.username,
    role: row.role,
    action: 'USER_CHANGE_PASSWORD',
    targetType: 'USER',
    targetId: userId,
    detail: '修改登录口令',
  });
  return true;
}

/** 依据用户名稳定地挑选头像色，保证同一用户颜色不变 */
function pickAvatarColor(seed) {
  const palette = ['teal', 'ink', 'amber', 'plum', 'moss', 'clay'];
  let hash = 0;
  for (const ch of String(seed)) hash = (hash * 31 + ch.charCodeAt(0)) % 9973;
  return palette[hash % palette.length];
}

module.exports = {
  toPublicUser,
  findById,
  findByUsername,
  register,
  login,
  updateProfile,
  changePassword,
  ROLE_LABEL,
  USERNAME_RE,
};
