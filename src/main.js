'use strict';
// Game state, hit resolution and the main loop.

const G = {
  player: null, dummy: null,
  frame: 0, hitstop: 0, afterStop: [], holdFx: null,
  slowT: 0, slowMax: 1,
  cam: { x: CENTER_X, y: 330, zoom: 1, punch: 0, focus: null },
  combo: { count: 0, dmg: 0, idle: 0, show: 0, pop: 0, best: 0, bestDmg: 0 },
  kos: 0, koT: 0,
  hud: { dmgPop: 0 },
  showBoxes: false, started: false, manual: false,
  acc: 0, last: 0, lastBox: null,
};

const Game = {
  init() {
    G.player = makeFighter(CENTER_X - 150, STAGE.y, { isPlayer: true, grounded: true, ground: STAGE, facing: 1 });
    G.dummy = makeFighter(CENTER_X + 110, STAGE.y, { grounded: true, ground: STAGE, facing: -1, jumps: 1 });
    G.player.trail = FX.newTrail({ maxAge: 12, col: 'red', core: 'hot' });
    G.dummy.trail = FX.newTrail({ maxAge: 20, col: 'red', core: 'white' });
  },

  // Tests the active hitbox of move `m` against the dummy.
  tryHit(p, m) {
    const d = G.dummy;
    const b = m.box, bx = p.x + b.cx * p.facing, by = p.y + b.cy;
    G.lastBox = { x: bx, y: by, hw: b.hw, hh: b.hh, t: 3 };
    if (d.dead || d.invuln > 0) return;
    if (Math.abs(bx - d.x) < b.hw + 24 && Math.abs(by - (d.y - 46)) < b.hh + 46) {
      const c = m.chargeable ? Math.min(1, p.charge / m.maxCharge) : 0;
      let dir = p.facing;
      if (m.name === 'nair') dir = d.x >= p.x ? 1 : -1;
      const hx = clamp(lerp(bx, d.x, 0.6), d.x - 30, d.x + 30), hy = clamp(lerp(by, d.y - 46, 0.6), d.y - 92, d.y);
      this.applyHit(p, d, m, c, dir, hx, hy);
      p.moveHit = true;
      if (m.name === 'dive') {
        p.diving = false; p.diveRec = 12;
        p.vy = -10.5; p.vx = p.facing * 2.5;
        p.jumps = Math.max(p.jumps, 1);
      }
    }
  },

  diveShock(p) {
    const d = G.dummy;
    if (d.dead || d.invuln > 0 || !d.grounded) return;
    if (Math.abs(d.x - p.x) > DIVE_SHOCK.range || Math.abs(d.y - p.y) > 30) return;
    this.applyHit(p, d, DIVE_SHOCK, 0, d.x >= p.x ? 1 : -1, d.x, d.y - 20);
  },

  applyHit(p, d, m, c, dir, hx, hy) {
    const dmg = m.dmg * (1 + 0.5 * c);
    d.damage += dmg;
    const kb = (m.bkb + m.kbg * d.damage) * (1 + 0.25 * c);
    const a = m.angle * Math.PI / 180;
    let vx = Math.cos(a) * kb * dir, vy = -Math.sin(a) * kb;
    const tumble = kb >= LAUNCH.TUMBLE_KB;
    let spiked = false;
    if (d.grounded && vy > 0) { vy = -vy * 0.82; spiked = true; }     // driven into the floor: bounce
    if (d.grounded && !tumble && m.angle < 30) vy = 0;               // light hits slide along the ground
    else { d.grounded = false; d.ground = null; d.y -= 0.5; }

    d.vx = vx; d.vy = vy;
    d.hitstun = Math.floor(8 + kb * 2.6);
    d.tumble = tumble; d.state = 'hit'; d.flash = 9; d.idleT = 0; d.jumps = 1; d.boost = 1;
    d.rotV = tumble ? dir * (0.1 + kb * 0.012) : 0;
    if (!tumble) d.rot = 0;
    d.facing = -dir;

    // combo bookkeeping
    const cb = G.combo;
    if (cb.count > 0 && cb.idle < 22) cb.count++; else { cb.count = 1; cb.dmg = 0; }
    cb.dmg += dmg; cb.idle = 0; cb.show = 150; cb.pop = 1;
    if (cb.count > cb.best) cb.best = cb.count;
    if (cb.dmg > cb.bestDmg) cb.bestDmg = cb.dmg;
    G.hud.dmgPop = 1;

    const ang = Math.atan2(vy, vx);
    // Only a launch that reaches the blast line quickly gets the full kill treatment;
    // a slow death by failed recovery plays as a normal heavy hit.
    const koIn = predictKO(d);
    const kill = koIn > 0 && koIn <= 110;
    if (kill) {
      const freeze = 26, impactFrames = 8;
      G.hitstop = freeze;
      FX.killImpact(hx, hy, ang, impactFrames);
      FX.shake(0.5, ang);
      Sfx.killFreeze();
      G.cam.focus = { x: hx, y: hy, zoom: 1.5, t: freeze + 4 };
      G.holdFx = () => FX.killHold(hx, hy, ang);
      G.afterStop.push(() => {
        FX.killRelease(hx, hy, ang);
        Sfx.killBoom();
        G.slowT = G.slowMax = 34;
        G.cam.punch = 0.12;
        G.holdFx = null;
      });
    } else {
      let hs = m.hitstop + Math.min(1 + m.power * 2, (d.damage / 30) | 0);   // heavier moves freeze longer at high damage
      if (c > 0) hs += (c * 6) | 0;
      G.hitstop = hs;
      FX.hit(hx, hy, ang, m.power, m);
      if (spiked) FX.groundBounce(d.x, d.y, Math.abs(vy));
      if (m.power >= 3) { Sfx.heavy(); G.cam.punch = 0.06; G.slowT = G.slowMax = 10; }
      Sfx.hit(m.power, cb.count);
    }
    p.flash = 0;
  },

  koDummy() {
    const d = G.dummy;
    const x = clamp(d.x, BLAST.left, BLAST.right), y = clamp(d.y, BLAST.top, BLAST.bottom);
    const ang = Math.atan2((STAGE.y - 120) - y, CENTER_X - x);
    FX.koBlast(x, y, ang);
    Sfx.ko();
    d.dead = true; d.respawnT = 85; d.hitstun = 0; d.trailOn = false;
    G.kos++; G.koT = 80;
    G.hitstop = 5;
    G.combo.idle = 99;
  },

  respawnDummy(damage = 0) {
    const d = G.dummy;
    Object.assign(d, {
      x: CENTER_X, y: STAGE.y - 260, px: CENTER_X, py: STAGE.y - 260, vx: 0, vy: 0,
      dead: false, damage, hitstun: 0, tumble: false, state: 'air', rot: 0, rotV: 0, lean: 0,
      grounded: false, ground: null, invuln: 30, jumps: 1, boost: 1, flash: 14, passSoft: false, idleT: 0,
    });
    d.trail.pts.length = 0;
    FX.respawn(d.x, d.y);
    Sfx.respawn();
  },

  respawnPlayer() {
    const p = G.player;
    if (p.move) endMove(p);
    Object.assign(p, {
      x: CENTER_X - 150, y: STAGE.y - 240, px: CENTER_X - 150, py: STAGE.y - 240, vx: 0, vy: 0,
      grounded: false, ground: null, dashT: 0, landLag: 0, flash: 14, rot: 0, jumps: 1,
    });
    p.trail.pts.length = 0;
    FX.respawn(p.x, p.y);
    Sfx.respawn();
  },

  resetDummy(damage = 0) {
    const d = G.dummy;
    Object.assign(d, {
      x: CENTER_X + 110, y: STAGE.y, px: CENTER_X + 110, py: STAGE.y, vx: 0, vy: 0,
      dead: false, damage, hitstun: 0, tumble: false, state: 'idle', rot: 0, rotV: 0, lean: 0,
      grounded: true, ground: STAGE, invuln: 0, jumps: 1, boost: 1, flash: 10, passSoft: false, idleT: 0,
    });
    d.trail.pts.length = 0;
    G.combo.count = 0; G.combo.show = 0;
    G.hud.dmgPop = 1;
  },

  // One fixed 60 Hz simulation step.
  step() {
    if (G.hitstop > 0) {
      G.hitstop--;
      G.player.px = G.player.x; G.player.py = G.player.y;
      G.dummy.px = G.dummy.x; G.dummy.py = G.dummy.y;
      if (G.holdFx && FX.impact === null) G.holdFx();
      if (G.hitstop === 0) { const fns = G.afterStop; G.afterStop = []; for (const fn of fns) fn(); }
      return;
    }
    G.frame++;
    Input.tickBuffers();
    updatePlayer(G.player);
    // A hit this frame freezes the dummy where it was struck; it starts moving after the hit-stop.
    if (G.hitstop === 0) updateDummy(G.dummy, G.player);

    const cb = G.combo, d = G.dummy;
    const free = d.dead || (d.hitstun <= 0 && d.state !== 'down' && d.state !== 'getup');
    if (free) cb.idle++; else cb.idle = 0;
    if (cb.show > 0 && cb.idle >= 22) cb.show--;
    if (cb.idle >= 22 && cb.show <= 0) cb.count = 0;
    if (G.koT > 0) G.koT--;
    if (G.lastBox && --G.lastBox.t <= 0) G.lastBox = null;
  },

  updateCamera(dt) {
    const cam = G.cam, p = G.player, d = G.dummy;
    const ox = d.dead ? p.x : d.x, oy = d.dead ? p.y : d.y;
    const minX = Math.min(p.x, ox), maxX = Math.max(p.x, ox);
    const minY = Math.min(p.y, oy) - 110, maxY = Math.max(p.y, oy);
    let tx = lerp((minX + maxX) / 2, CENTER_X, 0.3);
    let ty = (minY + maxY) / 2 - 30;
    let tz = clamp(Math.min(W / (maxX - minX + 640), H / (maxY - minY + 400)), 0.6, 1.06);
    let rate = 0.09;
    ty = clamp(ty, -80, 430);
    if (cam.focus) {
      cam.focus.t -= dt;
      if (cam.focus.t <= 0) cam.focus = null;
      else { tx = cam.focus.x; ty = cam.focus.y; tz = cam.focus.zoom; rate = 0.22; }
    }
    const k = 1 - Math.pow(1 - rate, dt);
    cam.x = lerp(cam.x, tx, k); cam.y = lerp(cam.y, ty, k); cam.zoom = lerp(cam.zoom, tz, k);
    cam.punch *= Math.pow(0.86, dt);
  },

  // Advances everything by `dt` real frames (1 = 1/60 s).
  advance(dt) {
    let scale = 1;
    if (G.hitstop <= 0 && G.slowT > 0) {
      const t = 1 - G.slowT / G.slowMax;
      scale = 0.22 + 0.78 * t * t;
      G.slowT -= dt;
    }
    G.acc += dt * scale;
    let guard = 0;
    while (G.acc >= 1 && guard++ < 6) { this.step(); G.acc -= 1; }
    if (guard >= 6) G.acc = 0;

    if (FX.impact) { FX.impact.t += dt; if (FX.impact.t >= FX.impact.max) { FX.impact = null; FX.flashScreen(0.5, 'white'); } }
    FX.update(dt * (G.hitstop > 0 ? 1 : scale));
    this.updateCamera(dt);
    const cb = G.combo;
    cb.pop *= Math.pow(0.8, dt);
    G.hud.dmgPop *= Math.pow(0.84, dt);
  },

  loop(t) {
    requestAnimationFrame(Game.loop);
    if (G.manual) return;
    const dt = clamp((t - G.last) / (1000 / 60), 0, 3);
    G.last = t;
    if (G.started && !document.hidden) {
      Input.pollGamepad();
      Game.advance(dt);
    }
    Render.frame(G.hitstop > 0 ? 1 : clamp(G.acc, 0, 1));
  },

  system(code) {
    switch (code) {
      case 'KeyR': Game.resetDummy(0); break;
      case 'Digit1': Game.resetDummy(0); break;
      case 'Digit2': Game.resetDummy(60); break;
      case 'Digit3': Game.resetDummy(120); break;
      case 'Digit4': Game.resetDummy(180); break;
      case 'KeyH': G.showBoxes = !G.showBoxes; break;
      case 'KeyM': Sfx.toggleMute(); break;
    }
  },

  start() {
    if (G.started) return;
    G.started = true;
    Sfx.init();
    document.getElementById('start').classList.add('hidden');
    G.last = performance.now();
  },
};

window.addEventListener('DOMContentLoaded', () => {
  Render.init(document.getElementById('cv'));
  Game.init();
  Input.setSystemHandler(Game.system);
  Input.bindTouch(document);
  const startEl = document.getElementById('start');
  startEl.addEventListener('click', () => { Game.start(); });
  window.addEventListener('keydown', e => { if (!G.started && (e.code === 'Enter' || e.code === 'Space')) Game.start(); });
  document.querySelectorAll('[data-sys]').forEach(el => {
    el.addEventListener('click', e => { e.preventDefault(); Sfx.init(); Game.system(el.dataset.sys); el.blur(); });
  });
  // Browsers only let audio start from a click or tap, so retry on each one.
  window.addEventListener('pointerdown', () => { if (G.started) Sfx.init(); });
  if (document.fonts && document.fonts.load) document.fonts.load('40px Anton').catch(() => {});
  requestAnimationFrame(t => { G.last = t; Game.loop(t); });
});

// Hooks for automated checks: step the game by hand and read its state.
window.LAB = {
  G, FX, Input, Game,
  manual(on = true) { G.manual = on; if (!G.started) { G.started = true; document.getElementById('start').classList.add('hidden'); } },
  run(frames) { for (let i = 0; i < frames; i++) Game.advance(1); Render.frame(1); },
  press(action, frames = 2) { Input.set('key', action, true); this.run(frames); Input.set('key', action, false); },
};
