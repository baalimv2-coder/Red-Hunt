/* Automated logic tests for js/game.js — no dependency, pure Node.
 * Runs the real game code against a stubbed DOM/canvas and drives the main
 * loop manually. Usage: node tools/test_game.js
 */
/* Node harness: runs the real js/game.js with stubbed DOM/canvas/Image. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REPO = require('path').join(__dirname, '..');

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function jpgSize(file) {
  const b = fs.readFileSync(file);
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xFF) { i++; continue; }
    const marker = b[i + 1];
    if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return { width: 1752, height: 2336 };
}

function makeCtx() {
  const gradient = { addColorStop() {} };
  const target = {
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient,
    measureText: (t) => ({ width: String(t).length * 8 }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      return () => {};
    },
    set(t, prop, value) { t[prop] = value; return true; },
  });
}

function makeCanvas() {
  const listeners = {};
  return {
    width: 480,
    height: 640,
    listeners,
    getContext: () => makeCtx(),
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 640 }),
  };
}

function createHarness() {
  const canvas = makeCanvas();
  const rafQueue = [];
  const winListeners = {};
  const store = new Map();
  let now = 0;

  class FakeImage {
    constructor() { this.width = 0; this.height = 0; this.onload = null; this.onerror = null; }
    set src(v) {
      this._src = v;
      const file = path.join(REPO, v);
      setImmediate(() => {
        try {
          const size = file.endsWith('.png') ? pngSize(file) : jpgSize(file);
          this.width = size.width;
          this.height = size.height;
          if (this.onload) this.onload();
        } catch (e) {
          if (this.onerror) this.onerror(e);
        }
      });
    }
    get src() { return this._src; }
  }

  const sandbox = {
    console,
    Image: FakeImage,
    document: {
      getElementById: () => canvas,
      createElement: () => makeCanvas(),
    },
    window: {
      addEventListener: (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); },
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { rafQueue.push(fn); },
    setImmediate,
    Math, JSON, Number, String, Object, Array, Map, Set, Promise,
  };
  sandbox.window.AudioContext = undefined;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const code = fs.readFileSync(path.join(REPO, 'js/game.js'), 'utf8');
  vm.runInContext(code, sandbox, { filename: 'game.js' });

  return {
    sandbox,
    canvas,
    winListeners,
    async flushAssets() {
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    },
    step(frames = 1, dtMs = 16) {
      for (let i = 0; i < frames; i++) {
        now += dtMs;
        const cb = rafQueue.shift();
        if (cb) cb(now);
      }
    },
    key(type, code) {
      for (const fn of winListeners[type] || []) fn({ code, preventDefault() {} });
    },
    mouse(type, x, y, button = 0) {
      for (const fn of canvas.listeners[type] || []) fn({ clientX: x, clientY: y, button, preventDefault() {} });
    },
    get RH() { return sandbox.window.__redhunt; },
  };
}



// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const results = [];
function check(name, cond) {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'} - ${name}`);
}

(async () => {
  const h = createHarness();
  await h.flushAssets();
  h.step(2);

  check('assets ready', h.RH.assetsReady === true);
  check('initial state title', h.RH.state === 'title');

  h.key('keydown', 'Enter');
  h.step(2);
  check('state play after Enter', h.RH.state === 'play');
  check('3 lives', h.RH.lives === 3);
  check('enemies spawned', h.RH.enemies.length >= 10);

  // Movement.
  const y0 = h.RH.player.y;
  h.key('keydown', 'KeyW');
  h.step(30);
  h.key('keyup', 'KeyW');
  check('player moves up with W', h.RH.player.y < y0 - 10);

  // Firing.
  h.key('keydown', 'Space');
  h.step(10);
  check('bullets fired with Space', h.RH.bullets.length > 0);
  h.key('keyup', 'Space');

  // Kill an enemy with aimed gunfire.
  const target = h.RH.enemies.find((e) => e.type === 'infantry');
  h.RH.player.x = target.x;
  h.RH.player.y = target.y + 120;
  h.RH.player.invuln = 999;
  h.step(90); // let the camera settle
  h.mouse('mousemove', target.x, target.y - h.RH.camY);
  h.key('keydown', 'Space');
  let killed = false;
  for (let i = 0; i < 240; i++) {
    h.step(1);
    if (target.dead) { killed = true; break; }
    if (h.RH.state !== 'play') break;
  }
  h.key('keyup', 'Space');
  check('enemy killed by gunfire', killed);
  check('score increased', h.RH.score > 0);

  // Grenade.
  const grenadesBefore = h.RH.player.grenades;
  h.key('keydown', 'KeyG');
  h.key('keyup', 'KeyG');
  h.step(2);
  check('grenade thrown', h.RH.player.grenades === grenadesBefore - 1);
  h.step(60);

  // Tank mount + cannon + dismount.
  h.RH.player.x = h.RH.tank.x;
  h.RH.player.y = h.RH.tank.y;
  h.step(2);
  check('mounted tank', h.RH.player.state === 'ontank' && h.RH.tank.state === 'occupied');
  h.key('keydown', 'Space');
  h.step(10);
  const shells = h.RH.bullets.filter((b) => b.type === 'shell' && b.team === 'player');
  check('tank cannon fires shells', shells.length > 0);
  h.key('keyup', 'Space');
  h.key('keydown', 'KeyF');
  h.key('keyup', 'KeyF');
  h.step(2);
  check('dismounted', h.RH.player.state === 'onfoot');

  // Death -> respawn.
  h.RH.player.invuln = 0;
  h.RH.hurt(200);
  h.step(2);
  check('state dying after lethal hit', h.RH.state === 'dying');
  h.step(120);
  check('respawn with 2 lives left', h.RH.state === 'play' && h.RH.lives === 2);

  // Drain lives -> game over.
  for (let i = 0; i < 4; i++) {
    if (h.RH.state === 'play') {
      h.RH.player.invuln = 0;
      h.RH.hurt(200);
      h.step(2);
    }
    h.step(120);
  }
  check('game over after lives drained', h.RH.state === 'gameover');

  // Restart.
  h.key('keydown', 'Enter');
  h.step(2);
  check('restart resets game', h.RH.state === 'play' && h.RH.lives === 3 && h.RH.score === 0);

  // Win flow.
  h.RH.skull.dead = true;
  h.RH.player.x = 240;
  h.RH.player.y = 230;
  h.step(2);
  check('win when reaching colonel after skull destroyed', h.RH.state === 'win');

  // Soak test with random inputs.
  h.key('keydown', 'Enter');
  h.step(2);
  const codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyG'];
  let pressed = null;
  let crashed = null;
  try {
    for (let i = 0; i < 3000; i++) {
      if (i % 17 === 0) {
        if (pressed) h.key('keyup', pressed);
        pressed = codes[Math.floor(Math.random() * codes.length)];
        h.key('keydown', pressed);
      }
      if (i % 23 === 0) h.mouse('mousemove', Math.random() * 480, Math.random() * 640);
      if (i % 31 === 0) h.mouse('mousedown', 240, 320);
      if (i % 37 === 0) h.mouse('mouseup', 240, 320);
      h.RH.player.invuln = 999;
      h.step(1);
      if (h.RH.state === 'gameover' || h.RH.state === 'win') { h.key('keydown', 'Enter'); h.step(2); }
    }
    if (pressed) h.key('keyup', pressed);
  } catch (e) {
    crashed = e;
  }
  check('soak test 3000 frames without crash', !crashed);
  if (crashed) console.error(crashed);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR:', e); process.exit(2); });
