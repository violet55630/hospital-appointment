'use strict';
/**
 * 医生服务（对应 FR-04 医生管理、FR-05 医生查询）。
 * 医生账号与医生执业信息分表存放：users 管身份与登录，doctors 管职称、专长、挂号费。
 */
const db = require('../db');
const { assert } = require('../utils/bizError');
const audit = require('./auditService');
const { hashPassword } = require('../utils/password');
const { maskPhone, maskIdCard } = require('../utils/mask');
const datetime = require('../utils/datetime');

const TITLES = ['主任医师', '副主任医师', '主治医师', '住院医师'];

function mapDoctor(row, { mask = false } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    name: row.real_name,
    username: row.username,
    gender: row.gender || '',
    phone: mask ? maskPhone(row.phone) : row.phone || '',
    departmentId: row.department_id,
    departmentName: row.department_name || '',
    departmentCode: row.department_code || '',
    title: row.title,
    academic: row.title,
    specialty: row.specialty || '',
    intro: row.intro || '',
    consultFee: row.consult_fee,
    status: row.status,
    userStatus: row.user_status,
    createdAt: row.created_at,
  };
}

const BASE_SELECT = `SELECT d.*, u.real_name, u.username, u.gender, u.phone, u.status AS user_status,
                            dept.name AS department_name, dept.code AS department_code
                     FROM doctors d
                     JOIN users u ON u.id = d.user_id
                     JOIN departments dept ON dept.id = d.department_id`;

/**
 * 医生列表
 * @param {{departmentId?:number, keyword?:string, status?:string, mask?:boolean}} filter
 */
function list(filter = {}) {
  const where = [];
  const params = [];
  if (filter.departmentId) {
    where.push('d.department_id = ?');
    params.push(Number(filter.departmentId));
  }
  if (filter.status) {
    where.push('d.status = ?');
    params.push(filter.status);
  }
  if (filter.keyword) {
    where.push('(u.real_name LIKE ? OR d.specialty LIKE ? OR d.title LIKE ?)');
    const like = `%${filter.keyword}%`;
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db.all(`${BASE_SELECT} ${whereSql} ORDER BY dept.sort_no, d.title, d.id`, ...params);

  // 附带未来 7 天的剩余号源，患者端选医生时可直接看到"号源情况"
  const today = datetime.today();
  const nowTime = datetime.now().slice(11, 16);
  const end = datetime.addDays(today, 6);
  const statRows = db.all(
    `SELECT doctor_id,
            SUM(CASE WHEN status = 'AVAILABLE' AND (work_date > ? OR (work_date = ? AND start_time > ?))
                     THEN 1 ELSE 0 END) AS remaining,
            SUM(CASE WHEN status IN ('BOOKED', 'COMPLETED', 'NO_SHOW') THEN 1 ELSE 0 END) AS used
     FROM slots WHERE work_date BETWEEN ? AND ? GROUP BY doctor_id`,
    today,
    today,
    nowTime,
    today,
    end,
  );
  const statMap = new Map(statRows.map((r) => [r.doctor_id, r]));
  return rows.map((row) => {
    const doctor = mapDoctor(row, { mask: filter.mask });
    const stat = statMap.get(row.id);
    doctor.weekRemaining = stat ? Number(stat.remaining) : 0;
    doctor.weekUsed = stat ? Number(stat.used) : 0;
    return doctor;
  });
}

/** 医生详情（含未来 7 天排班摘要） */
function detail(id, { mask = false } = {}) {
  const row = db.get(`${BASE_SELECT} WHERE d.id = ?`, id);
  assert(row, 'DOCTOR_NOT_FOUND', '医生不存在', 404);
  const doctor = mapDoctor(row, { mask });
  const today = datetime.today();
  const nowTime = datetime.now().slice(11, 16);
  const end = datetime.addDays(today, 6);
  doctor.scheduleSummary = db
    .all(
      `SELECT work_date, period, status,
              SUM(CASE WHEN status = 'AVAILABLE' AND (work_date > ? OR (work_date = ? AND start_time > ?))
                       THEN 1 ELSE 0 END) AS remaining,
              COUNT(*) AS total
       FROM slots WHERE doctor_id = ? AND work_date BETWEEN ? AND ?
       GROUP BY work_date, period ORDER BY work_date, period`,
      today,
      today,
      nowTime,
      id,
      today,
      end,
    )
    .map((r) => ({
      workDate: r.work_date,
      weekday: datetime.weekdayCn(r.work_date),
      period: r.period,
      status: r.status,
      remaining: Number(r.remaining),
      total: Number(r.total),
    }));
  return doctor;
}

/** 按用户 id 查医生档案 */
function findByUserId(userId) {
  const row = db.get(`${BASE_SELECT} WHERE d.user_id = ?`, userId);
  return row ? mapDoctor(row) : null;
}

/** 新增医生（同时创建医生登录账号） */
function create(payload, operator) {
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '').trim();
  const realName = String(payload.realName || '').trim();
  const departmentId = Number(payload.departmentId);
  const title = String(payload.title || '主治医师');
  const consultFee = Number(payload.consultFee ?? 20);

  assert(/^[a-zA-Z][a-zA-Z0-9_]{3,19}$/.test(username), 'USERNAME_INVALID', '用户名需以字母开头，4~20 位字母、数字或下划线');
  assert(password.length >= 6, 'PASSWORD_INVALID', '初始口令长度不得少于 6 位');
  assert(realName.length >= 2 && realName.length <= 20, 'REALNAME_INVALID', '医生姓名需为 2~20 个字符');
  assert(TITLES.includes(title), 'DOCTOR_TITLE_INVALID', `职称须为：${TITLES.join('、')}`);
  assert(Number.isFinite(consultFee) && consultFee >= 0 && consultFee <= 500, 'CONSULT_FEE_INVALID', '挂号费需在 0~500 元之间');
  const dept = db.get('SELECT * FROM departments WHERE id = ?', departmentId);
  assert(dept, 'DEPARTMENT_NOT_FOUND', '所属科室不存在', 404);
  assert(dept.status === 'OPEN', 'DEPARTMENT_CLOSED', '该科室已停诊，不能新增医生');
  assert(!db.get('SELECT id FROM users WHERE username = ?', username), 'USERNAME_EXISTS', '该用户名已被占用');

  const now = db.nowIso();
  const doctorId = db.transaction(() => {
    const created = db.run(
      `INSERT INTO users (username, password_hash, role, real_name, gender, phone, avatar_color, status, created_at, updated_at)
       VALUES (?, ?, 'DOCTOR', ?, ?, ?, 'ink', 'ACTIVE', ?, ?)`,
      username,
      hashPassword(password),
      realName,
      payload.gender || null,
      payload.phone || null,
      now,
      now,
    );
    const userId = Number(created.lastInsertRowid);
    const doc = db.run(
      `INSERT INTO doctors (user_id, department_id, title, specialty, intro, consult_fee, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      userId,
      departmentId,
      title,
      String(payload.specialty || ''),
      String(payload.intro || ''),
      Math.round(consultFee),
      now,
    );
    return Number(doc.lastInsertRowid);
  });

  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'DOCTOR_CREATE',
    targetType: 'DOCTOR',
    targetId: doctorId,
    detail: `新增医生 ${realName}（${dept.name} / ${title}）`,
  });
  return detail(doctorId);
}

/** 修改医生信息（管理员） */
function update(id, payload, operator) {
  const row = db.get('SELECT * FROM doctors WHERE id = ?', id);
  assert(row, 'DOCTOR_NOT_FOUND', '医生不存在', 404);
  const user = db.get('SELECT * FROM users WHERE id = ?', row.user_id);
  const title = payload.title === undefined ? row.title : String(payload.title);
  assert(TITLES.includes(title), 'DOCTOR_TITLE_INVALID', `职称须为：${TITLES.join('、')}`);
  const departmentId = payload.departmentId === undefined ? row.department_id : Number(payload.departmentId);
  const dept = db.get('SELECT * FROM departments WHERE id = ?', departmentId);
  assert(dept, 'DEPARTMENT_NOT_FOUND', '所属科室不存在', 404);
  if (payload.status !== undefined) {
    assert(['ACTIVE', 'LEAVE'].includes(payload.status), 'DOCTOR_STATUS_INVALID', '医生状态不合法');
  }
  const consultFee = payload.consultFee === undefined ? row.consult_fee : Number(payload.consultFee);
  assert(Number.isFinite(consultFee) && consultFee >= 0 && consultFee <= 500, 'CONSULT_FEE_INVALID', '挂号费需在 0~500 元之间');

  db.transaction(() => {
    db.run(
      `UPDATE doctors SET department_id = ?, title = ?, specialty = ?, intro = ?, consult_fee = ?, status = ?
       WHERE id = ?`,
      departmentId,
      title,
      payload.specialty === undefined ? row.specialty : String(payload.specialty),
      payload.intro === undefined ? row.intro : String(payload.intro),
      Math.round(consultFee),
      payload.status === undefined ? row.status : payload.status,
      id,
    );
    if (payload.realName || payload.phone !== undefined) {
      db.run(
        'UPDATE users SET real_name = ?, phone = ?, updated_at = ? WHERE id = ?',
        payload.realName ? String(payload.realName).trim() : user.real_name,
        payload.phone === undefined ? user.phone : String(payload.phone).trim() || null,
        db.nowIso(),
        row.user_id,
      );
    }
  });

  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'DOCTOR_UPDATE',
    targetType: 'DOCTOR',
    targetId: id,
    detail: `修改医生信息：${user.real_name}`,
  });
  return detail(id);
}

/** 重置医生登录口令（管理员） */
function resetPassword(id, newPassword, operator) {
  const row = db.get('SELECT * FROM doctors WHERE id = ?', id);
  assert(row, 'DOCTOR_NOT_FOUND', '医生不存在', 404);
  assert(String(newPassword || '').length >= 6, 'PASSWORD_INVALID', '新口令长度不得少于 6 位');
  db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(newPassword), db.nowIso(), row.user_id);
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'DOCTOR_RESET_PASSWORD',
    targetType: 'DOCTOR',
    targetId: id,
    detail: '重置医生登录口令',
  });
  return true;
}

module.exports = { list, detail, findByUserId, create, update, resetPassword, mapDoctor, TITLES };
