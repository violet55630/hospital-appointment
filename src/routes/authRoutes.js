'use strict';
/**
 * 认证路由：注册、登录、个人资料、口令修改。
 */
const express = require('express');
const { ok } = require('../utils/response');
const authService = require('../services/authService');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

/** POST /api/auth/register —— 患者自助注册 */
router.post('/register', (req, res) => {
  const user = authService.register({ ...req.body, ip: req.ip });
  ok(res, user, '注册成功，请登录');
});

/** POST /api/auth/login —— 三类角色统一登录入口 */
router.post('/login', (req, res) => {
  const result = authService.login({ ...req.body, ip: req.ip });
  ok(res, result, '登录成功');
});

/** GET /api/auth/me —— 获取当前登录用户（刷新页面后恢复会话） */
router.get('/me', authenticate, (req, res) => {
  const user = authService.toPublicUser(authService.findById(req.user.id), {
    withDoctor: req.user.role === 'DOCTOR',
  });
  ok(res, user);
});

/** PUT /api/auth/profile —— 修改个人资料 */
router.put('/profile', authenticate, (req, res) => {
  const user = authService.updateProfile(req.user.id, req.body);
  ok(res, user, '资料已更新');
});

/** PUT /api/auth/password —— 修改登录口令 */
router.put('/password', authenticate, (req, res) => {
  authService.changePassword(req.user.id, req.body);
  ok(res, true, '口令修改成功，请使用新口令重新登录');
});

module.exports = router;
