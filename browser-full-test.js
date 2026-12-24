'use strict';

/*
 * 浏览器全流程测试：无头 Chrome + CDP，通过真实输入框把主线从 m1 打到「守夜人」结局，
 * 再用 Node 生成的临近终局存档注入 localStorage，验证「熵」「独吞」两个结局、存档恢复与音效开关。
 * 用法：node browser-full-test.js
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
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacknet-full-'));
const pageUrl = 'file:///' + path.resolve(__dirname, '_out', 'hacknet.html').replace(/\\/g, '/');
const SAVE_KEY = 'hacknet-web-save-v2';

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
    await new Promise(r => setTimeout(r, 150));
    return document.getElementById('terminal').innerText;
  })()`);
}

async function exeAndWait(cmd) {
  await runCmd(cmd);
  await sleep(3600);
}

async function waitBoot() {
  await sleep(2800);
  return evaluate(`document.getElementById('cmd').disabled`);
}

async function loadSave(saveObj) {
  await evaluate(`(() => {
    window.__hacknetSkipSave = true;
    localStorage.setItem(${JSON.stringify(SAVE_KEY)}, ${JSON.stringify(JSON.stringify(saveObj))});
    location.reload();
    return true;
  })()`);
  await sleep(500);
  return waitBoot();
}

// Node 侧同步把主线推进到 m9 完成，返回存档对象（用于快速验证另外两个结局）
function buildVaultSave() {
  const g = createGame();
  const run = (c) => g.submit(c);
  const adv = (sec) => { for (let i = 0; i < Math.round(sec / 0.1); i++) g.tick(0.1); };
  run('connect 10.0.0.1'); run('cat readme.txt'); run('disconnect');
  run('buy porthack'); run('buy sshcrack');
  run('exe porthack 10.0.0.7'); adv(3.2);
  run('connect 10.0.0.7'); run('exe sshcrack'); adv(3.2);
  run('cat secret.txt'); run('disconnect');
  run('buy ftpbounce');
  run('exe porthack 10.0.0.12'); adv(3.2);
  run('connect 10.0.0.12'); run('exe ftpbounce'); adv(3.2);
  run('rm log.txt'); run('disconnect');
  run('buy sqlinject');
  run('exe porthack 10.0.0.20'); adv(3.2);
  run('connect 10.0.0.20'); run('exe sqlinject'); adv(3.2);
  run('cat users.db'); run('disconnect');
  run('exe porthack 10.0.0.30'); adv(3.2);
  run('connect 10.0.0.30'); run('cat mail_spool.txt'); run('disconnect');
  run('exe porthack 10.1.0.1'); adv(3.2);
  run('connect 10.1.0.1 -u vpnadmin -p c0rp-vpn-2026'); run('cat vpn_keys.txt'); run('disconnect');
  run('exe porthack 10.1.0.5'); adv(3.2);
  run('connect 10.1.0.5 -u filesvc -p pr0j3ct-x'); run('cat project_x.txt'); run('disconnect');
  run('exe porthack 10.1.0.9'); adv(3.2);
  run('connect 10.1.0.9 -u dbadmin -p x-9f3k2');
  run('cat employees.db'); run('cat backup_keys.txt'); run('disconnect');
  return g.serialize();
}

let failures = 0;
function check(name, cond, detail) {
  if (cond) {
    console.log('  ✓ ' + name);
  } else {
    failures++;
    console.error('  ✗ ' + name + (detail ? ' — ' + detail : ''));
  }
}

async function endingState() {
  return evaluate(`({
    banner: document.getElementById('ending-banner').textContent,
    hidden: document.getElementById('ending-banner').classList.contains('hidden'),
    stat: document.getElementById('stat-ending').textContent,
    money: document.getElementById('stat-money').textContent
  })`);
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
    const booted = await waitBoot();
    check('启动完成', booted === false);

    // ---------- 全流程：m1 → 守夜人结局 ----------
    await runCmd('connect 10.0.0.1');
    await runCmd('cat readme.txt');
    await runCmd('disconnect');

    await runCmd('buy porthack');
    await runCmd('buy sshcrack');
    await exeAndWait('exe porthack 10.0.0.7');
    await runCmd('connect 10.0.0.7');
    await exeAndWait('exe sshcrack');
    let text = await runCmd('cat secret.txt');
    check('m2 完成并结算', text.includes('任务完成'));
    await runCmd('disconnect');

    await runCmd('buy ftpbounce');
    await exeAndWait('exe porthack 10.0.0.12');
    await runCmd('connect 10.0.0.12');
    await exeAndWait('exe ftpbounce');
    text = await runCmd('rm log.txt');
    check('m3 完成并结算', text.includes('任务完成'));
    await runCmd('disconnect');

    await runCmd('buy sqlinject');
    await exeAndWait('exe porthack 10.0.0.20');
    await runCmd('connect 10.0.0.20');
    await exeAndWait('exe sqlinject');
    text = await runCmd('cat users.db');
    check('m4 完成并结算', text.includes('任务完成'));
    await runCmd('disconnect');

    await exeAndWait('exe porthack 10.0.0.30');
    await runCmd('connect 10.0.0.30');
    text = await runCmd('cat mail_spool.txt');
    check('m5 完成并结算', text.includes('任务完成'));
    await runCmd('disconnect');

    await exeAndWait('exe porthack 10.1.0.1');
    await runCmd('connect 10.1.0.1 -u vpnadmin -p c0rp-vpn-2026');
    text = await runCmd('cat vpn_keys.txt');
    check('m6 凭据登录完成并触发挑战奖励', text.includes('任务完成') && text.includes('挑战达成'));
    await runCmd('disconnect');

    await exeAndWait('exe porthack 10.1.0.5');
    await runCmd('connect 10.1.0.5 -u filesvc -p pr0j3ct-x');
    text = await runCmd('cat project_x.txt');
    check('m7 完成并结算', text.includes('任务完成'));
    await runCmd('disconnect');

    await exeAndWait('exe porthack 10.1.0.9');
    await runCmd('connect 10.1.0.9 -u dbadmin -p x-9f3k2');
    text = await runCmd('cat employees.db');
    check('m8 完成并结算', text.includes('任务完成'));
    text = await runCmd('cat backup_keys.txt');
    check('m9 完成并解锁最终委托', text.includes('任务完成') && text.includes('熵的委托') && text.includes('守夜人的委托'));
    await runCmd('disconnect');

    await exeAndWait('exe porthack 10.2.0.9');
    await runCmd('connect 10.2.0.9 -u vault -p 7r4p-d00r');
    await runCmd('download final.txt');
    await runCmd('disconnect');
    text = await runCmd('deliver final.txt');
    check('守夜人结局达成并结算挑战奖励', text.includes('守夜人') && text.includes('$8000') && text.includes('挑战达成'));

    let ending = await endingState();
    check('守夜人结局横幅显示', ending.hidden === false && ending.banner.includes('守夜人'), JSON.stringify(ending));
    check('结局横幅显示评级', /评级 [CBAS]/.test(ending.banner), ending.banner);
    let savedEnding = await evaluate(`(() => { try { return JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).ending; } catch (e) { return 'err:' + e.message; } })()`);
    check('存档记录结局 nightwatch', savedEnding === 'nightwatch', savedEnding);

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'screenshot-ending.png'), Buffer.from(shot.data, 'base64'));
    console.log('  ✓ 结局截图已保存 screenshot-ending.png');

    // ---------- 熵结局（注入临近终局存档） ----------
    const vaultSave = buildVaultSave();
    check('Node 生成的存档含 m9 完成', vaultSave.missions.find(m => m.id === 'm9').status === 'done');
    const booted2 = await loadSave(vaultSave);
    check('存档注入后重新启动', booted2 === false);
    const termAfterLoad = await evaluate(`document.getElementById('terminal').innerText`);
    check('启动时提示已恢复进度', termAfterLoad.includes('已恢复上次进度'), termAfterLoad.slice(-200));

    await exeAndWait('exe porthack 10.2.0.9');
    await runCmd('connect 10.2.0.9 -u vault -p 7r4p-d00r');
    text = await runCmd('rm evidence.dat');
    check('熵结局达成', text.includes('熵') && text.includes('$8000'), text.slice(-200));
    ending = await endingState();
    check('熵结局横幅显示', ending.hidden === false && ending.banner.includes('熵'), JSON.stringify(ending));
    savedEnding = await evaluate(`(() => { try { return JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).ending; } catch (e) { return 'err:' + e.message; } })()`);
    check('存档记录结局 entropy', savedEnding === 'entropy', savedEnding);

    // ---------- 独吞结局（再次注入存档） ----------
    await loadSave(vaultSave);
    await exeAndWait('exe porthack 10.2.0.9');
    await runCmd('connect 10.2.0.9 -u vault -p 7r4p-d00r');
    await runCmd('download final.txt');
    await runCmd('disconnect');
    const deliverBtn = await evaluate(`(async () => {
      document.querySelector('#tabs button[data-tab="missions"]').click();
      await new Promise(r => setTimeout(r, 120));
      return !!document.querySelector('#panel-missions .deliver-btn');
    })()`);
    check('已下载 final.txt 时任务面板出现交付按钮', deliverBtn === true);
    text = await runCmd('sell final.txt');
    check('独吞结局达成', text.includes('独吞') && text.includes('$12000'), text.slice(-200));
    ending = await endingState();
    check('独吞结局横幅显示', ending.hidden === false && ending.banner.includes('独吞'), JSON.stringify(ending));
    check('三结局解锁进度显示 3/3', ending.banner.includes('已解锁结局 3/3'), ending.banner);
    savedEnding = await evaluate(`(() => { try { return JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).ending; } catch (e) { return 'err:' + e.message; } })()`);
    check('存档记录结局 sell', savedEnding === 'sell', savedEnding);

    // ---------- 结局横幅「重新开始」按钮 ----------
    await evaluate(`document.getElementById('restart-btn').click()`);
    await sleep(3200);
    const restarted = await evaluate(`({
      money: document.getElementById('stat-money').textContent,
      hidden: document.getElementById('ending-banner').classList.contains('hidden'),
      disabled: document.getElementById('cmd').disabled
    })`);
    check('结局横幅重新开始按钮可用', restarted.money === '$0' && restarted.hidden === true && restarted.disabled === false, JSON.stringify(restarted));

    // ---------- 音效开关 ----------
    const soundBefore = await evaluate(`document.getElementById('sound-toggle').textContent`);
    await evaluate(`document.getElementById('sound-toggle').click()`);
    const soundAfter = await evaluate(`document.getElementById('sound-toggle').textContent`);
    check('音效开关可切换', soundBefore !== soundAfter, soundBefore + ' -> ' + soundAfter);
  } catch (e) {
    failures++;
    console.error('测试异常：' + e.message);
  } finally {
    try { if (ws) ws.close(); } catch {}
    try { proc.kill(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  }
  if (failures) process.exit(1);
})();
