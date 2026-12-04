'use strict';
/**
 * 进程入口：初始化数据库 -> 结算过期预约 -> 启动 HTTP 服务。
 * 首次运行时（库中无管理员账号）自动写入演示数据，保证 `npm start` 即可演示。
 */
const config = require('./config');
const db = require('./db');
const settingService = require('./services/settingService');
const appointmentService = require('./services/appointmentService');
const { createApp } = require('./app');
const { seed, isEmpty } = require('./db/seed');

function bootstrap() {
  settingService.ensureDefaults();
  if (isEmpty()) {
    console.log('[boot] 检测到空数据库，正在写入演示数据……');
    const summary = seed({ force: false, silent: true });
    console.log(
      `[boot] 演示数据已就绪：科室 ${summary.departments} 个、医生 ${summary.doctors} 名、` +
        `排班 ${summary.schedules} 条、号源 ${summary.slots} 个`,
    );
  }
  const swept = appointmentService.sweepExpired();
  if (swept.noShow > 0) console.log(`[boot] 已自动结算过期预约 ${swept.noShow} 条为爽约`);
}

bootstrap();

const app = createApp();
const server = app.listen(config.port, () => {
  console.log('──────────────────────────────────────────────');
  console.log(`  医院预约挂号系统已启动`);
  console.log(`  访问地址: http://127.0.0.1:${config.port}`);
  console.log(`  数据库  : ${config.dbFile}`);
  console.log(`  运行环境: ${config.env}`);
  console.log('  演示账号: admin / Admin@123、doctor1001 / Doctor@123、patient01 / Patient@123');
  console.log('──────────────────────────────────────────────');
});

/** 优雅退出：关闭连接后释放数据库句柄 */
function shutdown(signal) {
  console.log(`\n[server] 收到 ${signal}，正在关闭……`);
  server.close(() => {
    db.closeDb();
    process.exit(0);
  });
  // 兜底：5 秒内未关闭则强制退出
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (err) => {
  console.error('[server] 未捕获异常:', err);
});
process.on('unhandledRejection', (err) => {
  console.error('[server] 未处理的 Promise 拒绝:', err);
});

module.exports = { server, app };
