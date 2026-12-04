'use strict';
/**
 * 号源服务（对应 FR-07 号源查询、FR-08 号源停诊）。
 * 号源（slot）是预约的最小竞争单位；本服务只做"读 + 管理端调整"，
 * 真正的占号动作放在 appointmentService，以便把校验、写单、通知收敛到同一个事务。
 */
const db = require('../db');
const { assert } = require('../utils/bizError');
const datetime = require('../utils/datetime');
const audit = require('./auditService');
const { PERIOD_DEFAULT } = require('./scheduleService');
const { maskPhone } = require('../utils/mask');

/** 号源行 -> 视图 */
function mapSlot(row, { mask = false } = {}) {
  return {
    id: row.id,
    scheduleId: row.schedule_id,
    doctorId: row.doctor_id,
    departmentId: row.department_id,
    workDate: row.work_date,
    weekday: datetime.weekdayCn(row.work_date),
    period: row.period,
    periodLabel: PERIOD_DEFAULT[row.period] ? PERIOD_DEFAULT[row.period].label : row.period,
    seqNo: row.seq_no,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    // 当天已过开诊时刻的空号位视为"已过期"，前台置灰展示，避免患者点到必失败的号
    expired:
      row.status === 'AVAILABLE' &&
      datetime.compareDateTime(datetime.combine(row.work_date, row.start_time), datetime.now()) <= 0,
    appointmentId: row.appointment_id,
    patientName: row.patient_name || undefined,
    patientPhone: row.patient_phone ? (mask ? maskPhone(row.patient_phone) : row.patient_phone) : undefined,
  };
}

/**
 * 号源检索：患者按科室/医生/日期查询可预约号源。
 * 返回按"医生 + 班次"聚合的结果，剩余号数用于前台展示与"号源紧张"提示。
 * @param {{departmentId?:number, doctorId?:number, date?:string, dateFrom?:string,
 *          dateTo?:string, period?:string, level?:string, onlyAvailable?:boolean}} filter
 */
function search(filter = {}) {
  const today = datetime.today();
  const maxDays = Number(filter.maxDays) || 7;
  const from = filter.date || filter.dateFrom || today;
  const to = filter.date || filter.dateTo || datetime.addDays(today, maxDays - 1);

  const where = ["sch.status = 'OPEN'", 'dept.status = \'OPEN\'', 'd.status = \'ACTIVE\'', 'sch.work_date BETWEEN ? AND ?'];
  const params = [from, to];
  if (filter.departmentId) {
    where.push('sch.department_id = ?');
    params.push(Number(filter.departmentId));
  }
  if (filter.doctorId) {
    where.push('sch.doctor_id = ?');
    params.push(Number(filter.doctorId));
  }
  if (filter.period) {
    where.push('sch.period = ?');
    params.push(filter.period);
  }
  if (filter.level) {
    where.push('d.title = ?');
    params.push(filter.level);
  }
  // "可预约"必须同时满足：状态可用 + 开诊时刻尚未到达（当天已过时间的号位不能再展示）
  const nowTime = datetime.now().slice(11, 16);
  const bookableSql = `(s.status = 'AVAILABLE' AND (s.work_date > ? OR (s.work_date = ? AND s.start_time > ?)))`;
  const bookableParams = [today, today, nowTime];
  const having = filter.onlyAvailable === false ? '' : `HAVING SUM(CASE WHEN ${bookableSql} THEN 1 ELSE 0 END) > 0`;
  const havingParams = filter.onlyAvailable === false ? [] : bookableParams;

  const rows = db.all(
    `SELECT sch.id AS schedule_id, sch.doctor_id, sch.department_id, sch.work_date, sch.period,
            sch.start_time, sch.end_time, sch.slot_minutes, sch.total_quota, sch.status AS schedule_status,
            u.real_name AS doctor_name, d.title AS doctor_title, d.specialty, d.consult_fee,
            dept.name AS department_name, dept.location,
            SUM(CASE WHEN ${bookableSql} THEN 1 ELSE 0 END) AS remaining,
            SUM(CASE WHEN s.status IN ('BOOKED','COMPLETED','NO_SHOW') THEN 1 ELSE 0 END) AS used,
            COUNT(s.id) AS total,
            MIN(CASE WHEN ${bookableSql} THEN s.start_time END) AS first_available
     FROM schedules sch
     JOIN slots s ON s.schedule_id = sch.id
     JOIN doctors d ON d.id = sch.doctor_id
     JOIN users u ON u.id = d.user_id
     JOIN departments dept ON dept.id = sch.department_id
     WHERE ${where.join(' AND ')}
     GROUP BY sch.id
     ${having}
     ORDER BY sch.work_date ASC, dept.sort_no ASC, sch.period ASC, remaining DESC, sch.id ASC`,
    // 参数顺序必须与 SQL 中 ? 出现的顺序一致：SELECT 中两处可约判断 -> WHERE -> HAVING
    ...bookableParams,
    ...bookableParams,
    ...params,
    ...havingParams,
  );

  return rows.map((row) => {
    const total = Number(row.total);
    const remaining = Number(row.remaining);
    return {
      scheduleId: row.schedule_id,
      doctorId: row.doctor_id,
      doctorName: row.doctor_name,
      doctorTitle: row.doctor_title,
      specialty: row.specialty || '',
      departmentId: row.department_id,
      departmentName: row.department_name,
      location: row.location || '',
      workDate: row.work_date,
      weekday: datetime.weekdayCn(row.work_date),
      period: row.period,
      periodLabel: PERIOD_DEFAULT[row.period] ? PERIOD_DEFAULT[row.period].label : row.period,
      startTime: row.start_time,
      endTime: row.end_time,
      slotMinutes: row.slot_minutes,
      consultFee: row.consult_fee,
      totalQuota: row.total_quota || total,
      total,
      remaining,
      used: Number(row.used),
      firstAvailable: row.first_available || '',
      // 号源紧张程度：用于前台"紧张/余号充足"的视觉提示
      tension: remaining === 0 ? 'FULL' : remaining <= Math.max(1, Math.ceil(total * 0.2)) ? 'TIGHT' : 'AMPLE',
    };
  });
}

/**
 * 医生号源日历：某医生在日期区间内每天的号源情况，供患者端横向选择就诊日。
 * @param {{doctorId:number, from?:string, to?:string}} filter
 */
function calendar(filter = {}) {
  assert(filter.doctorId, 'PARAM_INVALID', '缺少医生标识');
  const today = datetime.today();
  const nowTime = datetime.now().slice(11, 16);
  const from = filter.from || today;
  const to = filter.to || datetime.addDays(today, 6);
  const rows = db.all(
    `SELECT work_date, period, status,
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'AVAILABLE' AND (work_date > ? OR (work_date = ? AND start_time > ?))
                     THEN 1 ELSE 0 END) AS remaining
     FROM slots WHERE doctor_id = ? AND work_date BETWEEN ? AND ?
     GROUP BY work_date, period ORDER BY work_date, period`,
    today,
    today,
    nowTime,
    Number(filter.doctorId),
    from,
    to,
  );
  const map = new Map();
  for (const date of datetime.dateRange(from, to)) {
    map.set(date, {
      date,
      weekday: datetime.weekdayCn(date),
      isPast: date < today,
      AM: { total: 0, remaining: 0, status: 'NONE' },
      PM: { total: 0, remaining: 0, status: 'NONE' },
    });
  }
  for (const row of rows) {
    const day = map.get(row.work_date);
    if (!day) continue;
    const cell = day[row.period];
    cell.total = Number(row.total);
    cell.remaining = Number(row.remaining);
    cell.status = row.status === 'STOPPED' ? 'STOPPED' : cell.remaining > 0 ? 'OPEN' : 'FULL';
  }
  return [...map.values()];
}

/**
 * 某个排班下的号位明细（患者端号源选择栅格、医生端就诊队列都会用到）
 * @param {number} scheduleId
 * @param {{mask?:boolean}} options
 */
function bySchedule(scheduleId, options = {}) {
  const schedule = db.get(
    `SELECT sch.*, u.real_name AS doctor_name, d.title AS doctor_title, dept.name AS department_name
     FROM schedules sch JOIN doctors d ON d.id = sch.doctor_id
     JOIN users u ON u.id = d.user_id JOIN departments dept ON dept.id = sch.department_id
     WHERE sch.id = ?`,
    scheduleId,
  );
  assert(schedule, 'SCHEDULE_NOT_FOUND', '排班不存在', 404);
  const rows = db.all(
    `SELECT s.*, u.real_name AS patient_name, u.phone AS patient_phone
     FROM slots s LEFT JOIN appointments a ON a.id = s.appointment_id
     LEFT JOIN users u ON u.id = a.patient_id
     WHERE s.schedule_id = ? ORDER BY s.seq_no ASC`,
    scheduleId,
  );
  return {
    schedule: {
      id: schedule.id,
      doctorId: schedule.doctor_id,
      doctorName: schedule.doctor_name,
      doctorTitle: schedule.doctor_title,
      departmentName: schedule.department_name,
      departmentId: schedule.department_id,
      workDate: schedule.work_date,
      weekday: datetime.weekdayCn(schedule.work_date),
      period: schedule.period,
      periodLabel: PERIOD_DEFAULT[schedule.period] ? PERIOD_DEFAULT[schedule.period].label : schedule.period,
      startTime: schedule.start_time,
      endTime: schedule.end_time,
      slotMinutes: schedule.slot_minutes,
      status: schedule.status,
    },
    slots: rows.map((row) => mapSlot(row, options)),
  };
}

/** 管理员停诊单个号源：仅允许停用尚未被预约的号位 */
function stop(slotId, operator) {
  const slot = db.get('SELECT * FROM slots WHERE id = ?', slotId);
  assert(slot, 'SLOT_NOT_FOUND', '号源不存在', 404);
  assert(slot.status === 'AVAILABLE', 'SLOT_STATUS_INVALID', '仅可停用未被预约的号源');
  const cas = db.run(
    `UPDATE slots SET status = 'STOPPED', version = version + 1 WHERE id = ? AND status = 'AVAILABLE'`,
    slotId,
  );
  assert(cas.changes === 1, 'SLOT_STATUS_INVALID', '号源状态已变化，请刷新后重试');
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'SLOT_STOP',
    targetType: 'SLOT',
    targetId: slotId,
    detail: `停用号源 ${slot.work_date} ${slot.start_time}`,
  });
  return true;
}

/** 管理员恢复被停用的号源 */
function restore(slotId, operator) {
  const slot = db.get(
    `SELECT s.*, sch.status AS schedule_status FROM slots s
     JOIN schedules sch ON sch.id = s.schedule_id WHERE s.id = ?`,
    slotId,
  );
  assert(slot, 'SLOT_NOT_FOUND', '号源不存在', 404);
  assert(slot.status === 'STOPPED', 'SLOT_STATUS_INVALID', '仅可恢复已停用的号源');
  assert(slot.schedule_status === 'OPEN', 'SCHEDULE_STOPPED', '该排班处于停诊状态，请先恢复排班');
  const cas = db.run(
    `UPDATE slots SET status = 'AVAILABLE', version = version + 1 WHERE id = ? AND status = 'STOPPED'`,
    slotId,
  );
  assert(cas.changes === 1, 'SLOT_STATUS_INVALID', '号源状态已变化，请刷新后重试');
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'SLOT_RESTORE',
    targetType: 'SLOT',
    targetId: slotId,
    detail: `恢复号源 ${slot.work_date} ${slot.start_time}`,
  });
  return true;
}

/** 全量号源统计（后台仪表盘用） */
function summary() {
  const today = datetime.today();
  const row = db.get(
    `SELECT SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available,
            SUM(CASE WHEN status = 'BOOKED' THEN 1 ELSE 0 END) AS booked,
            SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status = 'STOPPED' THEN 1 ELSE 0 END) AS stopped
     FROM slots WHERE work_date >= ?`,
    today,
  );
  return {
    available: Number(row.available || 0),
    booked: Number(row.booked || 0),
    completed: Number(row.completed || 0),
    stopped: Number(row.stopped || 0),
  };
}

module.exports = { search, calendar, bySchedule, stop, restore, summary, mapSlot };
