'use strict';
/**
 * 路由汇总：/api 下的所有子路由在此挂载，app.js 只依赖此文件。
 */
const express = require('express');
const authRoutes = require('./authRoutes');
const catalogRoutes = require('./catalogRoutes');
const patientRoutes = require('./patientRoutes');
const doctorRoutes = require('./doctorRoutes');
const adminRoutes = require('./adminRoutes');
const notificationRoutes = require('./notificationRoutes');

const router = express.Router();

router.get('/health', (req, res) => {
  res.json({ code: 0, message: 'ok', data: { status: 'UP', time: new Date().toISOString() } });
});

router.use('/auth', authRoutes);
router.use('/', catalogRoutes);
router.use('/', patientRoutes);
router.use('/doctor', doctorRoutes);
router.use('/admin', adminRoutes);
router.use('/notifications', notificationRoutes);

module.exports = router;
