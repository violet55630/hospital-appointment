'use strict';
/**
 * 科室服务（对应 FR-02 科室管理、FR-03 科室查询）。
 * 科室是号源的归属维度，删除前必须保证没有在岗医生，避免产生"孤儿"排班。
 */
const db = require('../db');
const { assert } = require('../utils/bizError');
const audit = require('./auditService');

/** 映射为对外视图 */
function mapDepartment(row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    location: row.location || '',
    description: row.description || '',
    status: row.status,
    sortNo: row.sort_no,
    doctorCount: row.doctor_count ?? undefined,
    todayRemaining: row.today_remaining ?? undefined,
  };
}

/**
 * 科室列表
 * @param {{status?:string, keyword?:string, withStats?:boolean, today?:string}} filter
 */
function list(filter = {}) {
  const where = [];
  const params = [];
  if (filter.status) {
    where.push('d.status = ?');
    params.push(filter.status);
  }
  if (filter.keyword) {
    where.push('(d.name LIKE ? OR d.code LIKE ? OR d.description LIKE ?)');
    const like = `%${filter.keyword}%`;
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db.all(
    `SELECT d.*,
            (SELECT COUNT(*) FROM doctors doc WHERE doc.department_id = d.id AND doc.status = 'ACTIVE') AS doctor_count,
            (SELECT COUNT(*) FROM slots s WHERE s.department_id = d.id AND s.status = 'AVAILABLE'
               AND s.work_date = ?) AS today_remaining
     FROM departments d ${whereSql}
     ORDER BY d.sort_no ASC, d.id ASC`,
    filter.today || '',
    ...params,
  );
  return rows.map(mapDepartment);
}

/** 科室详情 */
function detail(id) {
  const row = db.get(
    `SELECT d.*, (SELECT COUNT(*) FROM doctors doc WHERE doc.department_id = d.id AND doc.status = 'ACTIVE') AS doctor_count
     FROM departments d WHERE d.id = ?`,
    id,
  );
  assert(row, 'DEPARTMENT_NOT_FOUND', '科室不存在', 404);
  return mapDepartment(row);
}

/** 新增科室（管理员） */
function create(payload, operator) {
  const code = String(payload.code || '').trim().toUpperCase();
  const name = String(payload.name || '').trim();
  assert(/^[A-Z]{2,10}$/.test(code), 'DEPARTMENT_CODE_INVALID', '科室编码需为 2~10 位大写字母');
  assert(name.length >= 2 && name.length <= 20, 'DEPARTMENT_NAME_INVALID', '科室名称需为 2~20 个字符');
  assert(!db.get('SELECT id FROM departments WHERE code = ?', code), 'DEPARTMENT_CODE_EXISTS', '科室编码已存在');
  assert(!db.get('SELECT id FROM departments WHERE name = ?', name), 'DEPARTMENT_NAME_EXISTS', '科室名称已存在');

  const created = db.run(
    `INSERT INTO departments (code, name, category, location, description, status, sort_no, created_at)
     VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?)`,
    code,
    name,
    String(payload.category || '临床'),
    String(payload.location || ''),
    String(payload.description || ''),
    Number(payload.sortNo) || 100,
    db.nowIso(),
  );
  const id = Number(created.lastInsertRowid);
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'DEPARTMENT_CREATE',
    targetType: 'DEPARTMENT',
    targetId: id,
    detail: `新增科室 ${name}(${code})`,
  });
  return detail(id);
}

/** 修改科室（管理员） */
function update(id, payload, operator) {
  const row = db.get('SELECT * FROM departments WHERE id = ?', id);
  assert(row, 'DEPARTMENT_NOT_FOUND', '科室不存在', 404);
  const name = payload.name === undefined ? row.name : String(payload.name).trim();
  assert(name.length >= 2 && name.length <= 20, 'DEPARTMENT_NAME_INVALID', '科室名称需为 2~20 个字符');
  const dup = db.get('SELECT id FROM departments WHERE name = ? AND id <> ?', name, id);
  assert(!dup, 'DEPARTMENT_NAME_EXISTS', '科室名称已存在');
  if (payload.status !== undefined) {
    assert(['OPEN', 'CLOSED'].includes(payload.status), 'DEPARTMENT_STATUS_INVALID', '科室状态不合法');
  }
  db.run(
    `UPDATE departments SET name = ?, category = ?, location = ?, description = ?, sort_no = ?, status = ?
     WHERE id = ?`,
    name,
    payload.category === undefined ? row.category : String(payload.category),
    payload.location === undefined ? row.location : String(payload.location),
    payload.description === undefined ? row.description : String(payload.description),
    payload.sortNo === undefined ? row.sort_no : Number(payload.sortNo) || 100,
    payload.status === undefined ? row.status : payload.status,
    id,
  );
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'DEPARTMENT_UPDATE',
    targetType: 'DEPARTMENT',
    targetId: id,
    detail: `修改科室 ${name}`,
  });
  return detail(id);
}

/**
 * 删除科室（管理员）。
 * 业务约束：科室下仍有医生时禁止删除；有关联排班时也不允许删除（保留历史数据）。
 */
function remove(id, operator) {
  const row = db.get('SELECT * FROM departments WHERE id = ?', id);
  assert(row, 'DEPARTMENT_NOT_FOUND', '科室不存在', 404);
  const doctorCount = db.get('SELECT COUNT(*) AS c FROM doctors WHERE department_id = ?', id).c;
  assert(doctorCount === 0, 'DEPARTMENT_HAS_DOCTOR', '该科室下仍有医生，请先调离或停用医生');
  const scheduleCount = db.get("SELECT COUNT(*) AS c FROM schedules WHERE department_id = ? AND status = 'OPEN'", id).c;
  assert(scheduleCount === 0, 'DEPARTMENT_HAS_SCHEDULE', '该科室仍有进行中的排班，请先停诊');
  db.run('DELETE FROM departments WHERE id = ?', id);
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'DEPARTMENT_DELETE',
    targetType: 'DEPARTMENT',
    targetId: id,
    detail: `删除科室 ${row.name}`,
  });
  return true;
}

module.exports = { list, detail, create, update, remove, mapDepartment };
