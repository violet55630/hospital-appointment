/**
 * 医生浏览页与医生详情选号页。
 * 选号页是系统交互密度最高的页面：日期日历 → 班次号位栅格 → 底部结算条 → 预约成功票据。
 */
import { api, ApiError } from '../api.js';
import { state, isPatient } from '../store.js';
import {
  esc,
  qs,
  qsa,
  toast,
  modal,
  dateRelative,
  money,
  icons,
  emptyState,
  withBusy,
  skeletonRows,
} from '../ui.js';
import { railLayout, pageHead, errorPanel } from './common.js';

/* ============================ 医生列表 ============================ */
export async function renderDoctorList(view, params, query) {
  const today = state.meta ? state.meta.today : '';
  view.innerHTML = railLayout({
    index: '01',
    label: '选择医生',
    content: `${pageHead({
      index: '01',
      title: '找医生 · 选号源',
      desc: '按科室筛选医生，进入医生主页后可查看未来 7 天的号源日历并直接选号。',
    })}<div id="list-body">${skeletonRows(4)}</div>`,
  });

  const body = qs('#list-body', view);
  const departments = await api.departments().catch(() => []);
  let activeDept = query.departmentId || '';
  let keyword = query.keyword || '';

  body.innerHTML = `
    <div class="toolbar">
      <div class="filters" id="dept-chips">
        <button class="chip" data-dept="" aria-pressed="${activeDept === ''}">全部科室</button>
        ${departments
          .filter((d) => d.status === 'OPEN')
          .map(
            (d) =>
              `<button class="chip" data-dept="${d.id}" aria-pressed="${String(activeDept) === String(d.id)}">${esc(
                d.name,
              )}</button>`,
          )
          .join('')}
      </div>
      <form class="row" id="search-form" style="gap:var(--s2)">
        <input class="input" name="keyword" placeholder="搜索医生姓名或专长" style="width:220px" value="${esc(keyword)}" />
        <button class="btn btn-ghost btn-sm" type="submit">${icons.search}</button>
      </form>
    </div>
    <div id="doctor-grid"><div class="grid grid-3">${skeletonRows(3)}</div></div>
    <p class="muted" style="font-size:var(--fs-xs);margin-top:var(--s4)">
      提示：医生卡片上的数字为其未来 7 天剩余号源数，越靠前的医生号源越充足。
    </p>`;

  const grid = qs('#doctor-grid', body);

  async function load() {
    grid.innerHTML = `<div class="grid grid-3">${skeletonRows(3)}</div>`;
    try {
      const doctors = await api.doctors({
        departmentId: activeDept || undefined,
        keyword: keyword || undefined,
      });
      const active = doctors.filter((d) => d.status === 'ACTIVE');
      grid.innerHTML = active.length
        ? `<div class="grid grid-3 stagger">${active.map((d) => doctorCard(d, today)).join('')}</div>`
        : emptyState('该筛选条件下暂无出诊医生', '请更换科室或清空搜索关键字');
    } catch (err) {
      grid.innerHTML = errorPanel(err.message, '/doctors');
    }
  }

  qs('#dept-chips', body).addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    activeDept = chip.getAttribute('data-dept');
    qsa('.chip', body).forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    load();
  });

  qs('#search-form', body).addEventListener('submit', (e) => {
    e.preventDefault();
    keyword = e.currentTarget.elements.keyword.value.trim();
    load();
  });

  await load();
}

function doctorCard(doctor, today) {
  const tension = doctor.weekRemaining > 20 ? '余号充足' : doctor.weekRemaining > 0 ? '号源紧张' : '本周约满';
  const tone = doctor.weekRemaining > 20 ? 'moss' : doctor.weekRemaining > 0 ? 'amber' : 'muted';
  return `<article class="doctor-card ${doctor.status === 'ACTIVE' ? '' : 'is-leave'}">
      <div class="dc-head">
        <div class="avatar avatar-lg is-${esc(doctor.avatarColor || 'teal')}">${esc(doctor.name.slice(0, 1))}</div>
        <div>
          <div class="dc-name">${esc(doctor.name)}</div>
          <div class="row-wrap" style="margin-top:2px">
            <span class="tag">${esc(doctor.title)}</span>
            <span class="pill pill-${tone}">${tension}</span>
          </div>
        </div>
      </div>
      <div class="muted" style="font-size:var(--fs-sm)">${esc(doctor.departmentName)} · ${esc(doctor.departmentCode)}</div>
      <p class="dc-specialty">${esc(doctor.specialty || '擅长常见病与多发病的规范诊治')}</p>
      <div class="dc-foot">
        <span class="dc-fee">${money(doctor.consultFee)}<small> 挂号费</small></span>
        <a class="btn btn-ghost btn-sm" href="#/doctor/${doctor.id}${today ? '' : ''}">选号${icons.arrow}</a>
      </div>
    </article>`;
}

/* ============================ 医生详情 / 选号 ============================ */
export async function renderDoctorDetail(view, params, query) {
  const doctorId = Number(params.id);
  const today = state.meta ? state.meta.today : '';
  view.innerHTML = railLayout({
    index: '02',
    label: '选择号源',
    content: '<div class="skeleton" style="height:380px"></div>',
  });

  let doctor;
  let calendar = [];
  try {
    [doctor, calendar] = await Promise.all([api.doctorDetail(doctorId), api.doctorCalendar(doctorId)]);
  } catch (err) {
    view.innerHTML = railLayout({ index: '02', label: '选择号源', content: errorPanel(err.message, '/doctors') });
    return;
  }

  let activeDate = query.date && calendar.some((d) => d.date === query.date) ? query.date : pickFirstDate(calendar, today);
  let selected = null; // { slot, schedule }
  let scheduleMap = [];

  view.innerHTML = railLayout({
    index: '02',
    label: '选择号源',
    content: `
      ${pageHead({
        index: '02',
        title: `${doctor.name} · ${doctor.title}`,
        desc: `${doctor.departmentName} · ${doctor.departmentCode}${doctor.specialty ? ` · 擅长 ${doctor.specialty}` : ''}`,
        actions: `<a class="btn btn-ghost btn-sm" href="#/doctors">返回医生列表</a>`,
      })}
      <div class="grid" style="grid-template-columns:minmax(0,1fr) 300px;gap:var(--s5);align-items:start">
        <section class="stack">
          <div class="panel-flat">
            <div class="row-between" style="margin-bottom:var(--s3)">
              <h3 style="margin:0">号源日历</h3>
              <span class="muted" style="font-size:var(--fs-sm)">点击日期切换，灰色为不可约</span>
            </div>
            <div class="cal" id="cal"></div>
            <div class="slot-legend" style="margin-top:var(--s4)">
              <span class="lg-free">可预约</span>
              <span class="lg-taken">已约满 / 已过期</span>
              <span class="lg-pick">已选择</span>
            </div>
          </div>

          <div class="panel-flat">
            <div class="row-between" style="margin-bottom:var(--s3)">
              <h3 style="margin:0" id="slot-title">选择号位</h3>
              <span class="muted" id="slot-hint" style="font-size:var(--fs-sm)"></span>
            </div>
            <div id="slot-body">${skeletonRows(2)}</div>
          </div>
        </section>

        <aside class="stack">
          <div class="panel">
            <div class="row" style="gap:var(--s3);margin-bottom:var(--s3)">
              <div class="avatar avatar-lg">${esc(doctor.name.slice(0, 1))}</div>
              <div>
                <div class="serif" style="font-size:var(--fs-lg)">${esc(doctor.name)}</div>
                <div class="muted" style="font-size:var(--fs-sm)">${esc(doctor.title)} · ${esc(doctor.departmentName)}</div>
              </div>
            </div>
            <p class="muted" style="font-size:var(--fs-sm);line-height:1.7">${esc(
              doctor.intro || '暂无简介',
            )}</p>
            <div class="hr" style="margin:var(--s3) 0"></div>
            <div class="row-between"><span class="muted">挂号费</span><span class="dc-fee">${money(
              doctor.consultFee,
            )}</span></div>
            <div class="row-between" style="margin-top:6px"><span class="muted">本周剩余</span><span class="mono">${
              doctor.weekRemaining
            } 个号</span></div>
          </div>
          <div class="note is-teal">
            <div>
              <div class="strong" style="margin-bottom:4px">预约须知</div>
              每日最多预约 ${esc(state.meta ? state.meta.rules.maxPerDay : 2)} 个号源；就诊前 ${esc(
                state.meta ? state.meta.rules.cancelDeadlineHours : 2,
              )} 小时内不可自助取消；请于就诊时段提前 15 分钟到达 ${esc(
                doctor.departmentName,
              )} 候诊区。
            </div>
          </div>
        </aside>
      </div>
      <div id="booking-host"></div>
    `,
  });

  const calHost = qs('#cal', view);
  const slotBody = qs('#slot-body', view);
  const slotTitle = qs('#slot-title', view);
  const slotHint = qs('#slot-hint', view);
  const bookingHost = qs('#booking-host', view);

  function renderCalendar() {
    calHost.innerHTML = calendar
      .map((day) => {
        const am = day.AM;
        const pm = day.PM;
        const remains = am.remaining + pm.remaining;
        const hasSchedule = am.status !== 'NONE' || pm.status !== 'NONE';
        const disabled = day.isPast || !hasSchedule || remains === 0;
        return `<button type="button" class="cal-day ${activeDate === day.date ? 'is-active' : ''} ${
          remains === 0 ? 'is-full' : ''
        }" data-date="${day.date}" ${disabled ? 'disabled' : ''}>
            <div class="cal-date">${day.date.slice(5)}</div>
            <div class="cal-wd">${esc(dateRelative(day.date, today))}</div>
            <div class="cal-sub">${hasSchedule ? (remains > 0 ? `余 ${remains}` : '约满') : '停诊'}</div>
          </button>`;
      })
      .join('');
  }

  async function renderSlots() {
    slotTitle.textContent = `${dateRelative(activeDate, today)}（${activeDate}）号位`;
    slotBody.innerHTML = skeletonRows(2);
    slotHint.textContent = '';
    try {
      const schedules = await api.doctorSchedules(doctorId, { from: activeDate, to: activeDate });
      scheduleMap = schedules;
      if (!schedules.length) {
        slotBody.innerHTML = emptyState('当日无排班', '请选择其它日期');
        return;
      }
      const parts = await Promise.all(
        schedules.map(async (sc) => {
          const detail = await api.scheduleSlots(sc.id);
          return { schedule: detail.schedule, slots: detail.slots };
        }),
      );
      slotBody.innerHTML = parts
        .map(({ schedule, slots }) => {
          const free = slots.filter((s) => s.status === 'AVAILABLE' && !s.expired).length;
          return `<div style="margin-bottom:var(--s4)">
              <div class="row-between" style="margin-bottom:var(--s2)">
                <div class="row" style="gap:var(--s2)">
                  <span class="tag">${esc(schedule.periodLabel)}</span>
                  <span class="mono" style="font-size:var(--fs-sm)">${esc(schedule.startTime)}-${esc(
                    schedule.endTime,
                  )}</span>
                  <span class="muted" style="font-size:var(--fs-xs)">每号 ${esc(schedule.slotMinutes)} 分钟</span>
                </div>
                <span class="pill ${free > 0 ? 'pill-teal' : 'pill-muted'}">剩余 ${free} / ${slots.length}</span>
              </div>
              <div class="slot-grid">
                ${slots
                  .map((slot) => {
                    const taken = slot.status !== 'AVAILABLE' || slot.expired;
                    const statusText =
                      slot.status === 'BOOKED'
                        ? '已预约'
                        : slot.status === 'COMPLETED'
                          ? '已就诊'
                          : slot.status === 'NO_SHOW'
                            ? '爽约'
                            : slot.status === 'STOPPED'
                              ? '停诊'
                              : slot.expired
                                ? '已过期'
                                : '';
                    return `<button type="button" class="slot ${slot.status === 'STOPPED' ? 'is-stopped' : ''}" ${
                      taken ? 'disabled' : ''
                    } data-slot="${slot.id}" data-schedule="${schedule.id}">
                        <span class="slot-time">${esc(slot.startTime)}</span>
                        <span class="slot-no">${taken ? statusText : `第 ${slot.seqNo} 号`}</span>
                      </button>`;
                  })
                  .join('')}
              </div>
            </div>`;
        })
        .join('');
      const totalFree = parts.reduce(
        (sum, p) => sum + p.slots.filter((s) => s.status === 'AVAILABLE' && !s.expired).length,
        0,
      );
      slotHint.textContent = totalFree > 0 ? `当日共 ${totalFree} 个可选号位` : '当日号源已约满';
    } catch (err) {
      slotBody.innerHTML = errorPanel(err.message, `/doctor/${doctorId}`);
    }
  }

  function renderBookingBar() {
    if (!selected) {
      bookingHost.innerHTML = '';
      return;
    }
    const { slot, schedule } = selected;
    bookingHost.innerHTML = `<div class="booking-bar">
        <div>
          <div class="bk-info">${esc(activeDate)} ${esc(dateRelative(activeDate, today))} · ${esc(
            schedule.periodLabel,
          )} · 第 ${slot.seqNo} 号</div>
          <div style="font-family:var(--font-display);font-size:var(--fs-md)">
            ${esc(doctor.departmentName)} ${esc(doctor.name)} ${esc(doctor.title)} · ${esc(slot.startTime)}-${esc(
              slot.endTime,
            )}
          </div>
        </div>
        <div class="row" style="gap:var(--s4)">
          <div class="right">
            <div class="bk-price">${money(doctor.consultFee)}</div>
            <div class="muted" style="font-size:var(--fs-xs);color:rgba(251,250,246,0.6)">挂号费</div>
          </div>
          <button class="btn btn-primary" id="btn-book" type="button">确认预约</button>
        </div>
      </div>`;
    qs('#btn-book', bookingHost).addEventListener('click', onBook);
  }

  async function onBook() {
    if (!selected) return;
    if (!state.user) {
      toast('请先登录后再预约', 'warn');
      window.location.hash = '#/login';
      return;
    }
    if (!isPatient()) {
      toast('当前账号不是患者账号，无法预约挂号', 'error');
      return;
    }
    const { slot } = selected;
    const button = qs('#btn-book', bookingHost);
    try {
      await withBusy(button, '提交中…', async () => {
        const appointment = await api.book({ slotId: slot.id });
        showTicket(appointment);
      });
      selected = null;
      renderBookingBar();
      calendar = await api.doctorCalendar(doctorId);
      renderCalendar();
      await renderSlots();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '预约失败，请稍后重试', 'error');
      await renderSlots();
    }
  }

  calHost.addEventListener('click', (e) => {
    const btn = e.target.closest('.cal-day');
    if (!btn || btn.disabled) return;
    activeDate = btn.getAttribute('data-date');
    selected = null;
    renderCalendar();
    renderBookingBar();
    renderSlots();
  });

  slotBody.addEventListener('click', (e) => {
    const btn = e.target.closest('.slot');
    if (!btn || btn.disabled) return;
    const slotId = Number(btn.getAttribute('data-slot'));
    const scheduleId = Number(btn.getAttribute('data-schedule'));
    qsa('.slot', slotBody).forEach((s) => s.classList.remove('is-active'));
    btn.classList.add('is-active');
    // 从已加载的班次明细中取回号位信息，避免二次请求
    const schedule = scheduleMap.find((s) => s.id === scheduleId) || {};
    selected = {
      schedule: {
        id: scheduleId,
        periodLabel: schedule.periodLabel || (schedule.period === 'PM' ? '下午' : '上午'),
        startTime: schedule.startTime || '',
        endTime: schedule.endTime || '',
        slotMinutes: schedule.slotMinutes || 30,
      },
      slot: {
        id: slotId,
        seqNo: Number(btn.querySelector('.slot-no').textContent.replace(/\D/g, '')) || 1,
        startTime: btn.querySelector('.slot-time').textContent.trim(),
        endTime: '',
      },
    };
    // 结束时间用开始时间 + 号源粒度推算，展示更完整
    selected.slot.endTime = addMinutes(selected.slot.startTime, selected.schedule.slotMinutes);
    renderBookingBar();
  });

  renderCalendar();
  renderBookingBar();
  await renderSlots();
}

/** 预约成功票据弹层 */
export function showTicket(appointment) {
  const m = modal({
    title: '预约成功',
    body: `
      <div class="ticket">
        <div class="row-between" style="align-items:flex-start">
          <div>
            <div class="eyebrow">挂号单号</div>
            <div class="mono" style="font-size:var(--fs-md);letter-spacing:0.08em">${esc(
              appointment.appointmentNo,
            )}</div>
          </div>
          <div class="stamp">已预约</div>
        </div>
        <div class="hr"></div>
        <div class="grid grid-2" style="gap:var(--s3)">
          <div><div class="eyebrow">科室</div><div>${esc(appointment.departmentName)}</div></div>
          <div><div class="eyebrow">医生</div><div>${esc(appointment.doctorName)} ${esc(
            appointment.doctorTitle,
          )}</div></div>
          <div><div class="eyebrow">就诊日期</div><div class="mono">${esc(appointment.workDate)} ${esc(
            appointment.weekday,
          )}</div></div>
          <div><div class="eyebrow">就诊时段</div><div class="mono">${esc(appointment.visitTimeLabel)}（第 ${
              appointment.seqNo
            } 号）</div></div>
          <div><div class="eyebrow">就诊地点</div><div>${esc(appointment.departmentLocation || '门诊楼')}</div></div>
          <div><div class="eyebrow">挂号费</div><div class="mono">${money(appointment.fee)}</div></div>
        </div>
        <div class="note is-teal" style="margin-top:var(--s4)">
          请提前 15 分钟到达候诊区。如需取消，请在就诊开始前 ${
            state.meta ? state.meta.rules.cancelDeadlineHours : 2
          } 小时以上操作。
        </div>
      </div>`,
    footer: `<button class="btn btn-ghost" data-act="close">继续选号</button>
             <a class="btn btn-primary" href="#/appointments" data-act="go">查看我的预约</a>`,
  });
  m.footer.addEventListener('click', (e) => {
    if (e.target.getAttribute('data-act')) m.close();
  });
}

function pickFirstDate(calendar, today) {
  const usable = calendar.find((d) => !d.isPast && d.AM.remaining + d.PM.remaining > 0);
  if (usable) return usable.date;
  const anySchedule = calendar.find((d) => d.AM.status !== 'NONE' || d.PM.status !== 'NONE');
  return anySchedule ? anySchedule.date : today;
}

/** 'HH:mm' + 分钟数 */
function addMinutes(hhmm, minutes) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  const total = h * 60 + m + Number(minutes || 0);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
