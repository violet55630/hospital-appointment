'use strict';
/**
 * 预约挂号服务（FR-09 预约挂号 / FR-12 取消预约，以及医生端接诊流转）。
 *
 * 本模块是整个系统的核心，集中处理三类问题：
 *  1）并发安全：号源占用使用「BEGIN IMMEDIATE 事务 + CAS 条件更新 + 部分唯一索引」三重保护；
 *  2）业务规则：预约时间窗、每日预约上限、同一医生不重复挂号、取消截止时间；
 *  3）状态一致性：预约单状态机与号源状态机必须同步迁移（见报告图3-8）。
 */
const db = require('../db');
const { BizError, assert } = require('../utils/bizError');
const datetime = require('../utils/datetime');
const settingService = require('./settingService');
const notification = require('./notificationService');
const audit = require('./auditService');
const recordService = require('./recordService');
const { maskPhone } = require('../utils/mask');
const { PERIOD_DEFAULT } = require('./scheduleService');

/** 预约单状态中文名 */
const STATUS_LABEL = {
  BOOKED: '待就诊',
  CHECKED_IN: '就诊中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  NO_SHOW: '爽约',
};

/** 占用号源的"有效"状态集合（用于每日上限、重复挂号校验） */
const ACTIVE_STATUS_SQL = "('BOOKED','CHECKED_IN')";

const APPT_SELECT = `SELECT a.*, pu.real_name AS patient_name, pu.phone AS patient_phone,
                            pu.gender AS patient_gender,
                            du.real_name AS doctor_name, d.title AS doctor_title,
                            dept.name AS department_name, dept.location AS department_location,
                            r.id AS record_id
                     FROM appointments a
                     JOIN users pu ON pu.id = a.patient_id
                     JOIN doctors d ON d.id = a.doctor_id
                     JOIN users du ON du.id = d.user_id
                     JOIN departments dept ON dept.id = a.department_id
                     LEFT JOIN medical_records r ON r.appointment_id = a.id`;

/**
 * 预约单行 -> 视图
 * @param {object} row
 * @param {{mask?:boolean, cancelDeadlineHours?:number, nowStr?:string}} options
 */
function mapAppointment(row, options = {}) {
  if (!row) return null;
  const nowStr = options.nowStr || datetime.now();
  const deadlineHours = Number.isFinite(options.cancelDeadlineHours) ? options.cancelDeadlineHours : 2;
  const remainHours = datetime.diffHours(nowStr, row.visit_start);
  const isActive = row.status === 'BOOKED';
  return {
    id: row.id,
    appointmentNo: row.appointment_no,
    patientId: row.patient_id,
    patientName: row.patient_name || '',
    patientPhone: row.patient_phone ? (options.mask ? maskPhone(row.patient_phone) : row.patient_phone) : '',
    patientGender: row.patient_gender || '',
    doctorId: row.doctor_id,
    doctorName: row.doctor_name || '',
    doctorTitle: row.doctor_title || '',
    departmentId: row.department_id,
    departmentName: row.department_name || '',
    departmentLocation: row.department_location || '',
    scheduleId: row.schedule_id,
    slotId: row.slot_id,
    workDate: row.work_date,
    weekday: datetime.weekdayCn(row.work_date),
    period: row.period,
    periodLabel: PERIOD_DEFAULT[row.period] ? PERIOD_DEFAULT[row.period].label : row.period,
    seqNo: row.seq_no,
    visitStart: row.visit_start,
    visitEnd: row.visit_end,
    visitTimeLabel: `${String(row.visit_start).slice(11, 16)} - ${String(row.visit_end).slice(11, 16)}`,
    fee: row.fee,
    status: row.status,
    statusLabel: STATUS_LABEL[row.status] || row.status,
    source: row.source,
    sourceLabel: row.source === 'COUNTER' ? '窗口挂号' : '线上预约',
    remark: row.remark || '',
    hasRecord: Boolean(row.record_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    checkedInAt: row.checked_in_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason || '',
    // 前端按钮可用性：避免前端重复实现业务规则
    canCancel: isActive && remainHours >= deadlineHours,
    canCheckIn: isActive && row.work_date === datetime.today(),
    canComplete: row.status === 'CHECKED_IN',
    canMarkNoShow: isActive && datetime.compareDateTime(nowStr, row.visit_start) >= 0,
  };
}

/** 读取当前业务规则（一次请求内只查一次，避免逐行查库） */
function readRules() {
  return {
    bookingMaxDays: settingService.getNumber('booking_max_days') || 7,
    cancelDeadlineHours: settingService.getNumber('cancel_deadline_hours'),
    maxPerDay: settingService.getNumber('max_active_per_patient_per_day') || 2,
    maxTotal: settingService.getNumber('max_active_per_patient_total') || 5,
    autoNoShow: settingService.getNumber('auto_noshow') === 1,
  };
}

/** 生成挂号单号：GH + 就诊日期(8) + '-' + 当日流水号(4)，如 GH20251206-0007 */
function nextAppointmentNo(workDate) {
  const prefix = `GH${String(workDate).replace(/-/g, '')}-`;
  const row = db.get(
    'SELECT appointment_no FROM appointments WHERE appointment_no LIKE ? ORDER BY appointment_no DESC LIMIT 1',
    `${prefix}%`,
  );
  let seq = 1;
  if (row && row.appointment_no) {
    const tail = Number(row.appointment_no.slice(prefix.length));
    if (Number.isFinite(tail)) seq = tail + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

/**
 * 预约挂号（患者自助 / 管理员代约）
 *
 * 并发控制要点：
 *  - BEGIN IMMEDIATE 先取得数据库写锁，杜绝"两个请求同时读到 AVAILABLE"；
 *  - 占号语句带 status='AVAILABLE' 条件（CAS），changes 必须为 1；
 *  - appointments 上的部分唯一索引兜底，即使前两层失效也不会出现一号两单。
 *
 * @param {{patientId:number, slotId:number, remark?:string, source?:string,
 *          operator?:{id:number,username:string,role:string}, ip?:string}} payload
 */
function book(payload) {
  const patientId = Number(payload.patientId);
  const slotId = Number(payload.slotId);
  assert(Number.isInteger(patientId) && patientId > 0, 'PARAM_INVALID', '缺少就诊人信息');
  assert(Number.isInteger(slotId) && slotId > 0, 'SLOT_NOT_FOUND', '请选择要预约的号源');

  const rules = readRules();
  const today = datetime.today();
  const nowStr = datetime.now();

  const appointmentId = db.transaction(() => {
    const patient = db.get("SELECT * FROM users WHERE id = ? AND role = 'PATIENT'", patientId);
    assert(patient, 'PATIENT_NOT_FOUND', '就诊人不存在', 404);
    assert(patient.status === 'ACTIVE', 'ACCOUNT_DISABLED', '该账号已被停用，无法预约', 403);

    const slot = db.get(
      `SELECT s.*, sch.status AS schedule_status, sch.slot_minutes,
              d.status AS doctor_status, d.consult_fee, d.title AS doctor_title,
              du.real_name AS doctor_name, dept.name AS department_name, dept.status AS dept_status
       FROM slots s
       JOIN schedules sch ON sch.id = s.schedule_id
       JOIN doctors d ON d.id = s.doctor_id
       JOIN users du ON du.id = d.user_id
       JOIN departments dept ON dept.id = s.department_id
       WHERE s.id = ?`,
      slotId,
    );
    assert(slot, 'SLOT_NOT_FOUND', '号源不存在', 404);
    assert(slot.status === 'AVAILABLE', 'SLOT_UNAVAILABLE', '该号源已被预约，请选择其它号源');
    assert(slot.schedule_status === 'OPEN', 'SCHEDULE_STOPPED', '该医生该班次已停诊，请选择其它号源');
    assert(slot.doctor_status === 'ACTIVE', 'DOCTOR_LEAVE', '该医生暂不出诊');
    assert(slot.dept_status === 'OPEN', 'DEPARTMENT_CLOSED', '该科室已停诊，暂不开放预约');

    // ---- 规则1：预约时间窗（今天起 N 天内，且号源开诊时刻未过）----
    assert(slot.work_date >= today, 'SLOT_EXPIRED', '该号源就诊日期已过，无法预约');
    const latestDate = datetime.addDays(today, rules.bookingMaxDays - 1);
    assert(
      slot.work_date <= latestDate,
      'BOOKING_WINDOW_EXCEEDED',
      `仅支持预约 ${rules.bookingMaxDays} 天内的号源（最晚 ${latestDate}）`,
    );
    const visitStart = datetime.combine(slot.work_date, slot.start_time);
    const visitEnd = datetime.combine(slot.work_date, slot.end_time);
    assert(
      datetime.compareDateTime(visitStart, nowStr) > 0,
      'SLOT_EXPIRED',
      '该号源就诊时间已过，无法预约',
    );

    // ---- 规则2：同一患者每日有效预约上限 ----
    const sameDay = db.get(
      `SELECT COUNT(*) AS c FROM appointments WHERE patient_id = ? AND work_date = ?
       AND status IN ${ACTIVE_STATUS_SQL}`,
      patientId,
      slot.work_date,
    ).c;
    assert(
      sameDay < rules.maxPerDay,
      'DAILY_LIMIT_EXCEEDED',
      `同一就诊人每天最多预约 ${rules.maxPerDay} 个号源，请先取消其它预约`,
    );

    // ---- 规则3：同时持有的有效预约总量上限 ----
    const activeTotal = db.get(
      `SELECT COUNT(*) AS c FROM appointments WHERE patient_id = ? AND status IN ${ACTIVE_STATUS_SQL}`,
      patientId,
    ).c;
    assert(
      activeTotal < rules.maxTotal,
      'ACTIVE_LIMIT_EXCEEDED',
      `最多同时持有 ${rules.maxTotal} 个待就诊预约，请先就医或取消`,
    );

    // ---- 规则4：同一天同一医生不重复挂号 ----
    const dup = db.get(
      `SELECT id, appointment_no FROM appointments WHERE patient_id = ? AND doctor_id = ?
       AND work_date = ? AND status IN ${ACTIVE_STATUS_SQL}`,
      patientId,
      slot.doctor_id,
      slot.work_date,
    );
    assert(!dup, 'DUPLICATE_APPOINTMENT', '当天已预约该医生，请勿重复挂号');

    // ---- 写单 + 占号 ----
    const appointmentNo = nextAppointmentNo(slot.work_date);
    const inserted = db.run(
      `INSERT INTO appointments (appointment_no, patient_id, doctor_id, department_id, schedule_id, slot_id,
                                 work_date, period, seq_no, visit_start, visit_end, fee, status, source,
                                 remark, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BOOKED', ?, ?, ?, ?)`,
      appointmentNo,
      patientId,
      slot.doctor_id,
      slot.department_id,
      slot.schedule_id,
      slotId,
      slot.work_date,
      slot.period,
      slot.seq_no,
      visitStart,
      visitEnd,
      slot.consult_fee,
      payload.source === 'COUNTER' ? 'COUNTER' : 'APP',
      String(payload.remark || ''),
      nowStr,
      nowStr,
    );
    const newId = Number(inserted.lastInsertRowid);

    const cas = db.run(
      `UPDATE slots SET status = 'BOOKED', appointment_id = ?, version = version + 1
       WHERE id = ? AND status = 'AVAILABLE'`,
      newId,
      slotId,
    );
    // 极端并发下（多进程/多实例）CAS 失败：整笔事务回滚，提示用户重新选号
    if (cas.changes !== 1) {
      throw new BizError('SLOT_UNAVAILABLE', '该号源刚被其他患者抢走，请重新选择号源');
    }

    notification.push(patientId, {
      type: 'APPOINTMENT_CREATED',
      title: '预约挂号成功',
      content: `您已成功预约 ${slot.work_date}（${datetime.weekdayCn(slot.work_date)}）${slot.start_time}-${slot.end_time} ${slot.department_name} ${slot.doctor_name} 医生的号源，挂号单号 ${appointmentNo}，请提前 15 分钟到达 ${slot.department_name} 候诊区。`,
      relatedId: newId,
    });

    audit.record({
      userId: payload.operator ? payload.operator.id : patientId,
      username: payload.operator ? payload.operator.username : patient.username,
      role: payload.operator ? payload.operator.role : 'PATIENT',
      action: 'APPOINTMENT_CREATE',
      targetType: 'APPOINTMENT',
      targetId: newId,
      detail: `${patient.real_name} 预约 ${slot.department_name} ${slot.doctor_name} ${slot.work_date} ${slot.start_time}（单号 ${appointmentNo}）`,
      ip: payload.ip,
    });

    return newId;
  });

  return getDetail(appointmentId, { role: 'ADMIN' });
}

/**
 * 取消预约（患者自助 / 管理员代取消）。
 * 取消后号源立即释放回号源池，可被其他患者预约。
 * @param {{appointmentId:number, userId:number, role:string, reason?:string,
 *          username?:string, ip?:string}} payload
 */
function cancel(payload) {
  const appointmentId = Number(payload.appointmentId);
  const rules = readRules();
  const nowStr = datetime.now();

  db.transaction(() => {
    const appt = db.get('SELECT * FROM appointments WHERE id = ?', appointmentId);
    assert(appt, 'APPOINTMENT_NOT_FOUND', '预约单不存在', 404);

    // 权限：患者只能取消自己的预约；医生只能取消自己的患者预约；管理员不受限
    if (payload.role === 'PATIENT') {
      assert(appt.patient_id === payload.userId, 'FORBIDDEN', '无权操作他人的预约单', 403);
    } else if (payload.role === 'DOCTOR') {
      const doctor = db.get('SELECT id FROM doctors WHERE user_id = ?', payload.userId);
      assert(doctor && doctor.id === appt.doctor_id, 'FORBIDDEN', '无权操作该预约单', 403);
    }

    assert(appt.status === 'BOOKED', 'CANCEL_STATUS_INVALID', `当前状态为「${STATUS_LABEL[appt.status]}」，无法取消`);
    const hoursLeft = datetime.diffHours(nowStr, appt.visit_start);
    if (payload.role !== 'ADMIN') {
      assert(
        hoursLeft >= rules.cancelDeadlineHours,
        'CANCEL_DEADLINE_PASSED',
        `就诊前 ${rules.cancelDeadlineHours} 小时内不可自助取消，如需退号请联系导诊台`,
      );
    }

    db.run(
      `UPDATE appointments SET status = 'CANCELLED', cancelled_at = ?, cancel_reason = ?,
              cancelled_by = ?, updated_at = ? WHERE id = ? AND status = 'BOOKED'`,
      nowStr,
      String(payload.reason || (payload.role === 'PATIENT' ? '患者自助取消' : '管理员代取消')),
      payload.userId,
      nowStr,
      appointmentId,
    );
    // 释放号源：只有当前仍被本单占用时才置回可约，避免误放他人号源
    db.run(
      `UPDATE slots SET status = 'AVAILABLE', appointment_id = NULL, version = version + 1
       WHERE id = ? AND appointment_id = ? AND status = 'BOOKED'`,
      appt.slot_id,
      appointmentId,
    );

    notification.push(appt.patient_id, {
      type: 'APPOINTMENT_CANCELLED',
      title: '预约已取消',
      content: `您 ${appt.work_date} ${String(appt.visit_start).slice(11, 16)} 的预约（单号 ${appt.appointment_no}）已取消，号源已释放。`,
      relatedId: appointmentId,
    });

    audit.record({
      userId: payload.userId,
      username: payload.username,
      role: payload.role,
      action: 'APPOINTMENT_CANCEL',
      targetType: 'APPOINTMENT',
      targetId: appointmentId,
      detail: `取消预约 ${appt.appointment_no}（${appt.work_date} ${String(appt.visit_start).slice(11, 16)}）`,
      ip: payload.ip,
    });
  });

  return getDetail(appointmentId, { role: 'ADMIN' });
}

/** 医生接诊叫号：待就诊 -> 就诊中 */
function checkIn({ appointmentId, userId, role, username, ip }) {
  const nowStr = datetime.now();
  db.transaction(() => {
    const appt = db.get('SELECT * FROM appointments WHERE id = ?', appointmentId);
    assert(appt, 'APPOINTMENT_NOT_FOUND', '预约单不存在', 404);
    if (role === 'DOCTOR') {
      const doctor = db.get('SELECT id FROM doctors WHERE user_id = ?', userId);
      assert(doctor && doctor.id === appt.doctor_id, 'FORBIDDEN', '只能叫号自己诊室的号源', 403);
    }
    assert(appt.status === 'BOOKED', 'CHECKIN_STATUS_INVALID', `当前状态为「${STATUS_LABEL[appt.status]}」，不能叫号`);
    assert(appt.work_date === datetime.today(), 'CHECKIN_DATE_INVALID', '只能在就诊当日叫号');
    const cas = db.run(
      `UPDATE appointments SET status = 'CHECKED_IN', checked_in_at = ?, updated_at = ?
       WHERE id = ? AND status = 'BOOKED'`,
      nowStr,
      nowStr,
      appointmentId,
    );
    assert(cas.changes === 1, 'CHECKIN_STATUS_INVALID', '预约单状态已变化，请刷新后重试');
    audit.record({
      userId,
      username,
      role,
      action: 'APPOINTMENT_CHECKIN',
      targetType: 'APPOINTMENT',
      targetId: appointmentId,
      detail: `叫号接诊 ${appt.appointment_no}`,
      ip,
    });
  });
  return getDetail(appointmentId, { role: 'ADMIN' });
}

/**
 * 完成就诊：就诊中 -> 已完成，同时写入病历并通知患者。
 * @param {{appointmentId:number, userId:number, role:string, username?:string,
 *          record:object, ip?:string}} payload
 */
function complete(payload) {
  const nowStr = datetime.now();
  const recordId = db.transaction(() => {
    const appt = db.get('SELECT * FROM appointments WHERE id = ?', payload.appointmentId);
    assert(appt, 'APPOINTMENT_NOT_FOUND', '预约单不存在', 404);
    if (payload.role === 'DOCTOR') {
      const doctor = db.get('SELECT id FROM doctors WHERE user_id = ?', payload.userId);
      assert(doctor && doctor.id === appt.doctor_id, 'FORBIDDEN', '只能为自己的患者填写病历', 403);
    }
    assert(
      appt.status === 'CHECKED_IN',
      'COMPLETE_STATUS_INVALID',
      `当前状态为「${STATUS_LABEL[appt.status]}」，请先叫号接诊再完成就诊`,
    );
    const newRecordId = recordService.createForAppointment({
      appointment: appt,
      record: payload.record || {},
      operator: { id: payload.userId, username: payload.username, role: payload.role },
    });
    db.run(
      `UPDATE appointments SET status = 'COMPLETED', completed_at = ?, updated_at = ?
       WHERE id = ? AND status = 'CHECKED_IN'`,
      nowStr,
      nowStr,
      payload.appointmentId,
    );
    db.run(
      `UPDATE slots SET status = 'COMPLETED', version = version + 1 WHERE id = ? AND status = 'BOOKED'`,
      appt.slot_id,
    );
    notification.push(appt.patient_id, {
      type: 'APPOINTMENT_COMPLETED',
      title: '就诊完成，病历已生成',
      content: `您在 ${appt.work_date} 的门诊已完成，诊断与用药建议已写入电子病历，可在"我的病历"中查看。`,
      relatedId: payload.appointmentId,
    });
    audit.record({
      userId: payload.userId,
      username: payload.username,
      role: payload.role,
      action: 'APPOINTMENT_COMPLETE',
      targetType: 'APPOINTMENT',
      targetId: payload.appointmentId,
      detail: `完成就诊 ${appt.appointment_no}，生成病历 #${newRecordId}`,
      ip: payload.ip,
    });
    return newRecordId;
  });
  return { appointment: getDetail(payload.appointmentId, { role: 'ADMIN' }), recordId };
}

/** 标记爽约：待就诊 -> 爽约（仅在就诊时间开始后允许） */
function markNoShow({ appointmentId, userId, role, username, ip }) {
  const nowStr = datetime.now();
  db.transaction(() => {
    const appt = db.get('SELECT * FROM appointments WHERE id = ?', appointmentId);
    assert(appt, 'APPOINTMENT_NOT_FOUND', '预约单不存在', 404);
    if (role === 'DOCTOR') {
      const doctor = db.get('SELECT id FROM doctors WHERE user_id = ?', userId);
      assert(doctor && doctor.id === appt.doctor_id, 'FORBIDDEN', '只能处理自己诊室的号源', 403);
    }
    assert(appt.status === 'BOOKED', 'NOSHOW_STATUS_INVALID', `当前状态为「${STATUS_LABEL[appt.status]}」，不能标记爽约`);
    assert(
      datetime.compareDateTime(nowStr, appt.visit_start) >= 0,
      'NOSHOW_TOO_EARLY',
      '就诊时间尚未开始，不能标记爽约',
    );
    db.run(
      `UPDATE appointments SET status = 'NO_SHOW', updated_at = ? WHERE id = ? AND status = 'BOOKED'`,
      nowStr,
      appointmentId,
    );
    db.run(`UPDATE slots SET status = 'NO_SHOW', version = version + 1 WHERE id = ? AND status = 'BOOKED'`, appt.slot_id);
    notification.push(appt.patient_id, {
      type: 'APPOINTMENT_NOSHOW',
      title: '预约已过期（爽约）',
      content: `您 ${appt.work_date} ${String(appt.visit_start).slice(11, 16)} 的预约未按时就诊，已记为爽约。累计爽约将影响后续预约。`,
      relatedId: appointmentId,
    });
    audit.record({
      userId,
      username,
      role,
      action: 'APPOINTMENT_NOSHOW',
      targetType: 'APPOINTMENT',
      targetId: appointmentId,
      detail: `标记爽约 ${appt.appointment_no}`,
      ip,
    });
  });
  return getDetail(appointmentId, { role: 'ADMIN' });
}

/**
 * 过期预约自动结算（系统级作业，服务启动时与管理员手动触发时执行）。
 * 规则：就诊日已过且仍处于"待就诊/就诊中"的预约记为爽约，同时释放对应号源状态。
 * @returns {{noShow:number}}
 */
function sweepExpired() {
  const rules = readRules();
  if (!rules.autoNoShow) return { noShow: 0 };
  const today = datetime.today();
  const expired = db.all(
    `SELECT * FROM appointments WHERE work_date < ? AND status IN ${ACTIVE_STATUS_SQL}`,
    today,
  );
  if (expired.length === 0) return { noShow: 0 };
  const nowStr = datetime.now();
  db.transaction(() => {
    for (const appt of expired) {
      db.run(
        `UPDATE appointments SET status = 'NO_SHOW', updated_at = ? WHERE id = ? AND status IN ${ACTIVE_STATUS_SQL}`,
        nowStr,
        appt.id,
      );
      db.run(`UPDATE slots SET status = 'NO_SHOW', version = version + 1 WHERE id = ? AND status = 'BOOKED'`, appt.slot_id);
      notification.push(appt.patient_id, {
        type: 'APPOINTMENT_NOSHOW',
        title: '预约已过期（爽约）',
        content: `您 ${appt.work_date} 的预约 ${appt.appointment_no} 因未按时就诊已被记为爽约。`,
        relatedId: appt.id,
      });
    }
  });
  audit.record({
    action: 'SYSTEM_SWEEP_NOSHOW',
    role: 'SYSTEM',
    username: 'system',
    detail: `自动结算爽约 ${expired.length} 条`,
  });
  return { noShow: expired.length };
}

/** 预约单详情（含病历摘要），带访问控制 */
function getDetail(appointmentId, viewer = {}) {
  const row = db.get(`${APPT_SELECT} WHERE a.id = ?`, appointmentId);
  assert(row, 'APPOINTMENT_NOT_FOUND', '预约单不存在', 404);
  // 访问控制：viewer 可能来自中间件（req.user.id）或服务内部调用（userId），两种键都接受
  const viewerId = viewer.userId === undefined ? viewer.id : viewer.userId;
  if (viewer.role === 'PATIENT') {
    assert(row.patient_id === viewerId, 'FORBIDDEN', '无权查看他人的预约单', 403);
  } else if (viewer.role === 'DOCTOR') {
    const doctor = db.get('SELECT id FROM doctors WHERE user_id = ?', viewerId);
    assert(doctor && doctor.id === row.doctor_id, 'FORBIDDEN', '无权查看该预约单', 403);
  }
  const rules = readRules();
  const data = mapAppointment(row, { cancelDeadlineHours: rules.cancelDeadlineHours, mask: false });
  if (row.record_id) {
    data.record = recordService.detail(row.record_id, { role: 'ADMIN' });
  }
  return data;
}

/** 患者"我的预约"列表 */
function listMine(patientId, filter = {}) {
  const rules = readRules();
  const where = ['a.patient_id = ?'];
  const params = [Number(patientId)];
  if (filter.status) {
    where.push('a.status = ?');
    params.push(filter.status);
  }
  const rows = db.all(`${APPT_SELECT} WHERE ${where.join(' AND ')} ORDER BY a.visit_start DESC LIMIT 100`, ...params);
  return rows.map((row) => mapAppointment(row, { cancelDeadlineHours: rules.cancelDeadlineHours }));
}

/**
 * 医生工作台：某日预约队列（按状态分组，供医生叫号、写病历）
 * @param {number} doctorId
 * @param {{date?:string, status?:string}} filter
 */
function listForDoctor(doctorId, filter = {}) {
  const rules = readRules();
  const date = filter.date || datetime.today();
  const where = ['a.doctor_id = ?', 'a.work_date = ?'];
  const params = [Number(doctorId), date];
  if (filter.status) {
    where.push('a.status = ?');
    params.push(filter.status);
  }
  const rows = db.all(
    `${APPT_SELECT} WHERE ${where.join(' AND ')} ORDER BY a.period DESC, a.seq_no ASC`,
    ...params,
  );
  const list = rows.map((row) => mapAppointment(row, { cancelDeadlineHours: rules.cancelDeadlineHours }));
  return {
    date,
    weekday: datetime.weekdayCn(date),
    list,
    stats: {
      total: list.length,
      waiting: list.filter((r) => r.status === 'BOOKED').length,
      inProgress: list.filter((r) => r.status === 'CHECKED_IN').length,
      completed: list.filter((r) => r.status === 'COMPLETED').length,
      noShow: list.filter((r) => r.status === 'NO_SHOW').length,
      cancelled: list.filter((r) => r.status === 'CANCELLED').length,
    },
  };
}

/** 管理员：全量预约查询（支持按状态、日期、科室、医生、关键字过滤 + 分页） */
function listAll(filter = {}) {
  const rules = readRules();
  const where = [];
  const params = [];
  if (filter.status) {
    where.push('a.status = ?');
    params.push(filter.status);
  }
  if (filter.date) {
    where.push('a.work_date = ?');
    params.push(filter.date);
  } else {
    if (filter.from) {
      where.push('a.work_date >= ?');
      params.push(filter.from);
    }
    if (filter.to) {
      where.push('a.work_date <= ?');
      params.push(filter.to);
    }
  }
  if (filter.departmentId) {
    where.push('a.department_id = ?');
    params.push(Number(filter.departmentId));
  }
  if (filter.doctorId) {
    where.push('a.doctor_id = ?');
    params.push(Number(filter.doctorId));
  }
  if (filter.keyword) {
    where.push('(a.appointment_no LIKE ? OR pu.real_name LIKE ? OR pu.phone LIKE ?)');
    const like = `%${filter.keyword}%`;
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const pageNo = Math.max(1, Number(filter.pageNo) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(filter.pageSize) || 15));
  const total = db.get(
    `SELECT COUNT(*) AS c FROM appointments a JOIN users pu ON pu.id = a.patient_id ${whereSql}`,
    ...params,
  ).c;
  const rows = db.all(
    `${APPT_SELECT} ${whereSql} ORDER BY a.visit_start DESC, a.id DESC LIMIT ? OFFSET ?`,
    ...params,
    pageSize,
    (pageNo - 1) * pageSize,
  );
  return {
    list: rows.map((row) => mapAppointment(row, { cancelDeadlineHours: rules.cancelDeadlineHours, mask: true })),
    total,
    pageNo,
    pageSize,
  };
}

module.exports = {
  book,
  cancel,
  checkIn,
  complete,
  markNoShow,
  sweepExpired,
  getDetail,
  listMine,
  listForDoctor,
  listAll,
  mapAppointment,
  STATUS_LABEL,
  readRules,
  nextAppointmentNo,
};
