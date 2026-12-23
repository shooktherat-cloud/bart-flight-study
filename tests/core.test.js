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

// ---- Weibull 抽样 ----
let seed = 123456789;
function rng() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const samples = [];
for (let i = 0; i < 100000; i += 1) {
  const value = core.sampleWeibullThreshold(rng, 1.5, 25, 64);
  assert(Number.isInteger(value) && value >= 1 && value <= 64, '阈值必须在 1..64');
  samples.push(value);
}
const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
assert(mean > 21 && mean < 24.5, `平均阈值应接近 22.5，实际 ${mean}`);
assert(samples.every((value) => value <= 64));

// 测试 rng=1 时不会产生 Infinity/NaN
const edge = core.sampleWeibullThreshold(() => 1, 1.5, 25, 64);
assert(Number.isInteger(edge) && edge >= 1 && edge <= 64);

// ---- 汇总 ----
const trials = [
  { phase: 'practice', pumps: 5, exploded: false, roundScore: 5 },
  { phase: 'test', pumps: 10, exploded: false, roundScore: 10 },
  { phase: 'test', pumps: 4, exploded: true, roundScore: 0 },
  { phase: 'test', pumps: 2, exploded: false, roundScore: 2 }
];
const summary = core.summarizeTrials(trials);
assert.strictEqual(summary.trialCount, 3);
assert.strictEqual(summary.totalScore, 12);
assert.strictEqual(summary.meanPumps, 5.3333);
assert.strictEqual(summary.adjustedMeanPumps, 5);
assert.strictEqual(summary.explosionRate, 0.3333);
assert.strictEqual(summary.explosionCount, 1);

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
  consent: { version: '1.0' },
  demographics: { age: 20, flightHours: '1-50' },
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
assert.strictEqual(row.ppq_total, score.total);
assert.strictEqual(row.total_score, 12);
assert.strictEqual(row.mean_pumps, 5.3333);
assert.deepStrictEqual(row.raw_session, session);

console.log('全部测试通过');
console.log(`抽样均值：${mean.toFixed(2)}，最小值：${Math.min(...samples)}，最大值：${Math.max(...samples)}`);
