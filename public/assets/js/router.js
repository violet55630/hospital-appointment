/**
 * 极简哈希路由。
 * 之所以不用前端框架路由：本项目无构建步骤，哈希路由可直接在 file/http 下工作，
 * 且刷新页面不会 404；路由匹配支持 /doctor/:id 形式的动态段。
 */

const routes = [];
let notFoundHandler = null;
let afterEach = null;

/**
 * 注册路由
 * @param {string} pattern 例如 '/doctor/:id'
 * @param {(params:object, query:object) => any} handler 渲染函数
 * @param {{auth?:boolean, roles?:string[]}} options 访问控制
 */
export function route(pattern, handler, options = {}) {
  const keys = [];
  const regex = new RegExp(
    `^${pattern
      .replace(/\//g, '\\/')
      .replace(/:([A-Za-z0-9_]+)/g, (_, key) => {
        keys.push(key);
        return '([^/]+)';
      })}$`,
  );
  routes.push({ regex, keys, handler, options, pattern });
}

export function setNotFound(handler) {
  notFoundHandler = handler;
}

/** 解析当前 hash：'#/doctor/3?from=...' -> { path:'/doctor/3', params, query } */
export function current() {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, queryStr = ''] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(queryStr));
  return { path: path || '/', query };
}

/** 跳转 */
export function navigate(path, { replace = false } = {}) {
  const target = `#${path}`;
  if (window.location.hash === target) {
    handle();
    return;
  }
  if (replace) window.location.replace(target);
  else window.location.hash = target;
}

/** 匹配并执行当前路由 */
export async function handle() {
  const { path, query } = current();
  for (const item of routes) {
    const match = item.regex.exec(path);
    if (!match) continue;
    const params = {};
    item.keys.forEach((key, index) => {
      params[key] = decodeURIComponent(match[index + 1]);
    });
    await item.handler(params, query, item.options);
    if (afterEach) afterEach(path, query);
    return;
  }
  if (notFoundHandler) await notFoundHandler(path, query);
  if (afterEach) afterEach(path, query);
}

/** 启动：监听 hashchange 并渲染首屏 */
export function start() {
  window.addEventListener('hashchange', () => {
    handle();
  });
  return handle();
}
