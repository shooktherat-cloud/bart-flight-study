/*
 * 正式模式（Supabase 提交路径）的本地模拟测试。
 * 目的：不创建真实 Supabase 项目，就能验证前端在 backend=supabase 时的
 *       配置校验、提交流程、请求头与写入数据形状、提交后重复进入拦截。
 * 运行：node tests/formal-mock.e2e.js
 * 前提：本机装有 Edge；需要完全权限运行（仅测试用途）。
 */
'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CDP_PORT = 9337;
const MOCK_PORT = 8767;
const ROOT = path.resolve(__dirname, '..');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8'
};

function copyProject(destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const name of ['index.html', 'favicon.svg']) {
    fs.copyFileSync(path.join(ROOT, name), path.join(destination, name));
  }
  for (const directory of ['css', 'js']) {
    fs.cpSync(path.join(ROOT, directory), path.join(destination, directory), { recursive: true });
  }
}

function patchConfig(destination) {
  const file = path.join(destination, 'js', 'config.js');
  let code = fs.readFileSync(file, 'utf8');
  code = code.replace(/backend:\s*'[^']+'/, "backend: 'supabase'");
  code = code.replace(/url:\s*'[^']*'/, `url: 'http://127.0.0.1:${MOCK_PORT}'`);
  code = code.replace(/anonKey:\s*'[^']*'/, "anonKey: 'test-anon-key'");
  code = code.replace(/contact:\s*'[^']*'/, "contact: 'tester@example.com'");
  code = code.replace(/strictItems:\s*true/, 'strictItems: false');
  if (!code.includes("url: 'http://127.0.0.1:" + MOCK_PORT) || !code.includes("anonKey: 'test-anon-key'")) {
    throw new Error('配置替换失败');
  }
  fs.writeFileSync(file, code, 'utf8');
}

function startMockServer(projectDirectory, posts, trialLogs, rpcBodies) {
  return new Promise((resolve) => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, `http://127.0.0.1:${MOCK_PORT}`);

      if (request.method === 'POST' && url.pathname === '/rest/v1/rpc/bart_draw_thresholds') {
        const chunks = [];
        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let body = null;
          try {
            body = JSON.parse(raw);
          } catch (error) {
            response.writeHead(400, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ message: 'invalid json' }));
            return;
          }
          rpcBodies.push({ headers: request.headers, body });
          const rounds = Number(body.p_rounds) || 30;
          const maxPumps = Number(body.p_max_pumps) || 32;
          const rows = Array.from({ length: rounds }, (_, index) => ({
            trial_number: index + 1,
            threshold: maxPumps // 测试中使用固定高阈值，确保 3 次充气后能成功收取
          }));
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(rows));
        });
        return;
      }

      if (request.method === 'POST' && url.pathname === '/rest/v1/bart_trials') {
        const chunks = [];
        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let body = null;
          try {
            body = JSON.parse(raw);
          } catch (error) {
            response.writeHead(400, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ message: 'invalid json' }));
            return;
          }
          trialLogs.push({ headers: request.headers, body });
          response.writeHead(201, { 'Content-Type': 'application/json' });
          response.end('');
        });
        return;
      }

      if (request.method === 'POST' && url.pathname === '/rest/v1/bart_responses_v3') {
        const chunks = [];
        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let body = null;
          try {
            body = JSON.parse(raw);
          } catch (error) {
            response.writeHead(400, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ message: 'invalid json' }));
            return;
          }
          posts.push({ headers: request.headers, body });
          response.writeHead(201, { 'Content-Type': 'application/json' });
          response.end('');
        });
        return;
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { 'Content-Type': 'text/plain' });
        response.end('Method Not Allowed');
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch (error) {
        response.writeHead(400);
        response.end();
        return;
      }
      if (pathname === '/') pathname = '/index.html';
      const filePath = path.resolve(projectDirectory, '.' + pathname);
      if (!filePath.startsWith(path.resolve(projectDirectory) + path.sep)) {
        response.writeHead(403);
        response.end();
        return;
      }
      fs.readFile(filePath, (error, data) => {
        if (error) {
          response.writeHead(404, { 'Content-Type': 'text/plain' });
          response.end('Not Found');
          return;
        }
        const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
        response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        response.end(data);
      });
    });

    server.listen(MOCK_PORT, '127.0.0.1', () => resolve(server));
  });
}

async function waitForPort(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch (error) {
      /* keep polling */
    }
    await delay(250);
  }
  throw new Error('等待浏览器调试端口超时');
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', () => reject(new Error('WebSocket 连接失败')));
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
          if (message.error) pending.reject(new Error(message.error.message));
          else pending.resolve(message.result);
        } else {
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
        reject(new Error('CDP 超时：' + method));
      }, 30000);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); }
      });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
}

async function main() {
  const projectDirectory = path.join(os.tmpdir(), 'bart-formal-mock-' + Date.now());
  copyProject(projectDirectory);
  patchConfig(projectDirectory);

  const posts = [];
  const trialLogs = [];
  const rpcBodies = [];
  const server = await startMockServer(projectDirectory, posts, trialLogs, rpcBodies);
  const profileDirectory = path.join(os.tmpdir(), 'bart-formal-edge-' + Date.now());
  fs.mkdirSync(profileDirectory, { recursive: true });

  const edge = spawn(EDGE, [
    '--headless',
    '--no-sandbox',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profileDirectory}`,
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp;
  const consoleErrors = [];

  try {
    await waitForPort(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
    const targets = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((response) => response.json());
    const target = targets.find((item) => item.type === 'page');
    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    cdp.eventHandlers.push((message) => {
      if (message.method === 'Runtime.exceptionThrown') {
        consoleErrors.push('Exception: ' + message.params.exceptionDetails.text);
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        consoleErrors.push('Console: ' + message.params.args.map((arg) => arg.value || '').join(' '));
      }
    });

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true
    });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${MOCK_PORT}/?id=FORMAL-TEST-001` });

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
      while (Date.now() - start < (timeoutMs || 15000)) {
        try {
          const value = await evaluate(expression);
          if (value) return value;
        } catch (error) {
          /* keep polling */
        }
        await delay(100);
      }
      throw new Error('等待超时：' + (label || expression));
    };

    await waitFor("!!document.getElementById('consentCheck')", '正式知情同意页');
    assert.strictEqual(await evaluate("!!document.querySelector('.local-banner')"), false, '正式模式不应显示本地预览横幅');

    await evaluate(`(() => {
      document.getElementById('consentCheck').click();
      document.getElementById('consentStart').click();
    })()`);
    await waitFor("!!document.getElementById('ageInput')", '基本信息页');
    await evaluate(`(() => {
      const age = document.getElementById('ageInput');
      age.value = '22';
      document.querySelector('input[name="gender"][value="男"]').click();
      document.querySelector('input[name="flightHours"][value="0"]').click();
      document.getElementById('demographicsForm').requestSubmit();
    })()`);
    await waitFor("!!document.getElementById('scaleStart')", '量表说明页');
    await evaluate("document.getElementById('scaleStart').click()");

    for (let pageIndex = 0; pageIndex < 1; pageIndex += 1) {
      await waitFor("document.querySelectorAll('.scale-item').length > 0", '量表页');
      await evaluate(`(() => {
        document.querySelectorAll('.scale-item').forEach((item) => {
          const id = item.getAttribute('data-scale-item');
          document.querySelector('input[name="' + id + '"][value="4"]').click();
        });
        document.getElementById('scaleNext').click();
      })()`);
      await delay(180);
    }

    await waitFor("!!document.getElementById('taskStart')", '任务说明页');
    await evaluate("document.getElementById('taskStart').click()");

    const driveTrial = async () => {
      await waitFor("!!document.getElementById('pumpBtn')", '等待充气');
      for (let i = 0; i < 3; i += 1) {
        const status = await evaluate(`(() => {
          if (document.getElementById('continueBtn')) return 'feedback';
          const button = document.getElementById('pumpBtn');
          if (!button) return 'none';
          button.click();
          return 'pumped';
        })()`);
        await delay(50);
        if (status !== 'pumped') break;
      }
      await evaluate(`(() => {
        if (!document.getElementById('continueBtn')) {
          const collect = document.getElementById('collectBtn');
          if (collect && !collect.disabled) collect.click();
        }
      })()`);
      await waitFor("!!document.getElementById('continueBtn')", '等待本轮反馈');
      const label = await evaluate("document.getElementById('continueBtn').textContent");
      await evaluate("document.getElementById('continueBtn').click()");
      await delay(130);
      return label;
    };

    for (let i = 0; i < 2; i += 1) {
      await driveTrial();
      if (i === 0) await waitFor("!!document.getElementById('pumpBtn')", '下一练习轮');
    }
    await waitFor("!!document.getElementById('testStart')", '练习结束页');
    await evaluate("document.getElementById('testStart').click()");
    for (let i = 0; i < 30; i += 1) {
      const label = await driveTrial();
      if (i < 29) {
        await waitFor("!!document.getElementById('pumpBtn')", '下一正式轮');
      } else {
        assert.strictEqual(label, '提交结果');
      }
    }

    await waitFor("document.body.innerText.includes('任务完成') && document.body.innerText.includes('你的作答已经匿名提交')", '正式完成页', 20000);
    assert.strictEqual(posts.length, 1, '应恰好写入一条记录');
    for (let i = 0; i < 30 && trialLogs.length < 30; i += 1) await delay(100);
    assert.strictEqual(trialLogs.length, 30, '应写入 30 条正式轮逐轮日志');
    assert.strictEqual(rpcBodies.length, 1, '应只请求一次服务器端阈值');

    const post = posts[0];
    assert.strictEqual(post.headers['apikey'], 'test-anon-key');
    assert.strictEqual(post.headers.authorization, 'Bearer test-anon-key');
    assert(String(post.headers['content-type']).startsWith('application/json'));
    assert.strictEqual(post.body.subject_id, 'FORMAL-TEST-001');
    assert.strictEqual(post.body.age, 22);
    assert.strictEqual(post.body.gender, '男');
    assert.strictEqual(post.body.flight_hours_band, '0');
    assert.strictEqual(post.body.protocol_version, 'V2.0-20270102');
    assert.strictEqual(post.body.training_stage, undefined);
    assert.strictEqual(post.body.rtps_dss_mean, 4);
    assert.strictEqual(post.body.raw_session.bart.trials.length, 32);
    assert.strictEqual(post.body.raw_session.bart.trials.filter((trial) => trial.phase === 'test').length, 30);
    assert.strictEqual(post.body.raw_session.sessionId, post.body.session_id);
    assert.strictEqual(post.body.adjusted_mean_pumps, 3, '测试中每轮均充气 3 次后成功收取');
    assert.strictEqual(post.body.cashout_count, 30);
    assert.strictEqual(post.body.raw_session.bart.config.distribution, 'uniform');
    assert.strictEqual(post.body.raw_session.bart.config.maxPumps, 32);
    assert.strictEqual(post.body.raw_session.bart.config.thresholdSource, 'supabase_rpc');
    assert.strictEqual(rpcBodies[0].body.p_session_id, post.body.session_id);
    assert.strictEqual(rpcBodies[0].body.p_subject_id, 'FORMAL-TEST-001');
    assert.strictEqual(rpcBodies[0].body.p_max_pumps, 32);
    assert.strictEqual(rpcBodies[0].body.p_rounds, 30);
    assert(trialLogs.every((entry) => entry.body.session_id === post.body.session_id));
    assert(trialLogs.every((entry) => entry.body.trial_number >= 1 && entry.body.trial_number <= 30));
    assert(trialLogs.every((entry) => entry.body.threshold === 32));

    // 已完成后同一 id 重新打开，应允许重新开始（不限制重复测试）
    await cdp.send('Page.reload', { ignoreCache: true });
    await waitFor("!!document.getElementById('consentCheck')", '重复参与应回到知情同意页');
    assert.strictEqual(
      await evaluate("document.body.innerText.includes('本设备已经完成过本任务')"),
      false,
      '不应显示重复提交拦截页'
    );
    assert.deepStrictEqual(consoleErrors, [], '页面不应有脚本错误：' + consoleErrors.join('\n'));

    // 换一个新 id 应允许新一轮（同一个设备内）
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${MOCK_PORT}/?id=FORMAL-TEST-002` });
    await waitFor("!!document.getElementById('consentCheck')", '新编号知情同意页');

    console.log('正式模式模拟测试全部通过');
    console.log('POST 头与数据形状正确，允许重复测试');
  } finally {
    if (cdp && cdp.ws) {
      try { cdp.ws.close(); } catch (error) { /* ignore */ }
    }
    try { edge.kill(); } catch (error) { /* ignore */ }
    await new Promise((resolve) => server.close(resolve));
    await delay(400);
    try { fs.rmSync(profileDirectory, { recursive: true, force: true }); } catch (error) { /* ignore */ }
    try { fs.rmSync(projectDirectory, { recursive: true, force: true }); } catch (error) { /* ignore */ }
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
