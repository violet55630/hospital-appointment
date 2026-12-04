/**
 * 通知中心：预约成功、取消、停诊、就诊完成等事件的消息列表。
 */
import { api, ApiError } from '../api.js';
import { setUnread } from '../store.js';
import { esc, qs, toast, emptyState, skeletonRows } from '../ui.js';
import { railLayout, pageHead, errorPanel } from './common.js';

export default async function renderNotifications(view) {
  view.innerHTML = railLayout({
    index: '05',
    label: '消息通知',
    content: `
      ${pageHead({
        index: '05',
        title: '消息通知',
        desc: '挂号成功、预约取消、医生停诊与就诊完成等关键事件都会在此提醒。',
        actions: `<button class="btn btn-ghost btn-sm" id="read-all" type="button">全部标为已读</button>`,
      })}
      <div class="toolbar">
        <div class="filters" id="notify-chips">
          <button class="chip" data-unread="false" aria-pressed="true">全部消息</button>
          <button class="chip" data-unread="true" aria-pressed="false">仅未读</button>
        </div>
        <span class="muted" style="font-size:var(--fs-sm)" id="notify-hint"></span>
      </div>
      <div id="notify-list">${skeletonRows(4)}</div>`,
  });

  const host = qs('#notify-list', view);
  const hint = qs('#notify-hint', view);
  let onlyUnread = false;

  async function load() {
    host.innerHTML = skeletonRows(4);
    try {
      const data = await api.notifications({ onlyUnread });
      setUnread(data.unread);
      hint.textContent = `未读 ${data.unread} 条`;
      host.innerHTML = data.list.length
        ? `<div class="stack">${data.list.map(item).join('')}</div>`
        : emptyState('暂无通知', '系统会在预约状态变化时通知您');
    } catch (err) {
      host.innerHTML = errorPanel(err.message, '/notifications');
    }
  }

  function item(n) {
    const toneCls =
      n.tone === 'teal' ? 'pill-teal' : n.tone === 'amber' ? 'pill-amber' : n.tone === 'red' ? 'pill-red' : 'pill-muted';
    return `<article class="panel panel-tight ${n.isRead ? '' : 'is-unread'}" data-id="${n.id}" style="${
      n.isRead ? 'opacity:.82' : 'border-left:3px solid var(--teal)'
    }">
        <div class="row-between" style="align-items:flex-start">
          <div class="row-wrap" style="gap:var(--s2)">
            <span class="pill ${toneCls}">${esc(n.typeLabel)}</span>
            <span class="strong">${esc(n.title)}</span>
          </div>
          <span class="muted mono" style="font-size:var(--fs-xs)">${esc(n.createdAt)}</span>
        </div>
        <p class="muted" style="margin:var(--s2) 0 0;font-size:var(--fs-sm)">${esc(n.content)}</p>
        ${
          n.isRead
            ? ''
            : `<button class="btn-link" data-read="${n.id}" style="margin-top:6px;font-size:var(--fs-xs)">标为已读</button>`
        }
      </article>`;
  }

  qs('#notify-chips', view).addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    onlyUnread = chip.getAttribute('data-unread') === 'true';
    qs('#notify-chips', view)
      .querySelectorAll('.chip')
      .forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    load();
  });

  qs('#read-all', view).addEventListener('click', async () => {
    try {
      await api.readAllNotifications();
      toast('已全部标为已读');
      load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '操作失败', 'error');
    }
  });

  host.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-read]');
    if (!btn) return;
    try {
      await api.readNotification(Number(btn.getAttribute('data-read')));
      load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '操作失败', 'error');
    }
  });

  await load();
}
