'use strict';
// Enemy creation, AI, launched-enemy physics and enemy-on-enemy collisions.
// Attacks follow the kit's anatomy: prepare (a readable telegraph), release (the
// hit), recover (the opening), plus a cooldown and a cap on simultaneous attackers.

function makeEnemy(type, x, y) {
  const T = ENEMY[type];
  const e = makeFighter(x, y, {
    T, type, hw: T.hw, h: T.h, weight: T.weight, jumps: T.jumps, boost: T.boost, drift: T.drift,
    facing: x > CENTER_X ? -1 : 1, state: 'air',
    ai: 'chase', aiT: 0, aiMax: 1, cd: rand(30, 90), orbit: rand(130, 240), hopCd: rand(10, 40), jumpCd: rand(0, 60),
    tele: 0, atkHit: false, leaping: false, hitSet: new Set(), speedMul: rand(0.85, 1.15),
    // tower state
    aggro: !Tiles.on, asleep: false, pack: 0, home: x, patrol: randSign(), patrolT: rand(20, 120),
    frozen: 0, pin: 0, fleeCd: 0, hitMe: false, pendingSplat: 0, dvx: 0, dvy: 0, stunned: false,
    poise: 0, broken: 0, finish: false, bm: null, moveCd: {},
  });
  e.trail = FX.newTrail({ maxAge: 20, col: 'red', core: 'white' });
  return e;
}

const enemyBusy = e => e.ai === 'windup' || e.ai === 'attack' || e.ai === 'leap';
const cdRoll = A => rand(A.cd[0], A.cd[1]) * G.wave.cdMul;

function enemySees(e, p) {
  return !p.dead && Math.abs(p.x - e.x) < 9 * TILE && Math.abs(p.y - e.y) < 4.2 * TILE && Tiles.los(e.x, e.y - e.h * 0.7, p.x, p.y - 46);
}
// An enemy notices the player; so does the rest of its pack.
function alertEnemy(e, quiet) {
  if (e.aggro) return;
  for (const o of G.enemies) {
    if (o.aggro || (o !== e && o.pack !== e.pack)) continue;
    o.aggro = true; o.cd = Math.max(o.cd, rand(24, 60));
    if (o.asleep) { o.asleep = false; o.ai = 'wake'; o.aiT = 22; o.invuln = 6; }
    if (!quiet) FX.alert(o);
  }
  if (!quiet) Sfx.alert();
}
// Keeps a walker on its strip of ground unless stepping off is safe and wanted.
function ledgeClamp(e, want, mayDrop) {
  const g = e.ground;
  if (!g) return want;
  if (want > 0 && e.x > g.x1 - 14 && !(mayDrop && g.dropR)) return 0;
  if (want < 0 && e.x < g.x0 + 14 && !(mayDrop && g.dropL)) return 0;
  return want;
}

// ---- AI (only runs while standing on the ground and not stunned) -----------

function thinkEnemy(e, p) {
  const T = e.T;
  e.rot = 0;

  if (T.passive) {
    // Training dummy: face the player and wander back to the middle if left near an edge.
    e.idleT++;
    e.facing = p.x >= e.x ? 1 : -1;
    const off = CENTER_X - e.x;
    if (e.idleT > 70 && Math.abs(off) > 230) { e.vx = approach(e.vx, Math.sign(off) * 2.6, 0.3); e.facing = Math.sign(off); }
    else e.vx *= 0.75;
    if (e.ground && e.ground.soft && e.idleT > 110) { e.dropT = 14; e.grounded = false; }
    return;
  }
  if (e.frozen > 0 || e.broken > 0) { e.vx *= 0.75; e.tele = 0; return; }
  if (!e.aggro) { idleEnemy(e, p); return; }
  if (T.boss) { thinkBoss(e, p); return; }
  if (T.ranged) { thinkArcher(e, p); return; }

  const A = T.atk;
  if (e.cd > 0) e.cd--;
  switch (e.ai) {
    case 'windup':
      e.vx *= 0.7;
      e.tele = 1 - e.aiT / A.windup;
      if (--e.aiT <= 0) startEnemyAttack(e, p);
      return;
    case 'attack':
      if (e.type === 'charger') {
        // Dash until it runs out, reaches a ledge or meets a wall (which stuns it).
        const g = e.ground, edge = g && (e.facing > 0 ? e.x > g.x1 - 30 : e.x < g.x0 + 30);
        e.vx = e.facing * A.dash;
        enemyAttackHit(e, p);
        if ((G.frame & 1) === 0) FX.ghost(e, T.glow, 8);
        if (e.hitWall) {
          e.stunned = true; e.ai = 'recover'; e.aiT = A.recovery + 50; e.vx = -e.facing * 4;
          FX.wallBounce(e.x + e.facing * e.hw, e.y - e.h / 2, -e.facing, 12);
          Sfx.clank(); Sfx.bounce(10);
        } else if (--e.aiT <= 0 || edge) { e.ai = 'recover'; e.aiT = A.recovery; }
        return;
      }
      e.vx *= 0.84;
      enemyAttackHit(e, p);
      if (--e.aiT <= 0) { e.ai = 'recover'; e.aiT = A.recovery; }
      return;
    case 'recover':
      e.vx *= 0.85; e.tele = 0;
      if (--e.aiT <= 0) { e.ai = 'chase'; e.stunned = false; e.cd = cdRoll(A); }
      return;
    case 'leap':                       // landed without the landing handler seeing it
      e.ai = 'recover'; e.aiT = A.recovery; e.leaping = false;
      return;
  }

  // chase
  const dx = p.x - e.x, adx = Math.abs(dx), dy = p.y - e.y, dir = dx >= 0 ? 1 : -1;
  e.facing = dir;
  if (p.dead) { e.vx *= 0.8; return; }

  const ready = e.cd <= 0 && p.invuln <= 0 && Game.tokenFree();
  const reachY = e.type === 'hopper' ? 230 : e.type === 'charger' ? 54 : 70;
  if (ready && adx < A.range && Math.abs(dy) < reachY && (e.type !== 'hopper' || adx > 60)
    && (e.type !== 'charger' || (adx > 120 && Tiles.los(e.x, e.y - 50, p.x, p.y - 46)))) {
    e.ai = 'windup'; e.aiT = A.windup; e.tele = 0;
    FX.telegraph(e);
    Sfx.telegraph(e.type);
    return;
  }

  // Enemies waiting for their turn hang back at their own preferred distance.
  const playerAbove = Tiles.on ? (p.grounded && p.y < e.y - 70 && adx < 240) : (p.grounded && p.ground && p.ground.soft && e.ground === STAGE);
  const stand = playerAbove ? 10 : ready ? A.range * 0.72 : e.type === 'charger' ? Math.min(e.orbit + 120, 330) : e.orbit;
  let want = 0;
  if (adx > stand + 14) want = dir; else if (adx < stand - 40) want = -dir;
  want = ledgeClamp(e, want, Tiles.on && want === dir && p.y > e.y + 50);

  if (e.type === 'hopper') {
    e.vx *= 0.8;
    if (--e.hopCd <= 0 && want) {
      e.vy = -rand(7, 9.5); e.vx = want * T.speed * e.speedMul;
      e.grounded = false; e.state = 'jump'; e.hopCd = rand(16, 38);
      e.sx = 0.8; e.sy = 1.2;
    }
  } else {
    e.vx = approach(e.vx, want * T.speed * e.speedMul, 0.35);
  }

  // Follow the player up to a platform or back down.
  if (e.jumpCd <= 0 && e.grounded && p.grounded && p.ground && e.type !== 'brute' && e.type !== 'charger') {
    const canRise = Tiles.on
      ? playerAbove && p.y > e.y - 215 && (p.ground.soft || Tiles.clearAbove(e.x, e.y - e.h, p.y - e.h - 12))
      : playerAbove;
    const canDrop = Tiles.on ? p.y > e.y + 50 : p.ground === STAGE;
    if (canRise && e.x > p.ground.x0 + 6 && e.x < p.ground.x1 - 6) {
      e.vy = -15; e.grounded = false; e.state = 'jump'; e.jumpCd = 90;
      e.sx = 0.8; e.sy = 1.22;
      FX.jumpDust(e.x, e.y, false);
    } else if (e.ground && e.ground.soft && canDrop && adx < 320) {
      e.dropT = 14; e.grounded = false; e.jumpCd = 60;
    }
  }
}

// Not yet aware of the player: walkers pace their strip of ground, the rest wait.
function idleEnemy(e, p) {
  e.idleT++;
  if (!e.asleep && enemySees(e, p)) { alertEnemy(e); return; }
  if (e.asleep) {
    if (!p.dead && Math.abs(p.x - e.x) < 6.5 * TILE && p.y > e.y - 40 && p.y - e.y < 7 * TILE && Tiles.los(e.x, e.y + 10, p.x, p.y - 46)) alertEnemy(e);
    return;
  }
  const T = e.T;
  if (T.flier || T.ranged || T.boss || e.type === 'hopper') { e.vx *= 0.8; return; }
  if (--e.patrolT <= 0) { e.patrol = e.patrol ? 0 : randSign(); e.patrolT = e.patrol ? rand(60, 160) : rand(40, 110); }
  let want = e.patrol;
  if (want && Math.abs(e.x + want * 20 - e.home) > 3 * TILE) want = e.patrol = -want;
  if (want && ledgeClamp(e, want, false) === 0) want = e.patrol = -want;
  if (e.hitWall) e.patrol = -e.patrol;
  if (want) e.facing = want;
  e.vx = approach(e.vx, want * T.speed * 0.45, 0.2);
}

function startEnemyAttack(e, p) {
  const A = e.T.atk;
  e.tele = 0; e.atkHit = false;
  if (e.type === 'grunt') {
    e.ai = 'attack'; e.aiT = A.active;
    e.vx = e.facing * A.lunge;
    FX.enemySwing(e);
    Sfx.swoosh(1);
  } else if (e.type === 'charger') {
    e.ai = 'attack'; e.aiT = A.active; e.hitWall = 0;
    FX.dashStart(e.x, e.y, e.facing, true);
    Sfx.dash(); Sfx.swoosh(2);
  } else if (e.type === 'hopper') {
    const dx = p.x - e.x;
    e.facing = dx >= 0 ? 1 : -1;
    e.vx = e.facing * clamp(Math.abs(dx) / 22, 5, 11.5);
    e.vy = p.y < e.y - 60 ? -13 : -10.5;
    e.grounded = false; e.state = 'jump'; e.ai = 'leap'; e.leaping = true;
    e.sx = 0.75; e.sy = 1.3;
    FX.jumpDust(e.x, e.y, false);
    Sfx.swoosh(1);
  } else {
    e.ai = 'attack'; e.aiT = A.active;
    FX.bruteSlam(e, A.reach);
    Sfx.slam();
  }
}

function boxHitsPlayer(e, p, A, b, dir) {
  const pcy = p.y - p.h / 2, bx = e.x + b.cx * e.facing, by = e.y + b.cy;
  if (Math.abs(bx - p.x) < b.hw + p.hw && Math.abs(by - pcy) < b.hh + p.h / 2) {
    return Game.hitPlayer(e, A, dir, lerp(bx, p.x, 0.6), lerp(by, pcy, 0.6));
  }
  return false;
}

function enemyAttackHit(e, p) {
  if (e.atkHit) return;
  const A = e.T.atk;
  if (e.type === 'brute') {
    if (Math.abs(p.x - e.x) < A.reach && p.y > e.y - 80 && p.y < e.y + 40) {
      e.atkHit = Game.hitPlayer(e, A, p.x >= e.x ? 1 : -1, p.x, p.y - 20);
    }
    return;
  }
  const dir = e.type === 'hopper' || e.T.flier ? (e.vx >= 0 ? 1 : -1) : e.facing;
  e.atkHit = boxHitsPlayer(e, p, A, A.box, dir);
}

// ---- archer ---------------------------------------------------------------

function thinkArcher(e, p) {
  const A = e.T.atk;
  if (e.cd > 0) e.cd--;
  if (e.fleeCd > 0) e.fleeCd--;
  const dx = p.x - e.x, adx = Math.abs(dx), dy = p.y - e.y, dir = dx >= 0 ? 1 : -1;
  const ex = e.x, ey = e.y - e.h * 0.62;
  switch (e.ai) {
    case 'windup': {
      e.vx *= 0.7; e.facing = dir;
      e.tele = 1 - e.aiT / A.windup;
      const ang = clampAim(Math.atan2(p.y - 46 - ey, p.x - ex), dir, 0.95);
      if (e.aiT % 4 === 0) FX.line(ex, ey, ang, 30, 60 + e.tele * 300, 40, { w: 2, col: 'yellow', life: 5 });
      if (--e.aiT <= 0) {
        Tower.shoot(ex + Math.cos(ang) * 26, ey + Math.sin(ang) * 26, ang, A.shot, A, e.T.glow);
        e.vx = -dir * 3;
        e.ai = 'recover'; e.aiT = A.recovery; e.tele = 0;
      }
      return;
    }
    case 'recover':
      e.vx *= 0.85;
      if (--e.aiT <= 0) { e.ai = 'chase'; e.cd = cdRoll(A); }
      return;
    case 'attack': case 'leap': e.ai = 'chase'; return;
  }
  e.facing = dir;
  if (p.dead) { e.vx *= 0.8; return; }
  // Hop back when the player closes in.
  if (adx < A.flee && Math.abs(dy) < 130 && e.fleeCd <= 0) {
    e.vx = -dir * 9; e.vy = -7; e.grounded = false; e.state = 'jump'; e.fleeCd = 85;
    e.sx = 0.82; e.sy = 1.2;
    FX.jumpDust(e.x, e.y, false);
    return;
  }
  if (e.cd <= 0 && p.invuln <= 0 && adx < A.range && Math.abs(dy) < 5 * TILE && Game.tokenFree() && Tiles.los(ex, ey, p.x, p.y - 46)) {
    e.ai = 'windup'; e.aiT = A.windup; e.tele = 0;
    FX.telegraph(e);
    Sfx.telegraph('hopper');
    return;
  }
  let want = adx < A.keep[0] ? -dir : adx > A.keep[1] ? dir : 0;
  want = ledgeClamp(e, want, false);
  e.vx = approach(e.vx, want * e.T.speed * e.speedMul, 0.35);
}
// Limits an aim angle to a cone around straight ahead.
function clampAim(ang, dir, cone) {
  const base = dir > 0 ? 0 : Math.PI;
  return base + clamp(wrapAngle(ang - base), -cone, cone);
}

// ---- swooper (flies; no gravity while awake) --------------------------------

function thinkSwooper(e, p) {
  const A = e.T.atk;
  if (e.cd > 0) e.cd--;
  if (e.frozen > 0) { e.vx *= 0.8; e.vy *= 0.8; e.tele = 0; return; }
  if (!e.aggro) { e.vx = 0; e.vy = 0; e.rot = Math.PI; idleEnemy(e, p); return; }
  const cx = e.x, cy = e.y - e.h / 2;
  const dx = p.x - cx, dy = (p.y - 46) - cy, dist = Math.hypot(dx, dy) || 1;
  switch (e.ai) {
    case 'wake':
      e.rot = lerp(e.rot, 0, 0.2); e.vy = approach(e.vy, 2.5, 0.3); e.vx *= 0.9;
      if (--e.aiT <= 0) { e.ai = 'chase'; e.rot = 0; }
      return;
    case 'windup':
      e.tele = 1 - e.aiT / A.windup;
      e.facing = dx >= 0 ? 1 : -1;
      e.vx = approach(e.vx, -dx / dist * 1.6, 0.3); e.vy = approach(e.vy, -dy / dist * 1.6 - 0.4, 0.3);
      if (--e.aiT <= 0) {
        e.dvx = dx / dist * A.dive; e.dvy = dy / dist * A.dive;
        e.ai = 'attack'; e.aiT = A.active; e.atkHit = false; e.tele = 0;
        e.hitWall = 0; e.hitCeil = 0;
        Sfx.swoosh(1);
      }
      return;
    case 'attack':
      e.vx = e.dvx; e.vy = e.dvy;
      e.rot = Math.atan2(e.dvy, e.dvx) + (e.dvx < 0 ? Math.PI : 0);
      enemyAttackHit(e, p);
      if ((G.frame & 1) === 0) FX.ghost(e, e.T.glow, 7);
      if (--e.aiT <= 0 || e.hitWall || e.hitCeil || e.landed) { e.ai = 'recover'; e.aiT = A.recovery; }
      return;
    case 'recover':
      e.rot = lerp(e.rot, 0, 0.25);
      e.vx *= 0.9; e.vy = approach(e.vy, -1.8, 0.3);
      if (--e.aiT <= 0) { e.ai = 'chase'; e.cd = cdRoll(A); }
      return;
    default: e.ai = 'chase';
  }
  e.rot = 0;
  e.facing = dx >= 0 ? 1 : -1;
  if (p.dead) { e.vx *= 0.9; e.vy *= 0.9; return; }
  if (e.cd <= 0 && p.invuln <= 0 && dist < A.range && dist > 110 && Game.tokenFree() && Tiles.los(cx, cy, p.x, p.y - 46)) {
    e.ai = 'windup'; e.aiT = A.windup;
    FX.telegraph(e);
    Sfx.telegraph('hopper');
    return;
  }
  // hover up and to one side of the player
  const tx = p.x - e.facing * (150 + (e.id % 3) * 40), ty = p.y - 215 - (e.id % 4) * 16 + Math.sin(G.frame * 0.07 + e.id) * 14;
  const sp = e.T.speed * e.speedMul;
  e.vx = approach(e.vx, clamp((tx - cx) * 0.05, -sp, sp), 0.25);
  e.vy = approach(e.vy, clamp((ty - cy) * 0.05, -sp, sp), 0.25);
}

// ---- bosses ---------------------------------------------------------------

function thinkBoss(e, p) {
  const T = e.T, phase2 = e.damage > T.limit * 0.5, M = e.bm ? BOSS_MOVES[e.bm] : null;
  for (const k in e.moveCd) if (e.moveCd[k] > 0) e.moveCd[k]--;
  if (e.cd > 0) e.cd--;
  const dx = p.x - e.x, adx = Math.abs(dx), dy = p.y - e.y, dir = dx >= 0 ? 1 : -1;
  switch (e.ai) {
    case 'windup':
      e.vx *= 0.7;
      e.tele = 1 - e.aiT / e.aiMax;
      if (e.aiT > e.aiMax * 0.4) e.facing = dir;
      if (--e.aiT <= 0) bossRelease(e, p, M);
      return;
    case 'attack':
      if (e.bm === 'charge') {
        const g = e.ground, edge = g && (e.facing > 0 ? e.x > g.x1 - 50 : e.x < g.x0 + 50);
        e.vx = e.facing * M.dash;
        if (!e.atkHit) e.atkHit = boxHitsPlayer(e, p, M, M.box, e.facing);
        if ((G.frame & 1) === 0) FX.ghost(e, T.glow, 9);
        if (e.hitWall) {
          e.stunned = true; e.ai = 'recover'; e.aiT = M.recovery + 55; e.vx = -e.facing * 5;
          FX.wallBounce(e.x + e.facing * e.hw, e.y - e.h / 2, -e.facing, 18);
          FX.shake(0.5); Sfx.slam();
        } else if (--e.aiT <= 0 || edge) { e.ai = 'recover'; e.aiT = M.recovery; }
      } else {
        e.vx *= 0.84;
        if (!e.atkHit) e.atkHit = boxHitsPlayer(e, p, M, M.box, e.facing);
        if (--e.aiT <= 0) { e.ai = 'recover'; e.aiT = M.recovery; }
      }
      return;
    case 'leap': bossSlam(e, p); return;
    case 'recover':
      e.vx *= 0.85; e.tele = 0;
      if (--e.aiT <= 0) { e.ai = 'chase'; e.stunned = false; e.bm = null; e.cd = rand(26, 54) * (phase2 ? 0.55 : 1); }
      return;
  }
  e.facing = dir;
  if (p.dead) { e.vx *= 0.8; return; }
  if (e.cd <= 0 && p.invuln <= 0) {
    const opts = [];
    for (const name of T.moves) {
      if (e.moveCd[name] > 0) continue;
      if (name === 'sweep' && adx < 215 && Math.abs(dy) < 150) opts.push(name, name);
      if (name === 'charge' && adx > 200 && adx < 780 && Math.abs(dy) < 90) opts.push(name);
      if (name === 'leap' && (adx > 250 || dy < -130)) opts.push(name);
      if (name === 'volley' && adx > 230) opts.push(name);
    }
    if (opts.length) {
      const name = pick(opts), m = BOSS_MOVES[name];
      e.bm = name; e.ai = 'windup'; e.aiT = e.aiMax = Math.round(m.windup * (phase2 ? 0.75 : 1));
      e.moveCd[name] = m.cd * (phase2 ? 0.7 : 1);
      e.atkHit = false;
      FX.telegraph(e);
      Sfx.telegraph('brute');
      return;
    }
  }
  const want = ledgeClamp(e, adx > 150 ? dir : 0, false);
  e.vx = approach(e.vx, want * T.speed * (phase2 ? 1.25 : 1), 0.3);
}

function bossRelease(e, p, M) {
  const phase2 = e.damage > e.T.limit * 0.5;
  e.tele = 0; e.atkHit = false;
  if (e.bm === 'sweep') {
    e.ai = 'attack'; e.aiT = M.active; e.vx = e.facing * M.lunge;
    FX.bossSwing(e);
    Sfx.swoosh(3);
  } else if (e.bm === 'charge') {
    e.ai = 'attack'; e.aiT = M.active; e.hitWall = 0;
    FX.dashStart(e.x, e.y, e.facing, true);
    Sfx.dash(); Sfx.swoosh(3);
  } else if (e.bm === 'leap') {
    const dx = p.x - e.x;
    e.facing = dx >= 0 ? 1 : -1;
    e.vx = clamp(dx / 36, -13, 13); e.vy = -17.5;
    e.grounded = false; e.state = 'jump'; e.ai = 'leap';
    e.sx = 0.8; e.sy = 1.25;
    FX.jumpDust(e.x, e.y, false);
    Sfx.swoosh(2);
  } else {
    const ex = e.x + e.facing * 30, ey = e.y - e.h * 0.6, n = phase2 ? 5 : 3;
    const base = clampAim(Math.atan2(p.y - 46 - ey, p.x - ex), e.facing, 0.9);
    for (let i = 0; i < n; i++) Tower.shoot(ex, ey, base + (i - (n - 1) / 2) * 0.2, M.shot, M, e.T.glow);
    e.ai = 'recover'; e.aiT = M.recovery;
  }
}

// The boss lands from a leap: a shockwave around it, and in its second phase a wave along the floor each way.
function bossSlam(e, p) {
  const M = BOSS_MOVES.leap;
  e.ai = 'recover'; e.aiT = M.recovery; e.leaping = false;
  FX.bruteSlam(e, M.reach);
  Sfx.slam();
  if (Math.abs(p.x - e.x) < M.reach && p.y > e.y - 90 && p.y < e.y + 40) Game.hitPlayer(e, M, p.x >= e.x ? 1 : -1, p.x, p.y - 20);
  if (e.damage > e.T.limit * 0.5) for (const d of [-1, 1]) Tower.shoot(e.x + d * 60, e.y - 34, d > 0 ? 0 : Math.PI, 8.5, BOSS_MOVES.wave, e.T.glow, { wave: true, life: 90 });
}

// ---- per-frame update ------------------------------------------------------

function updateEnemy(e, p) {
  e.px = e.x; e.py = e.y;
  if (e.pin > 0) { e.pin--; e.vx = 0; e.vy = 0; e.flash = 3; if (e.hitstun < 6) e.hitstun = 6; return; }   // held by the spell's cut
  if (e.flash > 0) e.flash--;
  if (e.invuln > 0) e.invuln--;
  if (e.dropT > 0) e.dropT--;
  if (e.jumpCd > 0) e.jumpCd--;
  if (e.frozen > 0) e.frozen--;
  if (e.broken > 0 && --e.broken === 0) e.poise = 0;
  if (e.poise > 0 && e.broken <= 0) e.poise = Math.max(0, e.poise - 0.1);
  e.trailOn = false;
  const half = e.h / 2, flier = e.T.flier;

  if (e.hitstun > 0) {
    if (e.pendingSplat) {                 // driven into the floor it was standing on
      const v = e.pendingSplat; e.pendingSplat = 0;
      if (Tower.impact(e, v, e.x, e.y, 0, -1)) return;
    }
    const speed = Math.hypot(e.vx, e.vy);
    if (e.grounded) { e.hitstun--; e.vx *= 0.86; e.vy = 0; }
    else {
      launchStep(e);
      // Launched off its feet, an enemy tumbles until it lands: it cannot right itself in the air.
      // (In the arena it still gets its recovery once it is past the edge of the stage.)
      if (e.hitstun < 1 && e.tumble && !flier && !e.T.boss && (Tiles.on || (e.x > STAGE.x0 && e.x < STAGE.x1 && e.y <= STAGE.y))) e.hitstun = 1;
    }
    e.passSoft = e.tumble && speed > 10;
    if (e.tumble) {
      e.rot += e.rotV;
      if (speed > 11) {
        e.trailOn = true;
        FX.trailPoint(e.trail, e.x, e.y - half, clamp(speed * 1.5, 14, 44) * (e.hw / 22));
        if (Math.random() < 0.8) FX.spark(e.x + rand(-16, 16), e.y - half + rand(-30, 30), Math.atan2(-e.vy, -e.vx) + rand(-0.4, 0.4), rand(2, speed * 0.5), { col: pick(FIRE), grav: 0.05, life: rand(10, 22) });
        if (Math.random() < 0.5) FX.ember(e.x + rand(-14, 14), e.y - half + rand(-30, 30), -e.vx * 0.1, -e.vy * 0.1, { life: rand(20, 45) });
      }
    }
    moveAndCollide(e);
    if (e.hitWall && e.tumble && Math.abs(e.vx) > 5) {
      const v = Math.abs(e.vx), wx = e.x - e.hitWall * e.hw;
      if (Tiles.on && Tower.impact(e, v, wx, e.y - half, e.hitWall, 0)) return;
      FX.wallBounce(wx, e.y - half, e.hitWall, v);
      Sfx.bounce(v);
      e.vx = -e.vx * 0.7;
    }
    if (e.hitCeil && e.tumble) {
      if (Tower.impact(e, e.hitCeil, e.x, e.y - e.h, 0, 1)) return;
      FX.ceilBounce(e.x, e.y - e.h, e.hitCeil);
      Sfx.bounce(e.hitCeil);
      e.vy = e.hitCeil * 0.5; e.rotV *= -0.7;
    }
    if (e.justLanded) {
      if (e.tumble && e.landSpeed > 8.5) {
        if (Tiles.on && Tower.impact(e, e.landSpeed, e.x, e.y, 0, -1)) return;
        FX.groundBounce(e.x, e.y, e.landSpeed);
        Sfx.bounce(e.landSpeed);
        e.vy = -e.landSpeed * 0.62; e.vx *= 0.82;
        e.grounded = false; e.ground = null; e.y -= 0.5;
        e.hitstun = Math.max(e.hitstun, 16);
        e.rotV *= -0.7;
      } else if (e.tumble) {
        if (e.finish) { Game.koEnemy(e, { x: e.x, y: e.y, ang: -Math.PI / 2 }); return; }
        e.state = 'down'; e.stateT = flier ? 10 : 22; e.hitstun = 0; e.tumble = false; e.vx *= 0.5;
        FX.landDust(e.x, e.y, 8);
        Sfx.land(8);
      } else {
        FX.landDust(e.x, e.y, e.landSpeed);
      }
    }
    if (e.hitstun <= 0 && e.state === 'hit') {
      if (e.finish) { Game.koEnemy(e, { x: e.x, y: e.y - half, ang: -Math.PI / 2 }); return; }
      e.state = e.grounded ? 'idle' : 'air';
      e.tumble = false; e.passSoft = false; e.idleT = 0;
    }
    if (e.hitstun <= 0) e.hitSet.clear();
  } else if (flier && e.state !== 'down' && e.state !== 'getup') {
    e.passSoft = true; e.state = 'air';
    thinkSwooper(e, p);
    moveAndCollide(e);
    e.landed = e.grounded;
    e.grounded = false; e.ground = null;
  } else {
    e.passSoft = false;
    if (!e.grounded && e.state !== 'air' && e.state !== 'jump') {
      e.state = 'air';
      if (enemyBusy(e)) { e.ai = 'chase'; e.tele = 0; e.leaping = false; }
    }
    switch (e.state) {
      case 'down': {
        e.vx *= 0.8;
        const w = wrapAngle(e.rot);
        e.rot = lerp(w, (w >= 0 ? 1 : -1) * Math.PI / 2, 0.4);
        if (--e.stateT <= 0) { e.state = 'getup'; e.stateT = 12; }
        break;
      }
      case 'getup':
        e.vx *= 0.8;
        e.rot = lerp(e.rot, 0, 0.35);
        if (--e.stateT <= 0) { e.state = flier ? 'air' : 'idle'; e.rot = 0; e.idleT = 0; if (flier) { e.ai = 'recover'; e.aiT = 14; } }
        break;
      case 'air':
        e.jumped = 0;
        recoverStep(e);
        if (e.jumped) {
          FX.jumpDust(e.x, e.y, true); Sfx.jump(true); e.sx = 0.8; e.sy = 1.22;
          if (e.jumped === 2) { FX.ring(e.x, e.y - half, 10, 80, { col: 'blue', w: 6, life: 14 }); FX.light(e.x, e.y - half, 150, 'blue', 14, 0.5); }
        }
        e.rot = lerp(wrapAngle(e.rot), 0, 0.2);
        break;
      case 'jump':                     // a deliberate hop or leap: keep the horizontal speed
        e.vy = Math.min(e.vy + 0.55, 14);
        if (e.leaping) {
          enemyAttackHit(e, p);
          e.rot += e.facing * 0.32;
          if ((G.frame & 1) === 0) FX.ghost(e, e.T.glow, 8);
        }
        if (!Tiles.on && e.y > STAGE.y + 30) { e.state = 'air'; e.leaping = false; e.ai = 'chase'; }
        break;
      default:
        thinkEnemy(e, p);
    }
    if (e.T.boss && e.broken > 0 && e.state === 'idle' && (G.frame & 7) === 0) FX.dazed(e);
    moveAndCollide(e);
    if (e.justLanded) {
      if (e.ai === 'leap') {
        if (e.T.boss) bossSlam(e, p);
        else { e.ai = 'recover'; e.aiT = e.T.atk.recovery; e.leaping = false; }
      }
      e.state = 'idle'; e.idleT = 0; e.rot = 0;
      e.jumps = e.T.jumps; e.boost = e.T.boost;
      const s = clamp(e.landSpeed / 20, 0.1, 0.4); e.sx = 1 + s; e.sy = 1 - s;
      FX.landDust(e.x, e.y, e.landSpeed);
      Sfx.land(e.landSpeed * 0.6);
    }
  }

  // cosmetic lean and squash
  let lean = 0, tsx = 1, tsy = 1;
  if (e.state === 'hit' && !e.tumble) lean = Math.sign(e.vx) * 0.3 * Math.min(1, Math.abs(e.vx) / 4);
  else if (flier) {
    if (e.ai === 'windup') { tsx = 1 - 0.2 * e.tele; tsy = 1 + 0.3 * e.tele; }
    else if (e.ai === 'attack') { tsx = 1.3; tsy = 0.8; }
  } else if (e.state === 'idle') {
    lean = e.vx * 0.035;
    if (e.ai === 'windup') {
      if (e.type === 'brute' || (e.T.boss && e.bm === 'leap')) { tsy = 1 + 0.16 * e.tele; tsx = 1 - 0.08 * e.tele; lean = rand(-0.02, 0.02) * e.tele; }
      else if (e.type === 'hopper') { tsy = 1 - 0.3 * e.tele; tsx = 1 + 0.25 * e.tele; }
      else if (e.T.ranged || e.bm === 'volley') { lean = -e.facing * 0.16 * e.tele; tsy = 1 + 0.06 * e.tele; }
      else { lean = -e.facing * 0.42 * e.tele; tsy = 1 - 0.08 * e.tele; }
    } else if (e.ai === 'attack') {
      if (e.type === 'brute') { tsy = 0.74; tsx = 1.26; }
      else { lean = e.facing * 0.5; tsx = 1.18; tsy = 0.9; }
    } else if (e.stunned || e.broken > 0) { lean = Math.sin(G.frame * 0.25 + e.id) * 0.12; tsy = 0.94; }
  }
  e.lean = lerp(e.lean, lean, 0.35);
  e.sx = lerp(e.sx, tsx, 0.22); e.sy = lerp(e.sy, tsy, 0.22);

  if (Tiles.on) Tower.bounds(e);
  else if (e.x < BLAST.left || e.x > BLAST.right || e.y < BLAST.top || e.y > BLAST.bottom) Game.koEnemy(e);
}

// A launched enemy that flies into another one hits it, and passes the launch on.
function resolveChains() {
  const es = G.enemies;
  for (const a of es) {
    if (a.dead || !a.tumble || a.hitstun <= 0) continue;
    const sp = Math.hypot(a.vx, a.vy);
    if (sp < 9) continue;
    for (const b of es) {
      if (b === a || b.dead || b.invuln > 0 || a.hitSet.has(b.id) || b.hitSet.has(a.id)) continue;
      if (b.tumble && b.hitstun > 0 && Math.hypot(b.vx, b.vy) >= sp - 2) continue;
      if (Math.abs(a.x - b.x) < a.hw + b.hw + 8 && Math.abs((a.y - a.h / 2) - (b.y - b.h / 2)) < (a.h + b.h) * 0.42) {
        Game.chainHit(a, b, sp);
        break;
      }
    }
  }
}

// Standing enemies nudge apart so a crowd does not collapse into one spot.
function separateEnemies() {
  const es = G.enemies;
  for (let i = 0; i < es.length; i++) {
    const a = es[i];
    if (!a.grounded || a.hitstun > 0 || a.state !== 'idle') continue;
    for (let j = i + 1; j < es.length; j++) {
      const b = es[j];
      if (!b.grounded || b.hitstun > 0 || b.state !== 'idle') continue;
      if (Tiles.on ? Math.abs(a.y - b.y) > 40 : a.ground !== b.ground) continue;
      const dx = b.x - a.x, min = (a.hw + b.hw) * 1.1;
      if (Math.abs(dx) < min) {
        const push = (min - Math.abs(dx)) * 0.12 * (dx >= 0 ? 1 : -1);
        if (!enemyBusy(a) && !(Tiles.on && Tiles.blocked(a.x - push - Math.sign(push) * a.hw, a.y - 20))) a.x -= push;
        if (!enemyBusy(b) && !(Tiles.on && Tiles.blocked(b.x + push + Math.sign(push) * b.hw, b.y - 20))) b.x += push;
      }
    }
  }
}
