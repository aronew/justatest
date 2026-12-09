'use strict';
// Game state, hit resolution, waves and the main loop.

const G = {
  mode: 'waves',                       // 'tower', 'waves' or 'training'
  player: null, enemies: [], shots: [], orbs: [],
  choice: null,                        // charm pick in progress: { opts, sel, t, key }
  callout: { text: '', t: 0 },
  frame: 0, hitstop: 0, afterStop: [], holdFx: null,
  slowT: 0, slowMax: 1,
  cam: { x: CENTER_X, y: 330, zoom: 0.9, punch: 0, focus: null },
  combo: { count: 0, dmg: 0, idle: 0, timer: 0, show: 0, pop: 0, best: 0, bestDmg: 0 },
  kos: 0, koT: 0, multi: { n: 0, t: 0 },
  hud: { dmgPop: 0, pPop: 0, hurt: 0 },
  wave: { n: 0, queue: [], pending: [], spawnCd: 0, state: 'intro', t: 0, maxAlive: 3, tokens: 1, cdMul: 1 },
  banner: { text: '', sub: '', t: 0, max: 1 },
  over: null, bestWave: 0,
  showBoxes: false, started: false, manual: false, paused: false,
  acc: 0, last: 0, lastBox: null,
};

const Game = {
  init() {
    G.player = makeFighter(CENTER_X, STAGE.y, { isPlayer: true, grounded: true, ground: STAGE, facing: 1, stocks: 3 });
    G.player.trail = FX.newTrail({ maxAge: 12, col: 'red', core: 'hot' });
    try { G.bestWave = parseInt(localStorage.getItem('hitlab.bestWave'), 10) || 0; } catch (e) { G.bestWave = 0; }
    this.startRun('tower');
  },

  // ---- run / mode setup --------------------------------------------------

  startRun(mode) {
    G.mode = mode;
    const p = G.player;
    if (mode !== 'tower') Tower.leave();
    if (p.move) endMove(p);
    for (const e of G.enemies) this.dropTrail(e);
    G.enemies = [];
    FX.reset();
    Object.assign(p, {
      x: CENTER_X - (mode === 'training' ? 150 : 0), y: STAGE.y, vx: 0, vy: 0, grounded: true, ground: STAGE, facing: 1,
      damage: 0, hitstun: 0, tumble: false, rot: 0, lean: 0, dead: false, invuln: 0, dodge: 0, dashT: 0, landLag: 0, stocks: 3, flash: 0,
    });
    p.px = p.x; p.py = p.y;
    G.hitstop = 0; G.afterStop = []; G.holdFx = null; G.slowT = 0; G.cam.focus = null;
    G.kos = 0; G.koT = 0; G.multi.n = 0; G.multi.t = 0; G.over = null;
    Object.assign(G.combo, { count: 0, dmg: 0, idle: 0, timer: 0, show: 0, pop: 0, best: 0, bestDmg: 0 });
    Object.assign(G.wave, { n: 0, queue: [], pending: [], spawnCd: 0, state: 'intro', t: 70, maxAlive: 3, tokens: 1, cdMul: 1 });
    G.banner.t = 0; G.callout.t = 0; G.choice = null; G.shots.length = 0; G.orbs.length = 0;
    p.mana = mode === 'training' ? SPELL.max : mode === 'tower' ? SPELL.cost : 0; p.manaPop = 0; p.rift = null; FX.dim = 0; FX.dimHold = 0;
    if (mode === 'training') {
      G.wave.state = 'training';
      this.addEnemy('dummy', CENTER_X + 110, STAGE.y, true);
    } else if (mode === 'tower') {
      Tower.start();
    }
  },

  // Throws away the saved climb and starts the tower from the bottom.
  newClimb() { Tower.wipe(); this.startRun('tower'); },

  addEnemy(type, x, y, grounded) {
    const e = makeEnemy(type, x, y);
    if (grounded) { e.grounded = true; e.ground = STAGE; e.state = 'idle'; }
    else { e.vy = 5; e.invuln = 14; e.flash = 10; }
    G.enemies.push(e);
    return e;
  },

  dropTrail(e) {
    const i = FX.trails.indexOf(e.trail);
    if (i >= 0) FX.trails.splice(i, 1);
  },

  tokenFree() {
    let n = 0;
    for (const e of G.enemies) if (enemyBusy(e)) n++;
    return n < G.wave.tokens;
  },

  remaining() { return G.mode === 'tower' ? Tower.alive() : G.enemies.length + G.wave.pending.length + G.wave.queue.length; },

  // ---- waves -------------------------------------------------------------

  waveList(n) {
    const list = [];
    const brutes = n >= 3 ? Math.min(3, Math.floor(n / 3)) : 0;
    const hoppers = n >= 2 ? Math.min(5, Math.floor((n + 1) / 2)) : 0;
    const grunts = 2 + Math.ceil(n * 0.8);
    for (let i = 0; i < grunts; i++) list.push('grunt');
    for (let i = 0; i < hoppers; i++) list.push('hopper');
    for (let i = list.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [list[i], list[j]] = [list[j], list[i]]; }
    // Brutes arrive part-way through so they land in the middle of a fight.
    for (let i = 0; i < brutes; i++) list.splice(Math.min(list.length, 2 + i * 3), 0, 'brute');
    return list;
  },

  nextWave() {
    const w = G.wave;
    w.n++;
    w.queue = this.waveList(w.n);
    w.maxAlive = Math.min(3 + Math.floor(w.n / 2), 6);
    w.tokens = w.n < 2 ? 1 : w.n < 5 ? 2 : 3;      // how many enemies may attack at once
    w.cdMul = Math.max(0.5, 1.1 - w.n * 0.07);
    w.state = 'fight'; w.spawnCd = 30;
    const intro = w.n === 2 ? 'HOPPERS: SMALL, FAST, AND THEY FLY FAR' : w.n === 3 ? 'BRUTE: ONLY HEAVY HITS MAKE IT FLINCH' : `${w.queue.length} ENEMIES`;
    this.setBanner(`WAVE ${w.n}`, intro, 130);
    Sfx.waveStart();
  },

  setBanner(text, sub, frames) { Object.assign(G.banner, { text, sub, t: frames, max: frames }); },

  queueSpawn(type) {
    const p = G.player;
    let x = CENTER_X;
    for (let i = 0; i < 10; i++) {
      x = rand(STAGE.x0 + 70, STAGE.x1 - 70);
      if (Math.abs(x - p.x) > 170) break;
    }
    G.wave.pending.push({ type, x, t: 40 });
  },

  updateWave() {
    const w = G.wave, p = G.player;
    for (let i = w.pending.length - 1; i >= 0; i--) {
      const s = w.pending[i];
      FX.spawnMark(s.x, Tiles.on ? s.y : STAGE.y, s.t, ENEMY[s.type].glow || 'blue');
      if (--s.t <= 0) {
        w.pending.splice(i, 1);
        if (Tiles.on) Tower.dropIn(s); else this.addEnemy(s.type, s.x, STAGE.y - 300, false);
        Sfx.spawn();
      }
    }
    if (w.state === 'training' || w.state === 'tower' || G.over) return;
    if (w.state === 'fight') {
      const alive = G.enemies.length + w.pending.length;
      if (w.queue.length && alive < w.maxAlive && --w.spawnCd <= 0) { this.queueSpawn(w.queue.shift()); w.spawnCd = 38; }
      if (!w.queue.length && alive === 0) {
        w.state = 'clear'; w.t = 150;
        const heal = Math.min(p.damage, 35);
        p.damage -= heal;
        this.setBanner('WAVE CLEAR', heal > 0 ? `RECOVERED ${Math.round(heal)}%` : '', 120);
        if (heal > 0 && !p.dead) FX.heal(p.x, p.y - 46);
        G.hud.pPop = 1;
        Sfx.waveClear();
        if (w.n > G.bestWave) { G.bestWave = w.n; try { localStorage.setItem('hitlab.bestWave', String(w.n)); } catch (e) { /* storage may be unavailable */ } }
      }
    } else if (--w.t <= 0) {
      this.nextWave();
    }
  },

  // ---- player hits enemies -----------------------------------------------

  // Tests the active hitbox of move `m` against every enemy not yet hit by this swing.
  tryHit(p, m) {
    const b = m.box, bx = p.x + b.cx * p.facing, by = p.y + b.cy;
    G.lastBox = { x: bx, y: by, hw: b.hw, hh: b.hh, t: 3 };
    if (Tiles.on) Tower.playerSwing(p, m, bx, by, b);
    for (const e of G.enemies) {
      if (e.dead || e.invuln > 0 || p.hitIds.has(e.id)) continue;
      const ecy = e.y - e.h / 2;
      if (Math.abs(bx - e.x) < b.hw + e.hw + 2 && Math.abs(by - ecy) < b.hh + e.h / 2) {
        const c = m.chargeable ? Math.min(1, p.charge / m.maxCharge) : 0;
        let dir = p.facing;
        if (m.name === 'nair') dir = e.x >= p.x ? 1 : -1;
        const hx = clamp(lerp(bx, e.x, 0.6), e.x - 30, e.x + 30), hy = clamp(lerp(by, ecy, 0.6), e.y - e.h, e.y);
        this.applyHit(p, e, m, c, dir, hx, hy);
        p.hitIds.add(e.id);
        p.moveHit = true;
        // an aerial that connects with something in the air carries you up after it, so the next one reaches
        if (m.lift && !p.grounded && !e.dead && !e.grounded && e.hitstun > 0 && p.vy > m.lift) { p.vy = m.lift; p.riseGrav = 0; }
        if (m.name === 'dive' && p.diving) {
          p.diving = false; p.diveRec = 12;
          p.vy = -10.5; p.vx = p.facing * 2.5;
          p.jumps = Math.max(p.jumps, 1);
        }
      }
    }
  },

  diveShock(p) {
    for (const e of G.enemies) {
      if (e.dead || e.invuln > 0 || !e.grounded) continue;
      if (Math.abs(e.x - p.x) > DIVE_SHOCK.range || Math.abs(e.y - p.y) > 30) continue;
      this.applyHit(p, e, DIVE_SHOCK, 0, e.x >= p.x ? 1 : -1, e.x, e.y - 20);
      p.hitIds.add(e.id);
    }
  },

  bumpCombo(dmg) {
    const cb = G.combo;
    if (cb.count > 0 && this.comboAlive()) cb.count++; else { cb.count = 1; cb.dmg = 0; }
    cb.dmg += dmg; cb.idle = 0; cb.timer = 80; cb.show = 150; cb.pop = 1;
    if (cb.count > cb.best) cb.best = cb.count;
    if (cb.dmg > cb.bestDmg) cb.bestDmg = cb.dmg;
    return cb.count;
  },
  // Training counts true combos (the dummy never got free); waves use a timer.
  comboAlive() { return G.mode === 'training' ? G.combo.idle < 22 : G.combo.timer > 0; },

  // Puts an enemy into hit-stun with the given launch. Returns true if it was spiked into the floor.
  launch(e, vx, vy, kb, dir) {
    const tumble = kb >= LAUNCH.TUMBLE_KB;
    let spiked = false;
    e.launchV = kb; e.pendingSplat = 0;
    if (e.grounded && vy > 0) {
      if (Tiles.on) e.pendingSplat = vy * 0.75;        // driven into the floor: counts as an impact
      vy = -vy * 0.82; spiked = true;
    }
    if (e.grounded && !tumble && Math.abs(vy) < Math.abs(vx) * 0.6) vy = 0;       // light hits slide along the ground
    else { e.grounded = false; e.ground = null; e.y -= 0.5; }
    e.vx = vx; e.vy = vy;
    e.hitstun = Math.floor((8 + kb * 2.6) * (Charm.has('concussion') ? 1.3 : 1));
    e.tumble = tumble; e.state = 'hit'; e.flash = 9; e.idleT = 0;
    e.floaty = tumble && !e.T.boss;
    e.jumps = e.T.jumps; e.boost = e.T.boost;
    e.rotV = tumble ? dir * (0.1 + kb * 0.012) : 0;
    if (!tumble) e.rot = 0;
    e.facing = -dir;
    e.ai = 'chase'; e.leaping = false; e.tele = 0; e.stunned = false; e.bm = null; e.cd = Math.max(e.cd, rand(25, 60));
    return spiked;
  },

  applyHit(p, e, m, c, dir, hx, hy) {
    const tower = G.mode === 'tower';
    if (tower) alertEnemy(e, true);
    // A shield stops light hits from the front until its owner is committed or reeling.
    if (e.T.shield && m.power <= 1 && !m.spell && dir === -e.facing && e.hitstun <= 0 && e.state === 'idle' && !e.stunned && e.ai !== 'recover' && e.frozen <= 0) {
      e.flash = 4;
      FX.armorHit(hx, hy, dir);
      Sfx.clank();
      G.hitstop = Math.max(G.hitstop, 4);
      if (p.grounded) p.vx = -dir * 5;
      return;
    }
    // A boss with its guard up takes reduced damage; the real damage comes after a guard break.
    const dmg = m.dmg * (1 + 0.5 * c) * Charm.damage(p, e, m) * (e.T.boss && e.broken <= 0 ? 0.6 : 1);
    e.damage += dmg;
    const count = this.bumpCombo(dmg);
    G.hud.dmgPop = 1;
    if (tower) Charm.onHitEnemy(p, e);
    if (!m.spell) gainMana(p, SPELL.gain[m.power] * (1 + 0.5 * c));
    if (e.T.boss) { this.hitBoss(p, e, m, c, dir, hx, hy, count); return; }

    // Armoured enemies shrug off light hits until they are worn down or already reeling.
    if (e.T.armor && e.damage < e.T.armor && m.power <= 1 && !m.spell && e.hitstun <= 0 && e.state === 'idle') {
      e.flash = 4;
      FX.armorHit(hx, hy, dir);
      Sfx.clank();
      G.hitstop = Math.max(G.hitstop, 3);
      return;
    }

    const kb = (m.bkb + m.kbg * e.damage) * (1 + 0.25 * c) * e.weight;
    const a = m.angle * Math.PI / 180;
    const spiked = this.launch(e, Math.cos(a) * kb * dir, -Math.sin(a) * kb, kb, dir);
    // Enemies launched by the same swing fly together; they should not hit each other.
    e.hitSet.clear();
    for (const o of G.enemies) if (p.hitIds && p.hitIds.has(o.id)) { e.hitSet.add(o.id); o.hitSet.add(e.id); }

    const ang = Math.atan2(e.vy, e.vx);
    const koIn = predictKO(e);
    const doomed = koIn > 0 && koIn <= 110;
    const last = G.mode === 'training' || this.remaining() === 1;

    if (doomed && last) {
      // The final enemy of a wave gets the full treatment: freeze, impact frames, slow motion.
      this.killCinematic(hx, hy, ang);
    } else if (doomed) {
      // Mid-wave kills stay quick so the fight keeps moving.
      G.hitstop = Math.max(G.hitstop, 11);
      if (!FX.impact) FX.killImpact(hx, hy, ang, 3);
      Sfx.hit(3, count);
      G.afterStop.push(() => {
        FX.killRelease(hx, hy, ang, 0.55);
        Sfx.heavy();
        G.slowT = G.slowMax = 9;
        G.cam.punch = 0.06;
      });
    } else {
      let hs = m.hitstop + Math.min(1 + m.power * 2, (e.damage / 30) | 0);   // heavier moves freeze longer at high damage
      if (c > 0) hs += (c * 6) | 0;
      G.hitstop = Math.max(G.hitstop, hs);
      FX.hit(hx, hy, ang, m.power, m);
      if (spiked) FX.groundBounce(e.x, e.y, Math.abs(e.vy));
      if (m.power >= 3) { Sfx.heavy(); G.cam.punch = 0.06; G.slowT = G.slowMax = 10; }
      Sfx.hit(m.power, count);
    }
  },

  killCinematic(hx, hy, ang) {
    const freeze = 26, impactFrames = 8;
    G.hitstop = freeze;
    FX.killImpact(hx, hy, ang, impactFrames);
    FX.shake(0.5, ang);
    Sfx.killFreeze();
    G.cam.focus = { x: hx, y: hy, zoom: 1.5, t: freeze + 4 };
    G.holdFx = () => FX.killHold(hx, hy, ang);
    G.afterStop.push(() => {
      FX.killRelease(hx, hy, ang, 1);
      Sfx.killBoom();
      G.slowT = G.slowMax = 34;
      G.cam.punch = 0.12;
      G.holdFx = null;
    });
  },

  // A boss does not flinch until its guard breaks; once its damage passes its limit, a heavy hit finishes it.
  hitBoss(p, e, m, c, dir, hx, hy, count) {
    const B = e.T, a = m.angle * Math.PI / 180;
    if (e.damage >= B.limit && m.power >= 2 && !e.finish) {
      e.finish = true; e.broken = 0;
      this.launch(e, Math.cos(a) * 26 * dir, -Math.sin(a) * 26, 26, dir);
      e.pendingSplat = 0;
      this.killCinematic(hx, hy, Math.atan2(e.vy, e.vx));
      return;
    }
    if (e.broken > 0) {
      const kb = (m.bkb + m.kbg * e.damage) * (1 + 0.25 * c) * e.weight;
      const spiked = this.launch(e, Math.cos(a) * kb * dir, -Math.sin(a) * kb, kb, dir);
      G.hitstop = Math.max(G.hitstop, m.hitstop + (c * 6 | 0));
      FX.hit(hx, hy, Math.atan2(e.vy, e.vx), m.power, m);
      if (spiked) FX.groundBounce(e.x, e.y, Math.abs(e.vy));
      if (m.power >= 3) { Sfx.heavy(); G.cam.punch = 0.06; G.slowT = G.slowMax = 10; }
      Sfx.hit(m.power, count);
      return;
    }
    e.poise += [6, 10, 17, 25][m.power] * (1 + 0.5 * c);
    e.flash = 5;
    G.hitstop = Math.max(G.hitstop, m.hitstop);
    FX.hit(hx, hy, Math.atan2(-Math.sin(a), Math.cos(a) * dir), Math.min(m.power, 2), m);
    Sfx.hit(m.power, count); Sfx.clank();
    if (e.poise >= B.poise) {
      e.broken = 170;
      this.launch(e, dir * 6, -9, 9, dir);
      G.hitstop = 16; G.slowT = G.slowMax = 18; G.cam.punch = 0.1;
      G.callout.text = 'GUARD BREAK'; G.callout.t = 80;
      FX.guardBreak(hx, hy);
      Sfx.guardBreak();
    }
  },

  // Launched enemy `a` flew into enemy `b` at speed `sp`.
  chainHit(a, b, sp) {
    const dmg = (3 + sp * 0.45) * (Charm.has('pinball') ? 2 : 1);
    b.damage += dmg;
    a.damage += 2 + sp * 0.15;
    const count = this.bumpCombo(dmg);
    const ang = Math.atan2(a.vy, a.vx), dir = a.vx >= 0 ? 1 : -1;
    const kb = (sp * 0.72 + b.damage * 0.045) * b.weight;
    this.launch(b, Math.cos(ang) * kb, Math.sin(ang) * kb - 3.5, Math.max(kb, LAUNCH.TUMBLE_KB), dir);
    b.hitSet = new Set(a.hitSet); b.hitSet.add(a.id);
    a.hitSet.add(b.id);
    a.vx *= 0.62; a.vy *= 0.62;
    a.hitstun = Math.max(a.hitstun, 16);

    const hx = (a.x + b.x) / 2, hy = (a.y - a.h / 2 + b.y - b.h / 2) / 2;
    G.hitstop = Math.max(G.hitstop, 4 + Math.min(4, (sp / 6) | 0));
    FX.hit(hx, hy, Math.atan2(b.vy, b.vx), sp > 20 ? 2 : 1);
    FX.chainMark(hx, hy);
    Sfx.hit(sp > 20 ? 2 : 1, count);
  },

  // ---- enemies hit the player --------------------------------------------

  hitPlayer(e, A, dir, hx, hy) {
    const p = G.player;
    if (p.dead || p.invuln > 0) return false;
    if (p.move && p.move.spell) return false;          // nothing interrupts a cast
    if (p.dodge > 0) { FX.dodge(p); Charm.onDodge(); return false; }
    if (Charm.block(p, e)) return false;
    p.damage += A.dmg * Charm.taken();
    e.hitMe = true;
    const kb = A.bkb + A.kbg * p.damage;
    const a = A.angle * Math.PI / 180;
    if (p.move) endMove(p);
    p.vx = Math.cos(a) * kb * dir; p.vy = -Math.sin(a) * kb;
    p.grounded = false; p.ground = null; p.y -= 0.5;
    p.hitstun = Math.floor(6 + kb * 2.2);
    p.launchV = kb;
    p.tumble = kb >= LAUNCH.TUMBLE_KB;
    p.rotV = p.tumble ? dir * (0.1 + kb * 0.012) : 0;
    p.dashT = 0; p.landLag = 0; p.flash = 8; p.trailOn = false;
    p.invuln = p.hitstun + 26;          // no follow-up hits while reeling, plus a moment to recover
    G.hitstop = Math.max(G.hitstop, 6 + Math.min(8, (kb / 3) | 0));
    G.hud.hurt = 1; G.hud.pPop = 1;
    G.combo.timer = 0; G.combo.idle = 99;
    FX.playerHit(hx, hy, Math.atan2(p.vy, p.vx), kb, e.T.glow);
    Sfx.hurt(kb);
    return true;
  },

  // ---- knockouts -----------------------------------------------------------

  // `at` is where and which way the blast goes; without it the enemy crossed a blast line.
  koEnemy(e, at) {
    if (e.dead) return;
    const last = G.mode === 'training' || this.remaining() === 1 || !!e.T.boss;
    let x, y, ang;
    if (at) ({ x, y, ang } = at);
    else { x = clamp(e.x, BLAST.left, BLAST.right); y = clamp(e.y, BLAST.top, BLAST.bottom); ang = Math.atan2((STAGE.y - 120) - y, CENTER_X - x); }
    FX.koBlast(x, y, ang, last ? 1 : 0.6);
    Sfx.ko(last);
    e.dead = true;
    if (!e.T.passive || G.mode === 'training') G.orbs.push({ x: clamp(x, e.x - 200, e.x + 200), y: y - 30, vx: rand(-4, 4), vy: rand(-7, -3), t: 0 });
    G.kos++; G.koT = 80;
    G.multi.n = G.multi.t > 0 ? G.multi.n + 1 : 1;
    G.multi.t = 75;
    G.hitstop = Math.max(G.hitstop, last ? 5 : 3);
    if (G.mode === 'training') { G.combo.idle = 99; G.wave.pending.push({ type: 'dummy', x: CENTER_X, t: 70 }); }
    if (G.mode === 'tower') Tower.onKill(e);
  },

  koPlayer(at) {
    const p = G.player;
    if (p.dead) return;
    const x = at ? at.x : clamp(p.x, BLAST.left, BLAST.right), y = at ? at.y : clamp(p.y, BLAST.top, BLAST.bottom);
    FX.koBlast(x, y, at ? at.ang : Math.atan2((STAGE.y - 120) - y, CENTER_X - x), 1, true);
    Sfx.ko(true);
    if (p.move) endMove(p);
    p.dead = true; p.respawnT = at ? 115 : 75; p.hitstun = 0; p.tumble = false; p.trailOn = false;
    if (G.mode === 'tower') Tower.died();
    G.hitstop = Math.max(G.hitstop, 8);
    G.combo.timer = 0; G.combo.idle = 99;
    if (G.mode === 'waves') {
      p.stocks--;
      G.hud.hurt = 1.5;
      if (p.stocks <= 0) {
        G.over = { t: 0 };
        const reached = G.wave.n;
        if (reached - 1 > G.bestWave) { G.bestWave = reached - 1; try { localStorage.setItem('hitlab.bestWave', String(G.bestWave)); } catch (err) { /* storage may be unavailable */ } }
        Sfx.gameOver();
      }
    }
  },

  respawnPlayer() {
    const p = G.player;
    if (G.over) { p.respawnT = 9999; return; }
    if (G.mode === 'tower') { Tower.respawn(); return; }
    Object.assign(p, {
      x: CENTER_X, y: STAGE.y - 250, px: CENTER_X, py: STAGE.y - 250, vx: 0, vy: 0,
      grounded: false, ground: null, dashT: 0, landLag: 0, flash: 14, rot: 0, lean: 0, jumps: 1,
      dead: false, damage: 0, hitstun: 0, tumble: false, invuln: G.mode === 'waves' ? 130 : 0,
    });
    p.trail.pts.length = 0;
    FX.respawn(p.x, p.y, 'red');
    Sfx.respawn();
  },

  // Training only: put the dummy back in the middle with a chosen damage.
  resetDummy(damage = 0) {
    if (G.mode !== 'training') return;
    G.wave.pending.length = 0;
    for (const e of G.enemies) this.dropTrail(e);
    G.enemies = [];
    const d = this.addEnemy('dummy', CENTER_X + 110, STAGE.y, true);
    d.damage = damage; d.flash = 10;
    G.combo.count = 0; G.combo.show = 0;
    G.hud.dmgPop = 1;
  },

  // ---- simulation ----------------------------------------------------------

  // One fixed 60 Hz simulation step.
  // Picking a charm: left and right move, jab or jump confirms. The fight is paused.
  stepChoice() {
    const c = G.choice, H = Input.held, B = Input.buf;
    c.t++;
    if (H.left && !c.lx) { c.sel = (c.sel + c.opts.length - 1) % c.opts.length; Sfx.jump(false); }
    if (H.right && !c.rx) { c.sel = (c.sel + 1) % c.opts.length; Sfx.jump(false); }
    c.lx = H.left; c.rx = H.right;
    const go = B.atk > 0 || B.jump > 0;
    Input.tickBuffers();
    for (const k of ['atk', 'jump', 'launch', 'smash', 'dash', 'down', 'spell']) Input.consume(k);
    if (go && c.t > 24) Tower.takeCharm(c.opts[c.sel]);
  },

  step() {
    const p = G.player;
    if (G.choice) { this.stepChoice(); return; }
    if (G.hitstop > 0) {
      G.hitstop--;
      p.px = p.x; p.py = p.y;
      for (const e of G.enemies) { e.px = e.x; e.py = e.y; }
      if (G.holdFx && FX.impact === null) G.holdFx();
      if (G.hitstop === 0) { const fns = G.afterStop; G.afterStop = []; for (const fn of fns) fn(); }
      return;
    }
    G.frame++;
    if (G.over) {
      G.over.t++;
      const B = Input.buf;
      if (G.over.t > 50 && (B.atk > 0 || B.jump > 0 || B.smash > 0 || B.launch > 0)) { this.startRun(G.mode); return; }
    }
    Input.tickBuffers();
    updatePlayer(p);
    // A hit this frame freezes its victims where they were struck; they start moving after the hit-stop.
    if (G.hitstop === 0) {
      for (const e of G.enemies) if (!e.dead) updateEnemy(e, p);
      resolveChains();
      separateEnemies();
    }
    if (G.enemies.some(e => e.dead)) {
      for (const e of G.enemies) if (e.dead) this.dropTrail(e);
      G.enemies = G.enemies.filter(e => !e.dead);
    }
    this.updateWave();
    if (G.mode === 'tower') Tower.update();
    this.updateOrbs(p);

    const cb = G.combo;
    let anyStunned = false;
    for (const e of G.enemies) if (e.hitstun > 0 || e.state === 'down' || e.state === 'getup') { anyStunned = true; break; }
    if (anyStunned) cb.idle = 0; else cb.idle++;
    if (cb.timer > 0) cb.timer--;
    if (cb.count > 0 && cb.timer < 30 && G.enemies.some(e => e.tumble && e.hitstun > 0 && !e.grounded)) cb.timer = 30;   // a juggle is still one combo
    if (!this.comboAlive()) { if (cb.show > 0) cb.show--; else cb.count = 0; }
    if (G.koT > 0) G.koT--;
    if (G.multi.t > 0) G.multi.t--;
    if (G.banner.t > 0) G.banner.t--;
    if (G.callout.t > 0) G.callout.t--;
    if (G.lastBox && --G.lastBox.t <= 0) G.lastBox = null;
  },

  // A fallen enemy leaves a mote of mana that hangs for a moment, then flies to the player.
  updateOrbs(p) {
    if (p.manaPop > 0) p.manaPop = Math.max(0, p.manaPop - 0.04);
    if (G.mode === 'training' && !(p.move && p.move.spell) && p.mana < SPELL.max) p.mana = Math.min(SPELL.max, p.mana + 0.3);
    for (let i = G.orbs.length - 1; i >= 0; i--) {
      const o = G.orbs[i];
      o.t++;
      if (o.t < 20 || p.dead) { o.vx *= 0.9; o.vy *= 0.9; }
      else {
        const dx = p.x - o.x, dy = p.y - 50 - o.y, d = Math.hypot(dx, dy) || 1, sp = Math.min(34, 6 + (o.t - 20) * 1.4);
        o.vx = lerp(o.vx, dx / d * sp, 0.3); o.vy = lerp(o.vy, dy / d * sp, 0.3);
        if (d < 34) { G.orbs.splice(i, 1); gainMana(p, SPELL.orb); FX.manaGet(p.x, p.y - 50); Sfx.mana(); continue; }
      }
      o.x += o.vx; o.y += o.vy;
      if (o.t > 600) G.orbs.splice(i, 1);
    }
  },

  updateCamera(dt) {
    const cam = G.cam, p = G.player;
    // Frame the player and every enemy that is still near the stage.
    let minX = p.dead ? CENTER_X : p.x, maxX = minX, minY = (p.dead ? STAGE.y : p.y) - 110, maxY = p.dead ? STAGE.y : p.y;
    for (const e of G.enemies) {
      if (G.mode === 'waves' && (e.x < -40 || e.x > 1320 || e.y < -120 || e.y > 760)) continue;
      minX = Math.min(minX, e.x); maxX = Math.max(maxX, e.x);
      minY = Math.min(minY, e.y - e.h - 20); maxY = Math.max(maxY, e.y);
    }
    const waves = G.mode === 'waves';
    let tx = lerp((minX + maxX) / 2, CENTER_X, waves ? 0.45 : 0.3);
    let ty = clamp((minY + maxY) / 2 - 30, -80, 430);
    let tz = clamp(Math.min(W / (maxX - minX + 640), H / (maxY - minY + 400)), waves ? 0.7 : 0.6, waves ? 0.98 : 1.06);
    let rate = 0.08;
    if (Tiles.on) {                    // the tower follows the player and stays inside the room
      const t = p.dead ? { x: cam.x, y: cam.y, zoom: 0.86 } : Tower.camTarget(p);
      tx = t.x; ty = t.y; tz = t.zoom; rate = 0.16;
    }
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

    if (FX.impact) { FX.impact.t += dt; if (FX.impact.t >= FX.impact.max) { const big = FX.impact.max > 4; FX.impact = null; FX.flashScreen(big ? 0.5 : 0.3, 'white'); } }
    FX.update(dt * (G.hitstop > 0 ? 1 : scale));
    this.updateCamera(dt);
    if (Tower.fade > 0) Tower.fade = Math.max(0, Tower.fade - dt * 0.09);
    G.combo.pop *= Math.pow(0.8, dt);
    G.hud.dmgPop *= Math.pow(0.84, dt);
    G.hud.pPop *= Math.pow(0.84, dt);
    G.hud.hurt *= Math.pow(0.9, dt);
  },

  loop(t) {
    requestAnimationFrame(Game.loop);
    if (G.manual) return;
    const dt = clamp((t - G.last) / (1000 / 60), 0, 3);
    G.last = t;
    if (G.started && !G.paused && !document.hidden) {
      Input.pollGamepad();
      Game.advance(dt);
    }
    Render.frame(G.hitstop > 0 ? 1 : clamp(G.acc, 0, 1));
  },

  system(code) {
    switch (code) {
      case 'KeyR':
        if (G.mode === 'training') Game.resetDummy(0);
        else if (G.mode === 'waves') Game.startRun('waves');
        else if (G.paused && Input.usedTouch) { Game.newClimb(); G.paused = false; }
        break;
      case 'Digit1': Game.resetDummy(0); break;
      case 'Digit2': Game.resetDummy(60); break;
      case 'Digit3': Game.resetDummy(120); break;
      case 'Digit4': Game.resetDummy(180); break;
      case 'KeyT': Game.startRun(G.mode === 'tower' ? 'training' : G.mode === 'training' ? 'waves' : 'tower'); G.paused = false; break;
      case 'KeyN': if (G.mode === 'tower' && G.paused) { Game.newClimb(); G.paused = false; } break;
      case 'KeyP': case 'Escape': if (G.started) G.paused = !G.paused; break;
      case 'KeyH': G.showBoxes = !G.showBoxes; break;
      case 'KeyM': Sfx.toggleMute(); break;
    }
  },

  start(mode, fresh) {
    Sfx.init();
    if (mode && (mode !== G.mode || !G.started || fresh)) this.startRun(mode);
    G.started = true; G.paused = false;
    document.getElementById('start').classList.add('hidden');
    G.last = performance.now();
  },
};

window.addEventListener('DOMContentLoaded', () => {
  const cv = document.getElementById('cv');
  Render.init(cv);
  if (Tower.hasSave()) {
    document.getElementById('climb').textContent = 'CONTINUE';
    document.getElementById('newclimb').hidden = false;
  }
  Game.init();
  // A charm can be picked by clicking or tapping its card.
  cv.addEventListener('pointerdown', e => {
    const ch = G.choice;
    if (!ch || ch.t <= 24) return;
    const b = cv.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W, y = (e.clientY - b.top) / b.height * H;
    const i = Render.choiceRects(ch.opts.length).findIndex(r => x > r.x && x < r.x + r.w && y > r.y - 12 && y < r.y + r.h);
    if (i >= 0) Tower.takeCharm(ch.opts[i]);
  });
  Input.setSystemHandler(Game.system);
  Input.bindTouch(document);
  document.querySelectorAll('[data-start]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation();
      if (el.dataset.start === 'new') { Tower.wipe(); Game.start('tower', true); } else Game.start(el.dataset.start);
      el.blur();
    });
  });
  window.addEventListener('keydown', e => { if (!G.started && (e.code === 'Enter' || e.code === 'Space')) Game.start('tower'); });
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
  G, FX, Input, Game, Tower, Tiles,
  manual(mode = 'waves') { G.manual = true; Game.startRun(mode); G.started = true; document.getElementById('start').classList.add('hidden'); },
  run(frames) { for (let i = 0; i < frames; i++) Game.advance(1); Render.frame(1); },
  press(action, frames = 2) { Input.set('key', action, true); this.run(frames); Input.set('key', action, false); },
};
