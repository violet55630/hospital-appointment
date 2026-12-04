'use strict';
/**
 * 公共查询路由（无需登录即可访问，供首页与选号页使用）：
 * 科室、医生、号源检索、医生号源日历、系统参数。
 */
const express = require('express');
const { ok } = require('../utils/response');
const departmentService = require('../services/departmentService');
const doctorService = require('../services/doctorService');
const slotService = require('../services/slotService');
const settingService = require('../services/settingService');
const datetime = require('../utils/datetime');

const router = express.Router();

/** GET /api/meta —— 前台初始化所需的公共配置 */
router.get('/meta', (req, res) => {
  ok(res, {
    hospitalName: settingService.getString('hospital_name'),
    today: datetime.today(),
    rules: {
      bookingMaxDays: settingService.getNumber('booking_max_days'),
      cancelDeadlineHours: settingService.getNumber('cancel_deadline_hours'),
      maxPerDay: settingService.getNumber('max_active_per_patient_per_day'),
      maxTotal: settingService.getNumber('max_active_per_patient_total'),
    },
  });
});

/** GET /api/departments —— 科室列表（默认只返回开放科室） */
router.get('/departments', (req, res) => {
  const list = departmentService.list({
    status: req.query.status || 'OPEN',
    keyword: req.query.keyword || '',
    today: datetime.today(),
  });
  ok(res, list);
});

/** GET /api/departments/:id —— 科室详情 */
router.get('/departments/:id', (req, res) => {
  ok(res, departmentService.detail(Number(req.params.id)));
});

/** GET /api/doctors —— 医生列表（可按科室、关键字筛选） */
router.get('/doctors', (req, res) => {
  const list = doctorService.list({
    departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
    keyword: req.query.keyword || '',
    status: 'ACTIVE',
  });
  ok(res, list);
});

/** GET /api/doctors/:id —— 医生详情（含未来 7 天排班摘要） */
router.get('/doctors/:id', (req, res) => {
  ok(res, doctorService.detail(Number(req.params.id)));
});

/** GET /api/doctors/:id/calendar —— 医生号源日历 */
router.get('/doctors/:id/calendar', (req, res) => {
  ok(
    res,
    slotService.calendar({
      doctorId: Number(req.params.id),
      from: req.query.from,
      to: req.query.to,
    }),
  );
});

/**
 * GET /api/slots/search —— 号源检索
 * 支持 departmentId / doctorId / date / dateFrom / dateTo / period / level / onlyAvailable
 */
router.get('/slots/search', (req, res) => {
  const list = slotService.search({
    departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
    doctorId: req.query.doctorId ? Number(req.query.doctorId) : undefined,
    date: req.query.date || '',
    dateFrom: req.query.dateFrom || '',
    dateTo: req.query.dateTo || '',
    period: req.query.period || '',
    level: req.query.level || '',
    onlyAvailable: req.query.onlyAvailable === 'false' ? false : true,
    maxDays: settingService.getNumber('booking_max_days'),
  });
  ok(res, list);
});

/** GET /api/schedules/:id/slots —— 某班次的号位明细（选号栅格） */
router.get('/schedules/:id/slots', (req, res) => {
  ok(res, slotService.bySchedule(Number(req.params.id), { mask: true }));
});

/** GET /api/doctors/:id/schedules —— 医生排班列表（前台展示出诊安排） */
router.get('/doctors/:id/schedules', (req, res) => {
  const scheduleService = require('../services/scheduleService');
  const today = datetime.today();
  ok(
    res,
    scheduleService.list({
      doctorId: Number(req.params.id),
      from: req.query.from || today,
      to: req.query.to || datetime.addDays(today, 6),
    }),
  );
});

module.exports = router;
