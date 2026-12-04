/**
 * 视图工具库：HTML 转义、DOM 构造、弹层、吐司、格式化。
 * 采用"模板字符串 + 统一转义"的方式拼装视图，好处是结构直观、体量小；
 * 所有动态内容必须经过 esc()，避免 XSS。
 */

/** HTML 转义（所有用户可控文本都必须经过它） */
export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 由 HTML 字符串创建元素 */
export function el(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html).trim();
  return tpl.content.firstElementChild;
}

export function qs(selector, root = document) {
  return root.querySelector(selector);
}
export function qsa(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

/* ------------------------------ 吐司 ------------------------------ */
let toastHost = null;

function ensureToastHost() {
  if (!toastHost) {
    toastHost = el('<div class="toast-host" role="status" aria-live="polite"></div>');
    document.body.appendChild(toastHost);
  }
  return toastHost;
}

/**
 * 轻提示
 * @param {string} message
 * @param {'ok'|'error'|'warn'} type
 */
export function toast(message, type = 'ok') {
  const host = ensureToastHost();
  const node = el(`<div class="toast ${type === 'ok' ? '' : `is-${type}`}">${esc(message)}</div>`);
  host.appendChild(node);
  setTimeout(() => {
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 260);
  }, type === 'error' ? 4200 : 2800);
}

/* ------------------------------ 弹层 ------------------------------ */
/**
 * 打开一个模态框
 * @param {{title:string, body:string, footer?:string, wide?:boolean, onMount?:Function}} options
 * @returns {{close:Function, root:HTMLElement, body:HTMLElement, footer:HTMLElement}}
 */
export function modal(options) {
  const mask = el(`
    <div class="modal-mask">
      <div class="modal ${options.wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(
        options.title,
      )}">
        <div class="modal-head">
          <h3>${esc(options.title)}</h3>
          <button class="modal-close" type="button" aria-label="关闭">×</button>
        </div>
        <div class="modal-body">${options.body || ''}</div>
        ${options.footer ? `<div class="modal-foot">${options.footer}</div>` : ''}
      </div>
    </div>
  `);
  document.body.appendChild(mask);
  document.body.style.overflow = 'hidden';

  const close = () => {
    mask.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });
  qs('.modal-close', mask).addEventListener('click', close);

  const handle = {
    close,
    root: mask,
    body: qs('.modal-body', mask),
    footer: qs('.modal-foot', mask),
  };
  if (typeof options.onMount === 'function') options.onMount(handle);
  return handle;
}

/**
 * 二次确认框
 * @returns {Promise<boolean>}
 */
export function confirmDialog({ title = '请确认', message, okText = '确定', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      body: `<p style="margin:0;line-height:1.8">${esc(message)}</p>`,
      footer: `<button class="btn btn-ghost" data-act="no">取消</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="yes">${esc(okText)}</button>`,
    });
    m.footer.addEventListener('click', (e) => {
      const act = e.target.getAttribute('data-act');
      if (!act) return;
      m.close();
      resolve(act === 'yes');
    });
  });
}

/* ------------------------------ 格式化 ------------------------------ */
export const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 相对日期描述：今天 / 明天 / 周三 */
export function dateRelative(dateStr, today) {
  if (!dateStr) return '';
  if (dateStr === today) return '今天';
  const t = new Date(`${today}T00:00:00`);
  const d = new Date(`${dateStr}T00:00:00`);
  const diff = Math.round((d - t) / 86400000);
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  return WEEKDAYS[d.getDay()];
}

/** 2026-12-01 09:30:00 -> 09:30 */
export function timeOnly(dt) {
  return String(dt || '').slice(11, 16);
}

export const STATUS_META = {
  BOOKED: { label: '待就诊', cls: 'pill-teal', tone: 'teal' },
  CHECKED_IN: { label: '就诊中', cls: 'pill-amber', tone: 'amber' },
  COMPLETED: { label: '已完成', cls: 'pill-moss', tone: 'moss' },
  CANCELLED: { label: '已取消', cls: 'pill-muted', tone: 'muted' },
  NO_SHOW: { label: '爽约', cls: 'pill-red', tone: 'red' },
  AVAILABLE: { label: '可预约', cls: 'pill-teal', tone: 'teal' },
  STOPPED: { label: '已停诊', cls: 'pill-muted', tone: 'muted' },
  OPEN: { label: '开放', cls: 'pill-teal', tone: 'teal' },
  ACTIVE: { label: '在岗', cls: 'pill-moss', tone: 'moss' },
  LEAVE: { label: '停诊', cls: 'pill-muted', tone: 'muted' },
  DISABLED: { label: '已停用', cls: 'pill-red', tone: 'red' },
};

export function statusPill(status, text) {
  const meta = STATUS_META[status] || { label: status, cls: 'pill-muted' };
  return `<span class="pill ${meta.cls}">${esc(text || meta.label)}</span>`;
}

/** 金额：挂号费为整数元 */
export function money(value) {
  return `¥${Number(value || 0)}`;
}

/** 空状态占位 */
export function emptyState(title, hint = '') {
  return `<div class="empty">
      <div class="empty-mark">空空如也</div>
      <p class="serif" style="font-size:var(--fs-md);color:var(--ink-2);margin-bottom:6px">${esc(title)}</p>
      ${hint ? `<p style="margin:0;font-size:var(--fs-sm)">${esc(hint)}</p>` : ''}
    </div>`;
}

/** 骨架屏（列表加载态） */
export function skeletonRows(count = 4) {
  return `<div class="stack">${Array.from({ length: count })
    .map(() => `<div class="skeleton" style="height:54px"></div>`)
    .join('')}</div>`;
}

/** 表单序列化：返回 name -> value 对象 */
export function formValues(formEl) {
  const values = {};
  qsa('input, select, textarea', formEl).forEach((input) => {
    if (!input.name) return;
    if (input.type === 'checkbox') values[input.name] = input.checked;
    else values[input.name] = input.value.trim();
  });
  return values;
}

/** 按钮加载态包装：执行期间禁用按钮并显示"处理中" */
export async function withBusy(button, busyText, task) {
  const original = button ? button.textContent : '';
  if (button) {
    button.disabled = true;
    button.textContent = busyText || '处理中…';
  }
  try {
    return await task();
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = original;
    }
  }
}

/* ------------------------------ 图标 ------------------------------ */
export const icons = {
  bell: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5H4.5S6 13 6 9Z"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>',
  search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg>',
  arrow: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  calendar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>',
  doc: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  user: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
  check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m4 12 5 5L20 6"/></svg>',
  logout: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 8l-4 4 4 4M6 12h9"/></svg>',
  plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
};
