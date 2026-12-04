'use strict';
/**
 * 排班与号源生成服务（对应 FR-06 医生排班、FR-07 号源管理）。
 *
 * 号源生成算法：排班(某医生某天某半天) 按时间粒度切分为若干号位，
 * 例如 08:00-12:00、粒度 30 分钟 => 8 个号位，每个号位有独立的开诊起止时间。
 * 号源是并发预约的最小竞争单位，因此必须"先建号源、再放号"，
 * 而不是预约时临时计算，否则无法用数据库约束保证一致性。
 */
const db = require('../db');
const { assert } = require('../utils/bizError');
const datetime = require('../utils/datetime');
const audit = require('./auditService');
const notification = require('./notificationService');

/** 上/下午默认坐诊时间 */
const PERIOD_DEFAULT = {
  AM: { start: '08:00', end: '12:00', label: '上午' },
  PM: { start: '14:00', end: '17:00', label: '下午' },
};

/** 号位数量上限，防止管理员填错粒度导致天文数字的号源 */
const MAX_SLOTS_PER_SCHEDULE = 60;

/**
 * 计算某个时间段能切分出多少个号位
 * @param {string} startTime 'HH:mm'
 * @param {string} endTime 'HH:mm'
 * @param {number} slotMinutes 粒度（分钟）
 * @returns {Array<{seqNo:number, startTime:string, endTime:string}>}
 */
function buildSlotPlan(startTime, endTime, slotMinutes) {
  const startMin = datetime.timeToMinutes(startTime);
  const endMin = datetime.timeToMinutes(endTime);
  const count = Math.floor((endMin - startMin) / slotMinutes);
  const plan = [];
  for (let i = 0; i < count; i += 1) {
    plan.push({
      seqNo: i + 1,
      startTime: datetime.minutesToTime(startMin + i * slotMinutes),
      endTime: datetime.minutesToTime(startMin + (i + 1) * slotMinutes),
    });
  }
  return plan;
}

/** 号源行 -> 视图 */
function mapSchedule(row) {
  return {
    id: row.id,
    doctorId: row.doctor_id,
    doctorName: row.doctor_name || '',
    doctorTitle: row.doctor_title || '',
    departmentId: row.department_id,
    departmentName: row.department_name || '',
    workDate: row.work_date,
    weekday: datetime.weekdayCn(row.work_date),
    period: row.period,
    periodLabel: PERIOD_DEFAULT[row.period] ? PERIOD_DEFAULT[row.period].label : row.period,
    startTime: row.start_time,
    endTime: row.end_time,
    slotMinutes: row.slot_minutes,
    totalQuota: row.total_quota,
    status: row.status,
    availableCount: row.available_count === undefined ? undefined : Number(row.available_count),
    bookedCount: row.booked_count === undefined ? undefined : Number(row.booked_count),
    completedCount: row.completed_count === undefined ? undefined : Number(row.completed_count),
    createdAt: row.created_at,
  };
}

const SCHEDULE_SELECT = `SELECT s.*, u.real_name AS doctor_name, d.title AS doctor_title,
                                dept.name AS department_name
                         FROM schedules s
                         JOIN doctors d ON d.id = s.doctor_id
                         JOIN users u ON u.id = d.user_id
                         JOIN departments dept ON dept.id = s.department_id`;

/**
 * 为排班生成号源（内部函数，必须在事务内调用）
 * @param {object} schedule schedules 表新插入的行信息
 * @returns {number} 生成的号位数量
 */
function generateSlotsForSchedule(schedule) {
  const plan = buildSlotPlan(schedule.start_time, schedule.end_time, schedule.slot_minutes);
  assert(plan.length > 0, 'SCHEDULE_TIMESPAN_TOO_SHORT', '坐诊时间不足一个号位，请调整时间或缩小号源粒度');
  assert(
    plan.length <= MAX_SLOTS_PER_SCHEDULE,
    'SCHEDULE_SLOT_TOO_MANY',
    `单个排班最多 ${MAX_SLOTS_PER_SCHEDULE} 个号位，请检查时间设置`,
  );
  for (const item of plan) {
    db.run(
      `INSERT INTO slots (schedule_id, doctor_id, department_id, work_date, period, seq_no,
                          start_time, end_time, status, appointment_id, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'AVAILABLE', NULL, 0)`,
      schedule.id,
      schedule.doctor_id,
      schedule.department_id,
      schedule.work_date,
      schedule.period,
      item.seqNo,
      item.startTime,
      item.endTime,
    );
  }
  db.run('UPDATE schedules SET total_quota = ? WHERE id = ?', plan.length, schedule.id);
  return plan.length;
}

/**
 * 新建单个排班（管理员）
 * @param {{doctorId:number, workDate:string, period:string, startTime?:string,
 *          endTime?:string, slotMinutes?:number}} payload
 */
function create(payload, operator) {
  const doctorId = Number(payload.doctorId);
  const workDate = String(payload.workDate || '');
  const period = String(payload.period || 'AM');
  const slotMinutes = Number(payload.slotMinutes || 30);

  assert(datetime.isValidDate(workDate), 'DATE_INVALID', '排班日期格式应为 YYYY-MM-DD');
  assert(['AM', 'PM'].includes(period), 'PERIOD_INVALID', '班次只能是上午(AM)或下午(PM)');
  assert(workDate >= datetime.today(), 'DATE_PAST', '不能为已过去的日期排班');
  assert(slotMinutes >= 5 && slotMinutes <= 120 && slotMinutes % 5 === 0, 'SLOT_MINUTES_INVALID', '号源粒度需为 5~120 分钟且是 5 的倍数');

  const doctor = db.get(
    `SELECT d.*, u.real_name, dept.status AS dept_status FROM doctors d
     JOIN users u ON u.id = d.user_id JOIN departments dept ON dept.id = d.department_id
     WHERE d.id = ?`,
    doctorId,
  );
  assert(doctor, 'DOCTOR_NOT_FOUND', '医生不存在', 404);
  assert(doctor.dept_status === 'OPEN', 'DEPARTMENT_CLOSED', '该医生所属科室已停诊');
  assert(!db.get('SELECT id FROM schedules WHERE doctor_id = ? AND work_date = ? AND period = ?', doctorId, workDate, period),
    'SCHEDULE_EXISTS', '该医生当班次已有排班，不能重复排班');

  const startTime = String(payload.startTime || PERIOD_DEFAULT[period].start);
  const endTime = String(payload.endTime || PERIOD_DEFAULT[period].end);
  assert(datetime.isValidTime(startTime) && datetime.isValidTime(endTime), 'TIME_INVALID', '时间格式应为 HH:mm');
  assert(datetime.timeToMinutes(startTime) < datetime.timeToMinutes(endTime), 'TIME_ORDER_INVALID', '开始时间必须早于结束时间');

  const scheduleId = db.transaction(() => {
    const created = db.run(
      `INSERT INTO schedules (doctor_id, department_id, work_date, period, start_time, end_time,
                              slot_minutes, total_quota, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'OPEN', ?, ?)`,
      doctorId,
      doctor.department_id,
      workDate,
      period,
      startTime,
      endTime,
      slotMinutes,
      operator ? operator.id : null,
      db.nowIso(),
    );
    const id = Number(created.lastInsertRowid);
    generateSlotsForSchedule({
      id,
      doctor_id: doctorId,
      department_id: doctor.department_id,
      work_date: workDate,
      period,
      start_time: startTime,
      end_time: endTime,
      slot_minutes: slotMinutes,
    });
    return id;
  });

  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'SCHEDULE_CREATE',
    targetType: 'SCHEDULE',
    targetId: scheduleId,
    detail: `为 ${doctor.real_name} 新增排班 ${workDate} ${PERIOD_DEFAULT[period].label}`,
  });
  return detail(scheduleId);
}

/**
 * 批量生成排班（管理员"一键排班"）
 * 业务规则：
 *  1. 日期区间最长 31 天，不得包含已过去的日期；
 *  2. 同一医生同一天同一班次已存在排班时跳过（幂等，可重复点击）；
 *  3. 可选跳过周末（多数科室周末不开普通门诊）。
 * @param {{doctorIds:number[], from:string, to:string, periods:string[],
 *          slotMinutes?:number, skipWeekend?:boolean}} payload
 */
function batchGenerate(payload, operator) {
  const doctorIds = (payload.doctorIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const from = String(payload.from || '');
  const to = String(payload.to || '');
  const periods = (payload.periods && payload.periods.length ? payload.periods : ['AM', 'PM']).filter((p) =>
    ['AM', 'PM'].includes(p),
  );
  const slotMinutes = Number(payload.slotMinutes || 30);
  const skipWeekend = Boolean(payload.skipWeekend);

  assert(doctorIds.length > 0, 'PARAM_INVALID', '请至少选择一位医生');
  assert(datetime.isValidDate(from) && datetime.isValidDate(to), 'DATE_INVALID', '起止日期格式应为 YYYY-MM-DD');
  assert(from <= to, 'DATE_ORDER_INVALID', '开始日期不能晚于结束日期');
  assert(periods.length > 0, 'PERIOD_INVALID', '请至少选择一个班次');
  assert(datetime.dateRange(from, to).length <= 31, 'DATE_RANGE_TOO_LONG', '单次排班最多 31 天');

  const today = datetime.today();
  const startFrom = from < today ? today : from;
  const dates = datetime.dateRange(startFrom, to).filter((date) => {
    if (!skipWeekend) return true;
    const day = datetime.parseDate(date).getDay();
    return day !== 0 && day !== 6;
  });
  assert(dates.length > 0, 'DATE_RANGE_EMPTY', '所选区间内没有可排班日期（可能被周末过滤或已过期）');

  let createdCount = 0;
  let skippedCount = 0;
  const affected = [];

  db.transaction(() => {
    for (const doctorId of doctorIds) {
      const doctor = db.get(
        `SELECT d.*, u.real_name, dept.status AS dept_status FROM doctors d
         JOIN users u ON u.id = d.user_id JOIN departments dept ON dept.id = d.department_id
         WHERE d.id = ?`,
        doctorId,
      );
      if (!doctor || doctor.status !== 'ACTIVE' || doctor.dept_status !== 'OPEN') {
        skippedCount += dates.length * periods.length;
        continue;
      }
      for (const date of dates) {
        for (const period of periods) {
          const exists = db.get(
            'SELECT id FROM schedules WHERE doctor_id = ? AND work_date = ? AND period = ?',
            doctorId,
            date,
            period,
          );
          if (exists) {
            skippedCount += 1;
            continue;
          }
          const startTime = PERIOD_DEFAULT[period].start;
          const endTime = PERIOD_DEFAULT[period].end;
          const inserted = db.run(
            `INSERT INTO schedules (doctor_id, department_id, work_date, period, start_time, end_time,
                                    slot_minutes, total_quota, status, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'OPEN', ?, ?)`,
            doctorId,
            doctor.department_id,
            date,
            period,
            startTime,
            endTime,
            slotMinutes,
            operator ? operator.id : null,
            db.nowIso(),
          );
          const scheduleId = Number(inserted.lastInsertRowid);
          const slotCount = generateSlotsForSchedule({
            id: scheduleId,
            doctor_id: doctorId,
            department_id: doctor.department_id,
            work_date: date,
            period,
            start_time: startTime,
            end_time: endTime,
            slot_minutes: slotMinutes,
          });
          createdCount += 1;
          affected.push({ scheduleId, doctorName: doctor.real_name, date, period, slotCount });
        }
      }
    }
  });

  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'SCHEDULE_BATCH_GENERATE',
    targetType: 'SCHEDULE',
    detail: `批量排班 ${from}~${to}：新建 ${createdCount} 个班次，跳过 ${skippedCount} 个`,
  });
  return { created: createdCount, skipped: skippedCount, samples: affected.slice(0, 20) };
}

/** 查询排班列表 */
function list(filter = {}) {
  const where = [];
  const params = [];
  if (filter.doctorId) {
    where.push('s.doctor_id = ?');
    params.push(Number(filter.doctorId));
  }
  if (filter.departmentId) {
    where.push('s.department_id = ?');
    params.push(Number(filter.departmentId));
  }
  if (filter.from) {
    where.push('s.work_date >= ?');
    params.push(filter.from);
  }
  if (filter.to) {
    where.push('s.work_date <= ?');
    params.push(filter.to);
  }
  if (filter.status) {
    where.push('s.status = ?');
    params.push(filter.status);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db.all(
    `SELECT s.*, u.real_name AS doctor_name, d.title AS doctor_title,
            dept.name AS department_name, dept.sort_no AS dept_sort,
            (SELECT COUNT(*) FROM slots x WHERE x.schedule_id = s.id AND x.status = 'AVAILABLE') AS available_count,
            (SELECT COUNT(*) FROM slots x WHERE x.schedule_id = s.id AND x.status IN ('BOOKED','COMPLETED')) AS booked_count,
            (SELECT COUNT(*) FROM slots x WHERE x.schedule_id = s.id AND x.status = 'COMPLETED') AS completed_count
     FROM schedules s
     JOIN doctors d ON d.id = s.doctor_id
     JOIN users u ON u.id = d.user_id
     JOIN departments dept ON dept.id = s.department_id
     ${whereSql}
     ORDER BY s.work_date ASC, dept.sort_no ASC, s.period ASC, s.id ASC`,
    ...params,
  );
  return rows.map(mapSchedule);
}

/** 排班详情（含号位统计） */
function detail(scheduleId) {
  const row = db.get(
    `SELECT s.*, u.real_name AS doctor_name, d.title AS doctor_title, dept.name AS department_name,
            (SELECT COUNT(*) FROM slots x WHERE x.schedule_id = s.id AND x.status = 'AVAILABLE') AS available_count,
            (SELECT COUNT(*) FROM slots x WHERE x.schedule_id = s.id AND x.status IN ('BOOKED','COMPLETED')) AS booked_count,
            (SELECT COUNT(*) FROM slots x WHERE x.schedule_id = s.id AND x.status = 'COMPLETED') AS completed_count
     FROM schedules s
     JOIN doctors d ON d.id = s.doctor_id
     JOIN users u ON u.id = d.user_id
     JOIN departments dept ON dept.id = s.department_id
     WHERE s.id = ?`,
    scheduleId,
  );
  assert(row, 'SCHEDULE_NOT_FOUND', '排班不存在', 404);
  return mapSchedule(row);
}

/**
 * 停诊/复诊（管理员）。
 * 停诊时必须做三件事：
 *  1. 剩余可用号源置为 STOPPED，前台不再展示；
 *  2. 已预约的患者预约单自动取消并写入停诊原因（避免患者白跑）；
 *  3. 给每一位受影响患者推送停诊通知。
 * 这些步骤必须在同一事务内完成，否则会出现"号停了但患者不知道"的不一致。
 */
function setStatus(scheduleId, status, operator) {
  assert(['OPEN', 'STOPPED'].includes(status), 'SCHEDULE_STATUS_INVALID', '排班状态不合法');
  const schedule = db.get(`${SCHEDULE_SELECT} WHERE s.id = ?`, scheduleId);
  assert(schedule, 'SCHEDULE_NOT_FOUND', '排班不存在', 404);
  if (schedule.status === status) return detail(scheduleId);

  const result = db.transaction(() => {
    let cancelled = 0;
    if (status === 'STOPPED') {
      db.run(`UPDATE slots SET status = 'STOPPED', version = version + 1
              WHERE schedule_id = ? AND status = 'AVAILABLE'`, scheduleId);
      const booked = db.all(
        `SELECT a.*, u.real_name AS patient_name FROM appointments a
         JOIN users u ON u.id = a.patient_id
         WHERE a.schedule_id = ? AND a.status IN ('BOOKED', 'CHECKED_IN')`,
        scheduleId,
      );
      const nowStr = db.nowIso();
      for (const appt of booked) {
        db.run(
          `UPDATE appointments SET status = 'CANCELLED', cancelled_at = ?, cancel_reason = ?,
                  cancelled_by = ?, updated_at = ? WHERE id = ?`,
          nowStr,
          '医生停诊，系统自动取消',
          operator ? operator.id : null,
          nowStr,
          appt.id,
        );
        db.run(
          `UPDATE slots SET status = 'STOPPED', appointment_id = NULL, version = version + 1 WHERE id = ?`,
          appt.slot_id,
        );
        notification.push(appt.patient_id, {
          type: 'SCHEDULE_STOPPED',
          title: '停诊通知：您的预约已取消',
          content: `您原定 ${appt.work_date} ${appt.visit_start.slice(11, 16)} 的 ${schedule.department_name} ${schedule.doctor_name} 门诊因医生停诊取消，挂号费将原路退回，请重新预约。`,
          relatedId: appt.id,
        });
        cancelled += 1;
      }
    } else {
      db.run(`UPDATE slots SET status = 'AVAILABLE', version = version + 1
              WHERE schedule_id = ? AND status = 'STOPPED' AND appointment_id IS NULL`, scheduleId);
    }
    db.run('UPDATE schedules SET status = ? WHERE id = ?', status, scheduleId);
    return { cancelled };
  });

  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: status === 'STOPPED' ? 'SCHEDULE_STOP' : 'SCHEDULE_OPEN',
    targetType: 'SCHEDULE',
    targetId: scheduleId,
    detail: `${status === 'STOPPED' ? '停诊' : '恢复'} ${schedule.work_date} ${schedule.doctor_name} ${
      PERIOD_DEFAULT[schedule.period].label
    }${result.cancelled ? `，自动取消 ${result.cancelled} 个预约` : ''}`,
  });
  return { ...detail(scheduleId), autoCancelled: result.cancelled };
}

module.exports = {
  create,
  batchGenerate,
  list,
  detail,
  setStatus,
  buildSlotPlan,
  PERIOD_DEFAULT,
  mapSchedule,
  SCHEDULE_SELECT,
};
