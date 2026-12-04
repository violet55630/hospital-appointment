/**
 * 登录 / 注册页。
 * 左侧为品牌叙述面板（深墨底 + 衬线引言），右侧为表单区，形成"档案扉页"的观感。
 */
import { api, ApiError } from '../api.js';
import { signIn, state } from '../store.js';
import { esc, qs, qsa, toast, formValues, withBusy } from '../ui.js';

const DEMO = [
  { role: '患者', username: 'patient01', password: 'Patient@123' },
  { role: '医生', username: 'doctor1001', password: 'Doctor@123' },
  { role: '管理员', username: 'admin', password: 'Admin@123' },
];

export default function renderAuth(view, params, query, mode = 'login') {
  if (state.user) {
    window.location.hash = state.user.role === 'PATIENT' ? '#/' : state.user.role === 'DOCTOR' ? '#/console' : '#/admin';
    return;
  }

  view.innerHTML = `<div class="auth-layout">
      <aside class="auth-aside">
        <div>
          <div class="eyebrow" style="color:rgba(251,250,246,0.6)">${esc(
            state.meta ? state.meta.hospitalName : '湛江市第一人民医院',
          )}</div>
          <p class="auth-quote">每一次挂号，都是与一位医生之间的一次约定。</p>
          <small style="display:block;margin-top:var(--s3);font-family:var(--font-mono);font-size:var(--fs-xs);letter-spacing:0.18em;color:rgba(251,250,246,0.5)">
            OUTPATIENT · APPOINTMENT · RECORD
          </small>
        </div>
        <div style="position:relative;z-index:1">
          <div class="hero-metric" style="border-bottom-color:rgba(251,250,246,0.18)">
            <span class="k" style="color:rgba(251,250,246,0.6)">预约提前量</span>
            <span class="v" style="color:var(--paper-2)">${esc(
              state.meta ? state.meta.rules.bookingMaxDays : 7,
            )} 天</span>
          </div>
          <div class="hero-metric" style="border-bottom-color:rgba(251,250,246,0.18)">
            <span class="k" style="color:rgba(251,250,246,0.6)">自助取消截止</span>
            <span class="v" style="color:var(--paper-2)">就诊前 ${esc(
              state.meta ? state.meta.rules.cancelDeadlineHours : 2,
            )} 小时</span>
          </div>
          <div class="hero-metric" style="border-bottom:0">
            <span class="k" style="color:rgba(251,250,246,0.6)">每日限约</span>
            <span class="v" style="color:var(--paper-2)">${esc(state.meta ? state.meta.rules.maxPerDay : 2)} 个号</span>
          </div>
        </div>
      </aside>

      <div class="auth-form-wrap">
        <div class="auth-card">
          <div class="auth-tabs">
            <button type="button" data-mode="login" class="${mode === 'login' ? 'is-active' : ''}">登录</button>
            <button type="button" data-mode="register" class="${mode === 'register' ? 'is-active' : ''}">注册</button>
          </div>
          <div id="auth-body"></div>
        </div>
      </div>
    </div>`;

  const body = qs('#auth-body', view);
  const tabs = qsa('.auth-tabs button', view);
  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-mode');
      tabs.forEach((b) => b.classList.toggle('is-active', b === btn));
      window.location.hash = next === 'register' ? '#/register' : '#/login';
    });
  });

  if (mode === 'register') renderRegisterForm(body);
  else renderLoginForm(body);
}

function renderLoginForm(body) {
  body.innerHTML = `
    <form class="stack" id="login-form" novalidate>
      <div class="field">
        <label for="username">用户名</label>
        <input class="input" id="username" name="username" autocomplete="username" placeholder="请输入用户名" required />
      </div>
      <div class="field">
        <label for="password">登录口令</label>
        <input class="input" id="password" name="password" type="password" autocomplete="current-password" placeholder="请输入登录口令" required />
      </div>
      <button class="btn btn-primary btn-block btn-lg" type="submit">登录</button>
      <div class="demo-accounts">
        <div class="eyebrow" style="margin-bottom:6px">演示账号（点击自动填充）</div>
        <div class="row-wrap">
          ${DEMO.map(
            (d) =>
              `<button type="button" class="chip demo-fill" data-u="${d.username}" data-p="${d.password}">${d.role} ${d.username}</button>`,
          ).join('')}
        </div>
      </div>
    </form>`;

  const form = qs('#login-form', body);
  qsa('.demo-fill', body).forEach((btn) => {
    btn.addEventListener('click', () => {
      form.elements.username.value = btn.getAttribute('data-u');
      form.elements.password.value = btn.getAttribute('data-p');
      form.elements.password.focus();
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = formValues(form);
    if (!values.username || !values.password) {
      toast('请输入用户名与口令', 'warn');
      return;
    }
    const submit = qs('button[type="submit"]', form);
    try {
      await withBusy(submit, '登录中…', async () => {
        const data = await api.login({ username: values.username, password: values.password });
        signIn(data.token, data.user);
        toast(`欢迎回来，${data.user.realName}`);
        const target = data.user.role === 'PATIENT' ? '#/' : data.user.role === 'DOCTOR' ? '#/console' : '#/admin';
        window.location.hash = target;
      });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '登录失败，请稍后重试', 'error');
    }
  });
}

function renderRegisterForm(body) {
  body.innerHTML = `
    <form class="stack" id="register-form" novalidate>
      <div class="field">
        <label for="reg-username">用户名</label>
        <input class="input" id="reg-username" name="username" autocomplete="username" placeholder="字母开头，4~20 位" required />
        <span class="hint">用于登录，注册后不可修改</span>
      </div>
      <div class="field">
        <label for="reg-name">真实姓名</label>
        <input class="input" id="reg-name" name="realName" placeholder="与就诊卡一致" required />
      </div>
      <div class="grid grid-2" style="gap:var(--s3)">
        <div class="field">
          <label for="reg-phone">手机号</label>
          <input class="input" id="reg-phone" name="phone" inputmode="numeric" placeholder="11 位手机号" />
        </div>
        <div class="field">
          <label for="reg-gender">性别</label>
          <select class="select" id="reg-gender" name="gender">
            <option value="">未填写</option>
            <option value="M">男</option>
            <option value="F">女</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label for="reg-birth">出生日期</label>
        <input class="input" id="reg-birth" name="birthDate" type="date" />
      </div>
      <div class="field">
        <label for="reg-password">设置口令</label>
        <input class="input" id="reg-password" name="password" type="password" autocomplete="new-password" placeholder="6~32 位，需含字母与数字" required />
      </div>
      <button class="btn btn-primary btn-block btn-lg" type="submit">注册并登录</button>
      <p class="muted" style="font-size:var(--fs-xs);margin:0">
        注册即表示同意医院《在线预约服务须知》。系统仅保存就诊必需信息，口令经加盐摘要后存储。
      </p>
    </form>`;

  const form = qs('#register-form', body);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = formValues(form);
    const submit = qs('button[type="submit"]', form);
    try {
      await withBusy(submit, '注册中…', async () => {
        await api.register({
          username: values.username,
          password: values.password,
          realName: values.realName,
          phone: values.phone || undefined,
          gender: values.gender || undefined,
          birthDate: values.birthDate || undefined,
        });
        const data = await api.login({ username: values.username, password: values.password });
        signIn(data.token, data.user);
        toast('注册成功，已为您自动登录');
        window.location.hash = '#/';
      });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '注册失败，请稍后重试', 'error');
    }
  });
}
