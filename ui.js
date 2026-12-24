'use strict';

(function () {
  const SAVE_KEY = 'hacknet-web-save-v2';
  const SOUND_KEY = 'hacknet-sound';
  const ENDING_KEY = 'hacknet-endings';
  let saved = null;
  let saveCorrupt = false;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      try { saved = JSON.parse(raw); } catch (e) { saveCorrupt = true; }
      if (!saved) saveCorrupt = true;
    }
  } catch (e) { saved = null; }
  const hadSave = !!saved;

  const game = createGame(saved);
  window.__hacknetGame = game;
  const $ = (id) => document.getElementById(id);
  const terminalEl = $('terminal');
  const inputEl = $('cmd');
  const promptEl = $('prompt');

  let bootDone = false;
  let currentTab = 'mail';
  let mailSel = null;
  let fileSel = null;
  const history = [];
  try {
    const rawHist = JSON.parse(localStorage.getItem('hacknet-history') || '[]');
    if (Array.isArray(rawHist)) for (const h of rawHist.slice(-50)) if (typeof h === 'string') history.push(h);
  } catch (e) {}
  let histIdx = history.length;

  // ---------- 音效（WebAudio 合成，无外部文件） ----------
  let soundOn = true;
  try { if (localStorage.getItem(SOUND_KEY) === '0') soundOn = false; } catch (e) {}
  let audioCtx = null;
  let lastAlarm = 0;
  const defaultTitle = document.title;
  let lastDocTitle = defaultTitle;

  function ac() {
    if (!soundOn) return null;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }

  function tone(freq, dur, type, gain, delay) {
    const c = ac();
    if (!c) return;
    try {
      const t0 = c.currentTime + (delay || 0);
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain || 0.04, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(c.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.03);
    } catch (e) {}
  }

  const SFX = {
    ok() { tone(660, 0.06, 'square', 0.035); tone(990, 0.08, 'square', 0.035, 0.07); },
    error() { tone(140, 0.16, 'sawtooth', 0.05); },
    scan() { tone(440, 0.05, 'sine', 0.03); tone(660, 0.05, 'sine', 0.03, 0.06); tone(880, 0.07, 'sine', 0.03, 0.12); },
    connect() { tone(520, 0.05, 'triangle', 0.04); tone(780, 0.07, 'triangle', 0.04, 0.06); },
    disconnect() { tone(600, 0.05, 'triangle', 0.04); tone(400, 0.08, 'triangle', 0.04, 0.06); },
    buy() { tone(900, 0.05, 'square', 0.03); tone(1200, 0.06, 'square', 0.03, 0.06); },
    mission() {
      tone(523, 0.09, 'triangle', 0.06);
      tone(659, 0.09, 'triangle', 0.06, 0.09);
      tone(784, 0.18, 'triangle', 0.06, 0.18);
    },
    alarm() { tone(880, 0.09, 'square', 0.045); },
    notify() { tone(740, 0.06, 'sine', 0.04); tone(880, 0.08, 'sine', 0.04, 0.08); },
    ending() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.07, i * 0.16)); },
  };

  function updateSoundButton() {
    const btn = $('sound-toggle');
    if (btn) {
      btn.textContent = soundOn ? '🔊' : '🔇';
      btn.title = soundOn ? '音效：开（点击关闭）' : '音效：关（点击开启）';
      btn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    }
  }
  const soundBtn = $('sound-toggle');
  if (soundBtn) {
    soundBtn.onclick = () => {
      soundOn = !soundOn;
      try { localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0'); } catch (e) {}
      updateSoundButton();
      if (soundOn) SFX.ok();
    };
  }
  updateSoundButton();

  const COMMANDS = [
    'help', 'scan', 'probe', 'connect', 'disconnect', 'ls', 'cat', 'download', 'rm',
    'exe', 'exes', 'ps', 'kill', 'bounce', 'bounces', 'shop', 'buy', 'missions', 'jobs',
    'accept', 'decline', 'mail', 'deliver', 'sell', 'whoami', 'stats', 'save', 'export', 'import',
    'challenges', 'hint', 'clues', 'sound', 'ping', 'pwd', 'date', 'sudo', 'cls', 'reset', 'clear',
    'version',
  ];

  function completeInput() {
    const val = inputEl.value;
    if (!val || !bootDone) return;
    const parts = val.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const prefix = parts[parts.length - 1];
    const isFirst = parts.length === 1;
    const s = game.getStatus();
    let candidates = [];
    if (isFirst) {
      candidates = COMMANDS.filter(c => c.startsWith(prefix.toLowerCase()));
    } else {
          const argCmds = ['cat', 'download', 'rm', 'probe', 'connect', 'bounce', 'exe', 'buy', 'accept', 'decline', 'deliver', 'sell', 'ping', 'kill'];
      if (argCmds.includes(cmd)) {
        let pool = [];
        if (cmd === 'cat' || cmd === 'download' || cmd === 'rm') {
          pool = s.local.map(f => f.name).concat(s.node ? s.node.files : []);
        } else if (cmd === 'probe' || cmd === 'connect' || cmd === 'bounce' || cmd === 'ping') {
          pool = s.nodes.flatMap(n => [n.ip, n.hostname]);
          if (cmd === 'bounce') pool = pool.concat(['auto', 'clear']);
        } else if (cmd === 'accept' || cmd === 'decline') {
          pool = s.offers.map(o => o.id);
        } else if (cmd === 'buy') {
          pool = game.getShop().map(i => i.id);
        } else if (cmd === 'exe') {
          pool = s.owned;
        } else if (cmd === 'kill') {
          pool = s.running.map(r => String(r.id)).concat(['all']);
        }
        candidates = [...new Set(pool)].filter(x => x.startsWith(prefix));
      }
    }
    if (!candidates.length) return;
    if (candidates.length === 1) {
      if (isFirst) inputEl.value = candidates[0] + ' ';
      else inputEl.value = parts.slice(0, -1).join(' ') + ' ' + candidates[0];
    } else {
      printLine(candidates.join('  '), 'dim');
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  function recordEnding(ending) {
    const list = [];
    try {
      const raw = JSON.parse(localStorage.getItem(ENDING_KEY) || '[]');
      if (Array.isArray(raw)) for (const e of raw) if (typeof e === 'string' && !list.includes(e)) list.push(e);
    } catch (e) {}
    if (ending && !list.includes(ending)) {
      list.push(ending);
      try { localStorage.setItem(ENDING_KEY, JSON.stringify(list)); } catch (e) {}
    }
    return list;
  }

  function saveNow() {
    if (window.__hacknetSkipSave) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(game.serialize())); } catch (e) {}
  }

  function printLine(text, cls) {
    const div = document.createElement('div');
    div.className = 'line' + (cls ? ' ' + cls : '');
    if (cls === 'cmd') {
      div.innerHTML = '<span class="prompt-mark">$</span> ' + esc(String(text).slice(2));
    } else {
      div.textContent = text;
    }
    terminalEl.appendChild(div);
    terminalEl.scrollTop = terminalEl.scrollHeight;
  }

  function flush() {
    const lines = game.drain();
    if (!lines.length) return false;
    for (const l of lines) {
      if (l.cls === 'clear') { terminalEl.innerHTML = ''; continue; }
      printLine(l.text, l.cls);
      if (l.text.includes('【结局')) SFX.ending();
      else if (l.text.includes('任务完成') || l.text.includes('挑战达成')) SFX.mission();
      else if (l.text.includes('完成：')) SFX.ok();
      else if (l.text.includes('新悬赏') || l.text.includes('新任务') || l.text.includes('发现新节点')) SFX.notify();
      else if (l.text.includes('正在扫描')) SFX.scan();
      else if (l.text.includes('已连接')) SFX.connect();
      else if (l.text.includes('已断开')) SFX.disconnect();
      else if (l.text.includes('已购买')) SFX.buy();
      else if (l.cls === 'bad') SFX.error();
      else if (/^✓/.test(l.text)) SFX.ok();
    }
    renderPanel();
    return true;
  }

  function renderStatus() {
    const s = game.getStatus();
    $('stat-money').textContent = '$' + s.money;
    $('stat-ram').textContent = `RAM ${s.ramUsed}/${s.ramMax}`;
    $('stat-cpu').textContent = `CPU Lv${s.cpuLevel}`;
    $('stat-heat').textContent = `HEAT ${s.heat}`;
    $('stat-heat').className = s.heat >= 75 ? 'hot' : s.heat >= 40 ? 'warm' : '';
    $('stat-run').textContent = s.running.length
      ? s.running.map(r => `${r.name} ${r.remain.toFixed(1)}s`).join('  ')
      : '';
    const traceEl = $('stat-trace');
    if (s.node && s.traceMax > 0) {
      const pct = Math.max(0, s.trace / s.traceMax);
      const level = pct < 0.25 ? 'low' : pct < 0.5 ? 'mid' : 'high';
      traceEl.className = 'trace active ' + level;
      traceEl.innerHTML = `<span class="trace-label">TRACE</span><span class="trace-bar"><span class="trace-fill" style="width:${(pct * 100).toFixed(1)}%"></span></span><span class="trace-time">${s.trace.toFixed(1)}s${s.traceFrozen > 0 ? ' ❄' : ''}${s.bounces.length ? ' ⇄' + s.bounces.length : ''}</span>`;
    } else {
      traceEl.className = 'trace idle';
      traceEl.textContent = 'TRACE —';
    }
    if (s.node && s.trace > 0 && s.trace <= 10) {
      const now = performance.now();
      if (now - lastAlarm > 900) {
        lastAlarm = now;
        SFX.alarm();
      }
    }
    let wantTitle = defaultTitle;
    if (s.node && s.trace > 0 && s.traceMax > 0) {
      const tag = s.trace <= 15 && (Math.floor(performance.now() / 500) % 2 === 0) ? '🚨 TRACE' : '⚠ TRACE';
      wantTitle = `${tag} ${s.trace.toFixed(0)}s · HACKNET`;
    }
    if (wantTitle !== lastDocTitle) {
      lastDocTitle = wantTitle;
      document.title = wantTitle;
    }
    const host = s.node ? s.node.hostname : 'localhost';
    promptEl.textContent = `root@${host}:~$`;
    $('stat-user').textContent = `root@${host}`;
    const endingEl = $('stat-ending');
    endingEl.textContent = s.ending ? `结局：${s.ending === 'entropy' ? '熵' : s.ending === 'nightwatch' ? '守夜人' : '独吞'}` : '';
    endingEl.className = s.ending ? 'ending-on' : '';
    const banner = $('ending-banner');
    if (s.ending) {
      const name = s.ending === 'entropy' ? '熵' : s.ending === 'nightwatch' ? '守夜人' : '独吞';
      if (banner.dataset.ending !== s.ending) {
        banner.dataset.ending = s.ending;
        const unlocked = recordEnding(s.ending);
        const list = ['entropy', 'nightwatch', 'sell']
          .map(k => (unlocked.includes(k) ? '✓' : '—') + (k === 'entropy' ? '熵' : k === 'nightwatch' ? '守夜人' : '独吞'))
          .join(' ');
        const mins = Math.floor((s.stats.playTime || 0) / 60);
        const secs = Math.floor((s.stats.playTime || 0) % 60);
        banner.innerHTML = `结局 · ${name} — 故事到此为止。已解锁结局 ${unlocked.length}/3（${list}）。评级 ${s.stats.rating} · 用时 ${mins} 分 ${secs} 秒。世界已冻结，可以自由查看，或 <button class="mini-btn" id="restart-btn">重新开始</button>（也可输入 reset confirm）`;
        const restart = $('restart-btn');
        if (restart) {
          restart.onclick = () => {
            window.__hacknetSkipSave = true;
            try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
            location.reload();
          };
        }
      }
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
      delete banner.dataset.ending;
    }
    const unread = s.emails.filter(e => !e.read).length;
    $('badge-mail').textContent = unread ? String(unread) : '';
    $('badge-missions').textContent = s.offers.length ? String(s.offers.length) : '';
    $('badge-files').textContent = s.local.length ? String(s.local.length) : '';
  }

  function renderMail(s) {
    const el = $('panel-mail');
    let html = '';
    if (!s.emails.length) {
      html = '<div class="empty">没有邮件</div>';
    } else {
      const unread = s.emails.filter(e => !e.read).length;
      if (unread) html += `<div class="mail-actions"><button class="mini-btn read-all-btn">全部已读（${unread}）</button></div>`;
      html += '<div class="mail-list">';
      for (const e of [...s.emails].reverse()) {
        html += `<div class="mail-item${e.read ? '' : ' unread'}${mailSel === e.id ? ' sel' : ''}" data-id="${esc(e.id)}" tabindex="0" role="button">
          <div class="mail-subject">${esc(e.subject)}</div>
          <div class="mail-meta">${esc(e.from)} · ${esc(e.time)}</div>
        </div>`;
      }
      html += '</div>';
      const sel = s.emails.find(e => e.id === mailSel);
      if (sel) {
        html += `<div class="mail-body">
          <div class="mail-body-title">${esc(sel.subject)}</div>
          <div class="mail-body-meta">来自 ${esc(sel.from)} · ${esc(sel.time)}</div>
          <pre class="mail-body-text">${esc(sel.body)}</pre>
        </div>`;
      }
    }
    el.innerHTML = html;
    el.querySelectorAll('.mail-item').forEach(item => {
      const open = () => {
        mailSel = item.dataset.id;
        game.markEmailRead(mailSel);
        renderPanel();
        renderStatus();
        saveNow();
      };
      item.onclick = open;
      item.onkeydown = (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); }
      };
    });
    const readAll = el.querySelector('.read-all-btn');
    if (readAll) readAll.onclick = () => { game.markAllEmailsRead(); renderPanel(); renderStatus(); saveNow(); };
  }

  function renderMissions(s) {
    const el = $('panel-missions');
    let html = '';
    const mains = s.missions.filter(m => m.kind === 'main');
    const sides = s.missions.filter(m => m.kind === 'side');
    const doneMains = mains.filter(m => m.status === 'done').length;
    html += `<h4 class="panel-h">主线与可选（已完成 ${doneMains}/${mains.length}） <button class="mini-btn hint-btn" title="查看当前主线提示">提示</button></h4>`;
    const chItems = mains.filter(m => m.bonus || m.id === 'm_ghost' || m.id === 'm8b' || m.id === 'm_hr');
    const chDone = chItems.filter(m => m.bonus ? m.bonusEarned : m.status === 'done').length;
    html += `<div class="shop-note">挑战进度 ${chDone}/${chItems.length} · 当前评级 ${s.stats.rating}</div>`;
    for (const m of mains) {
      if (m.status === 'locked') continue;
      const done = m.status === 'done';
      const declined = m.status === 'declined';
      const act = m.action === 'read' ? '读取' : m.action === 'download' ? '下载' : m.action === 'deliver' ? '交付' : '删除';
      const badge = done ? '<span class="badge done">已完成</span>'
        : declined ? '<span class="badge declined">已放弃</span>'
        : '<span class="badge active">进行中</span>';
      html += `<div class="mission${done || declined ? ' done' : ''}">
        <div class="mission-title">${esc(m.title)} ${badge}</div>
        <div class="mission-desc">${esc(m.ip)} · ${act} <code>${esc(m.file)}</code></div>
        <div class="mission-brief">${esc(m.brief)}</div>
        <div class="mission-reward">报酬 +$${m.reward}</div>
        ${m.bonus ? `<div class="mission-bonus">挑战：${esc(m.bonus.text)} +$${m.bonus.amount}${m.bonusEarned ? ' ✓' : ''}</div>` : ''}
        ${m.id === 'm10b' && !done && s.local.some(f => f.name === 'final.txt') ? `<div class="mission-actions"><button class="mini-btn deliver-btn">交付 final.txt</button></div>` : ''}
      </div>`;
    }
    const lockedCount = mains.filter(m => m.status === 'locked').length;
    if (lockedCount) html += `<div class="empty mission-locked-note">…… 还有 ${lockedCount} 个未解锁任务</div>`;
    if (sides.length) {
      html += '<h4 class="panel-h">已接悬赏</h4>';
      for (const m of sides) {
        const done = m.status === 'done';
        const failed = m.status === 'failed';
        const left = m.expiresAt != null ? `剩余 ${m.expiresAt.toFixed(1)}s` : '';
        html += `<div class="mission${done || failed ? ' done' : ''}">
          <div class="mission-title">${esc(m.id)} ${esc(m.title)} <span class="badge ${done ? 'done' : failed ? 'failed' : 'active'}">${done ? '已完成' : failed ? '已超时' : '进行中'}</span></div>
          <div class="mission-desc">${esc(m.ip)} · ${m.action === 'root' ? '获取 root 权限' : esc(m.file)}</div>
          <div class="mission-reward">报酬 +$${m.reward} ${left ? ' · ' + left : ''}</div>
        </div>`;
      }
    }
    html += '<h4 class="panel-h">悬赏板</h4>';
    if (!s.offers.length) {
      html += '<div class="empty">暂时没有可接悬赏</div>';
    } else {
      for (const o of s.offers) {
        const act = o.action === 'read' ? '读取' : o.action === 'download' ? '下载' : '删除';
        html += `<div class="mission offer">
          <div class="mission-title">${esc(o.id)} ${esc(o.title)}</div>
          <div class="mission-desc">${esc(o.ip)} · ${o.action === 'root' ? '获取 root 权限' : act + ' <code>' + esc(o.file) + '</code>'}</div>
          <div class="mission-reward">报酬 +$${o.reward} · 限时 ${o.deadline}s${o.ttl != null ? ` · 在架 ${o.ttl}s` : ''}</div>
          ${o.hint ? `<div class="offer-hint">⚠ ${esc(o.hint)}</div>` : ''}
          <div class="mission-actions">
            <button class="mini-btn accept-btn" data-id="${esc(o.id)}">接受</button>
            <button class="mini-btn decline-btn" data-id="${esc(o.id)}">拒绝</button>
          </div>
        </div>`;
      }
    }
    el.innerHTML = html;
    el.querySelectorAll('.accept-btn').forEach(btn => {
      btn.onclick = () => { game.submit('accept ' + btn.dataset.id); flush(); renderStatus(); saveNow(); };
    });
    el.querySelectorAll('.decline-btn').forEach(btn => {
      btn.onclick = () => { game.submit('decline ' + btn.dataset.id); flush(); renderStatus(); saveNow(); };
    });
    el.querySelectorAll('.deliver-btn').forEach(btn => {
      btn.onclick = () => { game.submit('deliver final.txt'); flush(); renderStatus(); saveNow(); };
    });
    const hintBtn = el.querySelector('.hint-btn');
    if (hintBtn) hintBtn.onclick = () => { game.submit('hint'); flush(); renderStatus(); saveNow(); };
  }

  function renderShop(s) {
    const el = $('panel-shop');
    const items = game.getShop();
    let html = `<div class="shop-note">余额 $${s.money} · 内存 ${s.ramUsed}/${s.ramMax} · CPU Lv${s.cpuLevel} · 声望 ${s.rep}（折扣 ${Math.round(Math.min(0.2, Math.max(0, s.rep) * 0.02) * 100)}%）</div>`;
    for (const it of items) {
      let owned;
      if (it.kind === 'program') owned = s.owned.includes(it.id);
      else if (it.kind === 'ram') owned = !!s.ramBought[it.id];
      else owned = s.cpuLevel >= Number(it.id.slice(3));
      const canBuy = !owned && s.money >= it.price;
      html += `<div class="shop-item${owned ? ' owned' : ''}">
        <div class="shop-head"><span class="shop-name">${esc(it.name)}</span><span class="shop-price">$${it.price}${it.price !== it.basePrice ? ` <s>$${it.basePrice}</s>` : ''}</span></div>
        <div class="shop-desc">${esc(it.desc)}${it.ram ? ' · 内存 ' + it.ram : ''}</div>
        <button class="buy-btn" data-id="${esc(it.id)}" ${canBuy ? '' : 'disabled'}>${owned ? '已拥有' : '购买'}</button>
      </div>`;
    }
    el.innerHTML = html;
    el.querySelectorAll('.buy-btn').forEach(btn => {
      btn.onclick = () => {
        game.submit('buy ' + btn.dataset.id);
        flush();
        renderStatus();
        saveNow();
      };
    });
  }

  function renderNetwork(s) {
    const el = $('panel-network');
    let html = `<div class="shop-note">已发现节点 · 点击「跳板」把已 root 的节点加入跳板链
      <button class="mini-btn scan-btn">扫描当前网段</button>
      ${s.node ? '<button class="mini-btn disconnect-btn">断开连接</button>' : ''}
      ${s.bounces.length ? '<button class="mini-btn bounce-clear-btn">清空跳板</button>' : ''}
    </div>`;
    const groups = {};
    for (const n of s.nodes) {
      const prefix = n.ip.split('.').slice(0, 3).join('.') + '.0/24';
      (groups[prefix] = groups[prefix] || []).push(n);
    }
    for (const prefix of Object.keys(groups).sort()) {
      html += `<h4 class="panel-h">网段 ${esc(prefix)}（${groups[prefix].length} 个已知节点）</h4>`;
      for (const n of groups[prefix]) {
        const lockText = n.lock === 'none' ? '无锁定' : `${n.lock.toUpperCase()} 锁定`;
        const status = n.portOpen ? '端口开放' : '防火墙';
        const inBounce = s.bounces.includes(n.ip);
        const knownClue = (s.clues || []).find(c => c.ip === n.ip);
        const isCur = !!(s.node && s.node.ip === n.ip);
        const runningHere = (s.running || []).filter(r => r.ip === n.ip);
        const runText = runningHere.length ? ` · 运行中: ${runningHere.map(r => `${r.name} ${r.remain.toFixed(1)}s`).join('，')}` : '';
        html += `<div class="node-item${isCur ? ' current' : ''}">
          <div class="node-head"><span><span class="node-ip">${esc(n.ip)}</span> <span class="node-host">${esc(n.hostname)}</span></span>${isCur ? '<span class="badge active">已连接</span>' : ''}</div>
          <div class="node-meta">安全 ${n.security} · ${status} · ${lockText} · 追踪 ${n.trace}s${n.root ? ' · ★已root' : ''}${knownClue ? ' · 🔑已知凭据' : ''}${runText}</div>
          <div class="node-actions">
            <button class="mini-btn probe-btn" data-ip="${esc(n.ip)}">探测</button>
            ${n.portOpen ? `<button class="mini-btn connect-btn" data-ip="${esc(n.ip)}"${knownClue ? ` data-user="${esc(knownClue.user)}" data-pass="${esc(knownClue.pass)}"` : ''}>${knownClue ? '凭据连接' : '连接'}</button>` : ''}
            ${n.root && !inBounce ? `<button class="mini-btn bounce-btn" data-ip="${esc(n.ip)}">加入跳板</button>` : ''}
            ${inBounce ? '<span class="badge active">跳板中</span>' : ''}
            ${runningHere.map(r => `<button class="mini-btn kill-run-btn" data-pid="${r.id}" title="终止进程并释放 RAM">终止 ${esc(r.name)}</button>`).join('')}
          </div>
        </div>`;
      }
    }
    el.innerHTML = html;
    el.querySelectorAll('.bounce-btn').forEach(btn => {
      btn.onclick = () => { game.submit('bounce ' + btn.dataset.ip); flush(); renderStatus(); saveNow(); };
    });
    el.querySelectorAll('.connect-btn').forEach(btn => {
      btn.onclick = () => {
        const cmd = btn.dataset.user
          ? `connect ${btn.dataset.ip} -u ${btn.dataset.user} -p ${btn.dataset.pass}`
          : 'connect ' + btn.dataset.ip;
        game.submit(cmd); flush(); renderStatus(); saveNow();
      };
    });
    el.querySelectorAll('.probe-btn').forEach(btn => {
      btn.onclick = () => { game.submit('probe ' + btn.dataset.ip); flush(); renderStatus(); saveNow(); };
    });
    el.querySelectorAll('.kill-run-btn').forEach(btn => {
      btn.onclick = () => { game.submit('kill ' + btn.dataset.pid); flush(); renderStatus(); saveNow(); };
    });
    const scanBtn = el.querySelector('.scan-btn');
    if (scanBtn) scanBtn.onclick = () => { game.submit('scan'); flush(); renderStatus(); saveNow(); };
    const discBtn = el.querySelector('.disconnect-btn');
    if (discBtn) discBtn.onclick = () => { game.submit('disconnect'); flush(); renderStatus(); saveNow(); };
    const bcBtn = el.querySelector('.bounce-clear-btn');
    if (bcBtn) bcBtn.onclick = () => { game.submit('bounce clear'); flush(); renderStatus(); saveNow(); };
  }

  function renderFiles(s) {
    const el = $('panel-files');
    let html = '';
    if (!s.local.length) {
      html = '<div class="empty">本地还没有下载的文件。连接节点后用 download &lt;文件名&gt; 下载。</div>';
    } else {
      for (const f of s.local) {
        const open = fileSel === f.name;
        html += `<div class="file-item">
          <div class="file-head" data-name="${esc(f.name)}"><span>${esc(f.name)}</span><span class="file-from">来自 ${esc(f.from)} <button class="mini-btn del-file-btn" data-name="${esc(f.name)}" title="删除本地文件">删除</button></span></div>
          ${open ? `<pre class="file-content">${esc(f.content)}</pre>` : ''}
        </div>`;
      }
    }
    html += '<h4 class="panel-h">已知凭据</h4>';
    if (!s.clues || !s.clues.length) {
      html += '<div class="empty">读取文件时发现的账号密码会显示在这里。</div>';
    } else {
      for (const c of s.clues) {
        const node = (s.nodes || []).find(n => n.ip === c.ip);
        html += `<div class="clue-item" data-ip="${esc(c.ip)}" data-user="${esc(c.user)}" data-pass="${esc(c.pass)}" title="点击填入连接命令" tabindex="0" role="button"><code>${esc(c.ip)}</code>${node ? ' ' + esc(node.hostname) : ''} ${esc(c.user)} / ${esc(c.pass)}</div>`;
      }
    }
    el.innerHTML = html;
    el.querySelectorAll('.file-head').forEach(h => {
      h.onclick = () => { fileSel = fileSel === h.dataset.name ? null : h.dataset.name; renderPanel(); };
    });
    el.querySelectorAll('.del-file-btn').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        game.submit('rm ~' + btn.dataset.name);
        if (fileSel === btn.dataset.name) fileSel = null;
        flush();
        renderStatus();
        saveNow();
      };
    });
    el.querySelectorAll('.clue-item').forEach(item => {
      const fill = () => {
        inputEl.value = `connect ${item.dataset.ip} -u ${item.dataset.user} -p ${item.dataset.pass}`;
        inputEl.focus();
      };
      item.onclick = fill;
      item.onkeydown = (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fill(); }
      };
    });
  }

  const HELP_HTML = `
    <div class="help">
      <h4>基本流程</h4>
      <ol>
        <li><code>scan</code> 扫描当前网段，<code>probe &lt;ip 或主机名&gt;</code> 查看节点详情</li>
        <li><code>connect &lt;ip 或主机名&gt;</code> 连接节点（有防火墙先用 <code>exe porthack &lt;ip&gt;</code>）</li>
        <li>需要 root 时用对应程序破解端口，或 <code>connect &lt;ip&gt; -u 用户 -p 密码</code> 用找到的凭据</li>
        <li><code>ls</code> / <code>cat &lt;文件&gt;</code> / <code>download &lt;文件&gt;</code> / <code>rm &lt;文件&gt;</code>；连接时用 <code>~</code> 访问本地文件（如 <code>cat ~final.txt</code>）</li>
        <li><code>disconnect</code> 断开连接，停止追踪</li>
      </ol>
      <h4>新机制</h4>
      <ul>
        <li><b>跳板</b>：<code>bounce &lt;ip&gt;</code>（该节点需已 root）或 <code>bounce auto</code>（自动按安全等级补满已 root 跳板），每跳追踪时间 ×1.5，最多 3 跳；<code>bounce clear</code> 清除。</li>
        <li><b>通缉度 HEAT</b>：追踪超时 +20、破解节点 +3×安全等级、悬赏超时 +5；每 25 秒自然 -1；通缉度越高追踪消耗越快（每 25 点 +10%，最多 +50%）；满 100 会被查抄（损失 25% 资金、全部节点重置、通缉度回到 40）。</li>
        <li><b>程序</b>：PortHack 开端口；SSHCrack / FTPBounce / SQL_Inject 破解对应锁定；TraceKill 冻结追踪 15 秒；LogWiper 让通缉度 -20。</li>
        <li><b>悬赏</b>：<code>jobs</code> 查看、<code>accept &lt;id&gt;</code> 接受、<code>decline &lt;id&gt;</code> 拒绝；同时最多 2 个，限时未完成会失败；未接受的悬赏 180 秒后过期。</li>
        <li><b>线索</b>：文件里可能写着别的节点 IP 和登录凭据，读文件会标记「发现新节点」。</li>
        <li><b>挑战奖励</b>：m2 使用跳板 +$300；m6 及之后用凭据登录且未破解节点 +$500（m10 各 +$1000）。</li>
        <li><b>统计</b>：<code>stats</code> 查看累计收入、支出、损失、完成数与查抄次数。</li>
        <li><b>挑战清单</b>：<code>challenges</code> 查看挑战奖励与可选任务完成情况。</li>
        <li><b>结局</b>：最终在金库 10.2.0.9 有 3 个选择——删除 evidence.dat（熵）、下载 final.txt 后 <code>deliver final.txt</code>（守夜人）、<code>sell final.txt</code>（独吞）。</li>
        <li><b>存档</b>：自动保存到浏览器本地；<code>save</code> 手动保存；<code>export</code> / <code>import</code> 导出与导入 JSON 存档；<code>reset confirm</code> 清档重来。</li>
      </ul>
      <h4>进阶提示</h4>
      <ul>
        <li>扫描 <code>10.0.0.0/24</code> 可能有意外发现；某些文件里的备注会引向隐藏节点。</li>
        <li>用凭据登录不涨通缉度，还能拿挑战奖励；破解过的节点不再算「未破解」。</li>
        <li>通缉度越高追踪越快，满 100 会被查抄；买 LogWiper 可以降通缉度。</li>
        <li>追踪剩余 10 秒会警告；TraceKill 可以冻结 15 秒，跳板链能延长追踪时间。</li>
        <li>文件面板的「已知凭据」条目可以点击，自动把 <code>connect &lt;ip&gt; -u 用户 -p 密码</code> 填进输入框。</li>
      </ul>
      <h4>常见问题</h4>
      <ul>
        <li><b>怎么停止追踪？</b>输入 <code>disconnect</code>；TraceKill 可冻结 15 秒，跳板链能延长追踪时间。</li>
        <li><b>钱不够？</b>完成主线自动结算；在悬赏板接支线（<code>jobs</code> / <code>accept &lt;id&gt;</code>）；钱花光了就接家庭路由器 <code>10.0.0.1</code> 的小活（$150–$249，不需要程序）；卡关输入 <code>hint</code>。</li>
        <li><b>被查抄了？</b>损失 25% 资金、节点权限重置、通缉度回到 40；重新 <code>exe porthack</code> 打开端口即可继续。</li>
        <li><b>通缉度太高？</b>等它每 25 秒 -1，或购买 LogWiper 后 <code>exe logwipe</code>（-20）。</li>
        <li><b>想重来 / 备份？</b><code>reset confirm</code> 清档；<code>export</code> / <code>import</code> 导出与恢复 JSON 存档。</li>
        <li><b>结局评级怎么算？</b>按挑战与可选目标的完成比例：≥80% 为 S，≥60% 为 A，≥35% 为 B，其余为 C；完成情况可用 <code>challenges</code> 查看。</li>
      </ul>
      <h4>命令</h4>
      <ul>
        <li><code>help</code> · <code>scan</code> · <code>probe &lt;ip&gt;</code> · <code>connect &lt;ip&gt; [-u 用户 -p 密码]</code> · <code>disconnect</code></li>
        <li><code>ls</code> · <code>cat &lt;file&gt;</code> · <code>download &lt;file&gt;</code> · <code>rm &lt;file&gt;</code></li>
        <li><code>exe &lt;程序&gt; [参数]</code> · <code>exes</code> · <code>ps</code> · <code>kill &lt;PID|all&gt;</code> · <code>bounce &lt;ip&gt;|auto|clear</code> · <code>bounces</code> · <code>stats</code></li>
        <li><code>shop</code> · <code>buy &lt;id&gt;</code> · <code>missions</code> · <code>jobs</code> · <code>accept &lt;id&gt;</code> · <code>decline &lt;id&gt;</code></li>
        <li><code>mail [编号]</code> · <code>deliver final.txt</code> · <code>sell final.txt</code> · <code>whoami</code> · <code>stats</code> · <code>challenges</code> · <code>hint</code> · <code>clues</code> · <code>sound</code> · <code>version</code> · <code>save</code> · <code>export</code> · <code>import</code> · <code>clear</code></li>
        <li>快捷键：<code>Tab</code> 补全 · <code>↑/↓</code> 历史 · <code>Ctrl+L</code> 清屏 · <code>Alt+1~6</code> 切换右侧页签</li>
      </ul>
    </div>`;

  function renderPanel() {
    const s = game.getStatus();
    if (currentTab === 'mail') renderMail(s);
    else if (currentTab === 'missions') renderMissions(s);
    else if (currentTab === 'shop') renderShop(s);
    else if (currentTab === 'network') renderNetwork(s);
    else if (currentTab === 'files') renderFiles(s);
    else if (currentTab === 'help') $('panel-help').innerHTML = HELP_HTML;
  }

  function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('#tabs button').forEach(b => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== 'panel-' + tab));
    renderPanel();
    if (bootDone) inputEl.focus();
  }

  document.querySelectorAll('#tabs button').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });

  // Alt+1..6 快速切换右侧页签
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const idx = ['1', '2', '3', '4', '5', '6'].indexOf(e.key);
    if (idx < 0) return;
    const btns = document.querySelectorAll('#tabs button');
    if (!btns[idx]) return;
    e.preventDefault();
    switchTab(btns[idx].dataset.tab);
  });

  inputEl.addEventListener('keydown', (e) => {
    if (!bootDone) return;
    if (e.isComposing) return;
    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      terminalEl.innerHTML = '';
      return;
    }
    if (e.key === 'Escape') {
      inputEl.value = '';
      return;
    }
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
      const sel = window.getSelection ? window.getSelection().toString() : '';
      if (!sel && inputEl.value) {
        e.preventDefault();
        inputEl.value = '';
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = inputEl.value;
      inputEl.value = '';
      if (v.trim()) {
        history.push(v.trim());
        histIdx = history.length;
        try { localStorage.setItem('hacknet-history', JSON.stringify(history.slice(-50))); } catch (e) {}
      }
      const cmdLine = v.trim();
      if (cmdLine === 'sound') {
        soundOn = !soundOn;
        try { localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0'); } catch (err) {}
        updateSoundButton();
        printLine('$ ' + cmdLine, 'cmd');
        printLine(soundOn ? '✓ 音效已开启。' : '✓ 音效已关闭。', 'good');
        if (soundOn) SFX.ok();
        return;
      }
      if (cmdLine === 'export') {
        const data = JSON.stringify(game.serialize());
        const blob = new Blob([data], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'hacknet-save-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        game.submit('export');
        flush();
        renderStatus();
        saveNow();
        return;
      }
      if (cmdLine === 'import') {
        game.submit('import');
        flush();
        renderStatus();
        const picker = $('import-file');
        if (picker) picker.click();
        return;
      }
      if (v.trim() === 'reset confirm') {
        window.__hacknetSkipSave = true;
        try { localStorage.removeItem(SAVE_KEY); } catch (err) {}
        location.reload();
        return;
      }
      SFX.ok();
      game.submit(v);
      flush();
      renderStatus();
      saveNow();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (histIdx > 0) {
        histIdx--;
        inputEl.value = history[histIdx] || '';
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx < history.length - 1) {
        histIdx++;
        inputEl.value = history[histIdx] || '';
      } else {
        histIdx = history.length;
        inputEl.value = '';
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      completeInput();
    }
  });

  $('terminal-wrap').addEventListener('click', () => {
    if (bootDone) inputEl.focus();
  });

  const importInput = $('import-file');
  if (importInput) {
    importInput.addEventListener('change', () => {
      const file = importInput.files && importInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result));
          if (!data || !Array.isArray(data.nodes)) throw new Error('存档格式不正确');
          window.__hacknetSkipSave = true;
          localStorage.setItem(SAVE_KEY, JSON.stringify(data));
          location.reload();
        } catch (err) {
          printLine('✗ 导入失败：' + err.message, 'bad');
          SFX.error();
        }
      };
      reader.readAsText(file);
      importInput.value = '';
    });
  }

  async function boot() {
    const lines = [
      ['HACKNET OS v2.0.0 — 启动中...', 'dim'],
      ['[ OK ] 初始化内核', 'good'],
      ['[ OK ] 挂载 /dev/net', 'good'],
      ['[ OK ] 启动 Hacknet 守护进程', 'good'],
      ['[ OK ] 建立安全隧道', 'good'],
      ['[ OK ] 用户 root 已登录', 'good'],
      ['────────────────────────────────', 'dim'],
      ['欢迎来到 HackNet 2.0。', 'info'],
      ['输入 help 查看命令，输入 scan 扫描网络。', 'dim'],
    ];
    if (hadSave) {
      const s = game.getStatus();
      const doneCount = s.missions.filter(m => m.kind === 'main' && m.status === 'done').length;
      lines.push([`✓ 已恢复上次进度：余额 $${s.money}，主线已完成 ${doneCount} 个。`, 'good']);
    }
    if (saveCorrupt) lines.push(['⚠ 上次存档读取失败，已开始新游戏。', 'warn']);
    for (const [text, cls] of lines) {
      printLine(text, cls);
      await sleep(120);
    }
    bootDone = true;
    inputEl.disabled = false;
    inputEl.focus();
  }

  let last = performance.now();
  let saveTimer = 0;
  let panelTimer = 0;
  function loop(now) {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    game.tick(dt);
    flush();
    renderStatus();
    saveTimer += dt;
    if (saveTimer >= 2) {
      saveTimer = 0;
      saveNow();
    }
    panelTimer += dt;
    if (panelTimer >= 1) {
      panelTimer = 0;
      if (currentTab === 'missions') {
        const s = game.getStatus();
        if (s.offers.length || s.missions.some(m => m.kind === 'side' && m.status === 'active')) {
          const el = $('panel-missions');
          const top = el.scrollTop;
          renderPanel();
          el.scrollTop = top;
        }
      } else if (currentTab === 'network') {
        const s = game.getStatus();
        if (s.running.length) {
          const el = $('panel-network');
          const top = el.scrollTop;
          renderPanel();
          el.scrollTop = top;
        }
      }
    }
    requestAnimationFrame(loop);
  }

  renderPanel();
  renderStatus();
  requestAnimationFrame(loop);
  boot();
  window.addEventListener('beforeunload', saveNow);
})();
