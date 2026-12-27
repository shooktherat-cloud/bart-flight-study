/* 实验主程序（无第三方依赖） */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG;
  var CORE = window.BartCore;
  var ITEMS = window.PPQ_ITEMS || [];
  var DIM_LABELS = window.PPQ_DIMENSIONS || {};

  var screenEl = document.getElementById('screen');
  var headerProgress = document.getElementById('headerProgress');
  var headerProgressText = document.getElementById('headerProgressText');
  var headerProgressBar = document.getElementById('headerProgressBar');
  var headerProgressTrack = headerProgress ? headerProgress.querySelector('.progress-track') : null;
  var subjectLabelEl = document.getElementById('subjectLabel');

  var query = new URLSearchParams(window.location.search);
  var backend = CFG.backend;
  var isLocal = backend === 'local';
  var placeholderPpq = CORE.hasPlaceholderItems(ITEMS);
  var urlSubjectId = CORE.normalizeSubjectId(query.get(CFG.subjectId.param));
  var allowedPpqPlaceholders = isLocal || !CFG.ppq.strictItems;

  var KEYS = {
    subjectId: 'bart_subject_id_v1',
    completed: 'bart_completed_v1',
    localSessions: 'bart_local_sessions_v1'
  };

  var state = {
    stage: 'consent',
    subjectId: '',
    sessionId: '',
    consentAt: null,
    startedAt: null,
    startedAtEpoch: 0,
    finishedAt: null,
    taskStartedAt: null,
    taskStartedAtEpoch: 0,
    taskFinishedAt: null,
    taskFinishedAtEpoch: 0,
    demographics: {
      age: null,
      gender: '',
      flightHours: null,
      soloHours: null,
      trainingStage: '',
      simulatorExperience: ''
    },
    ppqResponses: {},
    ppqPage: 0,
    ppqScore: null,
    trials: [],
    phase: 'practice',
    roundIndex: 0,
    currentTrial: null,
    trialStartPerf: 0,
    trialMode: 'active',
    feedbackType: null,
    totalScore: 0,
    testThresholds: [],
    thresholdSource: '',
    thresholdDrawing: false,
    taskActive: false,
    submitState: 'idle',
    submitError: '',
    session: null,
    configErrors: [],
    completedInfo: null,
    guardUnload: false
  };

  /* ---------------- 基础工具 ---------------- */

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
    });
  }

  function readJson(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  function removeKey(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (error) {
      /* ignore */
    }
  }

  function formatNumber(value, digits) {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    return Number(value).toFixed(digits == null ? 1 : digits);
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function setProgress(show, text, percent) {
    if (!headerProgress) return;
    headerProgress.hidden = !show;
    if (!show) return;
    var safePercent = Math.max(0, Math.min(100, Math.round(percent)));
    headerProgressText.textContent = text || '';
    headerProgressBar.style.width = safePercent + '%';
    if (headerProgressTrack) headerProgressTrack.setAttribute('aria-valuenow', String(safePercent));
  }

  function updateFooter() {
    if (!subjectLabelEl) return;
    if (state.subjectId && state.stage !== 'configError') {
      subjectLabelEl.hidden = false;
      subjectLabelEl.textContent = '编号 ' + state.subjectId;
    } else {
      subjectLabelEl.hidden = true;
    }
  }

  function localBanner(extra) {
    if (!isLocal) return '';
    return '<div class="local-banner">本地预览模式：数据只保存在当前浏览器，不会上传。' +
      (extra ? ' ' + escapeHtml(extra) : '') + '</div>';
  }

  function scrollTop() {
    try {
      window.scrollTo(0, 0);
    } catch (error) {
      /* ignore */
    }
  }

  /* ---------------- 初始化与配置检查 ---------------- */

  function resolveSubjectId() {
    if (urlSubjectId) {
      writeJson(KEYS.subjectId, urlSubjectId);
      return urlSubjectId;
    }
    var stored = CORE.normalizeSubjectId(readJson(KEYS.subjectId, ''));
    if (stored) return stored;
    var generated = CORE.makeSubjectId(CFG.subjectId.prefix);
    writeJson(KEYS.subjectId, generated);
    return generated;
  }

  function collectConfigErrors() {
    var errors = [];
    if (!isLocal) {
      if (backend === 'supabase') {
        if (!CFG.supabase || !CFG.supabase.url) errors.push('尚未填写 Supabase 项目 URL（js/config.js）。');
        if (!CFG.supabase || !CFG.supabase.anonKey) errors.push('尚未填写 Supabase anon public key（js/config.js）。');
      } else if (backend === 'custom') {
        if (!CFG.customEndpoint) errors.push('尚未填写 customEndpoint（js/config.js）。');
      } else if (backend !== 'supabase' && backend !== 'custom') {
        errors.push('backend 只能是 local、supabase 或 custom。');
      }
      if (/请填写/.test(CFG.consent.contact || '')) {
        errors.push('尚未填写研究者联系方式（consent.contact）。');
      }
      if (CFG.ppq.strictItems && placeholderPpq) {
        errors.push('js/ppq-items.js 中仍是占位题目；请替换为获授权的中文版 26 道题目。');
      }
    }

    if (ITEMS.length !== 26) {
      errors.push('PPQ 题项数量应为 26，当前为 ' + ITEMS.length + '。');
    }
    var emptyText = ITEMS.some(function (item) { return !String(item.text || '').trim(); });
    if (emptyText) errors.push('PPQ 题项中存在空白题目。');
    var invalidItem = ITEMS.some(function (item) {
      return !item.id || !item.dimension;
    });
    if (invalidItem) errors.push('PPQ 题项缺少 id 或 dimension 字段。');

    return errors;
  }

  function init() {
    // 仅本地预览支持 ?restart=1 清除本机完成标记；正式模式请使用新的参与编号
    if (isLocal && query.get('restart') === '1') {
      removeKey(KEYS.completed);
      if (!urlSubjectId) removeKey(KEYS.subjectId);
    }

    state.subjectId = resolveSubjectId();
    state.sessionId = CORE.makeUuid();

    state.configErrors = collectConfigErrors();
    if (state.configErrors.length > 0) {
      state.stage = 'configError';
      render();
      return;
    }

    var completed = readJson(KEYS.completed, null);
    if (completed && !isLocal && CFG.subjectId.blockRepeatedCompletion &&
        (!urlSubjectId || completed.subjectId === state.subjectId)) {
      state.completedInfo = completed;
      state.stage = 'blocked';
      render();
      return;
    }

    window.addEventListener('beforeunload', function (event) {
      if (state.guardUnload) {
        event.preventDefault();
        event.returnValue = '';
      }
    });

    state.stage = 'consent';
    render();
  }

  /* ---------------- 通用渲染 ---------------- */

  function render() {
    updateFooter();

    switch (state.stage) {
      case 'configError':
        setProgress(false);
        renderConfigError();
        break;
      case 'blocked':
        setProgress(false);
        renderBlocked();
        break;
      case 'consent':
        setProgress(false);
        renderConsent();
        break;
      case 'demographics':
        setProgress(true, '基本信息', 6);
        renderDemographics();
        break;
      case 'ppqIntro':
        setProgress(true, '心理资本量表', 10);
        renderPpqIntro();
        break;
      case 'ppq':
        setProgress(true, '心理资本量表 ' + (state.ppqPage + 1) + ' / ' + ppqPageCount(), 10 + ((state.ppqPage + 1) / ppqPageCount()) * 40);
        renderPpq();
        break;
      case 'taskIntro':
        setProgress(true, '气球任务说明', 55);
        renderTaskIntro();
        break;
      case 'practice':
      case 'test':
        renderTask();
        break;
      case 'practiceDone':
        setProgress(true, '准备正式任务', 57);
        renderPracticeDone();
        break;
      case 'submitting':
        setProgress(true, '提交中', 96);
        renderSubmitting();
        break;
      case 'submitError':
        setProgress(true, '提交失败', 96);
        renderSubmitError();
        break;
      case 'done':
        setProgress(true, '已完成', 100);
        renderDone();
        break;
      default:
        setProgress(false);
        renderConfigError();
    }

    scrollTop();
  }

  /* ---------------- 配置错误 / 重复完成 ---------------- */

  function renderConfigError() {
    var list = state.configErrors.map(function (error) {
      return '<li>' + escapeHtml(error) + '</li>';
    }).join('');

    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow">' +
        '<div class="eyebrow">配置检查</div>' +
        '<h1>页面还没有准备好</h1>' +
        '<p class="lead">当前是研究者可见的配置提示。请先完成以下项目，再重新发布页面：</p>' +
        '<ul class="plain-list">' + list + '</ul>' +
        '<div class="callout">如果你是被试，请把这一页面截图发给研究者。此时没有收集任何数据。</div>' +
        '<p class="muted small">详细步骤见项目 README。若只是在本机预览，可将 <code>backend</code> 设为 <code>local</code>。</p>' +
      '</div></section>';
  }

  function renderBlocked() {
    var info = state.completedInfo || {};
    var contact = CFG.consent.contact || '';
    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow">' +
        '<div class="eyebrow">重复提交提示</div>' +
        '<h1>本设备已经完成过本任务</h1>' +
        '<p class="lead">记录显示，此设备已经提交过一份作答。为减少重复数据，正式收集期间同一设备只允许提交一次。</p>' +
        (info.subjectId ? '<p class="muted">上次编号：<span class="code-box">' + escapeHtml(info.subjectId) + '</span></p>' : '') +
        (info.finishedAt ? '<p class="muted small">提交时间：' + escapeHtml(formatDateTime(info.finishedAt)) + '</p>' : '') +
        '<div class="callout">如果你希望重新参加，或上次提交是误操作，请联系研究者' +
          (contact && !/请填写/.test(contact) ? '：' + escapeHtml(contact) : '') + '。</div>' +
      '</div></section>';
  }

  /* ---------------- 知情同意 ---------------- */

  function renderConsent() {
    var consent = CFG.consent;
    var ethics = (consent.ethicsApproval || '').trim();
    var ethicsLine = ethics
      ? '<p class="muted small">伦理审批：' + escapeHtml(ethics) + '</p>'
      : '';

    screenEl.innerHTML =
      '<section class="screen-section"><div class="card">' +
        localBanner(placeholderPpq ? '当前 PPQ 题目仍是占位文本，仅用于查看流程。' : '') +
        '<div class="eyebrow">知情同意</div>' +
        '<h1>飞行情境风险决策研究</h1>' +
        '<p class="lead">' + escapeHtml(consent.program) + '</p>' +
        '<p class="lead">你好！这是一项关于飞行技术专业学生在风险情境中决策特点的毕业论文研究。在开始前，请阅读以下信息。</p>' +
        '<ul class="plain-list">' +
          '<li><strong>研究流程：</strong>先完成一份心理资本问卷（26 题），再完成气球风险决策任务。全过程约 10–15 分钟。</li>' +
          '<li><strong>数据内容：</strong>年龄、性别（选填）、累计飞行小时、单飞小时（选填）、当前训练阶段、模拟机训练经历（选填）、问卷作答、任务中的充气与停止选择及反应时，以及浏览器类型、屏幕尺寸等基础技术信息。不收集姓名、学号、手机号等直接身份信息。</li>' +
          '<li><strong>匿名与保密：</strong>作答以匿名编号保存。' + escapeHtml(consent.storageNotice || '') + '</li>' +
          '<li><strong>自愿参与：</strong>你可以随时关闭页面退出，不会产生任何不利影响。若在完成前关闭或刷新页面，本次会话将中止；系统可能保留已完成的正式轮次记录，仅用于数据完整性检查和无效数据处理，不纳入完整样本分析。</li>' +
          '<li><strong>报酬说明：</strong>本任务没有真实金钱报酬；任务中的得分仅作为行为记录，不影响你的课程成绩。</li>' +
          '<li><strong>任务性质：</strong>本任务是电脑模拟，不涉及真实飞行操作。BART 测量的是一般风险承担行为，不能直接等同于实际飞行中的风险决策能力或飞行安全水平。每个气球的爆炸点是隐藏的，充气越多，爆炸风险越高。</li>' +
          '<li><strong>参与条件：</strong>年满 18 周岁、能够独立阅读中文说明并自愿参加。</li>' +
        '</ul>' +
        '<div class="callout">如对研究有任何疑问，请联系：<strong>' + escapeHtml(consent.contact) + '</strong>' + ethicsLine + '</div>' +
        '<label class="consent-check" for="consentCheck">' +
          '<input type="checkbox" id="consentCheck">' +
          '<span>我已阅读并理解上述信息，自愿参加本研究，并同意在匿名条件下使用我的数据。</span>' +
        '</label>' +
        '<button class="btn btn-primary btn-lg btn-block" id="consentStart" type="button" disabled>同意并开始</button>' +
      '</div></section>';

    var checkbox = document.getElementById('consentCheck');
    var startButton = document.getElementById('consentStart');
    checkbox.addEventListener('change', function () {
      startButton.disabled = !checkbox.checked;
    });
    startButton.addEventListener('click', function () {
      if (!checkbox.checked) return;
      state.consentAt = new Date().toISOString();
      state.startedAt = state.consentAt;
      state.startedAtEpoch = Date.now();
      state.guardUnload = true;
      state.stage = 'demographics';
      render();
    });
  }

  /* ---------------- 基本信息 ---------------- */

  function renderDemographics() {
    function selectHtml(id, name, options, current, required) {
      return '<select class="text-input" id="' + id + '" name="' + name + '"' +
        (required ? ' required' : '') + '>' +
        (options || []).map(function (option) {
          var selected = String(current == null ? '' : current) === String(option.value);
          return '<option value="' + escapeHtml(option.value) + '"' +
            (selected ? ' selected' : '') + '>' + escapeHtml(option.label) + '</option>';
        }).join('') +
      '</select>';
    }

    var demographics = state.demographics;

    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow">' +
        '<div class="eyebrow">基本信息</div>' +
        '<h1>请填写基本信息</h1>' +
        '<p class="lead">这些信息用于统计描述和分析，不会用于识别你的个人身份。带“选填”的可以留空或不填写。</p>' +
        '<form id="demographicsForm" novalidate>' +
          '<div class="field">' +
            '<label class="field-label" for="ageInput">年龄（岁，必填）</label>' +
            '<div class="field-hint">请填写整数年龄。</div>' +
            '<input class="text-input age-input" id="ageInput" name="age" type="number" inputmode="numeric" min="' +
              escapeHtml(CFG.demographics.ageMin) + '" max="' + escapeHtml(CFG.demographics.ageMax) + '" step="1" ' +
              (demographics.age == null ? '' : 'value="' + escapeHtml(demographics.age) + '"') + '>' +
          '</div>' +
          '<div class="field">' +
            '<label class="field-label" for="genderSelect">性别（选填）</label>' +
            selectHtml('genderSelect', 'gender', CFG.genderOptions, demographics.gender, false) +
          '</div>' +
          '<div class="field">' +
            '<label class="field-label" for="flightHoursInput">累计飞行小时（必填）</label>' +
            '<div class="field-hint">请填写精确数值，可填 0；例如 0、35 或 120.5。不要填写区间。</div>' +
            '<input class="text-input" id="flightHoursInput" name="flightHours" type="number" inputmode="decimal" min="0" max="60000" step="0.1" ' +
              (demographics.flightHours == null ? '' : 'value="' + escapeHtml(demographics.flightHours) + '"') + '>' +
          '</div>' +
          '<div class="field">' +
            '<label class="field-label" for="soloHoursInput">单飞小时（选填）</label>' +
            '<div class="field-hint">请填写精确数值；不清楚可以留空。</div>' +
            '<input class="text-input" id="soloHoursInput" name="soloHours" type="number" inputmode="decimal" min="0" max="60000" step="0.1" ' +
              (demographics.soloHours == null ? '' : 'value="' + escapeHtml(demographics.soloHours) + '"') + '>' +
          '</div>' +
          '<div class="field">' +
            '<label class="field-label" for="trainingStageSelect">当前训练阶段（必填）</label>' +
            '<div class="field-hint">请选择最符合当前情况的阶段。</div>' +
            selectHtml('trainingStageSelect', 'trainingStage', CFG.trainingStages, demographics.trainingStage, true) +
          '</div>' +
          '<div class="field">' +
            '<label class="field-label" for="simulatorExperienceSelect">相关模拟机训练经历（选填）</label>' +
            selectHtml('simulatorExperienceSelect', 'simulatorExperience', CFG.simulatorExperienceOptions, demographics.simulatorExperience, false) +
          '</div>' +
          '<div class="field-error" id="demographicsError" role="alert" hidden></div>' +
          '<div class="btn-row">' +
            '<button class="btn btn-primary btn-lg" type="submit">继续</button>' +
          '</div>' +
        '</form>' +
      '</div></section>';

    var form = document.getElementById('demographicsForm');
    var ageInput = document.getElementById('ageInput');
    var flightInput = document.getElementById('flightHoursInput');
    var soloInput = document.getElementById('soloHoursInput');
    var stageSelect = document.getElementById('trainingStageSelect');
    var errorEl = document.getElementById('demographicsError');

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var rawAge = String(ageInput.value || '').trim();
      var age = Number(rawAge);
      var rawFlight = String(flightInput.value || '').trim();
      var flightHours = Number(rawFlight);
      var rawSolo = String(soloInput.value || '').trim();
      var soloHours = rawSolo === '' ? null : Number(rawSolo);
      var trainingStage = stageSelect.value || '';
      var message = '';

      if (!rawAge || !Number.isInteger(age) || age < CFG.demographics.ageMin || age > CFG.demographics.ageMax) {
        message = '请输入 ' + CFG.demographics.ageMin + '–' + CFG.demographics.ageMax + ' 之间的整数年龄。';
      } else if (!rawFlight || !Number.isFinite(flightHours) || flightHours < 0 || flightHours > 60000) {
        message = '请填写 0–60000 之间的累计飞行小时数（可填 0，支持小数）。';
      } else if (rawSolo !== '' && (!Number.isFinite(soloHours) || soloHours < 0 || soloHours > 60000)) {
        message = '单飞小时请填写 0–60000 之间的数值，或留空。';
      } else if (!trainingStage) {
        message = '请选择当前训练阶段。';
      }

      if (message) {
        errorEl.textContent = message;
        errorEl.hidden = false;
        if (!rawAge || !Number.isInteger(age) || age < CFG.demographics.ageMin || age > CFG.demographics.ageMax) {
          ageInput.focus();
        } else if (!rawFlight || !Number.isFinite(flightHours) || flightHours < 0 || flightHours > 60000) {
          flightInput.focus();
        } else if (!trainingStage) {
          stageSelect.focus();
        }
        return;
      }

      state.demographics.age = age;
      state.demographics.gender = document.getElementById('genderSelect').value || '';
      state.demographics.flightHours = flightHours;
      state.demographics.soloHours = soloHours;
      state.demographics.trainingStage = trainingStage;
      state.demographics.simulatorExperience = document.getElementById('simulatorExperienceSelect').value || '';
      state.ppqPage = 0;
      state.stage = 'ppqIntro';
      render();
    });
  }

  /* ---------------- 心理资本量表 ---------------- */

  function ppqPageCount() {
    return Math.max(1, Math.ceil(ITEMS.length / CFG.ppq.perPage));
  }

  function renderPpqIntro() {
    var warning = '';
    if (placeholderPpq) {
      warning = isLocal
        ? '<div class="callout callout-warn">当前 PPQ 题目仍是占位文本。本地预览可以继续体验流程，但这份数据不能用于正式分析。</div>'
        : '<div class="callout callout-danger">PPQ 题目仍是占位文本。当前配置允许继续，但正式数据将无效，请在收集前替换题目。</div>';
    }

    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow">' +
        (isLocal ? localBanner() : '') +
        warning +
        '<div class="eyebrow">心理资本量表</div>' +
        '<h1>请评价下列描述与你相符的程度</h1>' +
        '<p class="lead">下面共有 ' + ITEMS.length + ' 个陈述。请根据你平时的情况，选择最符合的一项。没有对错之分，也不必反复斟酌。</p>' +
        '<div class="callout"><strong>计分方向：</strong>1 = 完全不符合，2 = 不符合，3 = 有点不符合，4 = 说不清，5 = 有点符合，6 = 比较符合，7 = 完全符合。</div>' +
        '<p class="muted small">分 ' + ppqPageCount() + ' 页呈现。完成后进入气球任务。</p>' +
        '<div class="btn-row">' +
          '<button class="btn btn-primary btn-lg" id="ppqStart" type="button">开始填写</button>' +
        '</div>' +
      '</div></section>';

    document.getElementById('ppqStart').addEventListener('click', function () {
      state.ppqPage = 0;
      state.stage = 'ppq';
      render();
    });
  }

  function renderPpq() {
    var pageSize = CFG.ppq.perPage;
    var pages = ppqPageCount();
    state.ppqPage = Math.max(0, Math.min(state.ppqPage, pages - 1));
    var start = state.ppqPage * pageSize;
    var pageItems = ITEMS.slice(start, start + pageSize);
    var labels = CFG.ppq.optionLabels || ['完全不符合', '不符合', '有点不符合', '说不清', '有点符合', '比较符合', '完全符合'];

    var legend = labels.map(function (label, index) {
      return '<span><strong>' + (index + 1) + '</strong> ' + escapeHtml(label) + '</span>';
    }).join('');

    var itemsHtml = pageItems.map(function (item, localIndex) {
      var globalNumber = start + localIndex + 1;
      var options = [];
      for (var value = 1; value <= CFG.ppq.maxOption; value += 1) {
        var checked = Number(state.ppqResponses[item.id]) === value ? ' checked' : '';
        options.push(
          '<label class="likert-option">' +
            '<input type="radio" name="' + escapeHtml(item.id) + '" value="' + value + '" data-item="' +
              escapeHtml(item.id) + '" aria-label="' + value + ' ' + escapeHtml(labels[value - 1] || '') + '"' + checked + '>' +
            '<span class="likert-dot">' + value + '</span>' +
          '</label>'
        );
      }
      return '<div class="ppq-item" data-ppq-item="' + escapeHtml(item.id) + '">' +
        '<div class="ppq-question"><span class="ppq-number">' + globalNumber + '.</span><span>' + escapeHtml(item.text) + '</span></div>' +
        '<div class="likert-row" role="radiogroup" aria-label="第 ' + globalNumber + ' 题">' + options.join('') + '</div>' +
      '</div>';
    }).join('');

    screenEl.innerHTML =
      '<section class="screen-section"><div class="card">' +
        '<div class="eyebrow">心理资本量表</div>' +
        '<div class="page-indicator">第 ' + (state.ppqPage + 1) + ' / ' + pages + ' 页</div>' +
        '<div class="scale-legend">' + legend + '</div>' +
        itemsHtml +
        '<div class="field-error" id="ppqError" role="alert" hidden></div>' +
        '<div class="ppq-nav">' +
          '<button class="btn btn-ghost" id="ppqPrev" type="button"' + (state.ppqPage === 0 ? ' disabled' : '') + '>上一页</button>' +
          '<button class="btn btn-primary" id="ppqNext" type="button">' +
            (state.ppqPage === pages - 1 ? '完成量表' : '下一页') +
          '</button>' +
        '</div>' +
      '</div></section>';

    var card = screenEl.querySelector('.card');
    var errorEl = document.getElementById('ppqError');

    card.addEventListener('change', function (event) {
      var target = event.target;
      if (!target || target.type !== 'radio') return;
      var itemId = target.getAttribute('data-item');
      if (!itemId) return;
      state.ppqResponses[itemId] = Number(target.value);
      errorEl.hidden = true;
      errorEl.textContent = '';
    });

    document.getElementById('ppqPrev').addEventListener('click', function () {
      if (state.ppqPage > 0) {
        state.ppqPage -= 1;
        render();
      }
    });

    document.getElementById('ppqNext').addEventListener('click', function () {
      var missing = pageItems.filter(function (item) {
        var answer = Number(state.ppqResponses[item.id]);
        return !(answer >= 1 && answer <= CFG.ppq.maxOption);
      });

      if (missing.length > 0) {
        var numbers = missing.map(function (item) {
          return ITEMS.indexOf(item) + 1;
        }).join('、');
        errorEl.textContent = '请完成本页所有题目（缺少第 ' + numbers + ' 题）。';
        errorEl.hidden = false;
        return;
      }

      if (state.ppqPage < pages - 1) {
        state.ppqPage += 1;
        render();
        return;
      }

      var allMissing = [];
      ITEMS.forEach(function (item) {
        var answer = Number(state.ppqResponses[item.id]);
        if (!(answer >= 1 && answer <= CFG.ppq.maxOption)) allMissing.push(item);
      });
      if (allMissing.length > 0) {
        var firstIndex = ITEMS.indexOf(allMissing[0]);
        state.ppqPage = Math.floor(firstIndex / pageSize);
        render();
        return;
      }

      try {
        state.ppqScore = CORE.scorePpq(ITEMS, state.ppqResponses, CFG.ppq.maxOption);
      } catch (error) {
        errorEl.textContent = '量表计分失败：' + (error.message || String(error));
        errorEl.hidden = false;
        return;
      }

      state.stage = 'taskIntro';
      render();
    });
  }

  /* ---------------- 气球任务 ---------------- */

  function drawLocalTestThresholds() {
    var thresholds = [];
    for (var i = 0; i < CFG.bart.rounds; i += 1) {
      thresholds.push(CORE.sampleUniformThreshold(Math.random, CFG.bart.maxPumps));
    }
    return thresholds;
  }

  function drawServerTestThresholds() {
    var config = CFG.supabase || {};
    var base = String(config.url || '').replace(/\/+$/, '');
    var anonKey = config.anonKey;
    if (!base || !anonKey) {
      return Promise.reject(new Error('Supabase 尚未配置，无法生成正式任务阈值。'));
    }
    var endpoint = base + '/rest/v1/rpc/' + encodeURIComponent(config.thresholdRpc || 'bart_draw_thresholds');

    return fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: 'Bearer ' + anonKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        p_session_id: state.sessionId,
        p_subject_id: state.subjectId,
        p_rounds: CFG.bart.rounds,
        p_max_pumps: CFG.bart.maxPumps
      })
    }).then(function (response) {
      if (!response.ok) {
        return response.text().then(function (text) {
          throw new Error('服务器端阈值生成失败（HTTP ' + response.status + '）：' + String(text || '').slice(0, 200));
        });
      }
      return response.json();
    }).then(function (rows) {
      if (!Array.isArray(rows) || rows.length !== CFG.bart.rounds) {
        throw new Error('服务器端返回的阈值数量不正确。');
      }
      var thresholds = new Array(CFG.bart.rounds);
      rows.forEach(function (row) {
        var number = Number(row && row.trial_number);
        var threshold = Number(row && row.threshold);
        if (!Number.isInteger(number) || number < 1 || number > CFG.bart.rounds ||
            !Number.isInteger(threshold) || threshold < CFG.bart.thresholdMin || threshold > CFG.bart.maxPumps) {
          throw new Error('服务器端返回了无效的阈值。');
        }
        thresholds[number - 1] = threshold;
      });
      if (thresholds.some(function (value) { return !Number.isInteger(value); })) {
        throw new Error('服务器端返回的阈值不完整。');
      }
      return thresholds;
    }, function (networkError) {
      throw new Error('网络请求失败：' + (networkError && networkError.message ? networkError.message : '无法连接服务器'));
    });
  }

  function prepareTestThresholds() {
    if (state.testThresholds.length === CFG.bart.rounds) {
      return Promise.resolve(state.testThresholds);
    }
    if (backend === 'supabase') {
      return drawServerTestThresholds().then(function (thresholds) {
        state.thresholdSource = 'supabase_rpc';
        return thresholds;
      });
    }
    state.thresholdSource = backend === 'local' ? 'client_uniform_local' : 'client_uniform_custom';
    return Promise.resolve(drawLocalTestThresholds());
  }

  function currentThresholdFor(practiceIndex) {
    if (state.phase === 'practice') {
      var configured = CFG.bart.practiceThresholds || [];
      if (practiceIndex < configured.length) return configured[practiceIndex];
      return CORE.sampleUniformThreshold(Math.random, CFG.bart.maxPumps);
    }
    var threshold = state.testThresholds[practiceIndex];
    if (!Number.isInteger(threshold)) {
      throw new Error('正式任务阈值尚未准备好。');
    }
    return threshold;
  }

  function createTrial() {
    var index = state.roundIndex;
    var trial = {
      trialId: state.phase + '-' + (index + 1),
      phase: state.phase,
      round: index + 1,
      threshold: currentThresholdFor(index),
      pumps: 0,
      successfulPumps: 0,
      explosionAttempts: 0,
      exploded: false,
      collected: false,
      cashedOut: false,
      roundScore: 0,
      earnedPoints: 0,
      countedInTotal: false,
      startedAt: new Date().toISOString(),
      endedAt: null,
      durationMs: null,
      pumpTimesMs: [],
      totalScoreAfter: state.totalScore
    };
    state.currentTrial = trial;
    state.trialMode = 'active';
    state.feedbackType = null;
    state.trialStartPerf = performance.now();
  }

  function beginTask() {
    state.trials = [];
    state.totalScore = 0;
    state.phase = 'practice';
    state.roundIndex = 0;
    state.taskStartedAt = new Date().toISOString();
    state.taskStartedAtEpoch = Date.now();
    state.taskActive = true;
    state.guardUnload = true;
    state.stage = 'practice';
    createTrial();
    render();
  }

  function balloonScale(pumps) {
    return 1 + 0.55 * Math.sqrt(Math.max(0, pumps) / CFG.bart.maxPumps);
  }

  function renderTaskIntro() {
    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow">' +
        '<div class="eyebrow">气球风险决策任务</div>' +
        '<h1>接下来是一个气球任务</h1>' +
        '<p class="lead">你会看到一系列气球。每个气球都有一个隐藏的爆炸点，你在充气时看不到它。</p>' +
        '<ul class="plain-list">' +
          '<li>每充一次气，本轮得 <strong>1 分</strong>。</li>' +
          '<li>充气次数越多，气球爆炸的可能性越大。</li>' +
          '<li>你可以随时选择<strong>“收下本轮”</strong>，把本轮已经充的分数计入总分。</li>' +
          '<li>如果气球在你收下之前爆炸，本轮得分为 <strong>0</strong>。</li>' +
          '<li>先进行 <strong>' + CFG.bart.practiceRounds + ' 个练习气球</strong>（不计分），再进行 <strong>' +
            CFG.bart.rounds + ' 个正式气球</strong>。</li>' +
        '</ul>' +
        '<div class="callout">本任务没有真实金钱报酬；累计得分仅作为行为记录。请按你自己的判断决定何时停止充气。</div>' +
        '<div class="btn-row">' +
          '<button class="btn btn-primary btn-lg" id="taskStart" type="button">开始练习</button>' +
        '</div>' +
      '</div></section>';

    document.getElementById('taskStart').addEventListener('click', beginTask);
  }

  function renderPracticeDone() {
    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow center">' +
        '<div class="eyebrow">练习完成</div>' +
        '<h1>接下来是正式任务</h1>' +
        '<p class="lead">正式任务共有 <strong>' + CFG.bart.rounds + ' 个气球</strong>，规则与练习相同。区别是：正式气球中收下的分数会累计到总分。</p>' +
        '<div class="callout">请尽量按你在实际情境中的真实想法作决定。没有标准答案。</div>' +
        '<div class="field-error" id="testStartError" role="alert" hidden></div>' +
        '<div class="btn-row">' +
          '<button class="btn btn-primary btn-lg" id="testStart" type="button">开始正式任务</button>' +
        '</div>' +
      '</div></section>';

    var startButton = document.getElementById('testStart');
    var errorEl = document.getElementById('testStartError');
    startButton.addEventListener('click', function () {
      if (state.thresholdDrawing) return;
      state.thresholdDrawing = true;
      startButton.disabled = true;
      startButton.textContent = '正在准备正式任务…';
      errorEl.hidden = true;

      prepareTestThresholds().then(function (thresholds) {
        state.testThresholds = thresholds;
        state.thresholdDrawing = false;
        state.phase = 'test';
        state.roundIndex = 0;
        state.totalScore = 0;
        state.stage = 'test';
        createTrial();
        render();
      }).catch(function (error) {
        state.thresholdDrawing = false;
        startButton.disabled = false;
        startButton.textContent = '开始正式任务';
        errorEl.textContent = '正式任务准备失败：' + (error.message || String(error)) + ' 请重试。';
        errorEl.hidden = false;
      });
    });
  }

  function taskLabel() {
    if (state.phase === 'practice') {
      return '练习 ' + (state.roundIndex + 1) + ' / ' + CFG.bart.practiceRounds;
    }
    return '第 ' + (state.roundIndex + 1) + ' / ' + CFG.bart.rounds + ' 个气球';
  }

  function renderTask() {
    var totalTrials = CFG.bart.practiceRounds + CFG.bart.rounds;
    var percent = 55 + (state.trials.length / totalTrials) * 40;
    setProgress(true, taskLabel(), Math.min(95, percent));

    var trial = state.currentTrial;
    if (!trial) return;

    var isFeedback = state.trialMode === 'feedback';
    var stageHtml = '';
    var pointsHtml = '';
    var bottomHtml = '';

    if (!isFeedback) {
      stageHtml =
        '<div class="balloon-wrap" id="balloonWrap" style="--balloon-scale:' + balloonScale(trial.pumps) + '">' +
          '<div class="balloon"></div>' +
        '</div>';
      pointsHtml =
        '<div class="trial-points">' +
          '<span class="trial-points-label">本轮已充气</span>' +
          '<span class="trial-points-value"><strong id="roundPumps">' + trial.pumps + '</strong> 次 · 可收下 ' +
            '<strong id="roundPotential">' + trial.pumps + '</strong> 分</span>' +
        '</div>';
      bottomHtml =
        '<div class="task-actions">' +
          '<button class="btn btn-primary btn-lg" id="pumpBtn" type="button">充气 +1</button>' +
          '<button class="btn btn-success btn-lg" id="collectBtn" type="button"' + (trial.pumps === 0 ? ' disabled' : '') + '>收下本轮</button>' +
        '</div>' +
        '<p class="task-note">每充气一次 +1 分；气球随时可能爆炸。' +
          (state.phase === 'practice' ? '练习不计分。' : '') + '</p>';
    } else {
      if (state.feedbackType === 'exploded') {
        stageHtml =
          '<div class="burst">' +
            '<div class="burst-icon">💥</div>' +
            '<div class="burst-text">气球爆炸</div>' +
          '</div>';
        pointsHtml =
          '<div class="trial-points">' +
            '<span class="trial-points-label">本轮得分</span>' +
            '<span class="trial-points-value"><strong>0</strong> 分</span>' +
          '</div>';
        bottomHtml =
          '<div class="feedback is-explode">气球爆炸了，本轮得分清零。' +
            (state.phase === 'practice' ? '<br><span class="small">练习不计分</span>' : '') + '</div>';
      } else {
        stageHtml =
          '<div class="burst is-success">' +
            '<div class="burst-icon">✓</div>' +
            '<div class="burst-text">已收下</div>' +
          '</div>';
        pointsHtml =
          '<div class="trial-points">' +
            '<span class="trial-points-label">本轮得分</span>' +
            '<span class="trial-points-value"><strong>' + trial.roundScore + '</strong> 分</span>' +
          '</div>';
        bottomHtml =
          '<div class="feedback is-banked">成功收下本轮 ' + trial.roundScore + ' 分。' +
            (state.phase === 'practice' ? '<br><span class="small">练习不计分</span>' : '') + '</div>';
      }

      var isLast = state.phase === 'practice'
        ? state.roundIndex + 1 >= CFG.bart.practiceRounds
        : state.roundIndex + 1 >= CFG.bart.rounds;
      var continueText = isLast
        ? (state.phase === 'practice' ? '完成练习' : '提交结果')
        : '继续';

      bottomHtml +=
        '<div class="feedback-actions">' +
          '<button class="btn btn-primary btn-lg btn-block" id="continueBtn" type="button">' + continueText + '</button>' +
        '</div>';
    }

    screenEl.innerHTML =
      '<section class="screen-section"><div class="card task-card">' +
        '<div class="task-topline">' +
          '<span class="trial-label">' + escapeHtml(taskLabel()) + '</span>' +
          '<span class="chip chip-score">总分 ' + state.totalScore + '</span>' +
        '</div>' +
        '<div class="balloon-stage">' + stageHtml + '</div>' +
        pointsHtml +
        bottomHtml +
      '</div></section>';

    if (!isFeedback) {
      document.getElementById('pumpBtn').addEventListener('click', handlePump);
      document.getElementById('collectBtn').addEventListener('click', handleCollect);
    } else {
      document.getElementById('continueBtn').addEventListener('click', advanceAfterFeedback);
    }
  }

  function updateActiveTaskUi() {
    var trial = state.currentTrial;
    if (!trial) return;
    var balloonWrap = document.getElementById('balloonWrap');
    var roundPumps = document.getElementById('roundPumps');
    var roundPotential = document.getElementById('roundPotential');
    var collectBtn = document.getElementById('collectBtn');
    var pumpBtn = document.getElementById('pumpBtn');

    if (balloonWrap) {
      balloonWrap.style.setProperty('--balloon-scale', String(balloonScale(trial.pumps)));
    }
    if (roundPumps) roundPumps.textContent = String(trial.pumps);
    if (roundPotential) roundPotential.textContent = String(trial.pumps);
    if (collectBtn) collectBtn.disabled = trial.pumps === 0;
    if (pumpBtn) pumpBtn.disabled = false;
  }

  function handlePump() {
    var trial = state.currentTrial;
    if (!trial || state.trialMode !== 'active' || trial.exploded || trial.collected) return;

    var elapsed = Math.max(0, Math.round(performance.now() - state.trialStartPerf));
    trial.pumps += 1;
    trial.pumpTimesMs.push(elapsed);

    if (trial.pumps >= trial.threshold) {
      trial.exploded = true;
      trial.roundScore = 0;
      finalizeTrial();
      return;
    }

    updateActiveTaskUi();
  }

  function handleCollect() {
    var trial = state.currentTrial;
    if (!trial || state.trialMode !== 'active' || trial.exploded || trial.collected) return;
    if (trial.pumps < 1) return;

    trial.collected = true;
    trial.roundScore = trial.pumps;
    if (state.phase === 'test') {
      trial.countedInTotal = true;
      state.totalScore += trial.roundScore;
    }
    finalizeTrial();
  }

  function logTrialToSupabase(trial) {
    if (backend !== 'supabase' || state.phase !== 'test' || !trial) return;
    var config = CFG.supabase || {};
    var base = String(config.url || '').replace(/\/+$/, '');
    var anonKey = config.anonKey;
    if (!base || !anonKey) return;
    var endpoint = base + '/rest/v1/' + encodeURIComponent(config.trialsTable || 'bart_trials');
    var row = {
      session_id: state.sessionId,
      subject_id: state.subjectId,
      protocol_version: CFG.protocolVersion || null,
      app_version: CFG.appVersion || null,
      trial_number: trial.round,
      phase: trial.phase,
      threshold: trial.threshold,
      pumps_attempted: trial.pumps,
      successful_pumps: trial.successfulPumps,
      explosion_attempts: trial.explosionAttempts,
      exploded: trial.exploded,
      cashed_out: trial.cashedOut,
      earned_points: trial.earnedPoints,
      started_at: trial.startedAt,
      ended_at: trial.endedAt,
      duration_ms: trial.durationMs,
      pump_times_ms: trial.pumpTimesMs
    };
    try {
      fetch(endpoint, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: 'Bearer ' + anonKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify(row),
        keepalive: true
      }).catch(function () {
        /* 逐轮日志是辅助备份；最终提交仍会携带完整 trials。 */
      });
    } catch (error) {
      /* 忽略逐轮日志失败，避免阻断正式任务。 */
    }
  }

  function finalizeTrial() {
    var trial = state.currentTrial;
    if (!trial) return;

    trial.endedAt = new Date().toISOString();
    trial.durationMs = Math.max(0, Math.round(performance.now() - state.trialStartPerf));
    trial.successfulPumps = trial.exploded ? Math.max(0, trial.pumps - 1) : trial.pumps;
    trial.explosionAttempts = trial.exploded ? 1 : 0;
    trial.cashedOut = Boolean(trial.collected && !trial.exploded);
    trial.earnedPoints = trial.roundScore;
    trial.totalScoreAfter = state.totalScore;
    state.trials.push(trial);
    state.trialMode = 'feedback';
    state.feedbackType = trial.exploded ? 'exploded' : 'banked';
    logTrialToSupabase(trial);
    render();
  }

  function advanceAfterFeedback() {
    var isPractice = state.phase === 'practice';
    var limit = isPractice ? CFG.bart.practiceRounds : CFG.bart.rounds;

    if (state.roundIndex + 1 < limit) {
      state.roundIndex += 1;
      createTrial();
      render();
      return;
    }

    if (isPractice) {
      state.stage = 'practiceDone';
      render();
      return;
    }

    finishTask();
  }

  /* ---------------- 汇总与提交 ---------------- */

  function buildSession() {
    state.finishedAt = new Date().toISOString();
    state.taskFinishedAt = state.taskFinishedAt || new Date().toISOString();
    state.taskFinishedAtEpoch = state.taskFinishedAtEpoch || Date.now();

    var summary = CORE.summarizeTrials(state.trials);
    var failed = [];
    if (state.demographics.age == null) failed.push('age');
    if (state.demographics.flightHours == null || !Number.isFinite(state.demographics.flightHours)) failed.push('flightHours');
    if (!state.demographics.trainingStage) failed.push('trainingStage');
    if (!state.ppqScore) failed.push('ppq');

    return {
      schemaVersion: 2,
      appVersion: CFG.appVersion,
      protocolVersion: CFG.protocolVersion,
      sessionId: state.sessionId,
      subjectId: state.subjectId,
      consent: {
        agreed: true,
        version: CFG.consent.version || '2.0',
        at: state.consentAt
      },
      startedAt: state.startedAt,
      finishedAt: state.finishedAt,
      durationMs: Math.max(0, Date.now() - state.startedAtEpoch),
      demographics: {
        age: state.demographics.age,
        gender: state.demographics.gender || null,
        flightHours: state.demographics.flightHours,
        soloHours: state.demographics.soloHours,
        trainingStage: state.demographics.trainingStage || null,
        simulatorExperience: state.demographics.simulatorExperience || null
      },
      ppq: {
        instrument: 'PPQ',
        itemCount: ITEMS.length,
        scaleMin: 1,
        scaleMax: CFG.ppq.maxOption,
        responses: state.ppqResponses,
        reverseItems: ITEMS.filter(function (item) { return item.reverse; }).map(function (item) { return item.id; }),
        itemMap: ITEMS.map(function (item, index) {
          return {
            order: index + 1,
            id: item.id,
            dimension: item.dimension,
            reverse: Boolean(item.reverse)
          };
        }),
        itemScores: state.ppqScore ? state.ppqScore.itemScores : null,
        total: state.ppqScore ? state.ppqScore.total : null,
        mean: state.ppqScore ? state.ppqScore.mean : null,
        dimensions: state.ppqScore ? state.ppqScore.dimensions : null,
        dimensionMeans: state.ppqScore ? state.ppqScore.dimensionMeans : null
      },
      bart: {
        config: {
          distribution: CFG.bart.thresholdDistribution,
          rounds: CFG.bart.rounds,
          practiceRounds: CFG.bart.practiceRounds,
          practiceThresholds: CFG.bart.practiceThresholds,
          maxPumps: CFG.bart.maxPumps,
          thresholdMin: CFG.bart.thresholdMin,
          thresholdMax: CFG.bart.maxPumps,
          thresholdSource: state.thresholdSource
        },
        taskStartedAt: state.taskStartedAt,
        taskFinishedAt: state.taskFinishedAt,
        taskDurationMs: Math.max(0, state.taskFinishedAtEpoch - state.taskStartedAtEpoch),
        trials: state.trials,
        summary: summary
      },
      device: {
        userAgent: navigator.userAgent,
        language: navigator.language,
        timezone: (function () {
          try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (error) { return ''; }
        })(),
        screenWidth: window.screen ? window.screen.width : null,
        screenHeight: window.screen ? window.screen.height : null,
        pixelRatio: window.devicePixelRatio || 1
      },
      dataQuality: {
        backend: backend,
        thresholdSource: state.thresholdSource,
        ppqPlaceholderItems: placeholderPpq,
        allowPlaceholderPpq: allowedPpqPlaceholders
      },
      missingRequiredAtSubmit: failed.length ? failed : undefined
    };
  }

  function finishTask() {
    state.taskFinishedAt = new Date().toISOString();
    state.taskFinishedAtEpoch = Date.now();
    state.taskActive = false;
    state.submitState = 'submitting';
    state.stage = 'submitting';
    try {
      state.session = buildSession();
    } catch (error) {
      state.submitState = 'error';
      state.submitError = '生成结果失败：' + (error.message || String(error));
      state.stage = 'submitError';
      render();
      return;
    }
    render();
    submitCurrentSession();
  }

  function submitSupabase(session) {
    var config = CFG.supabase || {};
    var base = String(config.url || '').replace(/\/+$/, '');
    var table = config.table || 'bart_responses_v2';
    var anonKey = config.anonKey;

    if (!base || !anonKey) {
      return Promise.reject(new Error('Supabase 尚未配置（缺少 URL 或 anon key）。'));
    }

    var endpoint = base + '/rest/v1/' + encodeURIComponent(table);
    var row = CORE.toSupabaseRow(session);

    return fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: 'Bearer ' + anonKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify(row)
    }).then(function (response) {
      if (response.ok) return true;
      // 唯一约束冲突：同一 sessionId 已成功入库（例如重试时）
      if (response.status === 409) return true;
      return response.text().then(function (text) {
        var detail = '';
        if (response.status === 401 || response.status === 403) {
          detail = '数据库拒绝了写入。请检查 anon key、表名以及 RLS 的 insert 策略。';
        } else if (response.status === 404) {
          detail = '没有找到数据表。请确认已执行 supabase/schema.sql，且表名一致。';
        }
        throw new Error('提交失败（HTTP ' + response.status + '）。' +
          (detail ? detail + ' ' : '') + String(text || '').slice(0, 300));
      });
    }, function (networkError) {
      throw new Error('网络请求失败：' + (networkError && networkError.message ? networkError.message : '无法连接服务器'));
    });
  }

  function submitCustom(session) {
    if (!CFG.customEndpoint) {
      return Promise.reject(new Error('customEndpoint 尚未配置。'));
    }
    return fetch(CFG.customEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(session)
    }).then(function (response) {
      if (!response.ok) {
        return response.text().then(function (text) {
          throw new Error('提交失败（HTTP ' + response.status + '）：' + String(text || '').slice(0, 300));
        });
      }
      return true;
    });
  }

  function saveLocalSession(session) {
    var sessions = readJson(KEYS.localSessions, []);
    if (!Array.isArray(sessions)) sessions = [];
    sessions.push(session);
    if (sessions.length > 100) sessions = sessions.slice(-100);
    if (!writeJson(KEYS.localSessions, sessions)) {
      throw new Error('浏览器的本地存储不可用，无法保存预览数据。');
    }
  }

  function submitCurrentSession() {
    if (!state.session) {
      state.submitState = 'error';
      state.submitError = '没有可提交的数据。';
      state.stage = 'submitError';
      render();
      return;
    }

    state.submitState = 'submitting';
    var session = state.session;

    Promise.resolve()
      .then(function () {
        if (backend === 'local') {
          saveLocalSession(session);
          return new Promise(function (resolve) { window.setTimeout(resolve, 300); });
        }
        if (backend === 'supabase') return submitSupabase(session);
        if (backend === 'custom') return submitCustom(session);
        throw new Error('未知的 backend：' + backend);
      })
      .then(function () {
        state.submitState = 'success';
        state.guardUnload = false;
        state.completedInfo = {
          subjectId: state.subjectId,
          sessionId: state.sessionId,
          finishedAt: state.finishedAt
        };
        writeJson(KEYS.completed, state.completedInfo);
        state.stage = 'done';
        render();
      })
      .catch(function (error) {
        state.submitState = 'error';
        state.submitError = error && error.message ? error.message : String(error);
        state.stage = 'submitError';
        render();
      });
  }

  function renderSubmitting() {
    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow center">' +
        '<div class="eyebrow">请稍候</div>' +
        '<h1>正在提交结果</h1>' +
        '<p class="lead">请保持页面打开，不要刷新或关闭。</p>' +
        '<div class="spinner" aria-hidden="true"></div>' +
        '<p class="muted small">正在保存你的作答……</p>' +
      '</div></section>';
  }

  function downloadSession(session) {
    var blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    var stamp = new Date().toISOString().replace(/[:.]/g, '-');
    anchor.href = url;
    anchor.download = 'BART_' + state.subjectId + '_' + stamp + '.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function renderSubmitError() {
    var canRetry = true;
    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow">' +
        '<div class="eyebrow">提交未完成</div>' +
        '<h1>数据还没有成功保存</h1>' +
        '<div class="callout callout-danger"><strong>错误信息：</strong>' + escapeHtml(state.submitError) + '</div>' +
        '<p class="lead">请不要关闭页面。可先重试提交；多次失败时，请把本页截图发给研究者。' +
          '也可以下载一份结果备份，稍后交给研究者。</p>' +
        '<div class="btn-row">' +
          (canRetry ? '<button class="btn btn-primary" id="retrySubmit" type="button">重试提交</button>' : '') +
          '<button class="btn btn-secondary" id="downloadBackup" type="button">下载结果备份 (JSON)</button>' +
        '</div>' +
        (isLocal ? '<p class="muted small">本地预览模式下通常不会出现网络错误。</p>' : '') +
      '</div></section>';

    var retryButton = document.getElementById('retrySubmit');
    if (retryButton) {
      retryButton.addEventListener('click', function () {
        state.stage = 'submitting';
        state.submitState = 'submitting';
        render();
        submitCurrentSession();
      });
    }
    document.getElementById('downloadBackup').addEventListener('click', function () {
      if (state.session) downloadSession(state.session);
    });
  }

  function renderDone() {
    var summary = state.session && state.session.bart ? state.session.bart.summary : {};
    var title = isLocal ? '本地预览完成' : '任务完成';
    var lead = isLocal
      ? '本地预览数据已保存在当前浏览器；它没有被上传，不能用于正式分析。'
      : '你的作答已经匿名提交。感谢你的参与！';

    screenEl.innerHTML =
      '<section class="screen-section"><div class="card card-narrow">' +
        (isLocal ? localBanner(placeholderPpq ? '本次 PPQ 题为占位文本。' : '') : '') +
        '<div class="result-hero">' +
          '<div class="success-badge" aria-hidden="true">✓</div>' +
          '<h1>' + title + '</h1>' +
          '<p class="lead">' + lead + '</p>' +
          '<div class="result-score">' + (summary.totalScore == null ? 0 : summary.totalScore) + '</div>' +
          '<div class="result-score-label">气球任务累计得分</div>' +
        '</div>' +
        '<div class="summary-grid">' +
          '<div class="summary-box"><div class="summary-box-value">' + CFG.bart.rounds + '</div><div class="summary-box-label">正式气球数</div></div>' +
          '<div class="summary-box"><div class="summary-box-value">' +
            formatNumber(summary.adjustedMeanPumps, 1) + '</div><div class="summary-box-label">调整后平均充气次数<br><span class="small">仅成功收取轮</span></div></div>' +
          '<div class="summary-box"><div class="summary-box-value">' +
            (summary.explosionCount == null ? '—' : summary.explosionCount) +
            '</div><div class="summary-box-label">爆炸气球数</div></div>' +
        '</div>' +
        '<p class="muted small center">参与编号：<span class="code-box">' + escapeHtml(state.subjectId) + '</span></p>' +
        (isLocal ? '<p class="center"><a class="download-link" id="downloadResult" href="javascript:void(0)">下载本次结果 (JSON)</a></p>' : '') +
        '<p class="muted small center">现在可以关闭页面了。</p>' +
      '</div></section>';

    var downloadLink = document.getElementById('downloadResult');
    if (downloadLink) {
      downloadLink.addEventListener('click', function () {
        if (state.session) downloadSession(state.session);
      });
    }
  }

  window.addEventListener('error', function (event) {
    // 仅用于开发时在控制台提示；不会把错误展示给被试
    if (window.console && console.error) console.error('[BART] 页面错误：', event.message);
  });

  init();
})();
