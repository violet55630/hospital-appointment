/**
 * 我的预约：按状态筛选、查看详情、自助取消。
 */
import { api, ApiError } from '../api.js';
import { state } from '../store.js';
import { esc, qs, qsa, toast, modal, confirmDialog, dateRelative, timeOnly, money, statusPill, emptyState, skeletonRows, withBusy } from '../ui.js';
import { railLayout, pageHead, errorPanel } from './common.js';

const FILTERS = [
  { value: '', label: '全部' },
  { value: 'BOOKED', label: '待就诊' },
  { value: 'CHECKED_IN', label: '就诊中' },
  { value: 'COMPLETED', label: '已完成' },
  { value: 'CANCELLED', label: '已取消' },
  { value: 'NO_SHOW', label: '爽约' },
];

export default async function renderAppointments(view, params, query) {
  const today = state.meta ? state.meta.today : '';
  let activeStatus = query.status || '';

  view.innerHTML = railLayout({
    index: '03',
    label: '我的预约',
    content: `
      ${pageHead({
        index: '03',
        title: '我的预约',
        desc: '查看全部挂号记录；待就诊的预约可在规定时间内自助取消，号源会立即释放给其他患者。',
        actions: `<a class="btn btn-primary btn-sm" href="#/doctors">继续预约</a>`,
      })}
      <div class="toolbar">
        <div class="filters" id="status-chips">
          ${FILTERS.map(
            (f) =>
              `<button class="chip" data-status="${f.value}" aria-pressed="${
                activeStatus === f.value
              }">${f.label}</button>`,
          ).join('')}
        </div>
        <span class="muted" style="font-size:var(--fs-sm)" id="count-hint"></span>
      </div>
      <div id="appt-list">${skeletonRows(3)}</div>`,
  });

  const listHost = qs('#appt-list', view);
  const countHint = qs('#count-hint', view);

  async function load() {
    listHost.innerHTML = skeletonRows(3);
    try {
      const list = await api.myAppointments({ status: activeStatus || undefined });
      countHint.textContent = `共 ${list.length} 条记录`;
      listHost.innerHTML = list.length
        ? `<div class="stack">${list.map((a) => appointmentCard(a, today)).join('')}</div>`
        : emptyState('还没有预约记录', '去"找医生"选择一个号源开始吧');
    } catch (err) {
      listHost.innerHTML = errorPanel(err.message, '/appointments');
    }
  }

  qs('#status-chips', view).addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    activeStatus = chip.getAttribute('data-status');
    qsa('.chip', view).forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    load();
  });

  listHost.addEventListener('click', async (e) => {
    const card = e.target.closest('.appt-card');
    if (!card) return;
    const id = Number(card.getAttribute('data-id'));
    const action = e.target.closest('[data-act]');

    if (action && action.getAttribute('data-act') === 'cancel') {
      const ok = await confirmDialog({
        title: '取消预约',
        message: '取消后号源将立即释放，如需再次就诊需重新预约。确定取消吗？',
        okText: '确认取消',
        danger: true,
      });
      if (!ok) return;
      try {
        await withBusy(action, '处理中…', () => api.cancelAppointment(id, { reason: '患者自助取消' }));
        toast('预约已取消，号源已释放');
        load();
      } catch (err) {
        toast(err instanceof ApiError ? err.message : '取消失败，请稍后重试', 'error');
      }
      return;
    }
    openDetail(id);
  });

  async function openDetail(id) {
    try {
      const detail = await api.appointmentDetail(id);
      const record = detail.record;
      modal({
        title: `预约详情 · ${detail.appointmentNo}`,
        wide: true,
        body: `
          <div class="grid grid-2" style="gap:var(--s3)">
            <div><div class="eyebrow">状态</div><div>${statusPill(detail.status)}</div></div>
            <div><div class="eyebrow">就诊时间</div><div class="mono">${esc(detail.workDate)} ${esc(
              detail.weekday,
            )} ${esc(detail.visitTimeLabel)}</div></div>
            <div><div class="eyebrow">科室</div><div>${esc(detail.departmentName)} · ${esc(
              detail.departmentLocation,
            )}</div></div>
            <div><div class="eyebrow">医生</div><div>${esc(detail.doctorName)} ${esc(detail.doctorTitle)}</div></div>
            <div><div class="eyebrow">就诊序号</div><div class="mono">第 ${detail.seqNo} 号</div></div>
            <div><div class="eyebrow">挂号费</div><div class="mono">${money(detail.fee)}</div></div>
            <div><div class="eyebrow">预约渠道</div><div>${esc(detail.sourceLabel)}</div></div>
            <div><div class="eyebrow">下单时间</div><div class="mono">${esc(detail.createdAt)}</div></div>
          </div>
          ${
            detail.status === 'CANCELLED'
              ? `<div class="note is-red" style="margin-top:var(--s4)">取消时间：${esc(
                  detail.cancelledAt,
                )}<br/>取消原因：${esc(detail.cancelReason)}</div>`
              : ''
          }
          ${
            record
              ? `<div class="hr"></div>
                 <h4 style="margin-bottom:var(--s3)">电子病历</h4>
                 <div class="stack-tight" style="font-size:var(--fs-sm)">
                   <div><span class="muted">主诉：</span>${esc(record.chiefComplaint || '—')}</div>
                   <div><span class="muted">诊断：</span><span class="strong">${esc(record.diagnosis)}</span></div>
                   <div><span class="muted">处方：</span>${esc(record.prescription || '—')}</div>
                   <div><span class="muted">医嘱：</span>${esc(record.advice || '—')}</div>
                   ${
                     record.followUpDate
                       ? `<div><span class="muted">复诊建议：</span>${esc(record.followUpDate)}</div>`
                       : ''
                   }
                 </div>`
              : ''
          }`,
        footer: `<button class="btn btn-ghost" data-act="close">关闭</button>`,
      });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载详情失败', 'error');
    }
  }

  await load();
}

export function appointmentCard(a, today) {
  const cls =
    a.status === 'CANCELLED'
      ? 'is-cancelled'
      : a.status === 'NO_SHOW'
        ? 'is-noshow'
        : a.status === 'COMPLETED'
          ? 'is-completed'
          : '';
  return `<article class="appt-card ${cls}" data-id="${a.id}">
      <div class="appt-when">
        <div class="d">${esc(a.workDate.slice(5))}</div>
        <div class="t">${esc(dateRelative(a.workDate, today))} ${esc(a.periodLabel)}</div>
        <div class="appt-no">${esc(timeOnly(a.visitStart))}</div>
      </div>
      <div>
        <div class="row-wrap" style="margin-bottom:2px">
          <span class="serif" style="font-size:var(--fs-md)">${esc(a.doctorName)}</span>
          <span class="tag">${esc(a.doctorTitle)}</span>
          ${statusPill(a.status)}
        </div>
        <div class="muted" style="font-size:var(--fs-sm)">
          ${esc(a.departmentName)} · 第 ${a.seqNo} 号 · ${esc(a.visitTimeLabel)} · ${money(a.fee)}
        </div>
        <div class="appt-no">单号 ${esc(a.appointmentNo)}</div>
      </div>
      <div class="row-wrap" style="justify-content:flex-end">
        <button class="btn btn-ghost btn-sm" data-act="detail" type="button">详情</button>
        ${
          a.canCancel
            ? `<button class="btn btn-danger btn-sm" data-act="cancel" type="button">取消预约</button>`
            : ''
        }
      </div>
    </article>`;
}
