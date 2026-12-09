#!/usr/bin/env node
'use strict';
// Builds src/world-data.js.
//
//   node tools/build-world.js --kit <path to the kit's skill folder> [--seed 7] [--rooms 11] [--regions 2]
//
// The gothic-action-metroidvania-kit's world.js lays out the room graph (regions, door-matched
// rooms on a 24x13 chunk grid, loops, save / boss / fast-travel rooms, ability locks, reward
// pockets and L-shaped rooms), and its room.js carves every room chunk by chunk and checks it
// against its jump envelope. tools/rooms.js then dresses each carved room for this game (doors,
// sealed alcoves, hidden pockets, chests, hazards, packs, shrines). The kit's scripts are copied
// to a temp folder and retuned a little for this game:
//   * region 1 runs along the ground with rooms up to two chunks tall, later regions climb,
//   * rooms are capped at 8 chunks, and boss rooms are 3x1 halls,
//   * a shrine hangs off the room before each boss, and none beyond a boss,
//   * loops are closed between rooms at very different depths and become barred shortcut doors,
//   * a boss hall has one level floor,
//   * every door of a room must reach every other door, not only the doors from one start.
// --dump <folder> keeps each carved room as the kit wrote it, for a look at what it made.
// Nothing from the kit is committed; only the generated world is.
// Afterwards run tools/check-world.js, which proves every door can be reached.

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

// ---- copy and retune the kit ---------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-kit-'));
for (const d of ['scripts', 'data']) {
  fs.mkdirSync(path.join(tmp, d));
  for (const f of fs.readdirSync(path.join(KIT, d))) fs.copyFileSync(path.join(KIT, d, f), path.join(tmp, d, f));
}
const prof = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'profile.json'), 'utf8'));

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
  [`r.weighted(b === 0 ? SIZES.filter(([q]) => q[1] === 1) : SIZES)`, 'r.weighted(b === 0 ? SIZES.filter(([q]) => q[1] <= 2) : SIZES)', 'two-storey halls in region 1'],
  [`const dir = [Math.cos(ang), Math.sin(ang) * 0.7];`, 'const dir = b === 0 ? [1, 0] : [b % 2 ? -0.45 : 0.45, 1];', 'region 1 runs along the ground, later regions climb'],
  [`if (b === 0) { bs[0] = 3; bs[1] = 1; }`, 'bs[0] = 3; bs[1] = 1;', 'boss halls'],
  [`.filter(([s]) => { const [w, h] = s.split('x').map(Number); return w * h <= 12; })`, `.filter(([s]) => { const [w, h] = s.split('x').map(Number); return w * h <= 8 && w <= 4 && h <= 4; })`, 'room size cap'],
  [`if ((b === 0 || from.biome === 0) && (side === "U" || side === "D")) return null;`, `if ((b === 0 || from.biome === 0) && (side === "U" || side === "D") && type !== 'save') return null;`, 'a shrine may hang above or below a room in region 1'],
  // a shrine stands off the room before each boss, never beyond the boss
  [`boss.grants = ABIL[b % ABIL.length];`, `boss.grants = ABIL[b % ABIL.length]; { const before = rooms[boss.doors[0].to]; placeLeaf([before], 1, 1, b, 'save') || placeLeaf(before.doors.map(d => rooms[d.to]).filter(x => x.type === 'room'), 1, 1, b, 'save'); }`, 'a shrine before the boss'],
  [`.filter(([i, h]) => h <= 1 && rooms[i].biome === b && rooms[i].type !== 'save')`, `.filter(([i, h]) => h <= 1 && rooms[i].biome === b && rooms[i].type !== 'save' && rooms[i].type !== 'boss')`, 'no shrine beyond a boss'],
  [`if (b === 0 && (s === 'U' || s === 'D')) continue; if (rm.id < o)`, `if (rm.id < o)`, 'loops may run between storeys in region 1 too'],
  // loops are closed between rooms at very different depths, and remembered: they become shortcuts
  [`for (const c of cand.sort(() => r() - 0.5)) { if (got >= want) break; if (rooms[c[0].id].doors.some(d => d.to === c[3].id)) continue; if (c[0].type === 'save' || c[3].type === 'save') continue; link(...c); got++; } }`,
    `cand.sort(() => r() - 0.5);
  const dep = new Map([[entry[b], 0]]); for (const q = [entry[b]]; q.length;) { const u = q.shift(); for (const dd of rooms[u].doors) if (!dep.has(dd.to)) { dep.set(dd.to, dep.get(u) + 1); q.push(dd.to); } }
  while (got < want) { let best = null, far = 1; for (const c of cand) { if (rooms[c[0].id].doors.some(d => d.to === c[3].id)) continue; const n = Math.abs(dep.get(c[0].id) - dep.get(c[3].id)); if (n > far) { far = n; best = c; } } if (!best) break; link(...best).loop = far; got++; } }`, 'loops that are worth a shortcut'],
]);

// room.js: hand over the cells its movement check reached, and never draw into a chunk that is left out
patch('room.js', [
  // The kit joins the doors starting from one of them, which leaves rooms you can drop through
  // but not climb back up. Here every door must reach every other: its repair ladders are built
  // for each start in turn, and a room that still fails is rolled again.
  [`let START = null; function reach() { const seen = new Set(); const startD = START = doorCells.find(`, `let START = null, FROM = null; function reach() { const seen = new Set(); const startD = START = FROM || doorCells.find(`, 'a chosen start door'],
  [`for (let it = 0; it < 12; it++) { const bad = doorCells.filter(d => !doorReached(d, S)); if (!bad.length) break; const d = bad[0];`,
    `const everyDoor = () => { for (const f of doorCells) { FROM = f; S = reach(); if (doorCells.some(d => !doorReached(d, S))) return false; } return true; };
for (let it = 0; it < 24; it++) { if (everyDoor()) break; const bad = doorCells.filter(d => !doorReached(d, S)); const d = bad[0];`, 'doors joined both ways'],
  [`const standList = [...S].map(`, `let COMMON = null; if (!everyDoor()) S = COMMON = new Set(); else for (const f of doorCells) { FROM = f; const s = reach(); COMMON = COMMON ? new Set([...COMMON].filter(k => s.has(k))) : s; }
const standList = [...S].map(`, 'the cells every door reaches'],
  [`rowsTopDown: rows, entities: ents`, `rowsTopDown: rows, reach: [...(COMMON || S)], entities: ents`, 'the reached cells'],
  [`let fb = enabled(cx, cy - 1) ? 0 : Math.min(boss ? 2 : 7, r.weighted(wt(RS.edgeFloor)))`, `let fb = enabled(cx, cy - 1) ? 0 : boss ? 2 : Math.min(7, r.weighted(wt(RS.edgeFloor)))`, 'a boss hall has one level floor'],
  [`const set = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) G[y][x] = c; };`, `const set = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H && G[y][x] !== ' ') G[y][x] = c; };`, 'left-out chunks stay solid'],
]);

const run = (script, argv) => {
  const r = spawnSync(process.execPath, [path.join(tmp, 'scripts', script), ...argv.map(String)], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
  return r.stdout;
};

// ---- world graph ---------------------------------------------------------------
// --scan N: print a line about the world each of the next N seeds would give, to choose one by.
if (args.scan) {
  for (let seed = SEED; seed < SEED + +args.scan; seed++) {
    const f = path.join(tmp, 'scan.json');
    run('world.js', ['--biomes', REGIONS, '--rooms', ROOMS, '--seed', seed, '--out', f]);
    const w = JSON.parse(fs.readFileSync(f, 'utf8')), R = w.rooms, of = b => R.filter(r => r.biome === b);
    const mean = b => of(b).reduce((s, r) => s + r.y + r.h / 2, 0) / of(b).length;
    const dep = new Map([[0, 0]]), isLoop = (u, v) => w.edges.some(e => e.loop && ((e.a === u && e.b === v) || (e.a === v && e.b === u)));
    for (const q = [0]; q.length;) { const u = q.shift(); for (const d of R[u].doors) if (!dep.has(d.to) && !isLoop(u, d.to)) { dep.set(d.to, dep.get(u) + 1); q.push(d.to); } }
    const cuts = w.edges.filter(e => e.loop && !(e.lock || '').startsWith('ability:') && Math.abs(dep.get(e.a) - dep.get(e.b)) >= 2).map(e => Math.abs(dep.get(e.a) - dep.get(e.b)));
    console.log(`seed ${seed}: shortcuts ${cuts.join('+') || 'none'}, ${R.length} rooms, loops saving ${w.edges.filter(e => e.loop).map(e => e.loop).join('+') || 'none'} rooms, boss shrines ${R.filter(r => r.type === 'boss').map(r => (R[r.doors[0].to].doors.some(d => R[d.to].type === 'save') ? 'yes' : 'NO')).join('/')}, climb ${(mean(REGIONS - 1) - mean(0)).toFixed(1)}, shrines ${Array.from({ length: REGIONS }, (_, b) => of(b).filter(r => r.type === 'save').length).join('/')}, pockets ${R.filter(r => r.type === 'reward').length}, bosses ${R.filter(r => r.type === 'boss').length}, sizes ${[...new Set(R.map(r => r.w + 'x' + r.h))].length}, chunks ${R.reduce((s, r) => s + r.w * r.h, 0)}`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}
const worldFile = path.join(tmp, 'world.json');
const report = run('world.js', ['--biomes', REGIONS, '--rooms', ROOMS, '--seed', SEED, '--out', worldFile, '--ascii', 1]);
console.log(report.split('\n').filter(l => !l.startsWith('wrote')).join('\n'));
const world = JSON.parse(fs.readFileSync(worldFile, 'utf8'));
if (/unreachable rooms\s+got [1-9]/.test(report)) { console.error('World has unreachable rooms; try another --seed'); process.exit(1); }

// ---- shortcuts -------------------------------------------------------------------
// A loop the kit closed becomes a barred door when one end of it is clearly deeper in than the
// other: it opens only from the deep side, so the long way round is walked once.
{
  const depth = new Map([[0, 0]]), loopEdge = (u, v) => world.edges.some(e => e.loop && ((e.a === u && e.b === v) || (e.a === v && e.b === u)));
  for (const q = [0]; q.length;) { const u = q.shift(); for (const d of world.rooms[u].doors) if (!depth.has(d.to) && !loopEdge(u, d.to)) { depth.set(d.to, depth.get(u) + 1); q.push(d.to); } }
  for (const e of world.edges) {
    const da = depth.get(e.a), db = depth.get(e.b);
    const doors = [[e.a, e.b], [e.b, e.a]].map(([u, v]) => world.rooms[u].doors.find(d => d.to === v));
    if (e.loop && !(e.lock || '').startsWith('ability:') && Math.abs(da - db) >= 2) {
      e.lock = 'bar'; doors.forEach(d => { d.lock = 'bar'; });
      doors[da > db ? 0 : 1].handle = true;
    } else if (e.lock && !e.lock.startsWith('ability:') && [e.a, e.b].some(id => ['save', 'fast-travel'].includes(world.rooms[id].type))) {
      e.lock = null; doors.forEach(d => { d.lock = null; });                             // a shrine or a waystone is never walled off
    } else if (e.lock === 'secret-facade' && !doors.some((d, i) => world.rooms[i ? e.a : e.b].type === 'reward')) {
      e.lock = 'breakable-wall'; doors.forEach(d => { d.lock = 'breakable-wall'; });     // only a reward room hides behind a false wall
    }
  }
}

// seeded RNG for the choices this tool makes itself
let rs = 1;
const rnd = () => { rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0; return rs / 4294967296; };
const rint = (a, b) => Math.floor(a + (b - a + 1) * rnd());
const weighted = entries => { let x = rnd() * entries.reduce((s, e) => s + e[1], 0); for (const e of entries) { x -= e[1]; if (x <= 0) return e[0]; } return entries[entries.length - 1][0]; };

// The kit's enemy roles mapped to this game's capsules.
const ROLE = { shambler: 'grunt', archer: 'archer', charger: 'charger', swooper: 'swooper', leaper: 'hopper', 'lantern-caster': 'archer', brute: 'brute', reviver: 'grunt' };
const mobMix = Object.entries(prof.roomContent.mobMix);
const packSizes = Object.entries(prof.roomContent.mobsPerSpawner).map(([n, c]) => [Math.min(+n, 5), c]);
const RELICS = ['skystep', 'stormcall', 'relic3', 'relic4', 'relic5'];          // one per region boss, in the kit's ability order
const relicFor = lock => RELICS[['double-jump', 'air-dash', 'grapple-whip', 'ground-pound', 'light-halo'].indexOf(lock.slice(8))];

// ---- rooms ---------------------------------------------------------------------
const { buildRoom } = require('./rooms.js');
// The kit carves the room. Every room and roll has its own seed, and the player here always has
// a double jump, so that is the move set each room is sized and checked for.
const carved = new Map();
function kitRoom(id, roll) {
  const key = id + ':' + roll;
  if (!carved.has(key)) {
    const f = path.join(tmp, 'room.json');
    fs.rmSync(f, { force: true });
    const out = run('room.js', ['--world', worldFile, '--id', id, '--seed', 1 + mix(SEED, id + 1000, roll) % 1000000, '--abilities', 'double', '--out', f]);
    const m = /doors reachable\s+got (\d+)\/(\d+)/.exec(out);
    carved.set(key, m && m[1] === m[2] && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
    if (args.dump && carved.get(key)) { fs.mkdirSync(args.dump, { recursive: true }); fs.writeFileSync(path.join(args.dump, `room-${id}-${roll}.json`), JSON.stringify(carved.get(key))); fs.writeFileSync(path.join(args.dump, `room-${id}-${roll}.txt`), out); }
  }
  return carved.get(key);
}
const hops = new Map([[0, 0]]);
for (const q = [0]; q.length;) { const u = q.shift(); for (const d of world.rooms[u].doors) if (!hops.has(d.to)) { hops.set(d.to, hops.get(u) + 1); q.push(d.to); } }
const mix = (a, b, c) => { let v = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ 0x9e3779b9; v ^= v >>> 15; v = Math.imul(v, 0x2c1b3c6d); v ^= v >>> 12; v = Math.imul(v, 0x297a2d39); v ^= v >>> 15; return v >>> 0; };
const stream = seed => { let v = seed || 1; return () => { v ^= v << 13; v >>>= 0; v ^= v >>> 17; v ^= v << 5; v >>>= 0; return v / 4294967296; }; };
// Hazards and secrets are shared out over the rooms that can hold them, at the kit's measured rates
// (spikes are commoner here, since they are a way to win a fight).
const HAZ = (() => {
  const r = stream(mix(SEED, 7, 7)), able = world.rooms.filter(o => o.type === 'room' || o.type === 'transition').map(o => o.id);
  const share = p => { const a = able.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return new Set(a.slice(0, Math.round(a.length * p))); };
  const spikes = share(0.45), crumble = share(0.4), traps = share(0.2), secret = share(0.7);
  return id => ({ spikes: spikes.has(id) || crumble.has(id), crumble: crumble.has(id), traps: traps.has(id), secret: secret.has(id) });
})();
// Courtyards: rooms with no room built over them may stand open to the sky.
const SKY = (() => {
  const r = stream(mix(SEED, 9, 9)), at = new Set();
  for (const o of world.rooms) for (let x = o.x; x < o.x + o.w; x++) for (let y = o.y; y < o.y + o.h; y++) at.add(x + ',' + y);
  const open = world.rooms.filter(o => ['room', 'transition', 'start'].includes(o.type) && Array.from({ length: o.w }, (_, i) => o.x + i).every(x => !at.has(x + ',' + (o.y + o.h)))).filter(() => r() < 0.6).map(o => o.id);
  return id => open.includes(id);
})();
// Some long side branches end behind a seal that a relic breaks: this region's own relic or a
// later one, so there are things seen early and come back for.
// (Which rooms: build() finds the rooms that have such a branch, picks among them and builds those again.)
const gatePlan = new Map();
const GATE = (id, n) => (n === 0 && gatePlan.has(id) ? 'seal:' + gatePlan.get(id) : null);
// Each room has its own random stream, so one room can be rolled again without moving the rest.
// --rolls "6:1,12:2" picks the roll for those rooms; --prove finds the rolls by itself.
const rolls = {};
for (const part of String(args.rolls || '').split(',')) { const [id, n] = part.split(':').map(Number); if (part && !isNaN(id)) rolls[id] = n || 0; }
function makeRoom(wr) {
  // the first few rooms keep to the simple enemies
  const early = wr.biome === 0 && hops.get(wr.id) <= 2;
  const role = m => { const t = ROLE[m] || 'grunt'; return early && !['grunt', 'hopper', 'archer'].includes(t) ? 'grunt' : t; };
  const lockOf = d => (!d.lock ? null : d.lock.startsWith('ability:') ? 'seal:' + relicFor(d.lock) : d.lock === 'secret-facade' ? 'secret' : d.lock === 'bar' ? 'bar' : 'cracked');
  for (let tries = 0; ; tries++) {
    try {
      const kit = kitRoom(wr.id, rolls[wr.id] || 0);
      if (!kit) throw new Error('the kit could not join the doors');
      const room = buildRoom({ ...wr, doors: wr.doors.map(d => ({ ...d, lock: lockOf(d) })) }, kit, stream(mix(SEED, wr.id + 1000, rolls[wr.id] || 0)), { role, mobMix, packSizes, flags: HAZ, sky: SKY, gate: GATE });
      if (wr.grants) room.grants = RELICS[['double-jump', 'air-dash', 'grapple-whip', 'ground-pound', 'light-halo'].indexOf(wr.grants)];
      for (const d of room.doors) if (wr.doors.find(o => o.to === d.to).handle) d.handle = true;
      return room;
    } catch (e) {
      if (tries > 60) throw e;
      rolls[wr.id] = (rolls[wr.id] || 0) + 1;         // the layout did not fit: roll that room again
    }
  }
}

function build() {
  rs = (SEED * 2654435761) >>> 0 || 1;
  gatePlan.clear();
  let rooms = world.rooms.map(makeRoom);
  // seals: up to three stashes in each region, on this region's relic and the later ones in turn
  for (let b = 0; b < REGIONS; b++) {
    const able = rooms.filter(r => r.region === b && r.sideEnds);
    for (let i = able.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [able[i], able[j]] = [able[j], able[i]]; }
    able.slice(0, b === REGIONS - 1 ? Math.min(2, Math.ceil(able.length / 2)) : 3).forEach((r, i) => gatePlan.set(r.id, RELICS[b + (i % (REGIONS - b))]));
  }
  rooms = rooms.map(r => (gatePlan.has(r.id) ? makeRoom(world.rooms[r.id]) : r));
  console.log(`rooms with a side branch: ${rooms.filter(r => r.sideEnds).map(r => r.id + ':' + r.sideEnds).join(' ')}`);
  console.log(`side branches with a stash: ${rooms.map(r => (r.stashes || []).length ? `${r.id}:${r.stashes.length}${r.gates ? 'g' : ''}` : '').filter(Boolean).join(' ')}`);
  // Guarded vaults stand where the kit puts arena gates (0.18 a room): no gates and no waves here,
  // just a heavier garrison, and a choice of three charms once the room is cleared.
  // What the stashes hold. Behind a seal: a charm (a few in the whole tower), otherwise a chest.
  // An open stash at the end of a long branch is where a vault keeps its altar.
  let gifts = 0;
  for (const r of rooms) {
    const gated = (r.stashes || []).filter(o => o.gate !== undefined);
    if (gated.length && gifts < 5 && r.type !== 'vault') { const o = gated[Math.floor(rnd() * gated.length)]; r.altar = [o.x, o.y]; r.gift = 1; o.used = true; gifts++; }
  }
  const plain = rooms.filter(r => r.type === 'room' && r.mobs.length && !r.gift && r.doors.every(d => !d.lock || d.lock === 'bar'));
  const openStash = r => (r.stashes || []).find(o => o.gate === undefined);
  for (let b = 0; b < REGIONS; b++) {
    const mine = plain.filter(r => r.region === b && hops.get(r.id) > 1);
    const want = Math.max(1, Math.round(rooms.filter(r => r.region === b).length * 0.18));
    // a plain room at the end of the line is always one, so no walk ends at nothing
    const leaf = r => r.doors.length === 1;
    for (let i = 0; (i < want || mine.some(leaf)) && mine.length; i++) {
      const leaves = mine.filter(leaf), best = leaves.length ? leaves : mine.filter(openStash), from = best.length ? best : mine;
      const r = from[Math.floor(rnd() * from.length)];
      mine.splice(mine.indexOf(r), 1);
      r.type = 'vault';
      const st = openStash(r);
      const near = st ? r.mobs.slice().sort((p, q) => Math.abs(p.x - st.x) + 2 * Math.abs(p.y - st.y) - Math.abs(q.x - st.x) - 2 * Math.abs(q.y - st.y))[0] : null;
      const m = near || r.mobs[Math.floor(rnd() * r.mobs.length)];
      if (st) { r.altar = [st.x, st.y]; st.used = true; } else r.altar = [m.x, m.y];
      m.types = b === 0 ? ['charger', 'grunt', 'archer'] : ['brute', 'charger', 'archer'];
      m.ambush = false;
      for (const o of r.mobs) if (o !== m && o.types.length < 2) o.types.push(ROLE[weighted(mobMix)] || 'grunt');
    }
  }

  for (const r of rooms) {
    const chests = (r.stashes || []).filter(o => !o.used).map(o => [o.x, o.y]);
    if (chests.length) r.chests = chests;
    delete r.stashes; delete r.sideEnds;
    for (const m of r.mobs) delete m.guard;
  }

  // ---- checks --------------------------------------------------------------------
  for (const r of rooms) for (const d of r.doors) {
    const back = rooms[d.to].doors.find(o => o.to === r.id);
    const OPP = { L: 'R', R: 'L', U: 'D', D: 'U' };
    if (!back || back.side !== OPP[d.side]) { console.error(`door ${r.id}->${d.to} has no matching door`); process.exit(1); }
    if ((back.lock || null) !== (d.lock || null)) { console.error(`door ${r.id}->${d.to} lock mismatch`); process.exit(1); }
  }
  // the climb can be finished: sweep from the start with barred doors opening only from their
  // handle side and seals only for a relic in hand, taking each boss's relic as it is reached
  {
    const seen = new Set([0]), have = new Set(), open = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const id of [...seen]) {
        const r = rooms[id];
        if (r.grants && !have.has(r.grants)) { have.add(r.grants); grew = true; }
        for (const d of r.doors) {
          const key = Math.min(id, d.to) + '-' + Math.max(id, d.to);
          if (d.lock === 'bar' && d.handle && !open.has(key)) { open.add(key); grew = true; }
          if ((d.lock === 'bar' && !open.has(key)) || ((d.lock || '').startsWith('seal:') && !have.has(d.lock.slice(5)))) continue;
          if (!seen.has(d.to)) { seen.add(d.to); grew = true; }
        }
      }
    }
    if (seen.size !== rooms.length) { console.error(`rooms out of reach: ${rooms.filter(r => !seen.has(r.id)).map(r => r.id).join(', ')}`); process.exit(1); }
    for (const r of rooms.filter(o => o.type === 'boss')) {
      const before = rooms[r.doors[0].to];
      if (!before.doors.some(d => rooms[d.to].type === 'save')) { console.error(`no shrine before the boss in room ${r.id}; try another --seed`); process.exit(1); }
    }
  }

  const count = t => rooms.filter(r => r.type === t).length;
  console.log(`\n${rooms.length} rooms: ${count('room')} plain, ${count('vault')} vault, ${count('save')} shrine, ${count('boss')} boss, ${count('reward')} reward, ${count('fast-travel')} waystone, ${count('transition')} transition`);
  console.log(`mobs placed: ${rooms.reduce((s, r) => s + r.mobs.reduce((a, m) => a + m.types.length, 0), 0)}`);
  const gates = rooms.flatMap(r => (r.gates || []).map(o => o.lock.slice(5)));
  console.log(`shortcuts: ${rooms.reduce((n, r) => n + r.doors.filter(d => d.handle).length, 0)}, sealed stashes: ${RELICS.slice(0, REGIONS).map(k => `${gates.filter(o => o === k).length} ${k}`).join(', ')}, charms behind seals: ${gifts}, chests: ${rooms.reduce((n, r) => n + (r.chests || []).length, 0)}`);

  // a fingerprint of the rooms: a save made in a differently built tower is not carried over
  let print = 2166136261;
  for (const ch of JSON.stringify(rooms)) print = Math.imul(print ^ ch.charCodeAt(0), 16777619) >>> 0;
  const data = { seed: SEED, build: print.toString(16), tile: 64, regions: REGIONS, relics: RELICS.slice(0, REGIONS), progression: world.progression, rooms };
  const body = JSON.stringify(data).replace(/\{"id":/g, '\n{"id":');
  const rolled = Object.entries(rolls).filter(e => e[1]).map(e => e.join(':')).join(',');
  fs.writeFileSync(OUT, `'use strict';\n// Generated by tools/build-world.js (seed ${SEED}${rolled ? ', rolls ' + rolled : ''}). Do not edit by hand; rebuild instead.\nconst WORLD = ${body};\n`);
  console.log('wrote', path.relative(process.cwd(), OUT), `(${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
  return rooms;
}

let rooms = build();
if (args.prove) {
  // Run the proof, roll the rooms that fail again, and repeat. Only the rolled rooms are checked
  // again until they pass; then the whole tower is checked once more, since a new roll can move
  // a seal or a vault to another room.
  let only = null;
  for (let round = 1; ; round++) {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'check-world.js'), ...(only || []).map(String)], { encoding: 'utf8', env: process.env });
    const bad = [...new Set([...r.stdout.matchAll(/^room (\d+) .*\n(?=   (?:from|CAN))/gm)].map(m => +m[1]))];
    if (r.status === 0 && !only) { console.log('proof: every door reachable from every door'); break; }
    if (r.status === 0) { only = null; continue; }
    if (!bad.length) { console.error(r.stdout.slice(-2000), r.stderr); process.exit(1); }
    if (round > 40) { console.error('still failing after 40 rounds'); process.exit(1); }
    console.log(`proof round ${round}: rolling rooms ${bad.join(', ')} again`);
    for (const id of bad) rolls[id] = (rolls[id] || 0) + 1;
    rooms = build();
    only = bad;
  }
}
const used = Object.entries(rolls).filter(e => e[1]).map(e => e.join(':')).join(',');
if (used) console.log(`rolls: --rolls ${used}`);
fs.rmSync(tmp, { recursive: true, force: true });
