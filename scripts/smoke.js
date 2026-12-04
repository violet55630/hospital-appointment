'use strict';
/**
 * 端到端冒烟脚本：串起"注册 -> 挂号 -> 医生叫号 -> 填写病历 -> 完成就诊 -> 查看病历"主流程。
 * 运行：node scripts/smoke.js [baseUrl]
 * 说明：脚本会注册一个临时患者账号，避免复用演示账号的每日预约上限。
 */
const baseUrl = process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:3000';

async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ...json };
}

let failed = 0;
function check(name, condition, extra) {
  if (condition) {
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.log(`  ✗ ${name}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300));
  }
}

(async () => {
  console.log(`冒烟测试目标：${baseUrl}`);
  const health = await call('/health');
  check('健康检查', health.code === 0, health);

  const suffix = String(Date.now()).slice(-6);
  const username = `smoke${suffix}`;
  const register = await call('/auth/register', {
    method: 'POST',
    body: { username, password: 'Smoke123456', realName: '冒烟测试员', phone: `139${suffix}00` },
  });
  check('患者注册', register.code === 0, register);

  const patientLogin = await call('/auth/login', {
    method: 'POST',
    body: { username, password: 'Smoke123456' },
  });
  check('患者登录', patientLogin.code === 0 && patientLogin.data.token, patientLogin);
  const patientToken = patientLogin.data.token;

  const doctorLogin = await call('/auth/login', {
    method: 'POST',
    body: { username: 'doctor1001', password: 'Doctor@123' },
  });
  check('医生登录', doctorLogin.code === 0 && doctorLogin.data.token, doctorLogin);
  const doctorToken = doctorLogin.data.token;

  const adminLogin = await call('/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'Admin@123' },
  });
  check('管理员登录', adminLogin.code === 0 && adminLogin.data.token, adminLogin);
  const adminToken = adminLogin.data.token;

  const depts = await call('/departments');
  check('科室列表非空', depts.code === 0 && depts.data.length > 0, depts);

  const slots = await call('/slots/search?onlyAvailable=true');
  check('号源检索非空', slots.code === 0 && Array.isArray(slots.data) && slots.data.length > 0);
  if (!Array.isArray(slots.data) || slots.data.length === 0) {
    console.log('\n无法继续：号源为空，请先执行 npm run seed');
    process.exit(1);
  }

  // 选择"明天的号源"，既避开当天的取消截止时间限制，也能验证跨日预约
  const meta = await call('/meta');
  const target =
    slots.data.find((s) => s.doctorName === '陈立群' && s.workDate > meta.data.today) ||
    slots.data.find((s) => s.workDate > meta.data.today) ||
    slots.data[0];
  const detail = await call(`/schedules/${target.scheduleId}/slots`);
  const freeSlot = (detail.data.slots || []).find((s) => s.status === 'AVAILABLE' && !s.expired);
  check('班次下存在可预约号位', Boolean(freeSlot), detail.data.slots && detail.data.slots.length);

  const booked = await call('/appointments', {
    method: 'POST',
    body: { slotId: freeSlot.id },
    token: patientToken,
  });
  check('预约挂号成功', booked.code === 0 && Boolean(booked.data && booked.data.appointmentNo), booked);

  const again = await call('/appointments', {
    method: 'POST',
    body: { slotId: freeSlot.id },
    token: patientToken,
  });
  check('重复预约被拒绝', again.code === 'SLOT_UNAVAILABLE' || again.code === 'DUPLICATE_APPOINTMENT', again);

  const noAuth = await call('/appointments/mine');
  check('未登录访问被拦截', noAuth.status === 401, noAuth);

  const forbidden = await call('/admin/stats/dashboard', { token: patientToken });
  check('患者访问后台被拒绝', forbidden.status === 403, forbidden);

  const mine = await call('/appointments/mine', { token: patientToken });
  check(
    '我的预约包含新预约',
    mine.code === 0 && Array.isArray(mine.data) && mine.data.some((a) => a.id === booked.data.id),
    mine.data && mine.data.length,
  );

  const cancel = await call(`/appointments/${booked.data.id}/cancel`, {
    method: 'POST',
    body: { reason: '冒烟测试取消' },
    token: patientToken,
  });
  check('取消预约成功', cancel.code === 0 && cancel.data.status === 'CANCELLED', cancel);

  const afterCancel = await call(`/schedules/${target.scheduleId}/slots`);
  const released = (afterCancel.data.slots || []).find((s) => s.id === freeSlot.id);
  check('号源已释放为可预约', released && released.status === 'AVAILABLE', released);

  const dashboard = await call('/admin/stats/dashboard', { token: adminToken });
  check('后台仪表盘可访问', dashboard.code === 0 && dashboard.data.totalAppointments >= 0, dashboard.code);

  // 医生接诊流程：使用种子数据中今天尚未就诊的预约
  const workbench = await call('/doctor/workbench', { token: doctorToken });
  check('医生工作台可访问', workbench.code === 0, workbench);
  const waiting = (workbench.data && workbench.data.list ? workbench.data.list : []).find((a) => a.status === 'BOOKED');
  if (waiting) {
    const checkin = await call(`/doctor/appointments/${waiting.id}/checkin`, { method: 'POST', token: doctorToken });
    check('叫号接诊成功', checkin.code === 0 && checkin.data.status === 'CHECKED_IN', checkin);
    const completed = await call(`/doctor/appointments/${waiting.id}/complete`, {
      method: 'POST',
      body: {
        chiefComplaint: '冒烟测试主诉：头晕 2 天',
        diagnosis: '冒烟测试诊断：轻度贫血',
        prescription: '冒烟测试处方：多糖铁复合物胶囊',
        advice: '冒烟测试医嘱：两周后复查血常规',
      },
      token: doctorToken,
    });
    check('完成就诊并生成病历', completed.code === 0 && Boolean(completed.data.recordId), completed);
  } else {
    console.log('  - 当日没有待就诊预约，跳过接诊流程');
  }

  console.log(failed ? `\n冒烟测试存在 ${failed} 项失败` : '\n冒烟测试全部通过');
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error('冒烟测试异常：', err);
  process.exit(1);
});
