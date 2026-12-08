'use strict';
// Enemy creation, AI, launched-enemy physics and enemy-on-enemy collisions.

function makeEnemy(type, x, y) {
  const T = ENEMY[type];
  const e = makeFighter(x, y, {
    T, type, hw: T.hw, h: T.h, weight: T.weight, jumps: T.jumps, boost: T.boost, drift: T.drift,
    facing: x > CENTER_X ? -1 : 1, state: 'air',
    ai: 'chase', aiT: 0, cd: rand(30, 90), orbit: rand(130, 240), hopCd: rand(10, 40), jumpCd: rand(0, 60),
    tele: 0, atkHit: false, leaping: false, hitSet: new Set(), speedMul: rand(0.85, 1.15),
  });
  e.trail = FX.newTrail({ maxAge: 20, col: 'red', core: 'white' });
  return e;
}

const enemyBusy = e => e.ai === 'windup' || e.ai === 'attack' || e.ai === 'leap';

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

  const A = T.atk;
  if (e.cd > 0) e.cd--;
  switch (e.ai) {
    case 'windup':
      e.vx *= 0.7;
      e.tele = 1 - e.aiT / A.windup;
      if (--e.aiT <= 0) startEnemyAttack(e, p);
      return;
    case 'attack':
      e.vx *= 0.84;
      enemyAttackHit(e, p);
      if (--e.aiT <= 0) { e.ai = 'recover'; e.aiT = A.recovery; }
      return;
    case 'recover':
      e.vx *= 0.85; e.tele = 0;
      if (--e.aiT <= 0) { e.ai = 'chase'; e.cd = rand(A.cd[0], A.cd[1]) * G.wave.cdMul; }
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
  const reachY = e.type === 'hopper' ? 230 : 70;
  if (ready && adx < A.range && Math.abs(dy) < reachY && (e.type !== 'hopper' || adx > 60)) {
    e.ai = 'windup'; e.aiT = A.windup; e.tele = 0;
    FX.telegraph(e);
    Sfx.telegraph(e.type);
    return;
  }

  // Enemies waiting for their turn hang back at their own preferred distance.
  const playerAbove = p.grounded && p.ground && p.ground.soft && e.ground === STAGE;
  const stand = playerAbove ? 10 : ready ? A.range * 0.72 : e.orbit;
  let want = 0;
  if (adx > stand + 14) want = dir; else if (adx < stand - 40) want = -dir;
  if (e.ground) {
    if (want > 0 && e.x > e.ground.x1 - 14) want = 0;
    if (want < 0 && e.x < e.ground.x0 + 14) want = 0;
  }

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

  // Follow the player up to a platform or back down to the stage.
  if (e.jumpCd <= 0 && e.grounded && p.grounded && p.ground && e.type !== 'brute') {
    if (playerAbove && e.x > p.ground.x0 + 6 && e.x < p.ground.x1 - 6) {
      e.vy = -15; e.grounded = false; e.state = 'jump'; e.jumpCd = 90;
      e.sx = 0.8; e.sy = 1.22;
      FX.jumpDust(e.x, e.y, false);
    } else if (e.ground && e.ground.soft && p.ground === STAGE && adx < 320) {
      e.dropT = 14; e.grounded = false; e.jumpCd = 60;
    }
  }
}

function startEnemyAttack(e, p) {
  const A = e.T.atk;
  e.tele = 0; e.atkHit = false;
  if (e.type === 'grunt') {
    e.ai = 'attack'; e.aiT = A.active;
    e.vx = e.facing * A.lunge;
    FX.enemySwing(e);
    Sfx.swoosh(1);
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

function enemyAttackHit(e, p) {
  if (e.atkHit) return;
  const A = e.T.atk;
  const pcy = p.y - p.h / 2;
  if (e.type === 'brute') {
    if (Math.abs(p.x - e.x) < A.reach && p.y > e.y - 80 && p.y < e.y + 40) {
      e.atkHit = Game.hitPlayer(e, A, p.x >= e.x ? 1 : -1, p.x, p.y - 20);
    }
    return;
  }
  const b = A.box, bx = e.x + b.cx * e.facing, by = e.y + b.cy;
  if (Math.abs(bx - p.x) < b.hw + p.hw && Math.abs(by - pcy) < b.hh + p.h / 2) {
    const dir = e.type === 'hopper' ? (e.vx >= 0 ? 1 : -1) : e.facing;
    e.atkHit = Game.hitPlayer(e, A, dir, lerp(bx, p.x, 0.6), lerp(by, pcy, 0.6));
  }
}

// ---- per-frame update ------------------------------------------------------

function updateEnemy(e, p) {
  e.px = e.x; e.py = e.y;
  if (e.flash > 0) e.flash--;
  if (e.invuln > 0) e.invuln--;
  if (e.dropT > 0) e.dropT--;
  if (e.jumpCd > 0) e.jumpCd--;
  e.trailOn = false;
  const half = e.h / 2;

  if (e.hitstun > 0) {
    const speed = Math.hypot(e.vx, e.vy);
    if (e.grounded) { e.hitstun--; e.vx *= 0.86; e.vy = 0; }
    else launchStep(e);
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
      FX.wallBounce(e.x - e.hitWall * e.hw, e.y - half, e.hitWall, Math.abs(e.vx));
      Sfx.bounce(Math.abs(e.vx));
      e.vx = -e.vx * 0.7;
    }
    if (e.justLanded) {
      if (e.tumble && e.landSpeed > 8.5) {
        FX.groundBounce(e.x, e.y, e.landSpeed);
        Sfx.bounce(e.landSpeed);
        e.vy = -e.landSpeed * 0.62; e.vx *= 0.82;
        e.grounded = false; e.ground = null; e.y -= 0.5;
        e.hitstun = Math.max(e.hitstun, 16);
        e.rotV *= -0.7;
      } else if (e.tumble) {
        e.state = 'down'; e.stateT = 22; e.hitstun = 0; e.tumble = false; e.vx *= 0.5;
        FX.landDust(e.x, e.y, 8);
        Sfx.land(8);
      } else {
        FX.landDust(e.x, e.y, e.landSpeed);
      }
    }
    if (e.hitstun <= 0 && e.state === 'hit') {
      e.state = e.grounded ? 'idle' : 'air';
      e.tumble = false; e.passSoft = false; e.idleT = 0;
    }
    if (e.hitstun <= 0) e.hitSet.clear();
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
        if (--e.stateT <= 0) { e.state = 'idle'; e.rot = 0; e.idleT = 0; }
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
        if (e.y > STAGE.y + 30) { e.state = 'air'; e.leaping = false; e.ai = 'chase'; }
        break;
      default:
        thinkEnemy(e, p);
    }
    moveAndCollide(e);
    if (e.justLanded) {
      if (e.ai === 'leap') { e.ai = 'recover'; e.aiT = e.T.atk.recovery; e.leaping = false; }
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
  else if (e.state === 'idle') {
    lean = e.vx * 0.035;
    if (e.ai === 'windup') {
      if (e.type === 'brute') { tsy = 1 + 0.16 * e.tele; tsx = 1 - 0.08 * e.tele; lean = rand(-0.02, 0.02) * e.tele; }
      else if (e.type === 'hopper') { tsy = 1 - 0.3 * e.tele; tsx = 1 + 0.25 * e.tele; }
      else { lean = -e.facing * 0.42 * e.tele; tsy = 1 - 0.08 * e.tele; }
    } else if (e.ai === 'attack') {
      if (e.type === 'brute') { tsy = 0.74; tsx = 1.26; }
      else { lean = e.facing * 0.5; tsx = 1.18; tsy = 0.9; }
    }
  }
  e.lean = lerp(e.lean, lean, 0.35);
  e.sx = lerp(e.sx, tsx, 0.22); e.sy = lerp(e.sy, tsy, 0.22);

  if (e.x < BLAST.left || e.x > BLAST.right || e.y < BLAST.top || e.y > BLAST.bottom) Game.koEnemy(e);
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
      if (!b.grounded || b.hitstun > 0 || b.state !== 'idle' || a.ground !== b.ground) continue;
      const dx = b.x - a.x, min = (a.hw + b.hw) * 1.1;
      if (Math.abs(dx) < min) {
        const push = (min - Math.abs(dx)) * 0.12 * (dx >= 0 ? 1 : -1);
        if (!enemyBusy(a)) a.x -= push;
        if (!enemyBusy(b)) b.x += push;
      }
    }
  }
}
