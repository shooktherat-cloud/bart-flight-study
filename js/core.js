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
   * V1.0 正式 BART 的阈值抽取：从 1..maxPumps 中独立、均匀地抽取整数。
   * 仅用于本地预览/离线备用；正式收集由 Supabase RPC 在服务器端生成。
   */
  function sampleUniformThreshold(rng, maxPumps) {
    const maximum = Number(maxPumps);
    if (!Number.isInteger(maximum) || maximum < 1) {
      throw new Error('maxPumps 必须为正整数');
    }
    const random = typeof rng === 'function' ? rng() : Math.random();
    const bounded = Math.min(Math.max(Number(random), 0), 0.999999999999);
    return Math.min(maximum, Math.floor(bounded * maximum) + 1);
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
        meanPumps: null,
        adjustedMeanPumps: null,
        explosionCount: 0,
        explosionRate: null,
        cashoutCount: 0,
        totalSuccessfulPumps: 0,
        totalExplosionAttempts: 0,
        totalPumpsAttempted: 0
      };
    }

    const totalPumps = sum(testTrials.map(function (trial) { return trial.pumps; }));
    // V1.0：调整后平均充气次数只平均主动停止、成功收取积分的正式气球。
    const cashedOutTrials = testTrials.filter(function (trial) {
      return trial.collected === true && trial.exploded !== true;
    });
    const explosionCount = testTrials.filter(function (trial) { return trial.exploded; }).length;
    const totalScore = sum(testTrials.map(function (trial) { return trial.roundScore; }));
    const totalSuccessfulPumps = sum(testTrials.map(function (trial) {
      return trial.exploded ? Math.max(0, trial.pumps - 1) : trial.pumps;
    }));

    return {
      trialCount: count,
      totalScore: totalScore,
      // 所有轮次的实际尝试次数平均值（发生爆炸的那次尝试也计入 pumps）
      meanPumps: roundTo(totalPumps / count, 4),
      // 仅成功收取轮次的平均充气次数；没有成功收取轮次时为缺失（null），不能填 0
      adjustedMeanPumps: cashedOutTrials.length
        ? roundTo(sum(cashedOutTrials.map(function (trial) { return trial.pumps; })) / cashedOutTrials.length, 4)
        : null,
      explosionCount: explosionCount,
      explosionRate: roundTo(explosionCount / count, 4),
      cashoutCount: cashedOutTrials.length,
      totalSuccessfulPumps: totalSuccessfulPumps,
      totalExplosionAttempts: explosionCount,
      totalPumpsAttempted: totalPumps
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
      protocol_version: session.protocolVersion || null,
      app_version: session.appVersion || null,
      age: demographics.age,
      gender: demographics.gender || null,
      flight_hours: demographics.flightHours,
      solo_hours: demographics.soloHours == null ? null : demographics.soloHours,
      training_stage: demographics.trainingStage || null,
      simulator_experience: demographics.simulatorExperience || null,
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
      explosion_count: summary.explosionCount == null ? null : summary.explosionCount,
      cashout_count: summary.cashoutCount == null ? null : summary.cashoutCount,
      total_successful_pumps: summary.totalSuccessfulPumps == null ? null : summary.totalSuccessfulPumps,
      total_explosion_attempts: summary.totalExplosionAttempts == null ? null : summary.totalExplosionAttempts,
      total_pumps_attempted: summary.totalPumpsAttempted == null ? null : summary.totalPumpsAttempted,
      raw_session: session
    };
  }

  return {
    roundTo: roundTo,
    sampleUniformThreshold: sampleUniformThreshold,
    summarizeTrials: summarizeTrials,
    scorePpq: scorePpq,
    hasPlaceholderItems: hasPlaceholderItems,
    makeSubjectId: makeSubjectId,
    makeUuid: makeUuid,
    normalizeSubjectId: normalizeSubjectId,
    toSupabaseRow: toSupabaseRow
  };
});
