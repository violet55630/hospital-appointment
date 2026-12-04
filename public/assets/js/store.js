/**
 * 轻量全局状态。
 * 只保存"多个页面共享"的数据：当前用户、系统参数、未读通知数。
 * 页面私有数据不进 store，避免状态泄漏与难以追踪的隐式依赖。
 */
import { getCachedUser, setCachedUser, setToken } from './api.js';

const listeners = new Set();

export const state = {
  user: getCachedUser(),
  meta: null,
  unread: 0,
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify() {
  for (const fn of listeners) fn(state);
}

/** 登录成功后写入会话 */
export function signIn(token, user) {
  setToken(token);
  setCachedUser(user);
  state.user = user;
  notify();
}

/** 退出登录，清空会话与缓存 */
export function signOut() {
  setToken('');
  setCachedUser(null);
  state.user = null;
  state.unread = 0;
  notify();
}

/** 更新当前用户信息（修改资料后同步） */
export function updateUser(user) {
  setCachedUser(user);
  state.user = user;
  notify();
}

export function setMeta(meta) {
  state.meta = meta;
  notify();
}

export function setUnread(count) {
  const next = Number(count) || 0;
  if (next === state.unread) return;
  state.unread = next;
  notify();
}

/** 角色判断快捷方法 */
export const isPatient = () => state.user && state.user.role === 'PATIENT';
