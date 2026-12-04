'use strict';
/**
 * 站内通知服务。
 * 挂号成功、取消、停诊、就诊完成等业务事件由各服务在事务内调用 push()，
 * 患者/医生端通过通知中心即时获得反馈（对应 FR-10）。
 */
const db = require('../db');

/** 通知类型到前端图标的映射 */
const TYPE_META = {
  APPOINTMENT_CREATED: { label: '预约成功', tone: 'teal' },
  APPOINTMENT_CANCELLED: { label: '预约取消', tone: 'amber' },
  APPOINTMENT_COMPLETED: { label: '就诊完成', tone: 'teal' },
  APPOINTMENT_NOSHOW: { label: '爽约提醒', tone: 'red' },
  SCHEDULE_STOPPED: { label: '停诊通知', tone: 'red' },
  SYSTEM: { label: '系统消息', tone: 'ink' },
};

/**
 * 写入一条通知
 * @param {number} userId 接收人
 * @param {{type:string, title:string, content:string, relatedId?:number}} payload
 */
function push(userId, payload) {
  if (!userId) return null;
  const created = db.run(
    `INSERT INTO notifications (user_id, type, title, content, related_id, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
    userId,
    payload.type || 'SYSTEM',
    payload.title || '系统消息',
    payload.content || '',
    payload.relatedId ?? null,
    db.nowIso(),
  );
  return Number(created.lastInsertRowid);
}

/** 查询某用户的通知列表 */
function list(userId, { onlyUnread = false, limit = 50 } = {}) {
  const rows = db.all(
    `SELECT * FROM notifications WHERE user_id = ? ${onlyUnread ? 'AND is_read = 0' : ''}
     ORDER BY id DESC LIMIT ?`,
    userId,
    Math.min(200, Math.max(1, Number(limit) || 50)),
  );
  return rows.map(mapNotification);
}

/** 未读数量 */
function unreadCount(userId) {
  const row = db.get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', userId);
  return row ? row.c : 0;
}

/** 标记单条已读（只允许操作自己的通知） */
function markRead(userId, id) {
  const result = db.run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', id, userId);
  return result.changes > 0;
}

/** 全部标记已读 */
function markAllRead(userId) {
  const result = db.run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', userId);
  return result.changes;
}

function mapNotification(row) {
  const meta = TYPE_META[row.type] || TYPE_META.SYSTEM;
  return {
    id: row.id,
    type: row.type,
    typeLabel: meta.label,
    tone: meta.tone,
    title: row.title,
    content: row.content,
    relatedId: row.related_id,
    isRead: row.is_read === 1,
    createdAt: row.created_at,
  };
}

module.exports = { push, list, unreadCount, markRead, markAllRead, TYPE_META };
