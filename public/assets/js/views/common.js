/**
 * 视图公共片段：页头、左侧索引栏、加载失败提示。
 */
import { esc } from '../ui.js';
import { state } from '../store.js';

/**
 * 页头：大号衬线标题 + 编号 + 说明 + 右侧操作区
 * @param {{index?:string, title:string, desc?:string, actions?:string}} options
 */
export function pageHead({ index = '', title, desc = '', actions = '' }) {
  return `<header class="page-head">
      <div>
        <div class="eyebrow">${esc(state.meta ? state.meta.hospitalName : '湛江市第一人民医院')}</div>
        <div class="page-title">
          ${index ? `<span class="idx">${esc(index)}</span>` : ''}
          <h1>${esc(title)}</h1>
        </div>
        ${desc ? `<p class="page-desc">${esc(desc)}</p>` : ''}
      </div>
      ${actions ? `<div class="row-wrap">${actions}</div>` : ''}
    </header>`;
}

/**
 * 带左侧索引栏的页面骨架。
 * 索引栏使用竖排文字与描边数字，是"临床档案"视觉方向的核心元素。
 */
export function railLayout({ index = '01', label = '', content }) {
  return `<div class="layout-rail">
      <aside class="rail" aria-hidden="true">
        <div class="rail-index">${esc(index)}</div>
        <div class="rail-label">${esc(label)}</div>
        <div class="rail-rule"></div>
      </aside>
      <div class="view-enter">${content}</div>
    </div>`;
}

/** 不需要索引栏的宽版页面骨架 */
export function wideLayout(content) {
  return `<div class="view-enter" style="max-width:var(--max-w);margin:0 auto;padding:0 var(--s5)">${content}</div>`;
}

/** 统一错误占位 */
export function errorPanel(message, retryPath = '') {
  return `<div class="panel" style="text-align:center">
      <h3>加载失败</h3>
      <p class="muted">${esc(message)}</p>
      ${retryPath ? `<a class="btn btn-ghost" href="#${retryPath}">重新加载</a>` : ''}
    </div>`;
}
