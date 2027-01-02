/*
 * 实验与部署配置
 * ------------------------------------------------------------------
 * 正式收集前至少检查以下几处：
 * 1) backend: 'local'（本地预览，不上传） / 'supabase'（推荐，无需服务器）
 * 2) supabase.url、supabase.anonKey（只填 anon public key，绝不要填 service_role key）
 * 3) consent.contact、consent.ethicsApproval
 * 4) js/rtps-dss-items.js 中 RTPS“（驾驶）感觉寻求”维度的 7 个题目与计分规则
 */
window.APP_CONFIG = {
  appVersion: '3.0.0',
  protocolVersion: 'V2.0-20270102',

  // 'local' | 'supabase' | 'custom'
  backend: 'supabase',

  supabase: {
    url: 'https://bnvgddnbszcewwzlwvgo.supabase.co', // Supabase 项目 URL（末尾不要加 /）
    anonKey: 'sb_publishable_-hOVNNLwfGCDXlaqvQ_eXA_vJgy8uyL', // 公开的 publishable/anon key，不是 secret
    table: 'bart_responses_v3',
    trialsTable: 'bart_trials',
    thresholdRpc: 'bart_draw_thresholds'
  },

  // backend 为 'custom' 时使用：向此地址 POST 完整 session JSON
  customEndpoint: '',

  subjectId: {
    // 可用链接参数 ?id=FLT-2026-001 指定编号；不指定时自动生成匿名编号
    param: 'id',
    prefix: 'FLT',
    // 按要求允许同一设备重复测试；每次进入会生成新的 session_id
    blockRepeatedCompletion: false
  },

  consent: {
    version: '3.0',
    program: '飞行技术专业本科毕业论文研究',
    contact: 'shook.the.rat@gmail.com',
    ethicsApproval: '', // 如无可留空；有则填写审批号
    storageNotice: '数据将保存在受密码保护的云端数据库中，仅研究团队可访问，并仅用于本研究分析。'
  },

  demographics: {
    ageMin: 18,
    ageMax: 60
  },

  scale: {
    // RTPS“（驾驶）感觉寻求”因子：7题，5点计分，取7题均分作为自变量
    // 若 js/rtps-dss-items.js 中出现占位题项，true 会在正式模式下阻止进入量表，防止误收集
    strictItems: true,
    perPage: 7,
    maxOption: 5,
    optionLabels: ['非常不符合', '比较不符合', '一般', '比较符合', '非常符合']
  },

  bart: {
    rounds: 30,
    practiceRounds: 2,
    // 固定练习阈值，让被试有机会体验“收下”与“爆炸”；练习不计分
    practiceThresholds: [5, 2],
    maxPumps: 32,
    thresholdMin: 1,
    // 正式任务的 30 个阈值由 Supabase RPC 在服务器端均匀抽取并保存
    thresholdDistribution: 'uniform'
  },

  genderOptions: [
    { value: '男', label: '男' },
    { value: '女', label: '女' },
    { value: '不愿透露', label: '不愿透露' }
  ],

  flightHoursOptions: [
    { value: '0', label: '0 小时（尚未飞行）' },
    { value: '1-50', label: '1–50 小时' },
    { value: '51-100', label: '51–100 小时' },
    { value: '101-200', label: '101–200 小时' },
    { value: '201-500', label: '201–500 小时' },
    { value: '501-1000', label: '501–1000 小时' },
    { value: '1001+', label: '1001 小时及以上' },
    { value: 'unknown', label: '不清楚' }
  ]
};
