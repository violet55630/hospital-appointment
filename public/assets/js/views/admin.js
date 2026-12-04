/**
 * 管理后台：概览、科室、医生、排班、预约、账号、日志、系统参数。
 * 各功能以左侧导航切换（数据驱动渲染），保证单页面内完成全部后台操作。
 */
import { api, ApiError } from '../api.js';
import { state } from '../store.js';
import {
  esc,
  qs,
  qsa,
  toast,
  modal,
  confirmDialog,
  money,
  statusPill,
  emptyState,
  skeletonRows,
  formValues,
  withBusy,
} from '../ui.js';
import { lineChart, barChart, donutChart, CHART_COLORS } from '../charts.js';
import { wideLayout, pageHead, errorPanel } from './common.js';

const SECTIONS = [
  { key: 'overview', idx: '01', label: '运营概览' },
  { key: 'departments', idx: '02', label: '科室管理' },
  { key: 'doctors', idx: '03', label: '医生管理' },
  { key: 'schedules', idx: '04', label: '排班与号源' },
  { key: 'appointments', idx: '05', label: '预约管理' },
  { key: 'users', idx: '06', label: '账号管理' },
  { key: 'logs', idx: '07', label: '审计日志' },
  { key: 'settings', idx: '08', label: '系统参数' },
];

export default async function renderAdmin(view, params, query) {
  const today = state.meta ? state.meta.today : '';
  let active = SECTIONS.some((s) => s.key === query.tab) ? query.tab : 'overview';

  view.innerHTML = wideLayout(`
      ${pageHead({
        index: '08',
        title: '门诊管理后台',
        desc: '科室与医生档案、排班与号源、挂号与账号、审计与参数配置，全流程在一个工作台内完成。',
        actions: `<button class="btn btn-ghost btn-sm" id="btn-sweep" type="button">结算过期预约</button>`,
      })}
      <div class="admin-layout">
        <nav class="side-nav" id="admin-nav">
          <div class="sn-group">Operations</div>
          ${SECTIONS.map(
            (s) => `<button data-section="${s.key}" class="${active === s.key ? 'is-active' : ''}" type="button">
              <span>${s.label}</span><span class="sn-idx">${s.idx}</span>
            </button>`,
          ).join('')}
        </nav>
        <div class="admin-body" id="admin-body">${skeletonRows(5)}</div>
      </div>
    `);

  const body = qs('#admin-body', view);

  qs('#admin-nav', view).addEventListener('click', (e) => {
    const btn = e.target.closest('[data-section]');
    if (!btn) return;
    active = btn.getAttribute('data-section');
    qsa('#admin-nav button', view).forEach((b) => b.classList.toggle('is-active', b === btn));
    load();
  });

  qs('#btn-sweep', view).addEventListener('click', async () => {
    try {
      const result = await api.adminSweep();
      toast(result.noShow > 0 ? `已结算 ${result.noShow} 条过期预约为爽约` : '没有需要结算的过期预约');
      load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '操作失败', 'error');
    }
  });

  async function load() {
    body.innerHTML = skeletonRows(5);
    try {
      const renderers = {
        overview: renderOverview,
        departments: renderDepartments,
        doctors: renderDoctors,
        schedules: renderSchedules,
        appointments: renderAppointments,
        users: renderUsers,
        logs: renderLogs,
        settings: renderSettings,
      };
      body.innerHTML = await renderers[active]();
      bindSection(active);
    } catch (err) {
      body.innerHTML = errorPanel(err.message, '/admin');
    }
  }

  /* ============================ 运营概览 ============================ */
  async function renderOverview() {
    const data = await api.adminDashboard();
    const trend = data.trend.map((d) => ({ label: d.date, short: d.date.slice(5), value: d.total }));
    const distribution = data.distribution.map((d) => ({
      label: d.label,
      value: d.total,
      color: CHART_COLORS[d.status] || '#b6ae9c',
    }));
    return `
      <section class="grid grid-4">
        <div class="stat"><div class="stat-label">本期挂号</div><div class="stat-value">${data.totalAppointments}<small>人次</small></div><div class="muted" style="font-size:var(--fs-xs)">${esc(data.from)} ~ ${esc(data.to)}</div></div>
        <div class="stat is-moss"><div class="stat-label">完成就诊</div><div class="stat-value">${data.completed}<small>人次</small></div><div class="muted" style="font-size:var(--fs-xs)">完成率 ${data.completionRate}%</div></div>
        <div class="stat is-amber"><div class="stat-label">号源使用率</div><div class="stat-value">${data.occupancyRate}<small>%</small></div><div class="muted" style="font-size:var(--fs-xs)">已用 ${data.slotUsed} / ${data.slotTotal}</div></div>
        <div class="stat is-red"><div class="stat-label">取消 / 爽约</div><div class="stat-value">${data.cancelled + data.noShow}<small>人次</small></div><div class="muted" style="font-size:var(--fs-xs)">取消率 ${data.cancelRate}%</div></div>
      </section>

      <section class="grid grid-2" style="margin-top:var(--s4);align-items:start">
        <div class="panel">
          <div class="row-between" style="margin-bottom:var(--s3)">
            <div><div class="eyebrow">Trend</div><h3 style="margin:2px 0 0">近 7 天挂号趋势</h3></div>
            <span class="pill pill-plain">今日 ${data.today.total} 人次</span>
          </div>
          ${lineChart(trend, { height: 190 })}
        </div>
        <div class="panel">
          <div class="row-between" style="margin-bottom:var(--s3)">
            <div><div class="eyebrow">Distribution</div><h3 style="margin:2px 0 0">预约状态分布</h3></div>
          </div>
          <div class="row" style="gap:var(--s4);align-items:center;flex-wrap:wrap">
            ${donutChart(distribution)}
            <div class="stack-tight" style="flex:1;min-width:140px">
              ${distribution
                .map(
                  (d) => `<div class="row-between" style="font-size:var(--fs-sm)">
                    <span><span style="display:inline-block;width:9px;height:9px;background:${d.color};margin-right:6px"></span>${esc(
                      d.label,
                    )}</span><span class="mono">${d.value}</span></div>`,
                )
                .join('')}
            </div>
          </div>
        </div>
      </section>

      <section class="grid grid-2" style="margin-top:var(--s4);align-items:start">
        <div class="panel">
          <div class="eyebrow">Departments</div>
          <h3 style="margin:2px 0 var(--s3)">科室挂号量</h3>
          ${barChart(
            data.departments.map((d) => ({ label: d.departmentName, value: d.total })),
            { unit: ' 人次' },
          )}
        </div>
        <div class="panel">
          <div class="eyebrow">Doctors</div>
          <h3 style="margin:2px 0 var(--s3)">医生工作量 Top 8</h3>
          ${barChart(
            data.doctors.map((d) => ({ label: `${d.doctorName}（${d.departmentName}）`, value: d.completed })),
            { unit: ' 人' },
          )}
        </div>
      </section>`;
  }

  /* ============================ 科室管理 ============================ */
  async function renderDepartments() {
    const list = await api.adminDepartments({ status: '' });
    return `
      <div class="toolbar">
        <div><div class="eyebrow">Departments</div><h3 style="margin:2px 0 0">科室档案（${list.length}）</h3></div>
        <button class="btn btn-primary btn-sm" data-act="dept-create" type="button">新增科室</button>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>编码</th><th>科室名称</th><th>类别</th><th>位置</th><th>医生数</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>${list
          .map(
            (d) => `<tr>
              <td class="mono">${esc(d.code)}</td>
              <td class="strong">${esc(d.name)}</td>
              <td>${esc(d.category)}</td>
              <td class="muted">${esc(d.location)}</td>
              <td class="num">${d.doctorCount || 0}</td>
              <td>${statusPill(d.status === 'OPEN' ? 'OPEN' : 'DISABLED', d.status === 'OPEN' ? '开放' : '停诊')}</td>
              <td class="actions">
                <button class="btn btn-ghost btn-sm" data-act="dept-edit" data-id="${d.id}" type="button">编辑</button>
                <button class="btn btn-danger btn-sm" data-act="dept-del" data-id="${d.id}" type="button">删除</button>
              </td>
            </tr>`,
          )
          .join('')}</tbody>
      </table></div>`;
  }

  /* ============================ 医生管理 ============================ */
  async function renderDoctors() {
    const [list, departments] = await Promise.all([api.adminDoctors({}), api.adminDepartments({ status: '' })]);
    return `
      <div class="toolbar">
        <div><div class="eyebrow">Doctors</div><h3 style="margin:2px 0 0">医生档案（${list.length}）</h3></div>
        <button class="btn btn-primary btn-sm" data-act="doctor-create" type="button">新增医生</button>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>姓名</th><th>科室</th><th>职称</th><th>专长</th><th>挂号费</th><th>账号</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>${list
          .map(
            (d) => `<tr>
              <td class="strong">${esc(d.name)}</td>
              <td>${esc(d.departmentName)}</td>
              <td><span class="tag">${esc(d.title)}</span></td>
              <td class="muted clamp-1" style="max-width:220px">${esc(d.specialty)}</td>
              <td class="num">${money(d.consultFee)}</td>
              <td class="mono muted">${esc(d.username)}</td>
              <td>${statusPill(d.status, d.status === 'ACTIVE' ? '在岗' : '停诊')}</td>
              <td class="actions">
                <button class="btn btn-ghost btn-sm" data-act="doctor-edit" data-id="${d.id}" type="button">编辑</button>
                <button class="btn btn-ghost btn-sm" data-act="doctor-pwd" data-user="${d.userId}" type="button">重置口令</button>
              </td>
            </tr>`,
          )
          .join('')}</tbody>
      </table></div>
      <p class="muted" style="font-size:var(--fs-xs);margin-top:var(--s3)">新增医生会同时创建医生登录账号，初始口令需交由医生本人首次登录后修改。</p>`;
  }

  /* ============================ 排班与号源 ============================ */
  async function renderSchedules() {
    const from = today;
    const to = shiftDate(today, 6);
    const [list, doctors] = await Promise.all([
      api.adminSchedules({ from, to }),
      api.adminDoctors({ status: 'ACTIVE' }),
    ]);
    return `
      <section class="panel" style="margin-bottom:var(--s4)">
        <div class="row-between" style="margin-bottom:var(--s3)">
          <div><div class="eyebrow">Batch</div><h3 style="margin:2px 0 0">批量排班</h3></div>
          <span class="muted" style="font-size:var(--fs-sm)">同一医生同一天同班次不会重复生成</span>
        </div>
        <form id="batch-form" class="stack">
          <div class="grid grid-4" style="gap:var(--s3)">
            <div class="field">
              <label for="bt-from">开始日期</label>
              <input class="input" id="bt-from" name="from" type="date" value="${esc(from)}" required />
            </div>
            <div class="field">
              <label for="bt-to">结束日期</label>
              <input class="input" id="bt-to" name="to" type="date" value="${esc(to)}" required />
            </div>
            <div class="field">
              <label for="bt-slot">号源粒度（分钟）</label>
              <select class="select" id="bt-slot" name="slotMinutes">
                <option value="15">15 分钟</option>
                <option value="30" selected>30 分钟</option>
                <option value="60">60 分钟</option>
              </select>
            </div>
            <div class="field">
              <label>班次</label>
              <div class="row" style="gap:var(--s3);padding-top:9px">
                <label class="check"><input type="checkbox" name="periodAM" checked />上午</label>
                <label class="check"><input type="checkbox" name="periodPM" checked />下午</label>
                <label class="check"><input type="checkbox" name="skipWeekend" />跳过周末</label>
              </div>
            </div>
          </div>
          <div class="field">
            <label>选择医生（可多选）</label>
            <div class="row-wrap" style="max-height:150px;overflow:auto;padding:var(--s2);border:1px solid var(--line);border-radius:var(--r-sm)">
              ${doctors
                .map(
                  (d) =>
                    `<label class="check" style="min-width:170px"><input type="checkbox" name="doctorIds" value="${d.id}" />${esc(
                      d.name,
                    )}<span class="muted" style="font-size:var(--fs-xs)">${esc(d.departmentName)}</span></label>`,
                )
                .join('')}
            </div>
          </div>
          <div class="row-between">
            <span class="muted" style="font-size:var(--fs-xs)">生成后可在下方列表查看，并可对单个班次停诊或恢复。</span>
            <button class="btn btn-primary btn-sm" type="submit">生成排班</button>
          </div>
        </form>
      </section>

      <section>
        <div class="toolbar">
          <div><div class="eyebrow">Schedules</div><h3 style="margin:2px 0 0">排班列表（${esc(from)} ~ ${esc(to)}，共 ${list.length} 条）</h3></div>
        </div>
        ${
          list.length
            ? `<div class="table-wrap"><table class="data">
                <thead><tr><th>日期</th><th>医生</th><th>科室</th><th>班次</th><th>号源</th><th>已约</th><th>状态</th><th>操作</th></tr></thead>
                <tbody>${list
                  .map(
                    (s) => `<tr>
                      <td class="mono">${esc(s.workDate)} <span class="muted">${esc(s.weekday)}</span></td>
                      <td>${esc(s.doctorName)} <span class="muted">${esc(s.doctorTitle)}</span></td>
                      <td>${esc(s.departmentName)}</td>
                      <td>${esc(s.periodLabel)} <span class="mono muted">${esc(s.startTime)}-${esc(s.endTime)}</span></td>
                      <td class="num">${s.totalQuota}</td>
                      <td class="num">${s.bookedCount || 0}</td>
                      <td>${statusPill(s.status === 'OPEN' ? 'OPEN' : 'STOPPED', s.status === 'OPEN' ? '正常' : '停诊')}</td>
                      <td class="actions">
                        <button class="btn btn-ghost btn-sm" data-act="slots" data-id="${s.id}" type="button">号源</button>
                        <button class="btn ${
                          s.status === 'OPEN' ? 'btn-danger' : 'btn-ghost'
                        } btn-sm" data-act="toggle" data-id="${s.id}" data-status="${
                          s.status === 'OPEN' ? 'STOPPED' : 'OPEN'
                        }" type="button">${s.status === 'OPEN' ? '停诊' : '恢复'}</button>
                      </td>
                    </tr>`,
                  )
                  .join('')}</tbody>
              </table></div>`
            : emptyState('该区间还没有排班', '使用上方"批量排班"快速生成')
        }
      </section>`;
  }

  /* ============================ 预约管理 ============================ */
  async function renderAppointments(query2 = {}) {
    const filters = { pageNo: 1, pageSize: 12, ...query2 };
    const data = await api.adminAppointments(filters);
    return `
      <div class="toolbar">
        <div><div class="eyebrow">Appointments</div><h3 style="margin:2px 0 0">预约查询（共 ${data.total} 条）</h3></div>
        <form class="row-wrap" id="appt-filter" style="gap:var(--s2)">
          <select class="select" name="status" style="width:130px">
            <option value="">全部状态</option>
            ${[
              ['BOOKED', '待就诊'],
              ['CHECKED_IN', '就诊中'],
              ['COMPLETED', '已完成'],
              ['CANCELLED', '已取消'],
              ['NO_SHOW', '爽约'],
            ]
              .map(([v, l]) => `<option value="${v}" ${filters.status === v ? 'selected' : ''}>${l}</option>`)
              .join('')}
          </select>
          <input class="input" name="date" type="date" value="${esc(filters.date || '')}" style="width:150px" />
          <input class="input" name="keyword" placeholder="单号 / 姓名 / 手机" value="${esc(
            filters.keyword || '',
          )}" style="width:180px" />
          <button class="btn btn-ghost btn-sm" type="submit">筛选</button>
        </form>
      </div>
      ${
        data.list.length
          ? `<div class="stack">${data.list
              .map(
                (a) => `<article class="appt-card ${
                  a.status === 'CANCELLED' ? 'is-cancelled' : a.status === 'NO_SHOW' ? 'is-noshow' : ''
                }" data-id="${a.id}">
                  <div class="appt-when">
                    <div class="d">${esc(a.workDate.slice(5))}</div>
                    <div class="t">${esc(a.weekday)} ${esc(a.periodLabel)}</div>
                    <div class="appt-no">${esc(a.visitTimeLabel)}</div>
                  </div>
                  <div>
                    <div class="row-wrap">
                      <span class="strong">${esc(a.patientName)}</span>
                      <span class="muted mono" style="font-size:var(--fs-xs)">${esc(a.patientPhone)}</span>
                      ${statusPill(a.status)}
                    </div>
                    <div class="muted" style="font-size:var(--fs-sm)">
                      ${esc(a.departmentName)} · ${esc(a.doctorName)} ${esc(a.doctorTitle)} · 第 ${a.seqNo} 号 · ${money(
                        a.fee,
                      )}
                    </div>
                    <div class="appt-no">${esc(a.appointmentNo)}</div>
                  </div>
                  <div class="row-wrap" style="justify-content:flex-end">
                    ${
                      a.status === 'BOOKED'
                        ? `<button class="btn btn-danger btn-sm" data-act="admin-cancel" data-id="${a.id}" type="button">取消预约</button>`
                        : ''
                    }
                  </div>
                </article>`,
              )
              .join('')}</div>
            ${renderPager(data, 'appt')}`
          : emptyState('没有符合条件的预约')
      }`;
  }

  /* ============================ 账号管理 ============================ */
  async function renderUsers(query2 = {}) {
    const filters = { pageNo: 1, pageSize: 12, ...query2 };
    const data = await api.adminUsers(filters);
    return `
      <div class="toolbar">
        <div><div class="eyebrow">Accounts</div><h3 style="margin:2px 0 0">账号列表（共 ${data.total} 个）</h3></div>
        <form class="row-wrap" id="user-filter" style="gap:var(--s2)">
          <select class="select" name="role" style="width:130px">
            <option value="">全部角色</option>
            <option value="PATIENT" ${filters.role === 'PATIENT' ? 'selected' : ''}>患者</option>
            <option value="DOCTOR" ${filters.role === 'DOCTOR' ? 'selected' : ''}>医生</option>
            <option value="ADMIN" ${filters.role === 'ADMIN' ? 'selected' : ''}>管理员</option>
          </select>
          <input class="input" name="keyword" placeholder="用户名 / 姓名 / 手机" value="${esc(
            filters.keyword || '',
          )}" style="width:180px" />
          <button class="btn btn-ghost btn-sm" type="submit">筛选</button>
        </form>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>用户名</th><th>姓名</th><th>角色</th><th>手机</th><th>预约数</th><th>状态</th><th>注册时间</th><th>操作</th></tr></thead>
        <tbody>${data.list
          .map(
            (u) => `<tr>
              <td class="mono">${esc(u.username)}</td>
              <td>${esc(u.realName)}</td>
              <td>${esc(u.roleLabel)}${u.departmentName ? ` · ${esc(u.departmentName)}` : ''}</td>
              <td class="mono muted">${esc(u.phone)}</td>
              <td class="num">${u.appointmentCount ?? 0}</td>
              <td>${statusPill(u.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED')}</td>
              <td class="mono muted" style="font-size:var(--fs-xs)">${esc(u.createdAt)}</td>
              <td class="actions">
                <button class="btn btn-ghost btn-sm" data-act="user-toggle" data-id="${u.id}" data-status="${
                  u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'
                }" type="button">${u.status === 'ACTIVE' ? '停用' : '启用'}</button>
                <button class="btn btn-ghost btn-sm" data-act="user-pwd" data-id="${u.id}" type="button">重置口令</button>
              </td>
            </tr>`,
          )
          .join('')}</tbody>
      </table></div>
      ${renderPager(data, 'user')}`;
  }

  /* ============================ 审计日志 ============================ */
  async function renderLogs(query2 = {}) {
    const filters = { pageNo: 1, pageSize: 15, ...query2 };
    const data = await api.adminLogs(filters);
    return `
      <div class="toolbar">
        <div><div class="eyebrow">Audit Trail</div><h3 style="margin:2px 0 0">操作日志（共 ${data.total} 条）</h3></div>
        <form class="row-wrap" id="log-filter" style="gap:var(--s2)">
          <input class="input" name="keyword" placeholder="操作人 / 内容" value="${esc(
            filters.keyword || '',
          )}" style="width:200px" />
          <button class="btn btn-ghost btn-sm" type="submit">搜索</button>
        </form>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>时间</th><th>操作人</th><th>角色</th><th>操作</th><th>对象</th><th>详情</th></tr></thead>
        <tbody>${data.list
          .map(
            (l) => `<tr>
              <td class="mono" style="font-size:var(--fs-xs)">${esc(l.createdAt)}</td>
              <td>${esc(l.username || '—')}</td>
              <td class="muted">${esc(l.role || '—')}</td>
              <td><span class="tag">${esc(l.action)}</span></td>
              <td class="mono muted">${esc(l.targetType)}${l.targetId ? `#${esc(l.targetId)}` : ''}</td>
              <td class="muted" style="max-width:320px">${esc(l.detail)}</td>
            </tr>`,
          )
          .join('')}</tbody>
      </table></div>
      ${renderPager(data, 'log')}`;
  }

  /* ============================ 系统参数 ============================ */
  async function renderSettings() {
    const list = await api.adminSettings();
    return `<section class="panel">
        <div class="row-between" style="margin-bottom:var(--s4)">
          <div><div class="eyebrow">Settings</div><h3 style="margin:2px 0 0">业务规则参数</h3></div>
          <span class="muted" style="font-size:var(--fs-sm)">修改后立即对挂号与取消流程生效</span>
        </div>
        <form id="settings-form" class="stack">
          ${list
            .map(
              (s) => `<div class="grid" style="grid-template-columns:220px 160px 1fr;gap:var(--s3);align-items:center">
                <div>
                  <div class="strong mono" style="font-size:var(--fs-sm)">${esc(s.key)}</div>
                  <div class="muted" style="font-size:var(--fs-xs)">${esc(s.remark)}</div>
                </div>
                <input class="input mono" name="${esc(s.key)}" value="${esc(s.value)}" />
                <div class="muted" style="font-size:var(--fs-xs)">最近更新：${esc(s.updatedAt || '默认值')}</div>
              </div>`,
            )
            .join('')}
          <div class="row-between" style="margin-top:var(--s3)">
            <span class="muted" style="font-size:var(--fs-xs)">注意：参数值需为数字（医院名称除外）。</span>
            <button class="btn btn-primary btn-sm" type="submit">保存参数</button>
          </div>
        </form>
      </section>`;
  }

  function renderPager(data, kind) {
    const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
    return `<div class="pager">
        <span>第 ${data.pageNo} / ${totalPages} 页 · 共 ${data.total} 条</span>
        <button class="btn btn-ghost btn-sm" data-act="${kind}-prev" type="button" ${
          data.pageNo <= 1 ? 'disabled' : ''
        }>上一页</button>
        <button class="btn btn-ghost btn-sm" data-act="${kind}-next" type="button" ${
          data.pageNo >= totalPages ? 'disabled' : ''
        }>下一页</button>
      </div>`;
  }

  /* ============================ 事件绑定 ============================ */
  const pagerState = { appointments: { pageNo: 1 }, users: { pageNo: 1 }, logs: { pageNo: 1 } };

  function bindSection(section) {
    // 通用：分页
    body.querySelectorAll('[data-act$="-prev"], [data-act$="-next"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-act');
        const [kind, dir] = act.split('-');
        const store2 = pagerState[kind === 'appt' ? 'appointments' : kind === 'user' ? 'users' : 'logs'];
        store2.pageNo = Math.max(1, (store2.pageNo || 1) + (dir === 'next' ? 1 : -1));
        rerender(section, store2);
      });
    });

    if (section === 'departments') bindDepartments();
    if (section === 'doctors') bindDoctors();
    if (section === 'schedules') bindSchedules();
    if (section === 'appointments') bindAppointments();
    if (section === 'users') bindUsers();
    if (section === 'logs') bindLogs();
    if (section === 'settings') bindSettings();
  }

  async function rerender(section, filters) {
    body.innerHTML = skeletonRows(4);
    try {
      if (section === 'appointments') body.innerHTML = await renderAppointments(filters);
      else if (section === 'users') body.innerHTML = await renderUsers(filters);
      else if (section === 'logs') body.innerHTML = await renderLogs(filters);
      bindSection(section);
    } catch (err) {
      body.innerHTML = errorPanel(err.message, '/admin');
    }
  }

  function bindDepartments() {
    body.querySelectorAll('[data-act="dept-create"]').forEach((btn) =>
      btn.addEventListener('click', () => openDeptForm(null)),
    );
    body.querySelectorAll('[data-act="dept-edit"]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const list = await api.adminDepartments({ status: '' });
        openDeptForm(list.find((d) => d.id === Number(btn.getAttribute('data-id'))));
      }),
    );
    body.querySelectorAll('[data-act="dept-del"]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: '删除科室',
          message: '仅当科室下没有医生与进行中的排班时才可删除，确定继续吗？',
          okText: '删除',
          danger: true,
        });
        if (!ok) return;
        try {
          await api.adminDeleteDepartment(Number(btn.getAttribute('data-id')));
          toast('科室已删除');
          load();
        } catch (err) {
          toast(err instanceof ApiError ? err.message : '删除失败', 'error');
        }
      }),
    );
  }

  function openDeptForm(dept) {
    const isEdit = Boolean(dept);
    const m = modal({
      title: isEdit ? `编辑科室 · ${dept.name}` : '新增科室',
      body: `<form id="dept-form" class="stack">
          <div class="grid grid-2" style="gap:var(--s3)">
            <div class="field">
              <label>科室编码</label>
              <input class="input mono" name="code" value="${esc(dept ? dept.code : '')}" ${
                isEdit ? 'readonly' : ''
              } placeholder="如 NK（2~10 位大写字母）" />
            </div>
            <div class="field">
              <label>科室名称</label>
              <input class="input" name="name" value="${esc(dept ? dept.name : '')}" placeholder="如 内科" />
            </div>
            <div class="field">
              <label>类别</label>
              <input class="input" name="category" value="${esc(dept ? dept.category : '临床')}" />
            </div>
            <div class="field">
              <label>位置</label>
              <input class="input" name="location" value="${esc(dept ? dept.location : '')}" placeholder="如 门诊楼 2 层 A 区" />
            </div>
          </div>
          <div class="field">
            <label>科室简介</label>
            <textarea class="textarea" name="description">${esc(dept ? dept.description : '')}</textarea>
          </div>
          ${
            isEdit
              ? `<div class="field"><label>状态</label>
                  <select class="select" name="status">
                    <option value="OPEN" ${dept.status === 'OPEN' ? 'selected' : ''}>开放</option>
                    <option value="CLOSED" ${dept.status === 'CLOSED' ? 'selected' : ''}>停诊</option>
                  </select></div>`
              : ''
          }
        </form>`,
      footer: `<button class="btn btn-ghost" data-act="cancel">取消</button>
               <button class="btn btn-primary" data-act="save">保存</button>`,
    });
    m.footer.addEventListener('click', async (e) => {
      const act = e.target.getAttribute('data-act');
      if (act === 'cancel') m.close();
      if (act !== 'save') return;
      const values = formValues(qs('#dept-form', m.root));
      try {
        await withBusy(e.target, '保存中…', () =>
          isEdit ? api.adminUpdateDepartment(dept.id, values) : api.adminCreateDepartment(values),
        );
        m.close();
        toast(isEdit ? '科室已更新' : '科室已创建');
        load();
      } catch (err) {
        toast(err instanceof ApiError ? err.message : '保存失败', 'error');
      }
    });
  }

  function bindDoctors() {
    body.querySelectorAll('[data-act="doctor-create"]').forEach((btn) =>
      btn.addEventListener('click', () => openDoctorForm(null)),
    );
    body.querySelectorAll('[data-act="doctor-edit"]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const list = await api.adminDoctors({});
        openDoctorForm(list.find((d) => d.id === Number(btn.getAttribute('data-id'))));
      }),
    );
    body.querySelectorAll('[data-act="doctor-pwd"]').forEach((btn) =>
      btn.addEventListener('click', () => openResetPassword(Number(btn.getAttribute('data-user')))),
    );
  }

  async function openDoctorForm(doctor) {
    const isEdit = Boolean(doctor);
    const departments = await api.adminDepartments({ status: '' });
    const m = modal({
      title: isEdit ? `编辑医生 · ${doctor.name}` : '新增医生',
      wide: true,
      body: `<form id="doctor-form" class="stack">
          <div class="grid grid-2" style="gap:var(--s3)">
            <div class="field">
              <label>医生姓名</label>
              <input class="input" name="realName" value="${esc(doctor ? doctor.name : '')}" />
            </div>
            <div class="field">
              <label>所属科室</label>
              <select class="select" name="departmentId">
                ${departments
                  .map(
                    (d) =>
                      `<option value="${d.id}" ${
                        doctor && doctor.departmentId === d.id ? 'selected' : ''
                      }>${esc(d.name)}</option>`,
                  )
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label>职称</label>
              <select class="select" name="title">
                ${['主任医师', '副主任医师', '主治医师', '住院医师']
                  .map(
                    (t) => `<option value="${t}" ${doctor && doctor.title === t ? 'selected' : ''}>${t}</option>`,
                  )
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label>挂号费（元）</label>
              <input class="input mono" name="consultFee" type="number" min="0" max="500" value="${
                doctor ? doctor.consultFee : 20
              }" />
            </div>
          </div>
          <div class="field"><label>擅长（专长）</label><input class="input" name="specialty" value="${esc(
            doctor ? doctor.specialty : '',
          )}" placeholder="如 高血压、冠心病" /></div>
          <div class="field"><label>医生简介</label><textarea class="textarea" name="intro">${esc(
            doctor ? doctor.intro : '',
          )}</textarea></div>
          ${
            isEdit
              ? `<div class="field"><label>出诊状态</label>
                  <select class="select" name="status">
                    <option value="ACTIVE" ${doctor.status === 'ACTIVE' ? 'selected' : ''}>在岗</option>
                    <option value="LEAVE" ${doctor.status === 'LEAVE' ? 'selected' : ''}>停诊</option>
                  </select></div>`
              : `<div class="note">新增医生时需同时创建登录账号，口令由管理员设定并转交医生本人。</div>
                 <div class="grid grid-2" style="gap:var(--s3)">
                   <div class="field"><label>登录用户名</label><input class="input mono" name="username" placeholder="如 doctor1017" /></div>
                   <div class="field"><label>初始口令</label><input class="input" name="password" type="text" value="Doctor@123" /></div>
                 </div>`
          }
        </form>`,
      footer: `<button class="btn btn-ghost" data-act="cancel">取消</button>
               <button class="btn btn-primary" data-act="save">保存</button>`,
    });
    m.footer.addEventListener('click', async (e) => {
      const act = e.target.getAttribute('data-act');
      if (act === 'cancel') m.close();
      if (act !== 'save') return;
      const values = formValues(qs('#doctor-form', m.root));
      try {
        await withBusy(e.target, '保存中…', () =>
          isEdit ? api.adminUpdateDoctor(doctor.id, values) : api.adminCreateDoctor(values),
        );
        m.close();
        toast(isEdit ? '医生信息已更新' : '医生已创建');
        load();
      } catch (err) {
        toast(err instanceof ApiError ? err.message : '保存失败', 'error');
      }
    });
  }

  function openResetPassword(userId) {
    const m = modal({
      title: '重置登录口令',
      body: `<form id="pwd-form" class="stack">
          <div class="field"><label>新口令</label><input class="input" name="newPassword" value="Reset@123" /></div>
          <p class="muted" style="font-size:var(--fs-xs);margin:0">重置后请通知本人尽快修改为个人口令。</p>
        </form>`,
      footer: `<button class="btn btn-ghost" data-act="cancel">取消</button>
               <button class="btn btn-primary" data-act="save">确认重置</button>`,
    });
    m.footer.addEventListener('click', async (e) => {
      const act = e.target.getAttribute('data-act');
      if (act === 'cancel') m.close();
      if (act !== 'save') return;
      const values = formValues(qs('#pwd-form', m.root));
      try {
        await withBusy(e.target, '提交中…', () => api.adminResetUserPassword(userId, values.newPassword));
        m.close();
        toast('口令已重置');
      } catch (err) {
        toast(err instanceof ApiError ? err.message : '重置失败', 'error');
      }
    });
  }

  function bindSchedules() {
    const form = qs('#batch-form', body);
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const values = formValues(form);
        const doctorIds = qsa('input[name="doctorIds"]:checked', form).map((i) => Number(i.value));
        if (!doctorIds.length) {
          toast('请至少选择一位医生', 'warn');
          return;
        }
        const periods = [];
        if (values.periodAM) periods.push('AM');
        if (values.periodPM) periods.push('PM');
        if (!periods.length) {
          toast('请至少选择一个班次', 'warn');
          return;
        }
        const submit = qs('button[type="submit"]', form);
        try {
          await withBusy(submit, '生成中…', async () => {
            const result = await api.adminBatchSchedules({
              doctorIds,
              from: values.from,
              to: values.to,
              periods,
              slotMinutes: Number(values.slotMinutes),
              skipWeekend: values.skipWeekend,
            });
            toast(`排班完成：新建 ${result.created} 个班次，跳过 ${result.skipped} 个`);
          });
          load();
        } catch (err) {
          toast(err instanceof ApiError ? err.message : '生成失败', 'error');
        }
      });
    }

    body.querySelectorAll('[data-act="toggle"]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const status = btn.getAttribute('data-status');
        const ok = await confirmDialog({
          title: status === 'STOPPED' ? '停诊确认' : '恢复出诊',
          message:
            status === 'STOPPED'
              ? '停诊将关闭该班次剩余号源，并自动取消已预约的患者（患者会收到通知）。确定停诊吗？'
              : '恢复后该班次的剩余号源将重新对外开放预约。确定恢复吗？',
          okText: status === 'STOPPED' ? '确认停诊' : '确认恢复',
          danger: status === 'STOPPED',
        });
        if (!ok) return;
        try {
          const result = await api.adminSetScheduleStatus(Number(btn.getAttribute('data-id')), status);
          toast(
            status === 'STOPPED'
              ? `已停诊${result.autoCancelled ? `，自动取消 ${result.autoCancelled} 个预约` : ''}`
              : '已恢复出诊',
          );
          load();
        } catch (err) {
          toast(err instanceof ApiError ? err.message : '操作失败', 'error');
        }
      }),
    );

    body.querySelectorAll('[data-act="slots"]').forEach((btn) =>
      btn.addEventListener('click', () => openSlotPanel(Number(btn.getAttribute('data-id')))),
    );
  }

  async function openSlotPanel(scheduleId) {
    const data = await api.adminSlots(scheduleId);
    const renderBody = (slots) =>
      `<div class="slot-grid">
        ${slots
          .map(
            (slot) => `<button class="slot" ${
              slot.status === 'AVAILABLE' ? '' : 'disabled'
            } data-slot="${slot.id}" data-status="${slot.status}">
              <span class="slot-time">${esc(slot.startTime)}</span>
              <span class="slot-no">${
                slot.status === 'AVAILABLE'
                  ? `第 ${slot.seqNo} 号`
                  : slot.status === 'BOOKED'
                    ? (slot.patientName || '已预约')
                    : slot.status === 'COMPLETED'
                      ? '已就诊'
                      : slot.status === 'STOPPED'
                        ? '已停用'
                        : '爽约'
              }</span>
            </button>`,
          )
          .join('')}
      </div>`;

    const m = modal({
      title: `号源明细 · ${data.schedule.workDate} ${data.schedule.periodLabel}`,
      wide: true,
      body: `<div class="note is-teal" style="margin-bottom:var(--s3)">
          点击"可预约"号位可停用，点击"已停用"号位可恢复。已被预约的号位请通过"预约管理"处理。
        </div>
        <div id="slot-panel">${renderBody(data.slots)}</div>`,
      footer: `<button class="btn btn-ghost" data-act="close">关闭</button>`,
    });

    qs('#slot-panel', m.root).addEventListener('click', async (e) => {
      const btn = e.target.closest('.slot');
      if (!btn || btn.disabled) return;
      const slotId = Number(btn.getAttribute('data-slot'));
      const status = btn.getAttribute('data-status');
      try {
        if (status === 'AVAILABLE') await api.adminStopSlot(slotId);
        else if (status === 'STOPPED') await api.adminRestoreSlot(slotId);
        else return;
        toast(status === 'AVAILABLE' ? '号源已停用' : '号源已恢复');
        const refreshed = await api.adminSlots(scheduleId);
        qs('#slot-panel', m.root).innerHTML = renderBody(refreshed.slots);
      } catch (err) {
        toast(err instanceof ApiError ? err.message : '操作失败', 'error');
      }
    });
  }

  function bindAppointments() {
    const form = qs('#appt-filter', body);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = formValues(form);
      pagerState.appointments = { pageNo: 1, ...values };
      rerender('appointments', pagerState.appointments);
    });
    body.querySelectorAll('[data-act="admin-cancel"]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: '取消预约（管理员）',
          message: '管理员取消不受时间窗限制，取消后号源立即释放。确定继续吗？',
          okText: '确认取消',
          danger: true,
        });
        if (!ok) return;
        try {
          await api.adminCancelAppointment(Number(btn.getAttribute('data-id')), { reason: '管理员代取消' });
          toast('预约已取消');
          rerender('appointments', pagerState.appointments);
        } catch (err) {
          toast(err instanceof ApiError ? err.message : '取消失败', 'error');
        }
      }),
    );
  }

  function bindUsers() {
    const form = qs('#user-filter', body);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = formValues(form);
      pagerState.users = { pageNo: 1, ...values };
      rerender('users', pagerState.users);
    });
    body.querySelectorAll('[data-act="user-toggle"]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const status = btn.getAttribute('data-status');
        const ok = await confirmDialog({
          title: status === 'DISABLED' ? '停用账号' : '启用账号',
          message:
            status === 'DISABLED'
              ? '停用患者账号会同时取消其待就诊的预约，确定继续吗？'
              : '启用后该账号可正常登录与预约。',
          okText: status === 'DISABLED' ? '确认停用' : '确认启用',
          danger: status === 'DISABLED',
        });
        if (!ok) return;
        try {
          await api.adminSetUserStatus(Number(btn.getAttribute('data-id')), status);
          toast('账号状态已更新');
          rerender('users', pagerState.users);
        } catch (err) {
          toast(err instanceof ApiError ? err.message : '操作失败', 'error');
        }
      }),
    );
    body.querySelectorAll('[data-act="user-pwd"]').forEach((btn) =>
      btn.addEventListener('click', () => openResetPassword(Number(btn.getAttribute('data-id')))),
    );
  }

  function bindLogs() {
    const form = qs('#log-filter', body);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = formValues(form);
      pagerState.logs = { pageNo: 1, ...values };
      rerender('logs', pagerState.logs);
    });
  }

  function bindSettings() {
    const form = qs('#settings-form', body);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const values = formValues(form);
      const submit = qs('button[type="submit"]', form);
      try {
        await withBusy(submit, '保存中…', () => api.adminUpdateSettings(values));
        toast('系统参数已保存');
      } catch (err) {
        toast(err instanceof ApiError ? err.message : '保存失败', 'error');
      }
    });
  }

  await load();
}

/** 日期加减（YYYY-MM-DD） */
function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
