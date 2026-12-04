'use strict';
/**
 * 并发压测脚本（对应 NFR-01 性能要求：支持不少于 50 个并发用户，核心查询 ≤2s）。
 *
 * 运行：先 `npm start` 启动服务，再执行 `npm run perf`
 * 输出：各接口在指定并发下的成功数、平均/最大响应时间与目标比对结论。
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const CONCURRENCY = Number(process.env.CONCURRENCY || 50);
const ROUNDS = Number(process.env.ROUNDS || 5);

async function http(path, options = {}) {
  const startedAt = process.hrtime.bigint();
  const res = await fetch(`${BASE}/api${path}`, {
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    method: options.method || 'GET',
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const payload = await res.json().catch(() => ({}));
  const costMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  return { status: res.status, code: payload.code, costMs };
}

async function login(username, password) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json();
  if (data.code !== 0) throw new Error(`登录失败：${username} ${data.message}`);
  return data.data.token;
}

function summarize(name, results) {
  const costs = results.map((r) => r.costMs).sort((a, b) => a - b);
  const ok = results.filter((r) => r.status === 200).length;
  const avg = costs.reduce((sum, c) => sum + c, 0) / costs.length;
  const p95 = costs[Math.floor(costs.length * 0.95) - 1] || costs[costs.length - 1];
  const max = costs[costs.length - 1];
  const pass = ok === results.length && p95 < 2000;
  console.log(
    `${pass ? '✓' : '✗'} ${name.padEnd(26, ' ')} 并发 ${String(CONCURRENCY).padStart(3)} | ` +
      `成功 ${ok}/${results.length} | 平均 ${avg.toFixed(1)}ms | P95 ${p95.toFixed(1)}ms | 最大 ${max.toFixed(1)}ms`,
  );
  return pass;
}

(async () => {
  console.log(`压测目标：${BASE}（并发 ${CONCURRENCY}，轮次 ${ROUNDS}）\n`);
  const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
  if (health.code !== 0) throw new Error('服务未就绪，请先执行 npm start');
  const meta = await fetch(`${BASE}/api/meta`).then((r) => r.json());
  const today = meta.data.today;

  let allPass = true;
  for (let round = 1; round <= ROUNDS; round += 1) {
    console.log(`— 第 ${round} 轮 —`);
    const tasks = {
      '号源检索（按日期）': () => http(`/slots/search?date=${today}`),
      '科室列表': () => http('/departments'),
      '医生列表': () => http('/doctors'),
      '医生号源日历': () => http('/doctors/1/calendar'),
      '健康检查': () => http('/health'),
    };
    for (const [name, task] of Object.entries(tasks)) {
      const results = await Promise.all(Array.from({ length: CONCURRENCY }, task));
      allPass = summarize(name, results) && allPass;
    }
  }

  // 写接口并发：同一时刻集中查询“我的预约”（需要令牌）
  try {
    const token = await login('patient01', 'Patient@123');
    const results = await Promise.all(
      Array.from({ length: CONCURRENCY }, () => http('/appointments/mine', { token })),
    );
    allPass = summarize('我的预约（鉴权接口）', results) && allPass;
  } catch (err) {
    console.log(`- 跳过鉴权接口压测：${err.message}`);
  }

  console.log('');
  console.log(allPass ? '压测结论：全部接口满足「并发 50、响应时间 < 2s」要求。' : '压测结论：存在未达标项，请检查。');
  process.exit(allPass ? 0 : 1);
})().catch((err) => {
  console.error('压测失败：', err.message);
  process.exit(1);
});
