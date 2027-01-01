/* RED HUNT — arcade run & gun (HTML5 canvas)
 * Sprites extracted from the animation boards with tools/extract_sprites.py.
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants & utilities
  // ---------------------------------------------------------------------------
  const W = 480;
  const H = 640;
  const WORLD_H = 2600;
  const DIRS8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const rand = (a, b) => a + Math.random() * (b - a);

  // angle: radians, 0 = east, positive clockwise on screen (y down)
  function dir8FromAngle(a) {
    let deg = (a * 180) / Math.PI % 360;
    if (deg < 0) deg += 360;
    const idx = Math.round(deg / 45) % 8; // 0=E 1=SE 2=S 3=SW 4=W 5=NW 6=N 7=NE
    return (idx + 2) % 8;                 // index into DIRS8
  }

  // ---------------------------------------------------------------------------
  // Canvas
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;

  // ---------------------------------------------------------------------------
  // Assets
  // ---------------------------------------------------------------------------
  const sprites = {};
  const SPRITE_NAMES = [];
  for (const d of DIRS8) {
    SPRITE_NAMES.push(
      `p1_walk_${d}`, `p1_swim_${d}`,
      `enemy_infantry_${d}`, `enemy_bazooka_${d}`, `enemy_officer_${d}`,
      `p1_tank_hull_${d}`, `p1_tank_turret_${d}`,
      `enemy_tank_hull_${d}`, `enemy_tank_turret_${d}`,
      `heli_${d}`, `pillbox_${d}`,
    );
  }
  SPRITE_NAMES.push(
    'frogman_2', 'telegraph_deep', 'telegraph_shallow',
    'wreck_damaged', 'wreck_destroyed', 'shadow_n',
    'pillbox_damaged', 'pillbox_destroyed',
    'bunker_intact', 'bunker_damaged', 'bunker_destroyed',
    'skull_dormant', 'skull_active', 'skull_destroyed',
    'obstacle_sandbags', 'obstacle_wood_fence', 'obstacle_hedgehog',
    'obstacle_steel_gate', 'obstacle_crate', 'obstacle_pow', 'obstacle_gas',
    'obstacle_pwr_l', 'obstacle_pwr_f', 'obstacle_pwr_b', 'obstacle_ammo_box',
    'obstacle_gold_medal',
    'colonel_cook', 'hit_flash_red',
  );

  let assetsReady = false;
  let assetsTotal = SPRITE_NAMES.length + 1;
  let assetsLoaded = 0;

  function trackAsset() {
    assetsLoaded++;
    if (assetsLoaded >= assetsTotal) assetsReady = true;
  }

  for (const name of SPRITE_NAMES) {
    const img = new Image();
    img.src = `assets/sprites/${name}.png`;
    img.onload = trackAsset;
    img.onerror = trackAsset;
    sprites[name] = img;
  }
  const titleImg = new Image();
  titleImg.src = 'assets/title_screen.jpg';
  titleImg.onload = trackAsset;
  titleImg.onerror = trackAsset;

  // Tinted variants (wrecks, hit flash) cached on first use.
  const tintCache = new Map();
  function tinted(name, color) {
    const key = name + color;
    if (tintCache.has(key)) return tintCache.get(key);
    const img = sprites[name];
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    tintCache.set(key, c);
    return c;
  }

  // Draw a sprite with its feet (or center) anchored at (x, y).
  function drawSprite(name, x, y, targetH, anchor = 'feet', imgOverride = null, alpha = 1) {
    const img = imgOverride || sprites[name];
    if (!img || !img.width) return;
    const scale = targetH / img.height;
    const w = img.width * scale;
    const h = targetH;
    const dx = x - w / 2;
    const dy = anchor === 'feet' ? y - h : y - h / 2;
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * alpha;
    ctx.drawImage(img, dx, dy, w, h);
    ctx.globalAlpha = prevAlpha;
  }

  function shadow(x, y, rx, ry = rx * 0.45, alpha = 0.35) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Sound (procedural WebAudio)
  // ---------------------------------------------------------------------------
  const sound = {
    ctx: null,
    muted: false,
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    blip(freq0, freq1, dur, type = 'square', vol = 0.08) {
      if (this.muted) return;
      this.ensure();
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq0, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(freq1, 1), t + dur);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    },
    noise(dur, vol = 0.15) {
      if (this.muted) return;
      this.ensure();
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, t);
      src.connect(gain).connect(this.ctx.destination);
      src.start(t);
    },
    shoot() { this.blip(900, 300, 0.07); },
    eshoot() { this.blip(400, 150, 0.09, 'sawtooth', 0.05); },
    cannon() { this.blip(180, 50, 0.25, 'square', 0.12); this.noise(0.15, 0.1); },
    boom(big = false) { this.noise(big ? 0.5 : 0.25, big ? 0.25 : 0.15); this.blip(120, 40, big ? 0.4 : 0.2, 'sawtooth', 0.1); },
    hit() { this.blip(300, 80, 0.15, 'square', 0.1); },
    pickup() { this.blip(500, 1000, 0.12, 'square', 0.07); },
    death() { this.blip(400, 40, 0.6, 'sawtooth', 0.12); },
  };

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  const keys = new Set();
  const mouse = { x: W / 2, y: H / 2, down: false, active: false };

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    sound.ensure();
    if (e.code === 'Enter') onConfirm();
    if (e.code === 'KeyP' && game.state === 'play') game.paused = !game.paused;
    if (e.code === 'KeyM') sound.muted = !sound.muted;
    if (e.code === 'KeyF' && game.state === 'play') tryDismount();
    if (e.code === 'KeyG' && game.state === 'play') throwGrenade();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) * (W / r.width);
    mouse.y = (e.clientY - r.top) * (H / r.height);
    mouse.active = true;
  });
  canvas.addEventListener('mousedown', (e) => {
    sound.ensure();
    if (e.button === 0) {
      mouse.down = true;
      onConfirm();
    } else if (e.button === 2 && game.state === 'play') {
      throwGrenade();
    }
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) mouse.down = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function onConfirm() {
    if (game.state === 'title') startGame();
    else if (game.state === 'gameover' || game.state === 'win') startGame();
  }

  function moveVector() {
    let dx = 0;
    let dy = 0;
    if (keys.has('KeyA') || keys.has('KeyQ') || keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
    if (keys.has('KeyW') || keys.has('KeyZ') || keys.has('ArrowUp')) dy -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
    if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
    return { dx, dy };
  }

  // ---------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------
  const game = {
    state: 'title', // title | play | dying | gameover | win
    paused: false,
    time: 0,
    score: 0,
    hiScore: Number(localStorage.getItem('redhunt_hi') || 0),
    lives: 3,
    camY: WORLD_H - H,
    shake: 0,
  };

  let player = null;
  let tank = null;
  let enemies = [];
  let bullets = [];
  let grenades = [];
  let explosions = [];
  let pickups = [];
  let obstacles = [];
  let floaters = [];
  let colonel = null;
  let skull = null;
  let checkpoint = { x: 240, y: 2480 };
  let waterRects = [];
  let message = { text: '', t: 0 };

  function say(text, t = 2) {
    message = { text, t };
  }

  function addScore(n, x, y) {
    game.score += n;
    if (game.score > game.hiScore) {
      game.hiScore = game.score;
      localStorage.setItem('redhunt_hi', String(game.hiScore));
    }
    if (x !== undefined) floaters.push({ x, y, text: `+${n}`, t: 1 });
  }

  // ---------------------------------------------------------------------------
  // Level
  // ---------------------------------------------------------------------------
  const WATER = { x: 0, y: 1580, w: W, h: 170 };

  function inWater(x, y) {
    return x >= WATER.x && x <= WATER.x + WATER.w && y >= WATER.y && y <= WATER.y + WATER.h;
  }

  function addObstacle(type, x, y, w, h, opts = {}) {
    obstacles.push({
      type, x, y, w, h,
      hp: opts.hp ?? 1,
      destructible: opts.destructible ?? false,
      blocksBullets: opts.blocksBullets ?? true,
      sprite: opts.sprite || `obstacle_${type}`,
      targetH: opts.targetH || h,
    });
  }

  function spawnEnemy(type, x, y) {
    const base = { type, x, y, r: 12, state: 'idle', cd: rand(0.5, 1.5), dir: 4, hitT: 0, dead: false };
    if (type === 'infantry') Object.assign(base, { hp: 2, speed: 42, range: 170, score: 100, sprite: 'enemy_infantry' });
    if (type === 'officer') Object.assign(base, { hp: 2, speed: 62, range: 150, score: 150, sprite: 'enemy_officer' });
    if (type === 'bazooka') Object.assign(base, { hp: 3, speed: 36, range: 260, score: 200, sprite: 'enemy_bazooka' });
    if (type === 'frogman') Object.assign(base, { hp: 2, speed: 50, range: 160, score: 150, sprite: 'frogman_2', water: true });
    enemies.push(base);
  }

  function spawnPillbox(x, y, dir = 4) {
    enemies.push({
      type: 'pillbox', x, y, r: 20, hp: 6, state: 'idle', cd: rand(1, 2),
      dir, hitT: 0, dead: false, score: 300, static: true,
    });
  }

  function spawnEnemyTank(x, y) {
    enemies.push({
      type: 'etank', x, y, r: 22, hp: 10, state: 'idle', cd: rand(1.5, 2.5),
      hullDir: 4, turretDir: 4, hitT: 0, dead: false, score: 500, speed: 26,
    });
  }

  function spawnHeli(x, y) {
    enemies.push({
      type: 'heli', x, y, r: 22, hp: 5, state: 'idle', cd: 2,
      hitT: 0, dead: false, score: 400, salvo: 0,
    });
  }

  function addPickup(type, x, y) {
    pickups.push({ type, x, y, r: 14, sprite: `obstacle_${type}`, t: 0 });
  }

  function buildLevel() {
    enemies = []; bullets = []; grenades = []; explosions = []; pickups = [];
    obstacles = []; floaters = [];
    waterRects = [WATER];

    // Friendly tank + pickups near the start.
    tank = { x: 360, y: 2200, r: 20, hullDir: 0, turretDir: 2, fuel: 100, hp: 100, state: 'idle', cd: 0 };
    addPickup('gas', 400, 2200);
    addPickup('pow', 200, 2250);
    addObstacle('sandbags', 120, 2350, 70, 30, { hp: 3, destructible: true });
    addObstacle('crate', 300, 2280, 26, 26, { destructible: true });
    addObstacle('crate', 332, 2292, 26, 26, { destructible: true });

    spawnEnemy('infantry', 100, 2100);
    spawnEnemy('infantry', 380, 2050);
    spawnEnemy('infantry', 240, 1950);
    spawnEnemy('infantry', 150, 1850);
    addPickup('pwr_f', 90, 1900);
    addObstacle('wood_fence', 250, 1800, 60, 24, { destructible: true });

    // River crossing.
    spawnEnemy('frogman', 140, 1660);
    spawnEnemy('frogman', 340, 1690);
    addPickup('ammo_box', 400, 1560);
    spawnPillbox(60, 1500, 2);

    spawnEnemy('officer', 120, 1450);
    spawnEnemy('officer', 360, 1420);
    addPickup('pwr_l', 240, 1380);
    spawnEnemy('bazooka', 240, 1300);
    spawnEnemy('bazooka', 100, 1150);
    spawnEnemyTank(140, 1050);
    spawnHeli(240, 1100);
    addPickup('pwr_b', 120, 1120);
    spawnPillbox(420, 980, 6);
    spawnPillbox(60, 800, 2);
    addObstacle('hedgehog', 300, 900, 30, 30, { hp: 4, destructible: true });
    addObstacle('sandbags', 200, 760, 70, 30, { hp: 3, destructible: true });
    addPickup('gold_medal', 420, 700);

    // Fortress.
    obstacles.push({ type: 'wall', x: 0, y: 520, w: 185, h: 36, hp: Infinity, destructible: false, blocksBullets: true, sprite: null });
    obstacles.push({ type: 'wall', x: 295, y: 520, w: 185, h: 36, hp: Infinity, destructible: false, blocksBullets: true, sprite: null });
    addObstacle('steel_gate', 240, 538, 96, 56, { hp: 8, destructible: true, targetH: 56 });
    obstacles.push({ type: 'bunker', x: 60, y: 470, w: 110, h: 60, hp: Infinity, destructible: false, blocksBullets: true, sprite: 'bunker_intact', targetH: 60 });
    obstacles.push({ type: 'bunker', x: 420, y: 470, w: 110, h: 60, hp: Infinity, destructible: false, blocksBullets: true, sprite: 'bunker_damaged', targetH: 60 });
    addPickup('pow', 240, 600);

    skull = { x: 240, y: 350, r: 46, hp: 40, state: 'dormant', cd: 2, t: 0, dead: false };
    colonel = { x: 240, y: 230, r: 14, rescued: false };

    checkpoint = { x: 240, y: 2480 };
  }

  // ---------------------------------------------------------------------------
  // Player
  // ---------------------------------------------------------------------------
  function makePlayer(x, y) {
    return {
      x, y, r: 10, hp: 100, lives: game.lives,
      dir: 0, moveDir: 4, state: 'onfoot', // onfoot | ontank | dying
      fireCd: 0, grenadeCd: 0, grenades: 3, grenadeRecharge: 0,
      invuln: 2, hitT: 0, deadT: 0,
      pwrL: 0, pwrF: 0, pwrB: 0,
      walkPhase: 0,
    };
  }

  function startGame() {
    game.state = 'play';
    game.paused = false;
    game.score = 0;
    game.lives = 3;
    game.camY = WORLD_H - H;
    mouse.down = false;
    buildLevel();
    player = makePlayer(240, 2480);
    say('MISSION : ÉLIMINER LE CRÂNE ET SAUVER LE COLONEL', 4);
  }

  function hurtPlayer(dmg) {
    if (player.state !== 'onfoot' || player.invuln > 0 || game.state !== 'play') return;
    player.hp -= dmg;
    player.hitT = 0.25;
    sound.hit();
    game.shake = 6;
    if (player.hp <= 0) {
      player.state = 'dying';
      player.deadT = 1.4;
      sound.death();
      game.state = 'dying';
    }
  }

  function respawn() {
    game.lives--;
    if (game.lives <= 0) {
      game.state = 'gameover';
      return;
    }
    player = makePlayer(checkpoint.x, checkpoint.y);
    player.invuln = 2.5;
    game.state = 'play';
    say(`IL RESTE ${game.lives} VIE(S)`, 2);
  }

  function playerFire() {
    if (player.fireCd > 0) return;
    const aim = aimAngle();
    const range = player.pwrL > 0 ? 430 : 280;
    const speed = 460;
    const spread = player.pwrF > 0 ? 0.09 : 0;
    for (const off of (spread ? [-spread, spread] : [0])) {
      bullets.push({
        x: player.x, y: player.y - 14,
        vx: Math.cos(aim + off) * speed, vy: Math.sin(aim + off) * speed,
        team: 'player', dmg: 1, type: 'bullet', life: range / speed, r: 3,
      });
    }
    player.fireCd = player.pwrF > 0 ? 0.14 : 0.16;
    sound.shoot();
  }

  function throwGrenade() {
    if (player.state !== 'onfoot' || player.grenadeCd > 0 || player.grenades <= 0) return;
    const aim = aimAngle();
    const d = 130;
    grenades.push({
      x0: player.x, y0: player.y - 10,
      x1: clamp(player.x + Math.cos(aim) * d, 10, W - 10),
      y1: clamp(player.y + Math.sin(aim) * d, 10, WORLD_H - 10),
      t: 0, dur: 0.65,
    });
    player.grenades--;
    player.grenadeCd = 0.8;
    player.grenadeRecharge = 5;
    sound.blip(300, 500, 0.1, 'triangle', 0.06);
  }

  function aimAngle() {
    if (player.state === 'ontank' && tank) {
      return Math.atan2(mouse.y + game.camY - tank.y, mouse.x - tank.x);
    }
    if (mouse.active) return Math.atan2(mouse.y + game.camY - (player.y - 14), mouse.x - player.x);
    const dirs = [[0, -1], [Math.SQRT1_2, -Math.SQRT1_2], [1, 0], [Math.SQRT1_2, Math.SQRT1_2],
      [0, 1], [-Math.SQRT1_2, Math.SQRT1_2], [-1, 0], [-Math.SQRT1_2, -Math.SQRT1_2]];
    const d = dirs[player.moveDir] || dirs[4];
    return Math.atan2(d[1], d[0]);
  }

  function tryDismount() {
    if (player.state !== 'ontank' || !tank) return;
    player.state = 'onfoot';
    player.x = clamp(tank.x + 34, 12, W - 12);
    player.y = tank.y;
    player.invuln = 1;
    tank.state = tank.fuel > 0 && tank.hp > 0 ? 'idle' : 'wreck';
    say('CHAR QUITTÉ', 1.2);
  }

  // ---------------------------------------------------------------------------
  // Combat helpers
  // ---------------------------------------------------------------------------
  function explode(x, y, radius, dmg, team) {
    explosions.push({ x, y, r: 6, maxR: radius, t: 0, dur: 0.45 });
    sound.boom(radius > 70);
    game.shake = Math.max(game.shake, radius > 70 ? 10 : 5);
    if (team === 'enemy') {
      if (player.state === 'onfoot' && dist(x, y, player.x, player.y) < radius + player.r) hurtPlayer(dmg);
      if (tank && tank.state !== 'wreck' && dist(x, y, tank.x, tank.y) < radius + 22) damageTank(dmg);
    } else {
      for (const e of enemies) {
        if (!e.dead && dist(x, y, e.x, e.y) < radius + e.r) damageEnemy(e, dmg);
      }
      if (skull && !skull.dead && dist(x, y, skull.x, skull.y) < radius + skull.r) damageSkull(dmg);
      for (const o of obstacles) {
        if (!o.dead && o.destructible && dist(x, y, o.x + o.w / 2, o.y + o.h / 2) < radius + Math.max(o.w, o.h) / 2) damageObstacle(o, dmg * 2);
      }
    }
  }

  function damageObstacle(o, dmg) {
    if (o.dead || !o.destructible) return;
    o.hp -= dmg;
    if (o.hp <= 0) {
      o.dead = true;
      addScore(100, o.x + o.w / 2, o.y);
      explode(o.x + o.w / 2, o.y + o.h / 2, 30, 0, 'player');
    }
  }

  function damageEnemy(e, dmg) {
    if (e.dead) return;
    e.hp -= dmg;
    e.hitT = 0.15;
    if (e.hp <= 0) {
      e.dead = true;
      addScore(e.score, e.x, e.y - 20);
      explode(e.x, e.y, e.type === 'etank' ? 55 : 26, 0, 'player');
      if (e.type === 'heli') {
        explosions.push({ x: e.x, y: e.y - 60, r: 6, maxR: 40, t: 0, dur: 0.5 });
      }
    }
  }

  function damageSkull(dmg) {
    if (skull.dead) return;
    skull.hp -= dmg;
    if (skull.hp <= 0) {
      skull.dead = true;
      addScore(3000, skull.x, skull.y - 40);
      for (let i = 0; i < 5; i++) {
        explosions.push({ x: skull.x + rand(-50, 50), y: skull.y + rand(-30, 30), r: 6, maxR: rand(30, 60), t: -i * 0.12, dur: 0.5 });
      }
      sound.boom(true);
      say('CRÂNE DÉTRUIT ! ATTEIGNEZ LE COLONEL COOK', 5);
    }
  }

  function damageTank(dmg) {
    if (!tank || tank.state === 'wreck') return;
    tank.hp -= dmg;
    if (tank.hp <= 0) wreckTank();
  }

  function wreckTank() {
    tank.state = 'wreck';
    tank.hp = 0;
    explode(tank.x, tank.y, 60, 0, 'player');
    if (player.state === 'ontank') {
      player.state = 'onfoot';
      player.x = clamp(tank.x + 34, 12, W - 12);
      player.y = tank.y;
      player.invuln = 1.5;
      hurtPlayer(30);
    }
    say('CHAR DÉTRUIT', 2);
  }

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------
  function update(dt) {
    game.time += dt;
    if (game.shake > 0) game.shake = Math.max(0, game.shake - dt * 30);
    if (message.t > 0) message.t -= dt;
    for (const f of floaters) { f.t -= dt; f.y -= dt * 30; }
    floaters = floaters.filter((f) => f.t > 0);

    if (game.state === 'dying') {
      player.deadT -= dt;
      updateEffects(dt);
      if (player.deadT <= 0) respawn();
      return;
    }
    if (game.state !== 'play' || game.paused) return;

    updatePlayer(dt);
    updateTank(dt);
    updateEnemies(dt);
    updateSkull(dt);
    updateBullets(dt);
    updateGrenades(dt);
    updatePickups(dt);
    updateEffects(dt);
    updateColonel();

    // Camera follows the player vertically.
    const targetCam = clamp(player.y - H * 0.62, 0, WORLD_H - H);
    game.camY += (targetCam - game.camY) * Math.min(1, dt * 6);

    // Checkpoints.
    if (player.y < 1500 && checkpoint.y > 1500) { checkpoint = { x: 240, y: 1500 }; say('POINT DE CONTRÔLE', 1.5); }
    if (player.y < 900 && checkpoint.y > 900) { checkpoint = { x: 240, y: 900 }; say('POINT DE CONTRÔLE', 1.5); }
  }

  function updateEffects(dt) {
    for (const b of bullets) b.life -= dt;
    bullets = bullets.filter((b) => b.life > 0);
    for (const e of explosions) e.t += dt;
    explosions = explosions.filter((e) => e.t < e.dur);
    for (const p of pickups) p.t += dt;
  }

  function updatePlayer(dt) {
    const p = player;
    p.invuln = Math.max(0, p.invuln - dt);
    p.hitT = Math.max(0, p.hitT - dt);
    p.fireCd = Math.max(0, p.fireCd - dt);
    p.grenadeCd = Math.max(0, p.grenadeCd - dt);
    p.pwrL = Math.max(0, p.pwrL - dt);
    p.pwrF = Math.max(0, p.pwrF - dt);
    p.pwrB = Math.max(0, p.pwrB - dt);
    if (p.grenades < 3) {
      p.grenadeRecharge -= dt;
      if (p.grenadeRecharge <= 0) { p.grenades++; p.grenadeRecharge = 5; }
    }

    if (p.state === 'ontank') {
      p.x = tank.x;
      p.y = tank.y;
      if (mouse.down || keys.has('Space')) tankFire();
      return;
    }

    const { dx, dy } = moveVector();
    const swimming = inWater(p.x, p.y);
    const speed = (swimming ? 52 : 95);
    if (dx || dy) {
      p.x = clamp(p.x + dx * speed * dt, 10, W - 10);
      p.y = clamp(p.y + dy * speed * dt, 10, WORLD_H - 10);
      p.moveDir = dir8FromAngle(Math.atan2(dy, dx));
      p.walkPhase += dt * 8;
      collideObstacles(p);
    }
    p.dir = dir8FromAngle(aimAngle());

    if (mouse.down || keys.has('Space')) playerFire();

    // Automatic tank mount.
    if (tank && tank.state === 'idle' && dist(p.x, p.y, tank.x, tank.y) < 26) {
      p.state = 'ontank';
      tank.state = 'occupied';
      say('CHAR [IN] — F POUR DESCENDRE', 2);
      sound.pickup();
    }
  }

  function collideObstacles(ent) {
    for (const o of obstacles) {
      if (o.dead) continue;
      if (ent.x + ent.r > o.x && ent.x - ent.r < o.x + o.w && ent.y + ent.r > o.y && ent.y - ent.r < o.y + o.h) {
        // Push out along the smallest penetration axis.
        const penL = ent.x + ent.r - o.x;
        const penR = o.x + o.w - (ent.x - ent.r);
        const penT = ent.y + ent.r - o.y;
        const penB = o.y + o.h - (ent.y - ent.r);
        const m = Math.min(penL, penR, penT, penB);
        if (m === penL) ent.x = o.x - ent.r;
        else if (m === penR) ent.x = o.x + o.w + ent.r;
        else if (m === penT) ent.y = o.y - ent.r;
        else ent.y = o.y + o.h + ent.r;
      }
    }
  }

  function tankFire() {
    if (!tank || tank.state !== 'occupied' || tank.cd > 0 || tank.fuel <= 0) return;
    const aim = Math.atan2(mouse.y + game.camY - tank.y, mouse.x - tank.x);
    tank.turretDir = dir8FromAngle(aim);
    bullets.push({
      x: tank.x + Math.cos(aim) * 26, y: tank.y + Math.sin(aim) * 26,
      vx: Math.cos(aim) * 300, vy: Math.sin(aim) * 300,
      team: 'player', dmg: 4, type: 'shell', life: 1.4, r: 5,
    });
    tank.cd = 0.75;
    tank.fuel = Math.max(0, tank.fuel - 1.5);
    sound.cannon();
    game.shake = 4;
    if (tank.fuel <= 0) {
      say('CARBURANT VIDE', 2);
      wreckTank();
    }
  }

  function updateTank(dt) {
    if (!tank || tank.state === 'wreck') return;
    tank.cd = Math.max(0, tank.cd - dt);
    if (tank.state !== 'occupied') return;
    const { dx, dy } = moveVector();
    if (dx || dy) {
      tank.x = clamp(tank.x + dx * 68 * dt, 24, W - 24);
      tank.y = clamp(tank.y + dy * 68 * dt, 24, WORLD_H - 24);
      tank.hullDir = dir8FromAngle(Math.atan2(dy, dx));
      tank.fuel = Math.max(0, tank.fuel - dt * 1.6);
      collideObstacles(tank);
      if (tank.fuel <= 0) {
        say('CARBURANT VIDE', 2);
        wreckTank();
      }
    }
    if (mouse.active) tank.turretDir = dir8FromAngle(Math.atan2(mouse.y + game.camY - tank.y, mouse.x - tank.x));
  }

  function updateEnemies(dt) {
    const px = player.x;
    const py = player.y;
    for (const e of enemies) {
      if (e.dead) continue;
      e.hitT = Math.max(0, e.hitT - dt);
      const d = dist(e.x, e.y, px, py);
      const active = d < 460 && game.state === 'play';
      if (!active) continue;
      e.cd -= dt;

      if (e.type === 'pillbox') {
        e.dir = dir8FromAngle(Math.atan2(py - e.y, px - e.x));
        if (d < 330 && e.cd <= 0) {
          enemyShot(e.x, e.y - 10, Math.atan2(py - e.y, px - e.x), 'bullet', 190, 12);
          e.cd = 1.8;
        }
        continue;
      }

      if (e.type === 'etank') {
        const aim = Math.atan2(py - e.y, px - e.x);
        e.turretDir = dir8FromAngle(aim);
        if (d > 140) {
          const a = Math.atan2(py - e.y, px - e.x);
          e.x = clamp(e.x + Math.cos(a) * e.speed * dt, 24, W - 24);
          e.y = clamp(e.y + Math.sin(a) * e.speed * dt, 24, WORLD_H - 24);
          e.hullDir = dir8FromAngle(a);
        }
        if (d < 340 && e.cd <= 0) {
          enemyShot(e.x + Math.cos(aim) * 24, e.y + Math.sin(aim) * 24, aim, 'shell', 230, 20);
          e.cd = 2.6;
          sound.cannon();
        }
        continue;
      }

      if (e.type === 'heli') {
        // Keep distance, drift around the player, salvo of rockets.
        const aim = Math.atan2(py - e.y, px - e.x);
        const want = 190;
        const spd = d > want + 30 ? 60 : d < want - 30 ? -50 : 0;
        e.x = clamp(e.x + Math.cos(aim) * spd * dt + Math.sin(game.time * 0.8) * 20 * dt, 30, W - 30);
        e.y = clamp(e.y + Math.sin(aim) * spd * dt, 30, WORLD_H - 30);
        if (e.cd <= 0 && d < 380) {
          for (const off of [-0.18, 0, 0.18]) {
            enemyShot(e.x, e.y - 40, aim + off, 'rocket', 150, 22);
          }
          e.cd = 3;
          sound.cannon();
        }
        continue;
      }

      // Foot soldiers: approach until preferred range, then shoot.
      const aim = Math.atan2(py - e.y, px - e.x);
      e.dir = dir8FromAngle(aim);
      if (d > e.range) {
        e.x = clamp(e.x + Math.cos(aim) * e.speed * dt, 10, W - 10);
        e.y = clamp(e.y + Math.sin(aim) * e.speed * dt, 10, WORLD_H - 10);
      } else if (d < e.range * 0.55 && e.type === 'bazooka') {
        e.x = clamp(e.x - Math.cos(aim) * e.speed * dt, 10, W - 10);
        e.y = clamp(e.y - Math.sin(aim) * e.speed * dt, 10, WORLD_H - 10);
      }
      if (d < e.range + 40 && e.cd <= 0) {
        if (e.type === 'bazooka') {
          enemyShot(e.x, e.y - 14, aim, 'rocket', 140, 24);
          e.cd = 2.8;
        } else {
          enemyShot(e.x, e.y - 14, aim, 'bullet', 200, 10);
          e.cd = e.type === 'officer' ? 1.1 : 1.6;
        }
        sound.eshoot();
      }
    }
    enemies = enemies.filter((e) => !e.dead);
  }

  function enemyShot(x, y, angle, type, speed, dmg) {
    bullets.push({
      x, y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      team: 'enemy', dmg, type, life: 3, r: type === 'bullet' ? 3 : 5,
    });
  }

  function updateSkull(dt) {
    if (!skull || skull.dead) return;
    const d = dist(skull.x, skull.y, player.x, player.y);
    skull.cd -= dt;
    if (d > 520) { skull.state = 'dormant'; return; }
    if (skull.state === 'dormant' && skull.cd <= 0) {
      skull.state = 'telegraph';
      skull.t = 1;
    } else if (skull.state === 'telegraph') {
      skull.t -= dt;
      if (skull.t <= 0) {
        skull.state = 'fire';
        const aim = Math.atan2(player.y - skull.y, player.x - skull.x);
        for (const off of [-0.25, 0, 0.25]) {
          enemyShot(skull.x, skull.y, aim + off, 'fireball', 170, 18);
        }
        sound.cannon();
        skull.state = 'dormant';
        skull.cd = 2.4;
      }
    }
  }

  function updateBullets(dt) {
    for (const b of bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < 0 || b.x > W || b.y < 0 || b.y > WORLD_H) { b.life = 0; continue; }

      // Obstacles stop bullets.
      for (const o of obstacles) {
        if (o.dead || !o.blocksBullets) continue;
        if (b.x > o.x && b.x < o.x + o.w && b.y > o.y && b.y < o.y + o.h) {
          b.life = 0;
          if (o.destructible) damageObstacle(o, b.dmg);
          if (b.type !== 'bullet') explode(b.x, b.y, 34, b.dmg, b.team);
          break;
        }
      }
      if (b.life <= 0) continue;

      if (b.team === 'player') {
        for (const e of enemies) {
          if (e.dead) continue;
          const ey = e.type === 'heli' ? e.y - 60 : e.y - 10;
          if (dist(b.x, b.y, e.x, ey) < e.r + b.r + 6) {
            b.life = 0;
            if (b.type === 'bullet') damageEnemy(e, b.dmg);
            else explode(b.x, b.y, b.type === 'shell' ? 46 : 38, b.dmg * 6, 'player');
            break;
          }
        }
        if (b.life > 0 && skull && !skull.dead && dist(b.x, b.y, skull.x, skull.y) < skull.r + b.r) {
          b.life = 0;
          if (b.type === 'bullet') damageSkull(b.dmg);
          else explode(b.x, b.y, 46, b.dmg * 6, 'player');
        }
        // Gate / walls take damage from shells & rockets.
      } else {
        if (player.state === 'onfoot' && player.invuln <= 0 && dist(b.x, b.y, player.x, player.y - 10) < player.r + b.r + 4) {
          b.life = 0;
          if (b.type === 'bullet') hurtPlayer(b.dmg);
          else explode(b.x, b.y, 40, b.dmg, 'enemy');
          continue;
        }
        if (tank && tank.state !== 'wreck' && dist(b.x, b.y, tank.x, tank.y) < 22 + b.r) {
          b.life = 0;
          if (b.type === 'bullet') damageTank(Math.ceil(b.dmg / 2));
          else explode(b.x, b.y, 40, b.dmg, 'enemy');
        }
      }
    }
    bullets = bullets.filter((b) => b.life > 0);
  }

  function updateGrenades(dt) {
    for (const g of grenades) {
      g.t += dt;
      if (g.t >= g.dur) {
        g.done = true;
        const radius = player.pwrB > 0 ? 110 : 60;
        explode(g.x1, g.y1, radius, 90, 'player');
      }
    }
    grenades = grenades.filter((g) => !g.done);
  }

  function updatePickups(dt) {
    for (const p of pickups) {
      if (p.dead) continue;
      if (player.state === 'onfoot' && dist(p.x, p.y, player.x, player.y) < p.r + player.r + 4) {
        p.dead = true;
        sound.pickup();
        applyPickup(p.type);
      }
    }
    pickups = pickups.filter((p) => !p.dead);
  }

  function applyPickup(type) {
    switch (type) {
      case 'pow': addScore(500, player.x, player.y - 30); say('SUPPLY +500', 1.2); break;
      case 'gold_medal':
        game.lives++;
        say('1UP !', 1.5);
        break;
      case 'ammo_box':
        player.grenades = 3;
        player.hp = Math.min(100, player.hp + 30);
        say('MUNITIONS + SOINS', 1.5);
        break;
      case 'gas':
        if (tank && tank.state !== 'wreck') { tank.fuel = 100; tank.hp = 100; say('CARBURANT PLEIN', 1.5); }
        else addScore(250, player.x, player.y - 30);
        break;
      case 'pwr_l': player.pwrL = 20; say('[L] PORTÉE LONGUE 20s', 1.5); break;
      case 'pwr_f': player.pwrF = 20; say('[F] TIR DOUBLE 20s', 1.5); break;
      case 'pwr_b': player.pwrB = 20; say('[B] GRAND EXPLOSION 20s', 1.5); break;
    }
  }

  function updateColonel() {
    if (!colonel || colonel.rescued || !skull || !skull.dead) return;
    if (dist(colonel.x, colonel.y, player.x, player.y) < 36) {
      colonel.rescued = true;
      game.state = 'win';
      addScore(5000);
      sound.pickup();
    }
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  function render() {
    ctx.save();
    if (game.shake > 0) ctx.translate(rand(-game.shake, game.shake), rand(-game.shake, game.shake));

    if (game.state === 'title') {
      renderTitle();
      ctx.restore();
      return;
    }

    renderWorld();
    renderHUD();

    if (game.paused) renderOverlay('PAUSE', 'P POUR REPRENDRE');
    if (game.state === 'gameover') renderOverlay('GAME OVER', `SCORE ${game.score} — ENTRÉE POUR REJOUER`);
    if (game.state === 'win') renderOverlay('MISSION ACCOMPLIE !', `COLONEL SAUVÉ — SCORE ${game.score} — ENTRÉE`);

    ctx.restore();
  }

  function renderTitle() {
    if (titleImg.width) {
      const scale = Math.max(W / titleImg.width, H / titleImg.height);
      const w = titleImg.width * scale;
      const h = titleImg.height * scale;
      ctx.drawImage(titleImg, (W - w) / 2, (H - h) / 2, w, h);
    } else {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, H - 118, W, 118);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'center';
    if (Math.floor(game.time * 2) % 2 === 0) ctx.fillText('CLICK OU ENTRÉE', W / 2, H - 74);
    ctx.font = '14px monospace';
    ctx.fillText('1 JOUEUR — BON CHANCE, COMMANDO', W / 2, H - 42);
    ctx.fillText(`HI-SCORE ${String(game.hiScore).padStart(6, '0')}`, W / 2, H - 20);
    ctx.textAlign = 'left';
  }

  function renderWorld() {
    const camY = game.camY;
    ctx.save();
    ctx.translate(0, -camY);

    renderTerrain(camY);

    for (const o of obstacles) {
      if (o.dead) continue;
      if (o.y + o.h < camY - 80 || o.y > camY + H + 80) continue;
      renderObstacle(o);
    }

    for (const p of pickups) {
      if (p.y < camY - 60 || p.y > camY + H + 60) continue;
      shadow(p.x, p.y + 8, 10, 4, 0.25);
      const blink = 0.75 + 0.25 * Math.sin(p.t * 6);
      drawSprite(p.sprite, p.x, p.y + 12, 26, 'feet', null, blink);
    }

    // Friendly tank.
    if (tank && tank.y > camY - 120 && tank.y < camY + H + 120) renderTank();

    // Colonel.
    if (colonel && !colonel.rescued && colonel.y > camY - 80 && colonel.y < camY + H + 80) {
      shadow(colonel.x, colonel.y, 12, 5);
      drawSprite('colonel_cook', colonel.x, colonel.y, 46);
      if (skull && skull.dead && Math.floor(game.time * 3) % 2 === 0) {
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('VIP', colonel.x, colonel.y - 52);
        ctx.textAlign = 'left';
      }
    }

    // Skull boss.
    if (skull && !skull.dead && skull.y > camY - 140 && skull.y < camY + H + 140) {
      shadow(skull.x, skull.y + 30, 60, 20, 0.4);
      const name = skull.state === 'telegraph' || skull.state === 'fire' ? 'skull_active' : 'skull_dormant';
      drawSprite(name, skull.x, skull.y + 30, 110, 'feet');
      // Boss HP bar.
      const bw = 160;
      ctx.fillStyle = '#000';
      ctx.fillRect(skull.x - bw / 2 - 2, skull.y - 96, bw + 4, 10);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(skull.x - bw / 2, skull.y - 94, bw * clamp(skull.hp / 40, 0, 1), 6);
    }

    // Enemies.
    for (const e of enemies) {
      if (e.dead) continue;
      if (e.y < camY - 140 || e.y > camY + H + 140) continue;
      renderEnemy(e);
    }

    // Player.
    renderPlayer();

    // Projectiles & effects.
    for (const b of bullets) renderBullet(b);
    for (const g of grenades) renderGrenade(g);
    for (const e of explosions) renderExplosion(e);

    for (const f of floaters) {
      ctx.globalAlpha = clamp(f.t, 0, 1);
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  function renderTerrain(camY) {
    // Ground.
    ctx.fillStyle = '#2c4a2c';
    ctx.fillRect(0, camY - 10, W, H + 20);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = Math.floor(camY / 32) * 32; y < camY + H + 32; y += 32) {
      for (let x = (y / 32) % 2 ? 0 : 16; x < W; x += 32) {
        ctx.fillRect(x, y, 14, 14);
      }
    }
    // Water.
    for (const w of waterRects) {
      if (w.y + w.h < camY - 20 || w.y > camY + H + 20) continue;
      ctx.fillStyle = '#1d4e89';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.5)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const yy = w.y + 14 + i * 28 + Math.sin(game.time * 2 + i) * 4;
        ctx.beginPath();
        for (let x = 0; x <= W; x += 20) {
          const y2 = yy + Math.sin(x * 0.05 + game.time * 3 + i) * 3;
          if (x === 0) ctx.moveTo(x, y2); else ctx.lineTo(x, y2);
        }
        ctx.stroke();
      }
    }
    // Fortress walls (concrete).
    for (const o of obstacles) {
      if (o.type === 'wall' && !o.dead && o.y > camY - 60 && o.y < camY + H + 60) {
        ctx.fillStyle = '#6b7280';
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.fillStyle = '#4b5563';
        for (let x = o.x; x < o.x + o.w; x += 24) ctx.fillRect(x, o.y, 2, o.h);
        ctx.fillRect(o.x, o.y + o.h / 2, o.w, 2);
      }
    }
  }

  function renderObstacle(o) {
    if (o.type === 'wall') return; // drawn in renderTerrain
    if (o.sprite === 'bunker_intact' || o.sprite === 'bunker_damaged') {
      drawSprite(o.sprite, o.x + o.w / 2, o.y + o.h, o.targetH, 'feet');
      return;
    }
    // Destructible props show damage by darkening.
    const img = sprites[o.sprite];
    if (!img || !img.width) return;
    shadow(o.x + o.w / 2, o.y + o.h - 4, o.w * 0.55, o.h * 0.25, 0.25);
    drawSprite(o.sprite, o.x + o.w / 2, o.y + o.h, o.targetH, 'feet');
    if (o.destructible && o.hp < (o.type === 'steel_gate' ? 8 : 3)) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#000';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.restore();
    }
  }

  function renderTank() {
    const blink = tank.state === 'idle' ? 0.65 + 0.35 * Math.sin(game.time * 5) : 1;
    shadow(tank.x, tank.y + 14, 26, 11, 0.4);
    if (tank.state === 'wreck') {
      drawSprite(`p1_tank_hull_${DIRS8[tank.hullDir]}`, tank.x, tank.y + 16, 52, 'feet',
        tinted(`p1_tank_hull_${DIRS8[tank.hullDir]}`, 'rgba(20,20,20,0.75)'));
      if (Math.floor(game.time * 4) % 2 === 0) {
        ctx.fillStyle = 'rgba(60,60,60,0.5)';
        ctx.beginPath();
        ctx.arc(tank.x + Math.sin(game.time * 3) * 6, tank.y - 24, 10, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    drawSprite(`p1_tank_hull_${DIRS8[tank.hullDir]}`, tank.x, tank.y + 16, 52, 'feet', null, blink);
    drawSprite(`p1_tank_turret_${DIRS8[tank.turretDir]}`, tank.x, tank.y + 16, 40, 'feet', null, blink);
    if (tank.state === 'idle') {
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('[IN]', tank.x, tank.y - 40);
      ctx.textAlign = 'left';
    }
  }

  function renderEnemy(e) {
    const flash = e.hitT > 0;
    if (e.type === 'pillbox') {
      shadow(e.x, e.y + 12, 22, 9, 0.35);
      const name = e.hp <= 2 ? 'pillbox_damaged' : `pillbox_${DIRS8[e.dir]}`;
      drawSprite(name, e.x, e.y + 14, 44, 'feet', flash ? tinted(name, 'rgba(255,0,0,0.6)') : null);
      return;
    }
    if (e.type === 'etank') {
      shadow(e.x, e.y + 14, 26, 11, 0.4);
      const hull = `enemy_tank_hull_${DIRS8[e.hullDir]}`;
      const turret = `enemy_tank_turret_${DIRS8[e.turretDir]}`;
      drawSprite(hull, e.x, e.y + 16, 52, 'feet', flash ? tinted(hull, 'rgba(255,0,0,0.6)') : null);
      drawSprite(turret, e.x, e.y + 16, 40, 'feet');
      return;
    }
    if (e.type === 'heli') {
      shadow(e.x, e.y, 24, 10, 0.3);
      const name = `heli_${DIRS8[dir8FromAngle(Math.atan2(player.y - e.y, player.x - e.x))]}`;
      drawSprite(name, e.x, e.y - 52, 56, 'feet', flash ? tinted(name, 'rgba(255,0,0,0.6)') : null);
      // Rotor blur.
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y - 96, 30 + Math.sin(game.time * 40) * 4, 5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }
    // Foot soldiers.
    shadow(e.x, e.y, 11, 4.5, 0.35);
    const name = e.type === 'frogman' ? 'frogman_2' : `${e.sprite}_${DIRS8[e.dir]}`;
    drawSprite(name, e.x, e.y, 44, 'feet', flash ? tinted(name, 'rgba(255,0,0,0.6)') : null);
  }

  function renderPlayer() {
    const p = player;
    if (!p) return;
    if (p.state === 'ontank') return; // drawn with the tank
    if (p.state === 'dying') {
      shadow(p.x, p.y, 12, 5);
      drawSprite('hit_flash_red', p.x, p.y, 44, 'feet', null, clamp(p.deadT, 0, 1));
      return;
    }
    if (p.invuln > 0 && Math.floor(game.time * 10) % 2 === 0) return; // blink
    const swimming = inWater(p.x, p.y);
    const set = swimming ? 'p1_swim' : 'p1_walk';
    shadow(p.x, p.y, 11, 4.5, 0.35);
    const img = p.hitT > 0 ? tinted(`${set}_${DIRS8[p.dir]}`, 'rgba(255,0,0,0.6)') : null;
    drawSprite(`${set}_${DIRS8[p.dir]}`, p.x, p.y, 44, 'feet', img);
  }

  function renderBullet(b) {
    if (b.type === 'bullet') {
      ctx.strokeStyle = b.team === 'player' ? '#fde047' : '#f87171';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - b.vx * 0.02, b.y - b.vy * 0.02);
      ctx.stroke();
      return;
    }
    const color = b.type === 'rocket' ? '#fb923c' : b.type === 'fireball' ? '#f87171' : '#e2e8f0';
    shadow(b.x, b.y + 6, 4, 2, 0.2);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r + 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.arc(b.x - b.vx * 0.015, b.y - b.vy * 0.015, b.r * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function renderGrenade(g) {
    const t = clamp(g.t / g.dur, 0, 1);
    const x = g.x0 + (g.x1 - g.x0) * t;
    const y = g.y0 + (g.y1 - g.y0) * t;
    const z = Math.sin(t * Math.PI) * 46;
    shadow(x, y, 5, 2.5, 0.3);
    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.arc(x, y - z, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(x, y - z - 4, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  function renderExplosion(e) {
    if (e.t < 0) return;
    const t = clamp(e.t / e.dur, 0, 1);
    const r = e.r + (e.maxR - e.r) * t;
    ctx.save();
    ctx.globalAlpha = 1 - t;
    const grad = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, r);
    grad.addColorStop(0, '#fef9c3');
    grad.addColorStop(0.4, '#fb923c');
    grad.addColorStop(1, 'rgba(127,29,29,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // HUD & overlays
  // ---------------------------------------------------------------------------
  function renderHUD() {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, 30);
    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = '#f87171';
    ctx.fillText(`1UP ${String(game.score).padStart(6, '0')}`, 8, 20);
    ctx.fillStyle = '#facc15';
    ctx.fillText(`HI ${String(game.hiScore).padStart(6, '0')}`, 170, 20);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`×${game.lives}`, W - 40, 20);

    // HP bar.
    const hp = player && player.state !== 'ontank' ? player.hp : (tank && tank.state !== 'wreck' ? tank.hp : 100);
    ctx.fillStyle = '#000';
    ctx.fillRect(8, 36, 124, 10);
    ctx.fillStyle = hp > 50 ? '#4ade80' : hp > 25 ? '#facc15' : '#ef4444';
    ctx.fillRect(9, 37, 122 * clamp(hp / 100, 0, 1), 8);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '10px monospace';
    ctx.fillText(player && player.state === 'ontank' ? 'CHAR' : 'VIE', 138, 45);

    // Power-up timers.
    let px = 8;
    const py = 54;
    ctx.font = 'bold 10px monospace';
    const powers = [
      ['L', player ? player.pwrL : 0, '#60a5fa'],
      ['F', player ? player.pwrF : 0, '#fb923c'],
      ['B', player ? player.pwrB : 0, '#f87171'],
    ];
    for (const [label, t, color] of powers) {
      ctx.fillStyle = t > 0 ? color : '#334155';
      ctx.fillRect(px, py, 22, 14);
      ctx.fillStyle = t > 0 ? '#000' : '#64748b';
      ctx.fillText(label, px + 7, py + 11);
      px += 26;
    }
    // Grenades.
    if (player) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`GRENADES ${'●'.repeat(player.grenades)}${'○'.repeat(3 - player.grenades)}`, px + 6, py + 11);
    }

    // Tank fuel gauge.
    if (tank && tank.state === 'occupied') {
      ctx.fillStyle = '#000';
      ctx.fillRect(8, H - 24, 164, 16);
      const bars = Math.ceil(tank.fuel / 100 * 12);
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = i < bars ? (tank.fuel > 30 ? '#4ade80' : '#ef4444') : '#1f2937';
        ctx.fillRect(11 + i * 13, H - 21, 10, 10);
      }
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '10px monospace';
      ctx.fillText('CARBURANT', 176, H - 12);
    }

    if (message.t > 0) {
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      const tw = ctx.measureText(message.text).width;
      ctx.fillRect(W / 2 - tw / 2 - 8, H - 58, tw + 16, 22);
      ctx.fillStyle = '#facc15';
      ctx.fillText(message.text, W / 2, H - 42);
      ctx.textAlign = 'left';
    }
  }

  function renderOverlay(title, sub) {
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(title, W / 2, H / 2 - 20);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '14px monospace';
    ctx.fillText(sub, W / 2, H / 2 + 20);
    ctx.textAlign = 'left';
  }

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!assetsReady) {
      ctx.fillStyle = '#04060a';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`CHARGEMENT… ${assetsLoaded}/${assetsTotal}`, W / 2, H / 2);
      ctx.textAlign = 'left';
    } else {
      update(dt);
      render();
    }
    requestAnimationFrame(frame);
  }

  buildLevel();
  player = makePlayer(240, 2480);
  requestAnimationFrame(frame);

  // Handle for automated tests / debugging.
  window.__redhunt = {
    get state() { return game.state; },
    get score() { return game.score; },
    get lives() { return game.lives; },
    get player() { return player; },
    get enemies() { return enemies; },
    get bullets() { return bullets; },
    get tank() { return tank; },
    get skull() { return skull; },
    get camY() { return game.camY; },
    get assetsReady() { return assetsReady; },
    start: startGame,
    hurt: hurtPlayer,
  };
})();
