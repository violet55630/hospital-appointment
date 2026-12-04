/**
 * 医生工作台：今日队列（叫号 / 填写病历 / 完成就诊 / 爽约）、我的排班、开具病历、工作量。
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
  dateRelative,
  money,
  statusPill,
  emptyState,
  skeletonRows,
  formValues,
  withBusy,
  timeOnly,
} from '../ui.js';
import { barChart, lineChart } from '../charts.js';
import { wideLayout, pageHead, errorPanel } from './common.js';

const TABS = [
  { key: 'queue', label: '今日队列' },
  { key: 'schedule', label: '我的排班' },
  { key: 'records', label: '开具病历' },
  { key: 'stats', label: '工作量' },
];

export default async function renderConsole(view, params, query) {
  const today = state.meta ? state.meta.today : '';
  let date = query.date || today;
  let tab = TABS.some((t) => t.key === query.tab) ? query.tab : 'queue';

  view.innerHTML = wideLayout(`
      ${pageHead({
        index: '07',
        title: `${state.user.realName} 医生的诊室`,
        desc: `${state.user.departmentName || ''} · ${state.user.roleLabel || '医生'}工作台：叫号接诊、书写病历、查看出诊安排与工作量。`,
      })}
      <div class="panel-flat" style="margin-bottom:var(--s4)">
        <div class="row-between" style="flex-wrap:wrap;gap:var(--s3)">
          <div class="filters" id="console-tabs">
            ${TABS.map(
              (t) =>
                `<button class="chip" data-tab="${t.key}" aria-pressed="${tab === t.key}">${t.label}</button>`,
            ).join('')}
          </div>
          <div class="row" style="gap:var(--s2)">
            <label class="label" for="wb-date">就诊日</label>
            <input class="input mono" type="date" id="wb-date" value="${esc(date)}" style="width:160px" />
          </div>
        </div>
      </div>
      <div id="console-body">${skeletonRows(4)}</div>
    `);

  const body = qs('#console-body', view);

  qs('#console-tabs', view).addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    tab = chip.getAttribute('data-tab');
    qsa('.chip', view).forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    load();
  });
  qs('#wb-date', view).addEventListener('change', (e) => {
    date = e.target.value || today;
    load();
  });

  async function load() {
    body.innerHTML = skeletonRows(4);
    try {
      if (tab === 'queue') body.innerHTML = await renderQueue();
      else if (tab === 'schedule') body.innerHTML = await renderSchedule();
      else if (tab === 'records') body.innerHTML = await renderRecords();
      else body.innerHTML = await renderStats();
      bindActions();
    } catch (err) {
      body.innerHTML = errorPanel(err.message, '/console');
    }
  }

  /* ------------------------------ 今日队列 ------------------------------ */
  async function renderQueue() {
    const data = await api.workbench({ date });
    const list = data.list;
    const waiting = list.filter((a) => a.status === 'BOOKED');
    const inProgress = list.filter((a) => a.status === 'CHECKED_IN');
    const completed = list.filter((a) => a.status === 'COMPLETED');
    const others = list.filter((a) => ['CANCELLED', 'NO_SHOW'].includes(a.status));

    return `
      <div class="wb-stats" style="margin-bottom:var(--s5)">
        ${statCard('当日预约', data.stats.total, '全部号源', '')}
        ${statCard('待就诊', data.stats.waiting, '候诊中', 'is-amber')}
        ${statCard('就诊中', data.stats.inProgress, '正在问诊', 'is-amber')}
        ${statCard('已完成', data.stats.completed, '已生成病历', 'is-moss')}
        ${statCard('爽约/取消', data.stats.noShow + data.stats.cancelled, '未到诊', 'is-red')}
      </div>

      ${
        inProgress.length
          ? `<section class="panel" style="margin-bottom:var(--s4);border-left:3px solid var(--amber)">
              <div class="row-between" style="margin-bottom:var(--s3)">
                <h3 style="margin:0">正在就诊</h3>
                <span class="pill pill-amber">${inProgress.length} 位患者</span>
              </div>
              <div class="stack">${inProgress.map((a) => queueItem(a, 'in'))}</div>
            </section>`
          : ''
      }

      <section class="panel" style="margin-bottom:var(--s4)">
        <div class="row-between" style="margin-bottom:var(--s3)">
          <h3 style="margin:0">候诊队列 · ${esc(date)} ${esc(dateRelative(date, today))}</h3>
          <span class="muted" style="font-size:var(--fs-sm)">按就诊序号排序</span>
        </div>
        ${
          waiting.length
            ? `<div class="stack">${waiting.map((a) => queueItem(a, 'wait'))}</div>`
            : emptyState('当前没有待就诊患者', '患者到院签到后即可在此叫号')
        }
      </section>

      <section class="panel">
        <div class="row-between" style="margin-bottom:var(--s3)">
          <h3 style="margin:0">已完成 / 异常号源</h3>
          <span class="muted" style="font-size:var(--fs-sm)">共 ${completed.length + others.length} 条</span>
        </div>
        ${
          completed.length + others.length
            ? `<div class="table-wrap"><table class="data">
                <thead><tr><th>序号</th><th>号别</th><th>患者</th><th>状态</th><th>单号</th></tr></thead>
                <tbody>${[...completed, ...others]
                  .map(
                    (a) => `<tr>
                      <td class="num">${a.seqNo}</td>
                      <td class="mono">${esc(a.visitTimeLabel)}</td>
                      <td>${esc(a.patientName)}</td>
                      <td>${statusPill(a.status)}</td>
                      <td class="mono" style="font-size:var(--fs-xs)">${esc(a.appointmentNo)}</td>
                    </tr>`,
                  )
                  .join('')}</tbody>
              </table></div>`
            : emptyState('暂无记录')
        }
      </section>`;
  }

  function statCard(label, value, hint, cls) {
    return `<div class="stat ${cls}">
        <div class="stat-label">${esc(label)}</div>
        <div class="stat-value">${value}</div>
        <div class="muted" style="font-size:var(--fs-xs)">${esc(hint)}</div>
      </div>`;
  }

  function queueItem(a, mode) {
    return `<article class="queue-item ${mode === 'in' ? 'is-in' : ''}" data-id="${a.id}">
        <div class="q-no">${a.seqNo}</div>
        <div>
          <div class="row-wrap" style="gap:var(--s2)">
            <span class="serif" style="font-size:var(--fs-md)">${esc(a.patientName)}</span>
            <span class="muted" style="font-size:var(--fs-xs)">${esc(a.patientGender === 'F' ? '女' : a.patientGender === 'M' ? '男' : '—')} · ${esc(a.patientPhone)}</span>
            ${statusPill(a.status)}
          </div>
          <div class="muted mono" style="font-size:var(--fs-sm)">
            ${esc(a.visitTimeLabel)} · ${esc(a.sourceLabel)} · ${money(a.fee)}
          </div>
        </div>
        <div class="row-wrap q-actions" style="justify-content:flex-end;gap:6px">
          ${
            a.status === 'BOOKED'
              ? `<button class="btn btn-primary btn-sm" data-act="checkin" data-id="${a.id}" type="button">叫号接诊</button>
                 <button class="btn btn-ghost btn-sm" data-act="noshow" data-id="${a.id}" type="button">爽约</button>`
              : ''
          }
          ${
            a.status === 'CHECKED_IN'
              ? `<button class="btn btn-primary btn-sm" data-act="complete" data-id="${a.id}" type="button">书写病历并完成</button>`
              : ''
          }
          ${
            a.status === 'COMPLETED'
              ? `<button class="btn btn-ghost btn-sm" data-act="view-record" data-id="${a.id}" type="button">查看病历</button>`
              : ''
          }
        </div>
      </article>`;
  }

  /* ------------------------------ 我的排班 ------------------------------ */
  async function renderSchedule() {
    const from = date;
    const to = shiftDate(from, 13);
    const list = await api.mySchedule({ from, to });
    if (!list.length) return emptyState('该时间段内没有排班', '排班由门诊部管理员统一生成');
    return `<div class="table-wrap"><table class="data">
        <thead><tr><th>日期</th><th>班次</th><th>坐诊时间</th><th>号源</th><th>状态</th><th>已约</th></tr></thead>
        <tbody>${list
          .map(
            (s) => `<tr>
              <td class="mono">${esc(s.workDate)} <span class="muted">${esc(s.weekday)}</span></td>
              <td>${esc(s.periodLabel)}</td>
              <td class="mono">${esc(s.startTime)}-${esc(s.endTime)}</td>
              <td class="num">${s.totalQuota}</td>
              <td>${statusPill(s.status === 'OPEN' ? 'OPEN' : 'STOPPED', s.status === 'OPEN' ? '正常出诊' : '已停诊')}</td>
              <td class="num">${s.bookedCount || 0}</td>
            </tr>`,
          )
          .join('')}</tbody>
      </table></div>`;
  }

  /* ------------------------------ 开具病历 ------------------------------ */
  async function renderRecords() {
    const list = await api.doctorRecords({});
    if (!list.length) return emptyState('还没有开具过病历', '完成一次接诊后，病历会自动归档');
    return `<div class="stack">${list
      .map(
        (r) => `<article class="panel panel-tight" data-record="${r.id}" style="cursor:pointer">
          <div class="row-between" style="align-items:flex-start">
            <div>
              <div class="eyebrow">${esc(r.workDate)} · ${esc(r.patientName)} · ${esc(r.departmentName)}</div>
              <div class="serif" style="font-size:var(--fs-md)">${esc(r.diagnosis)}</div>
            </div>
            <div class="right muted mono" style="font-size:var(--fs-xs)">
              <div>${esc(r.appointmentNo)}</div>
              <div>${esc(timeOnly(r.visitStart || r.createdAt))}</div>
            </div>
          </div>
          <p class="muted clamp-2" style="margin:var(--s2) 0 0;font-size:var(--fs-sm)">
            处方：${esc(r.prescription || '—')}　医嘱：${esc(r.advice || '—')}
          </p>
        </article>`,
      )
      .join('')}</div>`;
  }

  /* ------------------------------ 工作量 ------------------------------ */
  async function renderStats() {
    const from = shiftDate(today, -6);
    const to = today;
    const stats = await api.doctorStats({ from, to });
    const trend = stats.trend || [];
    return `<div class="grid grid-2" style="align-items:start">
        <section class="panel">
          <div class="eyebrow">近 7 天</div>
          <h3 style="margin:2px 0 var(--s4)">挂号量趋势</h3>
          ${lineChart(
            trend.map((d) => ({ label: d.date, short: d.date.slice(5), value: d.total })),
            { height: 180 },
          )}
        </section>
        <section class="panel">
          <div class="eyebrow">工作量</div>
          <h3 style="margin:2px 0 var(--s4)">本期指标</h3>
          <div class="stack-tight">
            <div class="row-between"><span class="muted">挂号总数</span><span class="mono">${stats.total} 人</span></div>
            <div class="row-between"><span class="muted">完成就诊</span><span class="mono">${stats.completed} 人</span></div>
            <div class="row-between"><span class="muted">爽约</span><span class="mono">${stats.noShow} 人</span></div>
            <div class="row-between"><span class="muted">完成率</span><span class="mono">${stats.completionRate}%</span></div>
            <div class="row-between"><span class="muted">本期挂号收入</span><span class="mono">${money(stats.revenue)}</span></div>
          </div>
          <div style="margin-top:var(--s4)">
            ${barChart(
              [
                { label: '已完成', value: stats.completed, color: 'var(--moss)' },
                { label: '爽约', value: stats.noShow, color: 'var(--red)' },
                { label: '待就诊', value: Math.max(0, stats.total - stats.completed - stats.noShow), color: 'var(--teal)' },
              ],
              { unit: ' 人' },
            )}
          </div>
        </section>
      </div>`;
  }

  /* ------------------------------ 事件绑定 ------------------------------ */
  function bindActions() {
    body.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.getAttribute('data-act');
        const id = Number(btn.getAttribute('data-id'));
        if (act === 'checkin') {
          try {
            await withBusy(btn, '叫号中…', () => api.doctorCheckin(id));
            toast('已叫号，患者进入就诊中');
            load();
          } catch (err) {
            toast(err instanceof ApiError ? err.message : '操作失败', 'error');
          }
        } else if (act === 'complete') {
          openRecordForm(id);
        } else if (act === 'noshow') {
          const ok = await confirmDialog({
            title: '标记爽约',
            message: '确认该患者未按时就诊？标记后号源将不可再使用，患者会收到通知。',
            okText: '确认爽约',
            danger: true,
          });
          if (!ok) return;
          try {
            await withBusy(btn, '处理中…', () => api.doctorNoShow(id));
            toast('已标记爽约');
            load();
          } catch (err) {
            toast(err instanceof ApiError ? err.message : '操作失败', 'error');
          }
        } else if (act === 'view-record') {
          try {
            const detail = await api.appointmentDetail(id);
            if (detail.record) showRecordDialog(detail.record);
            else toast('该预约尚未生成病历', 'warn');
          } catch (err) {
            toast(err instanceof ApiError ? err.message : '加载失败', 'error');
          }
        }
      });
    });

    body.querySelectorAll('[data-record]').forEach((node) => {
      node.addEventListener('click', async () => {
        try {
          const record = await api.recordDetail(Number(node.getAttribute('data-record')));
          showRecordDialog(record);
        } catch (err) {
          toast(err instanceof ApiError ? err.message : '加载失败', 'error');
        }
      });
    });
  }

  function showRecordDialog(record) {
    modal({
      title: `病历 · ${record.diagnosis}`,
      wide: true,
      body: `<div class="stack" style="font-size:var(--fs-sm)">
          <div class="grid grid-2" style="gap:var(--s3)">
            <div><div class="eyebrow">患者</div><div>${esc(record.patientName)}${
              record.patientAge !== null ? ` · ${record.patientAge} 岁` : ''
            }</div></div>
            <div><div class="eyebrow">就诊时间</div><div class="mono">${esc(record.workDate)} ${esc(
              record.visitTimeLabel,
            )}</div></div>
          </div>
          <div><div class="eyebrow">主诉</div><p style="margin:0">${esc(record.chiefComplaint || '—')}</p></div>
          <div><div class="eyebrow">现病史</div><p style="margin:0">${esc(record.presentIllness || '—')}</p></div>
          <div><div class="eyebrow">诊断</div><p style="margin:0" class="strong">${esc(record.diagnosis)}</p></div>
          <div><div class="eyebrow">处方</div><p style="margin:0">${esc(record.prescription || '—')}</p></div>
          <div><div class="eyebrow">医嘱</div><p style="margin:0">${esc(record.advice || '—')}</p></div>
        </div>`,
      footer: `<button class="btn btn-ghost" data-act="close">关闭</button>`,
    });
  }

  function openRecordForm(appointmentId) {
    const m = modal({
      title: '书写病历并完成就诊',
      wide: true,
      body: `<form id="record-form" class="stack">
          <div class="note is-teal">诊断结论为必填项；完成后该预约状态将变为「已完成」，患者可立即在"我的病历"中查看。</div>
          <div class="field">
            <label for="rc-chief">主诉</label>
            <input class="input" id="rc-chief" name="chiefComplaint" placeholder="如：头晕伴乏力 3 天" />
          </div>
          <div class="field">
            <label for="rc-illness">现病史</label>
            <textarea class="textarea" id="rc-illness" name="presentIllness" placeholder="起病时间、症状演变、伴随症状、已用药物等"></textarea>
          </div>
          <div class="field">
            <label for="rc-diagnosis">诊断结论 *</label>
            <input class="input" id="rc-diagnosis" name="diagnosis" placeholder="如：原发性高血压 1 级（低危）" required />
          </div>
          <div class="field">
            <label for="rc-prescription">处方 / 治疗</label>
            <textarea class="textarea" id="rc-prescription" name="prescription" placeholder="药品名称、规格、用法用量、疗程"></textarea>
          </div>
          <div class="grid grid-2" style="gap:var(--s3)">
            <div class="field">
              <label for="rc-advice">医嘱</label>
              <textarea class="textarea" id="rc-advice" name="advice" style="min-height:64px" placeholder="饮食、复诊、注意事项"></textarea>
            </div>
            <div class="field">
              <label for="rc-follow">建议复诊日期</label>
              <input class="input" id="rc-follow" name="followUpDate" type="date" />
            </div>
          </div>
        </form>`,
      footer: `<button class="btn btn-ghost" data-act="cancel">取消</button>
               <button class="btn btn-primary" data-act="save">完成就诊</button>`,
    });

    m.footer.addEventListener('click', async (e) => {
      const act = e.target.getAttribute('data-act');
      if (act === 'cancel') m.close();
      if (act !== 'save') return;
      const form = qs('#record-form', m.root);
      const values = formValues(form);
      if (!values.diagnosis || values.diagnosis.length < 2) {
        toast('请填写诊断结论（至少 2 个字符）', 'warn');
        qs('#rc-diagnosis', form).focus();
        return;
      }
      try {
        await withBusy(e.target, '提交中…', () =>
          api.doctorComplete(appointmentId, {
            chiefComplaint: values.chiefComplaint,
            presentIllness: values.presentIllness,
            diagnosis: values.diagnosis,
            prescription: values.prescription,
            advice: values.advice,
            followUpDate: values.followUpDate || undefined,
          }),
        );
        m.close();
        toast('就诊已完成，病历已归档');
        load();
      } catch (err) {
        toast(err instanceof ApiError ? err.message : '提交失败', 'error');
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
