/**
 * 首页：品牌主张 + 快速检索 + 科室导航 + 今日号源 + 医生推荐。
 */
import { api } from '../api.js';
import { state } from '../store.js';
import { esc, qs, dateRelative, money, icons } from '../ui.js';
import { railLayout, errorPanel } from './common.js';

export default async function renderLanding(view) {
  const meta = state.meta;
  const today = meta ? meta.today : '';
  view.innerHTML = railLayout({
    index: '00',
    label: '门诊总览',
    content: '<div class="skeleton" style="height:320px"></div>',
  });

  let departments = [];
  let doctors = [];
  let slots = [];
  try {
    [departments, doctors, slots] = await Promise.all([
      api.departments(),
      api.doctors(),
      api.slotSearch({ onlyAvailable: true }),
    ]);
  } catch (err) {
    view.innerHTML = railLayout({
      index: '00',
      label: '门诊总览',
      content: errorPanel(err.message, '/'),
    });
    return;
  }

  const todaySlots = slots.filter((s) => s.workDate === today);
  const remainingToday = todaySlots.reduce((sum, s) => sum + s.remaining, 0);
  const openDepts = departments.filter((d) => d.status === 'OPEN');
  const activeDoctors = doctors.filter((d) => d.status === 'ACTIVE');
  const topSchedules = [...slots]
    .sort((a, b) => b.remaining - a.remaining)
    .slice(0, 6);

  const name = state.user ? state.user.realName : '';
  const greeting = state.user
    ? `${esc(name)}，${esc(greetingWord())}`
    : '把排队的时间，还给<em>诊疗</em>本身';

  view.innerHTML = railLayout({
    index: '00',
    label: '门诊总览',
    content: `
      <section class="hero">
        <div>
          <div class="eyebrow">门诊预约 · 线上取号 · 电子病历</div>
          <h1 class="hero-title">${state.user ? greeting : '把排队的时间，还给<em>诊疗</em>本身'}</h1>
          <p class="hero-lead">
            ${
              state.user
                ? '今日号源已按科室与医生整理完毕，选择就诊日与时间段即可完成挂号；就诊前 2 小时仍可自助取消，号源立即回到号池。'
                : '按科室、医生与时间段在线取号：号源实时同步、一人一日限约两号、就诊前两小时可自助取消。线上完成的事情，就不必在窗口排队。'
            }
          </p>
          <div class="hero-actions">
            <a class="btn btn-primary btn-lg" href="#/doctors">开始预约${icons.arrow}</a>
            ${
              state.user && state.user.role === 'PATIENT'
                ? '<a class="btn btn-ghost btn-lg" href="#/appointments">我的预约</a>'
                : state.user
                  ? '<a class="btn btn-ghost btn-lg" href="#/console">进入工作台</a>'
                  : '<a class="btn btn-ghost btn-lg" href="#/login">已有账号，登录</a>'
            }
          </div>
        </div>
        <aside class="hero-aside">
          <div class="hero-metric"><span class="k">今日剩余号源</span><span class="v">${remainingToday}<small style="font-size:12px"> 个</small></span></div>
          <div class="hero-metric"><span class="k">开放科室</span><span class="v">${openDepts.length}</span></div>
          <div class="hero-metric"><span class="k">在岗医生</span><span class="v">${activeDoctors.length}</span></div>
          <div class="hero-metric" style="border-bottom:0"><span class="k">未来 7 天班次</span><span class="v">${new Set(slots.map((s) => s.scheduleId)).size}</span></div>
        </aside>
      </section>

      <form class="searchbar" id="search-form">
        <div class="field">
          <label for="sb-dept">就诊科室</label>
          <select class="select" id="sb-dept" name="departmentId">
            <option value="">全部科室</option>
            ${openDepts.map((d) => `<option value="${d.id}">${esc(d.name)} · ${esc(d.location)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sb-doctor">医生</label>
          <select class="select" id="sb-doctor" name="doctorId">
            <option value="">全部医生</option>
          </select>
        </div>
        <div class="field">
          <label for="sb-date">就诊日期</label>
          <select class="select" id="sb-date" name="date">
            <option value="">最近可约</option>
            ${buildDateOptions(today)}
          </select>
        </div>
        <div class="sb-action">
          <button class="btn btn-primary btn-block" type="submit">${icons.search} 查询号源</button>
        </div>
      </form>

      <section style="margin-top:var(--s7)">
        <div class="row-between" style="margin-bottom:var(--s4)">
          <div>
            <div class="eyebrow">Departments</div>
            <h2 style="margin:2px 0 0">按科室浏览</h2>
          </div>
          <a class="btn btn-ghost btn-sm" href="#/doctors">查看全部医生${icons.arrow}</a>
        </div>
        <div class="dept-grid">
          ${openDepts
            .map(
              (dept, index) => `
            <article class="dept-cell" data-dept="${dept.id}" tabindex="0" role="button">
              <div class="dept-no">${String(index + 1).padStart(2, '0')} / ${esc(dept.code)}</div>
              <div class="dept-name">${esc(dept.name)}</div>
              <div class="dept-meta">${esc(dept.doctorCount)} 位医生 · ${esc(dept.location)}</div>
              <div class="dept-left">${dept.todayRemaining ? `${dept.todayRemaining}` : '—'}</div>
            </article>`,
            )
            .join('')}
        </div>
        <p class="muted" style="font-size:var(--fs-xs);margin-top:var(--s2)">右上角数字为今日剩余号源数。</p>
      </section>

      <section style="margin-top:var(--s7)">
        <div class="row-between" style="margin-bottom:var(--s4)">
          <div>
            <div class="eyebrow">Available Now</div>
            <h2 style="margin:2px 0 0">余号较多的班次</h2>
          </div>
        </div>
        ${
          topSchedules.length === 0
            ? '<div class="panel"><p class="muted" style="margin:0">近期号源已约满，请稍后关注或联系导诊台。</p></div>'
            : `<div class="grid grid-3 stagger">${topSchedules.map(renderScheduleCard).join('')}</div>`
        }
      </section>

      <section style="margin-top:var(--s7)">
        <div class="row-between" style="margin-bottom:var(--s4)">
          <div>
            <div class="eyebrow">Doctors</div>
            <h2 style="margin:2px 0 0">本周出诊专家</h2>
          </div>
          <a class="btn btn-ghost btn-sm" href="#/doctors">全部医生${icons.arrow}</a>
        </div>
        <div class="grid grid-4 stagger">
          ${activeDoctors
            .slice()
            .sort((a, b) => b.weekRemaining - a.weekRemaining)
            .slice(0, 4)
            .map(renderDoctorCard)
            .join('')}
        </div>
      </section>
    `,
  });

  // 科室联动：选择科室后刷新医生下拉
  const deptSelect = qs('#sb-dept', view);
  const doctorSelect = qs('#sb-doctor', view);
  const fillDoctors = (deptId) => {
    const filtered = deptId ? activeDoctors.filter((d) => String(d.departmentId) === String(deptId)) : activeDoctors;
    doctorSelect.innerHTML =
      `<option value="">全部医生</option>` +
      filtered
        .map((d) => `<option value="${d.id}">${esc(d.name)} · ${esc(d.title)} · ${esc(d.specialty)}</option>`)
        .join('');
  };
  fillDoctors('');
  deptSelect.addEventListener('change', () => fillDoctors(deptSelect.value));

  qs('#search-form', view).addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const query = new URLSearchParams();
    ['departmentId', 'doctorId', 'date'].forEach((key) => {
      const value = form.elements[key].value;
      if (value) query.set(key, value);
    });
    window.location.hash = `#/doctors${query.toString() ? `?${query}` : ''}`;
  });

  view.addEventListener('click', (e) => {
    const cell = e.target.closest('.dept-cell');
    if (cell) window.location.hash = `#/doctors?departmentId=${cell.getAttribute('data-dept')}`;
  });
  view.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const cell = e.target.closest('.dept-cell');
    if (cell) window.location.hash = `#/doctors?departmentId=${cell.getAttribute('data-dept')}`;
  });
}

function greetingWord() {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

function buildDateOptions(today) {
  if (!today) return '';
  const options = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(`${today}T00:00:00`);
    d.setDate(d.getDate() + i);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    options.push(`<option value="${value}">${dateRelative(value, today)} ${value.slice(5)}</option>`);
  }
  return options.join('');
}

function renderScheduleCard(slot) {
  return `<article class="panel panel-tight">
      <div class="row-between">
        <div>
          <div class="eyebrow">${esc(slot.departmentName)}</div>
          <h3 style="margin:2px 0 2px">${esc(slot.doctorName)} <span class="tag">${esc(slot.doctorTitle)}</span></h3>
        </div>
        <div class="right">
          <div class="mono" style="font-size:var(--fs-lg);color:var(--teal)">${slot.remaining}</div>
          <div class="muted" style="font-size:var(--fs-xs)">剩余</div>
        </div>
      </div>
      <div class="row-wrap" style="margin-top:var(--s2)">
        <span class="pill pill-plain">${esc(slot.workDate)} ${esc(slot.weekday)}</span>
        <span class="pill pill-plain">${esc(slot.periodLabel)} ${esc(slot.startTime)}-${esc(slot.endTime)}</span>
        <span class="muted" style="font-size:var(--fs-sm)">${money(slot.consultFee)}</span>
      </div>
      <a class="btn btn-ghost btn-sm" style="margin-top:var(--s3)" href="#/doctor/${slot.doctorId}?date=${slot.workDate}&schedule=${slot.scheduleId}">选号预约</a>
    </article>`;
}

function renderDoctorCard(doctor) {
  return `<article class="doctor-card">
      <div class="dc-head">
        <div class="avatar avatar-lg is-${esc(doctor.avatarColor || 'teal')}">${esc(doctor.name.slice(0, 1))}</div>
        <div>
          <div class="dc-name">${esc(doctor.name)}</div>
          <div class="row-wrap" style="margin-top:2px">
            <span class="tag">${esc(doctor.title)}</span>
            <span class="muted" style="font-size:var(--fs-xs)">${esc(doctor.departmentName)}</span>
          </div>
        </div>
      </div>
      <p class="dc-specialty">${esc(doctor.specialty || '擅长常见病与多发病的规范诊治')}</p>
      <div class="dc-foot">
        <span class="dc-fee">${money(doctor.consultFee)}<small> 挂号费</small></span>
        <a class="btn btn-ghost btn-sm" href="#/doctor/${doctor.id}">选号${icons.arrow}</a>
      </div>
    </article>`;
}
