/**
 * 个人中心：资料维护与口令修改。
 */
import { api, ApiError } from '../api.js';
import { state, updateUser, signOut } from '../store.js';
import { esc, qs, toast, formValues, withBusy } from '../ui.js';
import { railLayout, pageHead } from './common.js';

export default async function renderProfile(view) {
  const user = state.user;
  if (!user) {
    window.location.hash = '#/login';
    return;
  }

  view.innerHTML = railLayout({
    index: '06',
    label: '个人中心',
    content: `
      ${pageHead({
        index: '06',
        title: '个人中心',
        desc: '维护就诊人信息（姓名需与就诊卡一致），并可随时修改登录口令。',
      })}
      <div class="grid grid-2" style="align-items:start">
        <section class="panel">
          <div class="panel-head">
            <div>
              <div class="eyebrow">Profile</div>
              <h3 style="margin:2px 0 0">基本资料</h3>
            </div>
            <span class="pill pill-plain">${esc(user.roleLabel || '')}</span>
          </div>
          <div class="row" style="gap:var(--s4);margin-bottom:var(--s5)">
            <div class="avatar avatar-lg is-${esc(user.avatarColor || 'teal')}">${esc(user.realName.slice(0, 1))}</div>
            <div>
              <div class="serif" style="font-size:var(--fs-lg)">${esc(user.realName)}</div>
              <div class="muted mono" style="font-size:var(--fs-sm)">@${esc(user.username)}</div>
            </div>
          </div>
          <form class="stack" id="profile-form">
            <div class="grid grid-2" style="gap:var(--s3)">
              <div class="field">
                <label for="pf-name">姓名</label>
                <input class="input" id="pf-name" name="realName" value="${esc(user.realName)}" required />
              </div>
              <div class="field">
                <label for="pf-phone">手机号</label>
                <input class="input" id="pf-phone" name="phone" value="${esc(user.phone)}" inputmode="numeric" />
              </div>
              <div class="field">
                <label for="pf-gender">性别</label>
                <select class="select" id="pf-gender" name="gender">
                  <option value="" ${user.gender ? '' : 'selected'}>未填写</option>
                  <option value="M" ${user.gender === 'M' ? 'selected' : ''}>男</option>
                  <option value="F" ${user.gender === 'F' ? 'selected' : ''}>女</option>
                </select>
              </div>
              <div class="field">
                <label for="pf-birth">出生日期</label>
                <input class="input" id="pf-birth" name="birthDate" type="date" value="${esc(user.birthDate)}" />
              </div>
            </div>
            <button class="btn btn-primary" type="submit">保存资料</button>
          </form>
        </section>

        <section class="stack">
          <div class="panel">
            <div class="panel-head">
              <div>
                <div class="eyebrow">Security</div>
                <h3 style="margin:2px 0 0">修改登录口令</h3>
              </div>
            </div>
            <form class="stack" id="password-form">
              <div class="field">
                <label for="pw-old">原口令</label>
                <input class="input" id="pw-old" name="oldPassword" type="password" autocomplete="current-password" required />
              </div>
              <div class="field">
                <label for="pw-new">新口令</label>
                <input class="input" id="pw-new" name="newPassword" type="password" autocomplete="new-password" placeholder="6~32 位，需含字母与数字" required />
              </div>
              <button class="btn btn-primary" type="submit">更新口令</button>
            </form>
          </div>
          <div class="panel">
            <div class="eyebrow">Session</div>
            <h3 style="margin:2px 0 var(--s3)">登录状态</h3>
            <p class="muted" style="font-size:var(--fs-sm)">
              当前以 ${esc(user.roleLabel || '')} 身份登录。公共电脑使用后请及时退出。
            </p>
            <button class="btn btn-ghost" id="logout" type="button">退出登录</button>
          </div>
        </section>
      </div>`,
  });

  qs('#profile-form', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = formValues(e.currentTarget);
    const submit = qs('button[type="submit"]', e.currentTarget);
    try {
      await withBusy(submit, '保存中…', async () => {
        const updated = await api.updateProfile({
          realName: values.realName,
          phone: values.phone,
          gender: values.gender || undefined,
          birthDate: values.birthDate || undefined,
        });
        updateUser(updated);
        toast('资料已保存');
      });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '保存失败', 'error');
    }
  });

  qs('#password-form', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = formValues(e.currentTarget);
    const submit = qs('button[type="submit"]', e.currentTarget);
    try {
      await withBusy(submit, '提交中…', async () => {
        await api.changePassword({ oldPassword: values.oldPassword, newPassword: values.newPassword });
        toast('口令已更新，请重新登录');
        setTimeout(() => {
          signOut();
          window.location.hash = '#/login';
        }, 800);
      });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : '修改失败', 'error');
    }
  });

  qs('#logout', view).addEventListener('click', () => {
    signOut();
    toast('已退出登录');
    window.location.hash = '#/';
  });
}
