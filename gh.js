'use strict';

/* GALAXY WARS 2.0 - Stage 1: core engine.
   Single-player only. Input is read through readInput() and game state lives in
   plain objects, so a future co-op/network layer can feed inputs per player. */
(() => {
  const cv = document.getElementById('game');
  if (!cv) throw new Error('Canvas #game was not found.');
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  const W = cv.width || 1280, H = cv.height || 720;
  const $ = id => document.getElementById(id);

  const C = { cyan: '#00eaff', purple: '#a855ff', pink: '#ff45bd', red: '#ff4765', gold: '#ffda68', green: '#6dff9c', white: '#fff' };
  const rand = (a, b) => Math.random() * (b - a) + a;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const prune = (arr, keep) => { let j = 0; for (let i = 0; i < arr.length; i++) if (keep(arr[i])) arr[j++] = arr[i]; arr.length = j; };

  // ---------- SAVE (localStorage, fails safely) ----------
  const KEY = 'galaxywars2.save';
  const DEF = { name: 'PILOT', avatar: '', scores: [], stats: { games: 0, kills: 0, bosses: 0, time: 0 }, shop: {}, inv: { bombs: 0 }, ships: { falcon: 1 }, ship: 'falcon', settings: { quality: 'high', diff: 0, shake: true, fps: false, pauseBlur: true, touch: 'auto', follow: 18 } };
  const save = Object.assign({ v: 2, coins: 0, crystals: 0, high: 0, bestLevel: 1 }, JSON.parse(JSON.stringify(DEF)));
  try {
    const d = JSON.parse(localStorage.getItem(KEY)) || {};
    Object.assign(save, d);
    save.stats = Object.assign({}, DEF.stats, d.stats);
    save.settings = Object.assign({}, DEF.settings, d.settings);
  } catch (e) { /* ignore */ }
  if (!save.shop || typeof save.shop !== 'object') save.shop = {};
  if (!save.inv || typeof save.inv !== 'object') save.inv = { bombs: 0 };
  if (!Array.isArray(save.scores)) save.scores = [];
  save.scores = save.scores.filter(r => r && +r.s > 0).slice(0, 5);
  ['coins', 'crystals', 'high'].forEach(k => { save[k] = Math.max(0, +save[k] || 0); });
  save.bestLevel = Math.max(1, +save.bestLevel || 1);
  save.name = String(save.name || 'PILOT').slice(0, 16);
  if (!/^data:image\/jpeg;base64,/.test(String(save.avatar))) save.avatar = '';
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } };
  const gfx = { glow: true, shake: true, pcap: 500 };
  const DIFF = [1, 1.25, 1.5];
  let dmul = 1, follow = 0.18, fps = 60;

  // ---------- UI ----------
  const ui = {};
  ['score', 'level', 'lives', 'bombs', 'coins', 'crystals', 'high', 'overlay', 'start-btn', 'restart-btn', 'pause-btn', 'overlay-title', 'overlay-text', 'levels']
    .forEach(id => { ui[id] = $(id); });
  const txt = (el, v) => { if (el) el.textContent = v; };
  const menuEl = $('menu');

  // ---------- DATA ----------
  // [color, letter, duration in frames (60 = 1 second)]
  const PW = {
    shield: [C.cyan, 'S', 1200], rapid: [C.gold, 'R', 1500], triple: [C.purple, '3', 1500], speed: [C.green, '>', 1200], magnet: [C.pink, 'M', 1500],
    multi: ['#ff7a1a', 'X', 1800], pierce: ['#b6ff5a', 'P', 1200], slow: ['#8fb7ff', 'F', 900], drone: [C.white, 'D', 1800],
    life: [C.pink, '+', 0], mega: [C.red, 'B', 0]
  };
  const PW_KEYS = Object.keys(PW);
  const PW_W = { life: 0.5, mega: 0.6, multi: 1.6 };
  const PNAME = { shield: 'SHIELD', rapid: 'RAPID FIRE', triple: 'TRIPLE BURST', speed: 'SPEED BOOST', magnet: 'LOOT MAGNET', pierce: 'PIERCING SHOTS', slow: 'TIME SLOW', drone: 'WINGMAN DRONES', life: 'EXTRA LIFE', mega: 'MEGA BOMB' };
  function pickPw() {
    let tot = 0; for (const k of PW_KEYS) tot += PW_W[k] || 1;
    let r = Math.random() * tot;
    for (const k of PW_KEYS) { r -= PW_W[k] || 1; if (r <= 0) return k; }
    return 'shield';
  }
  const ET = {
    scout: { hp: 1, sp: 2.4, r: 16, col: C.red, pts: 100, sh: [[0, 19], [-19, -14], [0, -5], [19, -14]] },
    zig: { hp: 2, sp: 1.9, r: 20, col: C.purple, pts: 180, sh: [[0, 20], [-22, 0], [-14, -16], [14, -16], [22, 0]] },
    tank: { hp: 6, sp: 1.1, r: 25, col: C.gold, pts: 350, sh: [[-22, -17], [22, -17], [26, 10], [0, 22], [-26, 10]] },
    kami: { hp: 2, sp: 2.2, r: 17, col: C.pink, pts: 220, sh: [[0, 22], [-12, -4], [-18, -18], [0, -8], [18, -18], [12, -4]] }
  };

  // ---------- STATE ----------
  let st = 'menu', score, level, lives, bombs, kills, goal, shake = 0, raf = 0, last = 0, P, boss, banner = { t: 0, s: '' };
  let bullets = [], ebul = [], enemies = [], items = [], parts = [], stars = [];
  const T = { shield: 0, rapid: 0, triple: 0, speed: 0, magnet: 0, over: 0, dbl: 0, multi: 0, pierce: 0, slow: 0, drone: 0, inv: 0, shoot: 0, spawn: 0 };
  const keys = Object.create(null), touch = { l: false, r: false, fire: false };
  const ptr = { x: W / 2, y: H - 100 };
  let multiN = 0, droneT = 0, toast = { t: 0, s: '' };
  let runActive = false, runKills = 0, runBosses = 0, runTime = 0, resetArm = 0, resetTimer = 0;
  let ptrDown = false, startLvl = 1, tk = 0, flash = 0, theme = -1, neb = null, vig = null, nebY = 0;
  const rings = [];

  function hud() {
    txt(ui.score, score); txt(ui.level, level); txt(ui.lives, lives); txt(ui.bombs, bombs);
    txt(ui.coins, save.coins); txt(ui.crystals, save.crystals); txt(ui.high, Math.max(save.high, score || 0));
  }
  function overlay(title, text, btn, canRestart) {
    txt(ui['overlay-title'], title); txt(ui['overlay-text'], text); txt(ui['start-btn'], btn);
    ui['restart-btn'].classList.toggle('hidden', !canRestart);
    $('ps-btn').classList.toggle('hidden', !canRestart);
    $('menu-btn').classList.toggle('hidden', st === 'error');
    ui.overlay.classList.remove('hidden');
  }
  function renderLevels() {
    const box = ui.levels; if (!box) return;
    box.textContent = '';
    for (let n = 1; n <= 30; n++) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = n; b.disabled = n > save.bestLevel;
      b.className = 'lvl' + (n === startLvl ? ' on' : '') + (n % 10 === 0 ? ' boss' : n % 5 === 0 ? ' mini' : '');
      b.title = n % 10 === 0 ? 'Level ' + n + ' - Boss' : n % 5 === 0 ? 'Level ' + n + ' - Mini-boss' : 'Level ' + n;
      b.addEventListener('click', () => { startLvl = n; startGame(); });
      box.appendChild(b);
    }
  }

  const THEMES = [['#6a2dd8', '#0a86c8', '#c0399a'], ['#0f8f7a', '#2754d8', '#7a2dd8'], ['#c0392b', '#7a2dd8', '#e08a1e'], ['#1b6fd8', '#c0399a', '#18b8a0']];
  const themeFor = l => Math.floor((l - 1) / 5) % THEMES.length;
  function buildNebula(t) {
    theme = t; neb = document.createElement('canvas'); neb.width = W; neb.height = H;
    const n = neb.getContext('2d'), cols = THEMES[t];
    n.fillStyle = '#050313'; n.fillRect(0, 0, W, H);
    n.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const x = rand(0, W), y = rand(0, H), r = rand(160, 340), col = cols[i % 3];
      for (const oy of [-H, 0, H]) {
        const g = n.createRadialGradient(x, y + oy, 0, x, y + oy, r);
        g.addColorStop(0, col + '40'); g.addColorStop(1, col + '00');
        n.fillStyle = g; n.fillRect(0, 0, W, H);
      }
    }
  }
  const syncTheme = () => { if (themeFor(level) !== theme) buildNebula(themeFor(level)); };
  function makeStars() {
    stars = Array.from({ length: 170 }, () => {
      const z = Math.random();
      return { x: rand(0, W), y: rand(0, H), z, sp: 0.3 + z * 2.6, s: 0.7 + z * 1.8, a: rand(0.4, 1), tw: rand(0, 6.28), col: ['#b9c8ff', '#ffffff', '#ffd9f4', '#bff6ff'][Math.floor(rand(0, 4))] };
    });
    vig = document.createElement('canvas'); vig.width = 320; vig.height = 180;
    const v = vig.getContext('2d'), g = v.createRadialGradient(160, 90, 60, 160, 90, 190);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,10,0.65)');
    v.fillStyle = g; v.fillRect(0, 0, 320, 180);
    buildNebula(0);
  }

  function resetGame() {
    score = 0; level = startLvl; lives = 5; bombs = 3; kills = 0; goal = 6 + level * 2; boss = null; shake = 0;
    P = { x: W / 2, y: H - 90, speed: 6, r: 12, dmg: 1.5, rate: 11, bank: 0 };
    bullets = []; ebul = []; enemies = []; items = []; parts = [];
    for (const k in T) T[k] = 0;
    multiN = 0; droneT = 0; toast.t = 0;
    T.spawn = 40; ptrDown = false;
    keys.Space = keys.KeyX = false; touch.l = touch.r = touch.fire = false;
    banner = { t: 120, s: 'LEVEL ' + level };
    rings.length = 0; flash = 0; runKills = 0; runBosses = 0; runTime = 0; syncTheme();
    hud();
  }

  function startGame() {
    if (st === 'paused') { st = 'playing'; ui.overlay.classList.add('hidden'); return; }
    closePanels(); menuEl.classList.add('hidden');
    startLvl = clamp(startLvl, 1, save.bestLevel);
    resetGame(); applyShop(); runActive = true; st = 'playing'; ui.overlay.classList.add('hidden');
  }
  function restartGame() { finishRun(); st = 'menu'; startGame(); }
  function pauseGame() {
    if (st === 'playing') { st = 'paused'; overlay('PAUSED', 'THE GALAXY CAN WAIT', 'RESUME', true); }
    else if (st === 'paused') startGame();
  }
  function finishRun() {
    if (!runActive) return;
    runActive = false;
    const t = save.stats; t.games++; t.kills += runKills; t.bosses += runBosses; t.time += Math.round(runTime);
    if (score > 0) { save.scores.push({ s: score, l: level, d: Date.now() }); save.scores.sort((a, b) => b.s - a.s); save.scores.length = Math.min(5, save.scores.length); }
    if (score > save.high) save.high = score;
    save.bestLevel = Math.max(save.bestLevel, level);
    store();
  }
  function gameOver() {
    st = 'gameover';
    const isNew = score > save.high;
    finishRun(); hud();
    overlay('GAME OVER', `SCORE ${score} · LEVEL ${level}${isNew ? ' · NEW HIGH SCORE!' : ''}`, 'PLAY AGAIN', false);
  }

  // ---------- MENU / PROFILE / SETTINGS ----------
  // ---------- SHOP ----------
  const ANG = { 1: [0], 2: [-0.12, 0.12], 3: [-0.25, 0, 0.25], 4: [-0.4, -0.14, 0.14, 0.4], 5: [-0.6, -0.3, 0, 0.3, 0.6], 6: [-0.9, -0.55, -0.18, 0.18, 0.55, 0.9] };
  const LABEL = { over: 'OVERDRIVE', dbl: '2X SCORE', multi: 'MULTI SHOT', slow: 'TIME SLOW', pierce: 'PIERCING', drone: 'DRONES' };
  // Permanent items have levels (save.shop). Items with "stock" are temporary boosts kept in save.inv and used when a run starts.
  const SHOP = [
    { id: 'bombs', name: 'Starting Bombs', desc: 'Start every run with +1 bomb.', cur: 'coins', cost: [150, 300, 600] },
    { id: 'lives', name: 'Extra Starting Life', desc: 'Start every run with +1 life.', cur: 'coins', cost: [300, 700] },
    { id: 'damage', name: 'Weapon Power', desc: '+15% bullet damage per level.', cur: 'coins', cost: [100, 200, 350, 550, 800] },
    { id: 'rate', name: 'Fire Rate', desc: '+8% shooting speed per level.', cur: 'coins', cost: [120, 240, 400, 650] },
    { id: 'shield', name: 'Launch Shield', desc: 'Start every run with an 8 second shield per level.', cur: 'coins', cost: [200, 400, 700] },
    { id: 'speed', name: 'Thrusters', desc: '+5% ship speed per level.', cur: 'coins', cost: [250, 600, 1200] },
    { id: 'luck', name: 'Crystal Finder', desc: '+2% crystal drop chance per level.', cur: 'coins', cost: [300, 800, 1800] },
    { id: 'gun3', name: '3-Way Shot', desc: 'Your gun fires 3 shots in a fan.', cur: 'coins', cost: [300], fan: 3 },
    { id: 'gun4', name: '4-Way Shot', desc: 'Your gun fires 4 shots. Needs 3-Way Shot.', cur: 'crystals', cost: [20], req: 'gun3', fan: 4 },
    { id: 'gun5', name: '5-Way Shot', desc: 'Your gun fires 5 shots. Needs 4-Way Shot.', cur: 'coins', cost: [1200], req: 'gun4', fan: 5 },
    { id: 'gun6', name: '6-Way Shot', desc: 'Your gun fires 6 shots in a wide fan. Needs 5-Way Shot.', cur: 'crystals', cost: [50], req: 'gun5', fan: 6 },
    { id: 'magnet', name: 'Loot Magnet', desc: 'Coins and crystals fly to you from farther away.', cur: 'crystals', cost: [8, 20] },
    { id: 'pack', name: 'Bomb Pack', desc: '+1 bomb for your next run.', cur: 'coins', cost: [60], stock: 9 },
    { id: 'tb_shield', name: 'Shield Boost', desc: 'Shield for the first 45 seconds.', cur: 'coins', cost: [90], stock: 5, t: 'shield', sec: 45 },
    { id: 'tb_rapid', name: 'Rapid Fire Boost', desc: 'Faster shooting for 60 seconds.', cur: 'coins', cost: [80], stock: 5, t: 'rapid', sec: 60 },
    { id: 'tb_triple', name: 'Triple Burst Boost', desc: 'Two extra shots for 60 seconds.', cur: 'coins', cost: [100], stock: 5, t: 'triple', sec: 60 },
    { id: 'tb_magnet', name: 'Magnet Boost', desc: 'Pulls all loot to you for 80 seconds.', cur: 'coins', cost: [70], stock: 5, t: 'magnet', sec: 80 },
    { id: 'tb_life', name: 'Extra Life', desc: '+1 life for your next run.', cur: 'crystals', cost: [15], stock: 3, life: 1 },
    { id: 'tb_over', name: 'Overdrive Boost', desc: '+2 gun streams for 55 seconds.', cur: 'crystals', cost: [12], stock: 5, t: 'over', sec: 55 },
    { id: 'tb_dbl', name: 'Double Score Boost', desc: 'Score x2 for 80 seconds.', cur: 'crystals', cost: [6], stock: 5, t: 'dbl', sec: 80 },
    { id: 'tb_drone', name: 'Wingman Drones Boost', desc: 'Two drones shoot beside you for 60 seconds.', cur: 'coins', cost: [110], stock: 5, t: 'drone', sec: 60 },
    { id: 'tb_pierce', name: 'Piercing Boost', desc: 'Shots pass through enemies for 50 seconds.', cur: 'crystals', cost: [8], stock: 5, t: 'pierce', sec: 50 }
  ];
  const ik = it => (it.id === 'pack' ? 'bombs' : it.id);
  const cnt = k => save.inv[k] | 0;
  function lvl(id) { return save.shop[id] | 0; }
  const have = it => (it.stock ? cnt(ik(it)) : lvl(it.id));
  const maxOf = it => it.stock || it.cost.length;
  const priceOf = it => it.cost[it.stock ? 0 : have(it)];
  const streams = () => (lvl('gun6') ? 6 : lvl('gun5') ? 5 : lvl('gun4') ? 4 : lvl('gun3') ? 3 : 1);
  function sanitizeShop() {
    const old = save.shop || {}, sh = {}, iv = {};
    if (old.triple && !old.gun3) old.gun3 = 1; // migrate the old Triple Shot / Wide Spread items
    if (old.spread) { old.gun3 = 1; old.gun4 = 1; old.gun5 = 1; }
    SHOP.forEach(it => {
      if (it.stock) iv[ik(it)] = clamp((+(save.inv || {})[ik(it)] || 0) | 0, 0, it.stock);
      else sh[it.id] = clamp((+old[it.id] || 0) | 0, 0, it.cost.length);
    });
    const own = { falcon: 1 };
    SHIPS.forEach(sp => { if (save.ships && save.ships[sp.id]) own[sp.id] = 1; });
    save.ships = own; if (!own[save.ship]) save.ship = 'falcon';
    save.shop = sh; save.inv = iv;
  }
  function applyShop() {
    const sh = curShip(), base = Math.min(9, 3 + lvl('bombs') + sh.bombs), use = Math.min(9 - base, cnt('bombs'));
    lives = Math.min(9, 5 + lvl('lives') + sh.lives); bombs = base + use; save.inv.bombs = cnt('bombs') - use;
    P.dmg = 1.5 * sh.dmg * (1 + 0.15 * lvl('damage')); P.rate = 11 / (sh.rate * (1 + 0.08 * lvl('rate'))); P.speed = 6 * sh.spd * (1 + 0.05 * lvl('speed')); P.r = sh.r;
    T.shield = 480 * lvl('shield');
    SHOP.forEach(it => {
      if (!it.stock || it.id === 'pack' || cnt(it.id) <= 0) return;
      save.inv[it.id] = cnt(it.id) - 1;
      if (it.life) lives = Math.min(9, lives + 1); else T[it.t] = Math.max(T[it.t], it.sec * 60);
    });
    store(); hud();
  }
  function buy(it) {
    if (have(it) >= maxOf(it) || (it.req && !lvl(it.req))) return;
    const p = priceOf(it);
    if (save[it.cur] < p) { txt($('shop-msg'), `Not enough ${it.cur}.`); return; }
    save[it.cur] -= p;
    if (it.stock) save.inv[ik(it)] = cnt(ik(it)) + 1; else save.shop[it.id] = lvl(it.id) + 1;
    store(); hud(); refreshShop(); txt($('shop-msg'), `Bought: ${it.name}`);
  }
  function fanIcon(n) {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = 64; c.height = 48; c.className = 'fan'; x.strokeStyle = C.cyan; x.lineWidth = 2.5; x.lineCap = 'round';
    for (const a of ANG[n]) { x.beginPath(); x.moveTo(32 + Math.sin(a) * 6, 44); x.lineTo(32 + Math.sin(a) * 38, 44 - Math.cos(a) * 38); x.stroke(); }
    return c;
  }
  let shopTab = 'ships';
  const priceTxt = p => [p.c ? `${p.c} ●` : '', p.g ? `${p.g} ◆` : ''].filter(Boolean).join('  ');
  const canPay = p => save.coins >= (p.c || 0) && save.crystals >= (p.g || 0);
  const pct = v => `${Math.round(v * 100)}%`;
  function shipIcon(sh) {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = 84; c.height = 72; c.className = 'fan'; x.translate(42, 34); x.scale(1.15, 1.15); paintShip(x, sh, 12);
    return c;
  }
  function equipShip(sh) { save.ship = sh.id; store(); refreshShop(); refreshProfile(); txt($('shop-msg'), `${sh.name} equipped.`); }
  function buyShip(sh) {
    if (save.ships[sh.id]) { equipShip(sh); return; }
    if (!canPay(sh.price)) { txt($('shop-msg'), `Not enough ${save.coins < (sh.price.c || 0) ? 'coins' : 'crystals'}.`); return; }
    save.coins -= sh.price.c || 0; save.crystals -= sh.price.g || 0; save.ships[sh.id] = 1;
    hud(); equipShip(sh); txt($('shop-msg'), `${sh.name} unlocked and equipped!`);
  }
  function makeRow(icon, name, desc, sub, label, off, onClick) {
    const row = document.createElement('div'), lead = document.createElement('div'), info = document.createElement('div'), nm = document.createElement('b');
    const ds = document.createElement('p'), lv = document.createElement('span'), bt = document.createElement('button');
    row.className = 'item'; lead.className = 'lead'; lv.className = 'lvl-t';
    nm.textContent = name; ds.textContent = desc; lv.textContent = sub; bt.type = 'button'; bt.textContent = label; bt.disabled = !!off;
    if (onClick) bt.addEventListener('click', onClick);
    if (icon) lead.appendChild(icon);
    info.appendChild(nm); info.appendChild(ds); info.appendChild(lv); lead.appendChild(info); row.appendChild(lead); row.appendChild(bt);
    return row;
  }
  function refreshShop() {
    txt($('shop-coins'), save.coins); txt($('shop-crystals'), save.crystals);
    ['ships', 'upgrades', 'boosts'].forEach(t => { const b = $('tab-' + t); if (b) b.classList.toggle('on', t === shopTab); });
    const box = $('shop-list'); if (!box) return;
    box.textContent = '';
    if (shopTab === 'ships') {
      SHIPS.forEach(sh => {
        const own = !!save.ships[sh.id], cur = save.ship === sh.id;
        const stats = `Lives ${5 + sh.lives} · Speed ${pct(sh.spd)} · Damage ${pct(sh.dmg)} · Fire rate ${pct(sh.rate)}${sh.bombs ? ' · +1 bomb' : ''}`;
        box.appendChild(makeRow(shipIcon(sh), sh.name + (sh.legend ? '  ★ LEGENDARY' : ''), sh.desc, stats,
          cur ? 'EQUIPPED' : own ? 'EQUIP' : priceTxt(sh.price), cur || (!own && !canPay(sh.price)), cur ? null : () => buyShip(sh)));
      });
      return;
    }
    const kind = shopTab === 'upgrades' ? 'perm' : 'temp';
    [['coins', 'COINS', '●'], ['crystals', 'CRYSTALS', '◆']].forEach(([cur, title, sym]) => {
      const items = SHOP.filter(it => (it.stock ? 'temp' : 'perm') === kind && it.cur === cur);
      if (!items.length) return;
      const h = document.createElement('h3'); h.textContent = `BUY WITH ${title}`; box.appendChild(h);
      items.forEach(it => {
        const max = maxOf(it), n = have(it), done = n >= max, locked = !!it.req && !lvl(it.req);
        const desc = it.stock && it.id !== 'pack' && !it.life ? `${it.desc} Used automatically when you press PLAY.` : it.desc;
        const sub = it.stock ? `In stock: ${n}/${max}` : max === 1 ? (done ? 'OWNED' : 'NOT OWNED') : `Level ${n}/${max}`;
        const label = done ? (it.stock ? 'FULL' : max === 1 ? 'OWNED' : 'MAXED') : locked ? 'LOCKED' : `${priceOf(it)} ${sym}`;
        box.appendChild(makeRow(it.fan ? fanIcon(it.fan) : null, it.name, desc, sub, label, done || locked || save[cur] < priceOf(it), () => buy(it)));
      });
    });
  }

  const panels = ['profile', 'settings', 'shop'].map(id => $(id));
  const panelOpen = () => panels.some(p => p && !p.classList.contains('hidden'));
  function closePanels() { panels.forEach(p => p && p.classList.add('hidden')); }
  function openPanel(id) { closePanels(); if (id === 'profile') refreshProfile(); else if (id === 'shop') refreshShop(); else syncSettingsUI(); $(id).classList.remove('hidden'); }
  function showMenu() {
    st = 'menu'; ui.overlay.classList.add('hidden'); closePanels(); menuEl.classList.remove('hidden');
    startLvl = clamp(startLvl, 1, save.bestLevel);
    resetGame(); refreshProfile(); renderLevels();
  }
  function quitToMenu() { finishRun(); showMenu(); }

  const rankOf = h => (h >= 150000 ? 'LEGEND' : h >= 60000 ? 'COMMANDER' : h >= 20000 ? 'ACE' : h >= 5000 ? 'PILOT' : 'CADET');
  const fmtTime = t => `${Math.floor(t / 3600)}h ${Math.floor((t % 3600) / 60)}m`;
  function paintAvatar(el) {
    if (!el) return;
    if (save.avatar) { el.style.backgroundImage = `url("${save.avatar}")`; el.textContent = ''; }
    else { el.style.backgroundImage = 'none'; el.textContent = (save.name.charAt(0) || 'P').toUpperCase(); }
  }
  function refreshProfile() {
    paintAvatar($('menu-avatar')); paintAvatar($('prof-avatar')); txt($('menu-name'), save.name);
    txt($('menu-sub'), `HIGH SCORE ${save.high} · BEST LEVEL ${save.bestLevel} · SHIP ${curShip().name}`);
    const ni = $('name-input'); if (ni && document.activeElement !== ni) ni.value = save.name;
    const t = save.stats, box = $('stats');
    if (box) {
      box.textContent = '';
      [['RANK', rankOf(save.high)], ['HIGH SCORE', save.high], ['BEST LEVEL', save.bestLevel], ['GAMES PLAYED', t.games], ['ENEMIES DESTROYED', t.kills], ['BOSSES DEFEATED', t.bosses], ['PLAY TIME', fmtTime(t.time)], ['COINS', save.coins], ['CRYSTALS', save.crystals]].forEach(([l, v]) => {
        const d = document.createElement('div'), b = document.createElement('b');
        d.textContent = l; b.textContent = v; d.appendChild(b); box.appendChild(d);
      });
    }
    const ol = $('scores');
    if (ol) {
      ol.textContent = '';
      if (!save.scores.length) { const li = document.createElement('li'); li.textContent = 'No scores yet. Play a game!'; ol.appendChild(li); }
      save.scores.forEach(r => { const li = document.createElement('li'); li.textContent = `${r.s} · level ${r.l} · ${new Date(r.d).toLocaleDateString()}`; ol.appendChild(li); });
    }
  }
  function setAvatar(file) {
    if (!file || !/^image\//.test(file.type)) return;
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const m = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 128, 128);
      save.avatar = c.toDataURL('image/jpeg', 0.8); URL.revokeObjectURL(url); store(); refreshProfile();
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }
  function applySettings() {
    const o = save.settings;
    if (!['high', 'medium', 'low'].includes(o.quality)) o.quality = 'high';
    if (!['auto', 'on', 'off'].includes(o.touch)) o.touch = 'auto';
    o.diff = clamp(o.diff | 0, 0, 2); o.follow = clamp(+o.follow || 18, 8, 35);
    gfx.glow = o.quality === 'high'; gfx.shake = !!o.shake; gfx.pcap = { high: 500, medium: 350, low: 150 }[o.quality];
    dmul = DIFF[o.diff]; follow = o.follow / 100;
    document.body.classList.toggle('touch-on', o.touch === 'on'); document.body.classList.toggle('touch-off', o.touch === 'off');
  }
  function syncSettingsUI() {
    const o = save.settings;
    $('set-quality').value = o.quality; $('set-diff').value = String(o.diff); $('set-touch').value = o.touch; $('set-follow').value = o.follow;
    $('set-shake').checked = !!o.shake; $('set-fps').checked = !!o.fps; $('set-pause').checked = !!o.pauseBlur;
  }

  // ---------- EFFECTS ----------
  function boom(x, y, col, n = 18) {
    if (n >= 18 && rings.length < 12) rings.push({ x, y, r: 6, max: n * 3.2, col, life: 1 });
    if (parts.length > gfx.pcap) return;
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.283), s = rand(0.8, 4.2);
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(18, 38), max: 38, s: rand(1.5, 4), col });
    }
  }
  const addScore = n => { score += Math.round(n * dmul * (T.dbl > 0 ? 2 : 1)); hud(); };

  // ---------- WEAPONS ----------
  function shoot() {
    if (T.shoot > 0) return;
    let n = streams();
    if (T.multi > 0) n += multiN;
    if (T.over > 0) n += 2;
    n = Math.min(6, n);
    const fire = a => bullets.push({ x: P.x + Math.sin(a) * 14, y: P.y - 22, vx: Math.sin(a) * 11, vy: -Math.cos(a) * 11, a, r: 4, dmg: P.dmg, pierce: T.pierce > 0 });
    ANG[n].forEach(fire);
    if (T.triple > 0) { fire(-0.45); fire(0.45); }
    T.shoot = T.rapid > 0 ? P.rate * 0.46 : P.rate;
  }
  function aim(x, y, sp, off = 0, r = 6) {
    const a = Math.atan2(P.y - y, P.x - x) + off;
    sp *= 1 + (dmul - 1) * 0.5;
    ebul.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r });
  }
  function bomb(dmg) {
    for (const e of enemies) killEnemy(e);
    enemies.length = 0; ebul.length = 0;
    if (boss) boss.hp -= dmg;
    boom(P.x, P.y, C.gold, 40); shake = 18;
  }
  function useBomb() {
    if (st !== 'playing' || bombs <= 0) return;
    bombs--; bomb(40); hud();
  }

  // ---------- ENEMIES ----------
  function spawnEnemy() {
    const pool = ['scout', 'scout', 'zig'];
    if (level >= 3) pool.push('tank', 'zig');
    if (level >= 5) pool.push('kami', 'kami');
    const k = pool[Math.floor(Math.random() * pool.length)], d = ET[k];
    const e = { k, x: rand(40, W - 40), y: -30, ph: rand(0, 6.28), hp: Math.max(1, Math.round(d.hp * (1 + level * 0.05) * dmul)), sp: d.sp * 0.85 * (1 + level * 0.03) * (1 + (dmul - 1) * 0.6), r: d.r, col: d.col, pts: d.pts, ft: rand(110, 200), flash: 0, dead: false };
    e.bx = e.x; enemies.push(e);
  }
  function updateEnemy(e, dt) {
    e.ph += 0.045 * dt; e.flash = Math.max(0, e.flash - dt);
    e.y += e.sp * dt;
    if (e.k === 'zig') e.x = e.bx + Math.sin(e.ph) * 80;
    if (e.k === 'kami') e.x += clamp(P.x - e.x, -2.6, 2.6) * 0.8 * dt;
    e.ft -= dt;
    if (e.ft <= 0 && (e.k === 'zig' || e.k === 'tank') && e.y > 0) {
      aim(e.x, e.y + 16, (2.6 + level * 0.06));
      if (e.k === 'tank' && level >= 4) { aim(e.x, e.y + 16, (2.6 + level * 0.06), 0.3); aim(e.x, e.y + 16, (2.6 + level * 0.06), -0.3); }
      e.ft = e.k === 'tank' ? 150 : 190;
    }
  }
  function drop(x, y, t) { items.push({ x, y, t, r: 14, vy: 1.8 }); }
  function killEnemy(e) {
    if (e.dead) return;
    e.dead = true; kills++; runKills++; addScore(e.pts); boom(e.x, e.y, e.col);
    if (Math.random() < 0.6) drop(e.x, e.y, 'coin');
    if (Math.random() < 0.06 + level * 0.003 + lvl('luck') * 0.02) drop(e.x + 10, e.y, 'crystal');
    if (Math.random() < 0.18) drop(e.x - 10, e.y, pickPw());
  }

  // ---------- BOSSES (mini-boss every 5 levels, boss every 10; every boss has its own look, movement and attacks) ----------
  const BOSSES = {
    sentinel: { name: 'SENTINEL', r: 44, col: '#a855ff' }, raider: { name: 'RAIDER', r: 40, col: '#ff7a3a' }, warden: { name: 'WARDEN', r: 46, col: '#3dffb0' },
    titan: { name: 'TITAN', r: 60, col: '#ff4765' }, nova: { name: 'NOVA', r: 56, col: '#ff45bd' }, phantom: { name: 'PHANTOM', r: 54, col: '#9fb4ff' }
  };
  const bs = k => k * (1 + (dmul - 1) * 0.5);
  function shot(x, y, a, sp, r, col, extra) { ebul.push(Object.assign({ x, y, vx: Math.cos(a) * bs(sp), vy: Math.sin(a) * bs(sp), r, col }, extra)); }
  function shotAt(x, y, sp, off, r, col, extra) { shot(x, y, Math.atan2(P.y - y, P.x - x) + off, sp, r, col, extra); }
  function stream(b, dt, every, fn) {
    if (b.stream <= 0) return;
    b.stream -= dt; b.sc -= dt;
    if (b.sc <= 0) { b.sc = every; fn(); }
  }
  function updateBeam(b, dt) {
    const m = b.beam; m.t -= dt;
    if (m.st === 'tele') { if (m.t <= 0) { m.st = 'fire'; m.t = m.d = 70; } return; }
    m.a = m.a0 + (m.a1 - m.a0) * (1 - m.t / m.d);
    const dx = P.x - b.x, dy = P.y - (b.y + 30), sn = Math.sin(m.a), cs = Math.cos(m.a);
    if (dx * sn + dy * cs > 0 && Math.abs(dx * cs - dy * sn) < 16 + P.r) hurt();
    if (m.t <= 0) b.beam = null;
  }
  const BOSS_AI = {
    // SENTINEL: slow fortress. Aimed bursts, then a rotating spiral storm.
    sentinel(b, dt, enr, rate, sp) {
      b.x = W / 2 + Math.sin(b.ph) * W * 0.28; b.y += (130 - b.y) * 0.04 * dt;
      stream(b, dt, enr ? 5 : 7, () => { b.ang += 0.28; const n = enr ? 6 : 4; for (let k = 0; k < n; k++) shot(b.x, b.y, b.ang + k * 6.283 / n, 2.6, 6, b.col); });
      if (b.stream > 0 || b.y < 100) return;
      b.t -= dt * rate; if (b.t > 0) return;
      if (b.n++ % 2 === 0) { for (const o of [-0.2, 0, 0.2]) shotAt(b.x, b.y + 30, sp + 0.6, o, 7, b.col); b.t = 50; }
      else { b.stream = 150; b.sc = 0; b.t = 90; toast = { t: 70, s: 'SPIRAL STORM' }; }
    },
    // RAIDER: fast wasp. Strafes and shoots, then telegraphs and DIVES at you.
    raider(b, dt, enr, rate, sp) {
      if (b.st === 'hover') {
        b.x = W / 2 + Math.sin(b.ph * 2) * W * 0.33; b.y += (115 - b.y) * 0.06 * dt;
        if (b.y < 100) return;
        b.t -= dt * rate; b.dv -= dt * rate;
        if (b.dv <= 0) { b.st = 'tele'; b.tt = 45; b.tx = P.x; toast = { t: 60, s: 'DIVE ATTACK' }; return; }
        if (b.t <= 0) {
          b.t = 38;
          if (b.n++ % 3 === 2) for (let i = -2; i <= 2; i++) shotAt(b.x, b.y + 30, sp + 0.8, i * 0.2, 6, b.col);
          else { shotAt(b.x - 18, b.y + 24, sp + 1.2, 0, 6, b.col); shotAt(b.x + 18, b.y + 24, sp + 1.2, 0, 6, b.col); }
        }
      } else if (b.st === 'tele') {
        b.tt -= dt; b.x += (b.tx - b.x) * 0.12 * dt; b.flash = 2;
        if (b.tt <= 0) b.st = 'dive';
      } else if (b.st === 'dive') {
        b.y += 15 * dt;
        if (b.y >= H - 110) { b.st = 'back'; shake = 14; for (let i = 0; i < 12; i++) shot(b.x, b.y, i * 0.5236, 2.6, 6, b.col); }
      } else { b.y -= 7 * dt; if (b.y <= 115) { b.y = 115; b.st = 'hover'; b.dv = enr ? 170 : 260; } }
    },
    // WARDEN: crystal guardian. Bullet walls with a gap to slip through, then slow big orbs.
    warden(b, dt, enr, rate) {
      b.x = W / 2 + Math.sin(b.ph * 0.7) * W * 0.22; b.y += (125 - b.y) * 0.04 * dt;
      if (b.y < 100) return;
      b.t -= dt * rate; if (b.t > 0) return;
      if (b.n++ % 3 === 2) { for (const o of [-0.5, -0.25, 0, 0.25, 0.5]) shotAt(b.x, b.y + 30, 2.2, o, 10, b.col, { home: enr ? 90 : 0 }); b.t = 70; }
      else {
        const gap = rand(160, W - 160), gw = enr ? 150 : 190;
        for (let x = 24; x < W; x += 40) if (Math.abs(x - gap) > gw / 2) shot(x, -10, 1.5708, 2.6, 8, b.col);
        b.t = 80; toast = { t: 60, s: 'BULLET WALL' };
      }
    },
    // TITAN: heavy dreadnought. Triple cannons, missile rain, and a sweeping LASER.
    titan(b, dt, enr, rate, sp) {
      if (b.beam) { updateBeam(b, dt); return; }
      b.x = W / 2 + Math.sin(b.ph * 0.6) * W * 0.25; b.y += (125 - b.y) * 0.04 * dt;
      if (b.y < 100) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 3;
      if (n === 0) { for (const dx of [-48, 0, 48]) shotAt(b.x + dx, b.y + 40, sp + 1.2, 0, 9, b.col); b.t = 55; }
      else if (n === 1) { for (let i = 0; i < (enr ? 12 : 8); i++) shot(rand(30, W - 30), -10, 1.5708, rand(2.8, 4.4), 7, '#ffb347'); b.t = 70; toast = { t: 60, s: 'MISSILE RAIN' }; }
      else { const d = Math.random() < 0.5 ? 1 : -1; b.beam = { st: 'tele', t: 50, a0: -0.75 * d, a1: 0.75 * d, a: -0.75 * d, d: 70 }; toast = { t: 70, s: 'LASER SWEEP' }; b.t = 40; }
    },
    // NOVA: star core. Galaxy spiral, expanding pulse rings, and homing orbs.
    nova(b, dt, enr, rate) {
      b.x = W / 2 + Math.sin(b.ph * 0.8) * W * 0.3; b.y += (130 + Math.sin(b.ph * 1.6) * 18 - b.y) * 0.05 * dt;
      if (b.rings > 0) { b.rt -= dt; if (b.rt <= 0) { b.rt = 24; b.rings--; for (let i = 0; i < 18; i++) shot(b.x, b.y, b.rings * 0.2 + i * 6.283 / 18, 2.6, 6, b.col); } }
      stream(b, dt, enr ? 4 : 6, () => { b.ang += 0.21; for (let k = 0; k < 3; k++) shot(b.x, b.y, b.ang + k * 2.0944, 2.5, 6, k % 2 ? '#00eaff' : b.col); });
      if (b.stream > 0 || b.rings > 0 || b.y < 100) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 3;
      if (n === 0) { b.stream = 200; b.sc = 0; b.t = 120; toast = { t: 70, s: 'GALAXY SPIRAL' }; }
      else if (n === 1) { b.rings = 3; b.rt = 0; b.t = 80; toast = { t: 60, s: 'NOVA PULSE' }; }
      else { for (const o of [-0.6, -0.2, 0.2, 0.6]) shotAt(b.x, b.y + 20, 2.1, o, 9, '#00eaff', { home: 130 }); b.t = 90; toast = { t: 60, s: 'HOMING ORBS' }; }
    },
    // PHANTOM: ghost. Blinks across the arena, leaves delayed MINES, fires fans and rings.
    phantom(b, dt, enr, rate, sp) {
      if (b.ps === 'out') { b.al = Math.max(0, b.al - 0.06 * dt); if (b.al <= 0) { b.x = rand(160, W - 160); b.y = rand(110, 210); b.ps = 'in'; } return; }
      if (b.ps === 'in') {
        b.al = Math.min(1, b.al + 0.06 * dt);
        if (b.al >= 1) {
          b.ps = 'vis';
          for (let i = -3; i <= 3; i++) shotAt(b.x, b.y + 20, sp + 0.4, i * 0.28, 7, b.col);
          for (let k = 0; k < (enr ? 4 : 3); k++) shot(b.x + rand(-120, 120), b.y + rand(40, 120), 0, 0, 8, '#ffffff', { fuse: 70 + k * 12, mine: 1 });
        }
        return;
      }
      b.y += (150 - b.y) * 0.04 * dt; b.x = clamp(b.x + Math.sin(b.ph * 2) * 1.4 * dt, 120, W - 120);
      if (b.y < 100) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 3;
      if (n === 0) { for (let i = -1; i <= 1; i++) shotAt(b.x, b.y + 30, sp + 1.4, i * 0.12, 7, b.col); b.t = 45; }
      else if (n === 1) { b.ps = 'out'; b.t = enr ? 60 : 90; toast = { t: 60, s: 'PHANTOM BLINK' }; }
      else { for (let i = 0; i < 14; i++) shot(b.x, b.y, i * 6.283 / 14, 2.3, 6, b.col); b.t = 70; }
    }
  };
  function spawnBoss(big) {
    const list = big ? ['titan', 'nova', 'phantom'] : ['sentinel', 'raider', 'warden'];
    const kind = list[Math.max(0, Math.floor(big ? level / 10 - 1 : (level - 5) / 10)) % 3], B = BOSSES[kind];
    boss = { big, kind, name: B.name + (big ? ' BOSS' : ' MINI-BOSS'), x: W / 2, y: -80, ph: 0, n: 0, t: 60, r: B.r, col: B.col, flash: 0,
      ang: 0, spin: 0, stream: 0, sc: 0, st: 'hover', dv: 200, tt: 0, tx: 0, rings: 0, rt: 0, ps: 'vis', beam: null };
    if (kind === 'phantom') boss.al = 1;
    boss.max = boss.hp = Math.round((big ? 150 + level * 25 : 60 + level * 14) * dmul);
    enemies.length = 0; ebul.length = 0; kills = 0;
    banner = { t: 140, s: 'WARNING: ' + B.name };
  }
  function updateBoss(b, dt) {
    b.ph += 0.02 * dt; b.spin += 0.025 * dt; b.flash = Math.max(0, b.flash - dt);
    const enr = b.hp < b.max * 0.5;
    BOSS_AI[b.kind](b, dt, enr, enr ? 1.35 : 1, 3 + level * 0.04);
  }
  function killBoss() {
    boom(boss.x, boss.y, C.gold, 70); shake = 25; ebul.length = 0;
    addScore(boss.big ? 5000 : 2000);
    for (let i = 0; i < (boss.big ? 18 : 8); i++) drop(boss.x + rand(-60, 60), boss.y + rand(-30, 30), 'coin');
    for (let i = 0; i < (boss.big ? 6 : 2); i++) drop(boss.x + rand(-60, 60), boss.y, 'crystal');
    drop(boss.x, boss.y, 'life');
    runBosses++; boss = null; levelUp();
  }
  function levelUp() {
    level++; kills = 0; goal = 6 + level * 2;
    save.bestLevel = Math.max(save.bestLevel, level);
    bombs = Math.min(9, bombs + 1);
    banner = { t: 120, s: 'LEVEL ' + level };
    syncTheme(); store(); hud();
  }

  // ---------- PICKUPS / DAMAGE ----------
  function collect(t) {
    if (t === 'coin') save.coins++;
    else if (t === 'crystal') save.crystals++;
    else if (t === 'life') lives = Math.min(8, lives + 1);
    else if (t === 'mega') bomb(90);
    else if (t === 'multi') { multiN = Math.min(5, (T.multi > 0 ? multiN : 0) + 1); T.multi = PW.multi[2]; }
    else T[t] = PW[t][2];
    if (PW[t]) toast = { t: 90, s: t === 'multi' ? `MULTI SHOT x${Math.min(6, streams() + multiN)}` : (PNAME[t] || t.toUpperCase()) };
    hud();
  }
  function hurt() {
    if (T.shield > 0 || T.inv > 0 || st !== 'playing') return;
    lives--; T.inv = 150; shake = 14; flash = 20; boom(P.x, P.y, C.pink, 22); hud();
    if (lives <= 0) gameOver();
  }

  // ---------- INPUT ----------
  function readInput() {
    let dx = (keys.KeyD || keys.ArrowRight || touch.r ? 1 : 0) - (keys.KeyA || keys.ArrowLeft || touch.l ? 1 : 0);
    let dy = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
    if (dx && dy) { dx *= 0.7071; dy *= 0.7071; }
    return { dx, dy, fire: !!(keys.Space || touch.fire || ptrDown), follow: ptrDown };
  }

  // ---------- UPDATE ----------
  function update(dt) {
    for (const s of stars) { s.y += s.sp * dt; if (s.y > H) { s.y = 0; s.x = rand(0, W); } }
    if (st !== 'playing') return;
    runTime += dt / 60;

    const inp = readInput(), spd = P.speed * (T.speed > 0 ? 1.5 : 1) * dt, px0 = P.x;
    P.x += inp.dx * spd; P.y += inp.dy * spd;
    if (inp.follow) { const k = Math.min(1, follow * dt); P.x += (ptr.x - P.x) * k; P.y += (ptr.y - P.y) * k; }
    P.x = clamp(P.x, 25, W - 25); P.y = clamp(P.y, 35, H - 35);
    P.bank += (clamp((P.x - px0) * 0.06, -0.35, 0.35) - P.bank) * 0.2 * dt;
    flash = Math.max(0, flash - dt);
    if (tk % 2 === 0 && gfx.pcap > 200 && parts.length < gfx.pcap - 50) for (const ox of [-6, 6]) parts.push({ x: P.x + ox, y: P.y + 16, vx: rand(-0.3, 0.3), vy: rand(1.5, 3), life: 14, max: 14, s: 2.6, col: '#ff9a4a' });
    for (const k in T) T[k] = Math.max(0, T[k] - dt);
    toast.t = Math.max(0, toast.t - dt);
    const edt = T.slow > 0 ? dt * 0.5 : dt;
    if (T.drone > 0) {
      droneT -= dt;
      if (droneT <= 0) { droneT = 16; for (const m of [-1, 1]) bullets.push({ x: P.x + m * 44, y: P.y - 4, vx: 0, vy: -11, a: 0, r: 3, dmg: P.dmg * 0.6, pierce: T.pierce > 0 }); }
    }
    if (inp.fire) shoot();
    shake = Math.max(0, shake - dt * 0.8); banner.t = Math.max(0, banner.t - dt);

    if (!boss) {
      T.spawn -= dt;
      if (T.spawn <= 0) { spawnEnemy(); T.spawn = Math.max(30, 85 - level * 2) / dmul; }
      if (kills >= goal) { if (level % 5 === 0) spawnBoss(level % 10 === 0); else levelUp(); }
    }

    for (const b of bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
    for (const b of ebul) {
      if (b.home > 0) {
        b.home -= edt;
        const sp = Math.hypot(b.vx, b.vy), ca = Math.atan2(b.vy, b.vx);
        let d = Math.atan2(P.y - b.y, P.x - b.x) - ca; d = Math.atan2(Math.sin(d), Math.cos(d));
        const na = ca + clamp(d, -0.04 * edt, 0.04 * edt); b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
      }
      b.x += b.vx * edt; b.y += b.vy * edt;
      if (b.fuse !== undefined) { b.fuse -= edt; if (b.fuse <= 0) { b.dead = true; for (let i = 0; i < 8; i++) shot(b.x, b.y, i * 0.7854, 2.4, 6, '#ffffff'); } }
    }

    for (const e of enemies) {
      updateEnemy(e, edt);
      for (const b of bullets) {
        if (b.dead || e.dead || dist(e, b) >= e.r + b.r) continue;
        if (b.pierce) { if (b.seen && b.seen.includes(e)) continue; (b.seen = b.seen || []).push(e); } else b.dead = true;
        e.hp -= b.dmg; e.flash = 4;
        if (e.hp <= 0) killEnemy(e);
      }
      if (!e.dead && dist(e, P) < e.r + P.r) { e.dead = true; boom(e.x, e.y, e.col); hurt(); }
    }

    if (boss) {
      updateBoss(boss, edt);
      for (const b of bullets) {
        if (!b.dead && !(boss.al < 0.5) && dist(boss, b) < boss.r + b.r) { if (b.pierce) { if (b.seen && b.seen.includes(boss)) continue; (b.seen = b.seen || []).push(boss); } else b.dead = true; boss.hp -= b.dmg; boss.flash = 3; }
      }
      if (!(boss.al < 0.5) && dist(boss, P) < boss.r + P.r) hurt();
      if (boss && boss.hp <= 0) killBoss();
    }

    for (const b of ebul) if (!b.dead && dist(b, P) < b.r + P.r - 2) { b.dead = true; hurt(); }

    for (const it of items) {
      const d = dist(it, P), pull = T.magnet > 0 ? 300 : 70 + 40 * lvl('magnet');
      if (d < pull) { it.x += (P.x - it.x) / d * 7 * dt; it.y += (P.y - it.y) / d * 7 * dt; }
      else it.y += it.vy * dt;
      if (d < it.r + P.r) { it.got = true; collect(it.t); }
    }
    for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    for (const r of rings) { r.r += (r.max - r.r) * 0.12 * dt + 0.5 * dt; r.life -= 0.04 * dt; }

    prune(bullets, b => !b.dead && b.y > -25 && b.x > -25 && b.x < W + 25);
    prune(ebul, b => !b.dead && b.y < H + 25 && b.y > -40 && b.x > -25 && b.x < W + 25);
    prune(enemies, e => !e.dead && e.y < H + 40);
    prune(items, i => !i.got && i.y < H + 25);
    prune(parts, p => p.life > 0); prune(rings, r => r.life > 0);
  }

  // ---------- DRAW ----------
  function glow(col, n) { ctx.shadowBlur = gfx.glow ? n : 0; ctx.shadowColor = col; }
  function poly(pts, g = ctx) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }
  function disc(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); }

  function drawBackground() {
    nebY = (nebY + 0.25) % H;
    ctx.drawImage(neb, 0, nebY - H); ctx.drawImage(neb, 0, nebY);
    for (const s of stars) {
      ctx.globalAlpha = s.a * (0.6 + 0.4 * Math.sin(tk * 0.05 + s.tw));
      ctx.fillStyle = s.col; ctx.fillRect(s.x, s.y, s.s, s.s * (1 + s.z * 2.5));
    }
    ctx.globalAlpha = 1;
  }
  function drawEnemy(e) {
    const c = e.flash > 0 ? C.white : e.col, f = rand(6, 13);
    ctx.save(); ctx.translate(e.x, e.y); glow(e.col, 16);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.12; ctx.fillStyle = e.col; disc(0, 0, e.r * 1.9); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = 2.5; ctx.strokeStyle = c; ctx.lineJoin = 'round';
    if (e.k === 'scout') { // red dart fighter
      ctx.fillStyle = e.col; poly([[-5, -14], [0, -14 - f], [5, -14]]); ctx.fill();
      ctx.fillStyle = '#2a0a16';
      poly([[0, 22], [-8, 4], [-24, -6], [-20, -16], [-7, -8], [-5, -16], [5, -16], [7, -8], [20, -16], [24, -6], [8, 4]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.white; poly([[-4, 4], [0, 10], [4, 4], [0, -2]]); ctx.fill();
    } else if (e.k === 'zig') { // purple blade wings with pulsing orb
      const sw = Math.sin(e.ph * 2) * 3;
      ctx.fillStyle = e.col; poly([[-3, -12], [0, -12 - f], [3, -12]]); ctx.fill();
      ctx.fillStyle = '#1b0a33';
      ctx.beginPath(); ctx.moveTo(0, 21);
      ctx.quadraticCurveTo(-26, 10, -31 + sw, -15); ctx.quadraticCurveTo(-12, -6, 0, -12);
      ctx.quadraticCurveTo(12, -6, 31 - sw, -15); ctx.quadraticCurveTo(26, 10, 0, 21);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = e.col; ctx.globalAlpha = 0.6 + Math.sin(e.ph * 3) * 0.3;
      ctx.beginPath(); ctx.arc(0, 2, 7, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = C.white; ctx.beginPath(); ctx.arc(0, 2, 2.5, 0, 6.283); ctx.fill();
      disc(Math.cos(e.ph * 3) * 14, 2 + Math.sin(e.ph * 3) * 5, 1.8);
    } else if (e.k === 'tank') { // armored gold gunship
      ctx.fillStyle = e.col; poly([[-14, -22], [-10, -22 - f], [-6, -22]]); ctx.fill(); poly([[6, -22], [10, -22 - f], [14, -22]]); ctx.fill();
      ctx.fillStyle = '#2a2108';
      poly([[-26, -14], [-14, -22], [14, -22], [26, -14], [28, 10], [14, 22], [-14, 22], [-28, 10]]); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 0.5; poly([[-16, -12], [16, -12], [18, 8], [0, 16], [-18, 8]]); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = e.col; ctx.fillRect(-21, 18, 7, 13); ctx.fillRect(14, 18, 7, 13);
      ctx.fillStyle = C.white; ctx.fillRect(-9, -3, 18, 5);
      ctx.fillStyle = Math.sin(e.ph * 4) > 0 ? C.red : '#552'; disc(-20, -14, 2.5); disc(20, -14, 2.5);
    } else { // spinning pink spiked mine
      ctx.rotate(e.ph * 2);
      const pts = [];
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? 9 : 21; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      ctx.fillStyle = '#2b0a22'; poly(pts); ctx.fill(); ctx.stroke();
      ctx.fillStyle = e.col; ctx.globalAlpha = 0.7 + Math.sin(e.ph * 4) * 0.3;
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
  const mirror = pts => pts.concat(pts.slice().reverse().map(([x, y]) => [-x, y]));
  function core(col, pulse, cr, b) {
    const r = cr * (0.9 + pulse * 0.25 + (b.t < 25 && b.y > 100 ? 0.6 : 0)), g = ctx.createRadialGradient(0, 0, 1, 0, 0, r);
    g.addColorStop(0, '#fff'); g.addColorStop(0.4, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    glow(col, 30); ctx.fillStyle = g; disc(0, 0, r);
  }
  const BOSS_DRAW = {
    sentinel(b, col, pulse) { // round fortress with four spinning gun arms
      const R = b.r;
      ctx.fillStyle = '#1a0d33'; ctx.strokeStyle = col; ctx.lineWidth = 5; disc(0, 0, R); ctx.stroke();
      ctx.lineWidth = 2; ctx.globalAlpha = 0.5;
      [0.78, 0.55].forEach(f => { ctx.beginPath(); ctx.arc(0, 0, R * f, 0, 6.283); ctx.stroke(); }); ctx.globalAlpha = 1;
      for (let k = 0; k < 4; k++) {
        ctx.save(); ctx.rotate(b.spin + k * Math.PI / 2); ctx.fillStyle = '#2b1a52'; ctx.lineWidth = 3;
        ctx.fillRect(R * 0.5, -7, R * 0.7, 14); ctx.strokeRect(R * 0.5, -7, R * 0.7, 14); ctx.fillStyle = col; disc(R * 1.2, 0, 6); ctx.restore();
      }
      core(col, pulse, R * 0.32, b);
    },
    raider(b, col, pulse) { // swept-wing wasp that points at you
      const R = b.r, body = mirror([[0, 1.15], [0.28, 0.35], [1.3, -0.25], [1.1, -0.7], [0.4, -0.45], [0.16, -0.85]].map(([x, y]) => [x * R, y * R]));
      ctx.fillStyle = col; glow(col, 20);
      [-0.25, 0.25].forEach(x => { poly([[x * R - 6, -0.8 * R], [x * R, -0.8 * R - rand(14, 30)], [x * R + 6, -0.8 * R]]); ctx.fill(); });
      ctx.fillStyle = '#2a0d08'; ctx.strokeStyle = col; ctx.lineWidth = 4; poly(body); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
      ctx.lineWidth = 2; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(0, 0.2 * R); ctx.lineTo(1.05 * R, -0.5 * R); ctx.moveTo(0, 0.2 * R); ctx.lineTo(-1.05 * R, -0.5 * R); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = C.white; poly([[-0.16 * R, 0.1 * R], [0.16 * R, 0.1 * R], [0, 0.55 * R]]); ctx.fill();
      core(col, pulse, R * 0.2, b);
    },
    warden(b, col, pulse) { // tall crystal with four orbiting shield orbs
      const R = b.r, pts = [[0, -1.25], [0.72, 0], [0, 1.25], [-0.72, 0]].map(([x, y]) => [x * R, y * R]);
      ctx.fillStyle = '#0c2a22'; ctx.strokeStyle = col; ctx.lineWidth = 5; poly(pts); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 2; ctx.globalAlpha = 0.5; poly(pts.map(([x, y]) => [x * 0.5, y * 0.5])); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -1.25 * R); ctx.lineTo(0, 1.25 * R); ctx.moveTo(-0.72 * R, 0); ctx.lineTo(0.72 * R, 0); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = col; glow(col, 16);
      for (let k = 0; k < 4; k++) { const a = b.ph * 3 + k * Math.PI / 2; disc(Math.cos(a) * R * 1.6, Math.sin(a) * R * 0.75, 9); }
      core(col, pulse, R * 0.3, b);
    },
    titan(b, col, pulse) { // wide armored dreadnought with three cannons
      const R = b.r, s = v => v.map(([x, y]) => [x * R, y * R]);
      ctx.fillStyle = col; glow(col, 18);
      [-1, 1].forEach(m => { poly([[m * R * 1.1 - 8, -0.85 * R], [m * R * 1.1, -0.85 * R - rand(14, 28)], [m * R * 1.1 + 8, -0.85 * R]]); ctx.fill(); });
      ctx.fillStyle = '#2a0c10'; ctx.strokeStyle = col; ctx.lineWidth = 5;
      poly(s([[-1.3, -0.5], [-0.95, -0.9], [0.95, -0.9], [1.3, -0.5], [1.35, 0.35], [0.8, 0.8], [-0.8, 0.8], [-1.35, 0.35]])); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
      ctx.lineWidth = 2; ctx.globalAlpha = 0.5; poly(s([[-0.9, -0.5], [0.9, -0.5], [0.95, 0.3], [0.5, 0.55], [-0.5, 0.55], [-0.95, 0.3]])); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.45 * R, -0.5 * R); ctx.lineTo(-0.45 * R, 0.55 * R); ctx.moveTo(0.45 * R, -0.5 * R); ctx.lineTo(0.45 * R, 0.55 * R); ctx.stroke();
      ctx.fillStyle = col; ctx.globalAlpha = 0.5 + pulse * 0.4;
      for (let i = -3; i <= 3; i++) ctx.fillRect(i * 0.22 * R - 5, -0.68 * R, 10, 5);
      ctx.globalAlpha = 1; ctx.lineWidth = 3;
      [-0.6, 0, 0.6].forEach(x => { ctx.fillStyle = '#3a1218'; ctx.fillRect(x * R - 7, 0.7 * R, 14, 0.35 * R); ctx.strokeRect(x * R - 7, 0.7 * R, 14, 0.35 * R); ctx.fillStyle = col; disc(x * R, 1.05 * R, 5); });
      core(col, pulse, R * 0.28, b);
    },
    nova(b, col, pulse) { // eight-point star with orbiting satellites
      const R = b.r, pts = [];
      for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8 + b.ph * 1.5, r = i % 2 ? R * 0.55 : R * 1.2; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      ctx.fillStyle = '#2a0a26'; ctx.strokeStyle = col; ctx.lineWidth = 4; poly(pts); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.arc(0, 0, R * 0.45, 0, 6.283); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = '#00eaff'; glow('#00eaff', 14);
      for (let k = 0; k < 3; k++) { const a = -b.ph * 3 + k * 2.0944; disc(Math.cos(a) * R * 1.55, Math.sin(a) * R * 1.55, 7); }
      core('#00eaff', pulse, R * 0.3, b);
    },
    phantom(b, col, pulse) { // hooded ghost that fades in and out
      const R = b.r; ctx.globalAlpha = b.al;
      ctx.fillStyle = '#0d1230'; ctx.strokeStyle = col; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, -1.15 * R); ctx.quadraticCurveTo(1.15 * R, -0.95 * R, R, 0.2 * R);
      [[0.7, 0.95], [0.38, 0.55], [0, 1.15], [-0.38, 0.55], [-0.7, 0.95]].forEach(([x, y]) => ctx.lineTo(x * R, y * R));
      ctx.lineTo(-R, 0.2 * R); ctx.quadraticCurveTo(-1.15 * R, -0.95 * R, 0, -1.15 * R); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
      ctx.fillStyle = '#02030c'; ctx.beginPath(); ctx.ellipse(0, -0.2 * R, 0.55 * R, 0.5 * R, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = C.white; glow('#ffffff', 16);
      [-1, 1].forEach(m => { ctx.beginPath(); ctx.ellipse(m * 0.22 * R, -0.22 * R, 0.1 * R, 0.16 * R * (0.8 + pulse * 0.3 + (b.t < 25 ? 0.4 : 0)), 0, 0, 6.283); ctx.fill(); });
      ctx.globalAlpha = 1;
    }
  };
  function drawBoss(b) {
    const enr = b.hp < b.max * 0.5, pulse = 0.5 + Math.sin(b.ph * 9) * 0.5, col = b.flash > 0 ? C.white : b.col, al = b.al === undefined ? 1 : b.al;
    ctx.save(); ctx.translate(b.x, b.y); ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = (0.1 + pulse * 0.08) * al; ctx.fillStyle = enr ? C.red : col; disc(0, 0, b.r * 2.2);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    glow(col, 28); BOSS_DRAW[b.kind](b, col, pulse);
    if (enr) { ctx.strokeStyle = '#ffd0d8'; ctx.lineWidth = 2; for (let i = 0; i < 3; i++) { let x = rand(-b.r, b.r), y = rand(-b.r, b.r); ctx.beginPath(); ctx.moveTo(x, y); for (let j = 0; j < 3; j++) { x += rand(-14, 14); y += rand(-14, 14); ctx.lineTo(x, y); } ctx.stroke(); } }
    ctx.restore();
    ctx.fillStyle = '#42172e'; ctx.fillRect(W / 2 - 300, 34, 600, 14);
    ctx.fillStyle = enr ? C.red : b.col; ctx.fillRect(W / 2 - 300, 34, 600 * clamp(b.hp / b.max, 0, 1), 14);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5; ctx.strokeRect(W / 2 - 300, 34, 600, 14);
    ctx.beginPath(); ctx.moveTo(W / 2, 32); ctx.lineTo(W / 2, 50); ctx.stroke();
    ctx.fillStyle = C.white; ctx.font = 'bold 16px Orbitron, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(b.name, W / 2, 26);
  }
  function drawBeam(b) {
    const m = b.beam, a = m.st === 'tele' ? m.a0 : m.a, ox = b.x, oy = b.y + 30, ex = ox + Math.sin(a) * 1500, ey = oy + Math.cos(a) * 1500;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    if (m.st === 'tele') {
      ctx.strokeStyle = `rgba(255,71,101,${0.3 + 0.25 * Math.sin(tk * 0.6)})`; ctx.lineWidth = 3; ctx.setLineDash([14, 10]);
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke();
    } else {
      [[40, 'rgba(255,71,101,0.25)'], [20, 'rgba(255,140,90,0.6)'], [8, '#ffffff']].forEach(([w, c]) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke(); });
    }
    ctx.restore();
  }

  // ---------- SHIPS ----------
  // wp = right wing, blade = wing blade, body = hull (all mirrored left/right). spd/dmg/rate are multipliers.
  const SHIPS = [
    { id: 'falcon', name: 'FALCON', desc: 'Balanced all-rounder, reliable in every fight.', price: {}, spd: 1, dmg: 1, rate: 1, lives: 0, bombs: 0, r: 12,
      wing: '#1b3f9a', b0: '#f2f7ff', b1: '#2d6bff', stroke: '#4db8ff', c0: '#bff3ff', c1: '#0f7fe0', light: '#00eaff', flame: '#4db8ff', glow: 'rgba(0,170,255,0.09)',
      wp: [[6, -4], [28, 16], [30, 24], [14, 18], [8, 20]], body: [[0, -30], [8, -8], [10, 14], [5, 22], [-5, 22], [-10, 14], [-8, -8]], blade: [[14, 6], [18, -12], [20, 8]], tip: [28, 22], eng: [-6, 6] },
    { id: 'phantom', name: 'PHANTOM', desc: 'Fast and slippery, with a tiny hitbox.', price: { c: 800 }, spd: 1.2, dmg: 0.95, rate: 1.05, lives: 0, bombs: 0, r: 10,
      wing: '#3b1670', b0: '#c77dff', b1: '#2a0d4f', stroke: '#c26bff', c0: '#f3d2ff', c1: '#7a2dd8', light: '#ff45bd', flame: '#c26bff', glow: 'rgba(168,85,255,0.1)',
      wp: [[5, -10], [30, 6], [27, 22], [12, 12], [7, 20]], body: [[0, -32], [6, -8], [7, 14], [3, 24], [-3, 24], [-7, 14], [-6, -8]], blade: [[27, 22], [32, 4], [23, 15]], tip: [27, 22], eng: [-4, 4] },
    { id: 'titan', name: 'TITAN', desc: 'Heavy armor: +2 lives and hard-hitting shots.', price: { c: 1500, g: 10 }, spd: 0.9, dmg: 1.15, rate: 0.95, lives: 2, bombs: 0, r: 14,
      wing: '#5a1010', b0: '#ff6a6a', b1: '#3a0a0a', stroke: '#ff4765', c0: '#ffd0d0', c1: '#c0152d', light: '#ffda68', flame: '#ff6a3a', glow: 'rgba(255,71,101,0.1)',
      wp: [[8, -6], [26, -2], [32, 18], [24, 26], [10, 20]], body: [[0, -26], [11, -10], [13, 14], [7, 24], [-7, 24], [-13, 14], [-11, -10]], blade: [[22, 8], [26, -14], [30, 10]], tip: [31, 20], eng: [-8, 8] },
    { id: 'nova', name: 'NOVA', desc: 'Rapid-fire specialist with a swift delta wing.', price: { c: 2500, g: 25 }, spd: 1.05, dmg: 1, rate: 1.25, lives: 0, bombs: 0, r: 12,
      wing: '#5a4a08', b0: '#fff0a0', b1: '#7a5a00', stroke: '#ffda68', c0: '#fffbe0', c1: '#e0a800', light: '#ffffff', flame: '#ffe066', glow: 'rgba(255,218,104,0.1)',
      wp: [[4, -14], [30, 20], [16, 22], [8, 14]], body: [[0, -32], [7, -6], [8, 16], [0, 24], [-8, 16], [-7, -6]], blade: [[10, -4], [14, -20], [16, -2]], tip: [29, 20], eng: [-5, 5] },
    { id: 'omega', legend: true, name: 'OMEGA', desc: 'Legendary. Best at everything: +1 life and +1 bomb.', price: { c: 6000, g: 80 }, spd: 1.1, dmg: 1.3, rate: 1.2, lives: 1, bombs: 1, r: 12,
      wing: '#2a0a05', b0: '#ffb347', b1: '#3a0d05', stroke: '#ff9a1f', c0: '#fff0c0', c1: '#ff4a00', light: '#ff2a2a', flame: '#ff7a1a', glow: 'rgba(255,140,30,0.16)',
      wp: [[6, -8], [34, -2], [32, 10], [20, 12], [30, 26], [12, 18], [8, 22]], body: [[0, -34], [9, -12], [11, 14], [5, 24], [-5, 24], [-11, 14], [-9, -12]], blade: [[20, 8], [26, -16], [28, 10]], tip: [30, 26], eng: [-8, 0, 8] }
  ];
  const curShip = () => SHIPS.find(sp => sp.id === save.ship) || SHIPS[0];
  function paintShip(g, sh, f) {
    const wing = (pts, m) => poly(pts.map(([x, y]) => [x * m, y]), g);
    g.lineJoin = 'round';
    g.shadowBlur = gfx.glow ? 16 : 0; g.shadowColor = sh.flame; g.fillStyle = sh.flame;
    sh.eng.forEach(x => { poly([[x - 3, 14], [x, 14 + f * 0.8], [x + 3, 14]], g); g.fill(); });
    g.fillStyle = '#fff3c4';
    sh.eng.forEach(x => { poly([[x - 1.5, 14], [x, 14 + f * 0.4], [x + 1.5, 14]], g); g.fill(); });
    g.shadowBlur = gfx.glow ? 18 : 0; g.shadowColor = sh.stroke; g.strokeStyle = sh.stroke; g.lineWidth = 2; g.fillStyle = sh.wing;
    [-1, 1].forEach(m => { wing(sh.wp, m); g.fill(); g.stroke(); });
    g.fillStyle = sh.stroke;
    [-1, 1].forEach(m => { wing(sh.blade, m); g.fill(); });
    const gr = g.createLinearGradient(-9, -30, 9, 22);
    gr.addColorStop(0, sh.b0); gr.addColorStop(1, sh.b1);
    g.fillStyle = gr; poly(sh.body, g); g.fill(); g.stroke();
    g.shadowBlur = 0;
    const cg = g.createLinearGradient(0, -18, 0, 2);
    cg.addColorStop(0, sh.c0); cg.addColorStop(1, sh.c1);
    g.fillStyle = cg; poly([[0, -20], [4.5, -6], [0, 2], [-4.5, -6]], g); g.fill();
    g.strokeStyle = sh.stroke + 'b3'; g.lineWidth = 1.2; g.beginPath();
    g.moveTo(0, 4); g.lineTo(0, 20); g.moveTo(-18, 14); g.lineTo(-10, 8); g.moveTo(18, 14); g.lineTo(10, 8); g.stroke();
    g.fillStyle = sh.light; g.shadowColor = sh.light; g.shadowBlur = gfx.glow ? 10 : 0;
    [-1, 1].forEach(m => { g.beginPath(); g.arc(m * sh.tip[0], sh.tip[1], 2, 0, 6.283); g.fill(); });
    g.shadowBlur = 0;
  }
  function drawPlayer() {
    if (T.inv > 0 && Math.floor(T.inv / 5) % 2 === 0) return;
    const sh = curShip();
    ctx.save(); ctx.translate(P.x, P.y); ctx.rotate(P.bank);
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = sh.glow; disc(0, 0, sh.legend ? 58 : 46); ctx.globalCompositeOperation = 'source-over';
    paintShip(ctx, sh, rand(20, 36));
    ctx.restore();
    if (T.drone > 0) {
      ctx.save(); glow(C.white, 12); ctx.fillStyle = C.white; ctx.strokeStyle = C.cyan; ctx.lineWidth = 2;
      [-1, 1].forEach(m => { ctx.save(); ctx.translate(P.x + m * 44, P.y + Math.sin(tk * 0.1 + m) * 4); poly([[0, -9], [7, 0], [0, 9], [-7, 0]]); ctx.fill(); ctx.stroke(); ctx.restore(); });
      ctx.restore();
    }
    if (T.shield > 0) { ctx.save(); glow(C.cyan, 18); ctx.strokeStyle = C.cyan; ctx.lineWidth = 3; ctx.globalAlpha = 0.6 + Math.sin(T.shield * 0.2) * 0.3; ctx.beginPath(); ctx.arc(P.x, P.y, 38, 0, 6.283); ctx.stroke(); ctx.restore(); }
  }
  function drawItems() {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const it of items) {
      const col = it.t === 'coin' ? C.gold : it.t === 'crystal' ? C.cyan : PW[it.t][0];
      ctx.save(); ctx.translate(it.x, it.y); glow(col, 14); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2.5;
      if (it.t === 'coin') {
        const w = Math.max(1.5, Math.abs(Math.cos(tk * 0.1 + it.x)) * 9);
        ctx.beginPath(); ctx.ellipse(0, 0, w, 9, 0, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0; ctx.strokeStyle = '#fff6c8'; ctx.stroke();
      } else if (it.t === 'crystal') {
        ctx.rotate(Math.sin(tk * 0.05 + it.x) * 0.25);
        ctx.fillStyle = '#0aa9c4'; poly([[0, -13], [9, 0], [0, 13], [-9, 0]]); ctx.fill();
        ctx.fillStyle = '#b8fbff'; poly([[0, -13], [9, 0], [0, 0]]); ctx.fill();
        ctx.shadowBlur = 0; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; poly([[0, -13], [9, 0], [0, 13], [-9, 0]]); ctx.stroke();
      } else {
        ctx.globalAlpha = 0.22; disc(0, 0, it.r); ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(0, 0, it.r, 0, 6.283); ctx.stroke();
        ctx.save(); ctx.rotate(tk * 0.06); ctx.setLineDash([5, 6]); ctx.beginPath(); ctx.arc(0, 0, it.r + 5, 0, 6.283); ctx.stroke(); ctx.restore();
        ctx.shadowBlur = 0; ctx.fillStyle = C.white; ctx.font = 'bold 14px Arial'; ctx.fillText(PW[it.t][1], 0, 1);
      }
      ctx.restore();
    }
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawBackground();
    if (st === 'menu') { ctx.drawImage(vig, 0, 0, W, H); return; }
    ctx.save();
    if (gfx.shake && shake > 0) ctx.translate(rand(-shake, shake) * 0.5, rand(-shake, shake) * 0.5);

    enemies.forEach(drawEnemy);
    if (boss) { drawBoss(boss); if (boss.beam) drawBeam(boss); }

    ctx.globalCompositeOperation = 'lighter';
    for (const b of bullets) {
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a || 0);
      ctx.fillStyle = 'rgba(0,234,255,0.28)'; ctx.fillRect(-6, -18, 12, 36);
      ctx.fillStyle = b.pierce ? '#b6ff5a' : C.cyan; ctx.fillRect(-2.5, -12, 5, 24);
      ctx.fillStyle = C.white; ctx.fillRect(-1, -9, 2, 16);
      ctx.restore();
    }
    for (const b of ebul) {
      const c = b.col || C.red;
      ctx.globalAlpha = 0.3; ctx.fillStyle = c; disc(b.x, b.y, b.r * 2.2); ctx.globalAlpha = 1;
      ctx.fillStyle = c; disc(b.x, b.y, b.r); ctx.fillStyle = C.white; disc(b.x, b.y, b.r * 0.45);
      if (b.mine) { ctx.strokeStyle = C.white; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 2.4 + Math.sin(tk * 0.4) * 2, 0, 6.283); ctx.stroke(); }
    }
    ctx.globalCompositeOperation = 'source-over';

    drawItems();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of rings) { ctx.globalAlpha = r.life; ctx.strokeStyle = r.col; ctx.lineWidth = 2 + r.life * 5; ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 6.283); ctx.stroke(); }
    for (const p of parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.col; ctx.fillRect(p.x - p.s * 0.65, p.y - p.s * 0.65, p.s * 1.3, p.s * 1.3); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    drawPlayer();
    ctx.restore();
    ctx.drawImage(vig, 0, 0, W, H);
    if (flash > 0) { ctx.globalAlpha = flash / 20 * 0.35; ctx.fillStyle = C.red; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }

    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.font = '14px Orbitron, Arial';
    ctx.fillStyle = C.gold; ctx.fillText(`BOMBS ${bombs} [X]`, 16, H - 16);
    const act = ['shield', 'rapid', 'triple', 'speed', 'magnet', 'multi', 'pierce', 'slow', 'drone', 'over', 'dbl'].filter(k => T[k] > 0).map(k => LABEL[k] || k.toUpperCase()).join('  ');
    if (act) { ctx.fillStyle = C.cyan; ctx.fillText(act, 180, H - 16); }
    ctx.fillStyle = '#929bc8'; ctx.textAlign = 'right';
    if (!boss) ctx.fillText(`LEVEL GOAL ${Math.min(kills, goal)}/${goal}`, W - 16, H - 16);

    if (T.slow > 0) { ctx.fillStyle = 'rgba(120,170,255,0.07)'; ctx.fillRect(0, 0, W, H); }
    if (toast.t > 0 && st === 'playing') {
      ctx.globalAlpha = clamp(toast.t / 30, 0, 1); ctx.textAlign = 'center'; ctx.font = 'bold 22px Orbitron, Arial'; glow(C.gold, 14); ctx.fillStyle = C.gold;
      ctx.fillText(toast.s, W / 2, H - 70); ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    }
    if (banner.t > 0 && st === 'playing') {
      ctx.globalAlpha = clamp(banner.t / 40, 0, 1); ctx.textAlign = 'center';
      ctx.font = 'bold 54px Orbitron, Arial'; glow(C.purple, 25); ctx.fillStyle = banner.s.startsWith('WARN') ? C.red : C.cyan;
      ctx.fillText(banner.s, W / 2, H / 2 - 60); ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    }
  }

  function drawFps() {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = C.green; ctx.font = '12px Orbitron, Arial';
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText('FPS ' + Math.round(fps), 12, 22);
  }

  // ---------- LOOP ----------
  function frame(time) {
    if (!last) last = time;
    const dt = clamp((time - last) / (1000 / 60), 0, 2.5);
    last = time; tk++;
    fps += (60 / Math.max(dt, 0.2) - fps) * 0.05;
    try { update(dt); draw(); if (save.settings.fps) drawFps(); }
    catch (err) {
      console.error('GALAXY WARS runtime error:', err);
      st = 'error'; overlay('GAME ERROR', 'Open the browser console (F12) for details.', 'RELOAD GAME', false);
    }
    raf = requestAnimationFrame(frame);
  }

  // ---------- EVENTS ----------
  function setPtr(e) {
    const r = cv.getBoundingClientRect();
    ptr.x = clamp((e.clientX - r.left) * W / r.width, 0, W);
    ptr.y = clamp((e.clientY - r.top) * H / r.height - (e.pointerType === 'touch' ? 70 : 0), 0, H);
  }
  cv.addEventListener('pointermove', setPtr);
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    setPtr(e); ptrDown = true;
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });
  window.addEventListener('pointerup', () => { ptrDown = false; });
  window.addEventListener('pointercancel', () => { ptrDown = false; });
  cv.addEventListener('contextmenu', e => e.preventDefault());

  window.addEventListener('keydown', e => {
    if (e.code === 'Escape') { if (!e.repeat) { if (panelOpen()) closePanels(); else pauseGame(); } return; }
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    keys[e.code] = true;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'KeyX') useBomb();
    if (e.code === 'Enter' && (st === 'menu' || st === 'gameover') && !panelOpen()) startGame();
  });
  window.addEventListener('keyup', e => { keys[e.code] = false; });

  const releaseAll = () => { for (const k in keys) keys[k] = false; touch.l = touch.r = touch.fire = false; ptrDown = false; };
  window.addEventListener('blur', () => { releaseAll(); if (st === 'playing' && save.settings.pauseBlur) pauseGame(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); if (st === 'playing' && save.settings.pauseBlur) pauseGame(); } });

  ui['start-btn'].addEventListener('click', () => { if (st === 'error') location.reload(); else startGame(); });
  ui['restart-btn'].addEventListener('click', restartGame);
  ui['pause-btn'].addEventListener('click', pauseGame);

  function hold(id, key) {
    const b = $(id); if (!b) return;
    b.addEventListener('pointerdown', e => { e.preventDefault(); touch[key] = true; });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, () => { touch[key] = false; }));
  }
  hold('left-btn', 'l'); hold('right-btn', 'r'); hold('fire-btn', 'fire');
  const bb = $('bomb-btn');
  if (bb) bb.addEventListener('pointerdown', e => { e.preventDefault(); useBomb(); });

  document.addEventListener('click', e => { if (e.target && e.target.tagName === 'BUTTON' && e.target.blur) e.target.blur(); });
  $('play-btn').addEventListener('click', startGame);
  $('menu-btn').addEventListener('click', quitToMenu);
  $('profile-btn').addEventListener('click', () => openPanel('profile'));
  $('settings-btn').addEventListener('click', () => openPanel('settings'));
  $('ps-btn').addEventListener('click', () => openPanel('settings'));
  $('profile-close').addEventListener('click', closePanels);
  $('settings-close').addEventListener('click', closePanels);
  $('shop-btn').addEventListener('click', () => { txt($('shop-msg'), ''); openPanel('shop'); });
  $('shop-close').addEventListener('click', closePanels);
  ['ships', 'upgrades', 'boosts'].forEach(t => $('tab-' + t).addEventListener('click', () => { shopTab = t; txt($('shop-msg'), ''); refreshShop(); }));

  $('name-input').addEventListener('input', e => {
    save.name = e.target.value.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 16).trim() || 'PILOT';
    paintAvatar($('menu-avatar')); paintAvatar($('prof-avatar')); txt($('menu-name'), save.name);
  });
  $('name-input').addEventListener('change', store);
  $('photo-btn').addEventListener('click', () => $('photo-input').click());
  $('photo-input').addEventListener('change', e => { setAvatar(e.target.files && e.target.files[0]); e.target.value = ''; });
  $('photo-remove').addEventListener('click', () => { save.avatar = ''; store(); refreshProfile(); });

  function bindSet(id, key, get) {
    const el = $(id), fn = () => { save.settings[key] = get(el); applySettings(); store(); };
    el.addEventListener('input', fn); el.addEventListener('change', fn);
  }
  bindSet('set-quality', 'quality', el => el.value); bindSet('set-diff', 'diff', el => +el.value); bindSet('set-touch', 'touch', el => el.value);
  bindSet('set-follow', 'follow', el => +el.value); bindSet('set-shake', 'shake', el => el.checked);
  bindSet('set-fps', 'fps', el => el.checked); bindSet('set-pause', 'pauseBlur', el => el.checked);

  const fsBtn = $('set-fs');
  if (!document.fullscreenEnabled) fsBtn.classList.add('hidden');
  fsBtn.addEventListener('click', () => {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.querySelector('.game-container').requestFullscreen().catch(() => {});
    } catch (err) { /* ignore */ }
  });
  document.addEventListener('fullscreenchange', () => txt(fsBtn, document.fullscreenElement ? 'EXIT FULLSCREEN' : 'ENTER FULLSCREEN'));

  const rb = $('reset-btn');
  rb.addEventListener('click', () => {
    if (!resetArm) {
      resetArm = 1; txt(rb, 'CLICK AGAIN TO CONFIRM'); clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { resetArm = 0; txt(rb, 'RESET PROGRESS'); }, 3000);
      return;
    }
    clearTimeout(resetTimer); resetArm = 0; txt(rb, 'RESET PROGRESS');
    Object.assign(save, { coins: 0, crystals: 0, high: 0, bestLevel: 1, scores: [], shop: {}, inv: { bombs: 0 }, ships: { falcon: 1 }, ship: 'falcon', stats: { games: 0, kills: 0, bosses: 0, time: 0 } });
    startLvl = 1; store(); refreshProfile(); renderLevels(); hud();
  });

  // ---------- INIT ----------
  // =====================================================================
  // DEMON STAGE (levels 31+): hell world, demon enemies, demon bosses (35/40/45/50), portal transition
  // =====================================================================
  const mkCv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  let hell = null, hellFade = 0, portal = null, portalDone = false, pScale = 1;
  const goalFor = l => (l >= 31 ? 22 + (l - 30) : 6 + l * 2);
  const eye = (x, y, rx, ry, col, rot = 0) => { ctx.save(); ctx.fillStyle = col; ctx.shadowColor = col; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, 6.283); ctx.fill(); ctx.restore(); };

  // ---------- HELL BACKDROP (layered, parallax, animated) ----------
  function blobLayer(w, cnt, r0, r1, cols, a, comp) {
    const c = mkCv(w, H), n = c.getContext('2d'); n.globalCompositeOperation = comp;
    for (let i = 0; i < cnt; i++) {
      const x = rand(0, w), y = rand(0, H), r = rand(r0, r1), sy = rand(0.4, 0.75), col = cols[i % cols.length];
      for (const oy of [-H, 0, H]) {
        n.save(); n.translate(x, y + oy); n.scale(1, sy);
        const g = n.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
        n.fillStyle = g; n.fillRect(-r, -r, r * 2, r * 2); n.restore();
      }
    }
    return c;
  }
  function planetCanvas(r, kind) {
    const pad = r * 0.5, c = r + pad, s = mkCv(Math.ceil(c * 2), Math.ceil(c * 2)), g = s.getContext('2d');
    let gr = g.createRadialGradient(c, c, r * 0.9, c, c, c);
    gr.addColorStop(0, 'rgba(255,60,20,0.35)'); gr.addColorStop(1, 'rgba(255,60,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, s.width, s.height);
    if (kind === 1) { g.strokeStyle = 'rgba(150,30,24,0.6)'; g.lineWidth = r * 0.13; g.beginPath(); g.ellipse(c, c, r * 1.45, r * 0.3, -0.35, Math.PI, 6.283); g.stroke(); }
    g.save(); g.beginPath(); g.arc(c, c, r, 0, 6.283); g.clip();
    gr = g.createRadialGradient(c - r * 0.35, c - r * 0.35, r * 0.1, c, c, r);
    gr.addColorStop(0, '#7a1a14'); gr.addColorStop(0.6, '#2a0608'); gr.addColorStop(1, '#0a0103'); g.fillStyle = gr; g.fillRect(0, 0, s.width, s.height);
    for (let i = 0; i < 9; i++) {
      const a = rand(0, 6.283), d = rand(0, r * 0.85), x = c + Math.cos(a) * d, y = c + Math.sin(a) * d, cr = rand(r * 0.05, r * 0.16);
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.arc(x, y, cr, 0, 6.283); g.fill();
      g.strokeStyle = 'rgba(255,90,30,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(x - 1, y - 1, cr, 3.4, 5.3); g.stroke();
    }
    g.lineCap = 'round'; g.shadowColor = '#ff4a1c'; g.shadowBlur = 8;
    for (let i = 0; i < 7; i++) {
      let x = c + rand(-r, r) * 0.8, y = c + rand(-r, r) * 0.8; g.strokeStyle = i % 2 ? '#ff7a2a' : '#ff3a14'; g.lineWidth = rand(1.5, 3.5); g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 6; j++) { x += rand(-r * 0.18, r * 0.18); y += rand(-r * 0.18, r * 0.18); g.lineTo(x, y); }
      g.stroke();
    }
    g.shadowBlur = 0;
    gr = g.createRadialGradient(c + r * 0.5, c + r * 0.5, r * 0.2, c + r * 0.5, c + r * 0.5, r * 1.6);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.85)'); g.fillStyle = gr; g.fillRect(0, 0, s.width, s.height);
    g.restore();
    if (kind === 1) { g.strokeStyle = 'rgba(190,40,30,0.7)'; g.lineWidth = r * 0.13; g.beginPath(); g.ellipse(c, c, r * 1.45, r * 0.3, -0.35, 0, Math.PI); g.stroke(); }
    if (kind === 2) { // demon horns
      g.fillStyle = '#0d0204'; g.strokeStyle = '#ff4a1c'; g.lineWidth = 2;
      [-1, 1].forEach(m => { g.beginPath(); g.moveTo(c + m * r * 0.55, c - r * 0.8); g.quadraticCurveTo(c + m * r * 1.25, c - r * 0.9, c + m * r * 1.15, c - r * 1.45); g.quadraticCurveTo(c + m * r * 0.95, c - r * 1.0, c + m * r * 0.25, c - r * 0.95); g.closePath(); g.fill(); g.stroke(); });
    }
    return s;
  }
  function ridgeLayer(rw, hgt, fill, rim, amp, step, volc, ruins) {
    const c = mkCv(rw, hgt), g = c.getContext('2d'), pts = [], vx = [], craters = [];
    for (let i = 0; i < volc; i++) vx.push(rw / volc * (i + 0.25 + rand(0, 0.5)));
    for (let x = 0; x < rw; x += step) {
      let y = hgt - amp * rand(0.2, 0.7);
      for (const v of vx) { const d = Math.abs(x - v); if (d < 120) y = Math.min(y, hgt - amp * (1 - d / 240)); if (d < step) y = hgt - amp * 0.98; }
      pts.push([x, y]);
    }
    pts.push([rw, pts[0][1]]);
    vx.forEach(v => craters.push({ x: v, y: hgt - amp * 0.98 }));
    g.fillStyle = fill; g.beginPath(); g.moveTo(0, hgt); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(rw, hgt); g.closePath(); g.fill();
    g.shadowColor = '#ff3a14'; g.shadowBlur = 10; g.strokeStyle = rim; g.lineWidth = 2; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    if (volc) {
      g.strokeStyle = '#ff5a1a'; g.lineWidth = 3; g.shadowBlur = 12;
      craters.forEach(cr => { let x = cr.x, y = cr.y; g.beginPath(); g.moveTo(x, y); for (let i = 0; i < 8; i++) { x += rand(-16, 16); y += (hgt - cr.y) / 8; g.lineTo(x, y); } g.stroke(); });
    }
    g.shadowBlur = 0; g.fillStyle = '#040102';
    for (let i = 0; i < ruins; i++) { // broken columns and arches
      const x = rand(0, rw - 100), w = rand(14, 26), h = rand(40, 110), y = hgt - h;
      g.beginPath(); g.moveTo(x, hgt); g.lineTo(x, y + rand(0, 14)); g.lineTo(x + w * 0.4, y - rand(0, 10)); g.lineTo(x + w * 0.7, y + rand(4, 16)); g.lineTo(x + w, y + rand(0, 8)); g.lineTo(x + w, hgt); g.closePath(); g.fill();
      if (i % 4 === 0) { g.beginPath(); g.moveTo(x + w, y + 8); g.quadraticCurveTo(x + w + 40, y - 28, x + w + 80, y + 8); g.lineTo(x + w + 80, y + 22); g.quadraticCurveTo(x + w + 40, y - 8, x + w, y + 24); g.closePath(); g.fill(); }
    }
    return { img: c, craters };
  }
  function buildHell() {
    const cw = W + 160, base = mkCv(W, H), b = base.getContext('2d'), g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#030004'); g.addColorStop(0.6, '#16030a'); g.addColorStop(1, '#40060a'); b.fillStyle = g; b.fillRect(0, 0, W, H);
    hell = {
      base, rw: W * 2, rh: 300, gy: 0, y1: 0, y2: 0, fl: 0, bolt: null, em: [], ash: [],
      glow: blobLayer(W, 10, 140, 300, ['150,12,22', '90,6,40', '190,40,10'], 0.28, 'lighter'),
      c1: blobLayer(cw, 14, 120, 260, ['40,4,10', '70,8,14', '20,2,6'], 0.7, 'source-over'),
      c2: blobLayer(cw, 9, 160, 320, ['120,14,16', '60,5,12'], 0.35, 'source-over'),
      back: ridgeLayer(W * 2, 300, '#1c0309', '#a01a0c', 190, 28, 4, 0),
      front: ridgeLayer(W * 2, 300, '#070104', '#5a0a0a', 120, 22, 0, 22),
      planets: [
        { img: planetCanvas(210, 0), r: 210, x: W * 0.78, y: H * 0.3, sp: 0.14, z: 0.2 },
        { img: planetCanvas(105, 2), r: 105, x: W * 0.2, y: -90, sp: 0.26, z: 0.35 },
        { img: planetCanvas(150, 1), r: 150, x: W * 0.52, y: -H * 0.8, sp: 0.2, z: 0.28 }
      ]
    };
    for (let i = 0; i < 55; i++) hell.ash.push({ x: rand(0, W), y: rand(0, H), s: rand(1.2, 2.6), sp: rand(0.6, 1.8), sw: rand(0, 6) });
  }
  function drawHell() {
    const h = hell, px = P ? P.x - W / 2 : 0, rw = h.rw;
    ctx.drawImage(h.base, 0, 0);
    h.gy = (h.gy + 0.2) % H; ctx.drawImage(h.glow, 0, h.gy - H); ctx.drawImage(h.glow, 0, h.gy);
    h.y1 = (h.y1 + 0.5) % H; h.y2 = (h.y2 + 1.1) % H;
    const sx = Math.sin(tk * 0.004) * 50;
    ctx.globalAlpha = 0.9; ctx.drawImage(h.c1, -80 + sx, h.y1 - H); ctx.drawImage(h.c1, -80 + sx, h.y1); ctx.globalAlpha = 1;
    for (const p of h.planets) {
      p.y += p.sp;
      if (p.y > H + p.r * 1.7) { p.y = -p.r * 1.7; p.x = rand(W * 0.1, W * 0.9); }
      ctx.drawImage(p.img, p.x - px * p.z * 0.1 - p.img.width / 2, p.y - p.img.height / 2);
    }
    ctx.globalAlpha = 0.8; ctx.drawImage(h.c2, -80 - sx * 1.4, h.y2 - H); ctx.drawImage(h.c2, -80 - sx * 1.4, h.y2); ctx.globalAlpha = 1;
    // lightning
    if (h.fl <= 0 && Math.random() < 0.002) {
      h.fl = 12; let x = rand(100, W - 100), y = 0; h.bolt = [[x, y]];
      while (y < rand(200, 330)) { x += rand(-26, 26); y += rand(16, 34); h.bolt.push([x, y]); }
    }
    if (h.fl > 0) {
      h.fl--; ctx.fillStyle = `rgba(255,70,50,${h.fl / 12 * 0.14})`; ctx.fillRect(0, 0, W, H);
      if (h.fl > 6 && h.bolt) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#ffb090'; ctx.lineWidth = 2.5; ctx.beginPath(); h.bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.restore(); }
    }
    // volcanic ridges with glowing craters
    const o1 = (((tk * 0.1 - px * 0.03) % rw) + rw) % rw, o2 = (((tk * 0.2 - px * 0.07) % rw) + rw) % rw, by = H - h.rh;
    ctx.drawImage(h.back.img, -o1, by); ctx.drawImage(h.back.img, rw - o1, by);
    ctx.globalCompositeOperation = 'lighter';
    for (const cr of h.back.craters) {
      const x = (((cr.x - o1) % rw) + rw) % rw, y = by + cr.y;
      if (x > W + 90) continue;
      const a = 0.35 + 0.2 * Math.sin(tk * 0.11 + cr.x) + Math.random() * 0.1, g = ctx.createRadialGradient(x, y, 2, x, y, 80);
      g.addColorStop(0, `rgba(255,120,40,${a})`); g.addColorStop(1, 'rgba(255,40,10,0)'); ctx.fillStyle = g; ctx.fillRect(x - 80, y - 80, 160, 160);
      if (Math.random() < 0.06 && h.em.length < 130) h.em.push({ x: x + rand(-8, 8), y, vx: rand(-1.3, 1.3), vy: -rand(2.5, 6), l: rand(50, 95), g: 0.06 });
    }
    const hg = ctx.createLinearGradient(0, H - 260, 0, H), ha = 0.2 + 0.08 * Math.sin(tk * 0.04);
    hg.addColorStop(0, 'rgba(255,50,10,0)'); hg.addColorStop(1, `rgba(255,60,10,${ha})`); ctx.fillStyle = hg; ctx.fillRect(0, H - 260, W, 260);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(h.front.img, -o2, by + 50); ctx.drawImage(h.front.img, rw - o2, by + 50);
    // embers and ash
    ctx.globalCompositeOperation = 'lighter';
    if (h.em.length < 110 && Math.random() < 0.45) h.em.push({ x: rand(0, W), y: H + 6, vx: rand(-0.4, 0.4), vy: -rand(0.5, 1.7), l: rand(140, 280), g: 0 });
    for (const m of h.em) {
      m.vy += m.g; m.x += m.vx + Math.sin(tk * 0.05 + m.y * 0.02) * 0.25; m.y += m.vy; m.l--;
      ctx.globalAlpha = clamp(m.l / 60, 0, 1) * (0.6 + Math.random() * 0.4); ctx.fillStyle = Math.floor(m.l) % 7 < 3 ? '#ffb347' : '#ff5a1a'; ctx.fillRect(m.x, m.y, 2.4, 2.4);
    }
    prune(h.em, m => m.l > 0 && m.y < H + 10);
    ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#8a4038';
    for (const a of h.ash) { a.y += a.sp; a.x += Math.sin(tk * 0.02 + a.sw) * 0.5; if (a.y > H) { a.y = -4; a.x = rand(0, W); } ctx.globalAlpha = 0.45; ctx.fillRect(a.x, a.y, a.s, a.s); }
    ctx.globalAlpha = 1;
  }

  // ---------- DEMON ENEMIES ----------
  const DT = {
    dscout: { hp: 2, sp: 3.3, r: 17, col: '#ff5a3a', pts: 260 },
    blood: { hp: 5, sp: 1.7, r: 23, col: '#e0142c', pts: 420 },
    shadow: { hp: 4, sp: 1.5, r: 21, col: '#ff2030', pts: 480 },
    brute: { hp: 16, sp: 0.9, r: 34, col: '#ff7a1a', pts: 900, tough: 1 },
    hunter: { hp: 4, sp: 2.2, r: 19, col: '#ffa030', pts: 520 },
    ancient: { hp: 34, sp: 0.8, r: 38, col: '#ff1a1a', pts: 2200, tough: 1 }
  };
  function makeDemon(k, x, y) {
    const d = DT[k], lv = Math.max(0, level - 31);
    const e = { k, x, y, bx: x, cy: y, ph: rand(0, 6.28), hp: Math.max(1, Math.round(d.hp * (1 + lv * 0.06) * dmul)), sp: d.sp * (1 + lv * 0.02) * (1 + (dmul - 1) * 0.6), r: d.r, col: d.col, pts: d.pts, tough: !!d.tough, ft: rand(80, 160), tm: rand(60, 140), flash: 0, dead: false, st: 0, a: 1, dir: Math.random() < 0.5 ? -1 : 1, vx: 0, vy: 0, n: 0, rot: 0 };
    enemies.push(e); return e;
  }
  function spawnDemon() {
    if (Math.random() > 0.55) return;
    const pool = ['dscout', 'dscout', 'blood'];
    if (level >= 32) pool.push('shadow', 'shadow');
    if (level >= 33) pool.push('hunter', 'hunter', 'blood');
    let k = pool[Math.floor(Math.random() * pool.length)];
    const nb = enemies.filter(e => e.k === 'brute').length, na = enemies.filter(e => e.k === 'ancient').length;
    if (level >= 33 && nb < 2 && Math.random() < 0.14) k = 'brute';
    if (level >= 34 && na < 1 && Math.random() < 0.05) k = 'ancient';
    makeDemon(k, rand(60, W - 60), k === 'ancient' ? -40 : -30);
  }
  function updateDemon(e, dt) {
    e.ph += 0.05 * dt; e.flash = Math.max(0, e.flash - dt); e.ft -= dt; e.tm -= dt;
    const k = e.k, ox = e.x, oy = e.y;
    if (k === 'dscout') { // swooping bat imp
      e.y += e.sp * 0.8 * dt; e.x += e.dir * (2.2 + Math.sin(e.ph * 0.7) * 1.6) * dt;
      if (e.x < 30 || e.x > W - 30) { e.dir *= -1; e.x = clamp(e.x, 30, W - 30); }
      if (e.ft <= 0 && e.y > 0 && e.y < H * 0.6) { shotAt(e.x, e.y + 14, 3.4, 0, 6, '#ff6a2a'); e.ft = rand(100, 170); }
    } else if (k === 'blood') { // berserker: stalks, telegraphs, then charges
      if (e.st === 0) { e.y += e.sp * dt; e.x += clamp(P.x - e.x, -1.2, 1.2) * dt; if (e.tm <= 0 && e.y > 40) { e.st = 1; e.tm = 38; } }
      else if (e.st === 1) {
        e.x += rand(-1.6, 1.6);
        if (e.tm <= 0) { e.st = 2; const a = Math.atan2(P.y - e.y, P.x - e.x); e.vx = Math.cos(a) * 7.5; e.vy = Math.sin(a) * 7.5; for (const o of [-0.3, 0, 0.3]) shotAt(e.x, e.y, 3.2, o, 6, '#ff1a2a'); }
      } else { e.x += e.vx * dt; e.y += e.vy * dt; }
      if (tk % 3 === 0 && parts.length < gfx.pcap) parts.push({ x: e.x + rand(-8, 8), y: e.y + rand(0, 12), vx: rand(-0.3, 0.3), vy: rand(0.5, 1.6), life: 20, max: 20, s: rand(2, 3.6), col: '#c1121f' });
    } else if (k === 'shadow') { // wraith: fades, blinks elsewhere, fires from the dark
      e.y += e.sp * 0.45 * dt;
      if (e.st === 0) { e.a = Math.min(1, e.a + 0.05 * dt); if (e.tm <= 0) e.st = 1; }
      else if (e.st === 1) { e.a -= 0.07 * dt; if (e.a <= 0.05) { e.a = 0.05; e.x = rand(60, W - 60); e.y = Math.min(e.y + rand(10, 70), H * 0.55); e.st = 2; boom(e.x, e.y, '#ff2030', 8); } }
      else { e.a += 0.07 * dt; if (e.a >= 1) { e.a = 1; e.st = 0; e.tm = rand(120, 190); for (const o of [-0.25, 0, 0.25]) shotAt(e.x, e.y + 10, 3.1, o, 6, '#ff2030'); } }
    } else if (k === 'brute') { // lumbering giant, ground-pound shockwave
      e.y += e.sp * (0.55 + 0.45 * Math.abs(Math.sin(e.ph * 0.6))) * dt; e.x += clamp(P.x - e.x, -0.5, 0.5) * dt;
      e.stomp = Math.max(0, (e.stomp || 0) - dt);
      if (e.ft <= 0 && e.y > 30) { e.stomp = 24; e.ft = 175; shake = Math.max(shake, 7); const o = rand(0, 1); for (let i = 0; i < 10; i++) shot(e.x, e.y + 20, o + i * 0.6283, 2.5, 7, '#ff7a1a'); boom(e.x, e.y + 24, '#ff7a1a', 12); }
    } else if (k === 'hunter') { // figure-eight flight path
      e.cy += e.sp * 0.55 * dt; e.bx += clamp(P.x - e.bx, -0.5, 0.5) * dt;
      e.x = clamp(e.bx + Math.sin(e.ph * 1.2) * 150, 30, W - 30); e.y = e.cy + Math.sin(e.ph * 2.4) * 65;
      if (dt > 0) e.rot = Math.atan2(e.y - oy, e.x - ox);
      if (e.ft <= 0 && e.y > 0) { shotAt(e.x, e.y, 4, -0.08, 5, '#ffb040'); shotAt(e.x, e.y, 4, 0.08, 5, '#ffb040'); e.ft = rand(110, 170); }
    } else if (k === 'ancient') { // rare elder: hovers, casts fans and homing fire
      e.y += (e.y < 150 ? 0.9 : 0.12) * dt; e.x = clamp(e.bx + Math.sin(e.ph * 0.4) * 220, 50, W - 50);
      if (e.ft <= 0 && e.y > 40) {
        if (e.n++ % 2 === 0) { for (const o of [-0.5, -0.25, 0, 0.25, 0.5]) shotAt(e.x, e.y + 20, 3, o, 8, '#ff3a1a'); }
        else { for (const o of [-0.5, 0, 0.5]) shotAt(e.x, e.y + 20, 2.1, o, 9, '#ff7a1a', { home: 110 }); }
        e.ft = 120;
      }
    }
    if (e.x < -90 || e.x > W + 90 || e.y < -140) e.dead = true;
  }
  function demonBurst(e) {
    boom(e.x, e.y, '#ff8a2a', 14);
    for (let i = 0; i < 6 && hell && hell.em.length < 160; i++) hell.em.push({ x: e.x, y: e.y, vx: rand(-2, 2), vy: rand(-3, 0.5), l: rand(30, 60), g: 0.07 });
    if (e.tough) {
      boom(e.x, e.y, '#ff3a14', 30); shake = Math.max(shake, 10);
      for (let i = 0; i < 3; i++) drop(e.x + rand(-20, 20), e.y + rand(-10, 10), 'coin');
      if (e.k === 'ancient') { for (let i = 0; i < 3; i++) drop(e.x + rand(-20, 20), e.y, 'crystal'); if (Math.random() < 0.5) drop(e.x, e.y, 'life'); }
    }
  }
  const DEMON_DRAW = {
    dscout(e, c) { // bat-winged imp
      const w = Math.sin(e.ph * 4) * 0.45;
      [-1, 1].forEach(m => {
        ctx.save(); ctx.scale(m, 1); ctx.rotate(w * 0.5); ctx.fillStyle = '#2b060c';
        poly([[4, -2], [14, -22], [24, -16], [38, -26 + w * 6], [32, -8], [40, 2], [26, 0], [28, 12], [14, 4], [6, 8]]); ctx.fill(); ctx.stroke();
        ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(38, -24); ctx.moveTo(5, 0); ctx.lineTo(40, 1); ctx.moveTo(5, 2); ctx.lineTo(28, 12); ctx.stroke(); ctx.restore();
      });
      ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(0, -6); ctx.quadraticCurveTo(14, -22 + Math.sin(e.ph * 3) * 6, 4, -32); ctx.stroke();
      ctx.fillStyle = c; poly([[4, -32], [9, -38], [8, -30]]); ctx.fill();
      ctx.fillStyle = '#4a0a10'; ctx.beginPath(); ctx.ellipse(0, 0, 8, 12, 0, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 9, 8, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e8d5c0'; [-1, 1].forEach(m => { poly([[m * 5, 4], [m * 12, -6], [m * 2, 1]]); ctx.fill(); });
      eye(-3.5, 9, 2.6, 1.6, '#ffe066', 0.3); eye(3.5, 9, 2.6, 1.6, '#ffe066', -0.3);
      ctx.fillStyle = '#fff'; poly([[-2.5, 15], [-1.5, 19], [-0.5, 15]]); ctx.fill(); poly([[0.5, 15], [1.5, 19], [2.5, 15]]); ctx.fill();
    },
    blood(e, c) { // muscular berserker with claws
      const rage = e.st >= 1; if (rage) ctx.scale(1.12, 1.12);
      [-1, 1].forEach(m => {
        ctx.save(); ctx.scale(m, 1); ctx.rotate(rage ? -0.5 : -0.1 + Math.sin(e.ph * 2) * 0.1); ctx.fillStyle = '#7a0a16';
        ctx.beginPath(); ctx.moveTo(10, -10); ctx.quadraticCurveTo(30, -10, 30, 12); ctx.lineTo(22, 12); ctx.quadraticCurveTo(22, -2, 8, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#ffd9c0'; ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(22 + i * 4, 11); ctx.lineTo(23 + i * 5, 23); ctx.stroke(); }
        ctx.restore();
      });
      ctx.fillStyle = '#a30f1f'; poly([[-14, -16], [14, -16], [20, 0], [10, 20], [-10, 20], [-20, 0]]); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(0, 12); ctx.moveTo(-10, -6); ctx.quadraticCurveTo(-4, 0, -9, 8); ctx.moveTo(10, -6); ctx.quadraticCurveTo(4, 0, 9, 8); ctx.stroke();
      ctx.fillStyle = c; [-1, 1].forEach(m => { poly([[m * 14, -16], [m * 22, -30], [m * 20, -14]]); ctx.fill(); });
      ctx.fillStyle = '#8a0c1a'; ctx.beginPath(); ctx.arc(0, 8, 11, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e8d5c0'; [-1, 1].forEach(m => { ctx.beginPath(); ctx.moveTo(m * 6, 2); ctx.quadraticCurveTo(m * 22, 0, m * 20, -20); ctx.quadraticCurveTo(m * 12, -6, m * 3, -2); ctx.closePath(); ctx.fill(); });
      ctx.fillStyle = '#2a0004'; poly([[-6, 12], [-4, 17], [-2, 13], [0, 18], [2, 13], [4, 17], [6, 12]]); ctx.fill();
      ctx.fillStyle = rage ? '#fff6c0' : '#ffd060'; poly([[-9, 5], [-2, 7], [-4, 10]]); ctx.fill(); poly([[9, 5], [2, 7], [4, 10]]); ctx.fill();
    },
    shadow(e, c) { // hooded wraith with red runes
      const t = e.ph * 3;
      ctx.fillStyle = '#0c0306'; ctx.beginPath(); ctx.moveTo(-14, 6);
      for (let i = 0; i <= 6; i++) ctx.lineTo(-14 + i * 4.7 + Math.sin(t + i) * 2, -30 - (i % 2) * 12 + Math.sin(t * 1.3 + i) * 4);
      ctx.lineTo(14, 6); ctx.quadraticCurveTo(0, 26, -14, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#ff2030'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(0, 0); ctx.moveTo(-6, -12); ctx.lineTo(6, -12); ctx.moveTo(-4, -4); ctx.lineTo(4, -4); ctx.stroke();
      ctx.fillStyle = '#000'; ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 6, 9, 11, 0, 0, 6.283); ctx.fill(); ctx.stroke();
      eye(-3.6, 6, 2.2, 3.6, '#ff2030', 0.25); eye(3.6, 6, 2.2, 3.6, '#ff2030', -0.25);
      [-1, 1].forEach(m => {
        const y = 8 + Math.sin(t + m) * 4; ctx.fillStyle = '#000';
        poly([[m * 20, y - 5], [m * 36, y - 3], [m * 22, y]]); ctx.fill(); ctx.stroke(); poly([[m * 20, y], [m * 37, y + 3], [m * 22, y + 5]]); ctx.fill(); ctx.stroke();
      });
    },
    brute(e, c) { // armored horned giant
      const s = (e.stomp || 0) / 24; ctx.scale(1 + s * 0.14, 1 - s * 0.1);
      [-1, 1].forEach(m => {
        const y = 22 + s * 8 + Math.sin(e.ph * 1.2 + m) * 2;
        ctx.save(); ctx.strokeStyle = '#2a080a'; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(m * 24, -8); ctx.lineTo(m * 36, y); ctx.stroke(); ctx.restore();
        ctx.fillStyle = '#3a0a0c'; ctx.beginPath(); ctx.arc(m * 36, y, 10, 0, 6.283); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#e8d5c0'; for (let i = -1; i <= 1; i++) { poly([[m * 36 + i * 6 - 2, y + 7], [m * 36 + i * 6, y + 15], [m * 36 + i * 6 + 2, y + 7]]); ctx.fill(); }
      });
      ctx.fillStyle = '#1f0508'; poly([[-30, -14], [-18, -26], [18, -26], [30, -14], [34, 8], [18, 26], [-18, 26], [-34, 8]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = c; [-1, 1].forEach(m => { poly([[m * 28, -16], [m * 40, -36], [m * 36, -12]]); ctx.fill(); });
      ctx.save(); ctx.strokeStyle = '#ff7a1a'; ctx.globalAlpha = 0.55 + Math.sin(e.ph * 2) * 0.3; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-14, -16); ctx.lineTo(-6, -4); ctx.lineTo(-12, 6); ctx.lineTo(-4, 16); ctx.moveTo(14, -16); ctx.lineTo(6, -2); ctx.lineTo(13, 8); ctx.lineTo(5, 18); ctx.stroke(); ctx.restore();
      ctx.fillStyle = '#4a0a0c'; ctx.beginPath(); ctx.arc(0, 6, 14, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#d8c3a8'; [-1, 1].forEach(m => { ctx.beginPath(); ctx.moveTo(m * 10, -2); ctx.quadraticCurveTo(m * 36, -4, m * 34, -28); ctx.quadraticCurveTo(m * 22, -12, m * 6, -8); ctx.closePath(); ctx.fill(); ctx.stroke(); });
      eye(-5, 4, 3.2, 2, '#ffd060', 0.3); eye(5, 4, 3.2, 2, '#ffd060', -0.3);
      ctx.fillStyle = '#e8d5c0'; poly([[-6, 14], [-4, 21], [-2, 14]]); ctx.fill(); poly([[2, 14], [4, 21], [6, 14]]); ctx.fill();
      ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 14, 3, 0, 6.283); ctx.stroke();
    },
    hunter(e, c) { // serpentine blade-winged stalker
      ctx.rotate(e.rot || 0);
      for (let i = 5; i >= 0; i--) { ctx.fillStyle = '#2a0a06'; ctx.beginPath(); ctx.arc(-14 - i * 7, Math.sin(e.ph * 3 - i * 0.9) * (2 + i * 1.2), 6 - i * 0.7, 0, 6.283); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = c; poly([[-56, Math.sin(e.ph * 3 - 4.5) * 8 - 5], [-70, Math.sin(e.ph * 3 - 4.5) * 8], [-56, Math.sin(e.ph * 3 - 4.5) * 8 + 5]]); ctx.fill();
      [-1, 1].forEach(m => {
        const fl = Math.sin(e.ph * 5) * 3; ctx.fillStyle = '#1c0603';
        ctx.beginPath(); ctx.moveTo(2, m * 4); ctx.quadraticCurveTo(-6, m * (26 + fl), -28, m * (32 + fl)); ctx.quadraticCurveTo(-12, m * 14, -8, m * 5); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(4, m * 6); ctx.lineTo(10, m * 14); ctx.moveTo(0, m * 6); ctx.lineTo(4, m * 17); ctx.stroke(); ctx.lineWidth = 2.5;
      });
      ctx.fillStyle = '#33100a'; poly([[22, 0], [8, -7], [-14, -5], [-14, 5], [8, 7]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e8d5c0'; poly([[20, -3], [36, -2], [22, -6]]); ctx.fill(); poly([[20, 3], [36, 2], [22, 6]]); ctx.fill();
      eye(11, 0, 3.4, 2.2, '#ffd060');
    },
    ancient(e, c) { // elder demon: skull mask, horns, orbiting flames
      const t = e.ph;
      ctx.fillStyle = '#12040a'; ctx.beginPath(); ctx.moveTo(-26, 4);
      for (let i = 0; i <= 8; i++) ctx.lineTo(-26 + i * 6.5, -34 - (i % 2) * 14 + Math.sin(t * 2 + i) * 4);
      ctx.lineTo(26, 4); ctx.quadraticCurveTo(0, 34, -26, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.strokeStyle = '#ff5a3a'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 8]); ctx.lineDashOffset = -tk; ctx.beginPath(); ctx.arc(0, 0, 52, 0, 6.283); ctx.stroke(); ctx.restore();
      for (let i = 0; i < 3; i++) { const a = t * 1.6 + i * 2.0944, x = Math.cos(a) * 52, y = Math.sin(a) * 52; ctx.fillStyle = '#ff7a1a'; disc(x, y, 5 + Math.sin(t * 4 + i) * 1.5); ctx.fillStyle = '#ffe9a0'; disc(x, y, 2); }
      [-1, 1].forEach(m => { ctx.fillStyle = '#2a0508'; ctx.beginPath(); ctx.moveTo(m * 10, 0); ctx.quadraticCurveTo(m * 34, -4, m * 30, -30); ctx.quadraticCurveTo(m * 22, -10, m * 6, -6); ctx.closePath(); ctx.fill(); ctx.stroke(); poly([[m * 14, 6], [m * 36, 8], [m * 16, 12]]); ctx.fill(); ctx.stroke(); });
      ctx.fillStyle = '#e8d8c6'; ctx.beginPath(); ctx.ellipse(0, 10, 15, 18, 0, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(-6, 6, 4.5, 6, 0.2, 0, 6.283); ctx.fill(); ctx.beginPath(); ctx.ellipse(6, 6, 4.5, 6, -0.2, 0, 6.283); ctx.fill();
      eye(-6, 7, 2, 3, '#ff3a1a'); eye(6, 7, 2, 3, '#ff3a1a'); poly([[-2, 13], [2, 13], [0, 18]]); ctx.fill();
      ctx.lineWidth = 1.5; ctx.beginPath(); for (let i = -3; i <= 3; i++) { ctx.moveTo(i * 3.2, 21); ctx.lineTo(i * 3.2, 26); } ctx.stroke();
    }
  };
  function drawDemon(e) {
    const al = e.a === undefined ? 1 : e.a;
    ctx.save(); ctx.translate(e.x, e.y); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.14 * al; ctx.fillStyle = e.col; disc(0, 0, e.r * 2);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = Math.max(0.12, al);
    glow(e.col, 14); ctx.lineWidth = 2.5; ctx.strokeStyle = e.flash > 0 ? '#ffffff' : e.col;
    DEMON_DRAW[e.k](e, e.flash > 0 ? '#ffffff' : e.col);
    ctx.restore();
  }

  // ---------- DEMON BOSSES: 35 MORDRAX, 40 BEHEMOTH, 45 NYXARA, 50 ABADDON ----------
  const DB = {
    mordrax: { name: 'MORDRAX', r: 54, col: '#ff4a1c', hp: 1500 },
    behemoth: { name: 'BEHEMOTH', r: 66, col: '#d11a2a', hp: 2100 },
    nyxara: { name: 'NYXARA', r: 56, col: '#e0143c', hp: 2800 },
    abaddon: { name: 'ABADDON', r: 80, col: '#ff2a1a', hp: 3800 }
  };
  function spawnDemonBoss() {
    const order = ['mordrax', 'behemoth', 'nyxara', 'abaddon'], idx = Math.max(0, Math.round((level - 35) / 5)) % 4, kind = order[idx], B = DB[kind];
    boss = { big: true, dem: true, kind, name: B.name + (idx === 3 ? ' - LORD OF HELL' : ' - DEMON LORD'), x: W / 2, y: -150, ph: 0, n: 0, t: 90, r: B.r, col: B.col, flash: 0,
      ang: 0, spin: 0, stream: 0, sc: 0, st: 'walk', dv: 260, tt: 0, tx: 0, rings: 0, rt: 0, ps: 'vis', beam: null, lz: null, al: 0, intro: 160, i0: 160, phase: 1, newP: false, mt: 0, doom: 0, dcool: 120 };
    boss.max = boss.hp = Math.round((B.hp + Math.max(0, level - 50) * 120) * dmul);
    enemies.length = 0; ebul.length = 0; kills = 0; shake = 20;
    banner = { t: 170, s: 'WARNING: ' + B.name };
  }
  function demonDeath() {
    for (let i = 0; i < 9; i++) boom(boss.x + rand(-boss.r, boss.r), boss.y + rand(-boss.r, boss.r), i % 2 ? '#ff3a14' : '#ffb347', 30);
    flash = 30; shake = 35; if (hell) hell.fl = 14;
    for (const e of enemies) killEnemy(e);
    if (level === 50) toast = { t: 240, s: 'THE DEMON STAGE IS CONQUERED' };
  }
  function dmIntro(b, dt) {
    if (b.intro <= 0) return false;
    b.intro -= dt; b.al = Math.min(1, (1 - b.intro / b.i0) * 1.15); b.y += (140 - b.y) * 0.03 * dt; b.x += (W / 2 - b.x) * 0.05 * dt;
    if (tk % 4 === 0) boom(b.x + rand(-60, 60), b.y + rand(-40, 40), '#ff3a14', 6);
    if (b.intro <= 0) b.al = 1;
    return true;
  }
  function dmPhase(b) {
    const r = b.hp / b.max, p = r > 0.66 ? 1 : r > 0.33 ? 2 : 3;
    if (p !== b.phase) { b.phase = p; b.newP = true; b.n = 0; b.t = 70; b.stream = 0; b.rings = 0; b.lz = null; ebul.length = 0; shake = 22; flash = 14; boom(b.x, b.y, '#ff3a14', 55); toast = { t: 110, s: p === 3 ? 'FINAL PHASE' : 'PHASE ' + p }; }
    return p;
  }
  function addLaser(b, a0, a1, tele, dur, ox = 0) { (b.lz = b.lz || []).push({ st: 'tele', t: tele, d: dur, a0, a1, a: a0, ox }); }
  function updLasers(b, dt) {
    if (!b.lz) return;
    for (const m of b.lz) {
      m.t -= dt;
      if (m.st === 'tele') { if (m.t <= 0) { m.st = 'fire'; m.t = m.d; } continue; }
      m.a = m.a0 + (m.a1 - m.a0) * (1 - m.t / m.d);
      const dx = P.x - (b.x + m.ox), dy = P.y - (b.y + 30), sn = Math.sin(m.a), cs = Math.cos(m.a);
      if (dx * sn + dy * cs > 0 && Math.abs(dx * cs - dy * sn) < 14 + P.r) hurt();
    }
    b.lz = b.lz.filter(m => !(m.st === 'fire' && m.t <= 0));
    if (!b.lz.length) b.lz = null;
  }
  function drawLasers(b) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const m of b.lz) {
      const a = m.st === 'tele' ? m.a0 : m.a, ox = b.x + m.ox, oy = b.y + 30, ex = ox + Math.sin(a) * 1500, ey = oy + Math.cos(a) * 1500;
      if (m.st === 'tele') { ctx.strokeStyle = `rgba(255,50,40,${0.3 + 0.25 * Math.sin(tk * 0.6)})`; ctx.lineWidth = 3; ctx.setLineDash([14, 10]); ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]); }
      else [[44, 'rgba(200,10,20,0.28)'], [22, 'rgba(255,90,40,0.65)'], [8, '#fff0e0']].forEach(([w, c]) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke(); });
    }
    ctx.restore();
  }
  function introFx(b) {
    const k = clamp(1 - b.intro / b.i0, 0, 1), R = b.r * (1.2 + 1.2 * Math.sin(k * 3.14159));
    ctx.save(); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R); g.addColorStop(0, 'rgba(0,0,0,0.9)'); g.addColorStop(1, 'rgba(120,0,10,0)'); ctx.fillStyle = g; disc(0, 0, R);
    ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#ff3a14'; ctx.lineWidth = 4; ctx.globalAlpha = 1 - k * 0.6;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.stroke(); ctx.setLineDash([10, 12]); ctx.lineDashOffset = -tk * 2; ctx.beginPath(); ctx.arc(0, 0, R * 1.3, 0, 6.283); ctx.stroke(); ctx.restore();
  }
  const demonDraw = fn => (b, col, pulse) => {
    ctx.save();
    const k = b.intro > 0 ? 0.35 + 0.65 * clamp(1 - b.intro / b.i0, 0, 1) : 1;
    if (b.flash > 0) ctx.translate(rand(-4, 4), rand(-3, 3));
    if (b.intro > 0) introFx(b);
    ctx.globalAlpha = b.al; ctx.scale(k, k); ctx.lineJoin = 'round';
    fn(b, col, pulse, b.flash > 0); ctx.restore();
  };
  const bossHead = (b, col, hit, y, w, h, fill) => { ctx.fillStyle = hit ? '#6a2a2a' : fill; ctx.beginPath(); ctx.ellipse(0, y, w, h, 0, 0, 6.283); ctx.fill(); ctx.stroke(); };

  Object.assign(BOSS_AI, {
    // MORDRAX: winged flame lord. Fireball fans, FLAME WAVES, summons imps, ends with an INFERNO spiral.
    mordrax(b, dt, enr, rate, sp) {
      if (dmIntro(b, dt)) return;
      const p = dmPhase(b);
      b.x = W / 2 + Math.sin(b.ph * 0.9) * W * 0.3; b.y += (130 + Math.sin(b.ph * 2) * 14 - b.y) * 0.05 * dt;
      if (b.newP && p === 2) { b.newP = false; for (let i = 0; i < 3; i++) makeDemon('dscout', b.x + (i - 1) * 90, b.y + 60); }
      if (b.newP && p === 3) { b.newP = false; b.stream = 260; b.sc = 0; toast = { t: 90, s: 'INFERNO' }; }
      stream(b, dt, 5, () => { b.ang += 0.23; for (let k = 0; k < 3; k++) shot(b.x, b.y, b.ang + k * 2.0944, 2.7, 7, '#ff5a1a'); });
      if (b.stream > 0) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % (p === 1 ? 2 : 3);
      if (n === 0) { for (const o of [-0.3, 0, 0.3]) shotAt(b.x, b.y + 40, sp + 1, o, 10, '#ff5a1a'); b.t = 55; }
      else if (n === 1) {
        const gap = rand(160, W - 160), gw = p === 3 ? 150 : 190;
        for (let x = 24; x < W; x += 38) if (Math.abs(x - gap) > gw / 2) shot(x, -10, 1.5708, 2.4 + Math.sin(x) * 0.2, 8, '#ff2a1a');
        b.t = 85; toast = { t: 60, s: 'FLAME WAVE' };
      } else {
        if (enemies.length < 4) { makeDemon('dscout', b.x - 80, b.y + 50); makeDemon('dscout', b.x + 80, b.y + 50); }
        if (p === 3) { b.stream = 150; b.sc = 0; }
        b.t = 70;
      }
    },
    // BEHEMOTH: iron-horned juggernaut. Lava bombs, GROUND SLAM rings, BULL CHARGE dives, meteor rain when enraged.
    behemoth(b, dt, enr, rate, sp) {
      if (dmIntro(b, dt)) return;
      const p = dmPhase(b);
      if (b.st === 'tele') { b.tt -= dt; b.x += (b.tx - b.x) * 0.12 * dt; b.flash = 2; if (b.tt <= 0) b.st = 'dive'; return; }
      if (b.st === 'dive') { b.y += 16 * dt; if (b.y >= H - 120) { b.st = 'back'; shake = 22; for (let i = 0; i < 16; i++) shot(b.x, b.y, i * 0.3927, 2.8, 8, '#ff7a1a'); boom(b.x, b.y + 40, '#ff7a1a', 30); } return; }
      if (b.st === 'back') { b.y -= 7 * dt; if (b.y <= 135) { b.y = 135; b.st = 'walk'; b.dv = p === 3 ? 160 : 260; } return; }
      b.x = W / 2 + Math.sin(b.ph * 0.5) * W * 0.26; b.y += (135 - b.y) * 0.04 * dt;
      if (b.y < 110) return;
      if (p === 3) { b.mt -= dt; if (b.mt <= 0) { b.mt = 14; shot(rand(30, W - 30), -10, 1.5708, rand(3, 4.6), 8, '#ffb347'); } }
      if (b.newP && p === 3) { b.newP = false; makeDemon('blood', b.x - 100, b.y + 60); makeDemon('blood', b.x + 100, b.y + 60); }
      if (b.rings > 0) { b.rt -= dt; if (b.rt <= 0) { b.rt = 26; b.rings--; for (let i = 0; i < 20; i++) shot(b.x, b.y + 30, i * 0.314 + b.rings * 0.15, 2.4, 7, '#ff4a1c'); shake = Math.max(shake, 8); } return; }
      if (p >= 2) { b.dv -= dt * rate; if (b.dv <= 0) { b.st = 'tele'; b.tt = 50; b.tx = P.x; toast = { t: 70, s: 'BULL CHARGE' }; return; } }
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 3;
      if (n === 0) { for (const o of [-0.35, 0, 0.35]) shotAt(b.x, b.y + 40, 2.1, o, 13, '#ff7a1a', { fuse: 75 }); toast = { t: 60, s: 'LAVA BOMBS' }; b.t = 80; }
      else if (n === 1) { b.rings = 3; b.rt = 0; b.t = 70; toast = { t: 70, s: 'GROUND SLAM' }; }
      else { for (let i = -3; i <= 3; i++) shotAt(b.x, b.y + 40, sp + 0.6, i * 0.16, 8, '#ff3a1a'); b.t = 60; }
    },
    // NYXARA: fallen skeletal seraph. Crossed DEMON LASERS, soul-flame homing orbs, blinks, calls hunters.
    nyxara(b, dt, enr, rate, sp) {
      if (dmIntro(b, dt)) return;
      const p = dmPhase(b); updLasers(b, dt);
      if (b.ps === 'out') { b.al = Math.max(0, b.al - 0.07 * dt); if (b.al <= 0) { b.x = rand(200, W - 200); b.y = rand(110, 190); b.ps = 'in'; } return; }
      if (b.ps === 'in') {
        b.al = Math.min(1, b.al + 0.07 * dt);
        if (b.al >= 1) {
          b.ps = 'vis'; addLaser(b, -0.9, 0.2, 55, 80, -40); addLaser(b, 0.9, -0.2, 55, 80, 40); toast = { t: 60, s: 'CROSS LASERS' };
          if (p >= 2 && enemies.length < 3) { makeDemon('hunter', b.x - 120, b.y + 40); makeDemon('hunter', b.x + 120, b.y + 40); }
        }
        return;
      }
      b.x += (W / 2 + Math.sin(b.ph * 0.8) * W * 0.22 - b.x) * 0.03 * dt; b.y += (140 - b.y) * 0.04 * dt;
      if (b.lz) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 4;
      if (n === 0) { for (const o of (p === 3 ? [-0.7, -0.35, 0, 0.35, 0.7] : [-0.4, 0, 0.4])) shotAt(b.x, b.y + 30, 2.1, o, 9, '#ff2a4a', { home: 130 }); b.t = 70; toast = { t: 60, s: 'SOUL FLAMES' }; }
      else if (n === 1) {
        const d = Math.random() < 0.5 ? 1 : -1; addLaser(b, -0.8 * d, 0.8 * d, 50, 75);
        if (p === 3) { addLaser(b, -0.5 * d, 1.1 * d, 50, 75, -80); addLaser(b, -1.1 * d, 0.5 * d, 50, 75, 80); }
        b.t = 40; toast = { t: 70, s: 'DEMON LASER' };
      }
      else if (n === 2) { for (let i = 0; i < 14; i++) shot(b.x, b.y, i * 0.4488, 2.3, 6, '#e0143c'); for (let i = -2; i <= 2; i++) shotAt(b.x, b.y + 30, sp + 0.6, i * 0.2, 7, '#ff6a3a'); b.t = 65; }
      else { if (p >= 2) { b.ps = 'out'; toast = { t: 60, s: 'SHADOW BLINK' }; } b.t = 50; }
    },
    // ABADDON: lord of hell. Spiral storms, BLOOD TIDE walls, HELL LASERS, summons an Ancient Demon, DOOMSDAY below 20% HP.
    abaddon(b, dt, enr, rate, sp) {
      if (dmIntro(b, dt)) return;
      const p = dmPhase(b), r = b.hp / b.max; updLasers(b, dt);
      b.x += (W / 2 + Math.sin(b.ph * 0.6) * W * 0.24 - b.x) * 0.03 * dt; b.y += (140 + Math.sin(b.ph * 1.5) * 12 - b.y) * 0.04 * dt;
      if (b.newP) { b.newP = false; if (p === 2) { makeDemon('ancient', W / 2, -30); makeDemon('blood', b.x - 150, b.y + 40); makeDemon('blood', b.x + 150, b.y + 40); } }
      if (r < 0.2) {
        if (b.doom > 0) {
          b.doom -= dt; b.flash = 2; shake = Math.max(shake, 5); b.x += (W / 2 - b.x) * 0.08 * dt;
          if (b.doom <= 0) {
            for (let k = 0; k < 3; k++) for (let i = 0; i < 28; i++) shot(b.x, b.y, i * 0.2244 + k * 0.07, 2 + k * 0.5, 8, '#ff2a1a');
            addLaser(b, -1, 1, 25, 90, -60); addLaser(b, 1, -1, 25, 90, 60); addLaser(b, -0.5, 0.5, 25, 90, 0);
            boom(b.x, b.y, '#ffffff', 60); shake = 26; b.dcool = 360;
          }
          return;
        }
        b.dcool -= dt; if (b.dcool <= 0 && !b.lz) { b.doom = 120; b.dcool = 99999; toast = { t: 120, s: 'DOOMSDAY' }; return; }
      }
      stream(b, dt, p === 3 ? 4 : 6, () => { b.ang += p === 3 ? 0.26 : 0.2; const n = p === 3 ? 4 : 2; for (let k = 0; k < n; k++) shot(b.x, b.y + 10, b.ang + k * 6.283 / n, 2.6, 7, k % 2 ? '#ff2a1a' : '#ff8a2a'); });
      if (b.stream > 0 && p < 3) return;
      if (p === 3 && b.stream <= 0 && Math.random() < 0.01) { b.stream = 220; b.sc = 0; }
      if (b.lz) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 5;
      if (n === 0) { for (const o of [-0.25, 0, 0.25]) shotAt(b.x, b.y + 50, sp + 1, o, 11, '#ff5a1a'); b.t = 50; }
      else if (n === 1) {
        const dir = Math.random() < 0.5 ? 1 : -1, gap = rand(180, H - 180);
        for (let y = 60; y < H - 60; y += 42) if (Math.abs(y - gap) > 80) shot(dir > 0 ? -10 : W + 10, y, dir > 0 ? 0 : Math.PI, 2.5, 8, '#c1121f');
        b.t = 95; toast = { t: 60, s: 'BLOOD TIDE' };
      }
      else if (n === 2) {
        if (p >= 2) { addLaser(b, -0.7, 0.2, 55, 80, -70); addLaser(b, 0.7, -0.2, 55, 80, 70); toast = { t: 70, s: 'HELL LASERS' }; b.t = 100; }
        else { b.stream = 160; b.sc = 0; b.t = 90; }
      }
      else if (n === 3) { for (let i = 0; i < 20; i++) shot(b.x, b.y, i * 0.314, 2.4, 7, '#ff3a1a'); for (let i = -2; i <= 2; i++) shotAt(b.x, b.y + 40, sp + 0.4, i * 0.18, 7, '#ff8a2a'); b.t = 70; }
      else { if (p >= 2 && enemies.length < 3) { makeDemon('shadow', b.x - 140, b.y + 50); makeDemon('shadow', b.x + 140, b.y + 50); } else { b.stream = 150; b.sc = 0; } b.t = 90; }
    }
  });

  Object.assign(BOSS_DRAW, {
    mordrax: demonDraw((b, col, pulse, hit) => { // bat wings, flaming crown, curled horns
      const R = b.r, S = pts => pts.map(([x, y]) => [x * R, y * R]), fl = Math.sin(b.ph * 7) * 0.13;
      [-1, 1].forEach(m => {
        ctx.save(); ctx.scale(m, 1); ctx.rotate(fl); ctx.fillStyle = hit ? '#5a2024' : '#1b0408'; ctx.strokeStyle = col; ctx.lineWidth = 3;
        poly(S([[0.3, -0.1], [1.05, -1.25], [1.3, -0.75], [2.0, -0.7], [1.62, -0.2], [2.05, 0.45], [1.4, 0.2], [1.3, 0.95], [0.85, 0.3], [0.4, 0.35]])); ctx.fill(); ctx.stroke();
        ctx.lineWidth = 1.6; ctx.beginPath(); [[1.05, -1.25], [2.0, -0.7], [2.05, 0.45], [1.3, 0.95]].forEach(([x, y]) => { ctx.moveTo(0.35 * R, 0.1 * R); ctx.lineTo(x * R, y * R); }); ctx.stroke(); ctx.restore();
      });
      ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.fillStyle = hit ? '#6a2a2a' : '#2a060c'; poly(S([[-0.5, -0.45], [0.5, -0.45], [0.62, 0.25], [0.3, 0.7], [-0.3, 0.7], [-0.62, 0.25]])); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 2; ctx.globalAlpha = b.al * 0.7; ctx.beginPath(); ctx.moveTo(0, -0.35 * R); ctx.lineTo(0, 0.5 * R); ctx.moveTo(-0.35 * R, -0.1 * R); ctx.quadraticCurveTo(0, 0.15 * R, 0.35 * R, -0.1 * R); ctx.stroke(); ctx.globalAlpha = b.al;
      ctx.fillStyle = '#d9c7ad'; [-1, 1].forEach(m => { ctx.beginPath(); ctx.moveTo(m * 0.2 * R, 0.3 * R); ctx.quadraticCurveTo(m * 0.75 * R, 0.25 * R, m * 0.62 * R, -0.55 * R); ctx.quadraticCurveTo(m * 0.45 * R, -0.05 * R, m * 0.1 * R, 0.12 * R); ctx.closePath(); ctx.fill(); ctx.stroke(); });
      bossHead(b, col, hit, 0.48 * R, 0.36 * R, 0.34 * R, '#3a0a10');
      ctx.fillStyle = '#ff9a2a'; for (let i = -2; i <= 2; i++) { const h = rand(0.2, 0.34) * R * (1 - Math.abs(i) * 0.15); poly([[i * 0.13 * R - 7, 0.22 * R], [i * 0.13 * R, 0.22 * R - h], [i * 0.13 * R + 7, 0.22 * R]]); ctx.fill(); }
      eye(-0.15 * R, 0.45 * R, 0.1 * R, 0.045 * R, '#ffe9a0', 0.35); eye(0.15 * R, 0.45 * R, 0.1 * R, 0.045 * R, '#ffe9a0', -0.35);
      ctx.fillStyle = '#1a0004'; poly(S([[-0.2, 0.62], [-0.1, 0.78], [0, 0.65], [0.1, 0.78], [0.2, 0.62]])); ctx.fill();
      core(col, pulse, R * 0.16, b);
    }),
    behemoth: demonDraw((b, col, pulse, hit) => { // hulking ram-horned golem
      const R = b.r, up = b.st === 'tele' ? -0.35 : b.st === 'dive' ? 0.25 : 0;
      [-1, 1].forEach(m => {
        const fy = (0.65 + up + Math.sin(b.ph * 4 + m) * 0.03) * R;
        ctx.save(); ctx.strokeStyle = hit ? '#6a2a2a' : '#2a080c'; ctx.lineWidth = R * 0.34; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(m * R * 0.85, -R * 0.2); ctx.lineTo(m * R * 1.2, fy); ctx.stroke(); ctx.restore();
        ctx.fillStyle = '#3a0a10'; ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(m * R * 1.2, fy, R * 0.3, 0, 6.283); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#d8c3a8'; for (let i = -1; i <= 1; i++) { poly([[m * R * 1.2 + i * 13 - 5, fy + R * 0.22], [m * R * 1.2 + i * 13, fy + R * 0.48], [m * R * 1.2 + i * 13 + 5, fy + R * 0.22]]); ctx.fill(); }
      });
      ctx.fillStyle = hit ? '#6a2a2a' : '#220609'; ctx.strokeStyle = col; ctx.lineWidth = 5;
      poly([[-1.15, -0.55], [-0.7, -0.95], [0.7, -0.95], [1.15, -0.55], [1.05, 0.3], [0.55, 0.8], [-0.55, 0.8], [-1.05, 0.3]].map(([x, y]) => [x * R, y * R])); ctx.fill(); ctx.stroke();
      ctx.fillStyle = col; [-1, 1].forEach(m => { poly([[m * R * 0.95, -R * 0.6], [m * R * 1.2, -R * 1.25], [m * R * 0.75, -R * 0.85]]); ctx.fill(); poly([[m * R * 0.6, -R * 0.9], [m * R * 0.75, -R * 1.45], [m * R * 0.4, -R * 0.95]]); ctx.fill(); });
      ctx.strokeStyle = '#ff7a1a'; ctx.lineWidth = 3; ctx.globalAlpha = b.al * (0.55 + pulse * 0.4);
      ctx.beginPath(); ctx.moveTo(-0.5 * R, -0.6 * R); ctx.lineTo(-0.25 * R, -0.2 * R); ctx.lineTo(-0.55 * R, 0.1 * R); ctx.lineTo(-0.3 * R, 0.5 * R); ctx.moveTo(0.5 * R, -0.6 * R); ctx.lineTo(0.2 * R, -0.15 * R); ctx.lineTo(0.55 * R, 0.15 * R); ctx.lineTo(0.28 * R, 0.55 * R); ctx.stroke(); ctx.globalAlpha = b.al;
      ctx.strokeStyle = col; ctx.lineWidth = 4; bossHead(b, col, hit, 0.3 * R, 0.4 * R, 0.36 * R, '#4a0a10');
      ctx.fillStyle = '#d8c3a8'; [-1, 1].forEach(m => { ctx.beginPath(); ctx.moveTo(m * 0.3 * R, 0.12 * R); ctx.bezierCurveTo(m * 1.0 * R, 0.0, m * 1.05 * R, 0.75 * R, m * 0.62 * R, 0.65 * R); ctx.bezierCurveTo(m * 0.85 * R, 0.5 * R, m * 0.8 * R, 0.2 * R, m * 0.25 * R, 0.25 * R); ctx.closePath(); ctx.fill(); ctx.stroke(); });
      eye(-0.15 * R, 0.25 * R, 0.09 * R, 0.05 * R, '#ffd060', 0.3); eye(0.15 * R, 0.25 * R, 0.09 * R, 0.05 * R, '#ffd060', -0.3);
      ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0.46 * R, 0.07 * R, 0, 6.283); ctx.stroke();
      ctx.fillStyle = '#e8d5c0'; poly([[-0.2 * R, 0.5 * R], [-0.14 * R, 0.68 * R], [-0.08 * R, 0.5 * R]]); ctx.fill(); poly([[0.08 * R, 0.5 * R], [0.14 * R, 0.68 * R], [0.2 * R, 0.5 * R]]); ctx.fill();
      core(col, pulse, R * 0.2, b);
    }),
    nyxara: demonDraw((b, col, pulse, hit) => { // skeletal seraph with six tattered wings
      const R = b.r;
      [-1, 1].forEach(m => {
        for (let i = 0; i < 3; i++) {
          ctx.save(); ctx.scale(m, 1); ctx.translate(0.25 * R, -0.1 * R); ctx.rotate(-0.95 + i * 0.62 + Math.sin(b.ph * 3 + i) * 0.07);
          const L = R * (1.9 - i * 0.2); ctx.fillStyle = hit ? '#5a2024' : '#14050a'; ctx.strokeStyle = col; ctx.lineWidth = 2.5;
          poly([[0, -7], [L * 0.45, -17], [L, -3], [L * 0.72, 3], [L * 0.92, 11], [L * 0.45, 8], [0, 7]]); ctx.fill(); ctx.stroke(); ctx.restore();
        }
      });
      ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.fillStyle = hit ? '#5a2024' : '#0b0306'; poly([[-0.45, -0.45], [0.45, -0.45], [0.5, 0.25], [0, 0.65], [-0.5, 0.25]].map(([x, y]) => [x * R, y * R])); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 2; for (let i = 0; i < 4; i++) { const y = (-0.3 + i * 0.16) * R; ctx.beginPath(); ctx.moveTo(-0.4 * R, y); ctx.quadraticCurveTo(0, y + 0.13 * R, 0.4 * R, y); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(0, -0.45 * R); ctx.lineTo(0, 0.6 * R); ctx.stroke();
      ctx.save(); ctx.translate(0, -0.05 * R); core(col, pulse, R * 0.2, b); ctx.restore();
      ctx.save(); ctx.setLineDash([12, 10]); ctx.lineDashOffset = -tk; ctx.beginPath(); ctx.arc(0, -0.2 * R, 0.85 * R, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke(); ctx.restore();
      [-1, 1].forEach(m => { const x = m * 1.0 * R, y = (0.55 + Math.sin(b.ph * 3 + m) * 0.08) * R; ctx.fillStyle = '#e8d8c6'; ctx.beginPath(); ctx.arc(x, y, 0.13 * R, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.lineWidth = 3; ctx.beginPath(); for (let i = -2; i <= 1; i++) { ctx.moveTo(x, y + 0.1 * R); ctx.lineTo(x + m * (i + 2.5) * 0.06 * R, y + 0.42 * R); } ctx.stroke(); });
      ctx.lineWidth = 4; bossHead(b, col, hit, 0.55 * R, 0.34 * R, 0.38 * R, '#e8d8c6');
      ctx.fillStyle = col; for (let i = -2; i <= 2; i++) { poly([[i * 0.14 * R - 6, 0.2 * R], [i * 0.17 * R, 0.2 * R - (0.28 - Math.abs(i) * 0.05) * R], [i * 0.14 * R + 6, 0.2 * R]]); ctx.fill(); }
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(-0.13 * R, 0.5 * R, 0.09 * R, 0.11 * R, 0.2, 0, 6.283); ctx.fill(); ctx.beginPath(); ctx.ellipse(0.13 * R, 0.5 * R, 0.09 * R, 0.11 * R, -0.2, 0, 6.283); ctx.fill();
      eye(-0.13 * R, 0.51 * R, 0.04 * R, 0.06 * R, '#ff2a4a'); eye(0.13 * R, 0.51 * R, 0.04 * R, 0.06 * R, '#ff2a4a');
      ctx.lineWidth = 2; ctx.beginPath(); for (let i = -3; i <= 3; i++) { ctx.moveTo(i * 0.045 * R, 0.76 * R); ctx.lineTo(i * 0.045 * R, 0.84 * R); } ctx.stroke();
    }),
    abaddon: demonDraw((b, col, pulse, hit) => { // colossal horned archdemon
      const R = b.r, S = pts => pts.map(([x, y]) => [x * R, y * R]), open = b.doom > 0 || b.t < 25 ? 1 : 0;
      ctx.save(); ctx.strokeStyle = col; ctx.globalAlpha = b.al * 0.5; ctx.lineWidth = 2; ctx.setLineDash([14, 12]);
      ctx.lineDashOffset = -tk * 1.5; ctx.beginPath(); ctx.arc(0, 0.1 * R, 1.8 * R, 0, 6.283); ctx.stroke(); ctx.lineDashOffset = tk; ctx.beginPath(); ctx.arc(0, 0.1 * R, 2.2 * R, 0, 6.283); ctx.stroke(); ctx.restore();
      [-1, 1].forEach(m => {
        ctx.save(); ctx.scale(m, 1); ctx.rotate(Math.sin(b.ph * 5) * 0.06); ctx.fillStyle = hit ? '#5a2024' : '#14040a'; ctx.strokeStyle = col; ctx.lineWidth = 3.5;
        poly(S([[0.5, -0.3], [1.2, -1.6], [1.55, -1.0], [2.5, -1.0], [2.0, -0.4], [2.7, 0.3], [1.8, 0.2], [1.8, 1.2], [1.1, 0.4], [0.7, 0.5]])); ctx.fill(); ctx.stroke();
        ctx.lineWidth = 2; ctx.beginPath(); [[1.2, -1.6], [2.5, -1.0], [2.7, 0.3], [1.8, 1.2]].forEach(([x, y]) => { ctx.moveTo(0.55 * R, 0); ctx.lineTo(x * R, y * R); }); ctx.stroke(); ctx.restore();
      });
      ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.fillStyle = hit ? '#6a2a2a' : '#1c0509';
      poly(S([[-1.0, -0.2], [-0.6, -0.7], [0.6, -0.7], [1.0, -0.2], [0.8, 0.9], [-0.8, 0.9]])); ctx.fill(); ctx.stroke();
      ctx.fillStyle = col; [-1, 1].forEach(m => { poly(S([[m * 0.9, -0.25], [m * 1.35, -0.8], [m * 0.8, -0.55]])); ctx.fill(); poly(S([[m * 0.75, 0.2], [m * 1.3, 0.1], [m * 0.85, 0.5]])); ctx.fill(); });
      ctx.fillStyle = '#d9c7ad'; [-1, 1].forEach(m => { ctx.beginPath(); ctx.moveTo(m * 0.35 * R, 0.0); ctx.bezierCurveTo(m * 1.1 * R, -0.1 * R, m * 1.0 * R, -1.1 * R, m * 1.35 * R, -1.65 * R); ctx.bezierCurveTo(m * 0.85 * R, -1.0 * R, m * 0.7 * R, -0.4 * R, m * 0.2 * R, -0.3 * R); ctx.closePath(); ctx.fill(); ctx.stroke(); poly(S([[m * 0.4, 0.3], [m * 1.0, 0.45], [m * 0.9, 0.8], [m * 0.35, 0.55]])); ctx.fill(); ctx.stroke(); });
      bossHead(b, col, hit, 0.15 * R, 0.55 * R, 0.62 * R, '#2e070d');
      ctx.fillStyle = '#ff7a1a'; for (let i = -3; i <= 3; i++) { const h = rand(0.25, 0.42) * R * (1 - Math.abs(i) * 0.12); poly([[i * 0.15 * R - 8, -0.38 * R], [i * 0.15 * R, -0.38 * R - h], [i * 0.15 * R + 8, -0.38 * R]]); ctx.fill(); }
      eye(-0.24 * R, 0.0, 0.14 * R, 0.06 * R, '#ffe9a0', 0.4); eye(0.24 * R, 0.0, 0.14 * R, 0.06 * R, '#ffe9a0', -0.4); eye(0, -0.22 * R, 0.07 * R, 0.07 * R, '#ff2a1a');
      ctx.fillStyle = '#10000a'; ctx.beginPath(); ctx.ellipse(0, 0.4 * R, 0.3 * R, (0.07 + open * 0.16) * R, 0, 0, 6.283); ctx.fill(); ctx.stroke();
      if (open) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(0, 0.4 * R); core('#ff7a1a', pulse, R * 0.2, b); ctx.restore(); }
      ctx.fillStyle = '#e8d5c0'; for (let i = -3; i <= 3; i++) { const y = 0.4 * R, h = (0.1 + open * 0.08) * R; poly([[i * 0.08 * R - 5, y - h * 0.5], [i * 0.08 * R, y + h * 0.3], [i * 0.08 * R + 5, y - h * 0.5]]); ctx.fill(); }
    })
  });

  // ---------- PORTAL TRANSITION (after level 30) ----------
  function startPortal() {
    if (!hell) buildHell();
    st = 'portal'; portal = { t: 0, x: W / 2, y: 230 };
    bullets.length = 0; ebul.length = 0; enemies.length = 0; pScale = 1;
    save.bestLevel = Math.max(save.bestLevel, 31); store();
  }
  function updatePortal(dt) {
    const o = portal; o.t += dt; const t = o.t;
    if (t < 140) { P.x += (W / 2 - P.x) * 0.06 * dt; P.y += (H - 130 - P.y) * 0.06 * dt; shake = Math.max(shake, 3 + t / 40); }
    else if (t < 240) { const k = (t - 140) / 100; P.x += (o.x - P.x) * 0.08 * dt; P.y += (o.y - P.y) * (0.03 + k * 0.12) * dt; pScale = Math.max(0.12, 1 - k * 0.9); shake = Math.max(shake, 6); }
    else { P.x = o.x; P.y = o.y; pScale = 0.01; }
    P.bank *= 0.9; shake = Math.max(0, shake - dt * 0.8);
    hellFade = clamp((t - 225) / 60, 0, 1);
    if (t >= 250) document.body.classList.add('hell');
    if (tk % 2 === 0 && parts.length < gfx.pcap) { const a = rand(0, 6.283), d = 150 * rand(0.8, 1.5); parts.push({ x: o.x + Math.cos(a) * d * 0.8, y: o.y + Math.sin(a) * d, vx: -Math.cos(a) * 3, vy: -Math.sin(a) * 3.4, life: 30, max: 30, s: 2.6, col: '#ff5a2a' }); }
    for (const it of items) { const d = dist(it, P) || 1; it.x += (P.x - it.x) / d * 10 * dt; it.y += (P.y - it.y) / d * 10 * dt; if (d < it.r + 20) { it.got = true; collect(it.t); } }
    for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    for (const r of rings) { r.r += (r.max - r.r) * 0.12 * dt + 0.5 * dt; r.life -= 0.04 * dt; }
    prune(items, i => !i.got && i.y < H + 25); prune(parts, p => p.life > 0); prune(rings, r => r.life > 0);
    if (t >= 330) {
      P.x = W / 2; P.y = H - 90; pScale = 1; hellFade = 1; T.inv = 180; portal = null; st = 'playing';
      portalDone = true; levelUp(); portalDone = false;
      T.spawn = 90; banner = { t: 200, s: 'WELCOME TO HELL' };
    }
  }
  function drawPortal() {
    const o = portal, t = o.t, k = t < 140 ? 1 - Math.pow(1 - t / 140, 3) : t < 250 ? 1 : Math.max(0, 1 - (t - 250) / 50);
    if (k > 0) {
      const R = 150 * k;
      ctx.save(); ctx.translate(o.x, o.y);
      ctx.globalCompositeOperation = 'lighter';
      let g = ctx.createRadialGradient(0, 0, R * 0.4, 0, 0, R * 2.1); g.addColorStop(0, 'rgba(255,40,20,0.55)'); g.addColorStop(1, 'rgba(255,40,20,0)'); ctx.fillStyle = g; ctx.fillRect(-R * 2.1, -R * 2.1, R * 4.2, R * 4.2);
      ctx.globalCompositeOperation = 'source-over'; ctx.scale(0.8, 1);
      ctx.fillStyle = '#0a0204'; ctx.strokeStyle = '#ff3a14'; ctx.lineWidth = 2; ctx.shadowColor = '#ff2a10'; ctx.shadowBlur = gfx.glow ? 18 : 0;
      ctx.beginPath(); for (let i = 0; i < 28; i++) { const a = i * Math.PI / 14 + t * 0.01, r = i % 2 ? R * 1.04 : R * 1.24; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
      g = ctx.createRadialGradient(0, 0, 0, 0, 0, R); g.addColorStop(0, '#000'); g.addColorStop(0.65, '#0a0003'); g.addColorStop(0.92, '#5a0610'); g.addColorStop(1, '#ff3a14');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.fill();
      ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 3;
      for (let arm = 0; arm < 5; arm++) {
        ctx.strokeStyle = `rgba(255,${50 + arm * 15},30,0.4)`; ctx.beginPath();
        for (let s = 0; s <= 1; s += 0.05) { const a = arm * 1.2566 - t * 0.07 + s * 5, r = s * R * 0.92; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        ctx.stroke();
      }
      ctx.strokeStyle = '#ff6a3a'; ctx.lineWidth = 2; ctx.setLineDash([10, 14]); ctx.lineDashOffset = -t; ctx.beginPath(); ctx.arc(0, 0, R * 1.1, 0, 6.283); ctx.stroke();
      ctx.globalAlpha = 0.5; ctx.lineDashOffset = t * 1.4; ctx.beginPath(); ctx.arc(0, 0, R * 1.35, 0, 6.283); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      if (Math.random() < 0.35) { let x = Math.cos(rand(0, 6.283)) * R * 1.2, y = Math.sin(rand(0, 6.283)) * R * 1.2; ctx.strokeStyle = '#ffb080'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); for (let i = 0; i < 4; i++) { x += rand(-20, 20); y += rand(-20, 20); ctx.lineTo(x, y); } ctx.stroke(); }
      g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.5); g.addColorStop(0, `rgba(255,200,160,${0.2 + 0.2 * Math.sin(t * 0.2) + (t > 200 ? 0.4 : 0)})`); g.addColorStop(1, 'rgba(255,60,20,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 0.5, 0, 6.283); ctx.fill();
      ctx.restore();
    }
    if (t < 220) {
      ctx.save(); ctx.globalAlpha = clamp(t / 30, 0, 1) * clamp((220 - t) / 30, 0, 1); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.font = 'bold 40px Orbitron, Arial'; glow('#ff2a1a', 24); ctx.fillStyle = '#ff5a3a'; ctx.fillText('THE GATES OF HELL', W / 2, 80);
      ctx.font = '16px Orbitron, Arial'; ctx.shadowBlur = 0; ctx.fillStyle = '#ffb090'; ctx.fillText('ENTERING THE DEMON REALM', W / 2, 110); ctx.restore();
    }
    const fa = 1 - Math.abs(t - 255) / 40;
    if (fa > 0) { ctx.save(); ctx.globalAlpha = fa * 0.85; ctx.fillStyle = '#ffd8c0'; ctx.fillRect(-30, -30, W + 60, H + 60); ctx.restore(); }
  }

  // ---------- HOOKS: wrap existing functions so no other line of gh.js has to be edited ----------
  function hellSync() {
    hellFade = level >= 31 ? 1 : 0; if (hellFade && !hell) buildHell();
    document.body.classList.toggle('hell', level >= 31);
  }
  const _spawnEnemy = spawnEnemy, _updateEnemy = updateEnemy, _drawEnemy = drawEnemy, _killEnemy = killEnemy, _drawBackground = drawBackground,
    _levelUp = levelUp, _spawnBoss = spawnBoss, _killBoss = killBoss, _resetGame = resetGame, _renderLevels = renderLevels,
    _update = update, _draw = draw, _drawPlayer = drawPlayer;
  spawnEnemy = function () { if (level >= 31) spawnDemon(); else _spawnEnemy(); };
  updateEnemy = function (e, dt) { if (DT[e.k]) updateDemon(e, dt); else _updateEnemy(e, dt); };
  drawEnemy = function (e) { if (DT[e.k]) drawDemon(e); else _drawEnemy(e); };
  killEnemy = function (e) { const was = e.dead; _killEnemy(e); if (!was && DT[e.k]) demonBurst(e); };
  spawnBoss = function (big) { if (level >= 35) spawnDemonBoss(); else _spawnBoss(big); };
  killBoss = function () { if (boss && boss.dem) demonDeath(); _killBoss(); };
  levelUp = function () {
    if (level === 30 && !portalDone) { startPortal(); return; }
    _levelUp(); goal = goalFor(level); hellSync();
  };
  resetGame = function () { _resetGame(); portal = null; pScale = 1; goal = goalFor(level); hellSync(); };
  update = function (dt) { if (st === 'portal') { for (const s of stars) { s.y += s.sp * dt; if (s.y > H) { s.y = 0; s.x = rand(0, W); } } updatePortal(dt); return; } _update(dt); };
  drawBackground = function () {
    if (hellFade >= 1) { drawHell(); return; }
    _drawBackground();
    if (hellFade > 0) {
      const R = hellFade * 1700, ox = portal ? portal.x : W / 2, oy = portal ? portal.y : 230;
      ctx.save(); ctx.beginPath(); ctx.arc(ox, oy, R, 0, 6.283); ctx.clip(); drawHell(); ctx.restore();
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(255,90,40,0.8)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(ox, oy, R, 0, 6.283); ctx.stroke(); ctx.restore();
    }
  };
  drawPlayer = function () {
    if (pScale === 1) { _drawPlayer(); return; }
    const s = Math.max(0.01, pScale); ctx.save(); ctx.translate(P.x, P.y); ctx.scale(s, s); ctx.translate(-P.x, -P.y); _drawPlayer(); ctx.restore();
  };
  draw = function () { _draw(); if (st === 'menu') return; if (boss && boss.lz) drawLasers(boss); if (portal) drawPortal(); };
  renderLevels = function () {
    _renderLevels(); const box = ui.levels; if (!box) return;
    for (let n = 31; n <= 50; n++) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = n; b.disabled = n > save.bestLevel;
      b.className = 'lvl' + (n === startLvl ? ' on' : '') + (n % 5 === 0 ? ' boss' : '');
      b.title = n % 5 === 0 ? 'Level ' + n + ' - Demon Boss' : 'Level ' + n + ' - Hell';
      b.addEventListener('click', () => { startLvl = n; startGame(); });
      box.appendChild(b);
    }
  };


  // =====================================================================
  // VOID DEMON - legendary ship, appears in the SHIPS shop after level 30 is beaten (level 31 unlocked)
  // Abilities: DEMON CORE energy wave (auto / key C), SOUL REBIRTH (one revive per run), VOID SHIELD (launch + every 35 s)
  // Paste ABOVE "// ---------- INIT ----------" and AFTER demon_stage.js
  // =====================================================================
  const VOID = {
    id: 'void', legend: true, name: 'VOID DEMON',
    desc: 'Unlocked after level 30. DEMON CORE wave (auto or key C), SOUL REBIRTH revive once per run, VOID SHIELD every 35 s.',
    price: { c: 15000, g: 200 }, spd: 1.25, dmg: 1.7, rate: 1.4, lives: 3, bombs: 2, r: 12,
    wing: '#0d0714', b0: '#3a1a5c', b1: '#08030f', stroke: '#a24bff', c0: '#e0b0ff', c1: '#6a1fd0', light: '#ff2a3a', flame: '#b44bff', glow: 'rgba(150,60,255,0.18)',
    wp: [[6, -8], [20, -18], [34, -8], [40, 6], [30, 4], [36, 26], [22, 14], [10, 20]],
    body: [[0, -34], [6, -16], [10, 0], [9, 14], [4, 24], [-4, 24], [-9, 14], [-10, 0], [-6, -16]],
    blade: [[12, -6], [16, -30], [22, -8]], tip: [36, 26], eng: [-7, 7]
  };
  SHIPS.push(VOID); // keep it LAST in the list

  // ---------- drawing: spikes behind the hull, red cracks and ring turrets on top ----------
  const _paintShip = paintShip;
  paintShip = function (g, sh, f) {
    if (sh.id !== 'void') { _paintShip(g, sh, f); return; }
    g.save(); g.lineJoin = 'round'; g.fillStyle = '#0d0714'; g.strokeStyle = sh.stroke; g.lineWidth = 2; g.shadowColor = sh.stroke; g.shadowBlur = gfx.glow ? 14 : 0;
    [-1, 1].forEach(m => {
      [[[22, -6], [32, -28], [30, -2]], [[28, 6], [44, -14], [40, 10]], [[16, 14], [22, 38], [8, 20]], [[3, -30], [7, -40], [6, -26]]].forEach(pts => {
        poly(pts.map(([x, y]) => [x * m, y]), g); g.fill(); g.stroke();
      });
    });
    g.restore();
    _paintShip(g, sh, f);
    g.save(); g.lineCap = 'round'; g.strokeStyle = '#ff2a3a'; g.shadowColor = '#ff2a3a'; g.shadowBlur = gfx.glow ? 8 : 0; g.lineWidth = 1.4;
    [-1, 1].forEach(m => {
      g.beginPath(); g.moveTo(m * 10, -4); g.lineTo(m * 24, -9); g.lineTo(m * 34, -4); g.moveTo(m * 12, 8); g.lineTo(m * 26, 10); g.lineTo(m * 34, 24); g.moveTo(m * 6, -18); g.lineTo(m * 9, -2); g.stroke();
      g.lineWidth = 2; g.beginPath(); g.arc(m * 19, -1, 5, 0, 6.283); g.stroke();
      g.fillStyle = '#b44bff'; g.beginPath(); g.arc(m * 19, -1, 2, 0, 6.283); g.fill(); g.lineWidth = 1.4;
    });
    g.beginPath(); g.moveTo(-4, 10); g.lineTo(0, 5); g.lineTo(4, 10); g.moveTo(-3, 14); g.lineTo(0, 10); g.lineTo(3, 14); g.stroke();
    g.restore();
  };

  // ---------- hidden in the shop until level 31 is unlocked ----------
  const _refreshShop = refreshShop;
  refreshShop = function () {
    const idx = SHIPS.indexOf(VOID), hide = save.bestLevel < 31 && idx >= 0;
    if (hide) SHIPS.splice(idx, 1);
    try { _refreshShop(); } finally { if (hide) SHIPS.splice(idx, 0, VOID); }
  };

  // ---------- abilities ----------
  const vs = { charge: 0, shT: 0, used: false, wave: null, bossHit: false };
  const isVoid = () => save.ship === 'void';
  function fireWave() {
    vs.charge = 0; vs.bossHit = false; vs.wave = { x: P.x, y: P.y, r: 20, max: 950 };
    shake = Math.max(shake, 16); flash = Math.max(flash, 6); toast = { t: 90, s: 'DEMON CORE' };
    rings.push({ x: P.x, y: P.y, r: 6, max: 300, col: '#b44bff', life: 1 }); boom(P.x, P.y, '#b44bff', 30);
  }
  function voidTick(dt) {
    vs.charge = Math.min(1, vs.charge + dt / 1200);
    vs.shT += dt;
    if (vs.shT >= 2100) { vs.shT = 0; T.shield = Math.max(T.shield, 240); toast = { t: 90, s: 'VOID SHIELD' }; }
    if (!vs.wave && vs.charge >= 1 && (keys.KeyC || enemies.length >= 3 || boss || ebul.length > 25)) fireWave();
    const w = vs.wave; if (!w) return;
    w.r += 14 * dt; w.x = P.x; w.y = P.y;
    for (const e of enemies) if (!e.dead && dist(e, w) <= w.r + e.r) killEnemy(e);
    for (const b of ebul) if (!b.dead && dist(b, w) <= w.r) b.dead = true;
    if (boss && !vs.bossHit && dist(boss, w) <= w.r + boss.r) { vs.bossHit = true; boss.hp -= boss.big ? 90 : 60; boss.flash = 6; boom(boss.x, boss.y, '#b44bff', 24); }
    if (w.r >= w.max) vs.wave = null;
  }

  const _resetGame2 = resetGame;
  resetGame = function () { _resetGame2(); vs.charge = 0; vs.shT = 0; vs.used = false; vs.wave = null; };
  const _applyShop = applyShop;
  applyShop = function () { _applyShop(); if (isVoid()) T.shield = Math.max(T.shield, 420); };
  const _hurt = hurt;
  hurt = function () {
    if (isVoid() && !vs.used && lives === 1 && T.shield <= 0 && T.inv <= 0 && st === 'playing') {
      vs.used = true; lives = 3; T.inv = 240; T.shield = 240; hud(); fireWave(); toast = { t: 140, s: 'SOUL REBIRTH' };
      boom(P.x, P.y, '#ff2a3a', 40); return;
    }
    _hurt();
  };
  const _update2 = update;
  update = function (dt) { _update2(dt); if (st === 'playing' && isVoid()) voidTick(dt); };
  const _draw2 = draw;
  draw = function () {
    _draw2();
    if (st !== 'playing' && st !== 'paused') return;
    if (vs.wave) {
      const w = vs.wave, a = clamp(1 - w.r / w.max, 0.15, 1);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
      [[34, 'rgba(150,40,255,0.35)'], [16, 'rgba(255,40,70,0.7)'], [4, '#ffffff']].forEach(([lw, c]) => { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, 6.283); ctx.stroke(); });
      ctx.restore();
    }
    if (isVoid()) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.font = '11px Orbitron, Arial';
      ctx.fillStyle = '#2a1040'; ctx.fillRect(W / 2 - 70, H - 26, 140, 8); ctx.fillStyle = vs.charge >= 1 ? '#ff2a3a' : '#a24bff'; ctx.fillRect(W / 2 - 70, H - 26, 140 * vs.charge, 8);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.strokeRect(W / 2 - 70, H - 26, 140, 8);
      ctx.fillStyle = '#d9a0ff'; ctx.fillText(vs.charge >= 1 ? 'DEMON CORE READY [C]' : 'DEMON CORE', W / 2, H - 31);
      if (!vs.used) { ctx.fillStyle = '#ff6a7a'; ctx.fillText('REBIRTH READY', W / 2, H - 6); }
      ctx.restore();
    }
  };


  // =====================================================================
  // ANGEL STAGE (levels 61+): heaven world, angel enemies, angel bosses (65/70/75/80), golden portal after level 60,
  // and the CELESTIAL ANGEL ship (appears in the shop once level 61 is unlocked).
  // Paste ABOVE "makeStars(); resetGame();" and AFTER the demon + void blocks.
  // =====================================================================
  let heaven = null, heavenFade = 0, portal2 = null, portal2Done = false;
  const goalFor2 = l => (l >= 61 ? 28 + (l - 60) : goalFor(l));
  const GOLD = '#ffd34d', PALE = '#fff2b0', CY = '#9fe8ff', WH = '#f4f8ff';
  const featherSet = (g, n, L, a0, a1, fill, stroke, lw = 1.6, flap = 0) => [-1, 1].forEach(m => {
    for (let i = 0; i < n; i++) {
      const a = a0 + (a1 - a0) * i / Math.max(1, n - 1) + flap, l = L * (1 - i * 0.07);
      g.save(); g.scale(m, 1); g.rotate(a); g.fillStyle = fill; g.strokeStyle = stroke; g.lineWidth = lw;
      poly([[0, -3], [l * 0.55, -5.5], [l, -0.5], [l * 0.55, 3.5], [0, 3]], g); g.fill(); g.stroke(); g.restore();
    }
  });
  const fe = (...a) => featherSet(ctx, ...a);
  const halo = (x, y, rx, ry, lw = 3) => { ctx.save(); ctx.strokeStyle = PALE; ctx.lineWidth = lw; ctx.shadowColor = GOLD; ctx.shadowBlur = 12; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.283); ctx.stroke(); ctx.restore(); };
  const sparkle = (x, y, s) => { ctx.fillRect(x - s, y - 0.7, s * 2, 1.4); ctx.fillRect(x - 0.7, y - s, 1.4, s * 2); };

  // ---------- HEAVEN BACKDROP ----------
  function holyPlanet(r, kind) {
    const pad = r * 0.55, c = r + pad, s = mkCv(Math.ceil(c * 2), Math.ceil(c * 2)), g = s.getContext('2d');
    let gr = g.createRadialGradient(c, c, r * 0.9, c, c, c); gr.addColorStop(0, 'rgba(255,230,150,0.4)'); gr.addColorStop(1, 'rgba(255,230,150,0)'); g.fillStyle = gr; g.fillRect(0, 0, s.width, s.height);
    if (kind === 1) { g.strokeStyle = 'rgba(255,215,100,0.7)'; g.lineWidth = r * 0.1; g.beginPath(); g.ellipse(c, c, r * 1.5, r * 0.32, -0.3, Math.PI, 6.283); g.stroke(); }
    g.save(); g.beginPath(); g.arc(c, c, r, 0, 6.283); g.clip();
    gr = g.createRadialGradient(c - r * 0.4, c - r * 0.4, r * 0.1, c, c, r * 1.1); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, kind ? '#bcd4ff' : '#ffeebb'); gr.addColorStop(1, '#2a4aa8'); g.fillStyle = gr; g.fillRect(0, 0, s.width, s.height);
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(255,255,255,${rand(0.08, 0.2)})`; g.fillRect(0, c - r + rand(0, 2 * r), s.width, rand(r * 0.04, r * 0.12)); }
    gr = g.createRadialGradient(c + r * 0.5, c + r * 0.5, r * 0.3, c + r * 0.5, c + r * 0.5, r * 1.6); gr.addColorStop(0, 'rgba(10,20,80,0)'); gr.addColorStop(1, 'rgba(10,20,80,0.7)'); g.fillStyle = gr; g.fillRect(0, 0, s.width, s.height);
    g.restore();
    if (kind === 1) { g.strokeStyle = 'rgba(255,225,120,0.9)'; g.lineWidth = r * 0.1; g.beginPath(); g.ellipse(c, c, r * 1.5, r * 0.32, -0.3, 0, Math.PI); g.stroke(); }
    return s;
  }
  function skyIsland(w) {
    const h = Math.round(w * 0.8), c = mkCv(w, h), g = c.getContext('2d'), top = h * 0.42;
    g.shadowColor = '#ffe9a0'; g.shadowBlur = 14; g.lineJoin = 'round';
    const gr = g.createLinearGradient(0, top, 0, h); gr.addColorStop(0, '#dfe8ff'); gr.addColorStop(1, '#3f58a0'); g.fillStyle = gr; g.strokeStyle = 'rgba(255,215,100,0.8)'; g.lineWidth = 1.5;
    g.beginPath(); [[4, top], [w * 0.2, top + h * 0.22], [w * 0.35, top + h * 0.34], [w * 0.5, h - 3], [w * 0.65, top + h * 0.3], [w * 0.8, top + h * 0.18], [w - 4, top]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#f8fbff'; g.beginPath(); g.ellipse(w / 2, top, w / 2 - 4, h * 0.08, 0, 0, 6.283); g.fill(); g.stroke();
    for (let i = 0; i < 5; i++) { const x = w * 0.2 + i * w * 0.15, ch = rand(h * 0.14, h * 0.36); g.fillStyle = '#f4f8ff'; g.fillRect(x - 5, top - ch, 10, ch); g.fillStyle = GOLD; g.fillRect(x - 7.5, top - ch - 3, 15, 4); }
    g.fillStyle = '#f4f8ff'; g.fillRect(w * 0.2 - 7, top - h * 0.46, w * 0.3 + 14, 6); g.fillStyle = GOLD; g.fillRect(w * 0.2 - 7, top - h * 0.46 - 3, w * 0.3 + 14, 3);
    return c;
  }
  function cloudSea(rw, hgt, c0, c1, ymin, ymax) {
    const c = mkCv(rw, hgt), g = c.getContext('2d');
    g.shadowColor = 'rgba(255,225,140,0.8)'; g.shadowBlur = 14;
    for (let x = 0; x < rw; x += 34) {
      const y = hgt - rand(ymin, ymax), r = rand(42, 82), gr = g.createRadialGradient(x, y - r * 0.3, 2, x, y, r);
      gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr;
      for (const ox of [0, -rw]) { g.beginPath(); g.arc(x + ox, y, r, 0, 6.283); g.fill(); }
    }
    g.shadowBlur = 0; g.fillStyle = c1; g.fillRect(0, hgt - 40, rw, 40);
    return c;
  }
  function buildHeaven() {
    const cw = W + 160, base = mkCv(W, H), b = base.getContext('2d'), g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#040824'); g.addColorStop(0.45, '#14307a'); g.addColorStop(0.8, '#4f7ad0'); g.addColorStop(1, '#ffe9b0'); b.fillStyle = g; b.fillRect(0, 0, W, H);
    const rays = mkCv(1800, 1000), rg = rays.getContext('2d');
    for (let i = 0; i < 16; i++) { const a = -0.95 + i * 0.125 + rand(-0.03, 0.03), wd = rand(0.03, 0.07); rg.fillStyle = `rgba(255,240,180,${rand(0.05, 0.11)})`; rg.beginPath(); rg.moveTo(900, -10); rg.lineTo(900 + Math.tan(a - wd) * 1000, 1000); rg.lineTo(900 + Math.tan(a + wd) * 1000, 1000); rg.closePath(); rg.fill(); }
    heaven = {
      base, rays, rw: W * 2, fl: 0, gy: 0, y1: 0, y2: 0, st: [], sp: [], isl: [],
      c1: blobLayer(cw, 12, 120, 260, ['255,255,255', '190,215,255', '255,230,160'], 0.5, 'source-over'),
      c2: blobLayer(cw, 8, 160, 320, ['255,255,255', '255,225,150'], 0.2, 'lighter'),
      seaB: cloudSea(W * 2, 240, 'rgba(210,225,255,0.95)', 'rgba(120,150,230,0.95)', 30, 90),
      seaF: cloudSea(W * 2, 240, 'rgba(255,255,255,1)', 'rgba(205,220,255,1)', 10, 60),
      planets: [{ img: holyPlanet(190, 1), r: 190, x: W * 0.78, y: H * 0.28, sp: 0.12, z: 0.2 }, { img: holyPlanet(95, 0), r: 95, x: W * 0.18, y: -80, sp: 0.22, z: 0.35 }]
    };
    for (let i = 0; i < 4; i++) { const w = rand(150, 260); heaven.isl.push({ img: skyIsland(w), w, x: rand(80, W - 80), y: rand(-H, H), sp: 0.45 + w / 400, z: w / 260 }); }
    for (let i = 0; i < 120; i++) heaven.st.push({ x: rand(0, W), y: rand(0, H * 0.8), s: rand(0.6, 1.8), ph: rand(0, 6.28) });
    for (let i = 0; i < 60; i++) heaven.sp.push({ x: rand(0, W), y: rand(0, H), s: rand(2, 5), v: rand(0.2, 0.9), ph: rand(0, 6.28) });
  }
  function drawHeaven() {
    const h = heaven, px = P ? P.x - W / 2 : 0, rw = h.rw;
    ctx.drawImage(h.base, 0, 0);
    ctx.fillStyle = '#ffffff';
    for (const s of h.st) { ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(tk * 0.03 + s.ph)); ctx.fillRect(s.x, s.y, s.s, s.s); }
    ctx.globalAlpha = 1; ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 2; k++) {
      ctx.fillStyle = k ? 'rgba(255,225,130,0.06)' : 'rgba(110,200,255,0.08)'; ctx.beginPath();
      for (let x = 0; x <= W; x += 40) ctx.lineTo(x, 130 + k * 70 + Math.sin(x * 0.005 + tk * 0.01 + k) * 55);
      for (let x = W; x >= 0; x -= 40) ctx.lineTo(x, 230 + k * 70 + Math.sin(x * 0.005 + tk * 0.01 + k + 1) * 45);
      ctx.closePath(); ctx.fill();
    }
    ctx.translate(W / 2, -30); ctx.rotate(Math.sin(tk * 0.004) * 0.12); ctx.globalAlpha = 0.75 + 0.25 * Math.sin(tk * 0.02); ctx.drawImage(h.rays, -900, 0); ctx.restore(); ctx.globalAlpha = 1;
    for (const p of h.planets) { p.y += p.sp; if (p.y > H + p.r * 1.8) { p.y = -p.r * 1.8; p.x = rand(W * 0.1, W * 0.9); } ctx.drawImage(p.img, p.x - px * p.z * 0.1 - p.img.width / 2, p.y - p.img.height / 2); }
    h.y1 = (h.y1 + 0.35) % H; h.y2 = (h.y2 + 0.9) % H; const sx = Math.sin(tk * 0.004) * 50;
    ctx.globalAlpha = 0.8; ctx.drawImage(h.c1, -80 + sx, h.y1 - H); ctx.drawImage(h.c1, -80 + sx, h.y1); ctx.globalAlpha = 1;
    for (const i of h.isl) { i.y += i.sp; if (i.y > H + 200) { i.y = -i.img.height - 40; i.x = rand(80, W - 80); } ctx.drawImage(i.img, i.x - px * i.z * 0.06 - i.w / 2, i.y + Math.sin(tk * 0.02 + i.x) * 4); }
    ctx.drawImage(h.c2, -80 - sx * 1.4, h.y2 - H); ctx.drawImage(h.c2, -80 - sx * 1.4, h.y2);
    const o1 = (((tk * 0.12 - px * 0.03) % rw) + rw) % rw, o2 = (((tk * 0.25 - px * 0.07) % rw) + rw) % rw;
    ctx.drawImage(h.seaB, -o1, H - 200); ctx.drawImage(h.seaB, rw - o1, H - 200); ctx.drawImage(h.seaF, -o2, H - 150); ctx.drawImage(h.seaF, rw - o2, H - 150);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = '#ffe9a0';
    for (const s of h.sp) { s.y -= s.v; s.x += Math.sin(tk * 0.02 + s.ph) * 0.3; if (s.y < -6) { s.y = H + 6; s.x = rand(0, W); } ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(tk * 0.05 + s.ph)); sparkle(s.x, s.y, s.s); }
    ctx.restore();
    if (h.fl <= 0 && Math.random() < 0.002) { h.fl = 16; h.fx = rand(150, W - 150); }
    if (h.fl > 0) { h.fl--; ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = `rgba(255,240,190,${h.fl / 16 * 0.1})`; ctx.fillRect(0, 0, W, H); ctx.fillStyle = `rgba(255,245,200,${h.fl / 16 * 0.14})`; ctx.fillRect(h.fx - 35, 0, 70, H); ctx.fillStyle = `rgba(255,255,255,${h.fl / 16 * 0.25})`; ctx.fillRect(h.fx - 9, 0, 18, H); ctx.restore(); }
    ctx.globalAlpha = 1;
  }
  function heavenSync() {
    heavenFade = level >= 61 ? 1 : 0; if (heavenFade && !heaven) buildHeaven();
    document.body.classList.toggle('heaven', level >= 61); if (level >= 61) document.body.classList.remove('hell');
  }

  // ---------- ANGEL ENEMIES (AI reuses the demon behaviours, new looks and colors) ----------
  const AT = {
    cherub: { beh: 'dscout', hp: 2, r: 17, col: '#9fe8ff', pts: 300 },
    valkyrie: { beh: 'blood', hp: 5, r: 23, col: '#ffd86a', pts: 460 },
    mage: { beh: 'shadow', hp: 4, r: 21, col: '#c9b0ff', pts: 520 },
    guardian: { beh: 'brute', hp: 16, r: 34, col: '#dfe9ff', pts: 1000, tough: 1 },
    archer: { beh: 'hunter', hp: 4, r: 19, col: '#7fd0ff', pts: 560 },
    archangel: { beh: 'ancient', hp: 34, r: 38, col: '#fff2b0', pts: 2400, tough: 1 }
  };
  function makeAngel(k, x, y) {
    const d = AT[k], e = makeDemon(d.beh, x, y);
    e.k = k; e.beh = d.beh; e.col = d.col; e.pts = d.pts; e.r = d.r; e.tough = !!d.tough;
    e.hp = Math.max(1, Math.round(d.hp * (1.5 + Math.max(0, level - 61) * 0.05) * dmul));
    e.sp = DT[d.beh].sp * (1 + Math.max(0, level - 61) * 0.02) * (1 + (dmul - 1) * 0.6);
    return e;
  }
  function spawnAngel() {
    if (Math.random() > 0.55) return;
    const pool = ['cherub', 'cherub', 'valkyrie'];
    if (level >= 62) pool.push('mage', 'mage');
    if (level >= 63) pool.push('archer', 'archer', 'valkyrie');
    let k = pool[Math.floor(Math.random() * pool.length)];
    const ng = enemies.filter(e => e.k === 'guardian').length, na = enemies.filter(e => e.k === 'archangel').length;
    if (level >= 63 && ng < 2 && Math.random() < 0.14) k = 'guardian';
    if (level >= 64 && na < 1 && Math.random() < 0.05) k = 'archangel';
    makeAngel(k, rand(60, W - 60), k === 'archangel' ? -40 : -30);
  }
  function updateAngel(e, dt) {
    const p0 = parts.length, b0 = ebul.length, r0 = rings.length, real = e.k;
    e.k = e.beh; updateDemon(e, dt); e.k = real;
    for (let i = b0; i < ebul.length; i++) ebul[i].col = e.col;
    for (let i = p0; i < parts.length; i++) parts[i].col = '#ffe9a0';
    for (let i = r0; i < rings.length; i++) rings[i].col = e.col;
  }
  function angelBurst(e) {
    boom(e.x, e.y, '#fff2b0', 14);
    if (e.tough) {
      boom(e.x, e.y, '#9fe8ff', 30); shake = Math.max(shake, 10);
      for (let i = 0; i < 3; i++) drop(e.x + rand(-20, 20), e.y + rand(-10, 10), 'coin');
      if (e.k === 'archangel') { for (let i = 0; i < 3; i++) drop(e.x + rand(-20, 20), e.y, 'crystal'); if (Math.random() < 0.5) drop(e.x, e.y, 'life'); }
    }
  }
  const ANGEL_DRAW = {
    cherub(e, c) {
      fe(4, 26, -1.3, 0.15, WH, c, 1.4, Math.sin(e.ph * 5) * 0.28);
      ctx.fillStyle = '#eaf2ff'; ctx.strokeStyle = GOLD; ctx.beginPath(); ctx.ellipse(0, 2, 8, 12, 0, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff3d8'; ctx.beginPath(); ctx.arc(0, 11, 7, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = GOLD; poly([[-6, 7], [0, 3], [6, 7]]); ctx.fill(); eye(-2.8, 11, 1.5, 1.8, '#3d7bff'); eye(2.8, 11, 1.5, 1.8, '#3d7bff'); halo(0, 3, 9, 3, 2);
    },
    valkyrie(e, c) {
      const rage = e.st >= 1; if (rage) ctx.scale(1.1, 1.1);
      fe(5, 32, -1.1, 0.6, WH, GOLD, 1.5, Math.sin(e.ph * 3) * 0.08);
      ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 36); ctx.stroke(); ctx.fillStyle = rage ? '#ffffff' : CY; poly([[-5, 30], [0, 42], [5, 30]]); ctx.fill();
      ctx.lineWidth = 2.5; ctx.fillStyle = WH; poly([[-10, -10], [10, -10], [13, 6], [0, 17], [-13, 6]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = GOLD; [-1, 1].forEach(m => { ctx.beginPath(); ctx.arc(m * 13, -8, 5, 0, 6.283); ctx.fill(); });
      ctx.fillStyle = '#e8f0ff'; ctx.beginPath(); ctx.arc(0, 9, 8, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = GOLD; poly([[-3, 2], [0, -8], [3, 2]]); ctx.fill(); eye(-3, 10, 2, 1.2, rage ? '#fff' : '#3d7bff'); eye(3, 10, 2, 1.2, rage ? '#fff' : '#3d7bff');
    },
    mage(e, c) {
      const t = e.ph * 3;
      ctx.fillStyle = '#e8e0ff'; ctx.beginPath(); ctx.moveTo(-13, 6);
      for (let i = 0; i <= 6; i++) ctx.lineTo(-13 + i * 4.3 + Math.sin(t + i) * 2, -28 - (i % 2) * 10 + Math.sin(t * 1.3 + i) * 4);
      ctx.lineTo(13, 6); ctx.quadraticCurveTo(0, 24, -13, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, 0); ctx.moveTo(-5, -10); ctx.lineTo(5, -10); ctx.stroke();
      ctx.fillStyle = '#4a3a8a'; ctx.beginPath(); ctx.ellipse(0, 6, 8.5, 10, 0, 0, 6.283); ctx.fill(); eye(-3.4, 6, 2, 3, '#ffe9a0'); eye(3.4, 6, 2, 3, '#ffe9a0');
      for (let i = 0; i < 3; i++) { const a = t * 0.8 + i * 2.0944, x = Math.cos(a) * 26, y = Math.sin(a) * 18; ctx.fillStyle = i % 2 ? CY : '#ffffff'; ctx.strokeStyle = GOLD; ctx.lineWidth = 1.2; poly([[x, y - 7], [x + 4.5, y], [x, y + 7], [x - 4.5, y]]); ctx.fill(); ctx.stroke(); }
    },
    guardian(e, c) {
      const s = (e.stomp || 0) / 24; ctx.scale(1 + s * 0.14, 1 - s * 0.1);
      fe(4, 30, -1.2, 0.2, WH, GOLD, 1.5);
      ctx.fillStyle = '#dfe9ff'; ctx.strokeStyle = GOLD; ctx.lineWidth = 3; poly([[-30, -12], [-18, -24], [18, -24], [30, -12], [32, 6], [18, 22], [-18, 22], [-32, 6]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = GOLD; [-1, 1].forEach(m => { poly([[m * 28, -14], [m * 38, -32], [m * 33, -10]]); ctx.fill(); });
      ctx.fillStyle = WH; ctx.beginPath(); ctx.arc(0, 4, 14, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.fillStyle = GOLD; poly([[-4, -6], [0, -22], [4, -6]]); ctx.fill(); eye(-5, 4, 3, 1.6, '#3d7bff'); eye(5, 4, 3, 1.6, '#3d7bff');
      ctx.fillStyle = '#f8fbff'; ctx.beginPath(); ctx.arc(0, 22 + s * 6, 20, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#3d7bff'; poly([[0, 10], [7, 22], [0, 36], [-7, 22]]); ctx.fill(); ctx.stroke(); ctx.strokeStyle = PALE; ctx.beginPath(); ctx.moveTo(-12, 22); ctx.lineTo(12, 22); ctx.stroke();
    },
    archer(e, c) {
      ctx.rotate(e.rot || 0);
      ctx.save(); ctx.rotate(Math.PI); fe(3, 26, -0.5, 0.5, WH, GOLD, 1.4, Math.sin(e.ph * 5) * 0.12); ctx.restore();
      ctx.fillStyle = WH; ctx.strokeStyle = GOLD; poly([[16, 0], [4, -7], [-16, -4], [-16, 4], [4, 7]]); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(18, 0, 15, -1.2, 1.2); ctx.stroke(); ctx.lineWidth = 1; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.moveTo(18 + Math.cos(-1.2) * 15, Math.sin(-1.2) * 15); ctx.lineTo(8, 0); ctx.lineTo(18 + Math.cos(1.2) * 15, Math.sin(1.2) * 15); ctx.stroke();
      ctx.fillStyle = '#fff3d8'; ctx.beginPath(); ctx.arc(6, 0, 5, 0, 6.283); ctx.fill(); eye(8, 0, 2, 1.4, '#3d7bff'); ctx.fillStyle = CY; poly([[-16, -3], [-30, 0], [-16, 3]]); ctx.fill();
    },
    archangel(e, c) {
      const t = e.ph;
      fe(6, 54, -1.4, 0.55, WH, GOLD, 1.8, Math.sin(t * 2) * 0.06);
      ctx.save(); ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5; ctx.setLineDash([6, 8]); ctx.lineDashOffset = -tk; ctx.beginPath(); ctx.arc(0, 0, 50, 0, 6.283); ctx.stroke(); ctx.restore();
      for (let i = 0; i < 3; i++) { const a = -t * 1.5 + i * 2.0944, x = Math.cos(a) * 50, y = Math.sin(a) * 50; ctx.fillStyle = '#ffffff'; disc(x, y, 5); ctx.fillStyle = CY; disc(x, y, 2.5); }
      ctx.fillStyle = '#eef3ff'; ctx.strokeStyle = GOLD; ctx.lineWidth = 3; poly([[-16, -18], [16, -18], [22, 8], [0, 24], [-22, 8]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#3d7bff'; poly([[0, -12], [6, 0], [0, 12], [-6, 0]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff6e0'; ctx.beginPath(); ctx.ellipse(0, 12, 13, 15, 0, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = GOLD; for (let i = -2; i <= 2; i++) { poly([[i * 5 - 3, 0], [i * 6, -14 + Math.abs(i) * 3], [i * 5 + 3, 0]]); ctx.fill(); }
      eye(-5, 12, 3, 2, '#3d7bff'); eye(5, 12, 3, 2, '#3d7bff'); halo(0, -2, 20, 6, 3);
    }
  };
  function drawAngel(e) {
    const al = e.a === undefined ? 1 : e.a;
    ctx.save(); ctx.translate(e.x, e.y); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.16 * al; ctx.fillStyle = e.col; disc(0, 0, e.r * 2);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = Math.max(0.12, al);
    glow(e.col, 14); ctx.lineWidth = 2.5; ctx.strokeStyle = e.flash > 0 ? '#ffffff' : e.col;
    ANGEL_DRAW[e.k](e, e.flash > 0 ? '#ffffff' : e.col); ctx.restore();
  }

  // ---------- ANGEL BOSSES: 65 SERAPHIEL, 70 ARCHON, 75 ORACLE, 80 ASTRAEL ----------
  const AB = {
    seraphiel: { name: 'SERAPHIEL', r: 54, col: '#ffd34d', hp: 3600 },
    archon: { name: 'GUARDIAN ARCHON', r: 66, col: '#9fe8ff', hp: 4600 },
    oracle: { name: 'THE ORACLE', r: 58, col: '#c9b0ff', hp: 5800 },
    astrael: { name: 'ASTRAEL', r: 80, col: '#fff2b0', hp: 7500 }
  };
  function spawnAngelBoss() {
    const order = ['seraphiel', 'archon', 'oracle', 'astrael'], idx = Math.max(0, Math.round((level - 65) / 5)) % 4, kind = order[idx], B = AB[kind];
    boss = { big: true, angel: true, kind, name: B.name + (idx === 3 ? ' - LORD OF LIGHT' : ' - CELESTIAL LORD'), x: W / 2, y: -150, ph: 0, n: 0, t: 90, r: B.r, col: B.col, flash: 0,
      ang: 0, spin: 0, stream: 0, sc: 0, st: 'walk', dv: 260, tt: 0, tx: 0, rings: 0, rt: 0, ps: 'vis', beam: null, hz: null, al: 0, intro: 160, i0: 160, phase: 1, newP: false, mt: 0, doom: 0, dcool: 120 };
    boss.max = boss.hp = Math.round((B.hp + Math.max(0, level - 80) * 150) * dmul);
    enemies.length = 0; ebul.length = 0; kills = 0; shake = 20; banner = { t: 170, s: 'WARNING: ' + B.name };
  }
  function angelDeath() {
    for (let i = 0; i < 9; i++) boom(boss.x + rand(-boss.r, boss.r), boss.y + rand(-boss.r, boss.r), i % 2 ? '#ffffff' : GOLD, 30);
    flash = 0; shake = 35; if (heaven) heaven.fl = 16;
    for (const e of enemies) killEnemy(e);
    if (level === 80) toast = { t: 240, s: 'THE CELESTIAL REALM IS SAVED' };
  }
  function aIntro(b, dt) {
    if (b.intro <= 0) return false;
    b.intro -= dt; b.al = Math.min(1, (1 - b.intro / b.i0) * 1.15); b.y += (140 - b.y) * 0.03 * dt; b.x += (W / 2 - b.x) * 0.05 * dt;
    if (tk % 4 === 0) boom(b.x + rand(-60, 60), b.y + rand(-40, 40), GOLD, 6);
    if (b.intro <= 0) b.al = 1;
    return true;
  }
  function aPhase(b) {
    const r = b.hp / b.max, p = r > 0.66 ? 1 : r > 0.33 ? 2 : 3;
    if (p !== b.phase) { b.phase = p; b.newP = true; b.n = 0; b.t = 70; b.stream = 0; b.rings = 0; b.hz = null; ebul.length = 0; shake = 22; boom(b.x, b.y, '#ffffff', 55); toast = { t: 110, s: p === 3 ? 'FINAL ASCENSION' : 'ASCENSION ' + p }; }
    return p;
  }
  function addBeam(b, a0, a1, tele, dur, ox = 0) { (b.hz = b.hz || []).push({ st: 'tele', t: tele, d: dur, a0, a1, a: a0, ox }); }
  function updBeams(b, dt) {
    if (!b.hz) return;
    for (const m of b.hz) {
      m.t -= dt;
      if (m.st === 'tele') { if (m.t <= 0) { m.st = 'fire'; m.t = m.d; } continue; }
      m.a = m.a0 + (m.a1 - m.a0) * (1 - m.t / m.d);
      const dx = P.x - (b.x + m.ox), dy = P.y - (b.y + 30), sn = Math.sin(m.a), cs = Math.cos(m.a);
      if (dx * sn + dy * cs > 0 && Math.abs(dx * cs - dy * sn) < 14 + P.r) hurt();
    }
    b.hz = b.hz.filter(m => !(m.st === 'fire' && m.t <= 0)); if (!b.hz.length) b.hz = null;
  }
  function drawBeams(b) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const m of b.hz) {
      const a = m.st === 'tele' ? m.a0 : m.a, ox = b.x + m.ox, oy = b.y + 30, ex = ox + Math.sin(a) * 1500, ey = oy + Math.cos(a) * 1500;
      if (m.st === 'tele') { ctx.strokeStyle = `rgba(255,235,150,${0.3 + 0.25 * Math.sin(tk * 0.6)})`; ctx.lineWidth = 3; ctx.setLineDash([14, 10]); ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]); }
      else [[46, 'rgba(90,160,255,0.28)'], [22, 'rgba(255,225,130,0.7)'], [8, '#ffffff']].forEach(([w, c]) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke(); });
    }
    ctx.restore();
  }
  function aIntroFx(b) {
    const k = clamp(1 - b.intro / b.i0, 0, 1), R = b.r * (1.2 + 1.2 * Math.sin(k * 3.14159));
    ctx.save(); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R); g.addColorStop(0, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,220,120,0)'); ctx.fillStyle = g; disc(0, 0, R);
    ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = GOLD; ctx.lineWidth = 4; ctx.globalAlpha = 1 - k * 0.6; ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.stroke();
    ctx.setLineDash([10, 12]); ctx.lineDashOffset = -tk * 2; ctx.beginPath(); ctx.arc(0, 0, R * 1.3, 0, 6.283); ctx.stroke(); ctx.restore();
  }
  const angelDraw = fn => (b, col, pulse) => {
    ctx.save(); const k = b.intro > 0 ? 0.35 + 0.65 * clamp(1 - b.intro / b.i0, 0, 1) : 1;
    if (b.flash > 0) ctx.translate(rand(-4, 4), rand(-3, 3));
    if (b.intro > 0) aIntroFx(b);
    ctx.globalAlpha = b.al; ctx.scale(k, k); ctx.lineJoin = 'round'; fn(b, col, pulse, b.flash > 0); ctx.restore();
  };

  Object.assign(BOSS_AI, {
    // SERAPHIEL: six-winged seraph. Feather fans, HOLY NOVA rings, LIGHT SPEARS, summons cherubs, ends with HEAVEN'S GATE spiral.
    seraphiel(b, dt, enr, rate, sp) {
      if (aIntro(b, dt)) return;
      const p = aPhase(b); sp = Math.min(sp, 4.6);
      b.x = W / 2 + Math.sin(b.ph * 0.9) * W * 0.3; b.y += (130 + Math.sin(b.ph * 2) * 14 - b.y) * 0.05 * dt;
      if (b.newP && p === 2) { b.newP = false; for (let i = 0; i < 3; i++) makeAngel('cherub', b.x + (i - 1) * 90, b.y + 60); }
      if (b.newP && p === 3) { b.newP = false; b.stream = 260; b.sc = 0; toast = { t: 90, s: "HEAVEN'S GATE" }; }
      if (b.rings > 0) { b.rt -= dt; if (b.rt <= 0) { b.rt = 24; b.rings--; for (let i = 0; i < 18; i++) shot(b.x, b.y, b.rings * 0.17 + i * 0.349, 2.5, 7, GOLD); } }
      stream(b, dt, 5, () => { b.ang += 0.2; for (let k = 0; k < 3; k++) shot(b.x, b.y, b.ang + k * 2.0944, 2.7, 7, k % 2 ? CY : GOLD); });
      if (b.stream > 0 || b.rings > 0) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % (p === 1 ? 2 : 3);
      if (n === 0) { for (let i = -3; i <= 3; i++) shotAt(b.x, b.y + 40, sp + 0.6, i * 0.14, 6, '#ffffff'); b.t = 50; }
      else if (n === 1) { b.rings = 3; b.rt = 0; b.t = 70; toast = { t: 60, s: 'HOLY NOVA' }; }
      else { for (let i = 0; i < 5; i++) shot(clamp(P.x + (i - 2) * 90, 40, W - 40), -10, 1.5708, 5.2, 7, '#ffffff'); toast = { t: 60, s: 'LIGHT SPEARS' }; if (enemies.length < 3) { makeAngel('cherub', b.x - 80, b.y + 50); makeAngel('cherub', b.x + 80, b.y + 50); } b.t = 75; }
    },
    // ARCHON: armored guardian. SHIELD WALL, SWORD WAVES, JUDGMENT STRIKE dive, HOLY BEAM, rain of light.
    archon(b, dt, enr, rate, sp) {
      if (aIntro(b, dt)) return;
      const p = aPhase(b); sp = Math.min(sp, 4.6); updBeams(b, dt);
      if (b.st === 'tele') { b.tt -= dt; b.x += (b.tx - b.x) * 0.12 * dt; b.flash = 2; if (b.tt <= 0) b.st = 'dive'; return; }
      if (b.st === 'dive') { b.y += 16 * dt; if (b.y >= H - 120) { b.st = 'back'; shake = 22; for (let i = 0; i < 16; i++) shot(b.x, b.y, i * 0.3927, 2.8, 8, GOLD); boom(b.x, b.y + 40, '#ffffff', 30); } return; }
      if (b.st === 'back') { b.y -= 7 * dt; if (b.y <= 135) { b.y = 135; b.st = 'walk'; b.dv = p === 3 ? 160 : 260; } return; }
      b.x = W / 2 + Math.sin(b.ph * 0.5) * W * 0.26; b.y += (135 - b.y) * 0.04 * dt;
      if (b.y < 110) return;
      if (p === 3) { b.mt -= dt; if (b.mt <= 0) { b.mt = 14; shot(rand(30, W - 30), -10, 1.5708, rand(3, 4.6), 7, '#ffffff'); } }
      if (b.newP && p === 2) { b.newP = false; makeAngel('valkyrie', b.x - 110, b.y + 60); makeAngel('valkyrie', b.x + 110, b.y + 60); }
      if (b.hz) return;
      if (p >= 2) { b.dv -= dt * rate; if (b.dv <= 0) { b.st = 'tele'; b.tt = 50; b.tx = P.x; toast = { t: 70, s: 'JUDGMENT STRIKE' }; return; } }
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 3;
      if (n === 0) { const gap = rand(160, W - 160), gw = p === 3 ? 150 : 190; for (let x = 24; x < W; x += 38) if (Math.abs(x - gap) > gw / 2) shot(x, -10, 1.5708, 2.5, 8, GOLD); b.t = 85; toast = { t: 60, s: 'SHIELD WALL' }; }
      else if (n === 1) { const dir = Math.random() < 0.5 ? 1 : -1, gap = rand(180, H - 180); for (let y = 60; y < H - 60; y += 42) if (Math.abs(y - gap) > 80) shot(dir > 0 ? -10 : W + 10, y, dir > 0 ? 0 : Math.PI, 2.6, 8, CY); b.t = 95; toast = { t: 60, s: 'SWORD WAVE' }; }
      else if (p >= 2) { const d = Math.random() < 0.5 ? 1 : -1; addBeam(b, -0.8 * d, 0.8 * d, 50, 75); b.t = 40; toast = { t: 70, s: 'HOLY BEAM' }; }
      else { for (let i = -3; i <= 3; i++) shotAt(b.x, b.y + 40, sp + 0.6, i * 0.16, 8, '#ffffff'); b.t = 60; }
    },
    // ORACLE: all-seeing eye. Blinks, PRISM BEAMS, STAR SHOWER homing stars, calls mages.
    oracle(b, dt, enr, rate, sp) {
      if (aIntro(b, dt)) return;
      const p = aPhase(b); sp = Math.min(sp, 4.6); updBeams(b, dt);
      if (b.ps === 'out') { b.al = Math.max(0, b.al - 0.07 * dt); if (b.al <= 0) { b.x = rand(200, W - 200); b.y = rand(110, 190); b.ps = 'in'; } return; }
      if (b.ps === 'in') {
        b.al = Math.min(1, b.al + 0.07 * dt);
        if (b.al >= 1) { b.ps = 'vis'; addBeam(b, -0.9, 0.2, 55, 80, -40); addBeam(b, 0.9, -0.2, 55, 80, 40); toast = { t: 60, s: 'PRISM BEAMS' }; if (p >= 2 && enemies.length < 3) { makeAngel('mage', b.x - 120, b.y + 40); makeAngel('mage', b.x + 120, b.y + 40); } }
        return;
      }
      b.x += (W / 2 + Math.sin(b.ph * 0.8) * W * 0.22 - b.x) * 0.03 * dt; b.y += (140 - b.y) * 0.04 * dt;
      if (b.hz) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 4;
      if (n === 0) { for (const o of (p === 3 ? [-0.7, -0.35, 0, 0.35, 0.7] : [-0.4, 0, 0.4])) shotAt(b.x, b.y + 30, 2.1, o, 9, CY, { home: 130 }); b.t = 70; toast = { t: 60, s: 'STAR SHOWER' }; }
      else if (n === 1) { const d = Math.random() < 0.5 ? 1 : -1; addBeam(b, -0.8 * d, 0.8 * d, 50, 75); if (p === 3) { addBeam(b, -0.5 * d, 1.1 * d, 50, 75, -80); addBeam(b, -1.1 * d, 0.5 * d, 50, 75, 80); } b.t = 40; toast = { t: 70, s: 'GAZE OF LIGHT' }; }
      else if (n === 2) { for (let i = 0; i < 14; i++) shot(b.x, b.y, i * 0.4488, 2.3, 6, '#c9b0ff'); for (let i = -2; i <= 2; i++) shotAt(b.x, b.y + 30, sp + 0.6, i * 0.2, 7, '#ffffff'); b.t = 65; }
      else { if (p >= 2) { b.ps = 'out'; toast = { t: 60, s: 'DIVINE BLINK' }; } b.t = 50; }
    },
    // ASTRAEL: lord of light. Spiral storms, HALO BURST, RADIANT WALLS, JUDGMENT BEAMS, summons an Archangel, DIVINE JUDGMENT below 20% HP.
    astrael(b, dt, enr, rate, sp) {
      if (aIntro(b, dt)) return;
      const p = aPhase(b), r = b.hp / b.max; sp = Math.min(sp, 4.6); updBeams(b, dt);
      b.x += (W / 2 + Math.sin(b.ph * 0.6) * W * 0.24 - b.x) * 0.03 * dt; b.y += (140 + Math.sin(b.ph * 1.5) * 12 - b.y) * 0.04 * dt;
      if (b.newP && p === 2) { b.newP = false; makeAngel('archangel', W / 2, -30); makeAngel('valkyrie', b.x - 150, b.y + 40); makeAngel('valkyrie', b.x + 150, b.y + 40); }
      if (r < 0.2) {
        if (b.doom > 0) {
          b.doom -= dt; b.flash = 2; shake = Math.max(shake, 5); b.x += (W / 2 - b.x) * 0.08 * dt;
          if (b.doom <= 0) {
            for (let k = 0; k < 3; k++) for (let i = 0; i < 28; i++) shot(b.x, b.y, i * 0.2244 + k * 0.07, 2 + k * 0.5, 8, k % 2 ? CY : GOLD);
            addBeam(b, -1, 1, 25, 90, -60); addBeam(b, 1, -1, 25, 90, 60); addBeam(b, -0.5, 0.5, 25, 90, 0);
            boom(b.x, b.y, '#ffffff', 60); shake = 26; b.dcool = 360;
          }
          return;
        }
        b.dcool -= dt; if (b.dcool <= 0 && !b.hz) { b.doom = 120; b.dcool = 99999; toast = { t: 120, s: 'DIVINE JUDGMENT' }; return; }
      }
      if (b.rings > 0) { b.rt -= dt; if (b.rt <= 0) { b.rt = 22; b.rings--; for (let i = 0; i < 22; i++) shot(b.x, b.y, b.rings * 0.14 + i * 0.2856, 2.5, 7, b.rings % 2 ? CY : GOLD); } }
      stream(b, dt, p === 3 ? 4 : 6, () => { b.ang += p === 3 ? 0.26 : 0.2; const n = p === 3 ? 4 : 2; for (let k = 0; k < n; k++) shot(b.x, b.y + 10, b.ang + k * 6.283 / n, 2.6, 7, k % 2 ? CY : GOLD); });
      if (b.stream > 0 && p < 3) return;
      if (p === 3 && b.stream <= 0 && Math.random() < 0.01) { b.stream = 220; b.sc = 0; }
      if (b.hz || b.rings > 0) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 5;
      if (n === 0) { for (const o of [-0.25, 0, 0.25]) shotAt(b.x, b.y + 50, sp + 1, o, 11, GOLD); b.t = 50; }
      else if (n === 1) { b.rings = 3; b.rt = 0; b.t = 80; toast = { t: 60, s: 'HALO BURST' }; }
      else if (n === 2) { if (p >= 2) { addBeam(b, -0.7, 0.2, 55, 80, -70); addBeam(b, 0.7, -0.2, 55, 80, 70); toast = { t: 70, s: 'JUDGMENT BEAMS' }; b.t = 100; } else { b.stream = 160; b.sc = 0; b.t = 90; } }
      else if (n === 3) { const dir = Math.random() < 0.5 ? 1 : -1, gap = rand(180, H - 180); for (let y = 60; y < H - 60; y += 42) if (Math.abs(y - gap) > 80) shot(dir > 0 ? -10 : W + 10, y, dir > 0 ? 0 : Math.PI, 2.6, 8, '#ffffff'); b.t = 95; toast = { t: 60, s: 'RADIANT WALL' }; }
      else { if (p >= 2 && enemies.length < 3) { makeAngel('mage', b.x - 140, b.y + 50); makeAngel('mage', b.x + 140, b.y + 50); } else { b.stream = 150; b.sc = 0; } b.t = 90; }
    }
  });

  Object.assign(BOSS_DRAW, {
    seraphiel: angelDraw((b, col, pulse, hit) => { // six golden wings, halo, calm mask
      const R = b.r, fl = Math.sin(b.ph * 6) * 0.08;
      ctx.save(); ctx.translate(0, -0.1 * R); fe(7, R * 2.1, -1.25, 0.15, hit ? '#fff' : WH, GOLD, 2, fl); ctx.restore();
      ctx.save(); ctx.translate(0, 0.1 * R); fe(6, R * 1.6, -0.5, 0.9, hit ? '#fff' : '#dfe9ff', col, 2, -fl); ctx.restore();
      ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.fillStyle = hit ? '#ffffff' : '#eaf2ff'; poly([[-0.4, -0.5], [0.4, -0.5], [0.5, 0.3], [0, 0.85], [-0.5, 0.3]].map(([x, y]) => [x * R, y * R])); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.translate(0, 0.0); core(col, pulse, R * 0.22, b); ctx.restore();
      ctx.fillStyle = '#fff6e0'; ctx.beginPath(); ctx.ellipse(0, 0.55 * R, 0.32 * R, 0.36 * R, 0, 0, 6.283); ctx.fill(); ctx.stroke();
      eye(-0.12 * R, 0.55 * R, 0.07 * R, 0.04 * R, '#3d7bff'); eye(0.12 * R, 0.55 * R, 0.07 * R, 0.04 * R, '#3d7bff'); halo(0, 0.0, 0.6 * R, 0.2 * R, 4);
    }),
    archon: angelDraw((b, col, pulse, hit) => { // armored knight, tower shield, great sword
      const R = b.r, up = b.st === 'tele' ? -0.3 : b.st === 'dive' ? 0.2 : 0;
      ctx.save(); ctx.translate(0, -0.2 * R); fe(6, R * 1.9, -1.3, 0.3, hit ? '#fff' : WH, GOLD, 2, Math.sin(b.ph * 4) * 0.06); ctx.restore();
      ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.fillStyle = hit ? '#ffffff' : '#dfe9ff'; poly([[-1.15, -0.55], [-0.7, -0.95], [0.7, -0.95], [1.15, -0.55], [1.05, 0.3], [0.55, 0.8], [-0.55, 0.8], [-1.05, 0.3]].map(([x, y]) => [x * R, y * R])); ctx.fill(); ctx.stroke();
      ctx.fillStyle = GOLD; [-1, 1].forEach(m => { poly([[m * R * 0.95, -R * 0.6], [m * R * 1.25, -R * 1.25], [m * R * 0.75, -R * 0.85]]); ctx.fill(); });
      ctx.strokeStyle = GOLD; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-1.35 * R, (-0.6 + up) * R); ctx.lineTo(-1.35 * R, (1.0 + up) * R); ctx.stroke(); ctx.fillStyle = '#ffffff'; poly([[-1.35 * R - 6, (1.0 + up) * R], [-1.35 * R, (1.4 + up) * R], [-1.35 * R + 6, (1.0 + up) * R]]); ctx.fill();
      ctx.fillStyle = hit ? '#fff' : '#f8fbff'; ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(1.1 * R, (0.4 + up) * R, 0.5 * R, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#3d7bff'; poly([[1.1 * R, (0.0 + up) * R], [1.35 * R, (0.4 + up) * R], [1.1 * R, (0.8 + up) * R], [0.85 * R, (0.4 + up) * R]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = hit ? '#fff' : '#eef3ff'; ctx.beginPath(); ctx.arc(0, 0.25 * R, 0.4 * R, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.fillStyle = GOLD; poly([[-0.1 * R, 0.0], [0, -0.55 * R], [0.1 * R, 0.0]]); ctx.fill();
      eye(-0.15 * R, 0.3 * R, 0.09 * R, 0.045 * R, '#3d7bff'); eye(0.15 * R, 0.3 * R, 0.09 * R, 0.045 * R, '#3d7bff'); halo(0, -0.15 * R, 0.5 * R, 0.14 * R, 4); core(col, pulse, R * 0.16, b);
    }),
    oracle: angelDraw((b, col, pulse, hit) => { // giant eye with orbiting rings and prisms
      const R = b.r;
      ctx.save(); ctx.translate(0, 0); fe(5, R * 1.7, -1.1, 0.4, hit ? '#fff' : WH, col, 2, Math.sin(b.ph * 3) * 0.06); ctx.restore();
      ctx.save(); ctx.strokeStyle = GOLD; ctx.lineWidth = 2.5; ctx.setLineDash([12, 8]);
      [0, 1].forEach(i => { ctx.lineDashOffset = (i ? 1 : -1) * tk; ctx.beginPath(); ctx.ellipse(0, 0, R * (1.5 + i * 0.4), R * (0.5 + i * 0.15), b.ph * (i ? -1 : 1), 0, 6.283); ctx.stroke(); }); ctx.restore();
      ctx.fillStyle = hit ? '#fff' : '#f4f8ff'; ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.fill(); ctx.stroke();
      const gx = clamp((P.x - b.x) * 0.05, -0.25 * R, 0.25 * R), gy = clamp((P.y - b.y) * 0.04, -0.15 * R, 0.25 * R);
      const ig = ctx.createRadialGradient(gx, gy, 2, gx, gy, R * 0.6); ig.addColorStop(0, '#ffffff'); ig.addColorStop(0.4, '#6aa8ff'); ig.addColorStop(1, '#1d3a9a'); ctx.fillStyle = ig; ctx.beginPath(); ctx.arc(gx, gy, R * 0.6, 0, 6.283); ctx.fill(); ctx.strokeStyle = GOLD; ctx.stroke();
      ctx.fillStyle = '#05102a'; poly([[0, -0.3], [0.08, -0.08], [0.3, 0], [0.08, 0.08], [0, 0.3], [-0.08, 0.08], [-0.3, 0], [-0.08, -0.08]].map(([x, y]) => [gx + x * R * (1 + (b.t < 25 ? 0.4 : 0)), gy + y * R])); ctx.fill();
      for (let i = 0; i < 4; i++) { const a = -b.ph * 2 + i * 1.5708, x = Math.cos(a) * R * 1.2, y = Math.sin(a) * R * 1.2; ctx.fillStyle = i % 2 ? CY : '#ffffff'; ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5; poly([[x, y - 11], [x + 7, y], [x, y + 11], [x - 7, y]]); ctx.fill(); ctx.stroke(); }
      halo(0, -1.2 * R, 0.5 * R, 0.14 * R, 4);
    }),
    astrael: angelDraw((b, col, pulse, hit) => { // radiant archangel with eight wings and double halo
      const R = b.r, open = b.doom > 0 || b.t < 25 ? 1 : 0, fl = Math.sin(b.ph * 5) * 0.05;
      ctx.save(); ctx.strokeStyle = GOLD; ctx.globalAlpha = b.al * 0.5; ctx.lineWidth = 2; ctx.setLineDash([14, 12]); ctx.lineDashOffset = -tk * 1.5; ctx.beginPath(); ctx.arc(0, 0.1 * R, 1.9 * R, 0, 6.283); ctx.stroke(); ctx.lineDashOffset = tk; ctx.beginPath(); ctx.arc(0, 0.1 * R, 2.3 * R, 0, 6.283); ctx.stroke(); ctx.restore();
      ctx.save(); ctx.translate(0, -0.3 * R); fe(8, R * 2.8, -1.45, 0.2, hit ? '#fff' : WH, GOLD, 2.2, fl); ctx.restore();
      ctx.save(); ctx.translate(0, 0.1 * R); fe(6, R * 2.0, -0.3, 1.0, hit ? '#fff' : '#cfe0ff', col, 2.2, -fl); ctx.restore();
      ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.fillStyle = hit ? '#ffffff' : '#eef3ff'; poly([[-1.0, -0.2], [-0.6, -0.7], [0.6, -0.7], [1.0, -0.2], [0.8, 0.9], [-0.8, 0.9]].map(([x, y]) => [x * R, y * R])); ctx.fill(); ctx.stroke();
      ctx.fillStyle = GOLD; [-1, 1].forEach(m => { poly([[m * R * 0.9, -R * 0.25], [m * R * 1.4, -R * 0.85], [m * R * 0.8, -R * 0.55]]); ctx.fill(); });
      ctx.fillStyle = '#3d7bff'; poly([[0, -0.1 * R], [0.2 * R, 0.25 * R], [0, 0.6 * R], [-0.2 * R, 0.25 * R]]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = hit ? '#fff' : '#fff6e0'; ctx.beginPath(); ctx.ellipse(0, -0.45 * R, 0.5 * R, 0.55 * R, 0, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = GOLD; for (let i = -3; i <= 3; i++) { const h = rand(0.25, 0.42) * R * (1 - Math.abs(i) * 0.12); poly([[i * 0.15 * R - 7, -0.95 * R], [i * 0.15 * R, -0.95 * R - h], [i * 0.15 * R + 7, -0.95 * R]]); ctx.fill(); }
      eye(-0.2 * R, -0.4 * R, 0.12 * R, 0.05 * R, '#3d7bff'); eye(0.2 * R, -0.4 * R, 0.12 * R, 0.05 * R, '#3d7bff');
      if (open) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(0, 0.25 * R); core('#ffffff', pulse, R * 0.3, b); ctx.restore(); }
      halo(0, -1.15 * R, 0.6 * R, 0.16 * R, 5); halo(0, -1.15 * R, 0.8 * R, 0.22 * R, 2.5);
    })
  });

  // ---------- GOLDEN PORTAL (after level 60) ----------
  function startPortal2() {
    if (!heaven) buildHeaven();
    st = 'portal2'; portal2 = { t: 0, x: W / 2, y: 230 };
    bullets.length = 0; ebul.length = 0; enemies.length = 0; pScale = 1;
    save.bestLevel = Math.max(save.bestLevel, 61); store();
  }
  function updatePortal2(dt) {
    const o = portal2; o.t += dt; const t = o.t;
    if (t < 140) { P.x += (W / 2 - P.x) * 0.06 * dt; P.y += (H - 130 - P.y) * 0.06 * dt; shake = Math.max(shake, 2 + t / 60); }
    else if (t < 240) { const k = (t - 140) / 100; P.x += (o.x - P.x) * 0.08 * dt; P.y += (o.y - P.y) * (0.03 + k * 0.12) * dt; pScale = Math.max(0.12, 1 - k * 0.9); shake = Math.max(shake, 4); }
    else { P.x = o.x; P.y = o.y; pScale = 0.01; }
    P.bank *= 0.9; shake = Math.max(0, shake - dt * 0.8);
    heavenFade = clamp((t - 225) / 60, 0, 1);
    if (t >= 250) { document.body.classList.remove('hell'); document.body.classList.add('heaven'); }
    if (tk % 2 === 0 && parts.length < gfx.pcap) { const a = rand(0, 6.283), d = 150 * rand(0.8, 1.5); parts.push({ x: o.x + Math.cos(a) * d * 0.8, y: o.y + Math.sin(a) * d, vx: -Math.cos(a) * 3, vy: -Math.sin(a) * 3.4, life: 30, max: 30, s: 2.6, col: '#ffe9a0' }); }
    for (const it of items) { const d = dist(it, P) || 1; it.x += (P.x - it.x) / d * 10 * dt; it.y += (P.y - it.y) / d * 10 * dt; if (d < it.r + 20) { it.got = true; collect(it.t); } }
    for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    for (const r of rings) { r.r += (r.max - r.r) * 0.12 * dt + 0.5 * dt; r.life -= 0.04 * dt; }
    prune(items, i => !i.got && i.y < H + 25); prune(parts, p => p.life > 0); prune(rings, r => r.life > 0);
    if (t >= 330) {
      P.x = W / 2; P.y = H - 90; pScale = 1; heavenFade = 1; T.inv = 180; portal2 = null; st = 'playing';
      portal2Done = true; levelUp(); portal2Done = false;
      T.spawn = 90; banner = { t: 200, s: 'WELCOME TO HEAVEN' };
    }
  }
  function drawPortal2() {
    const o = portal2, t = o.t, k = t < 140 ? 1 - Math.pow(1 - t / 140, 3) : t < 250 ? 1 : Math.max(0, 1 - (t - 250) / 50);
    if (k > 0) {
      const R = 150 * k; ctx.save(); ctx.translate(o.x, o.y);
      ctx.globalCompositeOperation = 'lighter';
      let g = ctx.createRadialGradient(0, 0, R * 0.4, 0, 0, R * 2.4); g.addColorStop(0, 'rgba(255,235,160,0.6)'); g.addColorStop(1, 'rgba(255,235,160,0)'); ctx.fillStyle = g; ctx.fillRect(-R * 2.4, -R * 2.4, R * 4.8, R * 4.8);
      ctx.fillStyle = 'rgba(255,245,200,0.09)'; for (let i = 0; i < 16; i++) { const a = i * 0.3927 + t * 0.008; poly([[0, 0], [Math.cos(a - 0.06) * R * 2.3, Math.sin(a - 0.06) * R * 2.3], [Math.cos(a + 0.06) * R * 2.3, Math.sin(a + 0.06) * R * 2.3]]); ctx.fill(); }
      ctx.globalCompositeOperation = 'source-over';
      fe(7, R * 1.55, -1.2, 0.35, 'rgba(255,255,255,0.92)', GOLD, 2, Math.sin(t * 0.08) * 0.05);
      ctx.save(); ctx.scale(0.8, 1);
      ctx.strokeStyle = GOLD; ctx.lineWidth = 12; ctx.shadowColor = '#ffd34d'; ctx.shadowBlur = gfx.glow ? 20 : 0; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, R * 1.05, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
      g = ctx.createRadialGradient(0, 0, 0, 0, 0, R); g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#bfe6ff'); g.addColorStop(0.9, '#5a8aff'); g.addColorStop(1, '#ffe9a0'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.fill();
      ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 3;
      for (let arm = 0; arm < 5; arm++) { ctx.strokeStyle = `rgba(${200 + arm * 10},${230},255,0.55)`; ctx.beginPath(); for (let s = 0; s <= 1; s += 0.05) { const a = arm * 1.2566 - t * 0.07 + s * 5, r = s * R * 0.92; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.stroke(); }
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#4a8bff'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) { const a = i * 0.7854 + t * 0.01, x = Math.cos(a) * R * 1.05, y = Math.sin(a) * R * 1.05; poly([[x, y - 11], [x + 7, y], [x, y + 11], [x - 7, y]]); ctx.fill(); ctx.stroke(); }
      ctx.restore();
      halo(0, -R * 1.3, R * 0.55, R * 0.13, 5);
      g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.5); g.addColorStop(0, `rgba(255,255,255,${0.5 + 0.3 * Math.sin(t * 0.2)})`); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 0.5, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#fff'; for (let i = 0; i < 6; i++) { ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.07 + i)); sparkle(Math.cos(i * 1.047 + t * 0.02) * R * 1.4, Math.sin(i * 1.047 + t * 0.02) * R * 1.2, 5); }
      ctx.restore();
    }
    if (t < 220) {
      ctx.save(); ctx.globalAlpha = clamp(t / 30, 0, 1) * clamp((220 - t) / 30, 0, 1); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.font = 'bold 40px Orbitron, Arial'; glow('#ffd34d', 24); ctx.fillStyle = '#fff6c8'; ctx.fillText('THE GATES OF HEAVEN', W / 2, 80);
      ctx.font = '16px Orbitron, Arial'; ctx.shadowBlur = 0; ctx.fillStyle = '#bfe6ff'; ctx.fillText('ASCENDING TO THE CELESTIAL REALM', W / 2, 110); ctx.restore();
    }
    const fa = 1 - Math.abs(t - 255) / 40;
    if (fa > 0) { ctx.save(); ctx.globalAlpha = fa * 0.9; ctx.fillStyle = '#ffffff'; ctx.fillRect(-30, -30, W + 60, H + 60); ctx.restore(); }
  }

  // ---------- CELESTIAL ANGEL ship (shop, unlocked at level 61) ----------
  const CEL = {
    id: 'celestial', legend: true, name: 'CELESTIAL ANGEL',
    desc: 'Unlocked after level 60. DIVINE LIGHT wave (auto or key C), ANGELIC GRACE revive once per run, HOLY SHIELD at launch and every 30 s.',
    price: { c: 30000, g: 400 }, spd: 1.35, dmg: 1.9, rate: 1.6, lives: 4, bombs: 3, r: 12,
    wing: '#dfe9ff', b0: '#ffffff', b1: '#8fb4ff', stroke: '#ffd34d', c0: '#d6f2ff', c1: '#1f6bff', light: '#4dd2ff', flame: '#9fe0ff', glow: 'rgba(255,225,130,0.2)',
    wp: [[6, -6], [24, -12], [40, 0], [30, 6], [36, 22], [18, 16], [8, 20]],
    body: [[0, -36], [7, -18], [11, 0], [10, 14], [5, 24], [-5, 24], [-10, 14], [-11, 0], [-7, -18]],
    blade: [[12, -4], [18, -30], [24, -6]], tip: [36, 22], eng: [-8, 0, 8]
  };
  SHIPS.push(CEL);
  const _paintShip2 = paintShip;
  paintShip = function (g, sh, f) {
    if (sh.id !== 'celestial') { _paintShip2(g, sh, f); return; }
    g.save(); g.translate(8, -2); featherSet(g, 5, 38, -1.5, 0.25, '#f4f8ff', '#ffd34d', 1.4); g.restore();
    g.save(); g.translate(0, 6); featherSet(g, 4, 30, -0.1, 1.0, '#cfe0ff', '#ffd34d', 1.3); g.restore();
    _paintShip2(g, sh, f);
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round'; g.shadowColor = '#ffd34d'; g.shadowBlur = gfx.glow ? 10 : 0;
    g.strokeStyle = '#ffd34d'; g.lineWidth = 1.8; g.beginPath(); g.ellipse(0, -41, 15, 4.5, 0, 0, 6.283); g.stroke();
    g.lineWidth = 1.4; g.beginPath(); g.moveTo(0, -30); g.lineTo(0, 20); g.moveTo(-9, -14); g.lineTo(-5, 10); g.moveTo(9, -14); g.lineTo(5, 10); g.stroke();
    [-1, 1].forEach(m => { g.beginPath(); g.moveTo(m * 8, -6); g.lineTo(m * 24, -12); g.lineTo(m * 40, 0); g.lineTo(m * 30, 6); g.stroke(); g.fillStyle = '#3d9bff'; poly([[m * 17, 0], [m * 21, 6], [m * 17, 12], [m * 13, 6]], g); g.fill(); });
    g.fillStyle = '#3d9bff'; poly([[0, -2], [4, 6], [0, 14], [-4, 6]], g); g.fill();
    g.restore();
  };

  const _refreshShop2 = refreshShop;
  refreshShop = function () {
    const idx = SHIPS.indexOf(CEL), hide = save.bestLevel < 61 && idx >= 0;
    if (hide) SHIPS.splice(idx, 1);
    try { _refreshShop2(); } finally { if (hide) SHIPS.splice(idx, 0, CEL); }
  };

  const cs = { charge: 0, shT: 0, used: false, wave: null, bossHit: false };
  const isCel = () => save.ship === 'celestial';
  function fireLight() {
    cs.charge = 0; cs.bossHit = false; cs.wave = { x: P.x, y: P.y, r: 20, max: 1100 };
    shake = Math.max(shake, 16); toast = { t: 90, s: 'DIVINE LIGHT' };
    rings.push({ x: P.x, y: P.y, r: 6, max: 320, col: '#ffd34d', life: 1 }); boom(P.x, P.y, '#fff2b0', 30);
  }
  function celTick(dt) {
    cs.charge = Math.min(1, cs.charge + dt / 900); cs.shT += dt;
    if (cs.shT >= 1800) { cs.shT = 0; T.shield = Math.max(T.shield, 300); toast = { t: 90, s: 'HOLY SHIELD' }; }
    if (!cs.wave && cs.charge >= 1 && (keys.KeyC || enemies.length >= 3 || boss || ebul.length > 25)) fireLight();
    const w = cs.wave; if (!w) return;
    w.r += 15 * dt; w.x = P.x; w.y = P.y;
    for (const e of enemies) if (!e.dead && dist(e, w) <= w.r + e.r) killEnemy(e);
    for (const b of ebul) if (!b.dead && dist(b, w) <= w.r) b.dead = true;
    if (boss && !cs.bossHit && dist(boss, w) <= w.r + boss.r) { cs.bossHit = true; boss.hp -= boss.big ? 140 : 100; boss.flash = 6; boom(boss.x, boss.y, '#fff2b0', 24); }
    if (w.r >= w.max) cs.wave = null;
  }
  const _applyShop2 = applyShop;
  applyShop = function () { _applyShop2(); if (isCel()) T.shield = Math.max(T.shield, 600); };
  const _hurt2 = hurt;
  hurt = function () {
    if (isCel() && !cs.used && lives === 1 && T.shield <= 0 && T.inv <= 0 && st === 'playing') {
      cs.used = true; lives = 5; T.inv = 240; T.shield = 300; hud(); fireLight(); toast = { t: 140, s: 'ANGELIC GRACE' }; boom(P.x, P.y, '#ffffff', 40); return;
    }
    _hurt2();
  };

  // ---------- HOOKS ----------
  const _spawnEnemy2 = spawnEnemy, _updateEnemy2 = updateEnemy, _drawEnemy2 = drawEnemy, _killEnemy2 = killEnemy, _spawnBoss2 = spawnBoss, _killBoss2 = killBoss,
    _levelUp2 = levelUp, _resetGame3 = resetGame, _update3 = update, _draw3 = draw, _drawBackground2 = drawBackground, _renderLevels2 = renderLevels;
  spawnEnemy = function () { if (level >= 61) spawnAngel(); else _spawnEnemy2(); };
  updateEnemy = function (e, dt) { if (AT[e.k]) updateAngel(e, dt); else _updateEnemy2(e, dt); };
  drawEnemy = function (e) { if (AT[e.k]) drawAngel(e); else _drawEnemy2(e); };
  killEnemy = function (e) { const was = e.dead; _killEnemy2(e); if (!was && AT[e.k]) angelBurst(e); };
  spawnBoss = function (big) { if (level >= 65) spawnAngelBoss(); else _spawnBoss2(big); };
  killBoss = function () { if (boss && boss.angel) angelDeath(); _killBoss2(); };
  levelUp = function () {
    if (level === 60 && !portal2Done) { startPortal2(); return; }
    _levelUp2(); goal = goalFor2(level); heavenSync();
  };
  resetGame = function () { _resetGame3(); portal2 = null; goal = goalFor2(level); heavenSync(); cs.charge = 0; cs.shT = 0; cs.used = false; cs.wave = null; };
  update = function (dt) {
    if (st === 'portal2') { for (const s of stars) { s.y += s.sp * dt; if (s.y > H) { s.y = 0; s.x = rand(0, W); } } updatePortal2(dt); return; }
    _update3(dt); if (st === 'playing' && isCel()) celTick(dt);
  };
  drawBackground = function () {
    if (heavenFade >= 1) { drawHeaven(); return; }
    _drawBackground2();
    if (heavenFade > 0) {
      const R = heavenFade * 1700, ox = portal2 ? portal2.x : W / 2, oy = portal2 ? portal2.y : 230;
      ctx.save(); ctx.beginPath(); ctx.arc(ox, oy, R, 0, 6.283); ctx.clip(); drawHeaven(); ctx.restore();
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(255,235,160,0.9)'; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(ox, oy, R, 0, 6.283); ctx.stroke(); ctx.restore();
    }
  };
  draw = function () {
    _draw3(); if (st === 'menu') return;
    if (boss && boss.hz) drawBeams(boss); if (portal2) drawPortal2();
    if (cs.wave) {
      const w = cs.wave, a = clamp(1 - w.r / w.max, 0.15, 1);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
      [[36, 'rgba(255,215,90,0.35)'], [16, 'rgba(160,220,255,0.7)'], [4, '#ffffff']].forEach(([lw, c]) => { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, 6.283); ctx.stroke(); });
      ctx.restore();
    }
    if ((st === 'playing' || st === 'paused') && isCel()) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.font = '11px Orbitron, Arial';
      ctx.fillStyle = '#10204a'; ctx.fillRect(W / 2 - 70, H - 26, 140, 8); ctx.fillStyle = cs.charge >= 1 ? '#ffffff' : '#ffd34d'; ctx.fillRect(W / 2 - 70, H - 26, 140 * cs.charge, 8);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.strokeRect(W / 2 - 70, H - 26, 140, 8);
      ctx.fillStyle = '#fff2b0'; ctx.fillText(cs.charge >= 1 ? 'DIVINE LIGHT READY [C]' : 'DIVINE LIGHT', W / 2, H - 31);
      if (!cs.used) { ctx.fillStyle = '#bfe6ff'; ctx.fillText('GRACE READY', W / 2, H - 6); }
      ctx.restore();
    }
  };
  renderLevels = function () {
    _renderLevels2(); const box = ui.levels; if (!box) return;
    for (let n = 51; n <= 80; n++) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = n; b.disabled = n > save.bestLevel;
      b.className = 'lvl' + (n === startLvl ? ' on' : '') + (n % 5 === 0 ? ' boss' : '');
      b.title = n <= 60 ? (n % 5 === 0 ? 'Level ' + n + ' - Demon Boss' : 'Level ' + n + ' - Hell') : (n % 5 === 0 && n >= 65 ? 'Level ' + n + ' - Angel Boss' : 'Level ' + n + ' - Heaven');
      b.addEventListener('click', () => { startLvl = n; startGame(); });
      box.appendChild(b);
    }
  };


  // =====================================================================
  // ANGEL STAGE EXTENSION: levels 81-90, new bosses 85 SOLARIS and 90 AETHERION (final)
  // Paste ABOVE "makeStars(); resetGame();" and AFTER the angel block.
  // =====================================================================
  AB.solaris = { name: 'SOLARIS', r: 60, col: '#ffb347', hp: 9500 };
  AB.aetherion = { name: 'AETHERION', r: 90, col: '#9fe8ff', hp: 12500 };
  function spawnAngelBoss2() {
    const order = ['solaris', 'aetherion'], idx = Math.max(0, Math.round((level - 85) / 5)) % 2, kind = order[idx], B = AB[kind];
    boss = { big: true, angel: true, kind, name: idx === 1 ? 'AETHERION - KEEPER OF THE HEAVENS' : 'SOLARIS - THE RADIANT SUN', x: W / 2, y: -150, ph: 0, n: 0, t: 90, r: B.r, col: B.col, flash: 0,
      ang: 0, spin: 0, stream: 0, sc: 0, st: 'walk', dv: 260, tt: 0, tx: 0, rings: 0, rt: 0, ps: 'vis', beam: null, hz: null, al: 0, intro: 160, i0: 160, phase: 1, newP: false, mt: 0, doom: 0, dcool: 120, xt: 200 };
    boss.max = boss.hp = Math.round((B.hp + Math.max(0, level - 90) * 200) * dmul);
    enemies.length = 0; ebul.length = 0; kills = 0; shake = 20; banner = { t: 170, s: 'WARNING: ' + B.name };
  }
  Object.assign(BOSS_AI, {
    // SOLARIS: living sun. SOLAR FLARE fans, SUNBURST rings, crossing SOLAR BEAMS, SOLAR STORM of meteors when low.
    solaris(b, dt, enr, rate, sp) {
      if (aIntro(b, dt)) return;
      const p = aPhase(b); sp = Math.min(sp, 4.6); updBeams(b, dt);
      b.x = W / 2 + Math.sin(b.ph * 0.7) * W * 0.28; b.y += (135 + Math.sin(b.ph * 1.8) * 16 - b.y) * 0.05 * dt;
      if (b.newP && p === 2) { b.newP = false; makeAngel('archer', b.x - 120, b.y + 50); makeAngel('archer', b.x + 120, b.y + 50); }
      if (b.newP && p === 3) { b.newP = false; b.stream = 240; b.sc = 0; toast = { t: 90, s: 'SOLAR STORM' }; }
      if (b.rings > 0) { b.rt -= dt; if (b.rt <= 0) { b.rt = 20; b.rings--; for (let i = 0; i < 24; i++) shot(b.x, b.y, b.rings * 0.13 + i * 0.2618, 2.6, 7, b.rings % 2 ? '#ffb347' : GOLD); } }
      if (p === 3) { b.mt -= dt; if (b.mt <= 0) { b.mt = 16; shot(rand(30, W - 30), -10, 1.5708, rand(3, 4.8), 8, '#ffb347'); } }
      stream(b, dt, 5, () => { b.ang += 0.24; for (let k = 0; k < 4; k++) shot(b.x, b.y, b.ang + k * 1.5708, 2.7, 7, k % 2 ? '#ffb347' : GOLD); });
      if (b.stream > 0 || b.rings > 0 || b.hz) return;
      b.t -= dt * rate; if (b.t > 0) return;
      const n = b.n++ % 4;
      if (n === 0) { for (let i = -2; i <= 2; i++) shotAt(b.x, b.y + 40, sp + 0.8, i * 0.17, 10, '#ffb347'); b.t = 50; toast = { t: 50, s: 'SOLAR FLARE' }; }
      else if (n === 1) { b.rings = 3; b.rt = 0; b.t = 80; toast = { t: 60, s: 'SUNBURST' }; }
      else if (n === 2) { if (p >= 2) { addBeam(b, -0.9, 0.9, 55, 90, 0); addBeam(b, 0.9, -0.9, 55, 90, 0); toast = { t: 70, s: 'SOLAR BEAMS' }; b.t = 100; } else { b.stream = 150; b.sc = 0; b.t = 90; } }
      else { if (enemies.length < 3) { makeAngel('archer', b.x - 130, b.y + 50); makeAngel('archer', b.x + 130, b.y + 50); } else for (let i = -3; i <= 3; i++) shotAt(b.x, b.y + 40, sp + 0.4, i * 0.15, 7, '#ffffff'); b.t = 80; }
    },
    // AETHERION: final boss. Everything ASTRAEL does, plus homing halo-blades and a spinning ring of light blades.
    aetherion(b, dt, enr, rate, sp) {
      BOSS_AI.astrael(b, dt, enr, rate, sp);
      if (b.intro > 0 || b.doom > 0) return;
      b.xt -= dt;
      if (b.xt <= 0) { b.xt = b.phase === 3 ? 110 : 170; for (let i = 0; i < 6; i++) shot(b.x, b.y, i * 1.0472 + b.ph, 2.1, 8, CY, { home: 120 }); toast = { t: 50, s: 'HALO BLADES' }; }
    }
  });
  Object.assign(BOSS_DRAW, {
    solaris: angelDraw((b, col, pulse, hit) => { // radiant sun with a calm face, rays and orbiting flares
      const R = b.r;
      fe(6, R * 1.9, -1.2, 0.5, hit ? '#fff' : '#fff6d8', '#ffb347', 2, Math.sin(b.ph * 4) * 0.06);
      ctx.save(); ctx.rotate(b.spin * 2); ctx.fillStyle = '#ffb347';
      for (let i = 0; i < 16; i++) { const a = i * 0.3927, l = R * (1.5 + 0.15 * Math.sin(b.ph * 8 + i)); poly([[Math.cos(a - 0.09) * R, Math.sin(a - 0.09) * R], [Math.cos(a) * l, Math.sin(a) * l], [Math.cos(a + 0.09) * R, Math.sin(a + 0.09) * R]]); ctx.fill(); }
      ctx.restore();
      const g = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R); g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, hit ? '#fff' : '#ffe28a'); g.addColorStop(1, '#ff9a2a');
      ctx.fillStyle = g; ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.fill(); ctx.stroke();
      eye(-0.3 * R, -0.08 * R, 0.12 * R, 0.05 * R, '#3d7bff', 0.2); eye(0.3 * R, -0.08 * R, 0.12 * R, 0.05 * R, '#3d7bff', -0.2);
      ctx.strokeStyle = '#a2570a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0.12 * R, 0.3 * R, 0.25, Math.PI - 0.25); ctx.stroke();
      for (let k = 0; k < 4; k++) { const a = -b.ph * 2.5 + k * 1.5708; ctx.fillStyle = '#ffffff'; disc(Math.cos(a) * R * 1.3, Math.sin(a) * R * 1.3, 7); ctx.fillStyle = '#ffb347'; disc(Math.cos(a) * R * 1.3, Math.sin(a) * R * 1.3, 3.5); }
      halo(0, -1.15 * R, 0.5 * R, 0.13 * R, 4);
    }),
    aetherion: (b, col, pulse) => { // ASTRAEL's body, enlarged, wrapped in a spinning ring of light blades
      BOSS_DRAW.astrael(b, col, pulse);
      if (b.intro > 0) return;
      const R = b.r; ctx.save(); ctx.globalAlpha = b.al; ctx.rotate(b.ph * 1.2); ctx.fillStyle = '#ffffff'; ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.lineJoin = 'round';
      for (let i = 0; i < 12; i++) { const a = i * 0.5236; ctx.save(); ctx.translate(Math.cos(a) * R * 1.65, Math.sin(a) * R * 1.65); ctx.rotate(a); poly([[-3, -8], [16, 0], [-3, 8], [-10, 0]]); ctx.fill(); ctx.stroke(); ctx.restore(); }
      ctx.restore();
    }
  });

  const _spawnBoss3 = spawnBoss, _killBoss3 = killBoss, _renderLevels3 = renderLevels;
  spawnBoss = function (big) { if (level >= 85) spawnAngelBoss2(); else _spawnBoss3(big); };
  killBoss = function () { if (boss && boss.angel && level >= 90) toast = { t: 260, s: 'THE HEAVENS ARE YOURS' }; _killBoss3(); };
  renderLevels = function () {
    _renderLevels3(); const box = ui.levels; if (!box) return;
    for (let n = 81; n <= 90; n++) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = n; b.disabled = n > save.bestLevel;
      b.className = 'lvl' + (n === startLvl ? ' on' : '') + (n % 5 === 0 ? ' boss' : '');
      b.title = n % 5 === 0 ? 'Level ' + n + ' - Angel Boss' : 'Level ' + n + ' - Heaven';
      b.addEventListener('click', () => { startLvl = n; startGame(); });
      box.appendChild(b);
    }
  };


  // =====================================================================
  // ANGEL BOSSES - HARD MODE (tougher than the demon bosses)
  // Paste ABOVE "makeStars(); resetGame();" as the LAST of the angel blocks. Tune the numbers in HARD.
  // =====================================================================
  const HARD = { hp: 1.6, tempo: 1.3, speed: 1.18 }; // boss health x, attack/move tempo x, enemy bullet speed x
  ['seraphiel', 'archon', 'oracle', 'astrael', 'solaris'].forEach(k => {
    const f = BOSS_AI[k];
    BOSS_AI[k] = function (b, dt, enr, rate, sp) {
      const n0 = ebul.length;
      f(b, dt * HARD.tempo, enr, rate, sp);
      for (let i = n0; i < ebul.length; i++) { ebul[i].vx *= HARD.speed; ebul[i].vy *= HARD.speed; }
      if (b.intro > 0 || b.doom > 0 || b.phase < 2 || b.al < 1) return;
      b.hx = (b.hx === undefined ? 200 : b.hx) - dt;
      if (b.hx <= 0) { // extra pressure: aimed golden triple, plus two homing orbs in the final phase
        b.hx = b.phase === 3 ? 120 : 200;
        for (const o of [-0.18, 0, 0.18]) shotAt(b.x, b.y + 40, 4, o, 7, '#fff2b0');
        if (b.phase === 3) for (const o of [-0.5, 0.5]) shotAt(b.x, b.y + 30, 2.2, o, 9, '#9fe8ff', { home: 140 });
      }
    };
  });
  const _spawnBoss4 = spawnBoss;
  spawnBoss = function (big) {
    _spawnBoss4(big);
    if (boss && boss.angel && !boss.hard) { boss.hard = 1; boss.hp = boss.max = Math.round(boss.max * HARD.hp); }
  };


  // =====================================================================
  // PROMO / CHEAT CODES in the SHOP (input + OK button above the tabs)
  // Paste ABOVE "makeStars(); resetGame();" (after the other blocks)
  // =====================================================================
  const CODES = {
    // TOP 10 - COINS (one use each)
    START100: { c: 100 }, GALAXY200: { c: 200 }, STAR300: { c: 300 }, COMET500: { c: 500 }, NEBULA1000: { c: 1000 },
    ORBIT2000: { c: 2000 }, PULSAR5000: { c: 5000 }, QUASAR10000: { c: 10000 }, SUPERNOVA25000: { c: 25000 }, COSMOS50000: { c: 50000 },
    // TOP 10 - CRYSTALS (one use each)
    GEM10: { g: 10 }, GEM25: { g: 25 }, CRYSTAL50: { g: 50 }, PRISM100: { g: 100 }, DIAMOND250: { g: 250 },
    AURORA500: { g: 500 }, ECLIPSE1000: { g: 1000 }, ZENITH2500: { g: 2500 }, INFINITY5000: { g: 5000 }, ETERNITY10000: { g: 10000 },
    // DEVELOPER CODES (reusable)
    'SHADOW ARISE': { c: 1e9, dev: 1 }, 'ПЕРСИВАЛЬ': { g: 1e9, dev: 1 }
  };
  const normCode = s => String(s || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const MAXBAL = 1e12;
  function redeemCode(raw) {
    const key = normCode(raw), def = CODES[key], msg = $('shop-msg');
    if (!key) { txt(msg, 'Enter a code first.'); return; }
    if (!def) { txt(msg, 'Invalid code.'); return; }
    if (!save.codes || typeof save.codes !== 'object') save.codes = {};
    if (!def.dev && save.codes[key]) { txt(msg, 'This code was already used.'); return; }
    if (!def.dev) save.codes[key] = 1;
    if (def.c) save.coins = Math.min(MAXBAL, save.coins + def.c);
    if (def.g) save.crystals = Math.min(MAXBAL, save.crystals + def.g);
    store(); hud(); refreshShop(); refreshProfile();
    txt(msg, `${def.dev ? 'DEVELOPER CODE: ' : 'Code accepted: '}+${(def.c || def.g).toLocaleString('en-US')} ${def.c ? 'coins' : 'crystals'}!`);
  }
  (() => {
    const tabs = document.querySelector('#shop .tabs'); if (!tabs) return;
    const row = document.createElement('div'), inp = document.createElement('input'), btn = document.createElement('button');
    row.className = 'row'; inp.type = 'text'; inp.id = 'code-input'; inp.maxLength = 24; inp.placeholder = 'ENTER CODE'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.style.flex = '1'; inp.style.minWidth = '120px';
    btn.type = 'button'; btn.id = 'code-btn'; btn.textContent = 'OK';
    const go = () => { redeemCode(inp.value); inp.value = ''; };
    btn.addEventListener('click', go);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    row.appendChild(inp); row.appendChild(btn); tabs.parentNode.insertBefore(row, tabs);
  })();


  // =====================================================================
  // DARK LEGEND - GOD EMPEROR: the exclusive DEVELOPER SHIP (unlocked only by a secret shop code)
  // + the "?" info button on every ship in the shop with a pretty stats panel.
  // =====================================================================
  const cyrb53 = (str, seed = 0) => {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };
  const DL_HASHES = [6927077552079724, 8769900661467231, 1571640841861782]; // only hashes are stored: the codes themselves are not in this file

  const DL = {
    id: 'darklegend', legend: true, name: 'DARK LEGEND', prev: 0.95,
    desc: 'DEVELOPER SHIP - GOD EMPEROR. Black, red and electric-blue flagship with 10 abilities.',
    price: {}, spd: 1.6, dmg: 2.6, rate: 2.0, lives: 4, bombs: 4, r: 13,
    wing: '#0b0610', b0: '#3a0d18', b1: '#07030c', stroke: '#ff2a3a', c0: '#9fd8ff', c1: '#1f5bff', light: '#3aa0ff', flame: '#3aa0ff', glow: 'rgba(255,40,70,0.22)',
    wp: [[6, -6], [30, 16], [30, 24]], body: [[0, -30], [8, 14], [-8, 14]], blade: [[14, 6], [18, -12], [20, 8]], tip: [28, 22], eng: [-9, 0, 9]
  };
  SHIPS.push(DL);

  // ---------- drawing: huge spiked flagship, ring turrets, crown + halo, 5 blue engines ----------
  function paintDL(g, sh, f) {
    const t = tk * 0.05;
    g.save(); g.scale(1.45, 1.45); g.lineJoin = 'round'; g.lineCap = 'round';
    g.shadowBlur = gfx.glow ? 18 : 0; g.shadowColor = '#3aa0ff';
    [-18, -9, 0, 9, 18].forEach((x, i) => { const L = f * (i === 2 ? 1.15 : 0.8); g.fillStyle = '#3aa0ff'; poly([[x - 3.5, 24], [x, 24 + L], [x + 3.5, 24]], g); g.fill(); g.fillStyle = '#d8f0ff'; poly([[x - 1.6, 24], [x, 24 + L * 0.5], [x + 1.6, 24]], g); g.fill(); });
    g.shadowColor = '#ff2a3a'; g.strokeStyle = '#ff2a3a'; g.lineWidth = 1.8; g.fillStyle = '#0b0610';
    const wing = [[8, -6], [28, -22], [52, -12], [64, 8], [46, 8], [58, 30], [34, 18], [24, 34], [10, 22]];
    const claws = [[12, 6], [34, 26], [44, 46], [22, 34], [12, 40]];
    const blades = [[[20, -12], [26, -46], [34, -14]], [[38, -14], [56, -38], [52, -8]], [[56, 0], [76, -6], [62, 10]]];
    [-1, 1].forEach(m => [wing, claws].concat(blades).forEach(p => { poly(p.map(([x, y]) => [x * m, y]), g); g.fill(); g.stroke(); }));
    g.shadowColor = '#3aa0ff'; g.strokeStyle = '#3aa0ff'; g.lineWidth = 1.4;
    [-1, 1].forEach(m => { g.beginPath(); g.moveTo(m * 12, -2); g.lineTo(m * 30, -14); g.lineTo(m * 52, -6); g.moveTo(m * 14, 10); g.lineTo(m * 34, 16); g.lineTo(m * 50, 26); g.moveTo(m * 24, -18); g.lineTo(m * 26, -40); g.stroke(); });
    const gr = g.createLinearGradient(0, -42, 0, 30); gr.addColorStop(0, '#4a1020'); gr.addColorStop(1, '#07030c');
    g.shadowColor = '#ff2a3a'; g.strokeStyle = '#ff2a3a'; g.lineWidth = 2; g.fillStyle = gr;
    poly([[0, -42], [7, -24], [12, -2], [11, 16], [6, 30], [-6, 30], [-11, 16], [-12, -2], [-7, -24]], g); g.fill(); g.stroke();
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,60,80,0.7)'; g.beginPath(); g.moveTo(0, -20); g.lineTo(0, 28); g.moveTo(-9, 2); g.lineTo(-4, 14); g.moveTo(9, 2); g.lineTo(4, 14); g.stroke();
    [-1, 1].forEach(m => { // ring turrets
      [[32, -2, 9], [50, 8, 6.5]].forEach(([x, y, r]) => {
        g.shadowColor = '#ff2a3a'; g.strokeStyle = '#ff2a3a'; g.lineWidth = 2; g.fillStyle = '#12060c'; g.beginPath(); g.arc(m * x, y, r, 0, 6.283); g.fill(); g.stroke();
        g.shadowColor = '#3aa0ff'; g.strokeStyle = '#3aa0ff'; g.lineWidth = 1.6; g.setLineDash([4, 3]); g.lineDashOffset = -tk * 0.4 * m; g.beginPath(); g.arc(m * x, y, r * 0.62, 0, 6.283); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#9fd8ff'; g.beginPath(); g.arc(m * x, y, r * 0.22, 0, 6.283); g.fill();
      });
    });
    const cg = g.createLinearGradient(0, -26, 0, 2); cg.addColorStop(0, '#bfe6ff'); cg.addColorStop(1, '#1f5bff');
    g.shadowColor = '#3aa0ff'; g.fillStyle = cg; poly([[0, -26], [5, -10], [0, 2], [-5, -10]], g); g.fill();
    g.fillStyle = '#ff2a3a'; g.shadowColor = '#ff2a3a'; poly([[-6, 18], [-6, 12], [-3, 15], [0, 10], [3, 15], [6, 12], [6, 18]], g); g.fill(); // crown emblem
    const cp = 0.6 + 0.4 * Math.sin(t * 3); // crown above the nose
    g.fillStyle = `rgba(255,${40 + cp * 40},70,1)`; g.strokeStyle = '#ffd0d8'; g.lineWidth = 0.8;
    poly([[-10, -46], [-10, -57], [-6, -51], [-3, -62], [0, -53], [3, -62], [6, -51], [10, -57], [10, -46]], g); g.fill(); g.stroke();
    g.strokeStyle = '#ff2a3a'; g.lineWidth = 2; g.beginPath(); g.ellipse(0, -48, 19, 5.5, 0, 0, 6.283); g.stroke();
    g.strokeStyle = '#3aa0ff'; g.lineWidth = 1.4; g.setLineDash([5, 4]); g.lineDashOffset = -tk * 0.6; g.beginPath(); g.ellipse(0, -48, 15, 4, 0, 0, 6.283); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#9fd8ff'; g.shadowColor = '#3aa0ff'; g.shadowBlur = gfx.glow ? 12 : 0;
    [-1, 1].forEach(m => { g.beginPath(); g.arc(m * 76, -6, 2.2, 0, 6.283); g.fill(); g.beginPath(); g.arc(m * 56, -38, 2, 0, 6.283); g.fill(); });
    g.restore();
  }
  const _paintShip3 = paintShip;
  paintShip = function (g, sh, f) { if (sh.id === 'darklegend') paintDL(g, sh, f); else _paintShip3(g, sh, f); };

  // ---------- secret code: 3 different codes, only their hashes live in this file ----------
  function tryDevShip(raw) {
    const k = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (k.length < 14 || !k.startsWith('DL')) return false;
    if (!DL_HASHES.includes(cyrb53('GW2' + k, 7))) return false;
    const was = !!save.ships.darklegend;
    save.ships.darklegend = 1; shopTab = 'ships'; store(); hud(); refreshShop(); refreshProfile();
    txt($('shop-msg'), was ? 'DARK LEGEND is already unlocked.' : 'DEVELOPER CODE ACCEPTED: DARK LEGEND - GOD EMPEROR unlocked! Open SHIPS.');
    if (!was) { toast = { t: 1, s: '' }; }
    return true;
  }
  const _redeemCode = redeemCode;
  redeemCode = function (raw) { if (tryDevShip(raw)) return; _redeemCode(raw); };

  // ---------- shop: hidden until unlocked + "?" info buttons ----------
  const SHIP_INFO = {
    falcon: { tag: 'STARTER', ab: [['All-Rounder', 'Balanced speed, damage and armor.'], ['Reliable', 'No weak spots in any fight.']] },
    phantom: { tag: 'SPEEDSTER', ab: [['Tiny Hitbox', 'A smaller core makes bullets easier to dodge.'], ['Fast Thrusters', '+20% flight speed.']] },
    titan: { tag: 'HEAVY ARMOR', ab: [['Reinforced Hull', '+2 starting lives.'], ['Hard Hitter', '+15% bullet damage.']] },
    nova: { tag: 'RAPID FIRE', ab: [['Rapid Fire', '+25% shooting speed.'], ['Delta Wing', 'Swift and agile in tight spots.']] },
    omega: { tag: 'LEGENDARY', ab: [['Best At Everything', 'Top stats among the classic ships.'], ['Bonus Supplies', '+1 life and +1 bomb every run.']] },
    void: { tag: 'LEGENDARY - DEMON', ab: [['Demon Core', 'Energy wave wipes enemies and bullets (auto or key C).'], ['Soul Rebirth', 'Revives you once per run.'], ['Void Shield', 'Shield at launch and every 35 s.']] },
    celestial: { tag: 'LEGENDARY - ANGEL', ab: [['Divine Light', 'Holy wave purifies the screen (auto or key C).'], ['Angelic Grace', 'Revives you once per run with 5 lives.'], ['Holy Shield', 'Shield at launch and every 30 s.']] },
    darklegend: { tag: 'DEVELOPER SHIP - THE ULTIMATE LEGEND', ab: [
      ['Ultra Speed', 'Fastest ship in the galaxy.'], ['Triple Shot', 'Permanent extra side cannons.'], ['Nuclear Bomb', 'Mega blast, key C or auto when ready.'],
      ['Magnet', 'Pulls all loot to you.'], ['Dark Shield', 'Shield at launch and every 25 s.'], ['Teleport', 'Phases away from a hit every 20 s.'],
      ['Laser Beam', 'Mega laser column, key V.'], ['Auto Heal', '+1 life every 40 s.'], ['God Mode', '5 s invulnerable and x2 damage, key G.'], ['Infinity Energy', 'Faster cooldowns, bombs refill.']] }
  };
  const STAT_REF = { lives: 9, spd: 1.7, dmg: 2.7, rate: 2.0, bombs: 7 };
  (() => {
    const css = document.createElement('style');
    css.textContent = '.si-ov{position:absolute;inset:0;z-index:6;display:flex;align-items:center;justify-content:center;padding:10px;background:rgba(2,2,12,.9)}' +
      '.si-card{position:relative;width:min(100%,780px);max-height:100%;overflow:auto;display:grid;grid-template-columns:250px 1fr;gap:18px;padding:18px;border-radius:14px;background:linear-gradient(160deg,#0d0d2c,#050510);border:2px solid var(--ac);box-shadow:0 0 40px var(--ac),inset 0 0 40px rgba(255,255,255,.04)}' +
      '@media(max-width:640px){.si-card{grid-template-columns:1fr}}' +
      '.si-x{position:absolute;top:8px;right:8px;padding:6px 12px}.si-art{display:flex;flex-direction:column;align-items:center;gap:8px}' +
      '.si-art canvas{width:100%;max-width:250px;height:auto;border-radius:10px;background:radial-gradient(circle at 50% 62%,rgba(255,255,255,.1),transparent 70%)}' +
      '.si-name{font-size:21px;letter-spacing:2px;color:#fff;text-shadow:0 0 14px var(--ac)}.si-tag{font-size:10px;letter-spacing:3px;color:var(--ac);margin:3px 0 10px}' +
      '.si-stat{display:grid;grid-template-columns:92px 1fr 54px;align-items:center;gap:8px;font-size:11px;color:#aab2df;margin:8px 0}.si-stat b{color:#fff;text-align:right}' +
      '.si-bar{height:11px;border-radius:6px;background:#12122e;overflow:hidden;border:1px solid rgba(255,255,255,.12)}' +
      '.si-bar i{display:block;height:100%;width:0;border-radius:6px;background:linear-gradient(90deg,rgba(255,255,255,.05),var(--ac));box-shadow:0 0 12px var(--ac);transition:width .9s cubic-bezier(.2,.8,.2,1)}' +
      '.si-h{margin:14px 0 6px;font-size:11px;letter-spacing:3px;color:#ff64d8}.si-ab{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px}' +
      '.si-ab div{padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);font-size:10px;color:#cfd6ff;line-height:1.5}.si-ab b{display:block;color:var(--ac);font-size:11px;margin-bottom:2px}';
    document.head.appendChild(css);
  })();
  let infoEl = null, infoRaf = 0;
  const hEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  function closeInfo() { cancelAnimationFrame(infoRaf); if (infoEl) infoEl.classList.add('hidden'); }
  function openInfo(sh) {
    const area = document.querySelector('.game-area'); if (!area) return;
    if (!infoEl) { infoEl = hEl('div', 'si-ov hidden'); area.appendChild(infoEl); infoEl.addEventListener('click', e => { if (e.target === infoEl) closeInfo(); }); }
    const info = SHIP_INFO[sh.id] || { tag: 'SHIP', ab: [] }, ac = sh.stroke;
    infoEl.textContent = ''; infoEl.style.setProperty('--ac', ac);
    const card = hEl('div', 'si-card'), x = hEl('button', 'si-x', '✕'), art = hEl('div', 'si-art'), cvp = hEl('canvas'), right = hEl('div');
    x.type = 'button'; x.addEventListener('click', closeInfo); cvp.width = 250; cvp.height = 230;
    art.appendChild(cvp); art.appendChild(hEl('div', 'si-tag', sh.legend ? '★ LEGENDARY ★' : 'SHIP'));
    right.appendChild(hEl('div', 'si-name', sh.name)); right.appendChild(hEl('div', 'si-tag', info.tag));
    const bars = [];
    [['LIVES', 5 + sh.lives, STAT_REF.lives, String(5 + sh.lives)], ['SPEED', sh.spd, STAT_REF.spd, pct(sh.spd)], ['DAMAGE', sh.dmg, STAT_REF.dmg, pct(sh.dmg)], ['FIRE RATE', sh.rate, STAT_REF.rate, pct(sh.rate)], ['BOMBS', 3 + sh.bombs, STAT_REF.bombs, String(3 + sh.bombs)]].forEach(([l, v, ref, label]) => {
      const row = hEl('div', 'si-stat'), bar = hEl('div', 'si-bar'), fill = hEl('i');
      bar.appendChild(fill); row.appendChild(hEl('span', '', l)); row.appendChild(bar); row.appendChild(hEl('b', '', label)); right.appendChild(row); bars.push([fill, clamp(v / ref, 0.05, 1)]);
    });
    right.appendChild(hEl('div', 'si-h', 'ABILITIES')); const ab = hEl('div', 'si-ab');
    info.ab.forEach(([n, d]) => { const c = hEl('div'); c.appendChild(hEl('b', '', n)); c.appendChild(document.createTextNode(d)); ab.appendChild(c); });
    right.appendChild(ab); card.appendChild(x); card.appendChild(art); card.appendChild(right); infoEl.appendChild(card); infoEl.classList.remove('hidden');
    setTimeout(() => bars.forEach(([f, v]) => { f.style.width = Math.round(v * 100) + '%'; }), 60);
    const g = cvp.getContext('2d'), sc = sh.prev || 2.5;
    cancelAnimationFrame(infoRaf);
    const loop = () => {
      g.clearRect(0, 0, 250, 230); const r = g.createRadialGradient(125, 130, 10, 125, 130, 120); r.addColorStop(0, ac + '55'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 250, 230);
      g.save(); g.translate(125, 120 + Math.sin(tk * 0.05) * 4); g.rotate(Math.sin(tk * 0.03) * 0.05); g.scale(sc, sc); paintShip(g, sh, rand(20, 36)); g.restore();
      infoRaf = requestAnimationFrame(loop);
    };
    loop();
  }
  window.addEventListener('keydown', e => { if (e.code === 'Escape' && infoEl && !infoEl.classList.contains('hidden')) { e.stopImmediatePropagation(); closeInfo(); } }, true);
  const _refreshShop3 = refreshShop;
  refreshShop = function () {
    const idx = SHIPS.indexOf(DL), hide = !save.ships.darklegend && idx >= 0;
    if (hide) SHIPS.splice(idx, 1);
    try { _refreshShop3(); } finally { if (hide) SHIPS.splice(idx, 0, DL); }
    if (shopTab !== 'ships') return;
    const box = $('shop-list'); if (!box) return;
    Array.prototype.forEach.call(box.children, row => {
      const lead = row.children[0], icon = lead && lead.children[0], info = lead && lead.children[lead.children.length - 1], nm = info && info.children[0];
      if (!nm || !icon) return;
      const sh = SHIPS.find(s => nm.textContent.startsWith(s.name)); if (!sh) return;
      const pic = hEl('div'), q = hEl('button', '', '?');
      pic.style.position = 'relative'; pic.style.flex = 'none'; q.type = 'button'; q.title = 'Ship info';
      q.style.cssText = 'position:absolute;top:-8px;left:-8px;width:24px;height:24px;min-width:0;padding:0;border-radius:50%;font-size:13px;line-height:1;z-index:2';
      q.addEventListener('click', e => { e.stopPropagation(); openInfo(sh); });
      lead.insertBefore(pic, icon); pic.appendChild(icon); pic.appendChild(q);
    });
  };

  // ---------- abilities ----------
  const dl = { nuke: 0, laser: 0, god: 0, w: null, wHit: false, lz: 0, gd: 0, tp: 0, shT: 0, healT: 0, bombT: 0, baseDmg: 1.5 };
  const isDL = () => save.ship === 'darklegend';
  function fireNuke() {
    dl.nuke = 0; dl.wHit = false; dl.w = { r: 20, max: 1400 }; shake = Math.max(shake, 24); flash = Math.max(flash, 8); toast = { t: 100, s: 'NUCLEAR BOMB' };
    rings.push({ x: P.x, y: P.y, r: 6, max: 360, col: '#ff2a3a', life: 1 }); boom(P.x, P.y, '#3aa0ff', 36);
  }
  function fireLaser() { dl.laser = 0; dl.lz = 190; toast = { t: 90, s: 'LASER BEAM' }; shake = Math.max(shake, 8); }
  function fireGod() { dl.god = 0; dl.gd = 300; toast = { t: 100, s: 'GOD MODE' }; boom(P.x, P.y, '#ff2a3a', 30); }
  function dlTick(dt) {
    const k = 1.5 * dt; // Infinity Energy: faster recharge
    dl.nuke = Math.min(1, dl.nuke + k / 1500); dl.laser = Math.min(1, dl.laser + k / 1200); dl.god = Math.min(1, dl.god + k / 2100);
    dl.shT += dt; dl.healT += dt; dl.bombT += dt; dl.tp = Math.max(0, dl.tp - dt);
    T.triple = Math.max(T.triple, 5); T.magnet = Math.max(T.magnet, 5); // Triple Shot + Magnet are always on
    if (dl.shT >= 1500) { dl.shT = 0; T.shield = Math.max(T.shield, 240); toast = { t: 80, s: 'DARK SHIELD' }; }
    if (dl.healT >= 2400) { dl.healT = 0; if (lives < 9) { lives++; hud(); toast = { t: 80, s: 'AUTO HEAL' }; } }
    if (dl.bombT >= 1200) { dl.bombT = 0; if (bombs < 9) { bombs++; hud(); } }
    if (dl.gd > 0) { dl.gd -= dt; T.shield = Math.max(T.shield, 3); P.dmg = dl.baseDmg * 2; if (dl.gd <= 0) { dl.gd = 0; P.dmg = dl.baseDmg; } }
    if (!dl.w && dl.nuke >= 1 && (keys.KeyC || enemies.length >= 4 || boss || ebul.length > 30)) fireNuke();
    if (dl.lz <= 0 && dl.laser >= 1 && (keys.KeyV || boss || enemies.length >= 3)) fireLaser();
    if (dl.gd <= 0 && dl.god >= 1 && (keys.KeyG || lives <= 2)) fireGod();
    if (dl.w) {
      const w = dl.w; w.r += 18 * dt;
      for (const e of enemies) if (!e.dead && dist(e, { x: P.x, y: P.y }) <= w.r + e.r) killEnemy(e);
      for (const b of ebul) if (!b.dead && dist(b, P) <= w.r) b.dead = true;
      if (boss && !dl.wHit && dist(boss, P) <= w.r + boss.r) { dl.wHit = true; boss.hp -= 300; boss.flash = 8; boom(boss.x, boss.y, '#ff2a3a', 30); }
      if (w.r >= w.max) dl.w = null;
    }
    if (dl.lz > 0) {
      dl.lz -= dt; if (dl.lz < 0) dl.lz = 0; shake = Math.max(shake, 3);
      for (const e of enemies) if (!e.dead && e.y < P.y && Math.abs(e.x - P.x) < e.r + 34) { e.hp -= 1.2 * dt; e.flash = 3; if (e.hp <= 0) killEnemy(e); }
      for (const b of ebul) if (!b.dead && b.y < P.y && Math.abs(b.x - P.x) < 34) b.dead = true;
      if (boss && boss.y < P.y && Math.abs(boss.x - P.x) < boss.r + 34) { boss.hp -= 3 * dt; boss.flash = 2; }
    }
  }
  window.addEventListener('keydown', e => {
    if (!isDL() || st !== 'playing' || e.repeat) return;
    const pk = { KeyC: ['NUKE', dl.nuke, 1500], KeyV: ['LASER', dl.laser, 1200], KeyG: ['GOD MODE', dl.god, 2100] }[e.code];
    if (pk && pk[1] < 1) toast = { t: 50, s: pk[0] + ' RECHARGING ' + Math.ceil((1 - pk[1]) * pk[2] / 1.5 / 60) + 's' };
  });
  const _resetGame4 = resetGame;
  resetGame = function () { _resetGame4(); dl.nuke = 0; dl.laser = 0; dl.god = 0; dl.w = null; dl.lz = 0; dl.gd = 0; dl.tp = 0; dl.shT = 0; dl.healT = 0; dl.bombT = 0; };
  const _applyShop3 = applyShop;
  applyShop = function () { _applyShop3(); if (isDL()) { T.shield = Math.max(T.shield, 600); dl.baseDmg = P.dmg; } };
  const _hurt3 = hurt;
  hurt = function () { // Teleport: phase away from a hit every 20 s
    if (isDL() && dl.tp <= 0 && T.shield <= 0 && T.inv <= 0 && st === 'playing') {
      dl.tp = 1200; const dir = Math.random() < 0.5 ? -1 : 1; boom(P.x, P.y, '#3aa0ff', 24);
      P.x = clamp(P.x + dir * rand(200, 340), 50, W - 50); P.y = clamp(P.y - rand(0, 90), 120, H - 60); T.inv = 70;
      rings.push({ x: P.x, y: P.y, r: 6, max: 160, col: '#3aa0ff', life: 1 }); toast = { t: 80, s: 'PHASE TELEPORT' }; return;
    }
    _hurt3();
  };
  const _update4 = update;
  update = function (dt) { _update4(dt); if (st === 'playing' && isDL()) dlTick(dt); };
  const _drawPlayer2 = drawPlayer;
  drawPlayer = function () {
    _drawPlayer2();
    if (!isDL() || (st !== 'playing' && st !== 'paused')) return;
    ctx.save(); ctx.translate(P.x, P.y); ctx.globalCompositeOperation = 'lighter';
    const god = dl.gd > 0, a = 0.18 + 0.1 * Math.sin(tk * 0.1) + (god ? 0.25 : 0), g = ctx.createRadialGradient(0, 0, 10, 0, 0, god ? 130 : 105);
    g.addColorStop(0, `rgba(255,40,70,${a})`); g.addColorStop(0.6, `rgba(40,120,255,${a * 0.6})`); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 130, 0, 6.283); ctx.fill();
    ctx.lineWidth = 2; ctx.setLineDash([10, 12]); ctx.strokeStyle = '#ff2a3a'; ctx.lineDashOffset = -tk; ctx.beginPath(); ctx.arc(0, 0, 70, 0, 6.283); ctx.stroke();
    ctx.strokeStyle = '#3aa0ff'; ctx.lineDashOffset = tk * 1.3; ctx.beginPath(); ctx.arc(0, 0, 84, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
    for (let i = 0; i < 4; i++) { const an = tk * 0.04 + i * 1.5708; ctx.fillStyle = i % 2 ? '#ff6a7a' : '#7ac0ff'; ctx.beginPath(); ctx.arc(Math.cos(an) * 84, Math.sin(an) * 84, 4, 0, 6.283); ctx.fill(); }
    ctx.restore();
    if (tk % 2 === 0 && parts.length < gfx.pcap - 30) for (const ox of [-26, -13, 0, 13, 26]) parts.push({ x: P.x + ox * 1.45 * 0.7, y: P.y + 34, vx: rand(-0.3, 0.3), vy: rand(2, 4), life: 16, max: 16, s: 2.8, col: '#4aa8ff' });
  };
  const _draw4 = draw;
  draw = function () {
    _draw4();
    if (st !== 'playing' && st !== 'paused') return;
    if (dl.w) { const w = dl.w, a = clamp(1 - w.r / w.max, 0.15, 1); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a; [[40, 'rgba(255,40,70,0.35)'], [18, 'rgba(60,150,255,0.7)'], [5, '#ffffff']].forEach(([lw, c]) => { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(P.x, P.y, w.r, 0, 6.283); ctx.stroke(); }); ctx.restore(); }
    if (dl.lz > 0 && isDL()) {
      const k = Math.min(1, dl.lz / 20), fl = 0.8 + Math.random() * 0.2;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = k;
      [[76, 'rgba(255,40,70,0.25)'], [44, 'rgba(60,140,255,0.45)'], [16, 'rgba(255,255,255,' + fl + ')']].forEach(([w, c]) => { ctx.fillStyle = c; ctx.fillRect(P.x - w / 2, 0, w, P.y - 30); }); ctx.restore();
    }
    if (isDL()) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.font = '10px Orbitron, Arial';
      [['NUKE [C]', dl.nuke, '#ff2a3a', -220], ['LASER [V]', dl.laser, '#3aa0ff', -70], ['GOD [G]', dl.god, '#ffd34d', 80]].forEach(([l, v, c, ox]) => {
        const x = W / 2 + ox; ctx.fillStyle = '#18082a'; ctx.fillRect(x, H - 24, 140, 7); ctx.fillStyle = v >= 1 ? '#ffffff' : c; ctx.fillRect(x, H - 24, 140 * v, 7);
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1; ctx.strokeRect(x, H - 24, 140, 7); ctx.fillStyle = v >= 1 ? '#ffffff' : '#cfd6ff'; ctx.fillText(v >= 1 ? l + ' READY' : l, x + 70, H - 29);
      });
      ctx.restore();
    }
  };


  makeStars(); resetGame();
  sanitizeShop(); applySettings(); showMenu();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
})();