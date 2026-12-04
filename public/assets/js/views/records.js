/**
 * 我的病历：按诊断/科室/医生检索，查看明细。
 */
import { api, ApiError } from '../api.js';
import { esc, qs, toast, modal, emptyState, skeletonRows, icons } from '../ui.js';
import { railLayout, pageHead, errorPanel } from './common.js';

export default async function renderRecords(view, params, query) {
  let keyword = query.keyword || '';

  view.innerHTML = railLayout({
    index: '04',
    label: '我的病历',
    content: `
      ${pageHead({
        index: '04',
        title: '我的病历',
        desc: '每次就诊完成后，医生填写的主诉、诊断、处方与医嘱都会归档到这里，可随时查阅。',
      })}
      <div class="toolbar">
        <form class="row" id="record-search" style="gap:var(--s2)">
          <input class="input" name="keyword" placeholder="按诊断、科室或医生搜索" style="width:280px" value="${esc(
            keyword,
          )}" />
          <button class="btn btn-ghost btn-sm" type="submit">${icons.search} 搜索</button>
        </form>
        <span class="muted" style="font-size:var(--fs-sm)" id="count-hint"></span>
      </div>
      <div id="record-list">${skeletonRows(3)}</div>`,
  });

  const host = qs('#record-list', view);
  const hint = qs('#count-hint', view);

  async function load() {
    host.innerHTML = skeletonRows(3);
    try {
      const list = await api.myRecords({ keyword: keyword || undefined });
      hint.textContent = `共 ${list.length} 份病历`;
      host.innerHTML = list.length
        ? `<div class="stack">${list.map(recordItem).join('')}</div>`
        : emptyState('暂无病历记录', '完成就诊后，医生填写的病历会自动出现在这里');
    } catch (err) {
      host.innerHTML = errorPanel(err.message, '/records');
    }
  }

  qs('#record-search', view).addEventListener('submit', (e) => {
    e.preventDefault();
    keyword = e.currentTarget.elements.keyword.value.trim();
    load();
  });

  host.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-record]');
    if (!item) return;
    const id = Number(item.getAttribute('data-record'));
    try {
      const record = await api.recordDetail(id);
      modal({
        title: `电子病历 · ${record.diagnosis}`,
        wide: true,
        body: `
          <div class="grid grid-2" style="gap:var(--s3)">
            <div><div class="eyebrow">就诊时间</div><div class="mono">${esc(record.workDate)} ${esc(
              record.weekday,
            )} ${esc(record.visitTimeLabel)}</div></div>
            <div><div class="eyebrow">科室 / 医生</div><div>${esc(record.departmentName)} · ${esc(
              record.doctorName,
            )} ${esc(record.doctorTitle)}</div></div>
            <div><div class="eyebrow">患者</div><div>${esc(record.patientName)}${
              record.patientAge !== null ? ` · ${record.patientAge} 岁` : ''
            }</div></div>
            <div><div class="eyebrow">挂号单号</div><div class="mono">${esc(record.appointmentNo)}</div></div>
          </div>
          <div class="hr"></div>
          <div class="stack" style="font-size:var(--fs-base)">
            <div><div class="eyebrow">主诉</div><p style="margin:0">${esc(record.chiefComplaint || '—')}</p></div>
            <div><div class="eyebrow">现病史</div><p style="margin:0">${esc(record.presentIllness || '—')}</p></div>
            <div><div class="eyebrow">诊断</div><p style="margin:0" class="serif strong">${esc(record.diagnosis)}</p></div>
            <div><div class="eyebrow">处方</div><p style="margin:0">${esc(record.prescription || '—')}</p></div>
            <div><div class="eyebrow">医嘱</div><p style="margin:0">${esc(record.advice || '—')}</p></div>
            ${
              record.followUpDate
                ? `<div><div class="eyebrow">建议复诊</div><p style="margin:0" class="mono">${esc(
                    record.followUpDate,
                  )}</p></div>`
                : ''
            }
          </div>`,
        footer: `<button class="btn btn-ghost" data-act="close">关闭</button>`,
      });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '加载病历失败', 'error');
    }
  });

  await load();
}

function recordItem(record) {
  return `<article class="record-item" data-record="${record.id}" style="cursor:pointer">
      <div class="rmark"></div>
      <div>
        <div class="row-between" style="align-items:flex-start">
          <div>
            <div class="eyebrow">${esc(record.workDate)} · ${esc(record.departmentName)}</div>
            <div class="rdiag">${esc(record.diagnosis)}</div>
          </div>
          <div class="right muted" style="font-size:var(--fs-xs)">
            <div>${esc(record.doctorName)} ${esc(record.doctorTitle)}</div>
            <div class="mono">${esc(record.appointmentNo)}</div>
          </div>
        </div>
        <p class="muted clamp-2" style="margin:var(--s2) 0 0;font-size:var(--fs-sm)">
          主诉：${esc(record.chiefComplaint || '—')}　处方：${esc(record.prescription || '—')}
        </p>
      </div>
    </article>`;
}
