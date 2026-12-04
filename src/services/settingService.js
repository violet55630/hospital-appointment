'use strict';
/**
 * 系统参数服务。
 * 把"可配置的业务规则"集中到 settings 表，管理员可在后台修改，
 * 避免把 7 天预约期、2 小时取消截止等常量硬编码在代码里。
 */
const db = require('../db');

/** 参数默认值：库中缺少记录时使用，保证系统在空库下仍可运行 */
const DEFAULTS = {
  hospital_name: { value: '湛江市第一人民医院', remark: '医院名称（前台展示）' },
  booking_max_days: { value: '7', remark: '开放预约的未来天数（含今天）' },
  cancel_deadline_hours: { value: '2', remark: '就诊开始前 N 小时停止自助取消' },
  max_active_per_patient_per_day: { value: '2', remark: '同一患者每日有效预约上限' },
  max_active_per_patient_total: { value: '5', remark: '同一患者同时持有的有效预约上限' },
  auto_noshow: { value: '1', remark: '过期待就诊预约是否自动结算为爽约（1 开 / 0 关）' },
};

/** 读取全部参数（数据库值覆盖默认值） */
function getAll() {
  const rows = db.all('SELECT key, value, remark, updated_at FROM settings');
  const map = { ...DEFAULTS };
  for (const row of rows) {
    map[row.key] = { value: row.value, remark: row.remark, updated_at: row.updated_at };
  }
  return Object.entries(map).map(([key, item]) => ({
    key,
    value: item.value,
    remark: item.remark || '',
    updatedAt: item.updated_at || null,
  }));
}

/** 读取单个参数的数值形式 */
function getNumber(key) {
  const item = getAll().find((s) => s.key === key);
  const value = item ? Number(item.value) : Number(DEFAULTS[key] ? DEFAULTS[key].value : 0);
  return Number.isFinite(value) ? value : 0;
}

/** 读取单个参数的字符串形式 */
function getString(key) {
  const item = getAll().find((s) => s.key === key);
  return item ? String(item.value) : DEFAULTS[key] ? String(DEFAULTS[key].value) : '';
}

/**
 * 批量更新参数（管理员）
 * @param {Record<string, string|number>} values
 * @param {number} operatorId 操作人（用于审计）
 */
function updateMany(values, operatorId) {
  const now = db.nowIso();
  db.transaction(() => {
    for (const [key, raw] of Object.entries(values || {})) {
      const value = String(raw).trim();
      if (!key || !value) continue;
      db.run(
        `INSERT INTO settings (key, value, remark, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        key,
        value,
        DEFAULTS[key] ? DEFAULTS[key].remark : '',
        now,
      );
    }
  });
  return { operatorId, updated: Object.keys(values || {}).length };
}

/** 初始化默认参数（幂等，供 seed 与首次启动调用） */
function ensureDefaults() {
  const now = db.nowIso();
  for (const [key, item] of Object.entries(DEFAULTS)) {
    db.run(
      `INSERT INTO settings (key, value, remark, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO NOTHING`,
      key,
      item.value,
      item.remark,
      now,
    );
  }
}

module.exports = { getAll, getNumber, getString, updateMany, ensureDefaults, DEFAULTS };
