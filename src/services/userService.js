'use strict';
/**
 * 用户管理服务（管理员）：账号查询、启用/停用、重置口令。
 * 患者与医生共用 users 表，管理端需要在一处看到全部账号，便于处理投诉与注销。
 */
const db = require('../db');
const { assert } = require('../utils/bizError');
const { hashPassword } = require('../utils/password');
const { maskPhone, maskIdCard } = require('../utils/mask');
const audit = require('./auditService');

const ROLE_LABEL = { PATIENT: '患者', DOCTOR: '医生', ADMIN: '管理员' };

function mapUser(row) {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    roleLabel: ROLE_LABEL[row.role] || row.role,
    realName: row.real_name,
    gender: row.gender || '',
    phone: maskPhone(row.phone),
    idCard: maskIdCard(row.id_card),
    status: row.status,
    createdAt: row.created_at,
    doctorId: row.doctor_id || null,
    departmentName: row.department_name || '',
    title: row.doctor_title || '',
    appointmentCount: row.appointment_count === undefined ? undefined : Number(row.appointment_count),
  };
}

/**
 * 账号分页查询
 * @param {{role?:string, keyword?:string, status?:string, pageNo?:number, pageSize?:number}} filter
 */
function list(filter = {}) {
  const where = [];
  const params = [];
  if (filter.role) {
    where.push('u.role = ?');
    params.push(filter.role);
  }
  if (filter.status) {
    where.push('u.status = ?');
    params.push(filter.status);
  }
  if (filter.keyword) {
    where.push('(u.username LIKE ? OR u.real_name LIKE ? OR u.phone LIKE ?)');
    const like = `%${filter.keyword}%`;
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const pageNo = Math.max(1, Number(filter.pageNo) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(filter.pageSize) || 15));
  const total = db.get(`SELECT COUNT(*) AS c FROM users u ${whereSql}`, ...params).c;
  const rows = db.all(
    `SELECT u.*, d.id AS doctor_id, d.title AS doctor_title, dept.name AS department_name,
            (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = u.id) AS appointment_count
     FROM users u
     LEFT JOIN doctors d ON d.user_id = u.id
     LEFT JOIN departments dept ON dept.id = d.department_id
     ${whereSql}
     ORDER BY u.id DESC LIMIT ? OFFSET ?`,
    ...params,
    pageSize,
    (pageNo - 1) * pageSize,
  );
  return { list: rows.map(mapUser), total, pageNo, pageSize };
}

/** 启用 / 停用账号 */
function setStatus(id, status, operator) {
  assert(['ACTIVE', 'DISABLED'].includes(status), 'USER_STATUS_INVALID', '账号状态不合法');
  const row = db.get('SELECT * FROM users WHERE id = ?', id);
  assert(row, 'USER_NOT_FOUND', '账号不存在', 404);
  assert(!(operator && operator.id === id), 'FORBIDDEN', '不能停用自己的账号');
  if (status === 'DISABLED' && row.role === 'PATIENT') {
    // 停用患者账号时，其待就诊预约一并取消，释放号源
    const active = db.all("SELECT * FROM appointments WHERE patient_id = ? AND status IN ('BOOKED','CHECKED_IN')", id);
    const now = db.nowIso();
    db.transaction(() => {
      for (const appt of active) {
        db.run(
          `UPDATE appointments SET status = 'CANCELLED', cancelled_at = ?, cancel_reason = ?,
                  cancelled_by = ?, updated_at = ? WHERE id = ?`,
          now,
          '账号被停用，系统自动取消',
          operator ? operator.id : null,
          now,
          appt.id,
        );
        db.run(
          `UPDATE slots SET status = 'AVAILABLE', appointment_id = NULL, version = version + 1
           WHERE id = ? AND appointment_id = ? AND status = 'BOOKED'`,
          appt.slot_id,
          appt.id,
        );
      }
    });
  }
  db.run('UPDATE users SET status = ?, updated_at = ? WHERE id = ?', status, db.nowIso(), id);
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: status === 'ACTIVE' ? 'USER_ENABLE' : 'USER_DISABLE',
    targetType: 'USER',
    targetId: id,
    detail: `${status === 'ACTIVE' ? '启用' : '停用'}账号 ${row.username}`,
  });
  return mapUser(db.get('SELECT * FROM users WHERE id = ?', id));
}

/** 重置任意账号口令（管理员） */
function resetPassword(id, newPassword, operator) {
  const row = db.get('SELECT * FROM users WHERE id = ?', id);
  assert(row, 'USER_NOT_FOUND', '账号不存在', 404);
  assert(String(newPassword || '').length >= 6, 'PASSWORD_INVALID', '新口令长度不得少于 6 位');
  db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(newPassword), db.nowIso(), id);
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'USER_RESET_PASSWORD',
    targetType: 'USER',
    targetId: id,
    detail: `重置账号 ${row.username} 的登录口令`,
  });
  return true;
}

module.exports = { list, setStatus, resetPassword, mapUser };
