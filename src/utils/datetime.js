'use strict';
/**
 * 日期时间工具。
 * 系统内一律使用"本地时间字符串"：日期 'YYYY-MM-DD'，时间 'HH:mm'，时刻 'YYYY-MM-DD HH:mm:ss'。
 * 这样做可以避免 SQLite 与 JSON 传输中的时区偏移问题，且便于按字符串直接比较/排序。
 */
const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Date -> 'YYYY-MM-DD' */
function fmtDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Date -> 'YYYY-MM-DD HH:mm:ss' */
function fmtDateTime(d) {
  return `${fmtDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** 当前日期 'YYYY-MM-DD' */
function today() {
  return fmtDate(new Date());
}

/** 当前时刻 'YYYY-MM-DD HH:mm:ss' */
function now() {
  return fmtDateTime(new Date());
}

/** 'YYYY-MM-DD' -> Date（本地时区 00:00:00） */
function parseDate(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

/** 'YYYY-MM-DD HH:mm:ss' -> Date（本地时区） */
function parseDateTime(value) {
  const s = String(value).trim().replace('T', ' ');
  const [datePart, timePart = '00:00:00'] = s.split(' ');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm, ss] = timePart.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, ss || 0, 0);
}

/** 日期加减天数，返回 'YYYY-MM-DD' */
function addDays(dateStr, days) {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + days);
  return fmtDate(d);
}

/** 遍历日期区间（含首尾），返回 'YYYY-MM-DD' 数组 */
function dateRange(from, to) {
  const result = [];
  let cur = from;
  let guard = 0;
  while (cur <= to && guard < 400) {
    result.push(cur);
    cur = addDays(cur, 1);
    guard += 1;
  }
  return result;
}

/** 'HH:mm' -> 分钟数，如 '08:30' -> 510 */
function timeToMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + (m || 0);
}

/** 分钟数 -> 'HH:mm' */
function minutesToTime(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

/** 组合日期与时间 -> 'YYYY-MM-DD HH:mm:ss' */
function combine(dateStr, hhmm) {
  return `${dateStr} ${hhmm.length === 5 ? `${hhmm}:00` : hhmm}`;
}

/** 计算两个时刻相差小时数（to - from），可为负 */
function diffHours(fromDateTime, toDateTime) {
  return (parseDateTime(toDateTime).getTime() - parseDateTime(fromDateTime).getTime()) / 3600000;
}

/** 是否合法日期字符串 'YYYY-MM-DD' */
function isValidDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return false;
  const d = parseDate(dateStr);
  return fmtDate(d) === dateStr;
}

/** 是否合法时间字符串 'HH:mm' */
function isValidTime(hhmm) {
  if (!/^\d{2}:\d{2}$/.test(String(hhmm || ''))) return false;
  const [h, m] = hhmm.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

/** 星期中文名 */
function weekdayCn(dateStr) {
  return WEEKDAY_CN[parseDate(dateStr).getDay()];
}

/** 比较两个时刻，返回 -1/0/1 */
function compareDateTime(a, b) {
  const ta = parseDateTime(a).getTime();
  const tb = parseDateTime(b).getTime();
  return ta === tb ? 0 : ta < tb ? -1 : 1;
}

module.exports = {
  fmtDate,
  fmtDateTime,
  today,
  now,
  parseDate,
  parseDateTime,
  addDays,
  dateRange,
  timeToMinutes,
  minutesToTime,
  combine,
  diffHours,
  isValidDate,
  isValidTime,
  weekdayCn,
  compareDateTime,
};
