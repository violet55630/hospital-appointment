/**
 * 应用入口：构建外框（页眉 / 主体 / 页脚）、注册路由、恢复登录态、轮询未读通知。
 */
import { api, ApiError, getCachedUser } from './api.js';
import { state, subscribe, signOut, setMeta, setUnread, updateUser } from './store.js';
import { esc, qs, qsa, toast, icons } from './ui.js';
import { route, setNotFound, start, navigate, current } from './router.js';
import renderLanding from './views/landing.js';
import renderAuth from './views/auth.js';
import { renderDoctorList, renderDoctorDetail } from './views/doctors.js';
import renderAppointments from './views/appointments.js';
import renderRecords from './views/records.js';
import renderNotifications from './views/notifications.js';
import renderProfile from './views/profile.js';
import renderConsole from './views/doctorConsole.js';
import renderAdmin from './views/admin.js';

const root = qs('#app');

/** 角色 -> 导航项 */
function navItems() {
  if (!state.user) {
    return [
      { href: '#/', label: '首页' },
      { href: '#/doctors', label: '找医生' },
      { href: '#/login', label: '登录 / 注册' },
    ];
  }
  if (state.user.role === 'PATIENT') {
    return [
      { href: '#/', label: '首页' },
      { href: '#/doctors', label: '找医生' },
      { href: '#/appointments', label: '我的预约' },
      { href: '#/records', label: '我的病历' },
      { href: '#/notifications', label: '通知' },
    ];
  }
  if (state.user.role === 'DOCTOR') {
    return [
      { href: '#/console', label: '医生工作台' },
      { href: '#/console?tab=schedule', label: '我的排班' },
      { href: '#/console?tab=records', label: '开具病历' },
      { href: '#/console?tab=stats', label: '工作量' },
      { href: '#/notifications', label: '通知' },
    ];
  }
  return [
    { href: '#/admin', label: '管理后台' },
    { href: '#/admin?tab=schedules', label: '排班与号源' },
    { href: '#/admin?tab=appointments', label: '预约管理' },
    { href: '#/admin?tab=logs', label: '审计日志' },
    { href: '#/notifications', label: '通知' },
  ];
}

/** 渲染外框（只在角色变化时重建） */
function renderShell() {
  const user = state.user;
  const items = navItems();
  const hospitalName = state.meta ? state.meta.hospitalName : '湛江市第一人民医院';
  const hour = new Date().getHours();
  const clockText = `门诊时间 08:00—17:00 · ${hour < 12 ? '上午' : '下午'}诊`;

  root.innerHTML = `
    <header class="masthead">
      <div class="masthead-inner">
        <a class="brand" href="#/">
          <span class="brand-mark">十</span>
          <span class="brand-text">
            <span class="brand-name">${esc(hospitalName)}</span>
            <span class="brand-sub">Appointment System</span>
          </span>
        </a>
        <nav class="nav" id="main-nav">
          ${items.map((i) => `<a href="${i.href}" data-href="${i.href}">${esc(i.label)}</a>`).join('')}
        </nav>
        <div class="masthead-tools">
          <span class="hd-meta">${esc(clockText)}</span>
          ${
            user
              ? `<button class="bell" id="bell" type="button" aria-label="消息通知">
                   ${icons.bell}<span class="bell-dot ${state.unread > 0 ? 'is-on' : ''}" id="bell-dot">${
                     state.unread > 99 ? '99+' : state.unread
                   }</span>
                 </button>`
              : ''
          }
          ${
            user
              ? `<div class="row" style="gap:6px">
                   <button class="user-chip" id="user-chip" type="button" aria-label="账号菜单">
                     <span class="avatar is-${esc(user.avatarColor || 'teal')}">${esc(user.realName.slice(0, 1))}</span>
                     <span style="font-size:var(--fs-sm)">${esc(user.realName)}</span>
                   </button>
                   <button class="bell" id="logout" type="button" aria-label="退出登录">${icons.logout}</button>
                 </div>`
              : `<a class="btn btn-ghost btn-sm" href="#/login" style="border-color:rgba(251,250,246,.3);color:var(--paper-2)">登录</a>`
          }
        </div>
      </div>
    </header>
    <main class="main" id="view"></main>
    <footer class="foot">
      <div class="foot-inner">
        <span>${esc(hospitalName)} · 预约挂号系统 v1.0</span>
        <span class="mono">门诊时间 08:00—17:00 ｜ 咨询电话 0571-8888 0000</span>
        <span>《软件工程》课程期末综合实践 · 24软件2班 第11组</span>
      </div>
    </footer>`;

  const bell = qs('#bell');
  if (bell) {
    bell.addEventListener('click', () => navigate('/notifications'));
  }
  const logout = qs('#logout');
  if (logout) {
    logout.addEventListener('click', () => {
      signOut();
      toast('已退出登录');
      navigate('/');
    });
  }
  const chip = qs('#user-chip');
  if (chip) {
    chip.addEventListener('click', () => navigate('/profile'));
  }
  highlightNav();
}

/** 高亮当前导航项 */
function highlightNav() {
  const { path, query } = current();
  qsa('#main-nav a').forEach((a) => {
    const target = a.getAttribute('data-href');
    const [targetPath, targetQuery] = target.replace('#', '').split('?');
    let active = targetPath === path;
    if (active && targetQuery) {
      const expectTab = new URLSearchParams(targetQuery).get('tab');
      active = expectTab === (query.tab || (path === '/console' ? 'queue' : 'overview'));
      // 医生工作台默认展示 queue；后台默认展示 overview
      if (path === '/console' && expectTab === 'queue' && !query.tab) active = true;
      if (path === '/admin' && expectTab === 'overview' && !query.tab) active = true;
    }
    a.classList.toggle('is-active', Boolean(active));
  });
}

/** 更新未读角标（不重建外框） */
function syncBell() {
  const dot = qs('#bell-dot');
  if (!dot) return;
  const count = state.unread;
  dot.textContent = count > 99 ? '99+' : String(count);
  dot.classList.toggle('is-on', count > 0);
}

/** 页面容器 */
function viewHost() {
  return qs('#view');
}

/** 渲染一个页面：带统一错误捕获 */
async function paint(renderFn, params = {}, query = {}, extra) {
  const host = viewHost();
  host.innerHTML = '';
  try {
    await renderFn(host, params, query, extra);
  } catch (err) {
    const message = err instanceof ApiError ? err.message : err && err.message ? err.message : '页面渲染失败';
    host.innerHTML = `<div class="layout-rail" style="grid-template-columns:minmax(0,1fr)">
        <div class="panel" style="text-align:center">
          <h3>页面加载失败</h3>
          <p class="muted">${esc(message)}</p>
          <a class="btn btn-ghost" href="#/">返回首页</a>
        </div>
      </div>`;
    if (!(err instanceof ApiError)) console.error(err);
  }
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

/** 需要登录的页面包装 */
function requireAuth(roles, renderFn) {
  return async (params, query) => {
    if (!state.user) {
      toast('请先登录', 'warn');
      navigate('/login', { replace: true });
      return;
    }
    if (roles && !roles.includes(state.user.role)) {
      toast('当前账号无权访问该页面', 'error');
      navigate(state.user.role === 'PATIENT' ? '/' : state.user.role === 'DOCTOR' ? '/console' : '/admin', {
        replace: true,
      });
      return;
    }
    await paint(renderFn, params, query);
    highlightNav();
  };
}

/* ------------------------------ 路由表 ------------------------------ */
route('/', async () => {
  await paint(renderLanding);
  highlightNav();
});
route('/login', async () => {
  await paint(renderAuth, {}, {}, 'login');
  highlightNav();
});
route('/register', async () => {
  await paint(renderAuth, {}, {}, 'register');
  highlightNav();
});
route('/doctors', async (params, query) => {
  await paint(renderDoctorList, params, query);
  highlightNav();
});
route('/doctor/:id', async (params, query) => {
  await paint(renderDoctorDetail, params, query);
  highlightNav();
});
route('/appointments', requireAuth(['PATIENT'], renderAppointments));
route('/records', requireAuth(['PATIENT'], renderRecords));
route('/notifications', requireAuth(null, renderNotifications));
route('/profile', requireAuth(null, renderProfile));
route('/console', requireAuth(['DOCTOR'], renderConsole));
route('/admin', requireAuth(['ADMIN'], renderAdmin));

setNotFound(async (path) => {
  viewHost().innerHTML = `<div class="layout-rail" style="grid-template-columns:minmax(0,1fr)">
      <div class="panel" style="text-align:center">
        <div class="eyebrow">404</div>
        <h1 style="margin-top:var(--s2)">这个页面不在档案里</h1>
        <p class="muted">路径 <code>${esc(path)}</code> 不存在，可能是链接过期。</p>
        <a class="btn btn-primary" href="#/">回到首页</a>
      </div>
    </div>`;
});

/* ------------------------------ 启动 ------------------------------ */
async function bootstrap() {
  // 先渲染骨架外框，避免首屏空白
  renderShell();

  // 系统参数（医院名称、业务规则）是多个页面的依赖，首页渲染前必须就绪
  try {
    const meta = await api.meta();
    setMeta(meta);
    document.title = `${meta.hospitalName} · 预约挂号`;
  } catch (err) {
    toast('无法连接后端服务，请确认已执行 npm start', 'error');
  }

  // 恢复登录态：本地有令牌时回查一次用户信息，令牌过期则自动清理
  if (getCachedUser()) {
    try {
      const me = await api.me();
      updateUser(me);
    } catch {
      signOut();
    }
  }

  renderShell();
  subscribe(() => {
    syncBell();
  });

  await start();

  // 未读通知轮询（60 秒），页面隐藏时跳过，避免无谓请求
  if (state.user) {
    refreshUnread();
    setInterval(() => {
      if (!document.hidden && state.user) refreshUnread();
    }, 60000);
  }
  window.addEventListener('hashchange', highlightNav);
}

async function refreshUnread() {
  try {
    const data = await api.unreadCount();
    setUnread(data.unread);
  } catch {
    /* 静默失败：未读数不是关键路径 */
  }
}

bootstrap();
