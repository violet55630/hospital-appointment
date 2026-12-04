'use strict';
/**
 * 患者端业务路由：预约挂号、取消预约、我的预约、我的病历。
 */
const express = require('express');
const { ok } = require('../utils/response');
const appointmentService = require('../services/appointmentService');
const recordService = require('../services/recordService');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

/** POST /api/appointments —— 预约挂号（核心写操作，含并发控制） */
router.post('/appointments', authenticate, requireRole('PATIENT'), (req, res) => {
  const appointment = appointmentService.book({
    patientId: req.user.id,
    slotId: Number(req.body.slotId),
    remark: req.body.remark,
    source: 'APP',
    operator: req.user,
    ip: req.ip,
  });
  ok(res, appointment, '预约成功');
});

/** GET /api/appointments/mine —— 我的预约列表 */
router.get('/appointments/mine', authenticate, requireRole('PATIENT'), (req, res) => {
  ok(res, appointmentService.listMine(req.user.id, { status: req.query.status || '' }));
});

/** GET /api/appointments/:id —— 预约详情（含病历摘要） */
router.get('/appointments/:id', authenticate, (req, res) => {
  const viewer = req.user.role === 'PATIENT' ? req.user : req.user;
  ok(res, appointmentService.getDetail(Number(req.params.id), viewer));
});

/** POST /api/appointments/:id/cancel —— 取消预约（时间窗校验） */
router.post('/appointments/:id/cancel', authenticate, requireRole('PATIENT'), (req, res) => {
  const appointment = appointmentService.cancel({
    appointmentId: Number(req.params.id),
    userId: req.user.id,
    role: 'PATIENT',
    username: req.user.username,
    reason: req.body && req.body.reason,
    ip: req.ip,
  });
  ok(res, appointment, '预约已取消');
});

/** GET /api/records/mine —— 我的病历列表 */
router.get('/records/mine', authenticate, requireRole('PATIENT'), (req, res) => {
  ok(res, recordService.listMine(req.user.id, { keyword: req.query.keyword || '' }));
});

/** GET /api/records/:id —— 病历详情 */
router.get('/records/:id', authenticate, (req, res) => {
  ok(res, recordService.detail(Number(req.params.id), req.user));
});

module.exports = router;
