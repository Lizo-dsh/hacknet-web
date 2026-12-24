'use strict';

/*
 * 随机命令压力测试：多个种子 × 大量随机命令，验证状态不变量不被破坏。
 * 用法：node fuzz.js [seeds=20] [steps=2000]
 */

const { createGame, PROGRAMS } = require('./engine.js');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COMMANDS = [
  'scan', 'help', 'ls', 'ls ~', 'exes', 'ps', 'bounces', 'shop', 'missions', 'jobs', 'mail',
  'stats', 'challenges', 'hint', 'save', 'whoami', 'pwd', 'date', 'sudo', 'cls', 'clear',
  'connect 10.0.0.1', 'connect 10.0.0.7', 'connect 10.0.0.12', 'connect 10.0.0.20',
  'connect 10.0.0.30', 'connect 10.0.0.99', 'connect 10.1.0.1', 'connect 10.1.0.5',
  'connect 10.1.0.9', 'connect 10.2.0.1', 'connect 10.2.0.9',
  'connect 10.2.0.9 -u vault -p 7r4p-d00r', 'connect vault',
  'disconnect', 'cat readme.txt', 'cat secret.txt', 'cat users.db', 'cat log.txt',
  'cat ~final.txt', 'download final.txt', 'download readme.txt', 'rm log.txt', 'rm ~readme.txt',
  'exe porthack 10.0.0.7', 'exe porthack 10.0.0.12', 'exe porthack 10.0.0.20',
  'exe porthack 10.0.0.30', 'exe porthack 10.1.0.1', 'exe porthack 10.1.0.5',
  'exe porthack 10.1.0.9', 'exe porthack 10.2.0.1', 'exe porthack 10.2.0.9',
  'exe sshcrack', 'exe ftpbounce', 'exe sqlinject', 'exe tracekill', 'exe logwipe',
  'bounce 10.0.0.1', 'bounce clear', 'buy porthack', 'buy sshcrack', 'buy ftpbounce',
  'buy sqlinject', 'buy tracekill', 'buy logwipe', 'buy cpu1', 'buy cpu2', 'buy cpu3',
  'buy ram4', 'buy ram8', 'accept s1', 'decline s1', 'deliver final.txt', 'sell final.txt',
  'reset', 'export', 'import', 'sound', 'probe home-router', 'probe 10.0.0.7', 'ping 10.0.0.1',
  'cat', 'rm', 'bounce', 'exe', 'buy', 'accept', 'unknown', 'conect 10.0.0.1',
];

function check(game, label) {
  const s = game.getStatus();
  if (!Number.isFinite(s.money) || s.money < 0) throw new Error(label + ': money 非法 ' + s.money);
  if (!Number.isFinite(s.ramUsed) || s.ramUsed < 0 || s.ramUsed > s.ramMax) throw new Error(label + ': RAM 越界 ' + s.ramUsed + '/' + s.ramMax);
  if (!Number.isFinite(s.trace) || s.trace < 0) throw new Error(label + ': trace 非法 ' + s.trace);
  if (!Number.isFinite(s.heat) || s.heat < 0 || s.heat > 100) throw new Error(label + ': heat 越界 ' + s.heat);
  for (const m of s.missions) {
    if (!['locked', 'active', 'done', 'failed', 'declined'].includes(m.status)) throw new Error(label + ': 任务状态非法 ' + m.status);
  }
  const st = game.state;
  if (st.nodeIp && !st.nodes.some(n => n.ip === st.nodeIp)) throw new Error(label + ': nodeIp 指向不存在的节点 ' + st.nodeIp);
  if (st.offers.length > 3) throw new Error(label + ': 悬赏超过上限 ' + st.offers.length);
  const activeSides = st.missions.filter(m => m.kind === 'side' && m.status === 'active').length;
  if (activeSides > 2) throw new Error(label + ': 同时进行的支线超过上限 ' + activeSides);
  const ramSum = st.running.reduce((acc, r) => acc + (PROGRAMS[r.progId] ? PROGRAMS[r.progId].ram : 0), 0);
  if (ramSum !== st.ramUsed) throw new Error(label + ': ramUsed 与运行中程序不一致 ' + st.ramUsed + ' vs ' + ramSum);
  if (st.ending) {
    const snap = JSON.stringify({ money: st.money, heat: st.heat, trace: st.trace });
    game.tick(1);
    const after = JSON.stringify({ money: st.money, heat: st.heat, trace: st.trace });
    if (snap !== after) throw new Error(label + ': 结局后世界未冻结');
  }
}

function run(seeds, steps) {
  for (let seed = 1; seed <= seeds; seed++) {
    const rnd = mulberry32(seed);
    const game = createGame();
    game.state.money = 20000; // 让随机购买/升级更容易被触发
    for (let i = 0; i < steps; i++) {
      const r = rnd();
      if (r < 0.12) {
        // 随机推进时间（0.1~2 秒）
        const ticks = 1 + Math.floor(rnd() * 20);
        for (let k = 0; k < ticks; k++) game.tick(0.1);
      } else if (r < 0.15) {
        game.getStatus();
      } else {
        const cmd = COMMANDS[Math.floor(rnd() * COMMANDS.length)];
        try {
          game.submit(cmd);
        } catch (e) {
          throw new Error('seed ' + seed + ' step ' + i + ' 命令 "' + cmd + '" 抛异常：' + e.stack);
        }
        game.drain();
      }
      check(game, 'seed ' + seed + ' step ' + i);
    }
  }
}

const seeds = Number(process.argv[2] || 20);
const steps = Number(process.argv[3] || 2000);
const t0 = Date.now();
run(seeds, steps);
console.log(`fuzz 通过：${seeds} 个种子 × ${steps} 步，耗时 ${Date.now() - t0} ms`);
