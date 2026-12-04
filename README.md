# 医院预约挂号系统

> 《软件工程》课程期末综合实践 · 24软件2班 第 11 组
> 选题：**7 医院预约挂号系统**（科室管理、医生排班、号源管理、预约挂号、就诊记录、取消预约、管理员后台）

一个可运行、可演示的**医院门诊预约挂号系统**，覆盖患者、医生、管理员三类角色，
核心业务包含排班与号源生成、并发安全挂号、取消退号、叫号接诊、电子病历与统计报表。

---

## 一、快速开始

```bash
# 1. 安装依赖（仅 Web 框架；数据库使用 Node 内置 node:sqlite，无需编译）
npm install

# 2. 启动服务（首次启动自动写入演示数据）
npm start
# 控制台输出访问地址，默认 http://127.0.0.1:3000

# 3. 浏览器打开 http://127.0.0.1:3000
```

### 演示账号

| 角色 | 用户名 | 口令 | 说明 |
| --- | --- | --- | --- |
| 管理员 | `admin` | `Admin@123` | 门诊部管理员，可管理科室/医生/排班/号源/账号/参数 |
| 医生 | `doctor1001` | `Doctor@123` | 内科·陈立群（主任医师），可叫号接诊、书写病历 |
| 患者 | `patient01` | `Patient@123` | 演示患者“李明”，可预约、取消、查看病历 |

> 医生账号 `doctor1001` ~ `doctor1016`，患者账号 `patient01` ~ `patient05`，口令规则同上。

### 常用命令

```bash
npm start          # 启动服务（空库自动初始化演示数据）
npm run dev        # 开发模式（文件变更自动重启）
npm run seed       # 写入演示数据（已有数据则跳过）
npm run reset      # 清空并重建演示数据
npm test           # 运行单元测试 + 接口测试（node:test）
npm run test:e2e   # 运行界面自动化验收（需要本机 Edge/Chrome）
npm run test:all   # 全部测试
npm run smoke      # 端到端冒烟脚本（需先启动服务）
npm run perf       # 并发压测（需先启动服务）
npm run lines      # 统计代码规模（报告 4.3 节口径）
```

---

## 二、技术栈

| 类别 | 选型 | 说明 |
| --- | --- | --- |
| 运行环境 | Node.js ≥ 22.5（推荐 22 LTS 及以上） | 使用内置 `node:sqlite`，无需编译原生扩展 |
| Web 框架 | Express 4 | 中间件式路由，分层清晰 |
| 数据库 | SQLite 3.54（文件库，WAL 模式） | 单文件部署，评审者可零配置复现 |
| 前端 | 原生 ES Module + 自研 CSS 设计系统 | 无构建步骤，`npm start` 即可运行 |
| 认证 | JWT（HS256，自研实现） | 无状态令牌 + 每请求回查账号状态 |
| 口令存储 | PBKDF2-HMAC-SHA256 + 随机盐（12 万次迭代） | 见 `src/utils/password.js` |
| 测试 | node:test + puppeteer-core（驱动本机 Edge） | 单元、接口、并发、界面自动化 |
| 版本控制 | Git | 分支策略与提交规范见报告 4.4 节 |

---

## 三、目录结构

```
.
├── src/                     # 后端源码
│   ├── config.js            # 配置（端口、数据库路径、令牌密钥、迭代次数）
│   ├── app.js               # Express 应用装配（静态资源 + REST + 统一异常）
│   ├── server.js            # 进程入口（初始化、自动建库、优雅退出）
│   ├── db/
│   │   ├── schema.sql       # 10 张表的结构、约束与 14 个索引
│   │   ├── index.js         # node:sqlite 封装（连接、事务、便捷查询）
│   │   └── seed.js          # 演示数据（8 科室 / 16 医生 / 10 天排班）
│   ├── utils/               # 口令、令牌、日期时间、脱敏、统一响应、业务异常
│   ├── middleware/          # 认证授权、统一异常处理
│   ├── services/            # 业务服务层（认证、科室、医生、排班、号源、预约、病历、通知、统计、审计）
│   └── routes/              # 接口路由（认证、公共查询、患者、医生、管理员、通知）
├── public/                  # 前端（单页应用，无需构建）
│   ├── index.html
│   └── assets/
│       ├── css/             # tokens / base / components / pages 四层样式
│       └── js/              # api / store / router / ui / charts / views / app
├── test/                    # 测试
│   ├── unit/                # 口令、令牌、日期与号源切分算法
│   ├── api/                 # 认证、公共查询、预约核心、并发、后台、权限
│   ├── e2e/                 # 界面自动化验收（真浏览器点击流水线）
│   └── helpers/             # 临时数据库服务、测试数据工具、浏览器封装
├── scripts/                 # 冒烟测试、并发压测、代码规模统计
└── data/                    # 运行期数据库（自动创建，不纳入版本控制）
```

---

## 四、核心业务与实现要点

### 1. 排班与号源生成

管理员按「医生 + 日期 + 上午/下午」排班，系统按号源粒度（默认 30 分钟）自动切分号位，
例如 `08:00-12:00`、粒度 30 分钟 → 8 个号位，每个号位有独立的开诊起止时间（`src/services/scheduleService.js`）。

```js
// 号源切分：排班时间段 -> 号位数组
function buildSlotPlan(startTime, endTime, slotMinutes) {
  const startMin = datetime.timeToMinutes(startTime);
  const endMin = datetime.timeToMinutes(endTime);
  const count = Math.floor((endMin - startMin) / slotMinutes);
  // ... 生成 { seqNo, startTime, endTime }
}
```

### 2. 并发安全挂号（三重保护）

| 层级 | 手段 | 作用 |
| --- | --- | --- |
| 事务 | `BEGIN IMMEDIATE` | 抢占数据库写锁，杜绝"同时读到 AVAILABLE" |
| 条件更新 | `UPDATE slots SET status='BOOKED' WHERE id=? AND status='AVAILABLE'` | CAS：`changes` 必须为 1，否则整笔事务回滚 |
| 索引约束 | `UNIQUE INDEX ... ON appointments(slot_id) WHERE status IN (...)` | 部分唯一索引兜底，任何情况下不会一号两单 |

取消预约时号源释放为 `AVAILABLE`，因历史单据状态为 `CANCELLED`，不参与上述唯一索引，故可被再次预约。

### 3. 业务规则（可在后台配置）

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `booking_max_days` | 7 | 开放预约的天数（含今天） |
| `cancel_deadline_hours` | 2 | 就诊开始前多少小时停止自助取消 |
| `max_active_per_patient_per_day` | 2 | 同一患者每日有效预约上限 |
| `max_active_per_patient_total` | 5 | 同一患者同时持有的有效预约上限 |
| `auto_noshow` | 1 | 过期预约是否自动结算为爽约 |

另有三条硬规则：当天已过开诊时刻的号位不可约；同一患者同日同一医生不可重复挂号；停诊班次不可约。

### 4. 状态机

```
预约单：BOOKED(待就诊) ──叫号──> CHECKED_IN(就诊中) ──完成就诊──> COMPLETED(已完成)
                │                      │
                ├──取消──> CANCELLED    └──（保留在途状态）
                └──过期/爽约──> NO_SHOW

号  源：AVAILABLE ──预约──> BOOKED ──完成──> COMPLETED
              ▲                │
              │                ├──取消──> AVAILABLE
              └──恢复── STOPPED ◄──管理员停诊──
```

### 5. 停诊联动

管理员停诊某班次时，系统在同一事务内完成三件事：关闭剩余号源、自动取消已预约的患者单据、
给受影响患者推送停诊通知，避免"号停了患者不知道"的不一致。

---

## 五、接口一览（/api 前缀）

| 分组 | 方法与路径 | 说明 |
| --- | --- | --- |
| 认证 | `POST /auth/register`、`POST /auth/login`、`GET /auth/me`、`PUT /auth/profile`、`PUT /auth/password` | 注册、登录、资料与口令 |
| 公共 | `GET /meta`、`GET /departments`、`GET /doctors`、`GET /doctors/:id/calendar`、`GET /slots/search`、`GET /schedules/:id/slots` | 科室、医生、号源查询 |
| 患者 | `POST /appointments`、`GET /appointments/mine`、`GET /appointments/:id`、`POST /appointments/:id/cancel`、`GET /records/mine`、`GET /records/:id` | 预约、取消、病历 |
| 医生 | `GET /doctor/workbench`、`GET /doctor/schedule`、`POST /doctor/appointments/:id/checkin`、`POST /doctor/appointments/:id/complete`、`POST /doctor/appointments/:id/no-show`、`GET /doctor/records`、`GET /doctor/stats` | 叫号、病历、工作量 |
| 管理员 | `/admin/departments`、`/admin/doctors`、`/admin/schedules`、`/admin/slots/:id/stop`、`/admin/appointments`、`/admin/users`、`/admin/logs`、`/admin/settings`、`/admin/stats/*` | 后台全量管理 |
| 通知 | `GET /notifications`、`GET /notifications/unread-count`、`POST /notifications/:id/read`、`POST /notifications/read-all` | 站内消息 |

统一响应契约：成功 `{ code: 0, message: 'ok', data }`；失败 `{ code: '错误码', message: '中文提示' }`。

---

## 六、测试与质量

```bash
npm test           # 单元测试 13 项 + 接口测试 56 项
npm run test:e2e   # 界面自动化 6 项（真浏览器点击）
npm run smoke      # 主流程冒烟（注册→挂号→取消→接诊→病历）
npm run perf       # 并发 50 压测
```

- **单元测试**：口令摘要与令牌签名、日期时间工具、号源切分算法边界。
- **接口测试**：注册登录校验、号源查询、预约规则（每日上限/预约窗口/过期号源/重复挂号）、
  取消与号源释放、状态机流转、病历生成与访问控制、后台科室/医生/排班/停诊联动、
  统计报表自洽、审计日志、RBAC 权限矩阵、SQL 注入与隐私脱敏。
- **并发测试**：50 并发查询性能、同一号源 20 并发下单仅 1 单成功、20 个不同号源并发全部成功。
- **界面自动化**：登录、选号、预约成功票据、我的预约、医生工作台、后台七个分页，
  同时校验控制台无 JS 错误与移动端无横向溢出。

---

## 七、部署说明

1. 目标环境：Windows / Linux / macOS，Node.js ≥ 22.5。
2. 生产启动建议：
   ```bash
   NODE_ENV=production PORT=8080 TOKEN_SECRET=<随机长字符串> node src/server.js
   ```
3. 数据备份：直接复制 `data/hospital.db`（WAL 模式下建议先停止服务或执行 `PRAGMA wal_checkpoint`）。
4. 日志：访问日志输出到标准输出，可用 `pm2`/`systemd` 收集；业务操作审计日志保存在
   `operation_logs` 表，可在后台「审计日志」分页查看。

---

## 八、说明

- 本项目仅用于课程实践与教学演示，未接入真实支付、短信与医院 HIS 系统；
  挂号费为演示字段，不涉及真实结算。
- 允许使用 AI 辅助编程（代码补全、调试助手），核心业务规则的设计与实现由小组完成，
  具体辅助范围见报告 4.2 节。
