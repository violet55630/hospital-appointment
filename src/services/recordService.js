'use strict';
/**
 * 电子病历服务（对应 FR-10 就诊记录管理）。
 * 病历由接诊医生在"完成就诊"时一次性写入，患者只能查看，管理员可审计查看。
 * 病历与预约单一对一，因此写入前必须确认该预约单尚未生成病历。
 */
const db = require('../db');
const { assert } = require('../utils/bizError');
const audit = require('./auditService');
const datetime = require('../utils/datetime');
const { PERIOD_DEFAULT } = require('./scheduleService');

const RECORD_SELECT = `SELECT r.*, pu.real_name AS patient_name, pu.gender AS patient_gender,
                              pu.phone AS patient_phone, pu.birth_date AS patient_birth,
                              du.real_name AS doctor_name, d.title AS doctor_title,
                              dept.name AS department_name,
                              a.appointment_no, a.work_date, a.period, a.seq_no,
                              a.visit_start, a.visit_end, a.fee
                       FROM medical_records r
                       JOIN users pu ON pu.id = r.patient_id
                       JOIN doctors d ON d.id = r.doctor_id
                       JOIN users du ON du.id = d.user_id
                       JOIN departments dept ON dept.id = d.department_id
                       JOIN appointments a ON a.id = r.appointment_id`;

function mapRecord(row) {
  if (!row) return null;
  const age = row.patient_birth ? calcAge(row.patient_birth) : null;
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    appointmentNo: row.appointment_no || '',
    patientId: row.patient_id,
    patientName: row.patient_name || '',
    patientGender: row.patient_gender || '',
    patientAge: age,
    doctorId: row.doctor_id,
    doctorName: row.doctor_name || '',
    doctorTitle: row.doctor_title || '',
    departmentName: row.department_name || '',
    workDate: row.work_date,
    weekday: row.work_date ? datetime.weekdayCn(row.work_date) : '',
    periodLabel: PERIOD_DEFAULT[row.period] ? PERIOD_DEFAULT[row.period].label : row.period,
    seqNo: row.seq_no,
    visitTimeLabel: row.visit_start
      ? `${String(row.visit_start).slice(11, 16)} - ${String(row.visit_end).slice(11, 16)}`
      : '',
    fee: row.fee,
    chiefComplaint: row.chief_complaint || '',
    presentIllness: row.present_illness || '',
    diagnosis: row.diagnosis || '',
    prescription: row.prescription || '',
    advice: row.advice || '',
    followUpDate: row.follow_up_date || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 由出生日期计算年龄 */
function calcAge(birthDate) {
  const birth = datetime.parseDate(birthDate);
  const nowDate = new Date();
  let age = nowDate.getFullYear() - birth.getFullYear();
  const beforeBirthday =
    nowDate.getMonth() < birth.getMonth() ||
    (nowDate.getMonth() === birth.getMonth() && nowDate.getDate() < birth.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 ? age : null;
}

/** 校验病历内容 */
function validateRecord(record) {
  const diagnosis = String(record.diagnosis || '').trim();
  const chiefComplaint = String(record.chiefComplaint || '').trim();
  assert(diagnosis.length >= 2 && diagnosis.length <= 200, 'DIAGNOSIS_INVALID', '诊断结论需为 2~200 个字符');
  assert(chiefComplaint.length <= 500, 'CHIEF_COMPLAINT_TOO_LONG', '主诉不得超过 500 个字符');
  assert(String(record.presentIllness || '').length <= 1000, 'PRESENT_ILLNESS_TOO_LONG', '现病史不得超过 1000 个字符');
  assert(String(record.prescription || '').length <= 2000, 'PRESCRIPTION_TOO_LONG', '处方不得超过 2000 个字符');
  assert(String(record.advice || '').length <= 1000, 'ADVICE_TOO_LONG', '医嘱不得超过 1000 个字符');
  if (record.followUpDate) {
    assert(datetime.isValidDate(record.followUpDate), 'FOLLOWUP_DATE_INVALID', '复诊日期格式应为 YYYY-MM-DD');
  }
  return { diagnosis, chiefComplaint };
}

/**
 * 为预约单生成病历（必须在调用方事务内执行）
 * @param {{appointment:object, record:object, operator:object}} params
 * @returns {number} 病历 id
 */
function createForAppointment({ appointment, record, operator }) {
  const existing = db.get('SELECT id FROM medical_records WHERE appointment_id = ?', appointment.id);
  assert(!existing, 'RECORD_EXISTS', '该预约单已生成病历，不能重复提交');
  validateRecord(record);
  const now = db.nowIso();
  const inserted = db.run(
    `INSERT INTO medical_records (appointment_id, patient_id, doctor_id, chief_complaint, present_illness,
                                  diagnosis, prescription, advice, follow_up_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    appointment.id,
    appointment.patient_id,
    appointment.doctor_id,
    String(record.chiefComplaint || '').trim(),
    String(record.presentIllness || '').trim(),
    String(record.diagnosis).trim(),
    String(record.prescription || '').trim(),
    String(record.advice || '').trim(),
    record.followUpDate || null,
    now,
    now,
  );
  const recordId = Number(inserted.lastInsertRowid);
  audit.record({
    userId: operator && operator.id,
    username: operator && operator.username,
    role: operator && operator.role,
    action: 'RECORD_CREATE',
    targetType: 'RECORD',
    targetId: recordId,
    detail: `为 ${appointment.appointment_no} 生成病历`,
  });
  return recordId;
}

/** 查看病历详情（带访问控制：患者本人 / 接诊医生 / 管理员） */
function detail(recordId, viewer = {}) {
  const row = db.get(`${RECORD_SELECT} WHERE r.id = ?`, recordId);
  assert(row, 'RECORD_NOT_FOUND', '病历不存在', 404);
  const viewerId = viewer.userId === undefined ? viewer.id : viewer.userId;
  if (viewer.role === 'PATIENT') {
    assert(row.patient_id === viewerId, 'FORBIDDEN', '无权查看他人病历', 403);
  } else if (viewer.role === 'DOCTOR') {
    const doctor = db.get('SELECT id FROM doctors WHERE user_id = ?', viewerId);
    assert(doctor && doctor.id === row.doctor_id, 'FORBIDDEN', '无权查看其他医生的病历', 403);
  }
  return mapRecord(row);
}

/** 患者"我的病历"列表 */
function listMine(patientId, { keyword } = {}) {
  const params = [Number(patientId)];
  let extra = '';
  if (keyword) {
    extra = ' AND (r.diagnosis LIKE ? OR dept.name LIKE ? OR du.real_name LIKE ?)';
    const like = `%${keyword}%`;
    params.push(like, like, like);
  }
  return db
    .all(`${RECORD_SELECT} WHERE r.patient_id = ?${extra} ORDER BY r.created_at DESC LIMIT 100`, ...params)
    .map(mapRecord);
}

/** 医生查看自己开具的病历 */
function listByDoctor(doctorId, { keyword } = {}) {
  const params = [Number(doctorId)];
  let extra = '';
  if (keyword) {
    extra = ' AND (r.diagnosis LIKE ? OR pu.real_name LIKE ? OR a.appointment_no LIKE ?)';
    const like = `%${keyword}%`;
    params.push(like, like, like);
  }
  return db
    .all(`${RECORD_SELECT} WHERE r.doctor_id = ?${extra} ORDER BY r.created_at DESC LIMIT 100`, ...params)
    .map(mapRecord);
}

/** 按预约单查询病历 */
function findByAppointment(appointmentId) {
  const row = db.get(`${RECORD_SELECT} WHERE r.appointment_id = ?`, appointmentId);
  return mapRecord(row);
}

module.exports = {
  createForAppointment,
  detail,
  listMine,
  listByDoctor,
  findByAppointment,
  mapRecord,
  calcAge,
};
