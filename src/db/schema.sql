-- =====================================================================
-- 医院预约挂号系统 数据库结构（SQLite 3.54）
-- 设计说明见报告 3.4 节“数据库设计”（图3-9 E-R 图、表3-3 ~ 表3-12 表结构）
-- =====================================================================
PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- 用户表：患者 / 医生 / 管理员 三类角色共用一张表，以 role 区分
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('PATIENT', 'DOCTOR', 'ADMIN')),
  real_name     TEXT    NOT NULL,
  gender        TEXT    CHECK (gender IS NULL OR gender IN ('M', 'F')),
  birth_date    TEXT,
  phone         TEXT,
  id_card       TEXT,
  avatar_color  TEXT    DEFAULT 'teal',
  status        TEXT    NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISABLED')),
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role, status);

-- ---------------------------------------------------------------------
-- 科室表
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT    NOT NULL UNIQUE,
  name        TEXT    NOT NULL UNIQUE,
  category    TEXT    NOT NULL DEFAULT '临床',
  location    TEXT,
  description TEXT,
  status      TEXT    NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  sort_no     INTEGER NOT NULL DEFAULT 100,
  created_at  TEXT    NOT NULL
);

-- ---------------------------------------------------------------------
-- 医生表：与 users 一对一，保存职称、专长、挂号费等执业属性
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS doctors (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments (id),
  title         TEXT    NOT NULL CHECK (title IN ('主任医师', '副主任医师', '主治医师', '住院医师')),
  specialty     TEXT    NOT NULL DEFAULT '',
  intro         TEXT    NOT NULL DEFAULT '',
  consult_fee   INTEGER NOT NULL DEFAULT 20 CHECK (consult_fee >= 0),
  status        TEXT    NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'LEAVE')),
  created_at    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_doctors_dept ON doctors (department_id, status);

-- ---------------------------------------------------------------------
-- 排班表：一条记录 = 某医生某天某半天的工作安排
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schedules (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id     INTEGER NOT NULL REFERENCES doctors (id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments (id),
  work_date     TEXT    NOT NULL,
  period        TEXT    NOT NULL CHECK (period IN ('AM', 'PM')),
  start_time    TEXT    NOT NULL,
  end_time      TEXT    NOT NULL,
  slot_minutes  INTEGER NOT NULL DEFAULT 30 CHECK (slot_minutes > 0),
  total_quota   INTEGER NOT NULL DEFAULT 0,
  status        TEXT    NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'STOPPED')),
  created_by    INTEGER REFERENCES users (id),
  created_at    TEXT    NOT NULL,
  UNIQUE (doctor_id, work_date, period)
);
CREATE INDEX IF NOT EXISTS idx_schedules_date ON schedules (work_date, department_id);
CREATE INDEX IF NOT EXISTS idx_schedules_doctor ON schedules (doctor_id, work_date);

-- ---------------------------------------------------------------------
-- 号源表：排班按时间粒度切分出的可预约号位
-- status 状态机：AVAILABLE -> BOOKED -> COMPLETED / NO_SHOW
--                BOOKED -> AVAILABLE（患者取消后释放）
--                AVAILABLE -> STOPPED（管理员停诊）
-- version 为乐观锁版本号，配合 CAS 更新语句实现并发控制
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS slots (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  schedule_id    INTEGER NOT NULL REFERENCES schedules (id) ON DELETE CASCADE,
  doctor_id      INTEGER NOT NULL REFERENCES doctors (id),
  department_id  INTEGER NOT NULL REFERENCES departments (id),
  work_date      TEXT    NOT NULL,
  period         TEXT    NOT NULL,
  seq_no         INTEGER NOT NULL,
  start_time     TEXT    NOT NULL,
  end_time       TEXT    NOT NULL,
  status         TEXT    NOT NULL DEFAULT 'AVAILABLE'
                 CHECK (status IN ('AVAILABLE', 'BOOKED', 'COMPLETED', 'NO_SHOW', 'STOPPED')),
  appointment_id INTEGER,
  version        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (schedule_id, seq_no)
);
CREATE INDEX IF NOT EXISTS idx_slots_query ON slots (work_date, department_id, doctor_id, status);
CREATE INDEX IF NOT EXISTS idx_slots_schedule ON slots (schedule_id, status);

-- ---------------------------------------------------------------------
-- 预约单表：挂号业务的核心单据
-- status 状态机：BOOKED -> CHECKED_IN -> COMPLETED
--                BOOKED -> CANCELLED / NO_SHOW
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS appointments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_no TEXT    NOT NULL UNIQUE,
  patient_id     INTEGER NOT NULL REFERENCES users (id),
  doctor_id      INTEGER NOT NULL REFERENCES doctors (id),
  department_id  INTEGER NOT NULL REFERENCES departments (id),
  schedule_id    INTEGER NOT NULL REFERENCES schedules (id),
  slot_id        INTEGER NOT NULL REFERENCES slots (id),
  work_date      TEXT    NOT NULL,
  period         TEXT    NOT NULL,
  seq_no         INTEGER NOT NULL,
  visit_start    TEXT    NOT NULL,
  visit_end      TEXT    NOT NULL,
  fee            INTEGER NOT NULL DEFAULT 0,
  status         TEXT    NOT NULL DEFAULT 'BOOKED'
                 CHECK (status IN ('BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW')),
  source         TEXT    NOT NULL DEFAULT 'APP' CHECK (source IN ('APP', 'COUNTER')),
  remark         TEXT    NOT NULL DEFAULT '',
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL,
  checked_in_at  TEXT,
  completed_at   TEXT,
  cancelled_at   TEXT,
  cancel_reason  TEXT,
  cancelled_by   INTEGER REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS idx_appt_patient ON appointments (patient_id, status);
CREATE INDEX IF NOT EXISTS idx_appt_doctor ON appointments (doctor_id, work_date, status);
CREATE INDEX IF NOT EXISTS idx_appt_date ON appointments (work_date, department_id);
-- 部分唯一索引：同一号源在"有效状态"下只能有一张预约单；
-- 取消(CANCELLED)的历史单据不参与唯一性约束，从而允许号源释放后被重新预约。
CREATE UNIQUE INDEX IF NOT EXISTS uq_appt_slot_active ON appointments (slot_id)
  WHERE status IN ('BOOKED', 'CHECKED_IN', 'COMPLETED', 'NO_SHOW');

-- ---------------------------------------------------------------------
-- 就诊记录（病历）表：与预约单一对一，由接诊医生填写
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS medical_records (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id  INTEGER NOT NULL UNIQUE REFERENCES appointments (id) ON DELETE CASCADE,
  patient_id      INTEGER NOT NULL REFERENCES users (id),
  doctor_id       INTEGER NOT NULL REFERENCES doctors (id),
  chief_complaint TEXT    NOT NULL DEFAULT '',
  present_illness TEXT    NOT NULL DEFAULT '',
  diagnosis       TEXT    NOT NULL,
  prescription    TEXT    NOT NULL DEFAULT '',
  advice          TEXT    NOT NULL DEFAULT '',
  follow_up_date  TEXT,
  created_at      TEXT    NOT NULL,
  updated_at      TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_records_patient ON medical_records (patient_id, created_at);

-- ---------------------------------------------------------------------
-- 站内通知表：预约成功、取消、停诊、就诊完成等业务事件的送达渠道
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type       TEXT    NOT NULL,
  title      TEXT    NOT NULL,
  content    TEXT    NOT NULL,
  related_id INTEGER,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notify_user ON notifications (user_id, is_read, created_at);

-- ---------------------------------------------------------------------
-- 操作审计日志表：关键业务操作留痕（NFR 底线要求）
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS operation_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER,
  username    TEXT NOT NULL DEFAULT '',
  role        TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id   TEXT NOT NULL DEFAULT '',
  detail      TEXT NOT NULL DEFAULT '',
  ip          TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_time ON operation_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_logs_action ON operation_logs (action);

-- ---------------------------------------------------------------------
-- 系统参数表：可配置的业务规则（预约天数上限、取消截止时间等）
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  remark     TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
