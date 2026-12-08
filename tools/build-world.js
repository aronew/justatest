#!/usr/bin/env node
'use strict';
// Builds src/world-data.js with the gothic-action-metroidvania-kit generators.
//
//   node tools/build-world.js --kit <path to the kit's skill folder> [--seed 7] [--rooms 11] [--regions 2]
//
// The kit's world.js lays out the room graph and its room.js builds each room and proves
// every door can be reached with the hero's jump envelope. This tool copies those scripts
// to a temp folder, retunes them for this game, runs them, and packs the result:
//   * the jump envelope is computed from this game's physics (with a safety margin),
//   * every region may link vertically (the hero has the double jump from the start),
//   * regions grow upward, so the map is a tower,
//   * boss rooms are 2x1 halls.
// Nothing from the kit is committed; only the generated world is.

const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : '1';
}
const KIT = args.kit || process.env.METROIDVANIA_KIT;
if (!KIT || !fs.existsSync(path.join(KIT, 'scripts', 'world.js'))) {
  console.error('Pass --kit <folder that holds scripts/world.js and data/profile.json>');
  process.exit(1);
}
const SEED = +(args.seed || 7), ROOMS = +(args.rooms || 11), REGIONS = +(args.regions || 2);
const OUT = path.join(__dirname, '..', 'src', 'world-data.js');

// ---- this game's movement, in tiles and seconds --------------------------------
const TILE = 64, FPS = 60;
const PHYS = { GRAV: 0.62, MAXFALL: 14, AIR_MAX: 6.6, JUMP: 14, DJUMP: 12.5, DASH: 150 };   // px and frames, from src/fighter.js
const MARGIN = 0.9;                                 // rooms are proven for a hero 10% weaker than the real one
const u = px => px * FPS / TILE;                    // px per frame -> tiles per second
const grav = PHYS.GRAV * FPS * FPS / TILE;

// ---- copy and retune the kit ---------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-kit-'));
for (const d of ['scripts', 'data']) {
  fs.mkdirSync(path.join(tmp, d));
  for (const f of fs.readdirSync(path.join(KIT, d))) fs.copyFileSync(path.join(KIT, d, f), path.join(tmp, d, f));
}
const profPath = path.join(tmp, 'data', 'profile.json');
const prof = JSON.parse(fs.readFileSync(profPath, 'utf8'));
const jump = v0 => ({ v0: +(u(v0) * MARGIN).toFixed(3), gUp: +grav.toFixed(3), gDown: +grav.toFixed(3) });
Object.assign(prof.player.jumps.groundJump, jump(PHYS.JUMP));
Object.assign(prof.player.jumps.aerialJump, jump(PHYS.DJUMP));
prof.player.run = +(u(PHYS.AIR_MAX) * MARGIN).toFixed(3);
prof.player.maxFall = +u(PHYS.MAXFALL).toFixed(3);
prof.player.airDash.distance = +(PHYS.DASH / TILE * MARGIN).toFixed(2);
fs.writeFileSync(profPath, JSON.stringify(prof));

function patch(file, edits) {
  const p = path.join(tmp, 'scripts', file);
  let s = fs.readFileSync(p, 'utf8');
  for (const [from, to, why] of edits) {
    if (!s.includes(from)) { console.error(`The kit's ${file} changed; cannot apply: ${why}`); process.exit(1); }
    s = s.replace(from, to);
  }
  fs.writeFileSync(p, s);
}
patch('world.js', [
  [`if ((b === 0 || from.biome === 0) && (side === "U" || side === "D")) return null;`, '', 'vertical links in region 1'],
  [`r.weighted(b === 0 ? SIZES.filter(([q]) => q[1] === 1) : SIZES)`, 'r.weighted(SIZES)', 'tall rooms in region 1'],
  [`if (b === 0 && (s === 'U' || s === 'D')) continue;`, '', 'vertical loops in region 1'],
  [`const dir = [Math.cos(ang), Math.sin(ang) * 0.7];`, 'const dir = [b % 2 ? -0.3 : 0.3, 1];', 'grow upward'],
  [`if (b === 0) { bs[0] = 3; bs[1] = 1; }`, 'bs[0] = 2; bs[1] = 1;', 'boss halls'],
  [`.filter(([s]) => { const [w, h] = s.split('x').map(Number); return w * h <= 12; })`, `.filter(([s]) => { const [w, h] = s.split('x').map(Number); return w * h <= 6 && w <= 3 && h <= 3; })`, 'room size cap'],
]);

const run = (script, argv) => {
  const r = spawnSync(process.execPath, [path.join(tmp, 'scripts', script), ...argv.map(String)], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
  return r.stdout;
};

// ---- world graph ---------------------------------------------------------------
const worldFile = path.join(tmp, 'world.json');
const report = run('world.js', ['--biomes', REGIONS, '--rooms', ROOMS, '--seed', SEED, '--out', worldFile, '--ascii', 1]);
console.log(report.split('\n').filter(l => !l.startsWith('wrote')).join('\n'));
const world = JSON.parse(fs.readFileSync(worldFile, 'utf8'));
if (/unreachable rooms\s+got [1-9]/.test(report)) { console.error('World has unreachable rooms; try another --seed'); process.exit(1); }

// seeded RNG for the choices this tool makes itself
let rs = (SEED * 2654435761) >>> 0 || 1;
const rnd = () => { rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0; return rs / 4294967296; };
const rint = (a, b) => Math.floor(a + (b - a + 1) * rnd());
const weighted = entries => { let x = rnd() * entries.reduce((s, e) => s + e[1], 0); for (const e of entries) { x -= e[1]; if (x <= 0) return e[0]; } return entries[entries.length - 1][0]; };

// The kit's enemy roles mapped to this game's capsules.
const ROLE = { shambler: 'grunt', archer: 'archer', charger: 'charger', swooper: 'swooper', leaper: 'hopper', 'lantern-caster': 'archer', brute: 'brute', reviver: 'grunt' };
const mobMix = Object.entries(prof.roomContent.mobMix);
const RELICS = ['skystep', 'stormcall', 'relic3', 'relic4', 'relic5'];          // one per region boss, in the kit's ability order
const relicFor = lock => RELICS[['double-jump', 'air-dash', 'grapple-whip', 'ground-pound', 'light-halo'].indexOf(lock.slice(8))];

// ---- rooms ---------------------------------------------------------------------
const rooms = [];
let notProven = 0;
for (const wr of world.rooms) {
  const file = path.join(tmp, `room-${wr.id}.json`);
  let out = '', ok = false;
  for (let attempt = 0; attempt < 6 && !ok; attempt++) {
    out = run('room.js', ['--world', worldFile, '--id', wr.id, '--abilities', 'double,dash', '--seed', SEED * 1000 + wr.id * 17 + attempt * 7919, '--out', file]);
    const m = out.match(/doors reachable\s+got (\d+)\/(\d+)/);
    ok = !!m && m[1] === m[2];
  }
  if (!ok) { notProven++; console.error(`room ${wr.id}: a door could not be proven reachable`); }
  const rj = JSON.parse(fs.readFileSync(file, 'utf8'));
  const [TW, TH] = rj.tiles;
  const rows = rj.rowsTopDown.map(r => r.replace(/o/g, '.'));     // no light halo in this game: shard blocks are air
  const top = y => TH - 1 - y;                                     // the kit counts rows from the floor up

  const doorEnts = rj.entities.filter(e => e.kind === 'door');
  if (doorEnts.length !== wr.doors.length) { console.error(`room ${wr.id}: door count mismatch`); process.exit(1); }
  const doors = wr.doors.map((d, i) => {
    const e = doorEnts[i], vertical = d.side === 'U' || d.side === 'D';
    let lock = null;
    if (d.lock) lock = d.lock.startsWith('ability:') ? 'seal:' + relicFor(d.lock) : d.lock === 'secret-facade' ? 'secret' : 'cracked';
    // side doors: the opening is 4 tall, its floor is the bottom of cell y. Vertical doors: 4 wide starting one left of the cell.
    return vertical
      ? { side: d.side, to: d.to, lock, tx: e.x - 1, ty: d.side === 'U' ? 0 : TH - 1 }
      : { side: d.side, to: d.to, lock, tx: d.side === 'L' ? 0 : TW - 1, ty: top(e.y) - 3 };
  });

  const room = { id: wr.id, region: wr.biome, type: wr.type, x: wr.x, y: wr.y, w: wr.w, h: wr.h, rows, doors, mobs: [], props: [], lamps: [] };
  if (wr.grants) room.grants = RELICS[['double-jump', 'air-dash', 'grapple-whip', 'ground-pound', 'light-halo'].indexOf(wr.grants)];
  const feet = e => [e.x, top(e.y) + 1];                           // tile column and the row whose top edge the thing stands on
  for (const e of rj.entities) {
    if (e.kind === 'spawner') {
      let brutes = 0;
      const types = e.mobs.map(m => ROLE[m] || 'grunt').slice(0, 3).map(t => (t === 'brute' && brutes++ ? 'grunt' : t));   // packs of at most 3, one brute each
      room.mobs.push({ x: e.x, y: top(e.y) + 1, types, ambush: e.trigger === 'aggro-zone' });
    }
    else if (e.kind === 'candle' || e.kind === 'breakable-prop') room.props.push({ x: e.x, y: top(e.y) + 1, kind: e.kind === 'candle' ? 'candle' : 'urn' });
    else if (e.kind === 'whip-anchor') room.lamps.push([e.x, top(e.y)]);
    else if (e.kind === 'secret') room.secret = feet(e);
    else if (e.kind === 'save-point') room.shrine = feet(e);
    else if (e.kind === 'fast-travel') room.waystone = feet(e);
    else if (e.kind === 'boss') room.boss = feet(e);
  }
  rooms.push(room);
}

// A place to stand near the middle of a room, for altars and rewards.
function standNear(room, fx, fy) {
  const R = room.rows, TH = R.length, TW = R[0].length;
  let best = null;
  for (let y = 2; y < TH; y++) for (let x = 3; x < TW - 3; x++) {
    let ok = true;
    for (let i = -1; i <= 1 && ok; i++) if (R[y][x + i] !== '#' || R[y - 1][x + i] !== '.' || R[y - 2][x + i] !== '.') ok = false;
    if (!ok) continue;
    const d = Math.abs(x - TW * fx) + Math.abs(y - TH * fy) * 1.5;
    if (!best || d < best.d) best = { d, x, y };
  }
  return best ? [best.x, best.y] : [TW >> 1, TH - 1];
}

// The kit proves doors reachable from one start door only, so a ceiling door can end up out of
// reach from below. Hang one-way rungs under every ceiling door, 3 tiles apart (this hero's
// double jump clears 4.4), down to solid ground. tools/check-world.js then proves the result
// with the game's own physics.
function ladder(room, d) {
  const R = room.rows.map(r => r.split('')), TH = R.length, TW = R[0].length;
  const firstBelow = (x, y0) => { for (let y = y0; y < TH; y++) if (R[y][x] !== '.') return y; return TH; };
  let a = d.tx, y = null, added = 0, dir = d.tx + 2 < TW / 2 ? 1 : -1;
  for (let x = d.tx; x < d.tx + 4; x++) { const g = firstBelow(x, 2); if (g <= 5 && R[g][x] !== '^') y = y === null ? g : Math.min(y, g); }
  if (y === null) { y = 5; for (let i = 0; i < 4; i++) if (R[y][a + i] === '.') { R[y][a + i] = '='; added++; } }
  for (let step = 0; step < 40 && y + 3 < TH; step++) {
    let ground = false, rung = null;
    for (let x = Math.max(2, a - 1); x <= Math.min(TW - 3, a + 4); x++) {
      const g = firstBelow(x, y + 1);
      if (g >= TH || g - y > 3) continue;
      if (R[g][x] === '#' || R[g][x] === '/' || R[g][x] === '\\') ground = true;
      else if (R[g][x] === '=' && (!rung || g > rung.y)) rung = { x, y: g };
    }
    if (ground) break;
    if (rung) { y = rung.y; a = Math.max(2, Math.min(TW - 6, rung.x - 1)); continue; }
    y += 3; a = Math.max(2, Math.min(TW - 6, a + dir * 2)); dir = -dir;
    for (let i = 0; i < 4; i++) if (R[y][a + i] === '.' && R[y - 1][a + i] === '.' && R[y - 2][a + i] === '.') { R[y][a + i] = '='; added++; }
  }
  room.rows = R.map(r => r.join(''));
  return added;
}
let rungs = 0;
for (const r of rooms) for (const d of r.doors) if (d.side === 'U') rungs += ladder(r, d);
console.log(`ladder repair: ${rungs} one-way tiles added under ceiling doors`);

// The kit drops shrines, waystones, bosses and spawners on its floor profile, which can be
// the bottom of a spike pit. Move anything that is not on plain ground.
const onGround = (room, p) => { const R = room.rows; return !!R[p[1]] && R[p[1]][p[0]] === '#' && R[p[1] - 1][p[0]] === '.' && R[p[1] - 2][p[0]] === '.'; };
const grounded = (room, p) => (onGround(room, p) ? p : standNear(room, p[0] / room.rows[0].length, p[1] / room.rows.length));
for (const r of rooms) {
  for (const k of ['shrine', 'waystone', 'boss']) if (r[k]) r[k] = grounded(r, r[k]);
  for (const m of r.mobs) {
    const R = r.rows;
    let g = m.y; while (g < R.length && R[g][m.x] === '.') g++;
    if (g >= R.length || R[g][m.x] === '^') { const p = standNear(r, m.x / R[0].length, m.y / R.length); m.x = p[0]; m.y = p[1]; }
  }
}

// Arena gates: about one room in five (the kit measures 0.18 per room) locks its doors and runs waves.
const plain = rooms.filter(r => r.type === 'room' && r.w * r.h <= 4 && r.doors.every(d => !d.lock));
for (let b = 0; b < REGIONS; b++) {
  const mine = plain.filter(r => r.region === b);
  const want = Math.max(1, Math.round(rooms.filter(r => r.region === b).length * 0.18));
  for (let i = 0; i < want && mine.length; i++) {
    const r = mine.splice(Math.floor(rnd() * mine.length), 1)[0];
    r.type = 'arena'; r.mobs = [];
    // the kit's arena recipe: wave w holds 2 + w (+0..1) mobs drawn from the measured mix
    r.waves = [0, 1, 2].map(w => Array.from({ length: 2 + w + rint(0, 1) }, () => ROLE[weighted(mobMix)] || 'grunt'));
    r.altar = standNear(r, 0.5, 0.6);
  }
}
for (const r of rooms) {
  if (r.type === 'reward') r.altar = standNear(r, 0.5, 0.6);
  if (r.type === 'boss') { r.mobs = []; r.altar = standNear(r, 0.5, 0.7); }
  if (r.type === 'start') { r.spawn = standNear(r, 0.25, 0.7); r.mobs = r.mobs.filter(m => m.x > 20).map(m => ({ ...m, types: m.types.map(() => 'grunt').slice(0, 1) })); }
  if (r.type === 'save' || r.type === 'fast-travel') r.mobs = [];
}

// ---- checks --------------------------------------------------------------------
for (const r of rooms) for (const d of r.doors) {
  const back = rooms[d.to].doors.find(o => o.to === r.id);
  const OPP = { L: 'R', R: 'L', U: 'D', D: 'U' };
  if (!back || back.side !== OPP[d.side]) { console.error(`door ${r.id}->${d.to} has no matching door`); process.exit(1); }
  if ((back.lock || null) !== (d.lock || null)) { console.error(`door ${r.id}->${d.to} lock mismatch`); process.exit(1); }
}
if (notProven) { console.error(`${notProven} room(s) not proven; try another --seed`); process.exit(1); }

const count = t => rooms.filter(r => r.type === t).length;
console.log(`\n${rooms.length} rooms: ${count('room')} plain, ${count('arena')} arena, ${count('save')} shrine, ${count('boss')} boss, ${count('reward')} reward, ${count('fast-travel')} waystone, ${count('transition')} transition`);
console.log(`mobs placed: ${rooms.reduce((s, r) => s + r.mobs.reduce((a, m) => a + m.types.length, 0), 0)}, arena waves: ${rooms.filter(r => r.waves).length * 3}`);

const data = { seed: SEED, tile: TILE, regions: REGIONS, relics: RELICS.slice(0, REGIONS), progression: world.progression, rooms };
const body = JSON.stringify(data).replace(/\{"id":/g, '\n{"id":');
fs.writeFileSync(OUT, `'use strict';\n// Generated by tools/build-world.js (seed ${SEED}). Do not edit by hand; rebuild instead.\nconst WORLD = ${body};\n`);
console.log('wrote', path.relative(process.cwd(), OUT), `(${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
fs.rmSync(tmp, { recursive: true, force: true });
