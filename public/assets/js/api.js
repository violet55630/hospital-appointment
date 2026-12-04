/**
 * 接口访问层。
 * 所有与后端交互的代码集中在此文件：
 *  - 统一附带 Bearer 令牌；
 *  - 统一解析 { code, message, data } 契约；
 *  - 统一把业务错误抛出为 ApiError，交由页面层用 toast 呈现。
 */
const TOKEN_KEY = 'hosp_token';
const USER_KEY = 'hosp_user';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getCachedUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  } catch {
    return null;
  }
}

export function setCachedUser(user) {
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

/**
 * 通用请求方法
 * @param {string} path 以 / 开头的接口路径（不含 /api 前缀）
 * @param {{method?:string, body?:object, auth?:boolean, query?:object}} options
 */
export async function request(path, options = {}) {
  const { method = 'GET', body, query } = options;
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let url = `/api${path}`;
  if (query) {
    const usable = Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '');
    if (usable.length) url += `?${new URLSearchParams(usable).toString()}`;
  }

  let res;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    throw new ApiError('NETWORK_ERROR', '网络连接失败，请检查后端服务是否已启动', 0);
  }

  let payload = {};
  try {
    payload = await res.json();
  } catch {
    payload = {};
  }

  if (!res.ok || (payload.code !== 0 && payload.code !== undefined)) {
    if (res.status === 401) {
      setToken('');
      setCachedUser(null);
    }
    throw new ApiError(payload.code || `HTTP_${res.status}`, payload.message || '请求失败', res.status);
  }
  return payload.data;
}

export const api = {
  /* --------------------------- 认证 --------------------------- */
  register: (body) => request('/auth/register', { method: 'POST', body }),
  login: (body) => request('/auth/login', { method: 'POST', body }),
  me: () => request('/auth/me'),
  updateProfile: (body) => request('/auth/profile', { method: 'PUT', body }),
  changePassword: (body) => request('/auth/password', { method: 'PUT', body }),

  /* --------------------------- 公共查询 --------------------------- */
  meta: () => request('/meta'),
  departments: (query) => request('/departments', { query }),
  doctors: (query) => request('/doctors', { query }),
  doctorDetail: (id) => request(`/doctors/${id}`),
  doctorCalendar: (id, query) => request(`/doctors/${id}/calendar`, { query }),
  doctorSchedules: (id, query) => request(`/doctors/${id}/schedules`, { query }),
  slotSearch: (query) => request('/slots/search', { query }),
  scheduleSlots: (id) => request(`/schedules/${id}/slots`),

  /* --------------------------- 患者 --------------------------- */
  book: (body) => request('/appointments', { method: 'POST', body }),
  myAppointments: (query) => request('/appointments/mine', { query }),
  appointmentDetail: (id) => request(`/appointments/${id}`),
  cancelAppointment: (id, body) => request(`/appointments/${id}/cancel`, { method: 'POST', body }),
  myRecords: (query) => request('/records/mine', { query }),
  recordDetail: (id) => request(`/records/${id}`),

  /* --------------------------- 通知 --------------------------- */
  notifications: (query) => request('/notifications', { query }),
  unreadCount: () => request('/notifications/unread-count'),
  readNotification: (id) => request(`/notifications/${id}/read`, { method: 'POST' }),
  readAllNotifications: () => request('/notifications/read-all', { method: 'POST' }),

  /* --------------------------- 医生 --------------------------- */
  workbench: (query) => request('/doctor/workbench', { query }),
  mySchedule: (query) => request('/doctor/schedule', { query }),
  doctorCheckin: (id) => request(`/doctor/appointments/${id}/checkin`, { method: 'POST' }),
  doctorComplete: (id, body) => request(`/doctor/appointments/${id}/complete`, { method: 'POST', body }),
  doctorNoShow: (id) => request(`/doctor/appointments/${id}/no-show`, { method: 'POST' }),
  doctorRecords: (query) => request('/doctor/records', { query }),
  doctorStats: (query) => request('/doctor/stats', { query }),

  /* --------------------------- 管理员 --------------------------- */
  adminDashboard: () => request('/admin/stats/dashboard'),
  adminDepartments: (query) => request('/admin/departments', { query }),
  adminCreateDepartment: (body) => request('/admin/departments', { method: 'POST', body }),
  adminUpdateDepartment: (id, body) => request(`/admin/departments/${id}`, { method: 'PUT', body }),
  adminDeleteDepartment: (id) => request(`/admin/departments/${id}`, { method: 'DELETE' }),
  adminDoctors: (query) => request('/admin/doctors', { query }),
  adminCreateDoctor: (body) => request('/admin/doctors', { method: 'POST', body }),
  adminUpdateDoctor: (id, body) => request(`/admin/doctors/${id}`, { method: 'PUT', body }),
  adminSchedules: (query) => request('/admin/schedules', { query }),
  adminBatchSchedules: (body) => request('/admin/schedules/batch', { method: 'POST', body }),
  adminSetScheduleStatus: (id, status) => request(`/admin/schedules/${id}/status`, { method: 'PUT', body: { status } }),
  adminSlots: (scheduleId) => request(`/admin/schedules/${scheduleId}/slots`),
  adminStopSlot: (id) => request(`/admin/slots/${id}/stop`, { method: 'PUT' }),
  adminRestoreSlot: (id) => request(`/admin/slots/${id}/restore`, { method: 'PUT' }),
  adminAppointments: (query) => request('/admin/appointments', { query }),
  adminCancelAppointment: (id, body) => request(`/admin/appointments/${id}/cancel`, { method: 'POST', body }),
  adminUsers: (query) => request('/admin/users', { query }),
  adminSetUserStatus: (id, status) => request(`/admin/users/${id}/status`, { method: 'PUT', body: { status } }),
  adminResetUserPassword: (id, newPassword) =>
    request(`/admin/users/${id}/reset-password`, { method: 'POST', body: { newPassword } }),
  adminLogs: (query) => request('/admin/logs', { query }),
  adminSettings: () => request('/admin/settings'),
  adminUpdateSettings: (values) => request('/admin/settings', { method: 'PUT', body: { values } }),
  adminSweep: () => request('/admin/system/sweep', { method: 'POST' }),
};
