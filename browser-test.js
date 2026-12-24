'use strict';

/*
 * 浏览器冒烟测试：无头 Chrome + CDP，验证单文件成品能加载、启动完成、
 * 终端输入真实生效、任务到账、商店购买、侧栏页签切换、自动存档，并截图。
 * 用法：node browser-test.js
 */

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createGame } = require('./engine.js');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);

const chrome = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if (!chrome) {
  console.error('未找到 Chrome/Edge，设置 CHROME_PATH 后重试。');
  process.exit(2);
}

const port = 9300 + Math.floor(Math.random() * 500);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacknet-cdp-'));
const pageUrl = 'file:///' + path.resolve(__dirname, '_out', 'hacknet.html').replace(/\\/g, '/');

const proc = spawn(chrome, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--no-first-run',
  '--no-default-browser-check',
  '--remote-debugging-port=' + port,
  '--user-data-dir=' + userDir,
  '--window-size=1400,900',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('CDP 端口未就绪');
}

let ws;
let msgId = 0;
const pending = new Map();

function send(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, (msg) => msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('Eval 异常：' + JSON.stringify(r.exceptionDetails));
  return r.result.value;
}

async function runCmd(cmd) {
  return evaluate(`(async () => {
    const input = document.getElementById('cmd');
    input.focus();
    input.value = ${JSON.stringify(cmd)};
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise(r => setTimeout(r, 120));
    return document.getElementById('terminal').innerText;
  })()`);
}

function check(name, cond, detail) {
  if (cond) {
    console.log('  ✓ ' + name);
  } else {
    console.error('  ✗ ' + name + (detail ? ' — ' + detail : ''));
    process.exitCode = 1;
  }
}

(async () => {
  try {
    ws = new WebSocket(await getWsUrl());
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('WebSocket 连接失败'));
    });
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    };

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url: pageUrl });
    await sleep(2800);

    const booted = await evaluate(`({
      disabled: document.getElementById('cmd').disabled,
      lines: document.querySelectorAll('#terminal .line').length,
      title: document.title,
      icon: !!document.querySelector('link[rel="icon"]')
    })`);
    check('页面加载并完成启动', booted.disabled === false && booted.lines >= 9 && booted.icon, JSON.stringify(booted));

    let text = await runCmd('scan');
    check('scan 输出节点列表', text.includes('10.0.0.30') && text.includes('已知节点 6 个'));

    text = await runCmd('connect 10.0.0.1');
    check('connect 生效', text.includes('已连接'));

    text = await runCmd('cat readme.txt');
    check('cat 输出文件内容并完成任务', text.includes('欢迎来到 HackNet') && text.includes('任务完成'));

    const money = await evaluate(`document.getElementById('stat-money').textContent`);
    check('余额到账 $800', money === '$800', money);

    text = await runCmd('disconnect');
    check('disconnect 生效', text.includes('已断开'));

    const bought = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="shop"]').click();
      await new Promise(r => setTimeout(r, 100));
      const btn = document.querySelector('.buy-btn[data-id="porthack"]');
      if (!btn) return { ok: false, reason: 'no button' };
      btn.click();
      await new Promise(r => setTimeout(r, 150));
      return {
        ok: true,
        label: document.querySelector('.buy-btn[data-id="porthack"]').textContent,
        money: document.getElementById('stat-money').textContent
      };
    })()`);
    check('商店按钮购买 PortHack（声望折扣价 $294）', bought.ok && bought.label === '已拥有' && bought.money === '$506', JSON.stringify(bought));

    const panels = await evaluate(`(async () => {
      const out = {};
      for (const tab of ['missions', 'network', 'files', 'help', 'mail']) {
        document.querySelector('#tabs button[data-tab="' + tab + '"]').click();
        await new Promise(r => setTimeout(r, 80));
        const p = document.getElementById('panel-' + tab);
        out[tab] = p ? p.innerText.length : -1;
      }
      return out;
    })()`);
    check('六个侧栏页签可切换且有内容', Object.values(panels).every(v => v > 0), JSON.stringify(panels));

    const mailClick = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="mail"]').click();
      await new Promise(r => setTimeout(r, 80));
      const before = document.getElementById('badge-mail').textContent;
      const item = document.querySelector('#panel-mail .mail-item.unread');
      if (!item) return { ok: false, reason: 'no unread mail item', before };
      item.click();
      await new Promise(r => setTimeout(r, 80));
      const after = document.getElementById('badge-mail').textContent;
      const bodyShown = !!document.querySelector('#panel-mail .mail-body-text');
      const other = document.querySelector('#panel-mail .mail-item');
      other.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const title = document.querySelector('#panel-mail .mail-body-title');
      const keyOk = !!title && title.textContent === other.querySelector('.mail-subject').textContent;
      const n = Number(before || 0);
      const expect = n - 1 > 0 ? String(n - 1) : '';
      return { ok: after === expect && bodyShown && keyOk, before, after, expect, bodyShown, keyOk };
    })()`);
    check('点击邮件条目后未读角标即时同步并显示正文', mailClick.ok, JSON.stringify(mailClick));

    const mailUi = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="mail"]').click();
      await new Promise(r => setTimeout(r, 80));
      const btn = document.querySelector('#panel-mail .read-all-btn');
      if (!btn) return { ok: false, reason: 'no read-all button' };
      btn.click();
      await new Promise(r => setTimeout(r, 120));
      return { ok: true, badge: document.getElementById('badge-mail').textContent };
    })()`);
    check('邮件面板全部已读按钮', mailUi.ok && mailUi.badge === '', JSON.stringify(mailUi));

    const focusOk = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="mail"]').click();
      await new Promise(r => setTimeout(r, 80));
      return document.activeElement === document.getElementById('cmd');
    })()`);
    check('切换页签后输入框保持焦点', focusOk === true);
    const ctrlCFocus = await evaluate(`(() => {
      const inp = document.getElementById('cmd');
      inp.focus();
      inp.value = 'exe porthack 10.0.0.7';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
      const cleared = inp.value === '';
      return cleared;
    })()`);
    check('Ctrl+C 取消当前输入行', ctrlCFocus === true);
    const ariaOk = await evaluate(`(() => {
      document.querySelector('#tabs button[data-tab="shop"]').click();
      const shop = document.querySelector('#tabs button[data-tab="shop"]').getAttribute('aria-selected');
      const mail = document.querySelector('#tabs button[data-tab="mail"]').getAttribute('aria-selected');
      document.querySelector('#tabs button[data-tab="mail"]').click();
      return shop === 'true' && mail === 'false';
    })()`);
    check('页签 aria-selected 随切换更新', ariaOk === true);
    const altTabOk = await evaluate(`(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '4', altKey: true, bubbles: true }));
      const net = document.querySelector('#tabs button[data-tab="network"]').classList.contains('active');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', altKey: true, bubbles: true }));
      const mail = document.querySelector('#tabs button[data-tab="mail"]').classList.contains('active');
      return net && mail;
    })()`);
    check('Alt+数字切换页签', altTabOk === true);

    text = await runCmd('stats');
    check('stats 输出统计', text.includes('累计收入') && text.includes('$800'), text.slice(-200));

    const netUi = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="network"]').click();
      await new Promise(r => setTimeout(r, 80));
      const scanBtn = document.querySelector('#panel-network .scan-btn');
      if (!scanBtn) return { ok: false, reason: 'no scan button' };
      scanBtn.click();
      await new Promise(r => setTimeout(r, 150));
      const probeBtn = document.querySelector('#panel-network .probe-btn');
      if (!probeBtn) return { ok: true, term: document.getElementById('terminal').innerText.includes('正在扫描'), probe: false };
      probeBtn.click();
      await new Promise(r => setTimeout(r, 150));
      const term = document.getElementById('terminal').innerText;
      return { ok: true, term: term.includes('正在扫描'), probe: term.includes('安全等级') };
    })()`);
    check('网络面板扫描/探测按钮可用', netUi.ok && netUi.term && netUi.probe, JSON.stringify(netUi));

    await runCmd('connect 10.0.0.1');
    const connBadge = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="network"]').click();
      await new Promise(r => setTimeout(r, 80));
      const cur = document.querySelector('#panel-network .node-item.current');
      const badge = cur && cur.querySelector('.badge.active');
      return { ip: cur && cur.querySelector('.node-ip').textContent, badge: badge && badge.textContent };
    })()`);
    check('网络面板高亮当前已连接节点', connBadge.ip === '10.0.0.1' && connBadge.badge === '已连接', JSON.stringify(connBadge));
    const titleTrace = await evaluate('document.title');
    check('被追踪时标签标题显示剩余秒数', titleTrace.includes('TRACE') && titleTrace.includes('s'), titleTrace);
    await runCmd('disconnect');
    const titleSafe = await evaluate('document.title');
    check('断开连接后标签标题恢复正常', titleSafe.includes('HACKNET'), titleSafe);
    await runCmd('exe porthack 10.0.0.12');
    const runningUi = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="network"]').click();
      await new Promise(r => setTimeout(r, 80));
      return document.getElementById('panel-network').innerText.includes('运行中');
    })()`);
    check('网络面板显示节点上正在运行的程序', runningUi === true);
    const killTab = await evaluate(`(() => {
      const inp = document.getElementById('cmd');
      inp.value = 'kill a';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      const v = inp.value;
      inp.value = '';
      return v;
    })()`);
    check('kill 参数支持 Tab 补全', killTab === 'kill all', killTab);
    text = await runCmd('kill all');
    const afterKill = await evaluate(`({ ram: window.__hacknetGame.getStatus().ramUsed, n: window.__hacknetGame.getStatus().running.length })`);
    check('终端 kill all 释放 RAM 并清空进程', afterKill.ram === 0 && afterKill.n === 0 && text.includes('已全部释放'), JSON.stringify({ text: text.slice(-80), afterKill }));
    await runCmd('exe porthack 10.0.0.12');
    const btnKill = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="network"]').click();
      await new Promise(r => setTimeout(r, 80));
      const btn = document.querySelector('#panel-network .kill-run-btn');
      if (!btn) return { ok: false, reason: 'no kill button' };
      btn.click();
      await new Promise(r => setTimeout(r, 80));
      return { ok: window.__hacknetGame.getStatus().running.length === 0, ram: window.__hacknetGame.getStatus().ramUsed };
    })()`);
    check('网络面板终止按钮可结束进程', btnKill.ok && btnKill.ram === 0, JSON.stringify(btnKill));
    const credUi = await evaluate(`(async () => {
      window.__hacknetGame.state.clues.push({ ip: '10.0.0.1', user: 'root', pass: 'toor' });
      document.querySelector('#tabs button[data-tab="network"]').click();
      const btn = document.querySelector('#panel-network .connect-btn[data-ip="10.0.0.1"]');
      if (!btn) return { ok: false, reason: 'no connect btn' };
      const label = btn.textContent;
      const meta = document.querySelector('#panel-network .node-item').innerText;
      btn.click();
      await new Promise(r => setTimeout(r, 120));
      const term = document.getElementById('terminal').innerText;
      window.__hacknetGame.state.clues = window.__hacknetGame.state.clues.filter(c => c.ip !== '10.0.0.1');
      return { ok: true, label, meta, fail: term.includes('认证失败') };
    })()`);
    check('有已知凭据时连接按钮变为凭据连接', credUi.ok && credUi.label.includes('凭据') && credUi.meta.includes('已知凭据') && credUi.fail, JSON.stringify(credUi));

    await runCmd('connect 10.0.0.1');
    await runCmd('download readme.txt');
    await runCmd('disconnect');
    const fileUi = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="files"]').click();
      await new Promise(r => setTimeout(r, 80));
      const btn = document.querySelector('#panel-files .del-file-btn');
      if (!btn) return { ok: false, reason: 'no delete button' };
      btn.click();
      await new Promise(r => setTimeout(r, 150));
      const panel = document.getElementById('panel-files').innerText;
      return { ok: true, empty: panel.includes('本地还没有下载的文件'), clues: panel.includes('已知凭据') };
    })()`);
    check('文件面板删除本地文件', fileUi.ok && fileUi.empty && fileUi.clues, JSON.stringify(fileUi));
    const clueFill = await evaluate(`(async () => {
      window.__hacknetGame.state.clues.push({ ip: '10.0.0.7', user: 'u', pass: 'p' });
      document.querySelector('#tabs button[data-tab="files"]').click();
      const item = document.querySelector('#panel-files .clue-item');
      if (!item) return { ok: false, reason: 'no clue item' };
      item.click();
      const val = document.getElementById('cmd').value;
      document.getElementById('cmd').value = '';
      item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const keyVal = document.getElementById('cmd').value;
      window.__hacknetGame.state.clues = [];
      document.getElementById('cmd').value = '';
      return { ok: true, val, keyVal };
    })()`);
    check('点击凭据条目填入连接命令', clueFill.ok && clueFill.val === 'connect 10.0.0.7 -u u -p p' && clueFill.keyVal === 'connect 10.0.0.7 -u u -p p', JSON.stringify(clueFill));

    const soundBtn = await evaluate(`!!document.getElementById('sound-toggle')`);
    check('音效开关按钮存在', soundBtn === true);
    await runCmd('sound');
    const soundOff = await evaluate(`document.getElementById('sound-toggle').textContent`);
    check('sound 命令切换音效', soundOff === '🔇', soundOff);
    await runCmd('sound');
    const soundOn = await evaluate(`document.getElementById('sound-toggle').textContent`);
    check('再次 sound 命令恢复音效', soundOn === '🔊', soundOn);

    const saved = await evaluate(`(() => { try { return localStorage.getItem('hacknet-web-save-v2') ? 'yes' : 'no'; } catch (e) { return 'err:' + e.message; } })()`);
    check('自动存档写入 localStorage', saved === 'yes', saved);

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'screenshot.png'), Buffer.from(shot.data, 'base64'));
    console.log('  ✓ 截图已保存 screenshot.png');

    await evaluate(`(() => {
      const input = document.getElementById('cmd');
      input.value = 'reset confirm';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return true;
    })()`);
    await sleep(3200);
    const reset = await evaluate(`({ money: document.getElementById('stat-money').textContent, disabled: document.getElementById('cmd').disabled })`);
    check('reset confirm 清档并重新开始', reset.money === '$0' && reset.disabled === false, JSON.stringify(reset));

    // 悬赏面板：注入带悬赏的存档，点击接受按钮
    const g = createGame();
    g.submit('connect 10.0.0.1');
    g.submit('cat readme.txt');
    g.submit('disconnect');
    for (let i = 0; i < 310; i++) g.tick(0.1);
    const offerSave = g.serialize();
    const offerId = offerSave.offers[0].id;
    await evaluate(`(() => {
      window.__hacknetSkipSave = true;
      localStorage.setItem('hacknet-web-save-v2', ${JSON.stringify(JSON.stringify(offerSave))});
      location.reload();
      return true;
    })()`);
    await sleep(3200);
    const offerUi = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="missions"]').click();
      await new Promise(r => setTimeout(r, 100));
      const hintEl = document.querySelector('.offer-hint');
      const hint = hintEl ? hintEl.textContent : '';
      const hintBtn = document.querySelector('#panel-missions .hint-btn');
      if (hintBtn) hintBtn.click();
      await new Promise(r => setTimeout(r, 80));
      const hintText = document.getElementById('terminal').innerText.includes('主线提示');
      const btn = document.querySelector('.accept-btn[data-id="${offerId}"]');
      if (!btn) return { ok: false, reason: 'no accept button', hint, hintText };
      btn.click();
      await new Promise(r => setTimeout(r, 150));
      const panel = document.getElementById('panel-missions').innerText;
      return { ok: true, accepted: panel.includes('${offerId}'), hint, hintText };
    })()`);
    check('任务面板接受悬赏按钮', offerUi.ok && offerUi.accepted, JSON.stringify(offerUi));
    check('悬赏卡片显示缺少程序的提示', offerUi.hint.includes('PortHack'), offerUi.hint);
    check('任务面板提示按钮输出主线提示', offerUi.hintText === true, JSON.stringify(offerUi));

    const netGroups = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="network"]').click();
      await new Promise(r => setTimeout(r, 100));
      return document.getElementById('panel-network').innerText;
    })()`);
    check('网络面板按网段分组', netGroups.includes('10.0.0.0/24'), netGroups.slice(0, 200));

    text = await runCmd('export');
    check('export 命令可用', text.includes('已导出存档'), text.slice(-120));

    // export 下载 JSON 文件 + import 恢复存档
    const dlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacknet-dl-'));
    try {
      await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir, eventsEnabled: true });
    } catch (e) {
      await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir });
    }
    await runCmd('export');
    await sleep(900);
    const dlFiles = fs.readdirSync(dlDir).filter(f => f.endsWith('.json'));
    let dlOk = false;
    if (dlFiles.length === 1) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(dlDir, dlFiles[0]), 'utf8'));
        dlOk = Array.isArray(data.nodes) && data.nodes.length >= 10 && Array.isArray(data.missions);
      } catch (e) { dlOk = false; }
    }
    check('export 下载存档 JSON 文件', dlFiles.length === 1 && dlOk, JSON.stringify(dlFiles));

    await runCmd('buy porthack');
    const beforeImport = await evaluate(`document.getElementById('stat-money').textContent`);
    check('购买后余额变化', beforeImport === '$506', beforeImport);
    const doc = await send('DOM.getDocument', { depth: 1 });
    const fileNode = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#import-file' });
    await send('DOM.setFileInputFiles', { nodeId: fileNode.nodeId, files: [path.join(dlDir, dlFiles[0])] });
    await sleep(3200);
    const afterImport = await evaluate(`({ money: document.getElementById('stat-money').textContent, disabled: document.getElementById('cmd').disabled, term: document.getElementById('terminal').innerText.includes('已恢复上次进度') })`);
    check('import 恢复存档', afterImport.money === '$800' && afterImport.disabled === false && afterImport.term, JSON.stringify(afterImport));
    const histUp = await evaluate(`(() => {
      const inp = document.getElementById('cmd');
      inp.focus();
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      return inp.value;
    })()`);
    check('刷新后命令历史仍可用', typeof histUp === 'string' && histUp.length > 0, histUp);
    try { fs.rmSync(dlDir, { recursive: true, force: true }); } catch (e) {}

    await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(300);
    const mobile = await evaluate(`({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      inputVisible: document.getElementById('cmd').getBoundingClientRect().width > 50
    })`);
    check('窄屏无横向溢出', mobile.scrollWidth <= mobile.innerWidth + 1 && mobile.inputVisible, JSON.stringify(mobile));
    await send('Emulation.clearDeviceMetricsOverride');

    await evaluate(`(() => {
      window.__hacknetSkipSave = true;
      localStorage.setItem('hacknet-web-save-v2', '{bad json');
      location.reload();
      return true;
    })()`);
    await sleep(2800);
    const corrupt = await evaluate(`document.getElementById('terminal').innerText.includes('存档读取失败')`);
    check('损坏存档会提示并开始新游戏', corrupt === true);

    // 模块版 index.html（外部 CSS/JS）也要能加载运行
    const devUrl = 'file:///' + path.resolve(__dirname, 'index.html').replace(/\\/g, '/');
    await send('Page.navigate', { url: devUrl });
    await sleep(2800);
    const devBoot = await evaluate(`document.getElementById('cmd').disabled`);
    text = await runCmd('scan');
    check('模块版 index.html 可加载并运行', devBoot === false && text.includes('10.0.0.30'), text.slice(-120));
    const a11y = await evaluate(`(() => {
      const t = document.getElementById('terminal');
      const inp = document.getElementById('cmd');
      return { log: t.getAttribute('role') === 'log' && t.getAttribute('aria-live') === 'polite', input: !!inp.getAttribute('aria-label') };
    })()`);
    check('终端区域无障碍属性', a11y.log && a11y.input, JSON.stringify(a11y));

    // 任务面板截图（含挑战奖励、悬赏与可选任务）
    await send('Page.navigate', { url: pageUrl });
    await sleep(1200);
    await evaluate(`(() => {
      window.__hacknetSkipSave = true;
      localStorage.setItem('hacknet-web-save-v2', ${JSON.stringify(JSON.stringify(offerSave))});
      location.reload();
      return true;
    })()`);
    await sleep(3200);
    await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="missions"]').click();
      await new Promise(r => setTimeout(r, 200));
      return true;
    })()`);
    const shot2 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'screenshot-missions.png'), Buffer.from(shot2.data, 'base64'));
    console.log('  ✓ 任务面板截图已保存 screenshot-missions.png');
  } catch (e) {
    console.error('测试异常：' + e.message);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch {}
    try { proc.kill(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  }
})();
