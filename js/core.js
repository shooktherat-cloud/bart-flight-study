/*
 * 纯逻辑工具函数（不依赖 DOM），可在浏览器与 Node 中运行。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BartCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function roundTo(value, digits) {
    const factor = Math.pow(10, digits == null ? 4 : digits);
    return Math.round((value + Number.EPSILON) * factor) / factor;
  }

  function sum(values) {
    return values.reduce(function (acc, value) { return acc + value; }, 0);
  }

  /**
   * 由生存函数 S(k) = exp(-(k/scale)^shape) 反推爆炸点。
   * shape > 1 时，条件爆炸风险随充气次数递增。
   * 返回值限定在 1..maxPumps（含两端）。
   */
  function sampleWeibullThreshold(rng, shape, scale, maxPumps) {
    const random = typeof rng === 'function' ? rng() : Math.random();
    // 避免 log(0)；rng() 理论上可能返回 0
    const u = Math.min(Math.max(random, 1e-12), 1 - 1e-12);
    const drawn = scale * Math.pow(-Math.log(u), 1 / shape);
    return Math.max(1, Math.min(maxPumps, Math.ceil(drawn)));
  }

  function summarizeTrials(trials) {
    const testTrials = (trials || []).filter(function (trial) {
      return trial.phase === 'test';
    });
    const count = testTrials.length;
    if (count === 0) {
      return {
        trialCount: 0,
        totalScore: 0,
        meanPumps: 0,
        adjustedMeanPumps: 0,
        explosionCount: 0,
        explosionRate: 0
      };
    }

    const totalPumps = sum(testTrials.map(function (trial) { return trial.pumps; }));
    const adjustedPumps = sum(testTrials.map(function (trial) {
      return trial.exploded ? Math.max(0, trial.pumps - 1) : trial.pumps;
    }));
    const explosionCount = testTrials.filter(function (trial) { return trial.exploded; }).length;
    const totalScore = sum(testTrials.map(function (trial) { return trial.roundScore; }));

    return {
      trialCount: count,
      totalScore: totalScore,
      meanPumps: roundTo(totalPumps / count, 4),
      adjustedMeanPumps: roundTo(adjustedPumps / count, 4),
      explosionCount: explosionCount,
      explosionRate: roundTo(explosionCount / count, 4)
    };
  }

  function hasPlaceholderItems(items) {
    return (items || []).some(function (item) {
      return /【请替换|请替换|TODO|PLACEHOLDER/i.test(item.text || '');
    });
  }

  /**
   * PPQ 计分。options 为每题 1..maxOption。
   * 返回总分的原始和（sum）、均分以及四个维度（和与均分）。
   */
  function scorePpq(items, responses, maxOption) {
    const maximum = maxOption || 7;
    const itemScores = {};
    const dimensions = {};
    const dimensionCounts = {};
    let total = 0;

    (items || []).forEach(function (item) {
      const raw = Number(responses && responses[item.id]);
      if (!Number.isFinite(raw) || raw < 1 || raw > maximum) {
        throw new Error('PPQ 题目未完整作答：' + item.id);
      }
      const value = item.reverse ? (maximum + 1 - raw) : raw;
      itemScores[item.id] = value;
      total += value;
      if (!dimensions[item.dimension]) {
        dimensions[item.dimension] = 0;
        dimensionCounts[item.dimension] = 0;
      }
      dimensions[item.dimension] += value;
      dimensionCounts[item.dimension] += 1;
    });

    const dimensionMeans = {};
    Object.keys(dimensions).forEach(function (key) {
      dimensionMeans[key] = roundTo(dimensions[key] / dimensionCounts[key], 4);
    });

    const itemCount = (items || []).length;
    return {
      total: total,
      mean: itemCount ? roundTo(total / itemCount, 4) : 0,
      itemScores: itemScores,
      dimensions: dimensions,
      dimensionMeans: dimensionMeans
    };
  }

  function makeSubjectId(prefix, rng) {
    const random = typeof rng === 'function' ? rng : Math.random;
    const now = new Date();
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    let suffix = '';
    for (let i = 0; i < 4; i += 1) {
      suffix += Math.floor(random() * 36).toString(36).toUpperCase();
    }
    return (prefix || 'FLT') + '-' + yyyy + mm + dd + '-' + suffix;
  }

  function makeUuid(rng) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const random = typeof rng === 'function' ? rng : Math.random;
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (char) {
      const value = Math.floor(random() * 16);
      const digit = char === 'x' ? value : ((value & 0x3) | 0x8);
      return digit.toString(16);
    });
  }

  function normalizeSubjectId(value) {
    if (typeof value !== 'string') return '';
    // 去掉首尾空白与控制字符；保留中文/字母/数字/常见连接符
    return value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60);
  }

  /** 将 session 映射为 Supabase 表的一行（raw_session 保留完整原始数据）。 */
  function toSupabaseRow(session) {
    const ppq = session.ppq || {};
    const dimensions = ppq.dimensions || {};
    const summary = (session.bart && session.bart.summary) || {};
    const demographics = session.demographics || {};

    return {
      session_id: session.sessionId,
      subject_id: session.subjectId,
      started_at: session.startedAt,
      finished_at: session.finishedAt,
      duration_ms: session.durationMs,
      age: demographics.age,
      flight_hours: demographics.flightHours,
      consent_version: session.consent && session.consent.version,
      ppq_total: ppq.total == null ? null : ppq.total,
      ppq_self_efficacy: dimensions.selfEfficacy == null ? null : dimensions.selfEfficacy,
      ppq_hope: dimensions.hope == null ? null : dimensions.hope,
      ppq_resilience: dimensions.resilience == null ? null : dimensions.resilience,
      ppq_optimism: dimensions.optimism == null ? null : dimensions.optimism,
      total_score: summary.totalScore == null ? null : summary.totalScore,
      mean_pumps: summary.meanPumps == null ? null : summary.meanPumps,
      adjusted_mean_pumps: summary.adjustedMeanPumps == null ? null : summary.adjustedMeanPumps,
      explosion_rate: summary.explosionRate == null ? null : summary.explosionRate,
      raw_session: session
    };
  }

  return {
    roundTo: roundTo,
    sampleWeibullThreshold: sampleWeibullThreshold,
    summarizeTrials: summarizeTrials,
    scorePpq: scorePpq,
    hasPlaceholderItems: hasPlaceholderItems,
    makeSubjectId: makeSubjectId,
    makeUuid: makeUuid,
    normalizeSubjectId: normalizeSubjectId,
    toSupabaseRow: toSupabaseRow
  };
});
