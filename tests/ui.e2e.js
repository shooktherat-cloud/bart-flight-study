/*
 * 完整流程冒烟测试：用本机 Edge（无头模式）驱动页面。
 * 前提：先在 http://127.0.0.1:8765 提供项目目录（python -m http.server 8765）。
 * 运行：node tests/ui.e2e.js
 * 说明：测试默认的 local 预览模式，PPQ 使用占位题项。
 */
'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE_URL = process.env.BART_TEST_URL || 'http://127.0.0.1:8765/';
const PORT = 9336;
const screenshotDir = path.join(__dirname, 'screenshots');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForPort(url, timeoutMs) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(`等待 ${url} 超时：${lastError ? lastError.message : 'unknown'}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.eventHandlers = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (event) => reject(new Error('WebSocket 连接失败')));
      this.ws.addEventListener('message', (event) => {
        let message;
        try {
          message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
        } catch (error) {
          return;
        }
        if (message.id) {
          const pending = this.pending.get(message.id);
          if (!pending) return;
          this.pending.delete(message.id);
          if (message.error) {
            pending.reject(new Error(`${message.error.message} (${message.error.code})`));
          } else {
            pending.resolve(message.result);
          }
        } else {
          this.events.push(message);
          this.eventHandlers.forEach((handler) => handler(message));
        }
      });
    });
  }

  send(method, params) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 调用超时：${method}`));
      }, 30000);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); }
      });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }

  onEvent(handler) {
    this.eventHandlers.push(handler);
  }
}

async function main() {
  fs.mkdirSync(screenshotDir, { recursive: true });

  const server = await fetch(BASE_URL).then((response) => {
    if (!response.ok) throw new Error('本地服务器返回 ' + response.status);
    return response.text();
  });
  assert(server.includes('心理资本与一般风险承担行为研究'), '本地服务器没有返回实验首页');

  const profileDir = path.join(os.tmpdir(), 'bart-edge-e2e-' + Date.now());
  fs.mkdirSync(profileDir, { recursive: true });

  const edge = spawn(EDGE, [
    '--headless',
    '--no-sandbox',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profileDir}`,
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp;
  const consoleErrors = [];

  try {
    await waitForPort(`http://127.0.0.1:${PORT}/json/version`, 20000);
    const targets = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((response) => response.json());
    const target = targets.find((item) => item.type === 'page');
    if (!target) throw new Error('没有找到可用的浏览器页面');

    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');

    cdp.onEvent((message) => {
      if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        consoleErrors.push('Exception: ' + (details.exception ? details.exception.description : details.text));
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        consoleErrors.push('Console: ' + message.params.args.map((arg) => arg.value || arg.description || '').join(' '));
      }
      if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
        consoleErrors.push('Log: ' + message.params.entry.text);
      }
    });

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true
    });
    await cdp.send('Page.navigate', { url: BASE_URL });

    const evaluate = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true
      });
      if (result.exceptionDetails) {
        throw new Error('页面脚本异常：' + (result.exceptionDetails.exception
          ? result.exceptionDetails.exception.description
          : result.exceptionDetails.text));
      }
      return result.result.value;
    };

    const waitFor = async (expression, label, timeoutMs) => {
      const start = Date.now();
      const limit = timeoutMs || 15000;
      while (Date.now() - start < limit) {
        try {
          const value = await evaluate(expression);
          if (value) return value;
        } catch (error) {
          /* keep polling */
        }
        await delay(100);
      }
      throw new Error(`等待超时：${label || expression}`);
    };

    const screenshot = async (name) => {
      await delay(450);
      const result = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const file = path.join(screenshotDir, name + '.png');
      fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
      return file;
    };

    await waitFor("document.readyState === 'complete' && !!document.getElementById('consentCheck')", '知情同意页');
    await screenshot('01-consent');

    // 知情同意
    const consentResult = await evaluate(`(() => {
      const checkbox = document.getElementById('consentCheck');
      const button = document.getElementById('consentStart');
      checkbox.click();
      if (button.disabled) return { ok: false, reason: 'start button disabled' };
      button.click();
      return { ok: true };
    })()`);
    assert.deepStrictEqual(consentResult, { ok: true });

    // 基本信息
    await waitFor("!!document.getElementById('ageInput')", '基本信息页');
    await evaluate(`(() => {
      const age = document.getElementById('ageInput');
      age.value = '21';
      age.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('genderSelect').value = '女';
      document.getElementById('flightHoursInput').value = '75';
      document.getElementById('soloHoursInput').value = '10';
      document.getElementById('trainingStageSelect').value = '私照训练阶段';
      document.getElementById('simulatorExperienceSelect').value = '有';
      document.getElementById('demographicsForm').requestSubmit();
    })()`);
    await waitFor("!!document.getElementById('ppqStart')", '量表说明页');

    // PPQ 共 5 页（6+6+6+6+2 题）
    await evaluate("document.getElementById('ppqStart').click()");
    for (let pageIndex = 0; pageIndex < 5; pageIndex += 1) {
      await waitFor("document.querySelectorAll('.ppq-item').length > 0", '量表题页 ' + (pageIndex + 1));
      if (pageIndex === 0) await screenshot('02-ppq');
      const result = await evaluate(`(() => {
        document.querySelectorAll('.ppq-item').forEach((item) => {
          const id = item.getAttribute('data-ppq-item');
          const radio = document.querySelector('input[name="' + id + '"][value="4"]');
          if (radio) radio.click();
        });
        const next = document.getElementById('ppqNext');
        if (!next) return 'no-next';
        const label = next.textContent;
        next.click();
        return label;
      })()`);
      assert(result, '量表下一页按钮存在');
      await delay(200);
    }

    await waitFor("!!document.getElementById('taskStart')", '气球任务说明页');
    await evaluate("document.getElementById('taskStart').click()");
    await waitFor("!!document.getElementById('pumpBtn')", '练习第一轮');
    await screenshot('03-task-active');

    const driveTrial = async (pumpCount) => {
      await waitFor("!!document.getElementById('pumpBtn')", '等待充气按钮');
      for (let i = 0; i < pumpCount; i += 1) {
        const status = await evaluate(`(() => {
          if (document.getElementById('continueBtn')) return 'feedback';
          const button = document.getElementById('pumpBtn');
          if (!button) return 'no-pump';
          button.click();
          return 'pumped';
        })()`);
        await delay(70);
        if (status !== 'pumped') break;
      }
      await evaluate(`(() => {
        if (document.getElementById('continueBtn')) return 'feedback';
        const collect = document.getElementById('collectBtn');
        if (collect && !collect.disabled) collect.click();
      })()`);
      await waitFor("!!document.getElementById('continueBtn')", '等待本轮反馈');
      return evaluate("document.getElementById('continueBtn').textContent");
    };

    // 2 个练习气球
    for (let practiceIndex = 0; practiceIndex < 2; practiceIndex += 1) {
      const label = await driveTrial(3);
      if (practiceIndex === 1) assert.strictEqual(label, '完成练习');
      await evaluate("document.getElementById('continueBtn').click()");
      await delay(150);
      if (practiceIndex === 0) {
        await waitFor("!!document.getElementById('pumpBtn')", '练习第二轮');
      }
    }

    await waitFor("!!document.getElementById('testStart')", '练习结束页');
    await evaluate("document.getElementById('testStart').click()");
    await waitFor("!!document.getElementById('pumpBtn')", '正式第一轮');
    await delay(150);
    await screenshot('04-task-test');

    // 30 个正式气球
    for (let testIndex = 0; testIndex < 30; testIndex += 1) {
      const label = await driveTrial(3);
      if (testIndex < 29) {
        await evaluate("document.getElementById('continueBtn').click()");
        await delay(150);
      } else {
        assert.strictEqual(label, '提交结果');
        await evaluate("document.getElementById('continueBtn').click()");
      }
    }

    await waitFor("!!document.getElementById('downloadResult')", '完成页', 20000);
    await screenshot('05-done');

    const stored = await evaluate(`(() => {
      const sessions = JSON.parse(localStorage.getItem('bart_local_sessions_v1') || '[]');
      const done = localStorage.getItem('bart_completed_v1');
      return { sessions, done: done ? JSON.parse(done) : null };
    })()`);

    assert.strictEqual(stored.sessions.length, 1, '应保存 1 份本地预览结果');
    const session = stored.sessions[0];
    const testTrials = session.bart.trials.filter((trial) => trial.phase === 'test');
    const practiceTrials = session.bart.trials.filter((trial) => trial.phase === 'practice');
    assert.strictEqual(session.demographics.age, 21);
    assert.strictEqual(session.demographics.gender, '女');
    assert.strictEqual(session.demographics.flightHours, 75);
    assert.strictEqual(session.demographics.soloHours, 10);
    assert.strictEqual(session.demographics.trainingStage, '私照训练阶段');
    assert.strictEqual(session.demographics.simulatorExperience, '有');
    assert.strictEqual(session.schemaVersion, 2);
    assert.strictEqual(session.protocolVersion, 'V1.0-20261227');
    assert.strictEqual(session.dataQuality.thresholdSource, 'client_uniform_local');
    assert.strictEqual(session.bart.trials.length, 32);
    assert.strictEqual(testTrials.length, 30);
    assert.strictEqual(practiceTrials.length, 2);
    assert.strictEqual(session.ppq.total, 104);
    assert.strictEqual(session.missingRequiredAtSubmit, undefined);
    assert.strictEqual(session.bart.summary.trialCount, 30);
    assert.strictEqual(session.dataQuality.ppqPlaceholderItems, false);
    assert(session.sessionId && session.subjectId, '应有 sessionId 与 subjectId');
    assert(session.startedAt && session.finishedAt, '应有开始与结束时间');

    let trialTotal = 0;
    testTrials.forEach((trial, index) => {
      assert.strictEqual(trial.round, index + 1);
      assert(trial.threshold >= 1 && trial.threshold <= 128, '阈值越界');
      assert(Number.isInteger(trial.pumps) && trial.pumps >= 1, '至少充气一次');
      assert(trial.exploded || trial.collected, '每轮应以爆炸或收下结束');
      if (trial.exploded) {
        assert.strictEqual(trial.pumps, trial.threshold);
        assert.strictEqual(trial.roundScore, 0);
        assert.strictEqual(trial.successfulPumps, trial.pumps - 1);
        assert.strictEqual(trial.explosionAttempts, 1);
        assert.strictEqual(trial.cashedOut, false);
      } else {
        assert.strictEqual(trial.pumps < trial.threshold, true);
        assert.strictEqual(trial.roundScore, trial.pumps);
        assert.strictEqual(trial.countedInTotal, true);
        assert.strictEqual(trial.successfulPumps, trial.pumps);
        assert.strictEqual(trial.explosionAttempts, 0);
        assert.strictEqual(trial.cashedOut, true);
        assert.strictEqual(trial.earnedPoints, trial.roundScore);
      }
      assert.strictEqual(trial.endedAt != null, true);
      trialTotal += trial.roundScore;
      assert(trial.pumpTimesMs.every((value) => value >= 0), '反应时不应为负');
    });
    assert.strictEqual(session.bart.summary.totalScore, trialTotal, '总分与逐轮得分一致');
    assert.strictEqual(session.bart.summary.explosionCount, testTrials.filter((trial) => trial.exploded).length);
    const cashoutTrials = testTrials.filter((trial) => trial.cashedOut);
    assert.strictEqual(session.bart.summary.cashoutCount, cashoutTrials.length);
    assert.strictEqual(
      session.bart.summary.adjustedMeanPumps,
      cashoutTrials.length
        ? Math.round((cashoutTrials.reduce((total, trial) => total + trial.pumps, 0) / cashoutTrials.length + Number.EPSILON) * 10000) / 10000
        : null
    );

    const doneText = await evaluate("document.body.innerText");
    assert(doneText.includes('本地预览完成'), '应显示完成页');
    assert(doneText.includes('参与编号'), '完成页应显示参与编号');

    assert.deepStrictEqual(consoleErrors, [], '页面不应有脚本错误：' + consoleErrors.join('\n'));

    console.log('E2E 全部通过');
    console.log(`被试编号：${session.subjectId}`);
    console.log(`正式气球：${testTrials.length}，爆炸：${session.bart.summary.explosionCount}，总分：${session.bart.summary.totalScore}`);
    console.log(`PPQ 总分：${session.ppq.total}`);
    console.log('截图目录：' + screenshotDir);
  } finally {
    if (cdp && cdp.ws) {
      try { cdp.ws.close(); } catch (error) { /* ignore */ }
    }
    try { edge.kill(); } catch (error) { /* ignore */ }
    await delay(500);
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (error) { /* ignore */ }
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
