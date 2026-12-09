'use strict';
// The tower: a generated world of tile rooms (src/world-data.js, built by tools/build-world.js
// with the gothic-action-metroidvania-kit). This file runs a room: doors and locks, enemy
// spawners, guarded vaults, bosses, shrines, charms, hazards, and the rule that replaces the
// blast lines of the dojo: a launched fighter dies when it hits a surface hard enough.

const SPLAT = { MIN: 7, KILL: 11.5, FLOOR: 6.5, PLAYER: 10.5 };
const REGIONS = [
  { name: 'THE UNDERCROFT', sub: 'THROW THEM INTO THE WALLS', boss: 'warden', tokens: 2, cdMul: 1 },
  { name: 'THE BELFRY', sub: 'HIGHER, AND MEANER', boss: 'bellkeeper', tokens: 3, cdMul: 0.82 },
];
const RELICS = {
  skystep: { name: 'SKY STEP', text: 'A THIRD JUMP. EMBER SEALS NOW BREAK UNDER YOUR BLOWS', col: 'orange' },
  stormcall: { name: 'STORMCALL', text: 'A FULL-CHARGE SMASH THROWS A SHOCKWAVE. STORM SEALS BREAK', col: 'cyan' },
};
const SAVE_KEY = 'hitlab.tower.v3';

const Tower = {
  s: null, room: null, rt: null, region: 0,
  safe: null, safeT: 0, hint: '', hintT: 0, fade: 0,

  // ---- saved state -------------------------------------------------------
  fresh() {
    return { build: WORLD.build, cp: null, visited: {}, dead: {}, arenas: {}, bosses: {}, open: {}, taken: {}, ways: {}, charms: [], relics: [], deaths: 0, kos: 0, secrets: 0, won: false };
  },
  read() {
    try { const j = JSON.parse(localStorage.getItem(SAVE_KEY)); if (j && j.build === WORLD.build) return Object.assign(this.fresh(), j); } catch (e) { /* no storage */ }
    return null;
  },
  hasSave() { return !!this.read(); },
  // nothing is saved by the tower that idles behind the title screen
  save() { if (!G.started) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.s)); } catch (e) { /* storage may be unavailable */ } },
  wipe() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } this.s = null; },

  // ---- entering and leaving the tower -------------------------------------
  start() {
    if (!this.s) this.s = this.read() || this.fresh();
    const s = this.s, p = G.player;
    p.airJumps = s.relics.includes('skystep') ? 2 : 1;
    Charm.reset();
    if (!s.cp) {
      const st = WORLD.rooms.find(r => r.type === 'start');
      s.cp = { room: st.id, x: (st.spawn[0] + 0.5) * TILE, y: st.spawn[1] * TILE };
    }
    this.room = null;
    this.enter(s.cp.room, { x: s.cp.x, y: s.cp.y });
  },
  leave() {
    Tiles.unload();
    G.shots.length = 0; G.choice = null;
    G.player.airJumps = 1; G.player.speedMul = 1;
    this.room = null; this.rt = null;
  },

  edge(a, b) { return a < b ? `${a}-${b}` : `${b}-${a}`; },

  // The cells that block a door when it is locked or an arena gate closes.
  plug(d) {
    const cells = [], w = Tiles.w, h = Tiles.h;
    if (d.side === 'L' || d.side === 'R') {
      for (const x of (d.side === 'L' ? [0, 1] : [w - 2, w - 1])) for (let y = d.ty; y < d.ty + 4; y++) cells.push([x, y]);
    } else if (d.side === 'U') {
      for (const y of [0, 1]) for (let x = d.tx; x < d.tx + 4; x++) cells.push([x, y]);
    } else {
      // a floor opening is plugged at the height of its lower lip, so the plug reads as floor
      const lip = x => { let y = h - 1; while (y > 0 && Tiles.top(x, y - 1) !== null) y--; return y; };
      const y0 = Math.min(h - 2, Math.max(lip(d.tx - 1), lip(d.tx + 4)));
      for (const y of [y0, y0 + 1]) for (let x = d.tx; x < d.tx + 4; x++) cells.push([x, y]);
    }
    return cells;
  },

  // An open floor door gets a ledge across it at floor height: you drop through it (S)
  // to go down, and you land on it when you arrive from below.
  capFloorDoor(d) {
    if (d.side !== 'D') return;
    const y = d.cells[0][1];
    for (const [x, cy] of d.cells) if (cy === y && Tiles.at(x, cy) === T.AIR) Tiles.set(x, cy, T.ONEWAY);
  },

  enter(id, at) {
    const s = this.s, room = WORLD.rooms[id], p = G.player;
    this.hintT = 0;
    const newRegion = !this.room || this.room.region !== room.region;
    this.room = room; this.region = room.region;
    for (const e of G.enemies) Game.dropTrail(e);
    G.enemies = []; G.wave.pending.length = 0; G.shots.length = 0;
    FX.reset();
    G.hitstop = 0; G.afterStop = []; G.holdFx = null; G.slowT = 0; G.cam.focus = null;
    G.wave.state = 'tower'; G.wave.tokens = REGIONS[room.region].tokens; G.wave.cdMul = REGIONS[room.region].cdMul;

    Tiles.load(room.rows);
    const rt = this.rt = { t: 0, gateOn: false, gateCells: [], spawners: [], props: [], pickups: [], lamps: [], altar: null, boss: null, rested: false, cleared: !!s.dead[id], hadMobs: false };
    for (const d of room.doors) {
      if (!d.cells) d.cells = this.plug(d);
      d.locked = !!d.lock && !s.open[this.edge(id, d.to)];
      if (d.locked) for (const [x, y] of d.cells) Tiles.set(x, y, d.lock.startsWith('seal') ? T.SEAL : d.lock === 'secret' ? T.SECRET : d.lock === 'bar' ? T.BAR : T.CRACK);
      else this.capFloorDoor(d);
    }

    // hidden pockets stay walled up until their wall is struck
    (room.secrets || []).forEach((sc, k) => { if (!s.open[`s${id}.${k}`]) for (const [x, y] of sc.cells) Tiles.set(x, y, T.SECRET); });
    // a relic's seal across a side passage, with a stash behind it
    (room.gates || []).forEach((gt, k) => { if (!s.open[`g${id}.${k}`]) for (const [x, y] of gt.cells) Tiles.set(x, y, T.SEAL); });
    // ...and the pocket behind it is found now, to be filled in once the room has been dressed
    rt.veils = {};
    (room.secrets || []).forEach((sc, k) => {
      if (s.open[`s${id}.${k}`]) return;
      const cells = [], seen = new Set(), todo = [[sc.cache[0], sc.cache[1] - 1]];
      while (todo.length && cells.length <= 60) {
        const [x, y] = todo.pop(), i = y * Tiles.w + x;
        if (x < 0 || y < 0 || x >= Tiles.w || y >= Tiles.h || seen.has(i) || (Tiles.g[i] !== T.AIR && Tiles.g[i] !== T.ONEWAY)) continue;
        seen.add(i); cells.push([x, y, Tiles.g[i]]);
        todo.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
      if (cells.length <= 60) rt.veils[k] = cells;
    });
    // crumbling platforms (in pieces of three or four) and timed spikes
    rt.crumbs = []; rt.traps = [];
    for (let y = 0; y < Tiles.h; y++) for (let x = 0; x < Tiles.w; x++) {
      const t = Tiles.g[y * Tiles.w + x];
      if (t === T.TRAP) rt.traps.push([x, y]);
      if (t !== T.CRUMB || (x > 0 && Tiles.g[y * Tiles.w + x - 1] === T.CRUMB)) continue;
      let n = 1; while (x + n < Tiles.w && Tiles.g[y * Tiles.w + x + n] === T.CRUMB) n++;
      for (let i = 0; i < n; i += 3) { const len = n - i < 6 ? n - i : 3; rt.crumbs.push({ x: x + i, y, n: len, state: 0, t: 0 }); if (len > 3) break; }
    }

    // where the player appears
    if (p.move) endMove(p);
    Object.assign(p, { hitstun: 0, riseGrav: 0, jumpHeld: false, kicked: false, tumble: false, rot: 0, dashT: 0, landLag: 0, grounded: false, ground: null });
    if (at.door) {
      const d = at.door;
      if (d.side === 'L' || d.side === 'R') { p.x = d.side === 'L' ? 70 : Tiles.pw - 70; p.y = (d.ty + 4) * TILE; p.vx = at.vx || 0; p.vy = 0; p.facing = d.side === 'L' ? 1 : -1; }
      else if (d.side === 'U') { p.x = (d.tx + 2) * TILE; p.y = 130; p.vx = (at.vx || 0) * 0.5; p.vy = Math.max(at.vy || 0, 3); }
      else { p.x = (d.tx + 2) * TILE; p.y = d.cells[0][1] * TILE - 8; p.vx = (at.vx || 0) * 0.5; p.vy = -7; p.jumps = p.airJumps; p.airDash = true; p.jumpHeld = false; }
    } else { p.x = at.x; p.y = at.y; p.vx = 0; p.vy = 0; }
    p.px = p.x; p.py = p.y;
    this.safe = { x: p.x, y: p.y }; this.safeT = 0;

    // residents
    if (room.type === 'boss') {
      if (!s.bosses[id]) rt.boss = { state: 'wait', t: 0, e: null, type: REGIONS[room.region].boss };
      else if (!s.taken['b' + id]) this.placeAltar('relic', 'b' + id);
    } else {
      if (!s.dead[id]) {
        room.mobs.forEach((sp, k) => {
          rt.hadMobs = true;
          if (sp.ambush) rt.spawners.push({ sp, k, armed: true });
          else this.spawnPack(sp, k, false);
        });
      }
      if ((room.type === 'reward' || room.gift) && !s.taken['r' + id]) this.placeAltar('charm', 'r' + id);
      // a vault's charms are offered once its garrison has been beaten, and stay until taken
      if (room.type === 'vault' && s.arenas[id] && !s.taken['a' + id]) this.placeAltar('charms', 'a' + id);
    }
    (room.secrets || []).forEach((sc, k) => { if (!s.taken[`c${id}.${k}`]) rt.props.push({ x: (sc.cache[0] + 0.5) * TILE, y: sc.cache[1] * TILE, kind: 'cache', key: `c${id}.${k}`, alive: true, seed: rand(TAU) }); });
    (room.chests || []).forEach((ch, k) => { if (!s.taken[`t${id}.${k}`]) rt.props.push({ x: (ch[0] + 0.5) * TILE, y: ch[1] * TILE, kind: 'cache', key: `t${id}.${k}`, alive: true, seed: rand(TAU) }); });
    for (const pr of room.props) {
      const x = (pr.x + 0.5) * TILE, y = Tiles.groundBelow(x, pr.y * TILE - 40, 240);
      if (y !== null && Tiles.at(pr.x, Math.floor(y / TILE)) !== T.SPIKE) rt.props.push({ x, y, kind: pr.kind, alive: true, seed: rand(TAU) });
    }
    for (const [lx, ly] of room.lamps) {
      const x = (lx + 0.5) * TILE, y = ly * TILE + 30, top = Tiles.ceilingAbove(x, y, 6 * TILE);
      if (top > -Infinity && !Tiles.blocked(x, y)) rt.lamps.push({ x, y, top, seed: rand(TAU) });
    }
    // A hidden pocket reads as solid rock, and nothing in it shows or can be struck, until its wall comes down.
    for (const k in rt.veils) {
      const inside = o => rt.veils[k].some(c => c[0] === Math.floor(o.x / TILE) && c[1] === Math.floor((o.y - 20) / TILE));
      for (const o of rt.props) if (inside(o)) o.veil = +k;
      for (const o of rt.lamps) if (inside(o)) o.veil = +k;
      for (const [x, y] of rt.veils[k]) Tiles.set(x, y, T.SOLID);
    }

    // camera, map, banner
    const c = this.camTarget(p);
    G.cam.x = c.x; G.cam.y = c.y; G.cam.zoom = c.zoom;
    this.fade = 1;
    const first = !s.visited[id];
    s.visited[id] = 1;
    if (newRegion && first) Game.setBanner(REGIONS[room.region].name, REGIONS[room.region].sub, 170);
    else if (room.sky && !s.skySeen && room.mobs.length) { s.skySeen = 1; this.say('NO ROOF HERE.  LAUNCH THEM HIGH ENOUGH AND THE SKY TAKES THEM', 260); }
    this.save();
  },

  camTarget(p) {
    const zoom = 0.86, vw = W / zoom, vh = H / zoom;
    const x = Tiles.pw <= vw ? Tiles.pw / 2 : clamp(p.x + p.facing * 40, vw / 2, Tiles.pw - vw / 2);
    const y = Tiles.ph <= vh ? Tiles.ph / 2 : clamp(p.y - 120, vh / 2, Tiles.ph - vh / 2);
    return { x, y, zoom };
  },

  // ---- enemies -------------------------------------------------------------
  spawnMob(type, x, y, pack, awake) {
    const e = Game.addEnemy(type, x, y - 2, false);
    e.vy = 0; e.invuln = 0; e.flash = 0; e.pack = pack; e.home = x; e.aggro = !!awake; e.facing = randSign();
    if (e.T.flier) {
      const c = Tiles.ceilingAbove(x, y - 60);
      if (c > -Infinity && !awake) { e.y = c + e.h + 1; e.asleep = true; e.rot = Math.PI; }
      else e.y = Math.max(y - 200, c + e.h + 4);
      e.py = e.y;
    }
    return e;
  },
  spawnPack(sp, k, awake) {
    const cx = (sp.x + 0.5) * TILE, gy = Tiles.groundBelow(cx, sp.y * TILE - 40, 260) || sp.y * TILE;
    const span = Tiles.span(cx, gy), n = sp.types.length;
    sp.types.forEach((type, i) => {
      const x = clamp(cx + (i - (n - 1) / 2) * 74, Math.min(span.x0 + 30, cx), Math.max(span.x1 - 30, cx));
      if (awake) G.wave.pending.push({ type, x, y: gy, t: 36 + i * 8, pack: k + 1 });
      else this.spawnMob(type, x, gy, k + 1, false);
    });
  },
  // Called by the pending-spawn timer in Game.updateWave.
  dropIn(s) {
    const def = ENEMY[s.type];
    const room = s.y - Tiles.ceilingAbove(s.x, s.y - 10) - def.h - 12;
    const e = Game.addEnemy(s.type, s.x, s.y - clamp(room, 0, def.boss ? 420 : 300), false);
    e.pack = s.pack || 99; e.aggro = true; e.home = s.x;
    if (def.boss) { e.cd = 70; e.invuln = 30; }
    return e;
  },
  alive() { return G.enemies.length + G.wave.pending.length + (this.rt ? this.rt.spawners.filter(s => s.armed).reduce((n, s) => n + s.sp.types.length, 0) : 0); },

  // ---- impacts: the kill rule ------------------------------------------------
  killAt(e) {
    if (e.T.boss) return e.finish ? 0 : Infinity;
    const base = (e.T.tough || SPLAT.KILL) * (Charm.has('mason') ? 0.88 : 1);
    return Math.max(SPLAT.FLOOR, base - Math.max(0, e.damage - 60) * 0.04);
  },
  // A launched fighter met a surface at speed `v` (into it). (nx, ny) points away from the surface.
  // Returns true if that killed it.
  impact(f, v, x, y, nx, ny) {
    const s = Math.min(v, f.launchV || 0), ang = Math.atan2(ny, nx);
    f.launchV = (f.launchV || 0) * 0.7;
    if (f.isPlayer) {
      // the same rule for you: past 60% every extra point brings the fatal impact closer
      if (s >= Math.max(SPLAT.FLOOR, SPLAT.PLAYER - Math.max(0, f.damage - 60) * 0.035)) { Game.koPlayer({ x, y, ang }); return true; }
      if (s >= SPLAT.MIN + 1) {
        f.damage += (s - 5) * 0.8;
        G.hud.hurt = Math.max(G.hud.hurt, 0.7); G.hud.pPop = 1;
        G.hitstop = Math.max(G.hitstop, 3);
        FX.splat(x, y, ang, s, 'blue'); Sfx.splat(s);
      }
      return false;
    }
    if (s >= this.killAt(f)) { Game.koEnemy(f, { x, y, ang }); return true; }
    if (s >= SPLAT.MIN) {
      const dmg = (s - 5) * 1.1 * (Charm.has('mason') ? 1.5 : 1);
      f.damage += dmg; f.flash = 6;
      Game.bumpCombo(dmg);
      G.hitstop = Math.max(G.hitstop, 2 + Math.min(4, (s / 4) | 0));
      FX.splat(x, y, ang, s, 'hot'); Sfx.splat(s);
    }
    return false;
  },
  // Frames until this launch kills the enemy (wall, floor, ceiling, spikes or out of the room), or 0.
  predict(e) {
    if (e.finish) return 30;
    const kill = this.killAt(e);
    if (e.pendingSplat && e.pendingSplat >= kill) return 1;
    if (!e.tumble) return 0;
    const s = { x: e.x, y: e.y, vx: e.vx, vy: e.vy, hw: e.hw, h: e.h, hitstun: e.hitstun, launchV: e.launchV * (e.pendingSplat ? 0.7 : 1), tumble: true, grounded: false, ground: null, dropT: 0, passSoft: false, noStep: true };
    for (let i = 1; i <= 110 && s.hitstun > 0; i++) {
      launchStep(s);
      s.passSoft = Math.hypot(s.vx, s.vy) > 10;
      moveTiles(s);
      if (s.x < -40 || s.x > Tiles.pw + 40 || s.y < -30 || s.y - s.h > Tiles.ph + 30) return i;
      if (s.hitWall && Math.abs(s.vx) > 5) { if (Math.min(s.wallV, s.launchV) >= kill) return i; s.launchV *= 0.7; s.vx = -s.vx * 0.7; }
      if (s.hitCeil) { if (Math.min(s.hitCeil, s.launchV) >= kill) return i; s.launchV *= 0.7; s.vy = s.hitCeil * 0.5; }
      if (s.grounded) {
        if (onSpikes(s)) return i;
        if (s.landSpeed <= 8.5) return 0;
        if (Math.min(s.landSpeed, s.launchV) >= kill) return i;
        s.launchV *= 0.7; s.vy = -s.landSpeed * 0.62; s.vx *= 0.82; s.grounded = false; s.y -= 0.5;
      }
    }
    return 0;
  },
  // End of an enemy's frame: spikes, and leaving the room.
  bounds(e) {
    const pw = Tiles.pw, ph = Tiles.ph;
    if (e.x > -40 && e.x < pw + 40 && e.y > -30 && e.y - e.h < ph + 30) {
      if (onSpikes(e) || (this.trapsOut() && this.nearTrap(e))) {
        if (e.hitstun > 0 || e.state === 'down' || e.damage >= 40 || e.finish) Game.koEnemy(e, { x: e.x, y: e.y, ang: -Math.PI / 2 });
        else { e.damage += 25; Game.launch(e, rand(-3, 3), -11, 9, randSign()); FX.splat(e.x, e.y, -Math.PI / 2, 10, 'red'); Sfx.splat(9); }
      }
      return;
    }
    if (e.hitstun > 0 || e.y - e.h >= ph + 30) {
      const x = clamp(e.x, 0, pw), y = clamp(e.y - e.h / 2, 0, ph);
      Game.koEnemy(e, { x, y, ang: Math.atan2(clamp(e.y, 200, ph - 200) - y, clamp(e.x, 300, pw - 300) - x) });
    } else { e.x = clamp(e.x, 30, pw - 30); e.vx = 0; }       // a hop carried it into a doorway: stay in the room
  },

  heal(n, quiet) {
    const p = G.player, got = Math.min(p.damage, n);
    if (got <= 0) return;
    p.damage -= got; G.hud.pPop = 1;
    if (!quiet) FX.heal(p.x, p.y - 46);
  },
  say(text, frames = 150) { this.hint = text; this.hintT = frames; },
  // A prompt that shows for as long as it keeps being asked for, without cutting off a longer message.
  hold(text) { if (this.hintT <= 12) { this.hint = text; this.hintT = 12; } },

  onKill(e) {
    this.s.kos++;
    Charm.onKill();
    const b = this.rt.boss;
    if (b && b.e === e) { b.state = 'dead'; b.t = 110; }
  },

  // ---- the player ------------------------------------------------------------
  // Called at the end of the player's frame: hazards, safe ground, doors.
  playerMoved(p) {
    if (p.dead || !this.rt) return;
    if (onSpikes(p)) { this.spikeHit(p); return; }
    const byTrap = this.rt.traps.length > 0 && this.nearTrap(p);
    if (byTrap && p.invuln <= 0 && this.trapsOut()) { this.spikeHit(p); return; }
    if (p.grounded && p.hitstun <= 0 && p.ground && !p.ground.soft && !byTrap) { if (++this.safeT > 10) this.safe = { x: p.x, y: p.y }; }
    else this.safeT = 0;

    const pw = Tiles.pw, ph = Tiles.ph, doors = this.room.doors.filter(d => !d.locked);
    let exit = null;
    const nearest = (side, pos, key) => doors.filter(d => d.side === side).sort((a, b) => Math.abs(a[key] * TILE - pos) - Math.abs(b[key] * TILE - pos))[0];
    if (this.rt.gateOn) exit = null;
    else if (p.x < 6) exit = nearest('L', p.y - 4 * TILE, 'ty');
    else if (p.x > pw - 6) exit = nearest('R', p.y - 4 * TILE, 'ty');
    else if (p.y > ph + 24) exit = nearest('D', p.x - 2 * TILE, 'tx');
    else if (p.y < 3.6 * TILE && p.vy < -0.5) exit = doors.find(d => d.side === 'U' && p.x > d.tx * TILE && p.x < (d.tx + 4) * TILE);
    if (exit) { this.travel(exit, p); return; }
    // Out of the room with no door to take (a sealed gate, or a bug): put the player back.
    if (p.x < -20 || p.x > pw + 20 || p.y > ph + 120 || p.y < (this.room.sky ? -4000 : -200)) { p.x = this.safe.x; p.y = this.safe.y; p.vx = p.vy = 0; p.px = p.x; p.py = p.y; }
  },
  travel(d, p) {
    const to = WORLD.rooms[d.to], back = to.doors.find(o => o.to === this.room.id);
    Sfx.door();
    this.enter(to.id, { door: back, vx: p.vx, vy: p.vy });
  },
  // Timed spikes: out for two seconds, in for two (the kit's measured rhythm), in step across the room.
  trapPhase() { return this.rt.t % 240; },
  trapsOut() { return this.rt.traps.length > 0 && this.trapPhase() < 120; },
  // 0 while drawn in, a twitch of warning just before they come out, 1 when out
  trapReach() { const ph = this.trapPhase(); return ph < 120 ? Math.min(1, (ph + 1) / 4) : ph >= 204 ? 0.22 + 0.06 * Math.sin(ph * 0.9) : Math.max(0, 1 - (ph - 120) / 8); },
  // Is this fighter standing on, pressed against or under a timed-spike block?
  nearTrap(f) {
    const at = (x, y) => Tiles.at(Math.floor(x / TILE), Math.floor(y / TILE)) === T.TRAP;
    if (f.grounded && (at(f.x - f.hw * 0.6, f.y + 2) || at(f.x + f.hw * 0.6, f.y + 2))) return true;
    for (let y = f.y - f.h + 8; y < f.y - 6; y += 28) if (at(f.x - f.hw - 10, y) || at(f.x + f.hw + 10, y)) return true;
    return at(f.x, f.y - f.h - 10);
  },
  spikeHit(p) {
    // knocked onto spikes while already hurt: that is a death, as it is for them
    if (p.hitstun > 0 && p.damage >= 60) { Game.koPlayer({ x: p.x, y: p.y, ang: -Math.PI / 2 }); return; }
    if (p.move) endMove(p);
    p.damage += 12;
    G.hud.hurt = 1; G.hud.pPop = 1;
    G.hitstop = Math.max(G.hitstop, 7);
    FX.playerHit(p.x, p.y - 20, -Math.PI / 2, 9, 'red');
    Sfx.hurt(9);
    const from = { x: p.x, y: p.y };
    Object.assign(p, { x: this.safe.x, y: this.safe.y, vx: 0, vy: 0, hitstun: 0, riseGrav: 0, jumpHeld: false, kicked: false, tumble: false, rot: 0, dashT: 0, landLag: 10, invuln: 80, flash: 10, grounded: false, ground: null });
    p.px = p.x; p.py = p.y;
    G.afterStop.push(() => { FX.respawn(p.x, p.y, 'red'); FX.puff(from.x, from.y - 20, 0, -1, 30); });
  },
  died() {
    this.s.deaths++;
    Game.setBanner('FALLEN', 'RETURNING TO THE LAST SHRINE', 150);
  },
  respawn() {
    const s = this.s, p = G.player;
    s.dead = {};
    Charm.reset();
    Object.assign(p, { dead: false, damage: 0, hitstun: 0, riseGrav: 0, jumpHeld: false, kicked: false, tumble: false, rot: 0, lean: 0, flash: 14, invuln: 90, dashT: 0, landLag: 0 });
    this.room = null;
    this.enter(s.cp.room, { x: s.cp.x, y: s.cp.y });
    p.invuln = 90;
    FX.respawn(p.x, p.y, 'red');
    Sfx.respawn();
  },

  // The player's hitbox this frame: break locks and props, strike bolts back.
  playerSwing(p, m, bx, by, b) {
    const rt = this.rt;
    // a grounded swing also strikes the floor just under it, so sealed floor doors break from above
    for (let ty = Math.floor((by - b.hh) / TILE); ty <= Math.floor((by + b.hh + (p.grounded ? 26 : 0)) / TILE); ty++) {
      for (let tx = Math.floor((bx - b.hw) / TILE); tx <= Math.floor((bx + b.hw) / TILE); tx++) {
        if (tx < 0 || ty < 0 || tx >= Tiles.w || ty >= Tiles.h) continue;
        const t = Tiles.g[ty * Tiles.w + tx];
        if (t === T.CRACK || t === T.SECRET || t === T.SEAL || t === T.BAR) this.strikeLock(tx, ty, p);
      }
    }
    for (const pr of rt.props) {
      if (!pr.alive || pr.veil !== undefined || Math.abs(pr.x - bx) > b.hw + 16 || Math.abs(pr.y - 26 - by) > b.hh + 26) continue;
      pr.alive = false;
      FX.propBreak(pr.x, pr.y - 24, pr.kind);
      Sfx.propBreak();
      if (pr.kind === 'cache') {
        // a hidden cache: a burst of healing wisps and a full spell bar
        this.s.taken[pr.key] = 1;
        for (let i = 0; i < 6; i++) rt.pickups.push({ kind: 'wisp', x: pr.x, y: pr.y - 30, vx: rand(-4, 4), vy: rand(-7, -3), t: -i * 3 });
        gainMana(p, SPELL.max);
        FX.pickup(pr.x, pr.y - 40, 'yellow', 1); Sfx.pickup();
        this.save();
        continue;
      }
      if (Math.random() < (p.damage > 30 ? 0.4 : 0.15)) rt.pickups.push({ kind: 'wisp', x: pr.x, y: pr.y - 30, vx: rand(-2, 2), vy: -5, t: 0 });
    }
    for (const s of G.shots) {
      if (s.owner !== 'e' || s.wave || Math.abs(s.x - bx) > b.hw + 18 || Math.abs(s.y - by) > b.hh + 18) continue;
      s.owner = 'p'; s.vx *= -1.6; s.vy *= -1.6; s.life = 140; s.A = SHOT_HIT; s.col = 'red'; s.hit = new Set();
      G.hitstop = Math.max(G.hitstop, 4);
      FX.glint(s.x, s.y, 90, { col: 'white', life: 9 }); FX.ring(s.x, s.y, 8, 70, { w: 6, col: 'hot', life: 10 });
      FX.shake(0.15);
      Sfx.clank(); Sfx.swoosh(2);
      p.moveHit = true;
    }
  },
  strikeLock(tx, ty, p) {
    const d = this.room.doors.find(o => o.locked && o.cells.some(c => c[0] === tx && c[1] === ty));
    const refuse = text => { if (p.hitIds.has(-1)) return; p.hitIds.add(-1); FX.armorHit((tx + 0.5) * TILE, (ty + 0.5) * TILE, p.facing); Sfx.clank(); this.say(text); };
    const gk = d ? -1 : (this.room.gates || []).findIndex((gt, k) => !this.s.open[`g${this.room.id}.${k}`] && gt.cells.some(c => c[0] === tx && c[1] === ty));
    if (gk >= 0) {
      const gt = this.room.gates[gk], relic = gt.lock.slice(5);
      if (!this.s.relics.includes(relic)) { refuse(`SEALED.  ${RELICS[relic].name} BREAKS THIS`); return; }
      for (const [x, y] of gt.cells) { Tiles.set(x, y, T.AIR); FX.lockBreak((x + 0.5) * TILE, (y + 0.5) * TILE, RELICS[relic].col); }
      this.s.open[`g${this.room.id}.${gk}`] = 1;
      G.hitstop = Math.max(G.hitstop, 8);
      FX.shake(0.6); FX.flashScreen(0.12, RELICS[relic].col); Sfx.breakWall();
      p.moveHit = true;
      this.save();
      return;
    }
    if (!d) {
      const k = (this.room.secrets || []).findIndex(sc => sc.cells.some(c => c[0] === tx && c[1] === ty));
      if (k < 0 || this.s.open[`s${this.room.id}.${k}`]) return;
      for (const [x, y] of this.room.secrets[k].cells) { Tiles.set(x, y, T.AIR); FX.lockBreak((x + 0.5) * TILE, (y + 0.5) * TILE, 'yellow'); }
      for (const [x, y, t] of this.rt.veils[k] || []) Tiles.set(x, y, t);
      for (const o of [...this.rt.props, ...this.rt.lamps]) if (o.veil === k) delete o.veil;
      delete this.rt.veils[k];
      this.s.open[`s${this.room.id}.${k}`] = 1;
      this.s.secrets = (this.s.secrets || 0) + 1;
      G.hitstop = Math.max(G.hitstop, 8);
      FX.shake(0.5); Sfx.breakWall();
      Game.setBanner('HIDDEN ROOM', `${this.s.secrets} OF ${WORLD.rooms.reduce((n, r) => n + (r.secrets || []).length, 0)} FOUND`, 130);
      p.moveHit = true;
      this.save();
      return;
    }
    if (d.lock.startsWith('seal')) {
      const relic = d.lock.slice(5);
      if (!this.s.relics.includes(relic)) { refuse(`SEALED.  ${RELICS[relic].name} BREAKS THIS`); return; }
    }
    // a barred door is a shortcut: it opens only from the side its bar is on
    if (d.lock === 'bar' && !d.handle) { refuse('BARRED FROM THE OTHER SIDE'); return; }
    if (d.lock === 'bar') Game.setBanner('SHORTCUT OPEN', 'THE BAR IS OFF THIS DOOR FOR GOOD', 130);
    for (const [x, y] of d.cells) { Tiles.set(x, y, T.AIR); FX.lockBreak((x + 0.5) * TILE, (y + 0.5) * TILE, d.lock.startsWith('seal') ? RELICS[d.lock.slice(5)].col : 'hot'); }
    d.locked = false;
    this.capFloorDoor(d);
    this.s.open[this.edge(this.room.id, d.to)] = 1;
    G.hitstop = Math.max(G.hitstop, 8);
    FX.shake(0.6); FX.flashScreen(0.12, 'hot');
    Sfx.breakWall();
    p.moveHit = true;
    this.save();
  },
  // Is this barred-door tile on the side the bar can be struck from?
  barHandle(tx, ty) { return this.room.doors.some(o => o.locked && o.handle && o.cells.some(c => c[0] === tx && c[1] === ty)); },
  sealCol(tx, ty) {
    const hit = o => o.cells.some(c => c[0] === tx && c[1] === ty);
    const d = this.room.doors.find(o => o.locked && o.lock.startsWith('seal') && hit(o)) || (this.room.gates || []).find(hit);
    return d ? RELICS[d.lock.slice(5)].col : 'orange';
  },

  // ---- bolts -------------------------------------------------------------------
  shoot(x, y, ang, speed, A, col, o = {}) {
    G.shots.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, A, col, owner: 'e', life: o.life || 150, wave: !!o.wave, r: o.wave ? 26 : 9, t: 0, hit: null });
    FX.light(x, y, 90, col, 6, 0.5);
    Sfx.shoot();
  },
  stormShot(p) {
    if (!this.s.relics.includes('stormcall')) return;
    G.shots.push({ x: p.x + p.facing * 70, y: p.y - 52, vx: p.facing * 17, vy: 0, A: STORM_HIT, col: 'cyan', owner: 'p', life: 34, wave: false, storm: true, r: 34, t: 0, hit: new Set() });
    FX.ring(p.x + p.facing * 60, p.y - 52, 20, 130, { w: 10, col: 'cyan', life: 14, sy: 1 });
    Sfx.shoot(); Sfx.heavy();
  },
  updateShots(p) {
    const shots = G.shots;
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      s.x += s.vx; s.y += s.vy; s.t++;
      let gone = --s.life <= 0;
      if (s.wave) {
        if (Tiles.blocked(s.x + Math.sign(s.vx) * 20, s.y - 10) || Tiles.groundBelow(s.x, s.y, 70) === null) gone = true;
        if (s.t % 2 === 0) FX.spark(s.x + rand(-10, 10), s.y + 30, -Math.PI / 2 + rand(-0.4, 0.4), rand(4, 11), { col: pick(['white', s.col]), grav: 0.1, life: 12 });
      } else {
        if (Tiles.solidAt(s.x, s.y)) { gone = true; FX.sparkBurst(s.x, s.y, Math.atan2(-s.vy, -s.vx), 1, 6, 3, 9, { cols: ['white', s.col] }); }
        if (s.t % 2 === 0) FX.spark(s.x, s.y, Math.atan2(-s.vy, -s.vx) + rand(-0.3, 0.3), rand(1, 4), { col: pick(['white', s.col]), grav: 0, life: 9 });
      }
      if (!gone && s.owner === 'e' && !p.dead) {
        const hit = s.wave ? Math.abs(s.x - p.x) < s.r + p.hw && p.y > s.y - 34 && p.y < s.y + 80
          : Math.abs(s.x - p.x) < s.r + p.hw && Math.abs(s.y - (p.y - p.h / 2)) < s.r + p.h / 2;
        if (hit) {
          if (p.dodge > 0) { FX.dodge(p); Charm.onDodge(); }
          else if (Game.hitPlayer({ T: { glow: s.col } }, s.A, s.vx >= 0 ? 1 : -1, s.x, clamp(s.y, p.y - p.h, p.y))) gone = !s.wave;
        }
      } else if (!gone && s.owner === 'p') {
        for (const e of G.enemies) {
          if (e.dead || e.invuln > 0 || s.hit.has(e.id)) continue;
          if (Math.abs(s.x - e.x) < s.r + e.hw && Math.abs(s.y - (e.y - e.h / 2)) < s.r + e.h / 2) {
            s.hit.add(e.id);
            Game.applyHit(p, e, s.A, 0, s.vx >= 0 ? 1 : -1, s.x, clamp(s.y, e.y - e.h, e.y));
            if (!s.storm) { gone = true; break; }
          }
        }
      }
      if (gone) shots.splice(i, 1);
    }
  },

  // ---- gates, vaults, bosses ---------------------------------------------------
  closeGates() {
    const rt = this.rt, p = G.player;
    rt.gateOn = true; rt.gateCells = [];
    for (const d of this.room.doors) {
      if (d.locked) continue;
      for (const [x, y] of d.cells) {
        const was = Tiles.at(x, y);
        if (was !== T.AIR && was !== T.ONEWAY) continue;
        if (Math.abs((x + 0.5) * TILE - p.x) < TILE / 2 + p.hw && p.y > y * TILE + 1 && p.y - p.h < (y + 1) * TILE) continue;
        Tiles.set(x, y, T.GATE); rt.gateCells.push([x, y, was]);
        FX.gateSlam((x + 0.5) * TILE, (y + 0.5) * TILE);
      }
    }
    FX.shake(0.35);
    Sfx.gate();
  },
  openGates() {
    const rt = this.rt;
    for (const [x, y, was] of rt.gateCells) { if (Tiles.at(x, y) === T.GATE) Tiles.set(x, y, was); FX.lockBreak((x + 0.5) * TILE, (y + 0.5) * TILE, 'red'); }
    rt.gateCells = []; rt.gateOn = false;
    Sfx.gate();
  },
  placeAltar(kind, key) {
    const a = this.room.altar;
    this.rt.altar = { kind, key, x: (a[0] + 0.5) * TILE, y: a[1] * TILE, t: 0 };
  },
  updateBoss(p) {
    const rt = this.rt, b = rt.boss, room = this.room, s = this.s;
    const bx = (room.boss[0] + 0.5) * TILE, by = room.boss[1] * TILE;
    if (b.state === 'wait') {
      if (!p.dead && p.grounded && rt.t > 20 && p.x > 6 * TILE && p.x < Tiles.pw - 6 * TILE) {
        this.closeGates();
        b.state = 'intro'; b.t = 80;
        b.x = Math.abs(bx - p.x) > 5 * TILE ? bx : clamp(p.x + (p.x < Tiles.pw / 2 ? 9 : -9) * TILE, 4 * TILE, Tiles.pw - 4 * TILE);
        Game.setBanner(ENEMY[b.type].title, 'BREAK ITS GUARD, THEN FILL THE BAR', 170);
        Sfx.bossRoar();
      }
    } else if (b.state === 'intro') {
      FX.spawnMark(b.x, by, b.t, ENEMY[b.type].glow);
      if (--b.t <= 0) { b.e = this.dropIn({ type: b.type, x: b.x, y: by, pack: 77 }); b.state = 'fight'; Sfx.spawn(); }
    } else if (b.state === 'dead') {
      if (--b.t <= 0) {
        b.state = 'done';
        s.bosses[room.id] = 1; s.dead[room.id] = 1;
        this.openGates();
        this.placeAltar('relic', 'b' + room.id);
        this.save();
      }
    }
  },

  // ---- altars, shrines, waystones, pickups ---------------------------------------
  charmOffer(n) {
    const left = Object.keys(CHARMS).filter(id => !this.s.charms.includes(id));
    for (let i = left.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [left[i], left[j]] = [left[j], left[i]]; }
    return left.slice(0, n);
  },
  useAltar(a) {
    const s = this.s, p = G.player;
    if (a.kind === 'relic') {
      const id = this.room.grants, R = RELICS[id];
      if (!s.relics.includes(id)) s.relics.push(id);
      s.taken[a.key] = 1; this.rt.altar = null;
      p.airJumps = s.relics.includes('skystep') ? 2 : 1;
      p.damage = 0;
      s.won = WORLD.rooms.filter(r => r.type === 'boss').every(r => s.bosses[r.id]);
      Game.setBanner(R.name, R.text, 300);
      if (s.won) this.say('THE TOWER IS YOURS.  SEALED ROOMS BELOW STILL HOLD CHARMS', 420);
      FX.pickup(a.x, a.y - 60, R.col, 1.6); FX.flashScreen(0.35, R.col);
      Sfx.relic();
      this.save();
      return;
    }
    const opts = this.charmOffer(a.kind === 'charms' ? 3 : 1);
    if (!opts.length) {
      s.taken[a.key] = 1; this.rt.altar = null;
      this.heal(999);
      Game.setBanner('RESTORED', 'NO CHARMS LEFT TO FIND', 120);
      this.save();
      return;
    }
    G.choice = { opts, sel: Math.min(1, opts.length - 1), t: 0, key: a.key, lx: false, rx: false };
    Sfx.pickup();
  },
  takeCharm(id) {
    const s = this.s, c = G.choice, a = this.rt.altar, p = G.player;
    s.charms.push(id); s.taken[c.key] = 1;
    G.choice = null; this.rt.altar = null;
    Game.setBanner(CHARMS[id].name, CHARMS[id].text.toUpperCase(), 210);
    FX.pickup(a ? a.x : p.x, (a ? a.y : p.y) - 60, CHARMS[id].col, 1.2);
    Sfx.relic();
    this.save();
  },

  update() {
    const rt = this.rt, room = this.room, s = this.s, p = G.player;
    if (!rt) return;
    rt.t++;
    if (this.hintT > 0) this.hintT--;
    Charm.tick(p);
    this.updateShots(p);
    if (rt.boss) this.updateBoss(p);

    // crumbling platforms: a moment after anything stands on one it falls away, and it is back two seconds later
    for (const cr of rt.crumbs) {
      if (cr.state === 0) {
        const on = f => f.grounded && Math.abs(f.y - cr.y * TILE) < 3 && f.x > cr.x * TILE - f.hw && f.x < (cr.x + cr.n) * TILE + f.hw;
        if ((!p.dead && on(p)) || G.enemies.some(on)) { cr.state = 1; cr.t = 26; Sfx.propBreak(); }
      } else if (--cr.t <= 0) {
        const cx = (cr.x + cr.n / 2) * TILE, cy = cr.y * TILE + 10;
        if (cr.state === 1) {
          for (let i = 0; i < cr.n; i++) Tiles.set(cr.x + i, cr.y, T.AIR);
          cr.state = 2; cr.t = 120;
          for (let i = 0; i < cr.n * 2; i++) FX.puff(cr.x * TILE + rand(0, cr.n * TILE), cy, rand(-1, 1), rand(0.5, 2.5), rand(12, 22));
          FX.sparkBurst(cx, cy, Math.PI / 2, 1.2, 8, 2, 7, { cols: ['white'], grav: 0.4 });
          Sfx.land(9);
        } else {
          for (let i = 0; i < cr.n; i++) Tiles.set(cr.x + i, cr.y, T.CRUMB);
          cr.state = 0;
          FX.ring(cx, cy, 10, cr.n * 30, { w: 4, col: 'white', life: 10, sy: 0.3 });
        }
      }
    }
    if (rt.traps.length && this.trapPhase() === 0 && rt.t > 1) {
      const [c0, c1, r0, r1] = [p.x - 900, p.x + 900, p.y - 600, p.y + 600];
      if (rt.traps.some(([x, y]) => x * TILE > c0 && x * TILE < c1 && y * TILE > r0 && y * TILE < r1)) Sfx.clank();
    }

    for (const sp of rt.spawners) {
      if (!sp.armed || p.dead) continue;
      const x = (sp.sp.x + 0.5) * TILE, y = sp.sp.y * TILE;
      if (Math.abs(p.x - x) < 5.5 * TILE && Math.abs(p.y - y) < 3.5 * TILE && Math.abs(p.x - x) > 2 * TILE) { sp.armed = false; this.spawnPack(sp.sp, sp.k, true); Sfx.alert(); }
    }
    if (!rt.cleared && rt.hadMobs && this.alive() === 0) {
      rt.cleared = true; s.dead[room.id] = 1;
      if (room.type === 'vault' && !s.arenas[room.id]) {
        s.arenas[room.id] = 1;
        const before = p.damage;
        this.heal(25);
        this.placeAltar('charms', 'a' + room.id);
        Game.setBanner('VAULT CLEARED', before > 0 ? `RECOVERED ${Math.round(Math.min(25, before))}%   A CHARM AWAITS` : 'A CHARM AWAITS', 150);
        FX.pickup(rt.altar.x, rt.altar.y - 60, 'yellow', 1);
        Sfx.waveClear();
      }
      this.save();
    }

    const near = (x, y, r = 64) => !p.dead && p.grounded && Math.abs(p.x - x) < r && Math.abs(p.y - y) < 90;
    if (room.shrine) {
      const x = (room.shrine[0] + 0.5) * TILE, y = room.shrine[1] * TILE;
      if (!rt.rested && near(x, y, 74)) {
        rt.rested = true;
        p.damage = 0; G.hud.pPop = 1;
        s.dead = {}; s.dead[room.id] = 1;
        s.cp = { room: room.id, x, y };
        Charm.t.ward = 0;
        FX.heal(p.x, p.y - 46); FX.pickup(x, y - 80, 'green', 1);
        Sfx.shrine();
        Game.setBanner('RESTED', 'DAMAGE CLEARED.  YOU RETURN HERE IF YOU FALL', 150);
        this.save();
      }
    }
    if (room.waystone) {
      const x = (room.waystone[0] + 0.5) * TILE, y = room.waystone[1] * TILE;
      if (near(x, y)) {
        if (!s.ways[room.id]) { s.ways[room.id] = 1; FX.pickup(x, y - 70, 'cyan', 1); Sfx.pickup(); this.save(); }
        const known = Object.keys(s.ways).map(Number).sort((a, b) => a - b);
        if (known.length < 2) this.hold('WAYSTONE LIT.  FIND ANOTHER TO TRAVEL BETWEEN THEM');
        else {
          this.hold(Input.usedTouch ? 'DOWN  TO TRAVEL TO THE OTHER WAYSTONE' : 'S  TO TRAVEL TO THE OTHER WAYSTONE');
          if (Input.buf.down > 0 && rt.t > 30) {
            Input.consume('down');
            const next = WORLD.rooms[known[(known.indexOf(room.id) + 1) % known.length]];
            Sfx.relic();
            this.enter(next.id, { x: (next.waystone[0] + 0.5) * TILE, y: next.waystone[1] * TILE });
            FX.pickup(p.x, p.y - 60, 'cyan', 1.2);
            return;
          }
        }
      }
    }
    // first lessons: the wall kick and the spell
    if (p.sliding && (s.kicks || 0) < 3) this.hold('JUMP  TO KICK OFF THE WALL.  TWO WALLS CLOSE TOGETHER CAN BE CLIMBED');
    else if (!s.casts && !p.dead && p.mana >= SPELL.cost && G.enemies.some(e => e.aggro && Math.abs(e.x - p.x) < 520 && Math.abs(e.y - p.y) < 200)) this.hold(Input.usedTouch ? 'RIFT  CUTS EVERYTHING IN FRONT OF YOU' : 'U  CASTS THE RIFT.  IT CUTS EVERYTHING IN FRONT OF YOU');
    // prompts beside locked doors and on floor doors
    if (!p.dead && !rt.gateOn) for (const d of room.doors) {
      if (d.locked && d.lock !== 'secret') {
        const cx = (d.cells[0][0] + d.cells[d.cells.length - 1][0] + 1) / 2 * TILE, cy = (d.cells[0][1] + d.cells[d.cells.length - 1][1] + 1) / 2 * TILE;
        if (Math.abs(p.x - cx) > 3.2 * TILE || Math.abs(p.y - 46 - cy) > 3.2 * TILE) continue;
        const relic = d.lock.startsWith('seal') ? d.lock.slice(5) : null;
        this.hold(!relic ? 'A CRACKED WALL.  ANY ATTACK BREAKS IT' : s.relics.includes(relic) ? `${RELICS[relic].name} BREAKS THIS SEAL.  STRIKE IT` : `SEALED.  ${RELICS[relic].name} BREAKS THIS.  A BOSS HOLDS IT`);
      } else if (!d.locked && d.side === 'D' && p.grounded && Math.abs(p.y - d.cells[0][1] * TILE) < 2 && p.x > d.tx * TILE && p.x < (d.tx + 4) * TILE) {
        this.hold(Input.usedTouch ? 'DOWN  TO DROP TO THE ROOM BELOW' : 'S  TO DROP TO THE ROOM BELOW');
      }
    }
    if (rt.altar) {
      rt.altar.t++;
      if (rt.altar.t > 30 && near(rt.altar.x, rt.altar.y, 50) && !G.choice) this.useAltar(rt.altar);
    }
    for (let i = rt.pickups.length - 1; i >= 0; i--) {
      const k = rt.pickups[i];
      k.t++;
      const dx = p.x - k.x, dy = p.y - 46 - k.y, d = Math.hypot(dx, dy) || 1;
      if (k.t > 24 && !p.dead) { k.vx = lerp(k.vx, dx / d * 11, 0.12); k.vy = lerp(k.vy, dy / d * 11, 0.12); }
      else { k.vx *= 0.93; k.vy = k.vy * 0.93 + 0.12; }
      k.x += k.vx; k.y += k.vy;
      if (k.t % 3 === 0) FX.ember(k.x, k.y, rand(-0.4, 0.4), rand(-0.4, 0.4), { col: 'green', life: 16, r: 4 });
      if (d < 36 && k.t > 24) { rt.pickups.splice(i, 1); this.heal(5); Sfx.pickup(); }
    }
  },
};
