/**
 * 手绘 SVG 图表：折线（趋势）、条形（科室/医生排行）、环形（状态分布）。
 * 不引入图表库，一是压缩体积，二是可以完全贴合"临床档案"的视觉语言
 * （发丝线、等宽刻度、无填充阴影）。
 */

const NS = 'http://www.w3.org/2000/svg';

/** 折线图：展示按日挂号量趋势 */
export function lineChart(points, { width = 640, height = 180, label = '挂号量' } = {}) {
  if (!points || points.length === 0) return '<p class="muted">暂无趋势数据</p>';
  const pad = { l: 34, r: 12, t: 14, b: 26 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const maxVal = Math.max(4, ...points.map((p) => p.value));
  const stepX = points.length > 1 ? innerW / (points.length - 1) : innerW;
  const xOf = (i) => pad.l + i * stepX;
  const yOf = (v) => pad.t + innerH - (v / maxVal) * innerH;

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.value).toFixed(1)}`).join(' ');
  const area = `${path} L${xOf(points.length - 1).toFixed(1)},${pad.t + innerH} L${pad.l},${pad.t + innerH} Z`;
  const gridLines = [0, 0.5, 1]
    .map((r) => {
      const y = pad.t + innerH * r;
      const val = Math.round(maxVal * (1 - r));
      return `<line x1="${pad.l}" y1="${y}" x2="${width - pad.r}" y2="${y}"/>
              <text x="${pad.l - 6}" y="${y + 3}" text-anchor="end">${val}</text>`;
    })
    .join('');

  const dots = points
    .map(
      (p, i) =>
        `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(p.value).toFixed(1)}" r="2.6" fill="#0c5e53"><title>${p.label}：${p.value} 人</title></circle>`,
    )
    .join('');

  // 标签过多时抽稀，避免刻度拥挤
  const tickEvery = Math.ceil(points.length / 8);
  const xLabels = points
    .map((p, i) =>
      i % tickEvery === 0
        ? `<text x="${xOf(i).toFixed(1)}" y="${height - 8}" text-anchor="middle">${p.short || p.label}</text>`
        : '',
    )
    .join('');

  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}趋势图">
    <g class="chart-grid">${gridLines}</g>
    <path d="${area}" fill="rgba(12,94,83,0.10)"/>
    <path d="${path}" fill="none" stroke="#0c5e53" stroke-width="1.8" stroke-linejoin="round"/>
    ${dots}
    <g class="chart-axis">${xLabels}</g>
  </svg>`;
}

/** 横向条形图：科室 / 医生工作量排行 */
export function barChart(items, { max, unit = '人' } = {}) {
  if (!items || items.length === 0) return '<p class="muted">暂无排行数据</p>';
  const top = max || Math.max(1, ...items.map((i) => i.value));
  return `<div class="stack-tight">${items
    .map(
      (item) => `
      <div>
        <div class="row-between" style="font-size:var(--fs-sm);margin-bottom:4px">
          <span class="clamp-1">${escapeText(item.label)}</span>
          <span class="mono">${item.value}${unit}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.round((item.value / top) * 100)}%;background:${
          item.color || 'var(--teal)'
        }"></div></div>
      </div>`,
    )
    .join('')}</div>`;
}

/** 环形图：预约状态分布 */
export function donutChart(items, { size = 168, thickness = 20 } = {}) {
  const total = items.reduce((sum, i) => sum + i.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const cx = size / 2;
  const cy = size / 2;
  if (!total) {
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#eae5da" stroke-width="${thickness}"/></svg>`;
  }
  let offset = 0;
  const arcs = items
    .map((item) => {
      const len = (item.value / total) * c;
      const dash = `${len} ${c - len}`;
      const arc = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${item.color}" stroke-width="${thickness}"
        stroke-dasharray="${dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})">
        <title>${escapeText(item.label)}：${item.value}</title></circle>`;
      offset += len;
      return arc;
    })
    .join('');
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="状态分布">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#eae5da" stroke-width="${thickness}"/>
      ${arcs}
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-family="Georgia, serif" font-size="26" fill="#14201e">${total}</text>
      <text x="${cx}" y="${cy + 16}" text-anchor="middle" font-family="Consolas, monospace" font-size="9" fill="#6c7b77" letter-spacing="1.5">TOTAL</text>
    </svg>`;
}

function escapeText(text) {
  return String(text === null || text === undefined ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export const CHART_COLORS = {
  BOOKED: '#0c5e53',
  CHECKED_IN: '#9c600c',
  COMPLETED: '#44583a',
  CANCELLED: '#b6ae9c',
  NO_SHOW: '#96292b',
};
