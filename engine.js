'use strict';

/* ============================================================
 *  HackNet Web 2.0 — 核心引擎（纯逻辑，无 DOM 依赖，可在 Node 中测试）
 *  设计参考：Hacknet（追踪/任务/分支）、Uplink（多跳跳板）、Grey Hack（程序化悬赏）
 * ============================================================ */

const PROGRAMS = {
  porthack:  { id: 'porthack',  name: 'PortHack',   ram: 2, price: 300,  duration: 3, desc: '打开目标节点的防火墙端口' },
  sshcrack:  { id: 'sshcrack',  name: 'SSHCrack',   ram: 3, price: 500,  duration: 3, desc: '破解 SSH 端口，获取 root 权限' },
  ftpbounce: { id: 'ftpbounce', name: 'FTPBounce',  ram: 2, price: 400,  duration: 3, desc: '破解 FTP 端口，获取 root 权限' },
  sqlinject: { id: 'sqlinject', name: 'SQL_Inject', ram: 4, price: 700,  duration: 3, desc: '破解 SQL 端口，获取 root 权限' },
  tracekill: { id: 'tracekill', name: 'TraceKill',  ram: 2, price: 1000, duration: 1, desc: '冻结追踪计时 15 秒' },
  logwipe:   { id: 'logwipe',   name: 'LogWiper',   ram: 2, price: 1500, duration: 2, desc: '清除入侵日志，通缉度 -20' },
};

const LOCK_PROGRAM = { ssh: 'sshcrack', ftp: 'ftpbounce', sql: 'sqlinject' };
const LOCK_NAME = { ssh: 'SSH', ftp: 'FTP', sql: 'SQL' };
const CRACK_PROGRAMS = new Set(['sshcrack', 'ftpbounce', 'sqlinject']);
const CPU_MULT = [1, 0.75, 0.55, 0.4];
const MAX_BOUNCES = 3;
const BOUNCE_MULT = 0.5;
const MAX_SIDE_ACTIVE = 2;
const MAX_OFFERS = 3;

const UPGRADE_DEFS = [
  { id: 'ram4', kind: 'ram', name: 'RAM 升级 +4', price: 1500, desc: '永久增加 4 点内存' },
  { id: 'ram8', kind: 'ram', name: 'RAM 升级 +8', price: 3000, desc: '永久增加 8 点内存' },
  { id: 'cpu1', kind: 'cpu', name: 'CPU 升级 I', price: 1200, desc: '程序运行时间 -25%' },
  { id: 'cpu2', kind: 'cpu', name: 'CPU 升级 II', price: 2400, desc: '程序运行时间 -45%' },
  { id: 'cpu3', kind: 'cpu', name: 'CPU 升级 III', price: 3600, desc: '程序运行时间 -60%' },
];

const NODE_DEFS = [
  {
    ip: '10.0.0.1', hostname: 'home-router', owner: '家庭路由器', security: 1,
    firewall: false, lock: 'none', trace: 90, known: true, creds: [],
    files: [
      { name: 'readme.txt', secret: false, content: '欢迎来到 HackNet 2.0。\n这是你的第一个目标节点。\n\n主线任务会自动进入「进行中」，完成条件后自动结算。\n悬赏（支线）需要在「任务」面板或终端 accept <id> 接受。' },
      { name: 'wifi.cfg', secret: false, content: 'SSID: HomeNet_5G\nPASS: ********' },
    ],
  },
  {
    ip: '10.0.0.7', hostname: 'corp-gateway', owner: '公司网关', security: 2,
    firewall: true, lock: 'ssh', trace: 70, known: true, creds: [],
    files: [
      { name: 'secret.txt', secret: true, content: '机密文件 #A-07\n\n季度财报（草稿）\n……\n\n附注：邮件中继 10.0.0.30 存有通信备份。', reveals: ['10.0.0.30'] },
      { name: 'notes.txt', secret: false, content: '运维笔记：\n- 10.0.0.12 日志服务器使用 FTP 端口\n- 10.0.0.20 数据库使用 SQL 端口' },
    ],
  },
  {
    ip: '10.0.0.12', hostname: 'log-server', owner: '日志服务器', security: 3,
    firewall: true, lock: 'ftp', trace: 60, known: true, creds: [],
    files: [
      { name: 'access.log', secret: false, content: '10.0.0.7 - - [23/Dec/2026:09:12:01] "GET /admin HTTP/1.1" 200\n10.0.0.20 - - [23/Dec/2026:09:13:44] "POST /login HTTP/1.1" 302\n...' },
      { name: 'log.txt', secret: true, content: '入侵痕迹记录：\n2026-12-23 09:15:02 来自 10.0.0.99 的异常连接\n\n备注：公司 VPN 入口 10.1.0.1，内网文件服务器 10.1.0.5。', reveals: ['10.1.0.1', '10.1.0.5'] },
      { name: 'cron.log', secret: false, content: '03:00 backup.sh 已执行\n03:05 日志同步到 10.1.0.5 ...\n03:06 同步完成（0 errors）' },
    ],
  },
  {
    ip: '10.0.0.20', hostname: 'database', owner: '数据库服务器', security: 3,
    firewall: true, lock: 'sql', trace: 60, known: true, creds: [],
    files: [
      { name: 'config.ini', secret: false, content: '[db]\nhost=10.0.0.20\nport=1433\nuser=admin\npassword=********' },
      { name: 'users.db', secret: true, content: 'user_id|name|hash\n1|admin|e10adc3949ba59abbe56e057f20f883e\n2|guest|098f6bcd4621d373cade4e832627b4f6\n\n-- 备注：VPN 账户 vpnadmin / c0rp-vpn-2026', reveals: ['10.1.0.1'], creds: [{ ip: '10.1.0.1', user: 'vpnadmin', pass: 'c0rp-vpn-2026' }] },
    ],
  },
  {
    ip: '10.0.0.30', hostname: 'mail-relay', owner: '邮件中继', security: 2,
    firewall: true, lock: 'none', trace: 75, known: false, creds: [],
    files: [
      { name: 'mail_spool.txt', secret: false, content: '收件箱备份：\n- 10.1.0.9 公司数据库（SQL）\n- 10.1.0.5 文件服务器（FTP）\n- 10.1.0.1 公司 VPN 入口（SSH）', reveals: ['10.1.0.9', '10.1.0.5', '10.1.0.1'] },
    ],
  },
  {
    ip: '10.0.0.99', hostname: 'ghost', owner: '幽灵节点', security: 3,
    firewall: true, lock: 'ssh', trace: 55, known: false, creds: [],
    files: [
      { name: 'ghost.log', secret: true, content: '我是上一个接活的人。\n\n别相信任何人——守夜人和熵都只是想要那份证据。\n金库 10.2.0.9 的钥匙藏在 10.1.0.9 的备份里，黑门 10.2.0.1 是他们的中转站。\n\n如果你看到这条记录，说明你已经比我走得远了。\n\n——幽灵', reveals: ['10.2.0.1'] },
      { name: 'note.txt', secret: false, content: '跳板（bounce）能把追踪时间拉长；\n凭据登录不会触发警报，也不会被追查。' },
    ],
  },
  {
    ip: '10.1.0.1', hostname: 'corp-vpn', owner: '公司 VPN 入口', security: 4,
    firewall: true, lock: 'ssh', trace: 30, known: false, creds: [{ user: 'vpnadmin', pass: 'c0rp-vpn-2026' }],
    files: [
      { name: 'vpn_keys.txt', secret: true, content: 'VPN 密钥清单：\n10.1.0.5 FTP 账户: filesvc / pr0j3ct-x', reveals: ['10.1.0.5'], creds: [{ ip: '10.1.0.5', user: 'filesvc', pass: 'pr0j3ct-x' }] },
      { name: 'audit.txt', secret: false, content: '审计日志：一切正常（他们总是这么写）。' },
    ],
  },
  {
    ip: '10.1.0.5', hostname: 'corp-files', owner: '公司文件服务器', security: 4,
    firewall: true, lock: 'ftp', trace: 30, known: false, creds: [{ user: 'filesvc', pass: 'pr0j3ct-x' }],
    files: [
      { name: 'project_x.txt', secret: true, content: '项目 X：……\n\n数据库 10.1.0.9 的 SQL 账户: dbadmin / x-9f3k2', reveals: ['10.1.0.9'], creds: [{ ip: '10.1.0.9', user: 'dbadmin', pass: 'x-9f3k2' }] },
      { name: 'payroll.xls', secret: true, content: '（二进制表格内容省略）\n\n-- 备注：人事服务器 10.1.0.15 的 FTP 账户 hr / w3lc0me-hr', reveals: ['10.1.0.15'], creds: [{ ip: '10.1.0.15', user: 'hr', pass: 'w3lc0me-hr' }] },
    ],
  },
  {
    ip: '10.1.0.15', hostname: 'hr-server', owner: '人事服务器', security: 4,
    firewall: true, lock: 'ftp', trace: 30, known: false, creds: [{ user: 'hr', pass: 'w3lc0me-hr' }],
    files: [
      { name: 'bonus_plan.txt', secret: true, content: '年终奖方案（草稿）：\n……\n\n附注：黑门 10.2.0.1 的登录 gatekeeper / bl4ckg8 也在这份表里。', reveals: ['10.2.0.1'], creds: [{ ip: '10.2.0.1', user: 'gatekeeper', pass: 'bl4ckg8' }] },
      { name: 'employees.csv', secret: false, content: 'name,dept\n…,…' },
    ],
  },
  {
    ip: '10.1.0.9', hostname: 'corp-db', owner: '公司数据库', security: 4,
    firewall: true, lock: 'sql', trace: 25, known: false, creds: [{ user: 'dbadmin', pass: 'x-9f3k2' }],
    files: [
      { name: 'employees.db', secret: true, content: 'employee_id|name|dept\n...\n\n-- 黑门节点 10.2.0.1 的登录: gatekeeper / bl4ckg8', reveals: ['10.2.0.1'], creds: [{ ip: '10.2.0.1', user: 'gatekeeper', pass: 'bl4ckg8' }] },
      { name: 'backup_keys.txt', secret: true, content: '10.2.0.9 金库 SQL 账户: vault / 7r4p-d00r', reveals: ['10.2.0.9'], creds: [{ ip: '10.2.0.9', user: 'vault', pass: '7r4p-d00r' }] },
      { name: 'readme_dba.txt', secret: false, content: 'DBA 交接清单：\n- 黑门 10.2.0.1 的 gatekeeper 凭据在 employees.db 的备注里\n- 金库 10.2.0.9 的备份每周五同步\n- 别在审计期间动 audit 表' },
    ],
  },
  {
    ip: '10.2.0.1', hostname: 'blackgate', owner: '黑门', security: 5,
    firewall: true, lock: 'ssh', trace: 20, known: false, creds: [{ user: 'gatekeeper', pass: 'bl4ckg8' }],
    files: [
      { name: 'gate.txt', secret: true, content: '黑门说明：\n证据保存在金库 10.2.0.9。\n守夜人与熵都在找它。', reveals: ['10.2.0.9'] },
      { name: 'roster.txt', secret: false, content: '守夜人：3 人\n熵：2 人\n……谁在给谁打工？' },
    ],
  },
  {
    ip: '10.2.0.9', hostname: 'vault', owner: '金库', security: 5,
    firewall: true, lock: 'sql', trace: 15, known: false, creds: [{ user: 'vault', pass: '7r4p-d00r' }],
    files: [
      { name: 'evidence.dat', secret: true, content: '证据文件：\n记录着某次入侵的全部日志。\n熵希望它消失，守夜人希望它公开。' },
      { name: 'final.txt', secret: true, content: '核心真相：……\n\n你可以把它交给守夜人（下载并交付），\n也可以卖给黑市（下载后输入 sell final.txt）。' },
      { name: 'manifest.txt', secret: false, content: '金库清单：\n- evidence.dat（只读）\n- final.txt（只读）\n- 别碰这两个文件，除非你知道自己在做什么。' },
    ],
  },
];

const MAIN_MISSIONS = [
  { id: 'm1', title: '初次接触', ip: '10.0.0.1', file: 'readme.txt', action: 'read', reward: 800, unlocks: ['m2'], brief: '连接 10.0.0.1，读取 readme.txt。' },
  { id: 'm2', title: '机密文件', ip: '10.0.0.7', file: 'secret.txt', action: 'read', reward: 1200, unlocks: ['m3', 'm4', 'm5'], bonus: { type: 'bounce', amount: 300, text: '使用至少 1 个跳板' }, brief: '从 10.0.0.7 读取 secret.txt。需要打开防火墙并破解 SSH（或找到登录凭据）。' },
  { id: 'm3', title: '清除日志', ip: '10.0.0.12', file: 'log.txt', action: 'delete', reward: 1500, unlocks: [], brief: '删除 10.0.0.12 上的 log.txt。该节点使用 FTP 锁定。' },
  { id: 'm4', title: '数据库渗透', ip: '10.0.0.20', file: 'users.db', action: 'read', reward: 2000, unlocks: [], brief: '从 10.0.0.20 读取 users.db。该节点使用 SQL 锁定。' },
  { id: 'm5', title: '邮件中继', ip: '10.0.0.30', file: 'mail_spool.txt', action: 'read', reward: 1000, unlocks: ['m6'], brief: '读取 10.0.0.30 上的 mail_spool.txt。' },
  { id: 'm6', title: '公司 VPN', ip: '10.1.0.1', file: 'vpn_keys.txt', action: 'read', reward: 2500, unlocks: ['m7'], bonus: { type: 'nocrack', amount: 500, text: '不使用破解程序（用凭据登录）' }, brief: '从 10.1.0.1 读取 vpn_keys.txt。' },
  { id: 'm7', title: '项目 X', ip: '10.1.0.5', file: 'project_x.txt', action: 'read', reward: 3000, unlocks: ['m8'], bonus: { type: 'nocrack', amount: 500, text: '不使用破解程序（用凭据登录）' }, brief: '从 10.1.0.5 读取 project_x.txt。' },
  { id: 'm8', title: '员工数据库', ip: '10.1.0.9', file: 'employees.db', action: 'read', reward: 3500, unlocks: ['m9', 'm8b'], bonus: { type: 'nocrack', amount: 500, text: '不使用破解程序（用凭据登录）' }, brief: '从 10.1.0.9 读取 employees.db。' },
  { id: 'm8b', title: '黑门', ip: '10.2.0.1', file: 'gate.txt', action: 'read', reward: 2000, unlocks: [], bonus: { type: 'nocrack', amount: 500, text: '不使用破解程序（用凭据登录）' }, brief: '从 10.2.0.1 读取 gate.txt。黑门的凭据藏在 10.1.0.9 的员工数据库里。' },
  { id: 'm9', title: '备份密钥', ip: '10.1.0.9', file: 'backup_keys.txt', action: 'read', reward: 3000, unlocks: ['m10a', 'm10b'], bonus: { type: 'nocrack', amount: 500, text: '不使用破解程序（用凭据登录）' }, brief: '从 10.1.0.9 读取 backup_keys.txt。' },
  { id: 'm10a', title: '熵的委托', ip: '10.2.0.9', file: 'evidence.dat', action: 'delete', reward: 8000, faction: 'entropy', bonus: { type: 'nocrack', amount: 1000, text: '不使用破解程序（用凭据登录）' }, brief: '删除 10.2.0.9 上的 evidence.dat，让证据消失。' },
  { id: 'm10b', title: '守夜人的委托', ip: '10.2.0.9', file: 'final.txt', action: 'deliver', reward: 8000, faction: 'nightwatch', bonus: { type: 'nocrack', amount: 1000, text: '不使用破解程序（用凭据登录）' }, brief: '从 10.2.0.9 下载 final.txt，然后输入 deliver final.txt 交给守夜人。' },
  { id: 'm_ghost', title: '幽灵的遗产', ip: '10.0.0.99', file: 'ghost.log', action: 'read', reward: 1500, unlocks: [], brief: '读取 10.0.0.99 上的 ghost.log。扫描 10.0.0.0/24 网段会发现这个幽灵节点。' },
  { id: 'm_hr', title: '人事档案', ip: '10.1.0.15', file: 'bonus_plan.txt', action: 'read', reward: 1800, unlocks: [], bonus: { type: 'nocrack', amount: 500, text: '不使用破解程序（用凭据登录）' }, brief: '读取 10.1.0.15 上的 bonus_plan.txt。线索来自 10.1.0.5 的 payroll.xls。' },
];

const WELCOME_BODY = [
  '欢迎，root。',
  '',
  '这里是 HackNet 2.0——一个终端黑客模拟游戏。',
  '',
  '基本流程：',
  '1. scan 扫描当前网段，probe <ip> 查看节点详情',
  '2. connect <ip> 连接节点（有防火墙先 exe porthack <ip>）',
  '3. 需要 root 时用对应程序破解端口，或 connect <ip> -u 用户 -p 密码 使用找到的凭据',
  '4. ls / cat / download / rm 操作文件',
  '5. disconnect 断开连接，停止追踪',
  '',
  '新机制：',
  '· 跳板：bounce <ip>（需要该节点已 root），每跳让追踪时间 ×1.5，最多 3 跳',
  '· 通缉度 HEAT：追踪超时会涨，涨满 100 会被查抄（损失 25% 资金、节点重置）',
  '· 悬赏：jobs 查看、accept <id> 接受、decline <id> 拒绝（同时最多 2 个）',
  '· 线索：文件里可能藏着其他节点的 IP 和登录凭据（clues 查看）',
  '· 存档：自动保存到浏览器本地；save 手动保存，reset confirm 清档重来',
  '· 终端：Tab 补全命令与参数，↑/↓ 翻历史，Ctrl+L 清屏，Alt+1~6 切换页签，help 查看全部命令',
  '',
  '主线任务自动进行，完成条件后自动结算并解锁后续。',
  '最终有 3 个结局，取决于你在金库 10.2.0.9 的选择。',
  '',
  '祝你好运。',
].join('\n');

const STORY_EMAILS = {
  m5: {
    from: 'ops@corp',
    subject: '【内部】邮件中继迁移通知',
    body: [
      '各位同事：',
      '邮件中继 10.0.0.30 的通信备份已完成迁移，原邮件服务器日志将保留 7 天。',
      'VPN 登录入口已更新为 10.1.0.1，账户信息见数据库服务器 10.0.0.20 的 users.db。',
      '请勿将凭据写在便签上。',
      '',
      '—— 运维部',
    ].join('\n'),
  },
  m6: {
    from: 'watch@nightwatch',
    subject: '【匿名】给你的提醒',
    body: [
      '你在邮件中继里看到的东西不是全部。',
      '公司 VPN 10.1.0.1 后面还有两层：文件服务器 10.1.0.5 和数据库 10.1.0.9。',
      '他们的员工把凭据写在便签上，然后贴进了服务器里——用凭据登录不会触发警报。',
      '',
      '——守夜人',
    ].join('\n'),
  },
  m10a: {
    from: 'entropy@darknet',
    subject: '【委托】金库 10.2.0.9',
    body: [
      '证据文件 evidence.dat 必须消失。',
      '删掉它，你会拿到 $8000。',
      '如果你选择另一条路，我们也不会拦你。',
      '',
      '——熵',
    ].join('\n'),
  },
  m10b: {
    from: 'nightwatch@darknet',
    subject: '【委托】把真相交给我们',
    body: [
      '下载金库里的 final.txt，然后输入 deliver final.txt 交给我们。',
      '真相不应该被埋葬。',
      '',
      '——守夜人',
    ].join('\n'),
  },
  m8: {
    from: 'watch@nightwatch',
    subject: '【匿名】黑门',
    body: [
      '10.2.0.1 是他们的中转站，我们叫它黑门。',
      '守门人 gatekeeper 的凭据就写在 10.1.0.9 的员工数据库里。',
      '黑门后面就是金库。你可以选择绕过去，也可以先看看他们在做什么。',
      '',
      '—— 守夜人',
    ].join('\n'),
  },
  m9: {
    from: 'entropy@darknet',
    subject: '【匿名】最后的钥匙',
    body: [
      'backup_keys.txt 里的 vault 账户能打开 10.2.0.9。',
      '你已经在门口了。接下来，删掉证据，或者把真相交给别人——都由你决定。',
      '',
      '—— 熵',
    ].join('\n'),
  },
};

const MISSION_HINTS = {
  m1: '连接 10.0.0.1（无防火墙），cat readme.txt 后 disconnect。',
  m2: '买 PortHack 打开 10.0.0.7 的端口，再买 SSHCrack 破解 SSH；或者从别的节点找到登录凭据。',
  m3: '买 FTPBounce 破解 10.0.0.12 的 FTP 锁定，然后 rm log.txt。',
  m4: '买 SQL_Inject 破解 10.0.0.20 的 SQL 锁定，然后 cat users.db。',
  m5: '10.0.0.30 只需 PortHack 打开防火墙，连接后 cat mail_spool.txt。',
  m6: '10.1.0.1 的 SSH 凭据 vpnadmin 在 10.0.0.20 的 users.db 里；也可以直接用 SSHCrack 破解。',
  m7: '10.1.0.5 的 FTP 凭据 filesvc 在 10.1.0.1 的 vpn_keys.txt 里。',
  m8: '10.1.0.9 的 SQL 凭据 dbadmin 在 10.1.0.5 的 project_x.txt 里。',
  m9: 'backup_keys.txt 也在 10.1.0.9 上，连上后一起读。',
  m8b: '黑门的凭据 gatekeeper 在 10.1.0.9 的 employees.db 里；也可以直接用 SSHCrack 破解。',
  m10a: '删除 10.2.0.9 上的 evidence.dat；金库 SQL 凭据 vault 在 10.1.0.9 的 backup_keys.txt 里。',
  m10b: '下载 10.2.0.9 上的 final.txt 后输入 deliver final.txt；金库凭据 vault 在 backup_keys.txt 里。',
  m_ghost: '扫描 10.0.0.0/24 会发现 10.0.0.99，用 SSHCrack 破解后读 ghost.log。',
  m_hr: '10.1.0.15 的 FTP 凭据 hr 在 10.1.0.5 的 payroll.xls 里。',
};

const COMMAND_NAMES = [
  'help', 'scan', 'probe', 'connect', 'disconnect', 'ls', 'cat', 'download', 'rm',
  'exe', 'exes', 'ps', 'kill', 'ping', 'pwd', 'date', 'sudo', 'bounce', 'bounces', 'shop', 'buy',
  'missions', 'jobs', 'accept', 'decline', 'mail', 'deliver', 'sell', 'whoami', 'stats',
  'challenges', 'hint', 'clues', 'sound', 'save', 'export', 'import', 'reset', 'clear', 'cls',
  'version',
];

function editDistance(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return dp[m][n];
}

function suggestCommand(cmd) {
  let best = null, bestD = Infinity;
  for (const c of COMMAND_NAMES) {
    const d = editDistance(cmd, c);
    if (d < bestD) { bestD = d; best = c; }
  }
  const maxD = cmd.length <= 3 ? 1 : 2;
  return bestD <= maxD ? best : null;
}

function nowStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtTime(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60), r = s % 60;
  return m ? `${m} 分 ${r} 秒` : `${r} 秒`;
}

function missionEmail(m) {
  const act = m.action === 'read' ? '读取' : m.action === 'download' ? '下载' : m.action === 'deliver' ? '交付' : m.action === 'root' ? '获取 root' : '删除';
  return {
    id: 'mail-' + m.id,
    from: m.kind === 'side' ? 'broker@darknet' : 'client@darknet',
    subject: `[任务] ${m.title}`,
    body: `任务：${act}文件 ${m.file}\n目标节点：${m.ip}\n\n${m.brief}\n\n报酬：$${m.reward}\n完成后奖励自动到账。`,
    read: false,
    time: nowStr(),
    missionId: m.id,
  };
}

function defaultState() {
  return {
    money: 0,
    ramMax: 8,
    ramUsed: 0,
    running: [],
    runningSeq: 0,
    nodeIp: null,
    trace: 0,
    traceMax: 0,
    traceFrozen: 0,
    traceWarned: false,
    caught: 0,
    earned: 0,
    spent: 0,
    lost: 0,
    missionsDone: 0,
    sideDone: 0,
    raids: 0,
    heat: 0,
    rep: 0,
    cpuLevel: 0,
    bounces: [],
    nodes: NODE_DEFS.map(n => ({
      ...n,
      files: n.files.map(f => ({ ...f })),
      portOpen: !n.firewall,
      root: false,
      cracked: false,
      known: !!n.known,
    })),
    missions: [],
    offers: [],
    offerSeq: 0,
    offerTimer: 30,
    emails: [],
    owned: [],
    ramBought: { ram4: false, ram8: false },
    local: {},
    clues: [],
    ending: null,
    tickCount: 0,
    playTime: 0,
  };
}

function createGame(saved) {
  let state;
  if (saved && typeof saved === 'object' && Array.isArray(saved.nodes)) {
    state = defaultState();
    Object.assign(state, saved);
    state.running = Array.isArray(state.running) ? state.running : [];
    state.owned = Array.isArray(state.owned) ? state.owned : [];
    state.ramBought = state.ramBought || { ram4: false, ram8: false };
    state.local = state.local || {};
    state.clues = Array.isArray(state.clues) ? state.clues : [];
    state.bounces = state.bounces || [];
    state.nodes.forEach(n => {
      n.portOpen = n.portOpen !== undefined ? n.portOpen : !n.firewall;
      n.root = !!n.root;
      n.cracked = !!n.cracked;
      n.known = !!n.known;
      n.files = n.files || [];
    });
    // 兼容旧存档：补齐后来新增的主线任务
    state.missions = Array.isArray(state.missions) ? state.missions : [];
    for (const def of MAIN_MISSIONS) {
      if (state.missions.some(m => m.id === def.id)) continue;
      const unlocked = def.id === 'm1'
        || (def.id === 'm8b' && state.missions.some(m => m.id === 'm8' && m.status === 'done'))
        || (def.id === 'm_ghost' && state.nodes.some(n => n.ip === '10.0.0.99' && n.known))
        || (def.id === 'm_hr' && state.nodes.some(n => n.ip === '10.1.0.15' && n.known));
      state.missions.push({
        ...def, kind: 'main', status: unlocked ? 'active' : 'locked',
        usedCrack: false, usedCreds: false, bounced: false, bonusEarned: false,
      });
    }
  } else {
    state = defaultState();
  }

  const out = [];

  function say(text, cls) {
    const s = String(text);
    for (const line of s.split('\n')) out.push({ text: line, cls: cls || '' });
  }

  function curNode() {
    if (!state.nodeIp) return null;
    return state.nodes.find(n => n.ip === state.nodeIp) || null;
  }

  function addClues(list) {
    if (!Array.isArray(list)) return;
    state.clues = Array.isArray(state.clues) ? state.clues : [];
    for (const c of list) {
      if (!state.clues.some(x => x.ip === c.ip && x.user === c.user)) state.clues.push({ ...c });
    }
  }

  function nodeByIp(ip) {
    return state.nodes.find(n => n.ip === ip) || null;
  }

  function resolveNode(token) {
    if (!token) return null;
    const t = String(token).toLowerCase();
    return state.nodes.find(n => n.ip === token)
      || state.nodes.find(n => n.hostname.toLowerCase() === t)
      || null;
  }

  function subnetOf(ip) {
    return String(ip).split('.').slice(0, 3).join('.');
  }

  function priceOf(item) {
    const disc = Math.min(0.2, Math.max(0, state.rep) * 0.02);
    return Math.ceil(item.price * (1 - disc));
  }

  function revealNode(ip) {
    const n = nodeByIp(ip);
    if (n && !n.known) {
      n.known = true;
      say(`🔎 发现新节点：${n.ip}（${n.hostname}）`, 'info');
      if (n.ip === '10.1.0.15') unlockMissions(['m_hr']);
    }
  }

  // ---------- 任务 ----------

  function initMissions() {
    if (state.missions.length) return;
    state.missions = MAIN_MISSIONS.map(m => ({
      ...m, kind: 'main', status: 'locked',
      usedCrack: false, usedCreds: false, bounced: false, bonusEarned: false,
    }));
    state.emails.push({
      id: 'welcome',
      from: 'hacknet@system',
      subject: '欢迎使用 HackNet 2.0',
      body: WELCOME_BODY,
      read: false,
      time: nowStr(),
    });
    unlockMissions(['m1']);
  }

  function unlockMissions(ids) {
    for (const id of ids) {
      const m = state.missions.find(x => x.id === id);
      if (m && m.status === 'locked') {
        m.status = 'active';
        revealNode(m.ip);
        state.emails.push(missionEmail(m));
        const story = STORY_EMAILS[id];
        if (story) {
          state.emails.push({
            id: 'story-' + id,
            from: story.from,
            subject: story.subject,
            body: story.body,
            read: false,
            time: nowStr(),
          });
        }
        say(`📧 新任务：${m.title}（目标 ${m.ip}）`, 'info');
      }
    }
  }

  function mainMissionUsesFile(ip, file) {
    return state.missions.some(m => m.kind === 'main' && m.status !== 'done' && m.status !== 'declined' && m.ip === ip && m.file === file);
  }

  // 悬赏可行性提示：当前缺少哪些程序（只提示，不阻止接受）
  function offerHint(o) {
    const n = nodeByIp(o.ip);
    if (!n) return '';
    if (n.firewall && !n.portOpen && !state.owned.includes('porthack')) return '需要 PortHack 打开端口';
    const f = n.files.find(x => x.name === o.file);
    const needRoot = o.action === 'root' || (f && f.secret);
    if (needRoot && !n.root && n.lock !== 'none') {
      const need = LOCK_PROGRAM[n.lock];
      const hasCreds = (n.creds || []).length > 0;
      if (!hasCreds && need && !state.owned.includes(need)) return '需要 ' + PROGRAMS[need].name + ' 或登录凭据';
    }
    return '';
  }

  function makeOffer() {
    const candidates = state.nodes.filter(n => n.known && n.files.length > 0);
    if (!candidates.length) return null;
    const used = new Set();
    for (const o of state.offers) used.add(o.action === 'root' ? o.ip + '|root' : o.ip + '|' + o.file);
    for (const m of state.missions) {
      if (m.kind === 'side' && m.status === 'active') used.add(m.action === 'root' ? m.ip + '|root' : m.ip + '|' + m.file);
    }
    for (let attempt = 0; attempt < 12; attempt++) {
      const node = candidates[Math.floor(Math.random() * candidates.length)];
      const file = node.files[Math.floor(Math.random() * node.files.length)];
      if (used.has(node.ip + '|' + file.name)) continue;
      const actions = ['read', 'download'];
      if (node.lock !== 'none' || node.firewall) actions.push('delete');
      if (node.lock !== 'none') actions.push('root');
      let action = actions[Math.floor(Math.random() * actions.length)];
      if (action === 'delete' && mainMissionUsesFile(node.ip, file.name)) action = 'read';
      if (action === 'root' && used.has(node.ip + '|root')) continue;
      const reward = action === 'root'
        ? 500 + node.security * 300 + Math.floor(Math.random() * 300)
        : node.security <= 1
          ? 150 + Math.floor(Math.random() * 100)
          : 300 + node.security * 250 + Math.floor(Math.random() * 300);
      const deadline = 150 + node.security * 30 + Math.floor(Math.random() * 60);
      const actText = action === 'read' ? '读取' : action === 'download' ? '下载' : action === 'root' ? '获取 root' : '删除';
      return {
        id: 's' + (++state.offerSeq),
        kind: 'side',
        title: action === 'root' ? `获取 ${node.hostname} 的 root` : `${actText} ${file.name}`,
        ip: node.ip,
        file: action === 'root' ? '' : file.name,
        action,
        reward,
        deadline,
        ttl: 180,
        expiresAt: null,
        status: 'offer',
        brief: action === 'root'
          ? `目标 ${node.ip}，获取 root 权限。限时 ${deadline} 秒。`
          : `目标 ${node.ip}，${actText}文件 ${file.name}。限时 ${deadline} 秒。`,
      };
    }
    return null;
  }

  function checkMission(ip, file, action) {
    for (const m of state.missions) {
      if (m.status !== 'active') continue;
      if (m.ip !== ip || m.file !== file || m.action !== action) continue;
      m.status = 'done';
      state.money += m.reward;
      state.earned += m.reward;
      state.rep += 1;
      if (m.kind === 'main') state.missionsDone += 1;
      else state.sideDone += 1;
      say(`✅ 任务完成：${m.title}  +$${m.reward}`, 'good');
      if (m.bonus && !m.bonusEarned) {
        const target = nodeByIp(m.ip);
        const earned = m.bonus.type === 'bounce'
          ? m.bounced
          : (m.usedCreds && !m.usedCrack && !(target && target.cracked));
        if (earned) {
          m.bonusEarned = true;
          state.money += m.bonus.amount;
          state.earned += m.bonus.amount;
          state.rep += 1;
          say(`🏅 挑战达成：${m.bonus.text}  +$${m.bonus.amount}`, 'good');
        }
      }
      if (m.kind === 'main') {
        if (m.faction) finishBranch(m.faction);
        unlockMissions(m.unlocks || []);
      }
    }
  }

  function finishBranch(faction) {
    if (state.ending) return;
    state.ending = faction;
    for (const m of state.missions) {
      if ((m.id === 'm10a' || m.id === 'm10b') && m.status === 'active') m.status = 'declined';
    }
    if (faction === 'entropy') {
      say('【结局 · 熵】证据已被删除。你拿到了 $8000。世界少了一份真相，多了一个沉默的赢家。', 'good');
    } else {
      say('【结局 · 守夜人】final.txt 已交给守夜人。真相被公开，你拿到了 $8000。', 'good');
    }
    const ghost = state.missions.find(m => m.id === 'm_ghost');
    if (ghost && ghost.status === 'done') say('（幽灵的遗产已完成——你替前辈走完了这条路。）', 'dim');
    const gate = state.missions.find(m => m.id === 'm8b');
    if (gate && gate.status === 'done') say('（黑门已探明——你知道的比委托人多。）', 'dim');
    say(`—— 结局评级：${computeRating()} · 用时 ${fmtTime(state.playTime || 0)}`, 'info');
    say(`—— 行动统计：收入 $${state.earned}，支出 $${state.spent}，损失 $${state.lost}，主线完成 ${state.missionsDone}，悬赏完成 ${state.sideDone}，被追踪 ${state.caught} 次，被查抄 ${state.raids} 次。`, 'info');
  }

  // ---------- 程序与进程 ----------

  function startExe(prog, ip) {
    const mult = CPU_MULT[Math.min(state.cpuLevel, CPU_MULT.length - 1)] || 1;
    const duration = Math.max(0.4, prog.duration * mult);
    const run = { id: ++state.runningSeq, progId: prog.id, ip, remain: duration, total: duration };
    state.running.push(run);
    state.ramUsed += prog.ram;
    return run;
  }

  function completeExe(run) {
    const prog = PROGRAMS[run.progId];
    if (!prog) return;
    const node = nodeByIp(run.ip);
    if (prog.id === 'porthack') {
      if (node) {
        node.portOpen = true;
        say(`✓ PortHack 完成：${node.ip} 防火墙已打开。`, 'good');
      }
    } else if (CRACK_PROGRAMS.has(prog.id)) {
      if (node) {
        node.root = true;
        node.cracked = true;
        state.heat = Math.min(100, state.heat + 3 * node.security);
        for (const m of state.missions) {
          if (m.status === 'active' && m.ip === node.ip) m.usedCrack = true;
        }
        say(`✓ ${prog.name} 成功：${node.ip} 已获得 root 权限。`, 'good');
        checkMission(node.ip, '', 'root');
      }
    } else if (prog.id === 'tracekill') {
      if (curNode() && state.trace > 0) {
        state.traceFrozen = 15;
        say('✓ TraceKill：追踪已冻结 15 秒。', 'good');
      } else {
        say('TraceKill 没有目标。', 'dim');
      }
    } else if (prog.id === 'logwipe') {
      const before = state.heat;
      state.heat = Math.max(0, state.heat - 20);
      say(`✓ LogWiper：已清除入侵日志，通缉度 ${Math.round(before)} → ${Math.round(state.heat)}。`, 'good');
    }
  }

  // ---------- 追踪 / 查抄 ----------

  function traceComplete() {
    const node = curNode();
    const loss = Math.min(state.money, 200);
    state.money -= loss;
    state.lost += loss;
    state.caught++;
    state.heat = Math.min(100, state.heat + 20);
    for (const r of state.running) state.ramUsed -= PROGRAMS[r.progId].ram;
    state.running = [];
    state.nodeIp = null;
    state.trace = 0;
    state.traceMax = 0;
    state.traceFrozen = 0;
    state.traceWarned = false;
    state.bounces = [];
    if (node) {
      node.portOpen = !node.firewall;
      node.root = false;
      node.cracked = false;
    }
    say('⚠ 追踪完成！你被追踪到了，连接被强制切断。', 'bad');
    say(`损失 $${loss}，通缉度 +20，节点 ${node ? node.ip : ''} 已重置。`, 'bad');
    if (state.heat >= 100) raid();
  }

  function raid() {
    const loss = Math.floor(state.money * 0.25);
    state.money -= loss;
    state.lost += loss;
    state.raids += 1;
    state.heat = 40;
    for (const r of state.running) state.ramUsed -= PROGRAMS[r.progId].ram;
    state.running = [];
    state.nodeIp = null;
    state.trace = 0;
    state.traceMax = 0;
    state.traceFrozen = 0;
    state.traceWarned = false;
    state.bounces = [];
    for (const n of state.nodes) {
      n.portOpen = !n.firewall;
      n.root = false;
      n.cracked = false;
    }
    say('🚨 通缉度达到 100，警方查抄了你的设备！', 'bad');
    say(`损失 $${loss}，所有节点已重置，通缉度回落到 40。`, 'bad');
    state.emails.push({
      id: 'news-raid-' + state.raids,
      from: 'news@city',
      subject: '【新闻】网络犯罪专案组查获一批设备',
      body: '本报讯：网络犯罪专案组今日宣布查获一批用于非法入侵的终端设备。\n\n据知情人士透露，嫌疑人目前仍在逃，但警方已掌握部分线索。\n\n（通缉度已回落至 40，所有节点权限被重置。）',
      read: false,
      time: nowStr(),
    });
  }

  // ---------- 命令 ----------

  function cmdHelp() {
    say('可用命令：', 'dim');
    say('  help                    显示本帮助');
    say('  scan                    扫描当前网段，发现节点');
    say('  probe <ip>              查看节点详情（防火墙/锁定/追踪）');
    say('  probe/connect/bounce 的参数也可以写主机名（如 vault、corp-db）');
    say('  connect <ip> [-u 用户 -p 密码]  连接节点，可带登录凭据');
    say('  disconnect              断开连接');
    say('  ls                      列出文件（未连接时列本地文件）');
    say('  cat <file>              读取文件（未连接时读本地文件）');
    say('  download <file>         下载远端文件到本地');
    say('  rm <file>               删除文件（远端需 root；未连接时删本地）');
    say('  exe <程序> [参数]        运行程序');
    say('  exes                    查看已拥有的程序');
    say('  ps                      查看运行中的进程');
    say('  kill <PID|all>          终止运行中的进程并释放 RAM（PID 用 ps 查看）');
    say('  bounce <ip>|auto|clear  添加跳板 / 自动补满跳板 / 清除跳板（每跳追踪时间 ×1.5，最多 3 跳）');
    say('  bounces                 查看跳板链');
    say('  shop / buy <id>         商店 / 购买');
    say('  missions                查看任务');
    say('  jobs                    查看悬赏');
    say('  accept <id> / decline <id>  接受 / 拒绝悬赏');
    say('  mail [编号]             查看邮件列表 / 读取某封邮件正文');
    say('  deliver final.txt       把 final.txt 交给守夜人（第二结局）');
    say('  sell final.txt          把 final.txt 卖给黑市（第三结局）');
    say('  whoami                  显示当前用户');
    say('  stats                   查看统计数据（收入/支出/损失/完成数）');
    say('  challenges              查看挑战奖励与可选目标的完成情况');
    say('  hint                    给出当前主线任务的提示');
    say('  clues                   查看已从文件中发现的登录凭据');
    say('  sound                   切换音效开关（浏览器中）');
    say('  ping <主机>             测试与节点的连通性');
    say('  version                 显示版本信息');
    say('  save                    手动保存');
    say('  export / import         导出存档 JSON / 从 JSON 导入存档（浏览器中）');
    say('  reset confirm           清空存档并重新开始');
    say('  clear                   清屏');
  }

  function cmdScan() {
    const cn = curNode();
    const prefix = cn ? subnetOf(cn.ip) : '10.0.0';
    for (const n of state.nodes) {
      if (subnetOf(n.ip) === prefix) n.known = true;
    }
    if (nodeByIp('10.0.0.99').known) unlockMissions(['m_ghost']);
    if (nodeByIp('10.1.0.15').known) unlockMissions(['m_hr']);
    say(`正在扫描 ${prefix}.0/24 ...`, 'dim');
    const known = state.nodes.filter(n => n.known);
    for (const n of known) {
      const status = n.portOpen ? '端口开放' : '防火墙';
      const lockText = n.lock === 'none' ? '' : ` [${LOCK_NAME[n.lock]} 锁定]`;
      const rootText = n.root ? ' ★已root' : '';
      const credText = (state.clues || []).some(c => c.ip === n.ip) ? ' 🔑已知凭据' : '';
      say(`  ${n.ip.padEnd(12)} ${n.hostname.padEnd(14)} 安全 ${n.security}  ${status}${lockText}${rootText}${credText}`, 'info');
    }
    say(`已知节点 ${known.length} 个。`, 'dim');
  }

  function cmdProbe(ip) {
    if (!ip) { say('用法：probe <ip>', 'warn'); return; }
    const n = resolveNode(ip);
    if (!n) { say(`找不到节点：${ip}`, 'bad'); return; }
    if (!n.known) { say(`节点 ${ip} 尚未发现。先 scan 或从文件线索中找出 IP。`, 'warn'); return; }
    say(`── probe ${n.ip} (${n.hostname}) ──`, 'dim');
    say(`安全等级: ${n.security}   基础追踪: ${n.trace}s`, 'info');
    say(`防火墙: ${n.firewall ? (n.portOpen ? '已打开（PortHack 生效）' : '已启用（需要 exe porthack）') : '无'}`, 'info');
    if (n.lock === 'none') say('端口: 无锁定', 'info');
    else say(`端口: ${LOCK_NAME[n.lock]} 锁定（需要 ${PROGRAMS[LOCK_PROGRAM[n.lock]].name} 或登录凭据）`, 'info');
    if (n.root) say('权限: 已获得 root', 'good');
    if (n.files.length) say(`文件: ${n.files.map(f => f.name + (f.secret ? '（需 root）' : '')).join(', ')}`, 'info');
    const known = (state.clues || []).filter(c => c.ip === n.ip);
    if (known.length) say(`已知凭据: ${known.map(c => c.user + ' / ' + c.pass).join('，')}`, 'info');
  }

  function cmdConnect(ip, args) {
    if (!ip) { say('用法：connect <ip> [-u 用户 -p 密码]', 'warn'); return; }
    if (curNode()) { say(`已经连接到 ${state.nodeIp}，请先 disconnect。`, 'warn'); return; }
    const node = resolveNode(ip);
    if (!node) { say(`找不到节点：${ip}。先 scan 查看可用节点。`, 'bad'); return; }
    if (!node.known) { say(`节点 ${ip} 尚未发现。先 scan 或从文件线索中找出 IP。`, 'warn'); return; }
    if (!node.portOpen) {
      say(`✗ 连接被拒绝：${ip} 有防火墙。使用 exe porthack ${ip} 打开端口。`, 'bad');
      return;
    }

    let user = null;
    let pass = null;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-u') user = args[++i];
      else if (args[i] === '-p') pass = args[++i];
    }
    let root = node.lock === 'none';
    if (user || pass) {
      const ok = (node.creds || []).some(c => c.user === user && c.pass === pass);
      if (!ok) {
        say('✗ 认证失败：用户名或密码错误。', 'bad');
        const known = (state.clues || []).filter(c => c.ip === node.ip);
        if (known.length) say(`已知凭据: ${known.map(c => c.user + ' / ' + c.pass).join('，')}`, 'info');
        return;
      }
      root = true;
      say('✓ 凭据验证通过，已获得 root 权限。', 'good');
    }

    node.root = node.root || root;
    state.nodeIp = node.ip;
    for (const m of state.missions) {
      if (m.status !== 'active' || m.ip !== node.ip) continue;
      if (user || pass) m.usedCreds = true;
      m.bounced = state.bounces.length > 0;
    }
    const mult = 1 + BOUNCE_MULT * state.bounces.length;
    const baseTrace = Math.round(node.trace * mult);
    state.trace = baseTrace;
    state.traceMax = baseTrace;
    state.traceFrozen = 0;
    state.traceWarned = false;
    say(`正在连接 ${node.ip} (${node.hostname}) ...`, 'dim');
    say(`[OK] 已连接。权限：${node.root ? 'root' : '只读'}`, 'good');
    if (node.root) checkMission(node.ip, '', 'root');
    if (state.bounces.length) say(`跳板 ${state.bounces.length} 跳，追踪时间 ×${mult.toFixed(1)}。`, 'dim');
    if (baseTrace) say(`追踪计时启动：${baseTrace}s。完成后请及时 disconnect。`, 'warn');
  }

  function cmdDisconnect() {
    const n = curNode();
    if (!n) { say('当前未连接任何节点。', 'warn'); return; }
    if (state.running.length) {
      for (const r of state.running) state.ramUsed -= PROGRAMS[r.progId].ram;
      state.running = [];
      say('已终止正在运行的程序。', 'dim');
    }
    say(`已断开与 ${n.ip} 的连接。`, 'good');
    state.nodeIp = null;
    state.trace = 0;
    state.traceMax = 0;
    state.traceFrozen = 0;
    state.traceWarned = false;
  }

  function cmdLs(arg) {
    const n = curNode();
    if (arg === '~' || !n) {
      say('本地文件（~）：', 'dim');
      const names = Object.keys(state.local);
      if (!names.length) { say('  （空）连接节点后用 download <文件> 下载。', 'dim'); return; }
      for (const name of names) {
        say(`  ${name.padEnd(16)} 来自 ${state.local[name].from}`, 'info');
      }
      return;
    }
    say(`${n.hostname} (${n.ip}) 的文件：`, 'dim');
    if (!n.files.length) { say('  （空）', 'dim'); return; }
    for (const f of n.files) {
      const perm = f.secret ? '需要 root' : '可读';
      say(`  -rw-r--r--  ${f.name.padEnd(16)} ${perm}`, 'info');
    }
  }

  function cmdCat(name) {
    if (!name) { say('用法：cat <文件名>', 'warn'); return; }
    if (name.startsWith('~')) {
      const localName = name.slice(1);
      const lf = state.local[localName];
      if (!lf) { say(`本地没有文件：${localName}`, 'bad'); return; }
      say(`── ${localName}（本地）──`, 'dim');
      say(lf.content, 'info');
      addClues(lf.creds);
      return;
    }
    const n = curNode();
    if (!n) {
      const lf = state.local[name];
      if (!lf) { say(`本地没有文件：${name}`, 'bad'); return; }
      say(`── ${name}（本地）──`, 'dim');
      say(lf.content, 'info');
      addClues(lf.creds);
      return;
    }
    const f = n.files.find(x => x.name === name);
    if (!f) { say(`文件不存在：${name}`, 'bad'); return; }
    if (f.secret && !n.root) {
      say('✗ 权限不足：该文件需要 root 权限。使用对应破解程序，或 connect -u/-p 使用凭据。', 'bad');
      return;
    }
    say(`── ${f.name} ──`, 'dim');
    say(f.content, 'info');
    addClues(f.creds);
    if (f.reveals) for (const ip of f.reveals) revealNode(ip);
    checkMission(n.ip, f.name, 'read');
  }

  function cmdDownload(name) {
    if (!name) { say('用法：download <文件名>', 'warn'); return; }
    const n = curNode();
    if (!n) { say('未连接。先 connect <ip>。', 'warn'); return; }
    const f = n.files.find(x => x.name === name);
    if (!f) { say(`文件不存在：${name}`, 'bad'); return; }
    if (f.secret && !n.root) { say('✗ 权限不足：该文件需要 root 权限。', 'bad'); return; }
    state.local[name] = { content: f.content, from: n.ip, creds: f.creds || [] };
    say(`✓ 已下载 ${name} → 本地文件。`, 'good');
    checkMission(n.ip, name, 'download');
  }

  function cmdRm(name) {
    if (!name) { say('用法：rm <文件名>', 'warn'); return; }
    if (name.startsWith('~')) {
      const localName = name.slice(1);
      if (!state.local[localName]) { say(`本地没有文件：${localName}`, 'bad'); return; }
      delete state.local[localName];
      say(`已删除本地文件 ${localName}。`, 'good');
      return;
    }
    const n = curNode();
    if (!n) {
      if (!state.local[name]) { say(`本地没有文件：${name}`, 'bad'); return; }
      delete state.local[name];
      say(`已删除本地文件 ${name}。`, 'good');
      return;
    }
    const idx = n.files.findIndex(x => x.name === name);
    if (idx < 0) { say(`文件不存在：${name}`, 'bad'); return; }
    if (!n.root) { say('✗ 权限不足：删除文件需要 root 权限。', 'bad'); return; }
    const lockedTarget = state.missions.some(m => m.kind === 'main' && m.status === 'locked' && m.ip === n.ip && m.file === name && m.action === 'delete');
    if (lockedTarget) { say(`✗ ${name} 现在还不能删除（似乎与后续委托有关）。`, 'warn'); return; }
    n.files.splice(idx, 1);
    say(`已删除 ${name}。`, 'good');
    checkMission(n.ip, name, 'delete');
  }

  function cmdExe(name, arg) {
    if (!name) { say('用法：exe <程序名> [参数]', 'warn'); return; }
    const prog = PROGRAMS[name.toLowerCase()];
    if (!prog) { say(`未知程序：${name}。使用 exes 查看已拥有的程序。`, 'bad'); return; }
    if (!state.owned.includes(prog.id)) { say(`未拥有程序 ${prog.name}。在商店购买：buy ${prog.id}`, 'bad'); return; }
    if (state.ramUsed + prog.ram > state.ramMax) {
      say(`✗ 内存不足：${prog.name} 需要 ${prog.ram}，当前剩余 ${state.ramMax - state.ramUsed}。`, 'bad');
      return;
    }

    if (prog.id === 'porthack') {
      if (!arg) { say('用法：exe porthack <ip>', 'warn'); return; }
      const node = resolveNode(arg);
      if (!node) { say(`找不到节点：${arg}`, 'bad'); return; }
      if (!node.known) { say(`节点 ${arg} 尚未发现，不能对它运行程序。先 scan 或从文件线索中找出 IP。`, 'warn'); return; }
      if (!node.firewall) { say(`${arg} 没有防火墙，不需要 PortHack。`, 'warn'); return; }
      if (node.portOpen) { say(`${arg} 的端口已经开放。`, 'warn'); return; }
      if (state.running.some(r => r.progId === 'porthack' && r.ip === node.ip)) {
        say('PortHack 正在对该节点运行中。', 'warn'); return;
      }
      startExe(prog, node.ip);
      say(`正在运行 PortHack → ${node.ip} ...`, 'dim');
      return;
    }

    if (CRACK_PROGRAMS.has(prog.id)) {
      const n = curNode();
      if (!n) { say('需要先连接到节点。', 'warn'); return; }
      if (n.lock === 'none') { say('该节点没有需要破解的端口。', 'warn'); return; }
      const expected = prog.id === 'sshcrack' ? 'ssh' : prog.id === 'ftpbounce' ? 'ftp' : 'sql';
      if (n.lock !== expected) {
        const need = LOCK_PROGRAM[n.lock];
        say(`端口不匹配：该节点是 ${LOCK_NAME[n.lock]} 锁定，需要 ${PROGRAMS[need].name}。`, 'bad');
        return;
      }
      if (n.root) { say('已经拥有 root 权限。', 'warn'); return; }
      if (state.running.some(r => r.progId === prog.id && r.ip === n.ip)) {
        say(`${prog.name} 正在运行中。`, 'warn'); return;
      }
      startExe(prog, n.ip);
      say(`正在运行 ${prog.name} → ${n.ip} ...`, 'dim');
      return;
    }

    if (prog.id === 'tracekill') {
      if (!curNode() || state.trace <= 0) { say('没有正在进行的追踪。', 'warn'); return; }
      startExe(prog, state.nodeIp);
      say('正在运行 TraceKill ...', 'dim');
      return;
    }

    if (prog.id === 'logwipe') {
      if (state.heat <= 0) { say('当前通缉度为 0，不需要清除日志。', 'warn'); return; }
      startExe(prog, state.nodeIp || 'localhost');
      say('正在运行 LogWiper ...', 'dim');
      return;
    }
  }

  function cmdExes() {
    say('── 已拥有的程序 ──', 'dim');
    if (!state.owned.length) { say('  （无）在商店购买程序：shop', 'dim'); return; }
    for (const id of state.owned) {
      const p = PROGRAMS[id];
      const running = state.running.some(r => r.progId === id) ? ' [运行中]' : '';
      say(`  ${p.name.padEnd(10)} RAM ${p.ram}  ${p.desc}${running}`, 'info');
    }
  }

  function cmdPs() {
    if (!state.running.length) { say('没有正在运行的程序。', 'dim'); return; }
    say('PID  程序          剩余', 'dim');
    for (const r of state.running) {
      const p = PROGRAMS[r.progId];
      say(`  ${String(r.id).padEnd(4)} ${(p ? p.name : r.progId).padEnd(12)} ${r.remain.toFixed(1)}s`, 'info');
    }
    say('终止进程：kill <PID> 或 kill all', 'dim');
  }

  function cmdKill(arg) {
    if (!arg) { say('用法：kill <PID> 或 kill all（PID 用 ps 查看）', 'warn'); return; }
    if (!state.running.length) { say('没有正在运行的进程。', 'dim'); return; }
    if (String(arg).toLowerCase() === 'all') {
      const count = state.running.length;
      for (const r of state.running) state.ramUsed -= PROGRAMS[r.progId].ram;
      state.ramUsed = Math.max(0, state.ramUsed);
      state.running = [];
      say(`✓ 已终止全部 ${count} 个运行中的进程，RAM 已全部释放。`, 'good');
      return;
    }
    const pid = Number(arg);
    const r = state.running.find(x => x.id === pid);
    if (!r) { say(`找不到进程 PID ${arg}，请用 ps 查看当前 PID。`, 'bad'); return; }
    state.ramUsed = Math.max(0, state.ramUsed - PROGRAMS[r.progId].ram);
    state.running = state.running.filter(x => x.id !== r.id);
    say(`✓ 已终止 ${PROGRAMS[r.progId].name}（PID ${r.id}），释放 RAM ${PROGRAMS[r.progId].ram}。`, 'good');
  }

  function cmdBounce(arg) {
    if (!arg) {
      if (!state.bounces.length) { say('跳板链为空。用法：bounce <ip>（需要该节点已 root）', 'dim'); return; }
      say(`跳板链（${state.bounces.length}/${MAX_BOUNCES} 跳，追踪时间 ×${(1 + BOUNCE_MULT * state.bounces.length).toFixed(1)}）：`, 'dim');
      for (const ip of state.bounces) {
        const n = state.nodes.find(x => x.ip === ip);
        say(`  ${ip}${n ? ' ' + n.hostname : ''}`, 'info');
      }
      return;
    }
    if (arg === 'clear') {
      state.bounces = [];
      say('已清除跳板链。', 'good');
      return;
    }
    if (String(arg).toLowerCase() === 'auto') {
      const room = MAX_BOUNCES - state.bounces.length;
      if (room <= 0) { say('跳板链已满（3 跳），可用 bounce clear 清除后重加。', 'warn'); return; }
      const candidates = state.nodes.filter(n => n.root && !state.bounces.includes(n.ip))
        .sort((a, b) => b.security - a.security || b.trace - a.trace);
      if (!candidates.length) { say('没有可加入的已 root 节点，先用程序或凭据拿下节点。', 'warn'); return; }
      const pick = candidates.slice(0, room);
      for (const n of pick) state.bounces.push(n.ip);
      say(`✓ 自动加入 ${pick.length} 个跳板：${pick.map(n => n.ip).join(' → ')}`, 'good');
      cmdBounce();
      return;
    }
    const n = resolveNode(arg);
    if (!n) { say(`找不到节点：${arg}`, 'bad'); return; }
    if (state.bounces.includes(n.ip)) { say('该节点已在跳板链中。', 'warn'); return; }
    if (state.bounces.length >= MAX_BOUNCES) { say(`跳板链最多 ${MAX_BOUNCES} 跳。`, 'warn'); return; }
    if (!n.root) { say(`✗ ${arg} 还没有 root 权限，不能作为跳板。`, 'bad'); return; }
    state.bounces.push(n.ip);
    say(`✓ 已加入跳板：${n.ip}（当前 ${state.bounces.length} 跳，追踪时间 ×${(1 + BOUNCE_MULT * state.bounces.length).toFixed(1)}）`, 'good');
  }

  function cmdBounces() {
    cmdBounce();
  }

  function cmdShop() {
    say('── 商店 ──', 'dim');
    for (const p of Object.values(PROGRAMS)) {
      const owned = state.owned.includes(p.id) ? ' [已拥有]' : '';
      say(`  ${p.id.padEnd(10)} $${String(priceOf(p)).padEnd(5)} RAM ${p.ram}  ${p.name}${owned} — ${p.desc}`, 'info');
    }
    for (const u of UPGRADE_DEFS) {
      const owned = u.kind === 'ram' ? state.ramBought[u.id] : state.cpuLevel >= Number(u.id.slice(3));
      say(`  ${u.id.padEnd(10)} $${String(priceOf(u)).padEnd(5)}  ${u.name}${owned ? ' [已拥有]' : ''} — ${u.desc}`, 'info');
    }
    say('使用 buy <id> 购买。声望越高折扣越大（当前 ' + Math.round(Math.min(0.2, Math.max(0, state.rep) * 0.02) * 100) + '%）。', 'dim');
  }

  function cmdBuy(id) {
    if (!id) { say('用法：buy <id>', 'warn'); return; }
    id = id.toLowerCase();
    if (PROGRAMS[id]) {
      const p = PROGRAMS[id];
      if (state.owned.includes(id)) { say(`已经拥有 ${p.name}。`, 'warn'); return; }
      const price = priceOf(p);
      if (state.money < price) { say(`✗ 余额不足：需要 $${price}，当前 $${state.money}。`, 'bad'); return; }
      state.money -= price;
      state.spent += price;
      state.owned.push(id);
      say(`✓ 已购买 ${p.name}（-$${price}）。`, 'good');
      return;
    }
    const up = UPGRADE_DEFS.find(u => u.id === id);
    if (up) {
      const price = priceOf(up);
      if (up.kind === 'ram') {
        if (state.ramBought[up.id]) { say('已经购买过该升级。', 'warn'); return; }
        if (state.money < price) { say(`✗ 余额不足：需要 $${price}，当前 $${state.money}。`, 'bad'); return; }
        state.money -= price;
        state.spent += price;
        state.ramMax += up.id === 'ram4' ? 4 : 8;
        state.ramBought[up.id] = true;
        say(`✓ 已购买 ${up.name}（-$${price}）。当前内存：${state.ramMax}。`, 'good');
      } else {
        const lvl = Number(up.id.slice(3));
        if (state.cpuLevel >= lvl) { say('已经拥有该等级或更高等级。', 'warn'); return; }
        if (state.cpuLevel !== lvl - 1) { say(`需要先购买 CPU 升级 ${lvl - 1}。`, 'warn'); return; }
        if (state.money < price) { say(`✗ 余额不足：需要 $${price}，当前 $${state.money}。`, 'bad'); return; }
        state.money -= price;
        state.spent += price;
        state.cpuLevel = lvl;
        say(`✓ 已购买 ${up.name}（-$${price}）。程序运行时间系数：${CPU_MULT[lvl]}。`, 'good');
      }
      return;
    }
    say(`未知商品：${id}。使用 shop 查看商品列表。`, 'bad');
  }

  function cmdMissions() {
    say('── 主线任务 ──', 'dim');
    for (const m of state.missions) {
      if (m.kind !== 'main') continue;
      if (m.status === 'locked') { say('  [未解锁] ???', 'dim'); continue; }
      const st = m.status === 'done' ? '[已完成]' : m.status === 'declined' ? '[已放弃]' : '[进行中]';
      const act = m.action === 'read' ? '读取' : m.action === 'download' ? '下载' : m.action === 'deliver' ? '交付' : '删除';
      say(`  ${st} ${m.title} — ${act} ${m.file} @ ${m.ip}  +$${m.reward}`, m.status === 'done' ? 'dim' : 'info');
      if (m.status === 'active' && m.brief) say(`      ${m.brief}`, 'dim');
    }
    const sides = state.missions.filter(m => m.kind === 'side');
    if (sides.length) {
      say('── 已接悬赏 ──', 'dim');
      for (const m of sides) {
        const st = m.status === 'done' ? '[已完成]' : m.status === 'failed' ? '[已超时]' : '[进行中]';
        const target = m.action === 'root' ? '获取 root' : m.file;
        const left = m.status === 'active' && typeof m.expiresAt === 'number'
          ? `  剩余 ${Math.max(0, Math.round(m.expiresAt))}s` : '';
        say(`  ${st} ${m.id} ${m.title} — ${target} @ ${m.ip}  +$${m.reward}${left}`, 'info');
      }
    }
    if (state.offers.length) {
      say('── 可接悬赏（jobs 查看详情）──', 'dim');
      for (const o of state.offers) {
        say(`  ${o.id} ${o.title} — $${o.reward}，限时 ${o.deadline}s`, 'info');
      }
    }
  }

  function cmdJobs() {
    if (!state.offers.length) { say('当前没有可接悬赏，稍等片刻会刷新。', 'dim'); return; }
    say('── 悬赏板 ──', 'dim');
    for (const o of state.offers) {
      const act = o.action === 'read' ? '读取' : o.action === 'download' ? '下载' : '删除';
      const target = o.action === 'root' ? '获取 root' : `${act} ${o.file}`;
      say(`  ${o.id} ${o.title} — ${target} @ ${o.ip}  报酬 $${o.reward}  限时 ${o.deadline}s`, 'info');
      const h = offerHint(o);
      if (h) say(`      ⚠ ${h}`, 'warn');
      if (typeof o.ttl === 'number') say(`      在架剩余 ${Math.max(0, Math.round(o.ttl))}s`, 'dim');
    }
    say('accept <id> 接受，decline <id> 拒绝。', 'dim');
  }

  function cmdAccept(id) {
    if (!id) { say('用法：accept <id>', 'warn'); return; }
    const oi = state.offers.findIndex(o => o.id === id);
    if (oi >= 0) {
      const activeSides = state.missions.filter(m => m.kind === 'side' && m.status === 'active').length;
      if (activeSides >= MAX_SIDE_ACTIVE) {
        say(`✗ 同时最多接受 ${MAX_SIDE_ACTIVE} 个支线任务。`, 'bad');
        return;
      }
      const o = state.offers.splice(oi, 1)[0];
      o.status = 'active';
      o.expiresAt = o.deadline;
      state.missions.push(o);
      say(`✓ 已接受悬赏 ${o.id}：${o.title}（限时 ${o.deadline}s）`, 'good');
      const h = offerHint(o);
      if (h) say(`⚠ 注意：${h}。可以先接别的悬赏或去做主线。`, 'warn');
      return;
    }
    const m = state.missions.find(x => x.id === id);
    if (!m) { say(`找不到任务：${id}`, 'bad'); return; }
    if (m.status === 'active') { say('任务已在进行中。', 'warn'); return; }
    if (m.kind === 'main') { say('主线任务自动进行，无需接受。', 'warn'); return; }
    say('该任务无法接受。', 'warn');
  }

  function cmdDecline(id) {
    if (!id) { say('用法：decline <id>', 'warn'); return; }
    const oi = state.offers.findIndex(o => o.id === id);
    if (oi >= 0) {
      state.offers.splice(oi, 1);
      say(`已拒绝悬赏 ${id}。`, 'dim');
      return;
    }
    say('只有悬赏可以拒绝。', 'warn');
  }

  function cmdMail(arg) {
    const unread = state.emails.filter(e => !e.read).length;
    if (arg) {
      const idx = Number(arg);
      if (!Number.isInteger(idx) || idx < 1 || idx > state.emails.length) {
        say(`没有第 ${arg} 封邮件。`, 'bad');
        return;
      }
      const e = state.emails[idx - 1];
      e.read = true;
      say(`── ${idx}. ${e.subject} — ${e.from} (${e.time}) ──`, 'dim');
      say(e.body, 'info');
      return;
    }
    say(`── 邮件（未读 ${unread} / 共 ${state.emails.length}）──`, 'dim');
    state.emails.forEach((e, i) => {
      say(`  ${i + 1}. ${e.read ? ' ' : '*'} ${e.subject}  — ${e.from} (${e.time})`, 'info');
    });
    say('输入 mail <编号> 查看正文，或在右侧「邮件」面板查看。', 'dim');
  }

  function cmdDeliver(name) {
    if (name !== 'final.txt') { say('用法：deliver final.txt', 'warn'); return; }
    if (!state.local['final.txt']) { say('✗ 你还没有下载 final.txt。', 'bad'); return; }
    if (state.ending) { say('一切已经结束。', 'dim'); return; }
    const m = state.missions.find(x => x.id === 'm10b');
    if (!m || m.status !== 'active') { say('守夜人的委托当前不可用。', 'warn'); return; }
    checkMission('10.2.0.9', 'final.txt', 'deliver');
  }

  function cmdSell(name) {
    if (name !== 'final.txt') { say('用法：sell final.txt', 'warn'); return; }
    if (!state.local['final.txt']) { say('✗ 你还没有下载 final.txt。', 'bad'); return; }
    if (state.ending) { say('一切已经结束。', 'dim'); return; }
    state.money += 12000;
    state.earned += 12000;
    state.ending = 'sell';
    for (const m of state.missions) {
      if ((m.id === 'm10a' || m.id === 'm10b') && m.status === 'active') m.status = 'declined';
    }
    say('【结局 · 独吞】你把 final.txt 卖给了黑市，拿到 $12000。没有人知道真相，除了你。', 'good');
    const ghost = state.missions.find(m => m.id === 'm_ghost');
    if (ghost && ghost.status === 'done') say('（幽灵的遗产已完成——你替前辈走完了这条路。）', 'dim');
    const gate = state.missions.find(m => m.id === 'm8b');
    if (gate && gate.status === 'done') say('（黑门已探明——你知道的比委托人多。）', 'dim');
    say(`—— 行动统计：收入 $${state.earned}，支出 $${state.spent}，损失 $${state.lost}，主线完成 ${state.missionsDone}，悬赏完成 ${state.sideDone}，被追踪 ${state.caught} 次，被查抄 ${state.raids} 次。`, 'info');
  }

  function cmdWhoami() {
    const n = curNode();
    if (n) {
      say(`root@${n.hostname}（节点 ${n.ip}，权限 ${n.root ? 'root' : '只读'}）`, 'info');
    } else {
      say('root@localhost（未连接任何节点）', 'info');
    }
  }

  function cmdStats() {
    say('── 统计 ──', 'dim');
    say(`  累计收入: $${state.earned}   累计支出: $${state.spent}   累计损失: $${state.lost}`, 'info');
    say(`  主线完成: ${state.missionsDone}   悬赏完成: ${state.sideDone}   被追踪: ${state.caught}   被查抄: ${state.raids}`, 'info');
    say(`  当前余额: $${state.money}   通缉度: ${Math.round(state.heat)}   声望: ${state.rep}`, 'info');
    say(`  游戏时长: ${fmtTime(state.playTime || 0)}`, 'info');
    say(`  评级: ${computeRating()}（按挑战完成比例）`, 'info');
  }

  function cmdChallenges() {
    say('── 挑战 / 可选目标 ──', 'dim');
    const items = challengeItems();
    if (!items.length) { say('  （无）', 'dim'); return; }
    for (const m of items) {
      const label = m.bonus ? `${m.title}：${m.bonus.text}（+$${m.bonus.amount}）` : `${m.title}（可选任务 +$${m.reward}）`;
      const done = m.bonus ? m.bonusEarned : m.status === 'done';
      say(`  ${done ? '✓' : '—'} ${label}`, done ? 'good' : 'dim');
    }
    const doneCount = items.filter(m => m.bonus ? m.bonusEarned : m.status === 'done').length;
    say(`  挑战完成 ${doneCount}/${items.length} · 当前评级 ${computeRating()}`, 'dim');
  }

  function challengeItems() {
    return state.missions.filter(m => m.bonus || m.id === 'm_ghost' || m.id === 'm8b' || m.id === 'm_hr');
  }

  // 结局评级：按挑战 / 可选目标的完成比例给出 C/B/A/S
  function computeRating() {
    const items = challengeItems();
    if (!items.length) return 'C';
    const done = items.filter(m => m.bonus ? m.bonusEarned : m.status === 'done').length;
    const ratio = done / items.length;
    if (ratio >= 0.8) return 'S';
    if (ratio >= 0.6) return 'A';
    if (ratio >= 0.35) return 'B';
    return 'C';
  }

  function cmdHint() {
    if (state.money < 300 && !state.owned.length) {
      say('💡 没钱买程序？悬赏板上的小活（家庭路由器 10.0.0.1）不需要任何程序，accept 后读文件即可回血。', 'info');
    }
    const active = state.missions.filter(m => m.kind === 'main' && m.status === 'active');
    if (!active.length) { say('目前没有进行中的主线任务。', 'dim'); return; }
    say('── 主线提示 ──', 'dim');
    for (const m of active) {
      const h = MISSION_HINTS[m.id];
      if (h) say(`  ${m.id} ${m.title}：${h}`, 'info');
    }
  }

  function cmdPing(arg) {
    if (!arg) { say('用法：ping <ip 或主机名>', 'warn'); return; }
    const n = resolveNode(arg);
    if (!n) { say(`ping: 未知主机 ${arg}`, 'bad'); return; }
    say(`PING ${n.hostname} (${n.ip}) 56(84) bytes of data.`, 'dim');
    for (let i = 1; i <= 3; i++) {
      const ms = (0.2 + Math.random() * 1.3).toFixed(2);
      say(`64 bytes from ${n.ip}: icmp_seq=${i} ttl=64 time=${ms} ms`, 'info');
    }
    say('3 packets transmitted, 3 received, 0% packet loss', 'dim');
  }

  function cmdClues() {
    const list = state.clues || [];
    if (!list.length) {
      say('还没有发现任何登录凭据。读取文件（cat）时如果里面有账号密码，会自动记在这里。', 'dim');
      return;
    }
    say(`── 已知凭据（${list.length}）──`, 'dim');
    for (const c of list) {
      const n = state.nodes.find(x => x.ip === c.ip && x.known);
      say(`  ${c.ip}${n ? ' ' + n.hostname : ''}  ${c.user} / ${c.pass}`, 'info');
    }
    say('用法：connect <ip> -u 用户 -p 密码', 'dim');
  }

  function submit(raw) {
    const line = String(raw || '').trim();
    if (!line) return;
    say('$ ' + line, 'cmd');
    const parts = line.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);
    switch (cmd) {
      case 'help': cmdHelp(); break;
      case 'scan': cmdScan(); break;
      case 'probe': cmdProbe(args[0]); break;
      case 'connect': cmdConnect(args[0], args.slice(1)); break;
      case 'disconnect': cmdDisconnect(); break;
      case 'ls': cmdLs(args[0]); break;
      case 'cat': cmdCat(args[0]); break;
      case 'download': cmdDownload(args[0]); break;
      case 'rm': cmdRm(args[0]); break;
      case 'exe': cmdExe(args[0], args[1]); break;
      case 'exes': cmdExes(); break;
      case 'whoami': cmdWhoami(); break;
      case 'stats': cmdStats(); break;
      case 'challenges': cmdChallenges(); break;
      case 'hint': cmdHint(); break;
      case 'clues': cmdClues(); break;
      case 'ps': cmdPs(); break;
      case 'kill': cmdKill(args[0]); break;
      case 'ping': cmdPing(args[0]); break;
      case 'version': say('HackNet Web 2.0（单文件离线版）', 'info'); break;
      case 'pwd': say('/home/root', 'info'); break;
      case 'date': say(new Date().toString(), 'info'); break;
      case 'sudo': say('你已经是 root 了。', 'info'); break;
      case 'bounce': cmdBounce(args[0]); break;
      case 'bounces': cmdBounces(); break;
      case 'shop': cmdShop(); break;
      case 'buy': cmdBuy(args[0]); break;
      case 'missions': cmdMissions(); break;
      case 'jobs': cmdJobs(); break;
      case 'accept': cmdAccept(args[0]); break;
      case 'decline': cmdDecline(args[0]); break;
      case 'mail': cmdMail(args[0]); break;
      case 'deliver': cmdDeliver(args[0]); break;
      case 'sell': cmdSell(args[0]); break;
      case 'save': say('✓ 存档已写入浏览器本地存储（自动保存已开启）。', 'good'); break;
      case 'export': say('✓ 已导出存档（浏览器中会下载 JSON 文件）。', 'good'); break;
      case 'import': say('正在打开存档文件选择器...', 'dim'); break;
      case 'reset': say('输入 reset confirm 清空存档并重新开始。', 'warn'); break;
      case 'clear': case 'cls': out.push({ text: '', cls: 'clear' }); break;
      default: {
        const sug = suggestCommand(cmd);
        say(`未知命令：${cmd}。${sug ? `是不是想输入 ${sug}？` : '输入 help 查看命令。'}`, 'bad');
      }
    }
  }

  function tick(dt) {
    if (dt <= 0) return;
    if (state.ending) return; // 结局后冻结世界
    state.tickCount += dt;
    state.playTime = (state.playTime || 0) + dt;

    // 1. 运行中的程序
    if (state.running.length) {
      const finished = [];
      for (const r of state.running) {
        r.remain -= dt;
        if (r.remain <= 0) finished.push(r);
      }
      if (finished.length) {
        state.running = state.running.filter(r => !finished.includes(r));
        for (const r of finished) {
          state.ramUsed -= PROGRAMS[r.progId].ram;
          completeExe(r);
        }
      }
    }

    // 2. 追踪
    const n = curNode();
    if (n && state.trace > 0) {
      if (state.traceFrozen > 0) {
        state.traceFrozen -= dt;
        if (state.traceFrozen <= 0) {
          state.traceFrozen = 0;
          say('追踪冻结结束。', 'warn');
        }
      } else {
        const heatMult = 1 + Math.min(0.5, Math.floor(state.heat / 25) * 0.1);
        state.trace -= dt * heatMult;
        if (state.trace <= 10 && state.trace > 0 && !state.traceWarned) {
          state.traceWarned = true;
          say('⚠ 追踪即将完成（剩余不到 10 秒）！尽快 disconnect。', 'warn');
        }
        if (state.trace <= 0) traceComplete();
      }
    }

    // 3. 支线倒计时
    for (const m of state.missions) {
      if (m.kind === 'side' && m.status === 'active' && typeof m.expiresAt === 'number') {
        m.expiresAt -= dt;
        if (m.expiresAt <= 0) {
          m.status = 'failed';
          state.rep -= 1;
          state.heat = Math.min(100, state.heat + 5);
          say(`⏱ 支线任务超时：${m.title}。声望 -1，通缉度 +5。`, 'bad');
        }
      }
    }

    // 4. 通缉度：先判定查抄，再自然衰减
    if (state.heat >= 100) {
      raid();
    } else if (state.heat > 0) {
      state.heat = Math.max(0, state.heat - dt / 25);
    }

    // 5. 悬赏刷新（完成 m1 后才开始生成）
    const m1 = state.missions.find(m => m.id === 'm1');
    if (m1 && m1.status === 'done') {
      let expiredAny = false;
      for (let i = state.offers.length - 1; i >= 0; i--) {
        const o = state.offers[i];
        if (typeof o.ttl === 'number') {
          o.ttl -= dt;
          if (o.ttl <= 0) {
            state.offers.splice(i, 1);
            expiredAny = true;
            say(`📋 悬赏已过期：${o.id} ${o.title}`, 'dim');
          }
        }
      }
      if (expiredAny) state.offerTimer = Math.min(state.offerTimer, 0);
      state.offerTimer -= dt;
      if (state.offerTimer <= 0) {
        state.offerTimer = 60;
        while (state.offers.length < MAX_OFFERS) {
          const o = makeOffer();
          if (!o) break;
          state.offers.push(o);
          say(`📋 新悬赏：${o.id} ${o.title}（$${o.reward}，限时 ${o.deadline}s）`, 'info');
        }
      }
    }
  }

  function drain() {
    return out.splice(0, out.length);
  }

  function markEmailRead(id) {
    const e = state.emails.find(x => x.id === id);
    if (e) e.read = true;
  }

  function markAllEmailsRead() {
    for (const e of state.emails) e.read = true;
  }

  function getStatus() {
    return {
      money: state.money,
      ramUsed: state.ramUsed,
      ramMax: state.ramMax,
      cpuLevel: state.cpuLevel,
      node: curNode() ? {
        ip: curNode().ip, hostname: curNode().hostname, root: curNode().root,
        files: curNode().files.map(f => f.name),
      } : null,
      trace: Math.max(0, state.trace),
      traceMax: state.traceMax,
      traceFrozen: state.traceFrozen,
      traceWarned: state.traceWarned,
      running: state.running.map(r => ({ id: r.id, ip: r.ip, name: (PROGRAMS[r.progId] || { name: r.progId }).name, remain: Math.max(0, r.remain), total: r.total })),
      caught: state.caught,
      stats: {
        earned: state.earned, spent: state.spent, lost: state.lost,
        missionsDone: state.missionsDone, sideDone: state.sideDone, raids: state.raids,
        playTime: state.playTime || 0,
        rating: computeRating(),
      },
      heat: Math.round(state.heat),
      rep: state.rep,
      ending: state.ending,
      bounces: state.bounces.slice(),
      missions: state.missions.map(m => ({
        id: m.id, title: m.title, status: m.status, kind: m.kind, ip: m.ip, file: m.file,
        action: m.action, reward: m.reward, brief: m.brief, faction: m.faction || null,
        expiresAt: typeof m.expiresAt === 'number' ? Math.max(0, m.expiresAt) : null,
        deadline: m.deadline || null,
        bonus: m.bonus || null, bonusEarned: !!m.bonusEarned,
      })),
      offers: state.offers.map(o => ({
        id: o.id, title: o.title, ip: o.ip, file: o.file, action: o.action,
        reward: o.reward, deadline: o.deadline, brief: o.brief,
        ttl: typeof o.ttl === 'number' ? Math.max(0, Math.round(o.ttl)) : null,
        hint: offerHint(o),
      })),
      emails: state.emails.map(e => ({ id: e.id, from: e.from, subject: e.subject, body: e.body, read: e.read, time: e.time, missionId: e.missionId || null })),
      owned: state.owned.slice(),
      ramBought: { ...state.ramBought },
      local: Object.keys(state.local).map(name => ({ name, from: state.local[name].from, content: state.local[name].content })),
      clues: (state.clues || []).map(c => ({ ...c })),
      nodes: state.nodes.filter(n => n.known).map(n => ({
        ip: n.ip, hostname: n.hostname, owner: n.owner, security: n.security,
        firewall: n.firewall, portOpen: n.portOpen, lock: n.lock, trace: n.trace, root: n.root,
      })),
    };
  }

  function serialize() {
    const copy = JSON.parse(JSON.stringify({
      money: state.money, ramMax: state.ramMax, ramUsed: state.ramUsed, running: state.running,
      runningSeq: state.runningSeq, nodeIp: state.nodeIp, trace: state.trace, traceMax: state.traceMax,
      traceFrozen: state.traceFrozen, caught: state.caught, heat: state.heat, rep: state.rep,
      cpuLevel: state.cpuLevel, bounces: state.bounces, nodes: state.nodes, missions: state.missions,
      offers: state.offers, offerSeq: state.offerSeq, offerTimer: state.offerTimer, emails: state.emails,
      owned: state.owned, ramBought: state.ramBought, local: state.local, clues: state.clues || [], ending: state.ending,
      tickCount: state.tickCount, playTime: state.playTime || 0, traceWarned: state.traceWarned,
      earned: state.earned, spent: state.spent, lost: state.lost,
      missionsDone: state.missionsDone, sideDone: state.sideDone, raids: state.raids,
    }));
    return copy;
  }

  function shopList() {
    const items = [];
    for (const p of Object.values(PROGRAMS)) {
      items.push({ id: p.id, kind: 'program', name: p.name, price: priceOf(p), basePrice: p.price, ram: p.ram, desc: p.desc });
    }
    for (const u of UPGRADE_DEFS) {
      items.push({ id: u.id, kind: u.kind, name: u.name, price: priceOf(u), basePrice: u.price, desc: u.desc });
    }
    return items;
  }

  initMissions();

  return {
    state,
    submit,
    tick,
    drain,
    getStatus,
    markEmailRead,
    markAllEmailsRead,
    computeRating,
    getShop: shopList,
    serialize,
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createGame, PROGRAMS, NODE_DEFS, MAIN_MISSIONS, UPGRADE_DEFS };
}
