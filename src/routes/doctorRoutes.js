'use strict';
/**
 * 医生端业务路由：工作台、叫号接诊、填写病历、完成就诊、爽约处理、个人统计。
 */
const express = require('express');
const { ok } = require('../utils/response');
const appointmentService = require('../services/appointmentService');
const recordService = require('../services/recordService');
const scheduleService = require('../services/scheduleService');
const reportService = require('../services/reportService');
const datetime = require('../utils/datetime');
const { authenticate, requireDoctor } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, requireDoctor);

/** GET /api/doctor/workbench —— 工作台：某日预约队列与统计 */
router.get('/workbench', (req, res) => {
  ok(res, appointmentService.listForDoctor(req.user.doctorId, { date: req.query.date || '' }));
});

/** GET /api/doctor/schedule —— 我的排班 */
router.get('/schedule', (req, res) => {
  const today = datetime.today();
  ok(
    res,
    scheduleService.list({
      doctorId: req.user.doctorId,
      from: req.query.from || today,
      to: req.query.to || datetime.addDays(today, 13),
    }),
  );
});

/** POST /api/doctor/appointments/:id/checkin —— 叫号接诊 */
router.post('/appointments/:id/checkin', (req, res) => {
  const appointment = appointmentService.checkIn({
    appointmentId: Number(req.params.id),
    userId: req.user.id,
    role: 'DOCTOR',
    username: req.user.username,
    ip: req.ip,
  });
  ok(res, appointment, '已叫号，患者进入就诊中');
});

/** POST /api/doctor/appointments/:id/complete —— 完成就诊并生成病历 */
router.post('/appointments/:id/complete', (req, res) => {
  const result = appointmentService.complete({
    appointmentId: Number(req.params.id),
    userId: req.user.id,
    role: 'DOCTOR',
    username: req.user.username,
    record: req.body || {},
    ip: req.ip,
  });
  ok(res, result, '就诊已完成，病历已生成');
});

/** POST /api/doctor/appointments/:id/no-show —— 标记爽约 */
router.post('/appointments/:id/no-show', (req, res) => {
  const appointment = appointmentService.markNoShow({
    appointmentId: Number(req.params.id),
    userId: req.user.id,
    role: 'DOCTOR',
    username: req.user.username,
    ip: req.ip,
  });
  ok(res, appointment, '已标记为爽约');
});

/** GET /api/doctor/records —— 我开具的病历 */
router.get('/records', (req, res) => {
  ok(res, recordService.listByDoctor(req.user.doctorId, { keyword: req.query.keyword || '' }));
});

/** GET /api/doctor/stats —— 我的工作量统计 */
router.get('/stats', (req, res) => {
  const from = req.query.from || datetime.addDays(datetime.today(), -6);
  const to = req.query.to || datetime.today();
  const all = reportService.byDoctor({ from, to });
  const mine = all.find((item) => item.doctorId === req.user.doctorId) || {
    doctorId: req.user.doctorId,
    doctorName: req.user.realName,
    total: 0,
    completed: 0,
    noShow: 0,
    revenue: 0,
    completionRate: 0,
  };
  ok(res, { ...mine, trend: reportService.dailyTrend({ from, to }) });
});

module.exports = router;
