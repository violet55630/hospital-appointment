'use strict';
/**
 * 站内通知路由（三类角色通用）。
 */
const express = require('express');
const { ok } = require('../utils/response');
const notificationService = require('../services/notificationService');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

/** GET /api/notifications —— 我的通知 */
router.get('/', (req, res) => {
  ok(res, {
    list: notificationService.list(req.user.id, {
      onlyUnread: req.query.onlyUnread === 'true',
      limit: Number(req.query.limit) || 50,
    }),
    unread: notificationService.unreadCount(req.user.id),
  });
});

/** GET /api/notifications/unread-count —— 未读数（顶栏红点） */
router.get('/unread-count', (req, res) => {
  ok(res, { unread: notificationService.unreadCount(req.user.id) });
});

/** POST /api/notifications/:id/read —— 标记单条已读 */
router.post('/:id/read', (req, res) => {
  ok(res, { updated: notificationService.markRead(req.user.id, Number(req.params.id)) });
});

/** POST /api/notifications/read-all —— 全部已读 */
router.post('/read-all', (req, res) => {
  ok(res, { updated: notificationService.markAllRead(req.user.id) });
});

module.exports = router;
