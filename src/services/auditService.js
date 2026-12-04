'use strict';
/**
 * 操作审计服务。
 * 所有"写"类关键操作（登录、挂号、取消、停诊、接诊、后台增删改）都落一条日志，
 * 支撑 NFR-05「关键业务操作留存日志」与第 5 章的缺陷追溯。
 */
const db = require('../db');

/**
 * 记录一条操作日志（失败不影响主流程）
 * @param {{userId?:number, username?:string, role?:string, action:string,
 *          targetType?:string, targetId?:string|number, detail?:string, ip?:string}} entry
 */
function record(entry) {
  try {
    db.run(
      `INSERT INTO operation_logs (user_id, username, role, action, target_type, target_id, detail, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      entry.userId ?? null,
      entry.username || '',
      entry.role || '',
      entry.action,
      entry.targetType || '',
      entry.targetId == null ? '' : String(entry.targetId),
      typeof entry.detail === 'string' ? entry.detail : JSON.stringify(entry.detail || {}),
      entry.ip || '',
      db.nowIso(),
    );
  } catch (err) {
    // 审计失败不应导致业务回滚，但必须在控制台留下痕迹
    console.error('[audit] 写入操作日志失败:', err.message);
  }
}

/**
 * 分页查询日志
 * @param {{action?:string, role?:string, keyword?:string, pageNo?:number, pageSize?:number}} filter
 */
function query(filter = {}) {
  const pageNo = Math.max(1, Number(filter.pageNo) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(filter.pageSize) || 20));
  const where = [];
  const params = [];
  if (filter.action) {
    where.push('action = ?');
    params.push(filter.action);
  }
  if (filter.role) {
    where.push('role = ?');
    params.push(filter.role);
  }
  if (filter.keyword) {
    where.push('(username LIKE ? OR detail LIKE ? OR target_id LIKE ?)');
    const like = `%${filter.keyword}%`;
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.get(`SELECT COUNT(*) AS c FROM operation_logs ${whereSql}`, ...params).c;
  const list = db.all(
    `SELECT * FROM operation_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
    ...params,
    pageSize,
    (pageNo - 1) * pageSize,
  );
  return { list: list.map(mapLog), total, pageNo, pageSize };
}

function mapLog(row) {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    role: row.role,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    detail: row.detail,
    ip: row.ip,
    createdAt: row.created_at,
  };
}

module.exports = { record, query };
