'use strict';
/**
 * 数据访问层（Persistence Layer）。
 * 使用 Node.js 22.5+ 内置的 node:sqlite 同步驱动，好处是：
 *  1. 无需编译原生扩展，开箱即用（便于评审者复现）；
 *  2. 单进程内所有 SQL 同步执行，天然与事件循环串行，
 *     再配合 BEGIN IMMEDIATE 事务与 CAS 更新语句即可保证号源一致性。
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');

let db = null;
let depth = 0;

/** 打开（或复用）数据库连接，并执行建表脚本 */
function open() {
  const file = config.dbFile;
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const instance = new DatabaseSync(file);
  instance.exec('PRAGMA journal_mode = WAL;');
  instance.exec('PRAGMA foreign_keys = ON;');
  instance.exec('PRAGMA busy_timeout = 5000;');
  instance.exec('PRAGMA synchronous = NORMAL;');
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  instance.exec(schema);
  return instance;
}

/** 获取数据库句柄（首次调用时惰性初始化） */
function getDb() {
  if (!db) db = open();
  return db;
}

/** 关闭连接（测试收尾、进程退出时调用） */
function closeDb() {
  if (db) {
    try {
      db.close();
    } catch {
      /* 忽略重复关闭 */
    }
    db = null;
    depth = 0;
  }
}

/**
 * 事务包装器。
 * 使用 BEGIN IMMEDIATE 立即获取写锁，避免"先读后写"之间被其它连接插入，
 * 是号源并发控制的第一道防线；嵌套调用时复用外层事务（不重复 BEGIN）。
 * @template T
 * @param {() => T} fn 事务体
 * @returns {T}
 */
function transaction(fn) {
  const conn = getDb();
  if (depth > 0) {
    // 已处于事务中，直接执行，由最外层统一提交/回滚
    depth += 1;
    try {
      return fn();
    } finally {
      depth -= 1;
    }
  }
  conn.exec('BEGIN IMMEDIATE');
  depth = 1;
  try {
    const result = fn();
    conn.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      conn.exec('ROLLBACK');
    } catch {
      /* 回滚失败时保持原始异常 */
    }
    throw err;
  } finally {
    depth = 0;
  }
}

/** 便捷查询：返回全部行 */
function all(sql, ...params) {
  return getDb().prepare(sql).all(...params);
}

/** 便捷查询：返回首行 */
function get(sql, ...params) {
  return getDb().prepare(sql).get(...params);
}

/** 便捷写入：返回 { changes, lastInsertRowid } */
function run(sql, ...params) {
  return getDb().prepare(sql).run(...params);
}

/** 当前时间快照，供服务层统一使用 */
function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(
    d.getMinutes(),
  )}:${p(d.getSeconds())}`;
}

module.exports = { getDb, closeDb, transaction, all, get, run, nowIso };
