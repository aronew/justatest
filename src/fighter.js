'use strict';
// Shared fighter physics and the player controller.

// The shape follows the kit's movement notes: ground control is instant, and every jump rises
// under its own high gravity and falls under a lower one. Holding jump floats the top of the
// arc: while the button is down and the rise has slowed below HOLD_V, gravity drops to
// HOLD_GRAV. A tap rises under the full gravity all the way, so it is a short, fixed hop.
// Letting go never touches the speed. Walls can be slid down and kicked off.
// The kit's numbers are scaled by this hero's pace (it runs 1.4 times faster than the kit's).
const PHYS = {
  GRAV: 0.70, MAXFALL: 17, FASTFALL: 25,
  HANG_V: 2.4, HANG: 0.5,                // within this speed of the top of an arc, gravity is halved: a short hang
  RUN_MAX: 7.8, RUN_ACC: 3.4, STOP: 0.45, AIR_MAX: 7.6, AIR_ACC: 1.05, AIR_DRAG: 0.9,
  JUMP: -23.7, JUMP_GRAV: 2.61,          // a tap peaks at 1.5 tiles, a held jump at 2.4
  DJUMP: -18.9, DJUMP_GRAV: 1.33,        // a tap adds 1.95 tiles, a held one 2.5
  HOLD_V: 9.8, HOLD_GRAV: 0.70,         // the float while jump is held
  RISE_GRAV: 0.78,                       // the launcher's own rise
  WALL_JUMP: -19.5, WALL_GRAV: 1.0, WALL_PUSH: 11.5, WALL_LOCK: 9, WALL_SLIDE: 4.2, WALL_GRACE: 6, WALL_FALL: 0.86, WALL_CUT: 2.4,   // a kick rises ~190 px and falls a little harder; released early it stops sooner
  DASH_SPEED: 19, DASH_T: 11, DASH_CD: 22, DASH_DODGE: 9,
};
// Launch physics for whoever is in hit-stun.
const LAUNCH = { DRAG_X: 0.978, DRAG_Y: 0.985, GRAV: 0.52, MAXFALL: 17, TUMBLE_KB: 8 };

let nextFighterId = 1;

function makeFighter(x, y, opts) {
  return Object.assign({
    id: nextFighterId++,
    x, y, px: x, py: y, vx: 0, vy: 0, facing: 1,
    hw: 22, h: 92, weight: 1,
    grounded: false, ground: null, justLanded: false, landSpeed: 0, hitWall: 0,
    coyote: 0, jumps: 2, airJumps: 1, boost: 0, jumped: 0, dropT: 0, jumpHeld: false, passSoft: false,
    riseGrav: 0, wallDir: 0, wallT: 0, wallLock: 0, sliding: false, kicked: false,
    mana: 0, manaPop: 0, rift: null,
    hitCeil: 0, wallV: 0, launchV: 0, speedMul: 1,
    dashT: 0, dashCd: 0, airDash: true, dashDir: 1, dodge: 0,
    move: null, mf: 0, mphase: '', charge: 0, moveHit: false, hitIds: null, diving: false, diveRec: 0, chargeFlashed: false,
    landLag: 0,
    damage: 0, hitstun: 0, tumble: false, state: 'idle', stateT: 0, idleT: 0,
    rot: 0, rotV: 0, sx: 1, sy: 1, lean: 0,
    flash: 0, invuln: 0, dead: false, respawnT: 0,
    trail: null, trailOn: false,
  }, opts);
}

// Moves a fighter by its velocity and resolves it against the stage (or the tower room's tiles).
function moveAndCollide(f) {
  if (Tiles.on) { moveTiles(f); return; }
  const wasGrounded = f.grounded;
  f.x += f.vx; f.y += f.vy;
  f.justLanded = false; f.hitWall = 0; f.landSpeed = 0;

  let landed = null;
  if (f.vy >= 0) {
    if (f.py <= STAGE.y + 0.01 && f.y >= STAGE.y && f.x > STAGE.x0 - f.hw && f.x < STAGE.x1 + f.hw) {
      landed = STAGE;
    } else if (f.dropT <= 0 && !f.passSoft) {
      for (const pl of PLATFORMS) {
        if (f.py <= pl.y + 0.01 && f.y >= pl.y && f.x > pl.x0 - 10 && f.x < pl.x1 + 10) { landed = pl; break; }
      }
    }
  }
  if (landed) {
    f.landSpeed = f.vy;
    f.y = landed.y; f.vy = 0;
    f.justLanded = !wasGrounded;
    f.grounded = true; f.ground = landed;
  } else {
    f.grounded = false; f.ground = null;
  }

  // The body of the main stage is solid from the sides and from below.
  if (!f.grounded && f.y > STAGE.y + 6 && f.y - f.h < STAGE.bottom && f.x + f.hw > STAGE.x0 && f.x - f.hw < STAGE.x1) {
    if (f.px <= STAGE.x0) { f.x = STAGE.x0 - f.hw; f.hitWall = -1; }
    else if (f.px >= STAGE.x1) { f.x = STAGE.x1 + f.hw; f.hitWall = 1; }
    else if (f.vy < 0 && f.py - f.h >= STAGE.bottom - 1) { f.y = STAGE.bottom + f.h; f.vy = 0; }
    else if (f.x < CENTER_X) { f.x = STAGE.x0 - f.hw; f.hitWall = -1; }
    else { f.x = STAGE.x1 + f.hw; f.hitWall = 1; }
  }
}

// One frame of flight while in hit-stun. Only touches plain numbers on `s`,
// so the KO predictor can run it on a copy.
function launchStep(s) {
  s.hitstun--;
  s.vx *= LAUNCH.DRAG_X;
  s.vy = s.vy * LAUNCH.DRAG_Y + LAUNCH.GRAV;
  if (s.vy > LAUNCH.MAXFALL) s.vy = LAUNCH.MAXFALL;
  if (s.launchV) s.launchV *= LAUNCH.DRAG_X;      // how much of the original knockback is left, for wall impacts
}

// One frame of an enemy steering itself back to the stage: around the ledge if it
// is below the stage, otherwise toward the middle, spending its air jump and then
// its boost (if it has one) to regain height.
function recoverStep(s) {
  if (Tiles.on) { s.vx *= 0.96; s.vy = Math.min(s.vy + 0.55, 14); return; }   // in a room there is nowhere to recover to: just fall
  let want = 0;
  if (s.y > STAGE.y + 2) {
    const edge = s.x < CENTER_X ? STAGE.x0 - 34 : STAGE.x1 + 34;
    if (Math.abs(edge - s.x) > 6) want = Math.sign(edge - s.x);
  } else if (s.x < STAGE.x0 + 60) want = 1;
  else if (s.x > STAGE.x1 - 60) want = -1;
  s.vx = want ? approach(s.vx, want * s.drift, 0.35) : s.vx * 0.94;
  s.vy = Math.min(s.vy + 0.55, 13);
  const offstage = s.x < STAGE.x0 || s.x > STAGE.x1;
  if (s.vy > 2 && (s.y > STAGE.y + 20 || (offstage && s.y > STAGE.y - 60))) {
    if (s.jumps > 0) { s.vy = -14.5; s.jumps--; s.jumped = 1; }
    else if (s.boost > 0) { s.vy = -17; s.boost--; s.jumped = 2; }
  }
}

// Frames until this launch carries an enemy past a blast line, or 0 if it survives.
function predictKO(d) {
  if (Tiles.on) return Tower.predict(d);
  const s = { x: d.x, y: d.y, vx: d.vx, vy: d.vy, hitstun: d.hitstun, jumps: d.jumps, boost: d.boost, drift: d.drift };
  for (let i = 1; i <= 320; i++) {
    const py = s.y;
    if (s.hitstun > 0) launchStep(s); else recoverStep(s);
    s.x += s.vx; s.y += s.vy;
    if (s.x < BLAST.left || s.x > BLAST.right || s.y < BLAST.top || s.y > BLAST.bottom) return i;
    if (s.vy > 0 && py <= STAGE.y && s.y >= STAGE.y && s.x > STAGE.x0 - 22 && s.x < STAGE.x1 + 22) return 0;
    if (s.hitstun <= 0) for (const pl of PLATFORMS) if (s.vy > 0 && py <= pl.y && s.y >= pl.y && s.x > pl.x0 && s.x < pl.x1) return 0;
  }
  return 0;
}

function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

// ---- player ---------------------------------------------------------------

function startMove(p, name, ax) {
  const m = MOVES[name];
  p.move = m; p.mf = 0; p.moveHit = false; p.hitIds = new Set();
  p.charge = 0; p.diving = false; p.diveRec = 0; p.chargeFlashed = false;
  p.mphase = m.chargeable ? 'charge' : 'go';
  p.dashT = 0; p.landLag = 0;
  if (ax) p.facing = ax;
  Input.consume('atk'); Input.consume('launch'); Input.consume('smash');
}

function endMove(p) {
  if (p.move && p.move.chargeable) Sfx.chargeStop();
  if (p.move && p.move.spell && p.rift) { for (const e of p.rift.held) e.pin = 0; p.rift = null; }
  p.move = null; p.diving = false; p.trailOn = false;
  p.rot = 0;
}

// A kick off the wall the player is touching (or just left): up and away, with steering
// held for a moment so the kick always carries. Gives the air dash back, not the air jump.
function wallJump(p) {
  Input.consume('jump');
  const d = p.wallDir;
  p.vy = PHYS.WALL_JUMP; p.riseGrav = PHYS.WALL_GRAV;
  p.vx = -d * PHYS.WALL_PUSH; p.facing = -d;
  p.wallLock = PHYS.WALL_LOCK; p.wallT = 0; p.sliding = false; p.kicked = true;
  p.grounded = false; p.coyote = 0; p.jumpHeld = true; p.airDash = true; p.dashT = 0;
  p.sx = 0.78; p.sy = 1.25;
  if (G.mode === 'tower' && Tower.s) Tower.s.kicks = (Tower.s.kicks || 0) + 1;
  FX.wallKick(p.x + d * p.hw, p.y - 30, -d);
  Sfx.jump(false);
  return true;
}

function doJump(p) {
  const air = !(p.grounded || p.coyote > 0);
  if (air && p.wallT > 0) return wallJump(p);
  Input.consume('jump');
  if (air) { if (p.jumps <= 0) return false; p.jumps--; p.vy = PHYS.DJUMP; p.riseGrav = PHYS.DJUMP_GRAV; }
  else { p.jumps = p.airJumps; p.vy = PHYS.JUMP; p.riseGrav = PHYS.JUMP_GRAV; }
  p.kicked = false; p.wallLock = 0;
  // A jump with a direction held takes that direction at once, so an air jump can turn you around.
  const dir = (Input.held.right ? 1 : 0) - (Input.held.left ? 1 : 0);
  if (dir) { p.vx = dir * Math.max(dir * p.vx, PHYS.AIR_MAX * p.speedMul); p.facing = p.move ? p.facing : dir; }
  p.grounded = false; p.coyote = 0; p.jumpHeld = true;
  p.sx = 0.78; p.sy = 1.25;
  FX.jumpDust(p.x, p.y, air);
  Sfx.jump(air);
  return true;
}

function startDash(p, ax) {
  Input.consume('dash');
  p.dashDir = ax || p.facing; p.facing = p.dashDir;
  p.dashT = PHYS.DASH_T; p.dashCd = PHYS.DASH_CD; p.dodge = PHYS.DASH_DODGE; p.dodgeFx = false;
  if (!p.grounded) p.airDash = false;
  FX.dashStart(p.x, p.y, p.dashDir, p.grounded);
  Sfx.dash();
}

// Jump, dash or attack out of a neutral state. Returns true if something started.
function tryActions(p, ax) {
  const B = Input.buf;
  if (p.grounded && p.ground && p.ground.soft && B.down > 0) {
    Input.consume('down');
    p.dropT = 14; p.grounded = false; p.coyote = 0; p.jumps = p.airJumps;
    return true;
  }
  if (B.smash > 0) { startMove(p, p.grounded ? 'smash' : 'dive', ax); return true; }
  if (B.launch > 0) { startMove(p, p.grounded ? 'launcher' : 'uair', ax); return true; }
  if (B.atk > 0) { startMove(p, p.grounded ? 'jab1' : 'nair', ax); return true; }
  if (B.jump > 0 && (p.grounded || p.coyote > 0 || p.jumps > 0 || p.wallT > 0)) { if (doJump(p)) { p.dashT = 0; return true; } }
  if (B.dash > 0 && p.dashCd <= 0 && p.dashT <= 0 && (p.grounded || p.airDash)) { startDash(p, ax); return true; }
  return false;
}

// Walking an attack forward stops at the edge of the ground it started on.
function ledgeGuard(p) {
  const g = p.ground;
  if (p.grounded && g && Math.abs(p.vx) < 4 && ((p.vx < 0 && p.x + p.vx < g.x0 + 10) || (p.vx > 0 && p.x + p.vx > g.x1 - 10))) p.vx = 0;
}

function gainMana(p, n) {
  const was = p.mana;
  p.mana = Math.min(SPELL.max, p.mana + n);
  if (was < SPELL.cost && p.mana >= SPELL.cost) { p.manaPop = 1; Sfx.manaReady(); }
}

function canCast(p) { return p.mana >= SPELL.cost && !(p.move && p.move.spell) && !p.dead && p.hitstun <= 0; }

// The cast can interrupt anything the player is doing, on the ground or in the air.
function startSpell(p, ax) {
  Input.consume('spell');
  if (p.move) endMove(p);
  if (ax) p.facing = ax;
  p.mana -= SPELL.cost; p.manaPop = 0.6;
  p.move = SPELL; p.mf = 0; p.mphase = 'go'; p.moveHit = false; p.hitIds = new Set();
  p.charge = 0; p.dashT = 0; p.landLag = 0; p.diving = false; p.wallLock = 0;
  p.vx = 0; p.vy = 0; p.riseGrav = 0;
  p.rift = { dir: p.facing, x: p.x, y: p.y - 52, len: SPELL.reach, held: [] };
  G.hitstop = Math.max(G.hitstop, 7);               // the world stops for a beat as the circle opens
  if (G.mode === 'tower' && Tower.s) Tower.s.casts = (Tower.s.casts || 0) + 1;
  FX.spellStart(p);
  Sfx.spellStart();
}

// Windup, the cut (everything in front is struck and held in place), then the burst.
function runSpell(p, ax) {
  const S = SPELL, R = p.rift, f = p.mf++, B = Input.buf;
  FX.dimHold = 3;
  if (f < S.burstAt + 4) { p.vx = 0; p.vy = 0; }
  if (f < S.windup) { FX.spellCharge(p, f / S.windup); return false; }

  if (f === S.windup) {
    // how far the cut runs before it meets a wall
    R.x = p.x; R.y = p.y - 60;
    if (Tiles.on) {
      let len = 40;
      while (len < S.reach && !Tiles.solidAt(R.x + R.dir * (len + 24), p.y - 84)) len += 24;      // traced at head height, so it clears a one-tile step
      R.len = len;
    }
    const cx = R.x + R.dir * R.len / 2;
    for (const e of G.enemies) {
      if (e.dead || e.invuln > 0) continue;
      const ey = e.y - e.h / 2;
      if (Math.abs(e.x - cx) > R.len / 2 + e.hw + 30 || ey < R.y - S.up || ey - e.h / 2 > R.y + S.down) continue;
      Game.applyHit(p, e, S.CUT, 0, R.dir, e.x, ey);
      if (e.dead) continue;
      e.pin = S.burstAt - S.windup + 2; e.vx = 0; e.vy = 0;
      p.hitIds.add(e.id); R.held.push(e);
      FX.spellMark(e.x, ey);
    }
    if (Tiles.on) Tower.playerSwing(p, S.BURST, cx, R.y - (S.up - S.down) / 2, { hw: R.len / 2, hh: (S.up + S.down) / 2 });
    G.hitstop = Math.max(G.hitstop, R.held.length ? 9 : 5);
    FX.spellCut(R);
    Sfx.spellCut();
    return false;
  }

  if (f < S.burstAt) {
    // the held cut: more lines cross each target while the rift hangs in the air
    if ((f - S.windup) % 5 === 2) {
      for (const e of R.held) if (!e.dead) FX.spellMark(e.x + rand(-14, 14), e.y - e.h / 2 + rand(-20, 20), true);
      if (R.held.length) Sfx.spellTick((f - S.windup) / (S.burstAt - S.windup));
    }
    return false;
  }

  if (f === S.burstAt) {
    let n = 0;
    for (const e of R.held) {
      if (e.dead) continue;
      e.pin = 0; n++;
      const ey = e.y - e.h / 2;
      FX.spellBurst(e.x, ey, 1);
      Game.applyHit(p, e, S.BURST, 0, e.x === p.x ? R.dir : Math.sign(e.x - p.x), e.x, ey);
    }
    FX.spellRelease(R, n);
    Sfx.spellBurst(n > 0);
    if (n) { G.hitstop = Math.max(G.hitstop, 13); G.cam.punch = 0.1; G.slowT = G.slowMax = Math.max(G.slowT, 14); }
    p.vx = -R.dir * 5;                               // the release kicks the caster back a step
    return false;
  }

  // recovery: a dash or a jump ends it early
  if (f >= S.burstAt + 6) {
    if (B.dash > 0 && p.dashCd <= 0 && (p.grounded || p.airDash)) { endMove(p); startDash(p, ax); return false; }
    if (B.jump > 0 && (p.grounded || p.jumps > 0 || p.wallT > 0)) { endMove(p); doJump(p); return true; }
  }
  if (p.grounded) p.vx *= 0.8;
  if (f + 1 >= S.end) endMove(p);
  return f >= S.burstAt + 4;
}

// Advances the current move one frame. Returns whether gravity applies.
function runMove(p, ax) {
  const m = p.move, B = Input.buf;
  if (m.spell) return runSpell(p, ax);

  if (p.mphase === 'charge') {
    p.charge++;
    p.vx = p.grounded ? approach(p.vx, ax * 2.4, 0.8) : p.vx * 0.9;       // creep while charging
    ledgeGuard(p);
    if (ax) p.facing = ax;
    if (p.charge === 1) Sfx.chargeStart();
    FX.chargeTick(p, Math.min(1, p.charge / m.maxCharge));
    if ((!Input.held.smash && p.charge >= 4) || p.charge >= m.maxCharge + 14) {
      p.mphase = 'go'; p.mf = 0; Sfx.chargeStop();
    }
    return true;
  }

  const f = p.mf++;
  const endActive = m.startup + m.active, total = endActive + m.recovery;
  const c = m.chargeable ? Math.min(1, p.charge / m.maxCharge) : 0;
  if (m.chargeable && f < m.startup) FX.light(p.x, p.y - 48, 90 + c * 130, c >= 1 ? 'hot' : 'red', 3, 0.3 + c * 0.3);

  if (m.name === 'dive') {
    if (f < m.startup) { p.vx *= 0.6; p.vy = -1.2; return false; }
    if (f === m.startup) { p.diving = true; Sfx.swoosh(2); }
    if (p.diving) {
      p.vx = p.facing * 11.5; p.vy = 21;
      p.trailOn = true;
      if (f % 2 === 0) FX.ghost(p, 'red', 9);
      if (Math.random() < 0.7) FX.spark(p.x + rand(-14, 14), p.y - rand(20, 80), Math.atan2(-21, -p.facing * 11.5) + rand(-0.3, 0.3), rand(3, 9), { col: pick(FIRE), grav: 0 });
      if (!p.moveHit) Game.tryHit(p, m);
      if (p.diving && f >= endActive) { p.diving = false; p.diveRec = m.recovery; }
      return false;
    }
    p.trailOn = false;
    if (ax) p.vx = approach(p.vx, ax * PHYS.AIR_MAX, PHYS.AIR_ACC * 0.8);
    if (B.jump > 0 && (p.jumps > 0 || p.wallT > 0)) { endMove(p); doJump(p); return true; }
    if (--p.diveRec <= 0) endMove(p);
    return true;
  }

  if (f === m.startup) {
    if (m.lunge) p.vx = p.facing * m.lunge * (1 + 0.35 * c);
    if (m.rise && p.grounded) { p.vy = m.rise; p.riseGrav = PHYS.RISE_GRAV; p.jumpHeld = false; p.grounded = false; p.coyote = 0; p.jumps = p.airJumps; FX.jumpDust(p.x, p.y, false); }
    if (m.chargeable && c >= 1 && Tiles.on) Tower.stormShot(p);
    FX.swing(p, m, c);
    Sfx.swoosh(m.power);
  }
  // Every enemy inside the hitbox is hit once per swing.
  if (f >= m.startup && f < endActive) Game.tryHit(p, m);

  // Light ground attacks can be walked forward; heavier ones plant their feet. Aerials steer freely.
  if (p.grounded) { p.vx = m.power <= 1 && ax === p.facing && f >= m.startup ? approach(p.vx, ax * 3.2, 0.9) : p.vx * 0.82; if (f > m.startup + 2) ledgeGuard(p); }
  else if (ax) p.vx = approach(p.vx, ax * PHYS.AIR_MAX, PHYS.AIR_ACC * 0.8);

  // Jab string continues on hit or whiff.
  if (m.next && B.atk > 0 && (p.moveHit || f >= endActive) && f >= m.startup + 2) { startMove(p, m.next, ax); return true; }
  // Cancels that only open up once the move has connected.
  if (p.moveHit && f > m.startup) {
    if (m.power <= 1 && !m.air) {
      if (B.launch > 0) { startMove(p, 'launcher', ax); return true; }
      if (B.smash > 0) { startMove(p, 'smash', ax); return true; }
    }
    if ((m.name === 'launcher' || m.air) && B.jump > 0 && (p.jumps > 0 || p.wallT > 0) && !p.grounded) { endMove(p); doJump(p); return true; }
    if (!m.air && m.power <= 1 && B.jump > 0 && p.grounded && f >= endActive) { endMove(p); doJump(p); return true; }
    if (B.dash > 0 && p.dashCd <= 0 && (p.grounded ? f >= endActive : p.airDash)) { endMove(p); startDash(p, ax); return false; }
  }
  // The tail of any recovery gives way to a dash or a jump, hit or miss, so a whiff never roots you.
  if (f >= endActive + Math.ceil(m.recovery * 0.55)) {
    if (B.dash > 0 && p.dashCd <= 0 && (p.grounded || p.airDash)) { endMove(p); startDash(p, ax); return false; }
    if (B.jump > 0 && p.grounded) { endMove(p); doJump(p); return true; }
  }
  if (f + 1 >= total) endMove(p);
  return true;
}

// The player has been hit and is flying or sliding with no control.
function updatePlayerHitstun(p) {
  if (p.grounded) { p.hitstun--; p.vx *= 0.86; p.vy = 0; }
  else launchStep(p);
  if (p.tumble) {
    p.rot += p.rotV;
    if (Math.hypot(p.vx, p.vy) > 11 && Math.random() < 0.6) FX.spark(p.x + rand(-14, 14), p.y - 46 + rand(-30, 30), Math.atan2(-p.vy, -p.vx) + rand(-0.4, 0.4), rand(2, 7), { col: pick(['cyan', 'blue', 'white']), grav: 0.05 });
  }
  moveAndCollide(p);
  if (p.hitWall && p.tumble && Math.abs(p.vx) > 5) {
    if (Tiles.on && Tower.impact(p, Math.abs(p.vx), p.x - p.hitWall * p.hw, p.y - 46, p.hitWall, 0)) return;
    FX.wallBounce(p.x - p.hitWall * p.hw, p.y - 46, p.hitWall, Math.abs(p.vx));
    Sfx.bounce(Math.abs(p.vx));
    p.vx = -p.vx * 0.6;
  }
  if (p.hitCeil && p.tumble) {
    if (Tower.impact(p, p.hitCeil, p.x, p.y - p.h, 0, 1)) return;
    FX.ceilBounce(p.x, p.y - p.h, p.hitCeil);
    Sfx.bounce(p.hitCeil);
    p.vy = p.hitCeil * 0.45;
  }
  if (p.justLanded) {
    FX.landDust(p.x, p.y, p.landSpeed);
    Sfx.land(p.landSpeed);
    if (p.tumble) {
      if (p.landSpeed > 11 && Tiles.on && Tower.impact(p, p.landSpeed, p.x, p.y, 0, -1)) return;
      if (p.landSpeed > 11) { p.vy = -p.landSpeed * 0.45; p.vx *= 0.8; p.grounded = false; p.ground = null; p.y -= 0.5; p.rotV *= -0.6; }
      else { p.hitstun = 0; p.landLag = 5; p.vx *= 0.5; }
    }
  }
  if (p.hitstun <= 0) { p.hitstun = 0; p.tumble = false; p.rot = 0; p.jumps = Math.max(p.jumps, p.airJumps); p.airDash = true; }
  p.lean = lerp(p.lean, p.tumble ? 0 : Math.sign(p.vx) * 0.3 * Math.min(1, Math.abs(p.vx) / 4), 0.35);
  p.sx = lerp(p.sx, 1, 0.25); p.sy = lerp(p.sy, 1, 0.25);
}

function updatePlayer(p) {
  p.px = p.x; p.py = p.y;
  if (p.dead) { if (--p.respawnT <= 0) Game.respawnPlayer(); return; }
  const H = Input.held;
  const ax = (H.right ? 1 : 0) - (H.left ? 1 : 0);
  if (p.dashCd > 0) p.dashCd--;
  if (p.dropT > 0) p.dropT--;
  if (p.flash > 0) p.flash--;
  if (p.invuln > 0) p.invuln--;
  if (p.dodge > 0) p.dodge--;

  if (p.hitstun > 0) {
    updatePlayerHitstun(p);
  } else {
    if (p.grounded) { p.coyote = 6; p.jumps = p.airJumps + 1; p.airDash = true; p.wallT = 0; p.wallLock = 0; }
    else if (p.coyote > 0) p.coyote--;
    else if (p.jumps > p.airJumps) p.jumps = p.airJumps;
    // Which wall, if any, the player is up against (tower rooms only). It stays live for a few
    // frames after contact so a kick does not need to be frame-perfect.
    if (p.wallT > 0) p.wallT--;
    if (p.wallLock > 0) p.wallLock--;
    p.sliding = false;
    if (Input.buf.spell > 0 && p.landLag <= 0 && canCast(p)) startSpell(p, ax);
    if (Tiles.on && !p.grounded) {
      for (const d of [ax || p.facing, -(ax || p.facing)]) {
        if (Tiles.solidAt(p.x + d * (p.hw + 3), p.y - p.h * 0.3) && Tiles.solidAt(p.x + d * (p.hw + 3), p.y - p.h * 0.72)) { p.wallDir = d; p.wallT = PHYS.WALL_GRACE; break; }
      }
    }

    let gravity = true;
    if (p.move) {
      gravity = runMove(p, ax);
    } else if (p.dashT > 0) {
      p.dashT--;
      p.vx = p.dashDir * PHYS.DASH_SPEED * (p.dashT < 3 ? 0.6 : 1);
      p.vy = 0; gravity = false; p.riseGrav = 0;
      if (p.dashT % 2 === 0) FX.ghost(p, 'red', 9);
      if (p.dashT === 0) p.vx = p.dashDir * (ax === p.dashDir ? PHYS.RUN_MAX : 5);      // keep running out of a dash
      tryActions(p, ax);
    } else if (p.landLag > 0) {
      p.landLag--;
      p.vx *= 0.8;
    } else {
      const steer = p.wallLock > 0 ? 0 : ax;                   // just kicked off a wall: steering waits
      if (steer !== 0) {
        p.facing = steer;
        const max = (p.grounded ? PHYS.RUN_MAX : PHYS.AIR_MAX) * p.speedMul;
        if (p.grounded) {
          // on the ground, turning is immediate and top speed comes in two or three frames
          if (p.vx * steer < 0) p.vx = 0;
          p.vx = Math.abs(p.vx) > max ? p.vx * 0.9 : approach(p.vx, steer * max, PHYS.RUN_ACC);
        } else if (Math.abs(p.vx) <= max || p.vx * steer < 0) p.vx = approach(p.vx, steer * max, PHYS.AIR_ACC * (p.vx * steer < 0 ? 1.5 : 1));
        else p.vx *= 0.95;
      } else if (p.wallLock <= 0) {
        p.vx *= p.grounded ? PHYS.STOP : PHYS.AIR_DRAG;
        if (Math.abs(p.vx) < 0.3) p.vx = 0;
      }
      // pressing into a wall while falling: slide
      if (!p.grounded && p.wallT === PHYS.WALL_GRACE && ax === p.wallDir && p.vy > 0) {
        p.sliding = true; p.facing = -p.wallDir;
        if (p.vy > PHYS.WALL_SLIDE) p.vy = approach(p.vy, PHYS.WALL_SLIDE, 1.6);
        if ((G.frame & 3) === 0) FX.wallSlide(p.x + p.wallDir * p.hw, p.y - 20, -p.wallDir);
      }
      tryActions(p, ax);
    }

    if (!p.grounded && gravity) {
      // Split gravity: a jump rises under its own high gravity until its apex, then everything falls the same.
      // While jump is held the last part of the rise floats instead.
      if (p.vy >= 0) p.riseGrav = 0;
      const attacking = p.move && p.move.air && p.mf < p.move.startup + p.move.active;
      const diveFall = p.move && p.move.name === 'dive';
      if (p.jumpHeld && !H.jump) { if (p.kicked && p.vy < 0) p.riseGrav = PHYS.WALL_CUT; p.jumpHeld = false; }
      let grav = p.riseGrav || (attacking && p.vy > 0 ? PHYS.GRAV * 0.6 : PHYS.GRAV);     // aerials hang a little while they are out
      const held = p.riseGrav && p.jumpHeld && !p.kicked, fast = -p.vy > PHYS.HOLD_V;
      if (held && !fast) grav = PHYS.HOLD_GRAV;
      if (p.kicked) { if (!p.riseGrav && !attacking) grav = PHYS.WALL_FALL; }              // no hang after a wall kick, or one wall could be climbed
      else if (Math.abs(p.vy) < PHYS.HANG_V && !diveFall && !p.sliding) grav *= PHYS.HANG;
      p.vy += grav;
      if (held && fast && -p.vy < PHYS.HOLD_V) p.vy = -PHYS.HOLD_V;      // the float starts exactly at its speed, whatever the frame step
      if (p.vy >= 0) p.jumpHeld = false;
      if (H.down && p.vy > 0 && !diveFall && !p.sliding) p.vy += 0.9;
      const cap = p.sliding ? PHYS.WALL_SLIDE : H.down ? PHYS.FASTFALL : PHYS.MAXFALL;
      if (p.vy > cap && !diveFall) p.vy = cap;
    }
    if (p.grounded) { p.kicked = false; if (p.vy > 0) p.vy = 0; }

    moveAndCollide(p);
    if (p.hitWall && Tiles.on) p.vx = 0;
    if (p.hitCeil && p.vy < 0) p.vy = 0;
    if (p.justLanded) landPlayer(p);

    if (p.trailOn) FX.trailPoint(p.trail, p.x, p.y - 46, 26);
    posePlayer(p, ax);
  }

  if (Tiles.on) Tower.playerMoved(p);
  else if (p.x < BLAST.left || p.x > BLAST.right || p.y > BLAST.bottom || p.y < BLAST.top - 200) Game.koPlayer();
}

function landPlayer(p) {
  const speed = p.landSpeed;
  if (p.move) {
    if (p.move.name === 'dive' && (p.diving || p.mf >= p.move.startup)) {
      const wasDiving = p.diving, hit = p.moveHit;
      endMove(p);
      p.landLag = wasDiving ? 13 : 5;
      p.vx *= 0.3;
      if (wasDiving) {
        FX.diveLand(p.x, p.y);
        Sfx.heavy();
        if (!hit) Game.diveShock(p);
      }
    } else if (p.move.air) {
      endMove(p); p.landLag = 2;
    }
  }
  const s = clamp(speed / 20, 0.1, 0.45);
  p.sx = 1 + s; p.sy = 1 - s;
  FX.landDust(p.x, p.y, speed);
  Sfx.land(speed);
}

// Sets lean, spin and squash from what the player is doing. Purely cosmetic.
function posePlayer(p, ax) {
  let lean = 0, rot = 0, tsx = 1, tsy = 1;
  const m = p.move;
  if (m) {
    const f = p.mf, endActive = m.startup + m.active, total = endActive + m.recovery;
    const t = clamp((f - m.startup) / (m.active + m.recovery), 0, 1);
    switch (m.name) {
      case 'jab1': case 'jab2': case 'jab3':
        lean = p.facing * (f < m.startup ? -0.1 : 0.34 * (1 - t));
        tsx = 1 + 0.18 * (1 - t); tsy = 1 - 0.08 * (1 - t);
        break;
      case 'launcher':
        if (f < m.startup) { lean = p.facing * 0.2; tsy = 0.8; tsx = 1.18; }
        else { rot = -p.facing * TAU * easeOut(t); tsy = 1.18 - 0.18 * t; tsx = 0.88; }
        break;
      case 'smash':
        if (p.mphase === 'charge') {
          const c = Math.min(1, p.charge / m.maxCharge);
          lean = -p.facing * (0.22 + 0.22 * c) + rand(-0.03, 0.03) * c;
          tsy = 0.9 - 0.06 * c; tsx = 1.08 + 0.06 * c;
        } else if (f < m.startup) { lean = -p.facing * 0.5; tsy = 0.86; tsx = 1.12; }
        else { lean = p.facing * 0.7 * (1 - t * t); tsx = 1 + 0.3 * (1 - t); tsy = 1 - 0.12 * (1 - t); }
        break;
      case 'rift':
        if (f < m.windup) { lean = -p.facing * 0.3 * (f / m.windup); tsy = 0.9; tsx = 1.1; }
        else if (f < m.burstAt) { lean = p.facing * 0.55; tsx = 1.22; tsy = 0.86; }
        else { lean = -p.facing * 0.2 * (1 - t); tsy = 1.06; }
        break;
      case 'nair': rot = p.facing * TAU * 2 * easeOut(clamp(f / total, 0, 1)); tsx = 0.92; break;
      case 'uair': rot = -p.facing * TAU * easeOut(clamp(f / total, 0, 1)); tsy = 1.12; break;
      case 'dive':
        if (f < m.startup) rot = p.facing * 2.64 * easeOut(f / m.startup);
        else if (p.diving) { rot = p.facing * 2.64; tsy = 1.28; tsx = 0.82; }
        else rot = p.facing * 2.64 * Math.max(0, p.diveRec / m.recovery - 0.2);
        break;
    }
    p.rot = rot;
  } else {
    p.rot = 0;
    if (p.dashT > 0) { lean = p.dashDir * 0.55; tsx = 1.2; tsy = 0.86; }
    else if (p.sliding) { lean = p.wallDir * 0.16; tsx = 0.94; tsy = 1.05; }
    else if (p.grounded) lean = p.vx * 0.024;
    else { lean = p.vx * 0.016; tsy = 1 + clamp(Math.abs(p.vy) * 0.012, 0, 0.18); tsx = 2 - tsy; }
  }
  p.lean = lerp(p.lean, lean, 0.45);
  p.sx = lerp(p.sx, tsx, 0.25);
  p.sy = lerp(p.sy, tsy, 0.25);
}
