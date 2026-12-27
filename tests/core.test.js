/* 运行：node tests/core.test.js */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const core = require('../js/core.js');

function loadPpqItems() {
  const code = fs.readFileSync(path.join(__dirname, '../js/ppq-items.js'), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox);
  return sandbox.window.PPQ_ITEMS;
}

const items = loadPpqItems();

assert.strictEqual(items.length, 26, 'PPQ 应有 26 题');
assert.strictEqual(new Set(items.map((item) => item.id)).size, 26, '题项 id 应唯一');

const counts = {};
items.forEach((item) => {
  counts[item.dimension] = (counts[item.dimension] || 0) + 1;
});
assert.deepStrictEqual(counts, {
  selfEfficacy: 7,
  hope: 6,
  resilience: 7,
  optimism: 6
}, '四个维度应分别为 7、6、7、6 题');

const reverseOrders = Array.from(items
  .map((item, index) => (item.reverse ? index + 1 : null))
  .filter(Boolean));
assert.deepStrictEqual(reverseOrders, [8, 10, 12, 14, 25], '反向题位置应为 8、10、12、14、25');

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
  const value = core.sampleUniformThreshold(rng, 128);
  assert(Number.isInteger(value) && value >= 1 && value <= 128, '阈值必须在 1..128');
  samples.push(value);
}
const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
assert(mean > 63.5 && mean < 65.5, `平均阈值应接近 64.5，实际 ${mean}`);
assert(samples.every((value) => value <= 128));

// 边界 rng
assert.strictEqual(core.sampleUniformThreshold(() => 0, 128), 1);
assert.strictEqual(core.sampleUniformThreshold(() => 1, 128), 128);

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

// ---- PPQ 计分 ----
const responses = {};
items.forEach((item) => { responses[item.id] = 6; });
const score = core.scorePpq(items, responses, 7);
assert.strictEqual(score.dimensions.selfEfficacy, 42);
assert.strictEqual(score.dimensions.resilience, 26);
assert.strictEqual(score.dimensions.hope, 32);
assert.strictEqual(score.dimensions.optimism, 36);
// 反向题 8/10/12/14/25：原始 6 分（7 点量表）-> 计分 2 分，共少 4×5=20 分
assert.strictEqual(score.total, 156 - 20);
assert.strictEqual(score.itemScores.ppq08, 2);
assert.strictEqual(score.itemScores.ppq10, 2);
assert.strictEqual(score.itemScores.ppq12, 2);
assert.strictEqual(score.itemScores.ppq14, 2);
assert.strictEqual(score.itemScores.ppq25, 2);
assert.deepStrictEqual(score.dimensionMeans, {
  selfEfficacy: 6,
  resilience: 3.7143,
  hope: 5.3333,
  optimism: 6
});

assert.throws(() => {
  const incomplete = { ...responses };
  delete incomplete.ppq01;
  core.scorePpq(items, incomplete, 7);
}, /未完整作答/);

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
  protocolVersion: 'V1.0-20261227',
  appVersion: '2.0.2',
  consent: { version: '2.0' },
  demographics: {
    age: 20,
    gender: '女',
    flightHours: 23.5,
    soloHours: 5,
    trainingStage: '私照训练阶段',
    simulatorExperience: '有'
  },
  ppq: {
    total: score.total,
    dimensions: score.dimensions
  },
  bart: { summary }
};
const row = core.toSupabaseRow(session);
assert.strictEqual(row.session_id, 's-1');
assert.strictEqual(row.subject_id, 'FLT-1');
assert.strictEqual(row.age, 20);
assert.strictEqual(row.gender, '女');
assert.strictEqual(row.flight_hours, 23.5);
assert.strictEqual(row.solo_hours, 5);
assert.strictEqual(row.training_stage, '私照训练阶段');
assert.strictEqual(row.simulator_experience, '有');
assert.strictEqual(row.protocol_version, 'V1.0-20261227');
assert.strictEqual(row.ppq_total, score.total);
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
