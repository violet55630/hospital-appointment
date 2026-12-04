'use strict';
/**
 * Express 应用装配（与进程启动分离，便于测试中直接拿到 app 实例）。
 * 分层：静态资源 -> REST 接口 -> 统一 404 -> 统一异常处理。
 */
const path = require('node:path');
const express = require('express');
const config = require('./config');
const apiRoutes = require('./routes');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');

/**
 * 创建应用实例
 * @param {{serveStatic?:boolean, accessLog?:boolean}} options
 * @returns {import('express').Express}
 */
function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  // 基础安全响应头（课程 NFR-06 安全性要求的最小实现）
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  // 访问日志：仅记录路径与耗时，不打印口令等敏感字段
  if (options.accessLog !== false && config.accessLog) {
    app.use((req, res, next) => {
      const startedAt = Date.now();
      res.on('finish', () => {
        const cost = Date.now() - startedAt;
        if (req.originalUrl !== '/api/health') {
          console.log(
            `[http] ${req.method} ${req.originalUrl} -> ${res.statusCode} ${cost}ms ${req.user ? req.user.username : '-'}`,
          );
        }
      });
      next();
    });
  }

  app.use('/api', apiRoutes);

  if (options.serveStatic !== false) {
    app.use(
      express.static(config.publicDir, {
        index: false,
        maxAge: config.env === 'production' ? '7d' : 0,
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    // 前端为单页应用，非接口路径统一回退到 index.html
    app.get(/^\/(?!api\/).*/, (req, res, next) => {
      res.sendFile(path.join(config.publicDir, 'index.html'), (err) => {
        if (err) next(err);
      });
    });
  }

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
