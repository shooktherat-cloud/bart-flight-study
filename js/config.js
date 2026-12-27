/*
 * 实验与部署配置
 * ------------------------------------------------------------------
 * 正式收集前至少检查以下几处：
 * 1) backend: 'local'（本地预览，不上传） / 'supabase'（推荐，无需服务器）
 * 2) supabase.url、supabase.anonKey（只填 anon public key，绝不要填 service_role key）
 * 3) consent.contact、consent.ethicsApproval
 * 4) js/ppq-items.js 中 26 道 PPQ 题目与计分规则
 */
window.APP_CONFIG = {
  appVersion: '2.0.0',
  protocolVersion: 'V1.0-20261227',

  // 'local' | 'supabase' | 'custom'
  backend: 'supabase',

  supabase: {
    url: 'https://bnvgddnbszcewwzlwvgo.supabase.co', // Supabase 项目 URL（末尾不要加 /）
    anonKey: 'sb_publishable_-hOVNNLwfGCDXlaqvQ_eXA_vJgy8uyL', // 公开的 publishable/anon key，不是 secret
    table: 'bart_responses_v2',
    trialsTable: 'bart_trials',
    thresholdRpc: 'bart_draw_thresholds'
  },

  // backend 为 'custom' 时使用：向此地址 POST 完整 session JSON
  customEndpoint: '',

  subjectId: {
    // 可用链接参数 ?id=FLT-2026-001 指定编号；不指定时自动生成匿名编号
    param: 'id',
    prefix: 'FLT',
    // 本设备已提交后是否阻止再次进入正式任务（正式收集建议保持 true）
    blockRepeatedCompletion: true
  },

  consent: {
    version: '2.0',
    program: '飞行技术专业本科毕业论文研究',
    contact: 'shook.the.rat@gmail.com',
    ethicsApproval: '', // 如无可留空；有则填写审批号
    // 请按实际部署如实修改；如使用 Supabase 等境外服务，建议说明数据可能存储于境外
    storageNotice: '数据将保存在受密码保护的云端数据库中，仅研究团队可访问，并仅用于本研究分析。若使用境外云服务，数据可能存储于境外。'
  },

  demographics: {
    ageMin: 18,
    ageMax: 60
  },

  ppq: {
    // 若 js/ppq-items.js 中出现占位题项，true 会在正式模式下阻止进入量表，防止误收集
    strictItems: true,
    perPage: 6,
    maxOption: 7,
    optionLabels: ['完全不符合', '不符合', '有点不符合', '说不清', '有点符合', '比较符合', '完全符合']
  },

  bart: {
    rounds: 30,
    practiceRounds: 2,
    // 固定练习阈值，让被试有机会体验“收下”与“爆炸”；练习不计分
    practiceThresholds: [5, 2],
    maxPumps: 128,
    thresholdMin: 1,
    // 正式任务的 30 个阈值由 Supabase RPC 在服务器端均匀抽取并保存
    thresholdDistribution: 'uniform'
  },

  genderOptions: [
    { value: '', label: '不填写' },
    { value: '男', label: '男' },
    { value: '女', label: '女' },
    { value: '其他', label: '其他' },
    { value: '不愿透露', label: '不愿透露' }
  ],

  // 有序的训练阶段选项；如学校使用“初教机/中教机/高教机”等名称，可在此处调整。
  trainingStages: [
    { value: '', label: '请选择' },
    { value: '尚未开始飞行训练', label: '尚未开始飞行训练（含理论学习）' },
    { value: '私照训练阶段', label: '私用驾驶员执照（PPL）训练阶段' },
    { value: '仪表等级训练阶段', label: '仪表等级训练阶段' },
    { value: '商照训练阶段', label: '商用驾驶员执照（CPL）训练阶段' },
    { value: '多发或高性能训练阶段', label: '多发或高性能训练阶段' },
    { value: '已完成飞行训练', label: '已完成飞行训练' },
    { value: '不清楚', label: '不清楚' }
  ],

  simulatorExperienceOptions: [
    { value: '', label: '不填写' },
    { value: '有', label: '有' },
    { value: '无', label: '无' },
    { value: '不确定', label: '不确定' }
  ]
};
