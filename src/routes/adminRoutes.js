'use strict';
/**
 * 管理员后台路由：科室、医生、排班、号源、预约、账号、统计、日志、参数。
 * 全部接口统一要求 ADMIN 角色，并在写操作中记录审计日志。
 */
const express = require('express');
const { ok } = require('../utils/response');
const { authenticate, requireRole } = require('../middleware/auth');
const departmentService = require('../services/departmentService');
const doctorService = require('../services/doctorService');
const scheduleService = require('../services/scheduleService');
const slotService = require('../services/slotService');
const appointmentService = require('../services/appointmentService');
const reportService = require('../services/reportService');
const userService = require('../services/userService');
const settingService = require('../services/settingService');
const auditService = require('../services/auditService');

const router = express.Router();
router.use(authenticate, requireRole('ADMIN'));

/* ------------------------------- 科室管理 ------------------------------- */
router.get('/departments', (req, res) => {
  ok(res, departmentService.list({ status: req.query.status || '', keyword: req.query.keyword || '' }));
});
router.post('/departments', (req, res) => {
  ok(res, departmentService.create(req.body, req.user), '科室已创建');
});
router.put('/departments/:id', (req, res) => {
  ok(res, departmentService.update(Number(req.params.id), req.body, req.user), '科室已更新');
});
router.delete('/departments/:id', (req, res) => {
  departmentService.remove(Number(req.params.id), req.user);
  ok(res, true, '科室已删除');
});

/* ------------------------------- 医生管理 ------------------------------- */
router.get('/doctors', (req, res) => {
  ok(res, doctorService.list({ departmentId: req.query.departmentId || undefined, keyword: req.query.keyword || '', status: req.query.status || '' }));
});
router.post('/doctors', (req, res) => {
  ok(res, doctorService.create(req.body, req.user), '医生已创建');
});
router.put('/doctors/:id', (req, res) => {
  ok(res, doctorService.update(Number(req.params.id), req.body, req.user), '医生信息已更新');
});
router.post('/doctors/:id/reset-password', (req, res) => {
  doctorService.resetPassword(Number(req.params.id), req.body.newPassword, req.user);
  ok(res, true, '医生登录口令已重置');
});

/* ------------------------------- 排班管理 ------------------------------- */
router.get('/schedules', (req, res) => {
  ok(
    res,
    scheduleService.list({
      doctorId: req.query.doctorId || undefined,
      departmentId: req.query.departmentId || undefined,
      from: req.query.from || '',
      to: req.query.to || '',
      status: req.query.status || '',
    }),
  );
});
router.post('/schedules', (req, res) => {
  ok(res, scheduleService.create(req.body, req.user), '排班已创建');
});
router.post('/schedules/batch', (req, res) => {
  ok(res, scheduleService.batchGenerate(req.body, req.user), '批量排班完成');
});
router.put('/schedules/:id/status', (req, res) => {
  ok(res, scheduleService.setStatus(Number(req.params.id), req.body.status, req.user), '排班状态已更新');
});
/* ------------------------------- 号源管理 ------------------------------- */
router.get('/schedules/:id/slots', (req, res) => {
  ok(res, slotService.bySchedule(Number(req.params.id)));
});
router.put('/slots/:id/stop', (req, res) => {
  slotService.stop(Number(req.params.id), req.user);
  ok(res, true, '号源已停用');
});
router.put('/slots/:id/restore', (req, res) => {
  slotService.restore(Number(req.params.id), req.user);
  ok(res, true, '号源已恢复');
});

/* ------------------------------- 预约管理 ------------------------------- */
router.get('/appointments', (req, res) => {
  ok(
    res,
    appointmentService.listAll({
      status: req.query.status || '',
      date: req.query.date || '',
      from: req.query.from || '',
      to: req.query.to || '',
      departmentId: req.query.departmentId || undefined,
      doctorId: req.query.doctorId || undefined,
      keyword: req.query.keyword || '',
      pageNo: req.query.pageNo,
      pageSize: req.query.pageSize,
    }),
  );
});
router.get('/appointments/:id', (req, res) => {
  ok(res, appointmentService.getDetail(Number(req.params.id), req.user));
});
/** 窗口挂号：管理员为指定患者代约 */
router.post('/appointments', (req, res) => {
  ok(
    res,
    appointmentService.book({
      patientId: Number(req.body.patientId),
      slotId: Number(req.body.slotId),
      remark: req.body.remark,
      source: 'COUNTER',
      operator: req.user,
      ip: req.ip,
    }),
    '窗口挂号成功',
  );
});
router.post('/appointments/:id/cancel', (req, res) => {
  ok(
    res,
    appointmentService.cancel({
      appointmentId: Number(req.params.id),
      userId: req.user.id,
      role: 'ADMIN',
      username: req.user.username,
      reason: req.body && req.body.reason,
      ip: req.ip,
    }),
    '预约已取消，号源已释放',
  );
});

/* ------------------------------- 账号管理 ------------------------------- */
router.get('/users', (req, res) => {
  ok(
    res,
    userService.list({
      role: req.query.role || '',
      status: req.query.status || '',
      keyword: req.query.keyword || '',
      pageNo: req.query.pageNo,
      pageSize: req.query.pageSize,
    }),
  );
});
router.put('/users/:id/status', (req, res) => {
  ok(res, userService.setStatus(Number(req.params.id), req.body.status, req.user), '账号状态已更新');
});
router.post('/users/:id/reset-password', (req, res) => {
  userService.resetPassword(Number(req.params.id), req.body.newPassword, req.user);
  ok(res, true, '账号口令已重置');
});

/* ------------------------------- 统计报表 ------------------------------- */
router.get('/stats/dashboard', (req, res) => {
  ok(res, reportService.dashboard());
});
router.get('/stats/overview', (req, res) => {
  ok(res, reportService.overview({ from: req.query.from, to: req.query.to }));
});
router.get('/stats/departments', (req, res) => {
  ok(res, reportService.byDepartment({ from: req.query.from, to: req.query.to }));
});
router.get('/stats/doctors', (req, res) => {
  ok(res, reportService.byDoctor({ from: req.query.from, to: req.query.to }));
});
router.get('/stats/trend', (req, res) => {
  ok(res, reportService.dailyTrend({ from: req.query.from, to: req.query.to }));
});
router.get('/stats/distribution', (req, res) => {
  ok(res, reportService.statusDistribution({ from: req.query.from, to: req.query.to }));
});

/* ------------------------------- 日志与参数 ------------------------------- */
router.get('/logs', (req, res) => {
  ok(
    res,
    auditService.query({
      action: req.query.action || '',
      role: req.query.role || '',
      keyword: req.query.keyword || '',
      pageNo: req.query.pageNo,
      pageSize: req.query.pageSize,
    }),
  );
});
router.get('/settings', (req, res) => {
  ok(res, settingService.getAll());
});
router.put('/settings', (req, res) => {
  settingService.updateMany(req.body && req.body.values ? req.body.values : req.body, req.user.id);
  auditService.record({
    userId: req.user.id,
    username: req.user.username,
    role: req.user.role,
    action: 'SETTINGS_UPDATE',
    targetType: 'SETTINGS',
    detail: `更新系统参数：${Object.keys((req.body && req.body.values) || req.body || {}).join(',')}`,
  });
  ok(res, settingService.getAll(), '系统参数已保存');
});

/* ------------------------------- 系统维护 ------------------------------- */
/** 手动触发过期预约结算（爽约清理） */
router.post('/system/sweep', (req, res) => {
  ok(res, appointmentService.sweepExpired(), '过期预约结算完成');
});

module.exports = router;
