'use strict';
/**
 * 演示数据初始化脚本。
 * 运行：npm run seed（已存在数据时跳过）；npm run reset（--force 清空重建）。
 *
 * 数据设计原则：
 *  - 覆盖 8 个科室、16 名医生、3 类角色，保证演示时每个页面都有内容；
 *  - 排班覆盖"过去 3 天 ~ 未来 6 天"，使统计报表与趋势图有历史数据；
 *  - 生成的预约包含 待就诊 / 就诊中 / 已完成 / 已取消 / 爽约 五种状态，
 *    便于演示状态机与状态相关按钮的差异。
 */
const db = require('./index');
const { hashPassword } = require('../utils/password');
const datetime = require('../utils/datetime');
const settingService = require('../services/settingService');

/** 可复现的伪随机数发生器（LCG），保证每次 seed 生成同样的演示数据 */
let randState = 20251206;
function rnd() {
  randState = (randState * 1103515245 + 12345) % 2147483648;
  return randState / 2147483648;
}
function pick(list) {
  return list[Math.floor(rnd() * list.length)];
}

const DEPARTMENTS = [
  { code: 'NK', name: '内科', category: '内科', location: '门诊楼 2 层 A 区', description: '高血压、冠心病、糖尿病、呼吸道感染等常见内科疾病诊治。', sortNo: 10 },
  { code: 'WK', name: '外科', category: '外科', location: '门诊楼 3 层 B 区', description: '普外科常见手术、外伤处理、疝与阑尾疾病诊治。', sortNo: 20 },
  { code: 'EK', name: '儿科', category: '儿科', location: '门诊楼 1 层 C 区', description: '0~14 岁儿童呼吸、消化系统疾病与生长发育评估。', sortNo: 30 },
  { code: 'FCK', name: '妇产科', category: '妇产', location: '门诊楼 4 层 D 区', description: '孕期保健、产前检查、妇科常见炎症与内分泌疾病。', sortNo: 40 },
  { code: 'YK', name: '眼科', category: '五官', location: '门诊楼 5 层 E 区', description: '白内障、青光眼、干眼症、近视防控与验光配镜。', sortNo: 50 },
  { code: 'KQK', name: '口腔科', category: '五官', location: '门诊楼 3 层 F 区', description: '龋齿充填、根管治疗、牙周治疗、种植修复。', sortNo: 60 },
  { code: 'PFK', name: '皮肤科', category: '临床', location: '门诊楼 5 层 G 区', description: '湿疹、银屑病、痤疮、皮炎等皮肤疾病诊治。', sortNo: 70 },
  { code: 'EBHK', name: '耳鼻喉科', category: '五官', location: '门诊楼 2 层 H 区', description: '鼻炎、鼻窦炎、中耳炎、咽喉疾病与鼾症诊治。', sortNo: 80 },
];

const DOCTORS = [
  { username: 'doctor1001', name: '陈立群', gender: 'M', dept: 'NK', title: '主任医师', specialty: '冠心病、高血压', fee: 50, intro: '从事心血管内科临床工作 28 年，擅长冠心病介入治疗与高血压慢病管理。' },
  { username: 'doctor1002', name: '周慧敏', gender: 'F', dept: 'NK', title: '副主任医师', specialty: '糖尿病、甲状腺疾病', fee: 35, intro: '内分泌专业硕士，专注糖尿病个体化治疗与甲状腺结节随访。' },
  { username: 'doctor1003', name: '赵振国', gender: 'M', dept: 'WK', title: '主任医师', specialty: '肝胆胰、腹腔镜手术', fee: 50, intro: '普外科主任，年完成腹腔镜胆囊切除手术 300 余例。' },
  { username: 'doctor1004', name: '林博文', gender: 'M', dept: 'WK', title: '主治医师', specialty: '疝气、阑尾炎、外伤清创', fee: 20, intro: '擅长日间手术与外伤急症处理。' },
  { username: 'doctor1005', name: '孙晓宁', gender: 'F', dept: 'EK', title: '主任医师', specialty: '儿童呼吸道感染、哮喘', fee: 50, intro: '儿科主任，从事儿童呼吸系统疾病诊治 25 年。' },
  { username: 'doctor1006', name: '吴佳怡', gender: 'F', dept: 'EK', title: '主治医师', specialty: '儿童消化、营养评估', fee: 20, intro: '关注儿童消化不良与生长发育迟缓的规范化管理。' },
  { username: 'doctor1007', name: '何淑贞', gender: 'F', dept: 'FCK', title: '副主任医师', specialty: '孕期保健、高危妊娠', fee: 35, intro: '产科门诊负责人，擅长高危妊娠管理与产后康复指导。' },
  { username: 'doctor1008', name: '徐丹', gender: 'F', dept: 'FCK', title: '主治医师', specialty: '妇科炎症、月经失调', fee: 20, intro: '擅长妇科常见炎症与内分泌失调的诊治。' },
  { username: 'doctor1009', name: '高远', gender: 'M', dept: 'YK', title: '副主任医师', specialty: '白内障、眼底病', fee: 35, intro: '完成白内障超声乳化手术 2000 余例。' },
  { username: 'doctor1010', name: '邓洁', gender: 'F', dept: 'YK', title: '主治医师', specialty: '干眼症、青少年近视防控', fee: 20, intro: '专注儿童青少年近视防控与视功能训练。' },
  { username: 'doctor1011', name: '刘振华', gender: 'M', dept: 'KQK', title: '主任医师', specialty: '口腔种植、牙槽外科', fee: 50, intro: '口腔科主任，擅长复杂种植修复与阻生牙拔除。' },
  { username: 'doctor1012', name: '黄悦', gender: 'F', dept: 'KQK', title: '主治医师', specialty: '龋齿充填、牙周治疗', fee: 20, intro: '专注微创充填与牙周基础治疗。' },
  { username: 'doctor1013', name: '杨帆', gender: 'M', dept: 'PFK', title: '副主任医师', specialty: '湿疹、银屑病、荨麻疹', fee: 35, intro: '擅长慢性皮肤病长期管理与生物制剂应用。' },
  { username: 'doctor1014', name: '谭雯', gender: 'F', dept: 'PFK', title: '住院医师', specialty: '痤疮、接触性皮炎', fee: 15, intro: '专注痤疮分级治疗与皮肤屏障修复。' },
  { username: 'doctor1015', name: '马跃', gender: 'M', dept: 'EBHK', title: '主任医师', specialty: '鼻窦炎、鼾症、咽喉肿瘤', fee: 50, intro: '耳鼻喉科主任，擅长鼻内镜手术与睡眠呼吸障碍诊治。' },
  { username: 'doctor1016', name: '钟晓霞', gender: 'F', dept: 'EBHK', title: '主治医师', specialty: '中耳炎、咽喉炎', fee: 20, intro: '擅长儿童中耳炎与慢性咽喉炎的规范化治疗。' },
];

const PATIENTS = [
  { username: 'patient01', name: '李明', gender: 'M', phone: '13800001111', birth: '1985-04-12', color: 'teal' },
  { username: 'patient02', name: '张薇', gender: 'F', phone: '13800002222', birth: '1992-09-03', color: 'plum' },
  { username: 'patient03', name: '王强', gender: 'M', phone: '13800003333', birth: '1978-01-25', color: 'ink' },
  { username: 'patient04', name: '刘雨欣', gender: 'F', phone: '13800004444', birth: '2001-06-18', color: 'moss' },
  { username: 'patient05', name: '陈思远', gender: 'M', phone: '13800005555', birth: '2016-03-07', color: 'amber' },
];

const DIAGNOSES = [
  { dept: 'NK', diagnosis: '原发性高血压 1 级（低危）', chief: '头晕伴乏力 3 天', illness: '3 天前无明显诱因出现头晕，休息后略缓解，无恶心呕吐、无肢体活动障碍。', rx: '苯磺酸氨氯地平片 5mg×28片，每日 1 次，每次 1 片，晨服；随访血压记录表。', advice: '低盐低脂饮食，每日食盐不超过 5g；规律监测血压，1 周后复诊。', follow: 7 },
  { dept: 'NK', diagnosis: '2 型糖尿病（血糖控制欠佳）', chief: '多饮多尿 2 周', illness: '近 2 周自觉口渴、夜尿增多，自测空腹血糖 9.2mmol/L。', rx: '盐酸二甲双胍片 0.5g×48片，每日 2 次，每次 1 片，餐后服。', advice: '控制主食总量，餐后散步 30 分钟，1 个月后复查糖化血红蛋白。', follow: 30 },
  { dept: 'WK', diagnosis: '慢性胆囊炎伴胆囊结石', chief: '右上腹隐痛 1 个月', illness: '进食油腻后右上腹隐痛，无发热黄疸，B 超提示胆囊多发结石。', rx: '消炎利胆片 0.25g×100片，每日 3 次，每次 4 片。', advice: '低脂饮食，建议择期行腹腔镜胆囊切除术；如出现持续腹痛发热立即就诊。', follow: 14 },
  { dept: 'EK', diagnosis: '急性上呼吸道感染', chief: '发热咳嗽 2 天', illness: '2 天前受凉后发热，最高 38.6℃，伴轻咳、流清涕，精神胃纳可。', rx: '小儿氨酚黄那敏颗粒，每日 3 次，按体重服用；布洛芬混悬液备用。', advice: '多饮水，体温超过 38.5℃ 口服退热药；3 天不缓解请复诊。', follow: 3 },
  { dept: 'EK', diagnosis: '小儿消化不良', chief: '纳差、腹胀 5 天', illness: '近 5 天食欲下降，饭后腹胀，大便偏稀每日 2 次，无发热。', rx: '双歧杆菌三联活菌散，每日 2 次，每次 1 袋。', advice: '少量多餐，避免生冷油腻；记录大便性状观察 1 周。', follow: 7 },
  { dept: 'FCK', diagnosis: '早期妊娠（宫内孕 9 周）', chief: '停经 9 周，晨起恶心', illness: '末次月经 9 周前，B 超确认宫内单活胎，轻度早孕反应。', rx: '叶酸片 0.4mg，每日 1 次，每次 1 片。', advice: '规律作息，避免剧烈运动，孕 12 周建档并复查。', follow: 21 },
  { dept: 'YK', diagnosis: '干眼症（中度）', chief: '双眼干涩异物感 2 个月', illness: '长期使用电脑后双眼干涩、异物感明显，泪膜破裂时间 4s。', rx: '玻璃酸钠滴眼液 0.1%，每日 4 次，每次 1 滴；热敷双眼。', advice: '遵循 20-20-20 用眼法则，减少屏幕时间。', follow: 30 },
  { dept: 'KQK', diagnosis: '下颌第一磨牙深龋', chief: '右侧后牙遇冷热疼痛 1 周', illness: '右侧下颌后牙遇冷热食物酸痛，无自发痛与夜间痛。', rx: '龋齿充填治疗（复合树脂），已行一次性充填。', advice: '治疗后 24 小时内避免咀嚼硬物；每日使用含氟牙膏。', follow: 180 },
  { dept: 'PFK', diagnosis: '慢性湿疹（急性发作）', chief: '双肘窝皮疹瘙痒 10 天', illness: '双肘窝、腘窝对称性红斑丘疹，瘙痒明显，夜间加重。', rx: '卤米松乳膏 外用 每日 2 次 用 7 天；西替利嗪片 10mg 每晚 1 片。', advice: '避免热水烫洗与搔抓，外用无香精保湿霜每日 2 次。', follow: 10 },
  { dept: 'EBHK', diagnosis: '慢性鼻窦炎', chief: '鼻塞流脓涕 1 个月', illness: '持续鼻塞、黏脓涕，伴嗅觉减退与头闷胀感，无发热。', rx: '糠酸莫米松鼻喷雾剂，每侧鼻孔各 2 喷 每日 1 次；桉柠蒎肠溶软胶囊。', advice: '生理盐水鼻腔冲洗每日 2 次；症状加重伴发热及时就诊。', follow: 14 },
];

/** 判断库中是否已有数据 */
function isEmpty() {
  const row = db.get('SELECT COUNT(*) AS c FROM users');
  return !row || Number(row.c) === 0;
}

/** 清空全部业务表（按外键依赖顺序删除） */
function truncateAll() {
  const tables = [
    'medical_records',
    'notifications',
    'operation_logs',
    'appointments',
    'slots',
    'schedules',
    'doctors',
    'departments',
    'users',
    'settings',
  ];
  db.transaction(() => {
    for (const table of tables) {
      db.run(`DELETE FROM ${table}`);
    }
    db.run("DELETE FROM sqlite_sequence WHERE name IN ('medical_records','notifications','operation_logs','appointments','slots','schedules','doctors','departments','users')");
  });
}

/**
 * 生成演示数据
 * @param {{force?:boolean, silent?:boolean}} options
 * @returns {{departments:number, doctors:number, patients:number, schedules:number, slots:number, appointments:number}}
 */
function seed(options = {}) {
  const log = (msg) => {
    if (!options.silent) console.log(msg);
  };
  if (options.force) {
    truncateAll();
  } else if (!isEmpty()) {
    log('[seed] 数据库已存在数据，跳过初始化（如需重建请执行 npm run reset）');
    return { departments: 0, doctors: 0, patients: 0, schedules: 0, slots: 0, appointments: 0 };
  }

  settingService.ensureDefaults();
  const now = db.nowIso();
  const today = datetime.today();
  const summary = { departments: 0, doctors: 0, patients: 0, schedules: 0, slots: 0, appointments: 0 };

  // ------------------------- 科室 -------------------------
  const deptIdByCode = new Map();
  for (const dept of DEPARTMENTS) {
    const inserted = db.run(
      `INSERT INTO departments (code, name, category, location, description, status, sort_no, created_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?)`,
      dept.code,
      dept.name,
      dept.category,
      dept.location,
      dept.description,
      dept.sortNo,
      now,
    );
    deptIdByCode.set(dept.code, Number(inserted.lastInsertRowid));
    summary.departments += 1;
  }

  // ------------------------- 管理员 -------------------------
  db.run(
    `INSERT INTO users (username, password_hash, role, real_name, gender, phone, avatar_color, status, created_at, updated_at)
     VALUES (?, ?, 'ADMIN', '王建国', 'M', '13900000001', 'ink', 'ACTIVE', ?, ?)`,
    'admin',
    hashPassword('Admin@123'),
    now,
    now,
  );

  // ------------------------- 医生 -------------------------
  const doctorRows = [];
  for (const doctor of DOCTORS) {
    const userInsert = db.run(
      `INSERT INTO users (username, password_hash, role, real_name, gender, phone, avatar_color, status, created_at, updated_at)
       VALUES (?, ?, 'DOCTOR', ?, ?, ?, 'ink', 'ACTIVE', ?, ?)`,
      doctor.username,
      hashPassword('Doctor@123'),
      doctor.name,
      doctor.gender,
      `1370000${String(summary.doctors + 1).padStart(4, '0')}`,
      now,
      now,
    );
    const userId = Number(userInsert.lastInsertRowid);
    const docInsert = db.run(
      `INSERT INTO doctors (user_id, department_id, title, specialty, intro, consult_fee, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      userId,
      deptIdByCode.get(doctor.dept),
      doctor.title,
      doctor.specialty,
      doctor.intro,
      doctor.fee,
      now,
    );
    doctorRows.push({
      doctorId: Number(docInsert.lastInsertRowid),
      departmentId: deptIdByCode.get(doctor.dept),
      deptCode: doctor.dept,
      name: doctor.name,
      userId,
    });
    summary.doctors += 1;
  }

  // ------------------------- 患者 -------------------------
  const patientRows = [];
  for (const patient of PATIENTS) {
    const inserted = db.run(
      `INSERT INTO users (username, password_hash, role, real_name, gender, phone, birth_date, avatar_color, status, created_at, updated_at)
       VALUES (?, ?, 'PATIENT', ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
      patient.username,
      hashPassword('Patient@123'),
      patient.name,
      patient.gender,
      patient.phone,
      patient.birth,
      patient.color,
      now,
      now,
    );
    patientRows.push({ userId: Number(inserted.lastInsertRowid), name: patient.name });
    summary.patients += 1;
  }

  // ------------------------- 排班与号源（过去 3 天 ~ 未来 6 天）--------------
  const slotPool = []; // 用于后续造预约：{ slotId, doctorId, departmentId, workDate, period, startTime, endTime, seqNo, fee }
  const feeByDoctor = new Map(doctorRows.map((d, i) => [d.doctorId, DOCTORS[i].fee]));

  for (let offset = -3; offset <= 6; offset += 1) {
    const workDate = datetime.addDays(today, offset);
    const weekday = datetime.parseDate(workDate).getDay();
    for (let idx = 0; idx < doctorRows.length; idx += 1) {
      const doctor = doctorRows[idx];
      const periods = weekday === 0 ? ['AM'] : ['AM', 'PM']; // 周日仅上午开诊
      for (const period of periods) {
        // 约 8% 的班次医生休诊，使号源分布更接近真实
        if (rnd() < 0.08) continue;
        const startTime = period === 'AM' ? '08:00' : '14:00';
        const endTime = period === 'AM' ? '12:00' : '17:00';
        const slotMinutes = 30;
        const scheduleInsert = db.run(
          `INSERT INTO schedules (doctor_id, department_id, work_date, period, start_time, end_time,
                                  slot_minutes, total_quota, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'OPEN', 1, ?)`,
          doctor.doctorId,
          doctor.departmentId,
          workDate,
          period,
          startTime,
          endTime,
          slotMinutes,
          now,
        );
        const scheduleId = Number(scheduleInsert.lastInsertRowid);
        const startMin = datetime.timeToMinutes(startTime);
        const endMin = datetime.timeToMinutes(endTime);
        const count = Math.floor((endMin - startMin) / slotMinutes);
        for (let i = 0; i < count; i += 1) {
          const slotStart = datetime.minutesToTime(startMin + i * slotMinutes);
          const slotEnd = datetime.minutesToTime(startMin + (i + 1) * slotMinutes);
          const slotInsert = db.run(
            `INSERT INTO slots (schedule_id, doctor_id, department_id, work_date, period, seq_no,
                                start_time, end_time, status, appointment_id, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'AVAILABLE', NULL, 0)`,
            scheduleId,
            doctor.doctorId,
            doctor.departmentId,
            workDate,
            period,
            i + 1,
            slotStart,
            slotEnd,
          );
          slotPool.push({
            slotId: Number(slotInsert.lastInsertRowid),
            scheduleId,
            doctorId: doctor.doctorId,
            departmentId: doctor.departmentId,
            deptCode: doctor.deptCode,
            workDate,
            period,
            startTime: slotStart,
            endTime: slotEnd,
            seqNo: i + 1,
            fee: feeByDoctor.get(doctor.doctorId) || 20,
            offset,
          });
          summary.slots += 1;
        }
        db.run('UPDATE schedules SET total_quota = ? WHERE id = ?', count, scheduleId);
        summary.schedules += 1;
      }
    }
  }

  // ------------------------- 演示预约 -------------------------
  /** 直接写入一条预约（种子数据专用，绕过业务时间窗校验） */
  function createDemoAppointment(patient, slot, status) {
    const visitStart = datetime.combine(slot.workDate, slot.startTime);
    const visitEnd = datetime.combine(slot.workDate, slot.endTime);
    let seq = 1;
    const prefix = `GH${slot.workDate.replace(/-/g, '')}-`;
    const last = db.get(
      'SELECT appointment_no FROM appointments WHERE appointment_no LIKE ? ORDER BY appointment_no DESC LIMIT 1',
      `${prefix}%`,
    );
    if (last) seq = Number(last.appointment_no.slice(prefix.length)) + 1;
    const appointmentNo = `${prefix}${String(seq).padStart(4, '0')}`;
    const created = db.run(
      `INSERT INTO appointments (appointment_no, patient_id, doctor_id, department_id, schedule_id, slot_id,
                                 work_date, period, seq_no, visit_start, visit_end, fee, status, source,
                                 remark, created_at, updated_at, checked_in_at, completed_at, cancelled_at,
                                 cancel_reason, cancelled_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APP', '', ?, ?, ?, ?, ?, ?, ?)`,
      appointmentNo,
      patient.userId,
      slot.doctorId,
      slot.departmentId,
      slot.scheduleId,
      slot.slotId,
      slot.workDate,
      slot.period,
      slot.seqNo,
      visitStart,
      visitEnd,
      slot.fee,
      status,
      now,
      now,
      status === 'CHECKED_IN' || status === 'COMPLETED' ? visitStart : null,
      status === 'COMPLETED' ? visitEnd : null,
      status === 'CANCELLED' ? now : null,
      status === 'CANCELLED' ? '患者临时有事，自助取消' : null,
      status === 'CANCELLED' ? patient.userId : null,
    );
    const appointmentId = Number(created.lastInsertRowid);
    const slotStatusMap = {
      BOOKED: 'BOOKED',
      CHECKED_IN: 'BOOKED',
      COMPLETED: 'COMPLETED',
      NO_SHOW: 'NO_SHOW',
      CANCELLED: 'AVAILABLE',
    };
    db.run(
      `UPDATE slots SET status = ?, appointment_id = ?, version = version + 1 WHERE id = ?`,
      slotStatusMap[status],
      status === 'CANCELLED' ? null : appointmentId,
      slot.slotId,
    );
    if (status === 'COMPLETED') {
      const template =
        DIAGNOSES.find((item) => item.dept === slot.deptCode) || DIAGNOSES[0];
      db.run(
        `INSERT INTO medical_records (appointment_id, patient_id, doctor_id, chief_complaint, present_illness,
                                      diagnosis, prescription, advice, follow_up_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        appointmentId,
        patient.userId,
        slot.doctorId,
        template.chief,
        template.illness,
        template.diagnosis,
        template.rx,
        template.advice,
        datetime.addDays(slot.workDate, template.follow),
        visitEnd,
        visitEnd,
      );
    }
    if (status === 'BOOKED' || status === 'CHECKED_IN' || status === 'COMPLETED') {
      db.run(
        `INSERT INTO notifications (user_id, type, title, content, related_id, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        patient.userId,
        status === 'COMPLETED' ? 'APPOINTMENT_COMPLETED' : 'APPOINTMENT_CREATED',
        status === 'COMPLETED' ? '就诊完成，病历已生成' : '预约挂号成功',
        status === 'COMPLETED'
          ? `您在 ${slot.workDate} 的门诊已完成，诊断与用药建议已写入电子病历。`
          : `您已成功预约 ${slot.workDate} ${slot.startTime} 的号源，挂号单号 ${appointmentNo}。`,
        appointmentId,
        status === 'COMPLETED' ? 1 : 0,
        now,
      );
    }
    summary.appointments += 1;
  }

  // 过去 3 天：大部分已完成，少量取消/爽约，保证统计报表有历史数据
  const pastSlots = slotPool.filter((s) => s.offset < 0);
  const usedSlotIds = new Set();
  for (const slot of pastSlots) {
    if (usedSlotIds.has(slot.slotId)) continue;
    const roll = rnd();
    if (roll > 0.72) continue;
    const patient = pick(patientRows);
    // 同一患者同一天同一医生避免重复
    const key = `${patient.userId}-${slot.workDate}-${slot.doctorId}`;
    if (usedSlotIds.has(key)) continue;
    const status = roll < 0.06 ? 'CANCELLED' : roll < 0.1 ? 'NO_SHOW' : 'COMPLETED';
    createDemoAppointment(patient, slot, status);
    usedSlotIds.add(key);
  }

  // 今天：上午已完成，下午待就诊/就诊中
  // activePerDay 用于遵守"同一患者每天最多 2 个有效预约"的业务规则，保证演示数据自洽
  const activePerDay = new Map();
  const todaySlots = slotPool.filter((s) => s.offset === 0);
  for (const slot of todaySlots) {
    const roll = rnd();
    if (roll > 0.55) continue;
    const patient = pick(patientRows);
    const key = `${patient.userId}-${slot.workDate}-${slot.doctorId}`;
    const dayKey = `${patient.userId}-${slot.workDate}`;
    const status = slot.period === 'AM' ? 'COMPLETED' : roll < 0.3 ? 'CHECKED_IN' : 'BOOKED';
    const active = status === 'BOOKED' || status === 'CHECKED_IN';
    if (usedSlotIds.has(key)) continue;
    if (active && (activePerDay.get(dayKey) || 0) >= 2) continue;
    createDemoAppointment(patient, slot, status);
    usedSlotIds.add(key);
    if (active) activePerDay.set(dayKey, (activePerDay.get(dayKey) || 0) + 1);
  }

  // 未来：仅少量预约，保证大部分号源可预约，便于演示挂号流程
  const futureSlots = slotPool.filter((s) => s.offset > 0);
  for (const slot of futureSlots) {
    if (rnd() > 0.18) continue;
    const patient = pick(patientRows);
    const key = `${patient.userId}-${slot.workDate}-${slot.doctorId}`;
    const dayKey = `${patient.userId}-${slot.workDate}`;
    if (usedSlotIds.has(key)) continue;
    if ((activePerDay.get(dayKey) || 0) >= 2) continue;
    createDemoAppointment(patient, slot, 'BOOKED');
    usedSlotIds.add(key);
    activePerDay.set(dayKey, (activePerDay.get(dayKey) || 0) + 1);
  }

  // ------------------------- 审计日志样例 -------------------------
  const logSamples = [
    { action: 'USER_LOGIN', detail: '管理员登录', username: 'admin', role: 'ADMIN' },
    { action: 'SCHEDULE_BATCH_GENERATE', detail: '批量排班：生成未来 7 天门诊排班', username: 'admin', role: 'ADMIN' },
    { action: 'DOCTOR_CREATE', detail: '新增医生：陈立群（内科 / 主任医师）', username: 'admin', role: 'ADMIN' },
    { action: 'APPOINTMENT_CREATE', detail: '患者李明预约内科陈立群', username: 'patient01', role: 'PATIENT' },
    { action: 'APPOINTMENT_CANCEL', detail: '患者张薇取消预约', username: 'patient02', role: 'PATIENT' },
    { action: 'RECORD_CREATE', detail: '医生陈立群生成病历', username: 'doctor1001', role: 'DOCTOR' },
  ];
  for (const item of logSamples) {
    db.run(
      `INSERT INTO operation_logs (user_id, username, role, action, target_type, target_id, detail, ip, created_at)
       VALUES (NULL, ?, ?, ?, '', '', ?, '127.0.0.1', ?)`,
      item.username,
      item.role,
      item.action,
      item.detail,
      now,
    );
  }

  log(
    `[seed] 完成：科室 ${summary.departments}、医生 ${summary.doctors}、患者 ${summary.patients}、` +
      `排班 ${summary.schedules}、号源 ${summary.slots}、预约 ${summary.appointments}`,
  );
  return summary;
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  db.getDb();
  settingService.ensureDefaults();
  const result = seed({ force });
  console.log('演示账号：admin / Admin@123（管理员）');
  console.log('           doctor1001 / Doctor@123（内科·陈立群）');
  console.log('           patient01 / Patient@123（患者·李明）');
  console.log(JSON.stringify(result));
  db.closeDb();
}

module.exports = { seed, isEmpty, DEPARTMENTS, DOCTORS, PATIENTS };
