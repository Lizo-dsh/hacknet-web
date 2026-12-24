'use strict';

const { createGame } = require('./engine.js');

let passed = 0, failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failed++;
    console.error('  ✗ ' + name + '\n      ' + e.message);
  }
}

function run(game, cmd) {
  game.submit(cmd);
  return game.drain().map(l => l.text).join('\n');
}

function advance(game, seconds) {
  const ticks = Math.round(seconds / 0.1);
  for (let i = 0; i < ticks; i++) game.tick(0.1);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || '断言失败');
}

function st(game) { return game.getStatus(); }

// 把主线推进到 m9 完成（金库钥匙到手）
function playToVault(g) {
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');

  run(g, 'buy porthack');
  run(g, 'buy sshcrack');
  run(g, 'exe porthack 10.0.0.7');
  advance(g, 3.2);
  run(g, 'connect 10.0.0.7');
  run(g, 'exe sshcrack');
  advance(g, 3.2);
  run(g, 'cat secret.txt');
  run(g, 'disconnect');

  run(g, 'buy ftpbounce');
  run(g, 'exe porthack 10.0.0.12');
  advance(g, 3.2);
  run(g, 'connect 10.0.0.12');
  run(g, 'exe ftpbounce');
  advance(g, 3.2);
  run(g, 'rm log.txt');
  run(g, 'disconnect');

  run(g, 'buy sqlinject');
  run(g, 'exe porthack 10.0.0.20');
  advance(g, 3.2);
  run(g, 'connect 10.0.0.20');
  run(g, 'exe sqlinject');
  advance(g, 3.2);
  run(g, 'cat users.db');
  run(g, 'disconnect');

  run(g, 'exe porthack 10.0.0.30');
  advance(g, 3.2);
  run(g, 'connect 10.0.0.30');
  run(g, 'cat mail_spool.txt');
  run(g, 'disconnect');

  run(g, 'exe porthack 10.1.0.1');
  advance(g, 3.2);
  run(g, 'connect 10.1.0.1 -u vpnadmin -p c0rp-vpn-2026');
  run(g, 'cat vpn_keys.txt');
  run(g, 'disconnect');

  run(g, 'exe porthack 10.1.0.5');
  advance(g, 3.2);
  run(g, 'connect 10.1.0.5 -u filesvc -p pr0j3ct-x');
  run(g, 'cat project_x.txt');
  run(g, 'disconnect');

  run(g, 'exe porthack 10.1.0.9');
  advance(g, 3.2);
  run(g, 'connect 10.1.0.9 -u dbadmin -p x-9f3k2');
  run(g, 'cat employees.db');
  run(g, 'cat backup_keys.txt');
  run(g, 'disconnect');
}

// ---------- 测试 ----------

test('初始状态：m1 进行中，m2 锁定，4 个已知节点', () => {
  const g = createGame();
  const s = st(g);
  assert(s.money === 0, 'money 应为 0');
  assert(s.ramMax === 8, 'ramMax 应为 8');
  assert(s.missions.length === 14, '应有 14 个主线任务');
  assert(s.missions[0].status === 'active', 'm1 应进行中');
  assert(s.missions[1].status === 'locked', 'm2 应锁定');
  assert(s.missions.find(m => m.id === 'm8b').status === 'locked', 'm8b 初始应锁定');
  assert(s.emails.length === 2, '初始应有 2 封邮件');
  assert(s.nodes.length === 4, '初始应有 4 个已知节点');
  assert(s.heat === 0 && s.rep === 0, 'heat/rep 应为 0');
});

test('scan 揭示同网段节点 10.0.0.30', () => {
  const g = createGame();
  const o = run(g, 'scan');
  assert(o.includes('10.0.0.30'), 'scan 应发现同网段 10.0.0.30');
  assert(o.includes('10.0.0.99'), 'scan 应发现幽灵节点 10.0.0.99');
  assert(st(g).nodes.length === 6, '已知节点应为 6');
});

test('m1：连接并读取 readme.txt 到账 $800，解锁 m2', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  const o = run(g, 'cat readme.txt');
  assert(o.includes('欢迎来到 HackNet'), '应输出文件内容');
  const s = st(g);
  assert(s.money === 800, 'money 应为 800，实际 ' + s.money);
  assert(s.missions[0].status === 'done', 'm1 应完成');
  assert(s.missions[1].status === 'active', 'm2 应解锁');
  assert(s.rep === 1, '声望应 +1');
});

test('防火墙拦截连接', () => {
  const g = createGame();
  const o = run(g, 'connect 10.0.0.7');
  assert(o.includes('防火墙'), '应提示防火墙');
  assert(st(g).node === null, '不应连接成功');
});

test('余额不足不能购买', () => {
  const g = createGame();
  const o = run(g, 'buy porthack');
  assert(o.includes('余额不足'), '应提示余额不足');
  assert(st(g).owned.length === 0, '不应拥有任何程序');
});

test('未拥有的程序不能运行', () => {
  const g = createGame();
  const o = run(g, 'exe sshcrack');
  assert(o.includes('未拥有'), '应提示未拥有');
});

test('rm 需要 root 权限', () => {
  const g = createGame();
  const o0 = run(g, 'rm notes.txt');
  assert(o0.includes('本地没有文件'), '未连接时应按本地文件处理');
  run(g, 'connect 10.0.0.1');
  const o2 = run(g, 'rm wifi.cfg');
  assert(o2.includes('已删除'), '无锁定节点连接后应有 root，可删除');
});

test('m2：PortHack + SSHCrack 破解并读取 secret.txt', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  run(g, 'buy porthack');
  run(g, 'buy sshcrack');
  const afterBuy = st(g);
  assert(afterBuy.owned.includes('porthack') && afterBuy.owned.includes('sshcrack'), '应拥有两个程序');
  assert(afterBuy.money <= 20, '购买后余额应接近 0（声望折扣），实际 ' + afterBuy.money);

  run(g, 'exe porthack 10.0.0.7');
  assert(st(g).ramUsed === 2, 'PortHack 应占用 2 内存');
  advance(g, 3.2);
  assert(st(g).ramUsed === 0, 'PortHack 完成后应释放内存');

  run(g, 'connect 10.0.0.7');
  let o = run(g, 'cat secret.txt');
  assert(o.includes('权限不足'), '无 root 应拒绝读取');

  run(g, 'exe sshcrack');
  advance(g, 3.2);
  assert(st(g).node.root === true, '应获得 root');
  o = run(g, 'cat secret.txt');
  assert(o.includes('机密文件'), '应输出机密内容');
  const s = st(g);
  assert(s.money >= 1200, 'money 应至少 1200，实际 ' + s.money);
  assert(s.missions[1].status === 'done', 'm2 应完成');
  assert(s.missions[2].status === 'active' && s.missions[3].status === 'active' && s.missions[4].status === 'active', 'm3/m4/m5 应解锁');
  assert(s.missions[5].status === 'locked', 'm6 仍应锁定');
  assert(s.nodes.some(n => n.ip === '10.0.0.30'), '应发现 10.0.0.30');
});

test('凭据登录：正确凭据获得 root，错误凭据失败', () => {
  const g = createGame();
  playToVault(g);
  run(g, 'exe porthack 10.1.0.1');
  advance(g, 3.2);
  let o = run(g, 'connect 10.1.0.1 -u vpnadmin -p wrong');
  assert(o.includes('认证失败'), '错误凭据应失败');
  assert(st(g).node === null, '认证失败不应连接');
  o = run(g, 'connect 10.1.0.1 -u vpnadmin -p c0rp-vpn-2026');
  assert(st(g).node && st(g).node.root === true, '正确凭据应直接 root');
});

test('跳板：root 节点可加入，追踪时间 ×1.5', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  run(g, 'buy porthack');
  run(g, 'buy sshcrack');
  run(g, 'exe porthack 10.0.0.7');
  advance(g, 3.2);
  run(g, 'connect 10.0.0.7');
  run(g, 'exe sshcrack');
  advance(g, 3.2);
  run(g, 'disconnect');

  let o = run(g, 'bounce 10.0.0.7');
  assert(o.includes('已加入跳板'), '应加入跳板');
  assert(st(g).bounces.length === 1, '跳板数应为 1');
  assert(run(g, 'bounces').includes('corp-gateway'), 'bounces 应带主机名');
  run(g, 'connect 10.0.0.7');
  const s = st(g);
  assert(s.traceMax === Math.round(70 * 1.5), '追踪时间应为 105，实际 ' + s.traceMax);
  run(g, 'disconnect');
  o = run(g, 'bounce clear');
  assert(o.includes('已清除'), '应清除跳板');
  assert(st(g).bounces.length === 0, '跳板数应为 0');
});

test('悬赏：接受、完成、超时失败', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  // 推进 31 秒触发生成悬赏
  advance(g, 31);
  const offers = st(g).offers;
  assert(offers.length > 0, '应生成悬赏');
  const o = offers[0];
  let out = run(g, 'accept ' + o.id);
  assert(out.includes('已接受悬赏'), '应能接受悬赏');
  const side = st(g).missions.find(m => m.id === o.id);
  assert(side && side.status === 'active', '悬赏应变为进行中');
  assert(side.expiresAt > 0, '应有剩余时间');
  assert(run(g, 'missions').includes('剩余'), 'missions 应显示支线剩余时间');
  // 不完成任务，等它超时
  advance(g, o.deadline + 2);
  const after = st(g).missions.find(m => m.id === o.id);
  assert(after.status === 'failed', '超时后应失败，实际 ' + after.status);
  assert(st(g).heat > 0, '超时应增加通缉度');
});

test('悬赏完成自动结算', () => {
  const g = createGame();
  const origRandom = Math.random;
  Math.random = () => 0;
  try {
    run(g, 'connect 10.0.0.1');
    run(g, 'cat readme.txt');
    run(g, 'disconnect');
    advance(g, 31);
    const offers = st(g).offers;
    assert(offers.length > 0, '应生成悬赏');
    const o = offers[0];
    run(g, 'accept ' + o.id);
    // 直接改状态让节点已 root 并打开端口（等价于已完成破解）
    const node = g.state.nodes.find(n => n.ip === o.ip);
    node.portOpen = true;
    node.root = true;
    run(g, 'connect ' + o.ip);
    const before = st(g).money;
    run(g, 'cat ' + o.file);
    const s = st(g);
    const side = s.missions.find(m => m.id === o.id);
    assert(side.status === 'done', '悬赏应完成');
    assert(s.money >= before + o.reward, '应到账悬赏报酬');
  } finally {
    Math.random = origRandom;
  }
});

test('CPU 升级缩短程序时间', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  // 钱不够，直接注入状态测试机制
  g.state.money = 10000;
  let o = run(g, 'buy cpu1');
  assert(o.includes('已购买 CPU 升级 I'), '应购买成功');
  assert(st(g).cpuLevel === 1, 'cpuLevel 应为 1');
  o = run(g, 'buy cpu3');
  assert(o.includes('需要先购买 CPU 升级 2'), '应拒绝跨级购买');
});

test('追踪超时强制断开，通缉度 +20', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  advance(g, 91);
  const o = g.drain().map(l => l.text).join('\n');
  assert(o.includes('追踪完成'), '应提示追踪完成');
  const s = st(g);
  assert(s.node === null, '应已断开');
  assert(s.caught === 1, 'caught 应为 1');
  assert(s.heat === 20, 'heat 应为 20，实际 ' + s.heat);
});

test('通缉度满 100 触发查抄', () => {
  const g = createGame();
  g.state.heat = 100;
  g.tick(0.1);
  const s = st(g);
  assert(s.heat === 40, '查抄后 heat 应回落到 40，实际 ' + s.heat);
  assert(s.caught === 0, '查抄不应算追踪超时');
});

test('存档序列化与恢复', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  run(g, 'buy porthack');
  const saved = JSON.parse(JSON.stringify(g.serialize()));
  const g2 = createGame(saved);
  const s2 = st(g2);
  assert(s2.money === st(g).money, 'money 应一致');
  assert(s2.missions[0].status === 'done', 'm1 状态应保留');
  assert(s2.owned.includes('porthack'), '已购程序应保留');
  const o = run(g2, 'exe porthack 10.0.0.7');
  assert(o.includes('正在运行'), '恢复后应能继续操作');
});

test('结局一：熵（删除 evidence.dat）', () => {
  const g = createGame();
  playToVault(g);
  run(g, 'exe porthack 10.2.0.9');
  advance(g, 3.2);
  run(g, 'connect 10.2.0.9 -u vault -p 7r4p-d00r');
  const o = run(g, 'rm evidence.dat');
  const s = st(g);
  assert(s.ending === 'entropy', 'ending 应为 entropy，实际 ' + s.ending);
  assert(s.missions.find(m => m.id === 'm10a').status === 'done', 'm10a 应完成');
  assert(s.missions.find(m => m.id === 'm10b').status === 'declined', 'm10b 应被放弃');
  assert(o.includes('行动统计'), '熵结局应输出行动统计：' + o);
  assert(o.includes('结局评级'), '结局应输出评级：' + o);
});

test('结局二：守夜人（deliver final.txt）', () => {
  const g = createGame();
  playToVault(g);
  run(g, 'exe porthack 10.2.0.9');
  advance(g, 3.2);
  run(g, 'connect 10.2.0.9 -u vault -p 7r4p-d00r');
  run(g, 'download final.txt');
  run(g, 'disconnect');
  const o = run(g, 'deliver final.txt');
  assert(o.includes('守夜人'), '应输出守夜人结局');
  assert(o.includes('行动统计'), '守夜人结局应输出行动统计：' + o);
  const s = st(g);
  assert(s.ending === 'nightwatch', 'ending 应为 nightwatch');
  assert(s.missions.find(m => m.id === 'm10b').status === 'done', 'm10b 应完成');
  assert(s.missions.find(m => m.id === 'm10a').status === 'declined', 'm10a 应被放弃');
});

test('结局三：独吞（sell final.txt）', () => {
  const g = createGame();
  playToVault(g);
  run(g, 'exe porthack 10.2.0.9');
  advance(g, 3.2);
  run(g, 'connect 10.2.0.9 -u vault -p 7r4p-d00r');
  run(g, 'download final.txt');
  run(g, 'disconnect');
  const before = st(g).money;
  const o = run(g, 'sell final.txt');
  assert(o.includes('独吞'), '应输出独吞结局');
  assert(o.includes('行动统计'), '独吞结局应输出行动统计：' + o);
  const s = st(g);
  assert(s.ending === 'sell', 'ending 应为 sell');
  assert(s.money === before + 12000, '应 +$12000，实际 ' + (s.money - before));
});

test('主线全流程到 m9 可完成', () => {
  const g = createGame();
  playToVault(g);
  const s = st(g);
  for (const id of ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9']) {
    const m = s.missions.find(x => x.id === id);
    assert(m.status === 'done', id + ' 应完成，实际 ' + m.status);
  }
  assert(s.missions.find(m => m.id === 'm10a').status === 'active', 'm10a 应激活');
  assert(s.missions.find(m => m.id === 'm10b').status === 'active', 'm10b 应激活');
});

test('挑战奖励：m2 使用跳板 +$300', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  run(g, 'buy porthack');
  run(g, 'buy sshcrack');
  const o0 = run(g, 'bounce 10.0.0.1');
  assert(o0.includes('已加入跳板'), '10.0.0.1 应可做跳板：' + o0);
  run(g, 'exe porthack 10.0.0.7');
  advance(g, 3.2);
  run(g, 'connect 10.0.0.7');
  assert(st(g).traceMax === Math.round(70 * 1.5), '追踪时间应为 105');
  run(g, 'exe sshcrack');
  advance(g, 3.2);
  const o = run(g, 'cat secret.txt');
  assert(o.includes('挑战达成'), '应输出挑战达成：' + o);
  const s = st(g);
  assert(s.missions.find(m => m.id === 'm2').bonusEarned === true, 'm2 应获得挑战奖励');
  assert(s.money === 16 + 1200 + 300, 'money 应为 1516，实际 ' + s.money);
});

test('挑战奖励：凭据登录（m6 不使用破解程序）', () => {
  const g = createGame();
  playToVault(g);
  const m6 = st(g).missions.find(m => m.id === 'm6');
  assert(m6.bonusEarned === true, 'm6 应获得 nocrack 挑战奖励');
});

test('本地文件：连接状态下用 ~ 访问', () => {
  const g = createGame();
  playToVault(g);
  run(g, 'exe porthack 10.2.0.9');
  advance(g, 3.2);
  run(g, 'connect 10.2.0.9 -u vault -p 7r4p-d00r');
  run(g, 'download final.txt');
  run(g, 'disconnect');
  run(g, 'connect 10.0.0.1');
  const ls = run(g, 'ls ~');
  assert(ls.includes('final.txt'), 'ls ~ 应列出 final.txt：' + ls);
  const cat = run(g, 'cat ~final.txt');
  assert(cat.includes('核心真相'), 'cat ~final.txt 应输出本地内容：' + cat);
  const rm = run(g, 'rm ~final.txt');
  assert(rm.includes('已删除本地文件'), 'rm ~final.txt 应删除本地文件：' + rm);
});

test('守夜人结局结算 m10b 挑战奖励', () => {
  const g = createGame();
  playToVault(g);
  run(g, 'exe porthack 10.2.0.9');
  advance(g, 3.2);
  run(g, 'connect 10.2.0.9 -u vault -p 7r4p-d00r');
  run(g, 'download final.txt');
  run(g, 'disconnect');
  const before = st(g).money;
  const o = run(g, 'deliver final.txt');
  const s = st(g);
  assert(s.ending === 'nightwatch', 'ending 应为 nightwatch，实际 ' + s.ending);
  assert(s.missions.find(m => m.id === 'm10b').bonusEarned === true, 'm10b 应获得挑战奖励');
  assert(o.includes('挑战达成'), '应输出挑战达成：' + o);
  assert(s.money === before + 8000 + 1000, '余额应增加 9000，实际增加 ' + (s.money - before));
});

test('节点被破解过时凭据挑战奖励不发放', () => {
  const g = createGame();
  const node = g.state.nodes.find(n => n.ip === '10.1.0.1');
  node.cracked = true;
  playToVault(g);
  const m6 = st(g).missions.find(m => m.id === 'm6');
  assert(m6.status === 'done', 'm6 应完成');
  assert(m6.bonusEarned === false, '被破解过的节点不应获得 nocrack 奖励');
});

test('追踪剩余 10 秒时给出警告', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  advance(g, 80.2);
  const lines = g.drain().map(l => l.text).join('\n');
  assert(lines.includes('追踪即将完成'), '应输出追踪警告：' + lines);
});

test('统计数据：收入/支出/完成数', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  let s = st(g);
  assert(s.stats.earned === 800, 'earned 应为 800，实际 ' + s.stats.earned);
  assert(s.stats.missionsDone === 1, 'missionsDone 应为 1，实际 ' + s.stats.missionsDone);
  run(g, 'buy porthack');
  s = st(g);
  assert(s.stats.spent === 294, 'spent 应为 294，实际 ' + s.stats.spent);
  const out = run(g, 'stats');
  assert(out.includes('累计收入') && out.includes('$800'), 'stats 输出应含统计：' + out);
});

test('剧情邮件：解锁 m6 与最终委托时收到匿名信', () => {
  const g = createGame();
  playToVault(g);
  const s = st(g);
  const ids = s.emails.map(e => e.id);
  assert(ids.includes('story-m6'), '应有 story-m6 邮件');
  assert(ids.includes('story-m10a') && ids.includes('story-m10b'), '应有最终委托剧情邮件');
  const watch = s.emails.find(e => e.id === 'story-m6');
  assert(watch.from === 'watch@nightwatch', 'story-m6 发件人应为守夜人');
  assert(watch.body.includes('10.1.0.5'), 'story-m6 应提到文件服务器');
});

test('可选主线：黑门 m8b 解锁并可完成', () => {
  const g = createGame();
  playToVault(g);
  let m8b = st(g).missions.find(m => m.id === 'm8b');
  assert(m8b && m8b.status === 'active', 'm8b 应已解锁，实际 ' + (m8b && m8b.status));
  run(g, 'exe porthack 10.2.0.1');
  advance(g, 3.2);
  run(g, 'connect 10.2.0.1 -u gatekeeper -p bl4ckg8');
  const before = st(g).money;
  const o = run(g, 'cat gate.txt');
  const s = st(g);
  m8b = s.missions.find(m => m.id === 'm8b');
  assert(m8b.status === 'done', 'm8b 应完成，实际 ' + m8b.status);
  assert(m8b.bonusEarned === true, 'm8b 应获得 nocrack 奖励');
  assert(s.money === before + 2000 + 500, '余额应增加 2500，实际增加 ' + (s.money - before));
  assert(o.includes('金库'), 'gate.txt 应提示金库：' + o);
});

test('悬赏：获取 root 权限委托（连接已有 root 节点完成）', () => {
  const g = createGame();
  const orig = Math.random;
  Math.random = () => 0.99;
  try {
    run(g, 'connect 10.0.0.1');
    run(g, 'cat readme.txt');
    run(g, 'disconnect');
    advance(g, 31);
    const offers = st(g).offers;
    const o = offers.find(x => x.action === 'root');
    assert(o && o.ip === '10.0.0.20', '应生成 10.0.0.20 的 root 悬赏：' + JSON.stringify(offers));
    run(g, 'accept ' + o.id);
    const node = g.state.nodes.find(n => n.ip === '10.0.0.20');
    node.portOpen = true;
    node.root = true;
    run(g, 'connect 10.0.0.20');
    const s = st(g);
    assert(s.missions.find(m => m.id === o.id).status === 'done', 'root 悬赏应完成');
    assert(s.money >= 800 + o.reward, '应到账 root 悬赏报酬');
  } finally {
    Math.random = orig;
  }
});

test('悬赏：获取 root 权限委托（破解完成）', () => {
  const g = createGame();
  const orig = Math.random;
  Math.random = () => 0.99;
  try {
    run(g, 'connect 10.0.0.1');
    run(g, 'cat readme.txt');
    run(g, 'disconnect');
    advance(g, 31);
    const o = st(g).offers.find(x => x.action === 'root');
    run(g, 'accept ' + o.id);
    g.state.money = 5000;
    run(g, 'buy porthack');
    run(g, 'buy sqlinject');
    run(g, 'exe porthack 10.0.0.20');
    advance(g, 3.2);
    run(g, 'connect 10.0.0.20');
    run(g, 'exe sqlinject');
    advance(g, 3.2);
    const s = st(g);
    assert(s.missions.find(m => m.id === o.id).status === 'done', '破解后 root 悬赏应完成');
  } finally {
    Math.random = orig;
  }
});

test('悬赏未接受会过期并被新悬赏替换', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  advance(g, 31);
  const first = st(g).offers.map(o => o.id);
  assert(first.length === 3, '应生成 3 个悬赏，实际 ' + first.length);
  advance(g, 181);
  const later = st(g).offers.map(o => o.id);
  assert(later.length > 0, '过期后应刷新新悬赏');
  assert(later.every(id => !first.includes(id)), '旧悬赏应被替换：' + JSON.stringify({ first, later }));
});

test('LogWiper：清除日志降低通缉度', () => {
  const g = createGame();
  g.state.money = 5000;
  g.state.heat = 50;
  run(g, 'buy logwipe');
  assert(st(g).owned.includes('logwipe'), '应拥有 logwipe');
  run(g, 'exe logwipe');
  advance(g, 2.2);
  const s = st(g);
  assert(s.heat === 30, '通缉度应为 30，实际 ' + s.heat);
});

test('节点可用主机名代替 IP', () => {
  const g = createGame();
  const o = run(g, 'probe home-router');
  assert(o.includes('10.0.0.1'), 'probe home-router 应显示 10.0.0.1：' + o);
  assert(o.includes('readme.txt'), 'probe 应列出节点文件：' + o);
  const c = run(g, 'connect home-router');
  assert(c.includes('已连接') && c.includes('10.0.0.1'), 'connect home-router 应连接 10.0.0.1：' + c);
  run(g, 'disconnect');
  const b = run(g, 'bounce home-router');
  assert(b.includes('已加入跳板：10.0.0.1'), 'bounce home-router 应以 IP 入链：' + b);
});

test('隐藏节点：scan 发现幽灵节点并解锁任务，可完成', () => {
  const g = createGame();
  run(g, 'scan');
  let m = st(g).missions.find(x => x.id === 'm_ghost');
  assert(m && m.status === 'active', 'm_ghost 应解锁，实际 ' + (m && m.status));
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  run(g, 'buy porthack');
  run(g, 'buy sshcrack');
  run(g, 'exe porthack 10.0.0.99');
  advance(g, 3.2);
  run(g, 'connect 10.0.0.99');
  run(g, 'exe sshcrack');
  advance(g, 3.2);
  const before = st(g).money;
  const o = run(g, 'cat ghost.log');
  m = st(g).missions.find(x => x.id === 'm_ghost');
  assert(m.status === 'done', 'm_ghost 应完成');
  assert(st(g).money === before + 1500, '余额应增加 1500，实际增加 ' + (st(g).money - before));
  assert(o.includes('金库') && st(g).nodes.some(n => n.ip === '10.2.0.1'), 'ghost.log 应揭示黑门节点');
});

test('悬赏不会要求删除未完成主线需要的文件', () => {
  const g = createGame();
  const orig = Math.random;
  const seq = [0.3, 0, 0.6, 0, 0];
  let i = 0;
  Math.random = () => seq[i++ % seq.length];
  try {
    run(g, 'connect 10.0.0.1');
    run(g, 'cat readme.txt');
    run(g, 'disconnect');
    advance(g, 31);
    const offers = st(g).offers;
    assert(offers.length > 0, '应生成悬赏');
    const o = offers[0];
    assert(o.ip === '10.0.0.7' && o.file === 'secret.txt', '目标应为 10.0.0.7 secret.txt：' + JSON.stringify(o));
    assert(o.action === 'read', '删除动作应降级为读取，实际 ' + o.action);
  } finally {
    Math.random = orig;
  }
});

test('锁定主线的删除目标不能被提前删除', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  run(g, 'buy porthack');
  run(g, 'buy ftpbounce');
  run(g, 'exe porthack 10.0.0.12');
  advance(g, 3.2);
  run(g, 'connect 10.0.0.12');
  run(g, 'exe ftpbounce');
  advance(g, 3.2);
  const o = run(g, 'rm log.txt');
  assert(o.includes('还不能删除'), 'm3 锁定时不应删除 log.txt：' + o);
  const c = run(g, 'cat log.txt');
  assert(c.includes('入侵痕迹记录'), 'log.txt 应仍可读取：' + c);
});

test('高通缉度会加速追踪消耗', () => {
  const g = createGame();
  g.state.heat = 50;
  run(g, 'connect 10.0.0.1');
  advance(g, 10);
  const s = st(g);
  assert(s.trace < 80, '高通缉度下 10 秒应消耗超过 10 秒追踪时间，实际剩余 ' + s.trace);
});

test('未发现的节点不能运行 PortHack', () => {
  const g = createGame();
  g.state.money = 1000;
  run(g, 'buy porthack');
  const o = run(g, 'exe porthack 10.1.0.1');
  assert(o.includes('尚未发现'), '未发现节点应拒绝运行：' + o);
});

test('可选主线：人事档案 m_hr 解锁并可完成', () => {
  const g = createGame();
  playToVault(g);
  let m = st(g).missions.find(x => x.id === 'm_hr');
  assert(m && m.status === 'locked', 'm_hr 初始应锁定，实际 ' + (m && m.status));
  run(g, 'connect 10.1.0.5 -u filesvc -p pr0j3ct-x');
  run(g, 'cat payroll.xls');
  run(g, 'disconnect');
  m = st(g).missions.find(x => x.id === 'm_hr');
  assert(m && m.status === 'active', 'm_hr 应解锁，实际 ' + (m && m.status));
  run(g, 'exe porthack 10.1.0.15');
  advance(g, 3.2);
  run(g, 'connect 10.1.0.15 -u hr -p w3lc0me-hr');
  const before = st(g).money;
  run(g, 'cat bonus_plan.txt');
  const s = st(g);
  m = s.missions.find(x => x.id === 'm_hr');
  assert(m.status === 'done', 'm_hr 应完成');
  assert(m.bonusEarned === true, 'm_hr 应获得 nocrack 奖励');
  assert(s.money === before + 1800 + 500, '余额应增加 2300，实际增加 ' + (s.money - before));
});

test('challenges 显示挑战与可选目标完成情况', () => {
  const g = createGame();
  playToVault(g);
  const o = run(g, 'challenges');
  assert(o.includes('机密文件'), '应列出 m2 挑战：' + o);
  assert(o.includes('—'), '应含未完成项：' + o);
  assert(o.includes('✓'), '应含已完成项：' + o);
  const m = run(g, 'missions');
  assert(m.includes('让证据消失'), 'missions 应输出进行中任务简介：' + m);
});

test('旧存档缺少新任务时自动补齐', () => {
  const g = createGame();
  playToVault(g);
  const save = g.serialize();
  save.missions = save.missions.filter(m => m.id !== 'm8b' && m.id !== 'm_ghost' && m.id !== 'm_hr');
  const g2 = createGame(save);
  const s = st(g2);
  assert(s.missions.some(m => m.id === 'm8b' && m.status === 'active'), 'm8b 应补齐并激活');
  assert(s.missions.some(m => m.id === 'm_ghost' && m.status === 'locked'), 'm_ghost 应补齐为锁定');
  assert(s.missions.some(m => m.id === 'm_hr' && m.status === 'locked'), 'm_hr 应补齐为锁定');
});

test('随机命令压力测试不抛异常且状态不变量成立', () => {
  const g = createGame();
  const cmds = [
    'scan', 'help', 'ls', 'ls ~', 'exes', 'ps', 'bounces', 'shop', 'missions', 'jobs', 'mail',
    'whoami', 'stats', 'challenges', 'disconnect', 'bounce clear', 'bounce 10.0.0.1',
    'connect 10.0.0.1', 'connect 10.0.0.7', 'connect 10.1.0.1 -u a -p b', 'probe 10.0.0.1',
    'cat readme.txt', 'download readme.txt', 'rm ~readme.txt', 'rm log.txt', 'cat ~x',
    'exe porthack 10.0.0.7', 'exe sshcrack', 'exe tracekill', 'exe logwipe',
    'buy porthack', 'buy sshcrack', 'buy logwipe', 'accept s1', 'decline s1',
    'deliver final.txt', 'sell final.txt', 'save', 'reset', 'clear', 'gibberish',
  ];
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let i = 0; i < 3000; i++) {
    g.submit(cmds[Math.floor(rnd() * cmds.length)]);
    g.tick(0.1 + rnd() * 0.5);
    if (i % 7 === 0) g.drain();
    const s = g.getStatus();
    assert(s.money >= 0, 'money 不应为负：' + s.money);
    assert(s.ramUsed >= 0 && s.ramUsed <= s.ramMax, 'RAM 不变量失败：' + s.ramUsed + '/' + s.ramMax);
    assert(s.trace >= 0, 'trace 不应为负：' + s.trace);
    assert(s.heat >= 0 && s.heat <= 100, 'heat 越界：' + s.heat);
  }
});

test('被查抄后会收到新闻邮件', () => {
  const g = createGame();
  g.state.heat = 100;
  g.tick(0.1);
  const s = st(g);
  assert(s.heat === 40, '查抄后通缉度应为 40，实际 ' + s.heat);
  assert(s.emails.some(e => e.id.startsWith('news-raid-')), '应收到查抄新闻邮件');
});

test('彩蛋命令：pwd / date / sudo / ping', () => {
  const g = createGame();
  assert(run(g, 'pwd').includes('/home/root'), 'pwd 应输出路径');
  assert(run(g, 'date').includes('202'), 'date 应输出日期');
  assert(run(g, 'sudo ls').includes('已经是 root'), 'sudo 应提示已是 root');
  const p = run(g, 'ping home-router');
  assert(p.includes('64 bytes from 10.0.0.1'), 'ping 应输出 10.0.0.1：' + p);
  assert(run(g, 'help').includes('sound'), 'help 应列出 sound');
  assert(run(g, 'version').includes('2.0'), 'version 应输出版本号');
});

test('结局评级：按挑战完成比例给出 C/B/A/S', () => {
  const g = createGame();
  assert(g.computeRating() === 'C', '新游戏应为 C');
  for (const m of g.state.missions) {
    if (m.bonus) m.bonusEarned = true;
    if (m.id === 'm_ghost' || m.id === 'm8b' || m.id === 'm_hr') m.status = 'done';
  }
  assert(g.computeRating() === 'S', '全部挑战完成应为 S');
  assert(g.getStatus().stats.rating === 'S', 'stats 应包含评级');
  assert(run(g, 'stats').includes('评级: S'), 'stats 命令应输出评级');
});

test('小活：悬赏可以指向无需程序的家庭路由器', () => {
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    const g = createGame();
    run(g, 'connect 10.0.0.1');
    run(g, 'cat readme.txt');
    run(g, 'disconnect');
    g.tick(31);
    g.drain();
    const o = st(g).offers.find(x => x.ip === '10.0.0.1');
    if (o) {
      found = true;
      assert(o.reward >= 150 && o.reward < 300, '家庭路由器悬赏应为小额：' + o.reward);
      assert(o.action === 'read' || o.action === 'download', '家庭路由器悬赏应为读取/下载');
      assert(!o.hint, '家庭路由器悬赏不应缺程序：' + o.hint);
    }
  }
  assert(found, '40 次刷新中应出现家庭路由器悬赏');
});

test('小活：不买任何程序也能完成家庭路由器悬赏', () => {
  const g = createGame();
  const orig = Math.random;
  Math.random = () => 0;
  try {
    run(g, 'connect 10.0.0.1');
    run(g, 'cat readme.txt');
    run(g, 'disconnect');
    advance(g, 31);
    const o = st(g).offers.find(x => x.ip === '10.0.0.1');
    assert(o, '应出现家庭路由器悬赏：' + JSON.stringify(st(g).offers));
    run(g, 'accept ' + o.id);
    const before = st(g).money;
    run(g, 'connect 10.0.0.1');
    run(g, 'cat ' + o.file);
    const s = st(g);
    const side = s.missions.find(m => m.id === o.id);
    assert(side.status === 'done', '小活应完成：' + side.status);
    assert(s.money >= before + o.reward, '小活应到账');
  } finally {
    Math.random = orig;
  }
});

test('hint 在没钱没程序时提示小活', () => {
  const g = createGame();
  assert(run(g, 'hint').includes('小活'), 'hint 应提示小活');
});

test('旧存档迁移：补齐新增主线与节点字段', () => {
  const g = createGame();
  g.state.missions.find(m => m.id === 'm8').status = 'done';
  g.state.missions.find(m => m.id === 'm9').status = 'active';
  const save = JSON.parse(JSON.stringify(g.serialize()));
  save.missions = save.missions.filter(m => !['m8b', 'm_ghost', 'm_hr'].includes(m.id));
  save.nodes.forEach(n => { delete n.cracked; });
  delete save.bounces;
  delete save.ramBought;
  const g2 = createGame(save);
  const ids = g2.state.missions.map(m => m.id);
  assert(ids.includes('m8b') && ids.includes('m_ghost') && ids.includes('m_hr'), '应补齐新增主线：' + ids.join(','));
  assert(g2.state.missions.find(m => m.id === 'm8b').status === 'active', 'm8 已完成时 m8b 应为 active');
  assert(g2.state.missions.find(m => m.id === 'm_ghost').status === 'locked', '未发现幽灵时 m_ghost 应为 locked');
  assert(g2.state.missions.find(m => m.id === 'm_hr').status === 'locked', '未发现人事服务器时 m_hr 应为 locked');
  assert(Array.isArray(g2.state.bounces) && g2.state.bounces.length === 0, 'bounces 应补为数组');
  assert(g2.state.ramBought && typeof g2.state.ramBought === 'object', 'ramBought 应补为对象');
  assert(g2.state.nodes.every(n => n.cracked === false), 'cracked 应补为 false');
});

test('悬赏会提示当前缺少的程序', () => {
  const g = createGame();
  const orig = Math.random;
  Math.random = () => 0.99;
  try {
    run(g, 'connect 10.0.0.1'); run(g, 'cat readme.txt'); run(g, 'disconnect');
    advance(g, 31);
    const offers = st(g).offers;
    const o = offers.find(x => x.action === 'root');
    assert(o && o.hint.includes('PortHack'), 'root 悬赏应提示需要 PortHack：' + JSON.stringify(offers));
    const jobsOut = run(g, 'jobs');
    assert(jobsOut.includes('⚠'), 'jobs 应提示缺少的程序：' + jobsOut);
    assert(jobsOut.includes('在架剩余'), 'jobs 应显示在架剩余时间：' + jobsOut);
    g.state.money = 5000;
    run(g, 'buy porthack');
    assert(st(g).offers.find(x => x.id === o.id).hint.includes('SQL_Inject'), '买 PortHack 后应提示需要 SQL_Inject');
    run(g, 'buy sqlinject');
    const o2 = st(g).offers.find(x => x.id === o.id);
    assert(o2.hint === '', '买齐程序后不应再提示：' + o2.hint);
  } finally { Math.random = orig; }
});

test('接受缺少程序的悬赏会提示', () => {
  const g = createGame();
  const orig = Math.random;
  Math.random = () => 0.99;
  try {
    run(g, 'connect 10.0.0.1'); run(g, 'cat readme.txt'); run(g, 'disconnect');
    advance(g, 31);
    const o = st(g).offers.find(x => x.action === 'root');
    assert(o && o.hint, '应有缺程序的 root 悬赏');
    const out = run(g, 'accept ' + o.id);
    assert(out.includes('注意') && out.includes('PortHack'), '接受时应提示缺少程序：' + out);
  } finally { Math.random = orig; }
});

test('结局后世界冻结：追踪与悬赏不再推进', () => {
  const g = createGame();
  playToVault(g);
  run(g, 'exe porthack 10.2.0.9');
  advance(g, 3.2);
  run(g, 'connect 10.2.0.9 -u vault -p 7r4p-d00r');
  run(g, 'download final.txt');
  run(g, 'disconnect');
  run(g, 'deliver final.txt');
  const traceBefore = st(g).trace;
  const moneyBefore = st(g).money;
  advance(g, 60);
  const s = st(g);
  assert(s.ending === 'nightwatch', '应已进入守夜人结局');
  assert(s.trace === traceBefore, '结局后追踪不应变化：' + traceBefore + ' → ' + s.trace);
  assert(s.money === moneyBefore, '结局后余额不应变化');
});

test('hint 命令给出当前主线提示', () => {
  const g = createGame();
  let o = run(g, 'hint');
  assert(o.includes('10.0.0.1') && o.includes('readme.txt'), '初始提示应指向 10.0.0.1：' + o);
  run(g, 'connect 10.0.0.1'); run(g, 'cat readme.txt'); run(g, 'disconnect');
  o = run(g, 'hint');
  assert(o.includes('PortHack') && o.includes('10.0.0.7'), 'm2 提示应包含 PortHack 与 10.0.0.7：' + o);
});

test('未知命令会给出拼写建议', () => {
  const g = createGame();
  const o1 = run(g, 'conect 10.0.0.1');
  assert(o1.includes('是不是想输入 connect'), 'conect 应提示 connect：' + o1);
  const o2 = run(g, 'xyzzy');
  assert(o2.includes('未知命令') && !o2.includes('是不是想输入'), '乱码不应乱猜：' + o2);
});

test('RAM/CPU 升级购买与顺序校验', () => {
  const g = createGame();
  g.state.money = 100;
  let o = run(g, 'buy ram4');
  assert(o.includes('余额不足'), '余额不足应提示：' + o);
  g.state.money = 10000;
  o = run(g, 'buy cpu2');
  assert(o.includes('需要先购买 CPU 升级 1'), 'CPU 2 应先买 1：' + o);
  o = run(g, 'buy ram4');
  assert(st(g).ramMax === 12, 'ram4 后 ramMax 应为 12，实际 ' + st(g).ramMax);
  o = run(g, 'buy ram4');
  assert(o.includes('已经购买过'), 'ram4 不能重复买：' + o);
  o = run(g, 'buy ram8');
  assert(st(g).ramMax === 20, 'ram8 后 ramMax 应为 20，实际 ' + st(g).ramMax);
  run(g, 'buy cpu1');
  o = run(g, 'buy cpu2');
  assert(st(g).cpuLevel === 2, 'cpuLevel 应为 2：' + st(g).cpuLevel);
  o = run(g, 'buy cpu1');
  assert(o.includes('已经拥有'), '低等级不应重复购买：' + o);
});

test('TraceKill 冻结追踪、断开后追踪清零', () => {
  const g = createGame();
  g.state.money = 5000;
  run(g, 'buy porthack'); run(g, 'buy tracekill');
  run(g, 'exe porthack 10.0.0.7'); advance(g, 3.2);
  run(g, 'connect 10.0.0.7');
  const t0 = st(g).trace;
  assert(t0 === 70, '10.0.0.7 追踪应为 70，实际 ' + t0);
  run(g, 'exe tracekill');
  advance(g, 1.1);
  assert(st(g).traceFrozen > 0, 'TraceKill 后应处于冻结状态');
  const t1 = st(g).trace;
  advance(g, 5);
  assert(st(g).trace === t1, '冻结期间追踪不应减少：' + t1 + ' → ' + st(g).trace);
  advance(g, 11);
  assert(st(g).trace < t1, '冻结结束后追踪应继续减少');
  run(g, 'disconnect');
  assert(st(g).trace === 0 && st(g).node === null, '断开后追踪应清零');
});

test('过场邮件：m5/m8/m9 解锁时收到对应邮件', () => {
  const g = createGame();
  playToVault(g);
  const s = st(g);
  assert(s.emails.some(e => e.id === 'story-m5'), '应收到 m5 过场邮件');
  assert(s.emails.some(e => e.id === 'story-m8'), '应收到 m8 过场邮件');
  assert(s.emails.some(e => e.id === 'story-m9'), '应收到 m9 过场邮件');
});

test('统计包含游戏时长', () => {
  const g = createGame();
  advance(g, 5);
  assert(Math.abs(st(g).stats.playTime - 5) < 1e-6, 'playTime 应为 5：' + st(g).stats.playTime);
  const o = run(g, 'stats');
  assert(o.includes('游戏时长'), 'stats 应输出游戏时长：' + o);
});

test('全部已读：markAllEmailsRead 清空未读', () => {
  const g = createGame();
  assert(st(g).emails.some(e => !e.read), '初始应有未读邮件');
  g.markAllEmailsRead();
  assert(st(g).emails.every(e => e.read), '全部标记后不应有未读');
  assert(run(g, 'mail').includes('未读 0'), 'mail 命令应显示未读 0');
  assert(run(g, 'mail 1').includes('欢迎'), 'mail 1 应输出第一封邮件正文');
  assert(run(g, 'mail 999').includes('没有第 999 封'), '越界编号应提示');
});

test('凭据线索：读文件后 clues 记录账号密码', () => {
  const g = createGame();
  assert(st(g).clues.length === 0, '初始不应有凭据线索');
  playToVault(g);
  const s = st(g);
  assert(s.clues.some(c => c.ip === '10.1.0.1' && c.user === 'vpnadmin' && c.pass === 'c0rp-vpn-2026'), '应记录 vpnadmin 线索：' + JSON.stringify(s.clues));
  assert(s.clues.some(c => c.ip === '10.2.0.9' && c.user === 'vault'), '应记录 vault 线索');
  const o = run(g, 'clues');
  assert(o.includes('vpnadmin') && o.includes('c0rp-vpn-2026'), 'clues 命令应输出凭据：' + o);
  assert(o.includes('corp-vpn'), 'clues 命令应带主机名：' + o);
  assert(/已知凭据（\d+）/.test(o), 'clues 标题应带数量：' + o);
  const p = run(g, 'probe 10.1.0.1');
  assert(p.includes('已知凭据') && p.includes('vpnadmin'), 'probe 应显示已知凭据：' + p);
  const bad = run(g, 'connect 10.1.0.1 -u vpnadmin -p wrong');
  assert(bad.includes('认证失败') && bad.includes('已知凭据'), '认证失败时应提示已知凭据：' + bad);
});

test('kill 终止进程释放 RAM 且不再生效', () => {
  const g = createGame();
  run(g, 'connect 10.0.0.1');
  run(g, 'cat readme.txt');
  run(g, 'disconnect');
  run(g, 'buy porthack');
  assert(st(g).owned.includes('porthack'), '应已购买 porthack');
  run(g, 'scan');
  run(g, 'exe porthack 10.0.0.7');
  assert(st(g).ramUsed > 0 && st(g).running.length === 1, 'PortHack 应在运行并占用 RAM');
  const pid = st(g).running[0].id;
  assert(run(g, 'kill 99999').includes('找不到进程'), '不存在的 PID 应提示');
  const out = run(g, 'kill ' + pid);
  assert(out.includes('已终止') && st(g).ramUsed === 0 && st(g).running.length === 0, 'kill 后应释放 RAM：' + out);
  advance(g, 30);
  assert(!st(g).nodes.find(n => n.ip === '10.0.0.7').portOpen, '被杀掉的 PortHack 不应再打开端口');
  run(g, 'exe porthack 10.0.0.7');
  run(g, 'exe porthack 10.0.0.12');
  assert(st(g).running.length === 2, '应同时运行两个进程');
  assert(run(g, 'kill all').includes('已全部释放') && st(g).ramUsed === 0, 'kill all 应释放全部 RAM');
});

test('scan 结果标注已知凭据节点', () => {
  const g = createGame();
  g.state.clues.push({ ip: '10.0.0.7', user: 'u', pass: 'p' });
  const out = run(g, 'scan');
  const line = out.split('\n').find(l => l.includes('10.0.0.7'));
  assert(line && line.includes('已知凭据'), 'scan 应标注已知凭据：' + out);
  assert(!out.split('\n').find(l => l.includes('10.0.0.1')).includes('已知凭据'), '无凭据节点不应误标');
});

test('bounce auto 自动补满已 root 跳板（优先高安全节点）', () => {
  const g = createGame();
  assert(run(g, 'bounce auto').includes('没有可加入'), '没有 root 节点时应提示');
  g.state.nodes.find(n => n.ip === '10.0.0.7').root = true;   // security 2
  g.state.nodes.find(n => n.ip === '10.0.0.12').root = true;  // security 3
  g.state.nodes.find(n => n.ip === '10.0.0.20').root = true;  // security 3
  const out = run(g, 'bounce auto');
  assert(st(g).bounces.length === 3, '应补满 3 跳');
  assert(st(g).bounces[0] !== '10.0.0.7' && st(g).bounces.includes('10.0.0.7'), '安全等级高的应优先，10.0.0.7 兜底');
  assert(out.includes('自动加入 3 个跳板'), '输出应报告自动加入数量：' + out);
  assert(run(g, 'bounce auto').includes('已满'), '已满时应提示');
  run(g, 'bounce clear');
  assert(st(g).bounces.length === 0, 'clear 后应为空');
});

console.log(`\n通过 ${passed} 项，失败 ${failed} 项`);
if (failed) process.exit(1);
