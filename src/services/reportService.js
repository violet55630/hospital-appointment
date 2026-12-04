'use strict';
/**
 * 统计报表服务（对应 FR-13 统计分析）。
 * 后台仪表盘与统计页的数据都来自这里：
 *  - 概览指标（今日挂号量、就诊完成率、号源使用率）；
 *  - 科室维度、医生维度的工作量分布；
 *  - 按日趋势（用于折线图）与状态分布（用于环形图）。
 */
const db = require('../db');
const datetime = require('../utils/datetime');
const slotService = require('./slotService');

/** 归一化统计区间，默认最近 7 天 */
function normalizeRange(filter = {}) {
  const today = datetime.today();
  const to = filter.to && datetime.isValidDate(filter.to) ? filter.to : today;
  const from = filter.from && datetime.isValidDate(filter.from) ? filter.from : datetime.addDays(to, -6);
  return from <= to ? { from, to } : { from: to, to: from };
}

/** 概览指标 */
function overview(filter = {}) {
  const { from, to } = normalizeRange(filter);
  const stats = db.get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'BOOKED' THEN 1 ELSE 0 END) AS booked,
            SUM(CASE WHEN status = 'CHECKED_IN' THEN 1 ELSE 0 END) AS inProgress,
            SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
            SUM(CASE WHEN status = 'NO_SHOW' THEN 1 ELSE 0 END) AS noShow,
            SUM(CASE WHEN status = 'COMPLETED' THEN fee ELSE 0 END) AS revenue,
            COUNT(DISTINCT patient_id) AS patients
     FROM appointments WHERE work_date BETWEEN ? AND ?`,
    from,
    to,
  );
  const todayStats = db.get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status IN ('BOOKED','CHECKED_IN') THEN 1 ELSE 0 END) AS waiting
     FROM appointments WHERE work_date = ?`,
    datetime.today(),
  );
  const slots = db.get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status IN ('BOOKED','COMPLETED','NO_SHOW') THEN 1 ELSE 0 END) AS used
     FROM slots WHERE work_date BETWEEN ? AND ?`,
    from,
    to,
  );
  const doctorCount = db.get("SELECT COUNT(*) AS c FROM doctors WHERE status = 'ACTIVE'").c;
  const deptCount = db.get("SELECT COUNT(*) AS c FROM departments WHERE status = 'OPEN'").c;
  const total = Number(stats.total || 0);
  const slotTotal = Number(slots.total || 0);
  return {
    from,
    to,
    totalAppointments: total,
    booked: Number(stats.booked || 0),
    inProgress: Number(stats.inProgress || 0),
    completed: Number(stats.completed || 0),
    cancelled: Number(stats.cancelled || 0),
    noShow: Number(stats.noShow || 0),
    revenue: Number(stats.revenue || 0),
    patients: Number(stats.patients || 0),
    doctorCount,
    departmentCount: deptCount,
    slotTotal,
    slotUsed: Number(slots.used || 0),
    // 号源使用率与就诊完成率，保留一位小数便于前端直接展示
    occupancyRate: slotTotal ? Math.round((Number(slots.used || 0) / slotTotal) * 1000) / 10 : 0,
    completionRate: total ? Math.round((Number(stats.completed || 0) / total) * 1000) / 10 : 0,
    cancelRate: total ? Math.round((Number(stats.cancelled || 0) / total) * 1000) / 10 : 0,
    today: {
      total: Number(todayStats.total || 0),
      completed: Number(todayStats.completed || 0),
      waiting: Number(todayStats.waiting || 0),
    },
    slotSummary: slotService.summary(),
  };
}

/** 科室维度统计 */
function byDepartment(filter = {}) {
  const { from, to } = normalizeRange(filter);
  return db
    .all(
      `SELECT dept.id AS department_id, dept.name AS department_name,
              COUNT(a.id) AS total,
              SUM(CASE WHEN a.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
              SUM(CASE WHEN a.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
              SUM(CASE WHEN a.status = 'NO_SHOW' THEN 1 ELSE 0 END) AS no_show,
              SUM(CASE WHEN a.status = 'COMPLETED' THEN a.fee ELSE 0 END) AS revenue
       FROM departments dept
       LEFT JOIN appointments a ON a.department_id = dept.id AND a.work_date BETWEEN ? AND ?
       GROUP BY dept.id ORDER BY total DESC, dept.sort_no ASC`,
      from,
      to,
    )
    .map((row) => ({
      departmentId: row.department_id,
      departmentName: row.department_name,
      total: Number(row.total || 0),
      completed: Number(row.completed || 0),
      cancelled: Number(row.cancelled || 0),
      noShow: Number(row.no_show || 0),
      revenue: Number(row.revenue || 0),
      completionRate: row.total ? Math.round((Number(row.completed) / Number(row.total)) * 1000) / 10 : 0,
    }));
}

/** 医生维度统计（工作量排行） */
function byDoctor(filter = {}) {
  const { from, to } = normalizeRange(filter);
  const rows = db.all(
    `SELECT d.id AS doctor_id, u.real_name AS doctor_name, d.title, dept.name AS department_name,
            COUNT(a.id) AS total,
            SUM(CASE WHEN a.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN a.status = 'NO_SHOW' THEN 1 ELSE 0 END) AS no_show,
            SUM(CASE WHEN a.status = 'COMPLETED' THEN a.fee ELSE 0 END) AS revenue
     FROM doctors d
     JOIN users u ON u.id = d.user_id
     JOIN departments dept ON dept.id = d.department_id
     LEFT JOIN appointments a ON a.doctor_id = d.id AND a.work_date BETWEEN ? AND ?
     GROUP BY d.id ORDER BY completed DESC, total DESC LIMIT 30`,
    from,
    to,
  );
  return rows.map((row) => ({
    doctorId: row.doctor_id,
    doctorName: row.doctor_name,
    title: row.title,
    departmentName: row.department_name,
    total: Number(row.total || 0),
    completed: Number(row.completed || 0),
    noShow: Number(row.no_show || 0),
    revenue: Number(row.revenue || 0),
    completionRate: row.total ? Math.round((Number(row.completed) / Number(row.total)) * 1000) / 10 : 0,
  }));
}

/** 按日趋势（折线图数据） */
function dailyTrend(filter = {}) {
  const { from, to } = normalizeRange(filter);
  const rows = db.all(
    `SELECT work_date,
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
            SUM(CASE WHEN status = 'NO_SHOW' THEN 1 ELSE 0 END) AS no_show
     FROM appointments WHERE work_date BETWEEN ? AND ?
     GROUP BY work_date ORDER BY work_date ASC`,
    from,
    to,
  );
  const map = new Map(rows.map((r) => [r.work_date, r]));
  return datetime.dateRange(from, to).map((date) => {
    const row = map.get(date);
    return {
      date,
      weekday: datetime.weekdayCn(date),
      total: row ? Number(row.total) : 0,
      completed: row ? Number(row.completed) : 0,
      cancelled: row ? Number(row.cancelled) : 0,
      noShow: row ? Number(row.no_show) : 0,
    };
  });
}

/** 状态分布（环形图数据） */
function statusDistribution(filter = {}) {
  const { from, to } = normalizeRange(filter);
  const rows = db.all(
    `SELECT status, COUNT(*) AS total FROM appointments WHERE work_date BETWEEN ? AND ? GROUP BY status`,
    from,
    to,
  );
  const labels = {
    BOOKED: '待就诊',
    CHECKED_IN: '就诊中',
    COMPLETED: '已完成',
    CANCELLED: '已取消',
    NO_SHOW: '爽约',
  };
  return rows.map((row) => ({ status: row.status, label: labels[row.status] || row.status, total: Number(row.total) }));
}

/** 后台首页聚合数据：一次请求返回仪表盘所需的全部卡片 */
function dashboard() {
  const base = overview({});
  return {
    ...base,
    departments: byDepartment({}),
    doctors: byDoctor({}).slice(0, 8),
    trend: dailyTrend({}),
    distribution: statusDistribution({}),
  };
}

module.exports = {
  normalizeRange,
  overview,
  byDepartment,
  byDoctor,
  dailyTrend,
  statusDistribution,
  dashboard,
};
