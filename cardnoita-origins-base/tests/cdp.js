/* 极简 Chrome DevTools Protocol 驱动（只用 Node 24 自带 WebSocket），仅用于本地 UI 验证。 */
'use strict';
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, res => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.setTimeout(1500, () => { req.destroy(new Error('timeout')); });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.nextId = 1; this.pending = new Map(); this.handlers = []; }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res());
      this.ws.addEventListener('error', () => rej(new Error('CDP websocket error')));
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id); this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
      } else {
        this.handlers.forEach(h => h(msg));
      }
    });
    return this;
  }
  send(method, params) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  on(fn) { this.handlers.push(fn); }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
}

async function launch(opts = {}) {
  const port = opts.port || 9333;
  const width = opts.width || 1440, height = opts.height || 900;
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardnoita-cdp-'));
  const args = [
    '--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + userDir,
    '--window-size=' + width + ',' + height, '--hide-scrollbars', '--disable-gpu',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files',
    '--force-device-scale-factor=1', 'about:blank'
  ];
  const child = spawn(opts.executable || CHROME, args, { stdio: 'ignore' });
  let targets = null;
  for (let i = 0; i < 60; i++) {
    try { targets = await getJson('http://127.0.0.1:' + port + '/json/list'); if (targets && targets.some(t => t.type === 'page')) break; } catch (e) { /* retry */ }
    await sleep(150);
  }
  if (!targets) throw new Error('Chrome 启动超时');
  const page = targets.find(t => t.type === 'page');
  const cdp = await new CDP(page.webSocketDebuggerUrl).connect();

  const errors = [];
  cdp.on(msg => {
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push('EXCEPTION: ' + (d.exception ? (d.exception.description || d.text) : d.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('CONSOLE: ' + msg.params.args.map(a => a.value || a.description || '').join(' '));
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push('LOG: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
    }
  });
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  async function evaluate(expression) {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error('evaluate failed: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text) + '\n' + expression);
    }
    return r.result.value;
  }
  async function goto(url) {
    await cdp.send('Page.navigate', { url });
    for (let i = 0; i < 100; i++) {
      try {
        const ready = await evaluate('document.readyState');
        if (ready === 'complete') {
          // 等脚本初始化
          await sleep(250);
          return;
        }
      } catch (e) { /* navigating */ }
      await sleep(100);
    }
    throw new Error('页面加载超时');
  }
  async function screenshot(file) {
    const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  }
  async function setViewport(w, h) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
  }
  async function close() {
    try { cdp.close(); } catch (e) { /* ignore */ }
    try { child.kill(); } catch (e) { /* ignore */ }
    await sleep(200);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  return { cdp, child, errors, evaluate, goto, screenshot, setViewport, close, sleep };
}

module.exports = { launch, sleep };
