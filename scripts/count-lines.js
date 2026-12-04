'use strict';
/**
 * 代码规模统计（对应报告 4.3 节“代码规模统计”）。
 *
 * 统计口径说明：
 *  - 代码行数：文件全部物理行数；
 *  - 有效代码行数：剔除空行与纯注释行（含 // 、/* ... *\/ 、<!-- -->、/* CSS *\/）后的行数，
 *    与课程"有效代码"口径一致（不含框架代码、第三方库、生成代码）。
 *
 * 运行：npm run lines
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

/** 需要统计的目录与扩展名（第三方库 node_modules 与构建产物不在统计范围） */
const TARGETS = [
  { module: '后端-工具与中间件', dir: 'src/utils', ext: ['.js'] },
  { module: '后端-数据访问层', dir: 'src/db', ext: ['.js', '.sql'] },
  { module: '后端-业务服务', dir: 'src/services', ext: ['.js'] },
  { module: '后端-接口路由', dir: 'src/routes', ext: ['.js'] },
  { module: '后端-中间件装配', dir: 'src/middleware', ext: ['.js'] },
  { module: '后端-入口与配置', dir: 'src', ext: ['.js'], maxDepth: 1 },
  { module: '前端-样式设计系统', dir: 'public/assets/css', ext: ['.css'] },
  { module: '前端-脚本与视图', dir: 'public/assets/js', ext: ['.js'] },
  { module: '前端-页面模板', dir: 'public', ext: ['.html'], maxDepth: 1 },
  { module: '测试-单元与接口', dir: 'test', ext: ['.js'] },
  { module: '脚本-运维与演示', dir: 'scripts', ext: ['.js'] },
];

/** 递归收集文件 */
function collect(dir, ext, maxDepth) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  const result = [];
  const walk = (current, depth) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (maxDepth !== undefined && depth >= maxDepth) continue;
        walk(full, depth + 1);
        continue;
      }
      if (ext.includes(path.extname(entry.name))) result.push(full);
    }
  };
  walk(abs, 1);
  return result;
}

/**
 * 统计单个文件的行数
 * @returns {{total:number, blank:number, comment:number, effective:number}}
 */
function countFile(file) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/);
  let blank = 0;
  let comment = 0;
  let inBlock = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      blank += 1;
      continue;
    }
    if (inBlock) {
      comment += 1;
      if (line.includes('*/') || line.includes('-->')) inBlock = false;
      continue;
    }
    if (line.startsWith('//') || line.startsWith('--') || line.startsWith('#')) {
      comment += 1;
      continue;
    }
    if (line.startsWith('/*') || line.startsWith('<!--')) {
      comment += 1;
      if (!(line.includes('*/') || line.includes('-->'))) inBlock = true;
      continue;
    }
    // 行内块注释：如 code; /* 说明 */ 计为有效代码
  }
  const total = lines.length;
  return { total, blank, comment, effective: total - blank - comment };
}

function main() {
  const rows = [];
  for (const target of TARGETS) {
    const files = collect(target.dir, target.ext, target.maxDepth);
    const stat = files.reduce(
      (acc, file) => {
        const one = countFile(file);
        acc.files += 1;
        acc.total += one.total;
        acc.effective += one.effective;
        return acc;
      },
      { files: 0, total: 0, effective: 0 },
    );
    rows.push({ module: target.module, ...stat });
  }

  const sum = rows.reduce(
    (acc, row) => ({ files: acc.files + row.files, total: acc.total + row.total, effective: acc.effective + row.effective }),
    { files: 0, total: 0, effective: 0 },
  );

  const pad = (value, width) => String(value).padEnd(width, ' ');
  console.log('');
  console.log('┌──────────────────────────────┬────────┬──────────┬──────────────┐');
  console.log('│ 模块                         │ 文件数 │ 代码行数 │ 有效代码行数 │');
  console.log('├──────────────────────────────┼────────┼──────────┼──────────────┤');
  for (const row of rows) {
    console.log(
      `│ ${pad(row.module, 28)} │ ${pad(row.files, 6)} │ ${pad(row.total, 8)} │ ${pad(row.effective, 12)} │`,
    );
  }
  console.log('├──────────────────────────────┼────────┼──────────┼──────────────┤');
  console.log(`│ ${pad('合计', 28)} │ ${pad(sum.files, 6)} │ ${pad(sum.total, 8)} │ ${pad(sum.effective, 12)} │`);
  console.log('└──────────────────────────────┴────────┴──────────┴──────────────┘');
  console.log('');
  console.log(`统计口径：有效代码行数 = 代码行数 - 空行 - 纯注释行（不含 node_modules 与第三方库）`);
  console.log(`考核区间 3000~6000 行，当前有效代码 ${sum.effective} 行。`);
  console.log('');
}

if (require.main === module) {
  main();
}

module.exports = { countFile, collect, TARGETS };
