/* 运行：node tests/core.test.js */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const core = require('../js/core.js');

function loadRtpsItems() {
  const code = fs.readFileSync(path.join(__dirname, '../js/rtps-dss-items.js'), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox);
  return sandbox.window.RTPS_ITEMS;
}

const items = loadRtpsItems();

assert.strictEqual(items.length, 7, 'RTPS 驾驶感觉寻求因子应有 7 题');
assert.strictEqual(new Set(items.map((item) => item.id)).size, 7, '题项 id 应唯一');
assert.deepStrictEqual(
  Array.from(items, (item) => item.originalNumber),
  [8, 9, 10, 11, 12, 13, 14],
  '应使用 RTPS 原量表的第 8–14 题'
);
assert(items.every((item) => item.dimension === 'drivingSensationSeeking'), '只能使用驾驶感觉寻求因子');
assert(items.every((item) => item.reverse === false), '原文未报告该因子含反向题');

assert.strictEqual(core.hasPlaceholderItems(items), false, '正式题目不应被识别为占位');
assert.strictEqual(
  core.hasPlaceholderItems([{ text: '【请替换：示例题目】' }]),
  true,
  '占位题应被识别'
);

// ---- 均匀阈值抽样（1..maxPumps）----
let seed = 123456789;
function rng() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const samples = [];
for (let i = 0; i < 100000; i += 1) {
  const value = core.sampleUniformThreshold(rng, 32);
  assert(Number.isInteger(value) && value >= 1 && value <= 32, '阈值必须在 1..32');
  samples.push(value);
}
const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
assert(mean > 15.8 && mean < 17.2, `平均阈值应接近 16.5，实际 ${mean}`);
assert(samples.every((value) => value <= 32));

// 边界 rng
assert.strictEqual(core.sampleUniformThreshold(() => 0, 32), 1);
assert.strictEqual(core.sampleUniformThreshold(() => 1, 32), 32);

// ---- 汇总 ----
const trials = [
  { phase: 'practice', pumps: 5, exploded: false, collected: true, roundScore: 5 },
  { phase: 'test', pumps: 10, exploded: false, collected: true, roundScore: 10 },
  { phase: 'test', pumps: 4, exploded: true, collected: false, roundScore: 0 },
  { phase: 'test', pumps: 2, exploded: false, collected: true, roundScore: 2 }
];
const summary = core.summarizeTrials(trials);
assert.strictEqual(summary.trialCount, 3);
assert.strictEqual(summary.totalScore, 12);
assert.strictEqual(summary.meanPumps, 5.3333);
assert.strictEqual(summary.adjustedMeanPumps, 6);
assert.strictEqual(summary.explosionRate, 0.3333);
assert.strictEqual(summary.explosionCount, 1);
assert.strictEqual(summary.cashoutCount, 2);
assert.strictEqual(summary.totalSuccessfulPumps, 15);
assert.strictEqual(summary.totalExplosionAttempts, 1);
assert.strictEqual(summary.totalPumpsAttempted, 16);

const noCashout = core.summarizeTrials([
  { phase: 'test', pumps: 4, exploded: true, collected: false, roundScore: 0 }
]);
assert.strictEqual(noCashout.adjustedMeanPumps, null, '没有成功收取轮时调整后均值应为缺失');

// ---- RTPS 驾驶感觉寻求计分（7题均分）----
const responses = {};
items.forEach((item) => { responses[item.id] = 4; });
const score = core.scoreRtpsDss(items, responses, 5);
assert.strictEqual(score.itemCount, 7);
assert.strictEqual(score.mean, 4);
assert.strictEqual(score.total, undefined, '不计算全量表总分，只报告因子均分');
assert.strictEqual(score.dimensions, undefined, '不计算其他三个因子');
assert.deepStrictEqual(
  Object.values(score.itemScores),
  [4, 4, 4, 4, 4, 4, 4]
);

const varied = {};
items.forEach((item, index) => { varied[item.id] = [1, 2, 3, 4, 5, 1, 5][index]; });
const variedScore = core.scoreRtpsDss(items, varied, 5);
assert.strictEqual(variedScore.mean, 3, '7题均分应为3');
assert.strictEqual(variedScore.itemScores.rpts14, 5);

assert.throws(() => {
  const incomplete = { ...responses };
  delete incomplete.rpts08;
  core.scoreRtpsDss(items, incomplete, 5);
}, /未完整作答/);
assert.throws(() => core.scoreRtpsDss([], {}, 5), /题目为空/);

// ---- ID 与 Supabase 行映射 ----
const id = core.makeSubjectId('FLT', () => 0.5);
assert(/^FLT-\d{8}-[A-Z0-9]{4}$/.test(id), `编号格式异常：${id}`);
assert.strictEqual(core.normalizeSubjectId('  abc\u0000  '), 'abc');

const session = {
  sessionId: 's-1',
  subjectId: 'FLT-1',
  startedAt: '2026-01-01T00:00:00.000Z',
  finishedAt: '2026-01-01T00:10:00.000Z',
  durationMs: 600000,
  protocolVersion: 'V2.0-20270102',
  appVersion: '3.0.0',
  consent: { version: '3.0' },
  demographics: {
    age: 20,
    gender: '女',
    flightHours: '51-100'
  },
  rtpsDss: { mean: variedScore.mean },
  bart: { summary }
};
const row = core.toSupabaseRow(session);
assert.strictEqual(row.session_id, 's-1');
assert.strictEqual(row.subject_id, 'FLT-1');
assert.strictEqual(row.age, 20);
assert.strictEqual(row.gender, '女');
assert.strictEqual(row.flight_hours_band, '51-100');
assert.strictEqual(row.protocol_version, 'V2.0-20270102');
assert.strictEqual(row.app_version, '3.0.0');
assert.strictEqual(row.training_stage, undefined);
assert.strictEqual(row.solo_hours, undefined);
assert.strictEqual(row.simulator_experience, undefined);
assert.strictEqual(row.rtps_dss_mean, 3);
assert.strictEqual(row.ppq_total, undefined, '旧 PPQ 字段不应再写入');
assert.strictEqual(row.total_score, 12);
assert.strictEqual(row.mean_pumps, 5.3333);
assert.strictEqual(row.adjusted_mean_pumps, 6);
assert.strictEqual(row.explosion_count, 1);
assert.strictEqual(row.cashout_count, 2);
assert.strictEqual(row.total_successful_pumps, 15);
assert.strictEqual(row.total_explosion_attempts, 1);
assert.strictEqual(row.total_pumps_attempted, 16);
assert.deepStrictEqual(row.raw_session, session);

console.log('全部测试通过');
console.log(`抽样均值：${mean.toFixed(2)}，最小值：${Math.min(...samples)}，最大值：${Math.max(...samples)}`);
