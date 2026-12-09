#!/usr/bin/env node
'use strict';
// Builds src/world-data.js.
//
//   node tools/build-world.js --kit <path to the kit's skill folder> [--seed 7] [--rooms 11] [--regions 2]
//
// The gothic-action-metroidvania-kit's world.js lays out the room graph (regions, door-matched
// rooms on a 24x13 chunk grid, loops, save / boss / fast-travel rooms, ability locks and reward
// pockets). tools/rooms.js then cuts every room out of solid stone following the kit's level
// notes. The kit's script is copied to a temp folder and retuned a little for this game:
//   * region 1 runs along the ground with rooms up to two chunks tall, later regions climb,
//   * rooms are capped at 8 chunks, and boss rooms are 3x1 halls.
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
    console.log(`seed ${seed}: ${R.length} rooms, ${w.edges.length - R.length + 1} loops, climb ${(mean(REGIONS - 1) - mean(0)).toFixed(1)}, shrines ${Array.from({ length: REGIONS }, (_, b) => of(b).filter(r => r.type === 'save').length).join('/')}, pockets ${R.filter(r => r.type === 'reward').length}, bosses ${R.filter(r => r.type === 'boss').length}, sizes ${[...new Set(R.map(r => r.w + 'x' + r.h))].length}, chunks ${R.reduce((s, r) => s + r.w * r.h, 0)}`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}
const worldFile = path.join(tmp, 'world.json');
const report = run('world.js', ['--biomes', REGIONS, '--rooms', ROOMS, '--seed', SEED, '--out', worldFile, '--ascii', 1]);
console.log(report.split('\n').filter(l => !l.startsWith('wrote')).join('\n'));
const world = JSON.parse(fs.readFileSync(worldFile, 'utf8'));
if (/unreachable rooms\s+got [1-9]/.test(report)) { console.error('World has unreachable rooms; try another --seed'); process.exit(1); }

// seeded RNG for the choices this tool makes itself
let rs = 1;
const rnd = () => { rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0; return rs / 4294967296; };
const rint = (a, b) => Math.floor(a + (b - a + 1) * rnd());
const weighted = entries => { let x = rnd() * entries.reduce((s, e) => s + e[1], 0); for (const e of entries) { x -= e[1]; if (x <= 0) return e[0]; } return entries[entries.length - 1][0]; };

// The kit's enemy roles mapped to this game's capsules.
const ROLE = { shambler: 'grunt', archer: 'archer', charger: 'charger', swooper: 'swooper', leaper: 'hopper', 'lantern-caster': 'archer', brute: 'brute', reviver: 'grunt' };
const mobMix = Object.entries(prof.roomContent.mobMix);
const RELICS = ['skystep', 'stormcall', 'relic3', 'relic4', 'relic5'];          // one per region boss, in the kit's ability order
const relicFor = lock => RELICS[['double-jump', 'air-dash', 'grapple-whip', 'ground-pound', 'light-halo'].indexOf(lock.slice(8))];

// ---- rooms ---------------------------------------------------------------------
const { buildRoom } = require('./rooms.js');
const hops = new Map([[0, 0]]);
for (const q = [0]; q.length;) { const u = q.shift(); for (const d of world.rooms[u].doors) if (!hops.has(d.to)) { hops.set(d.to, hops.get(u) + 1); q.push(d.to); } }
const mix = (a, b, c) => { let v = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ 0x9e3779b9; v ^= v >>> 15; v = Math.imul(v, 0x2c1b3c6d); v ^= v >>> 12; v = Math.imul(v, 0x297a2d39); v ^= v >>> 15; return v >>> 0; };
const stream = seed => { let v = seed || 1; return () => { v ^= v << 13; v >>>= 0; v ^= v >>> 17; v ^= v << 5; v >>>= 0; return v / 4294967296; }; };
// Both rooms on a side door agree on how high its floor stands (a local row of the chunk).
const doorLevel = (a, b) => {
  if (world.rooms[a].type === 'boss' || world.rooms[b].type === 'boss') return 11;
  return [11, 11, 11, 10, 10, 9, 9, 8][mix(SEED, Math.min(a, b), Math.max(a, b)) % 8];
};
// Hazards and secrets are shared out over the rooms that can hold them, at the kit's measured rates
// (spikes are commoner here, since they are a way to win a fight).
const HAZ = (() => {
  const r = stream(mix(SEED, 7, 7)), able = world.rooms.filter(o => o.type === 'room' || o.type === 'transition').map(o => o.id);
  const share = p => { const a = able.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return new Set(a.slice(0, Math.round(a.length * p))); };
  const spikes = share(0.45), crumble = share(0.25), traps = share(0.18), secret = share(0.7);
  return id => ({ spikes: spikes.has(id) || crumble.has(id), crumble: crumble.has(id), traps: traps.has(id), secret: secret.has(id) });
})();
// Courtyards: rooms with no room built over them may stand open to the sky.
const SKY = (() => {
  const r = stream(mix(SEED, 9, 9)), at = new Set();
  for (const o of world.rooms) for (let x = o.x; x < o.x + o.w; x++) for (let y = o.y; y < o.y + o.h; y++) at.add(x + ',' + y);
  const open = world.rooms.filter(o => ['room', 'transition', 'start'].includes(o.type) && Array.from({ length: o.w }, (_, i) => o.x + i).every(x => !at.has(x + ',' + (o.y + o.h)))).filter(() => r() < 0.6).map(o => o.id);
  return id => open.includes(id);
})();
// Each room has its own random stream, so one room can be rolled again without moving the rest.
// --rolls "6:1,12:2" picks the roll for those rooms; --prove finds the rolls by itself.
const rolls = {};
for (const part of String(args.rolls || '').split(',')) { const [id, n] = part.split(':').map(Number); if (part && !isNaN(id)) rolls[id] = n || 0; }
function makeRoom(wr) {
  // the first few rooms keep to the simple enemies
  const early = wr.biome === 0 && hops.get(wr.id) <= 2;
  const role = m => { const t = ROLE[m] || 'grunt'; return early && !['grunt', 'hopper', 'archer'].includes(t) ? 'grunt' : t; };
  const lockOf = d => (!d.lock ? null : d.lock.startsWith('ability:') ? 'seal:' + relicFor(d.lock) : d.lock === 'secret-facade' ? 'secret' : 'cracked');
  for (let tries = 0; ; tries++) {
    try {
      const room = buildRoom({ ...wr, doors: wr.doors.map(d => ({ ...d, lock: lockOf(d) })) }, stream(mix(SEED, wr.id + 1000, rolls[wr.id] || 0)), { role, mobMix, doorLevel, flags: HAZ, sky: SKY });
      if (wr.grants) room.grants = RELICS[['double-jump', 'air-dash', 'grapple-whip', 'ground-pound', 'light-halo'].indexOf(wr.grants)];
      return room;
    } catch (e) {
      if (tries > 60) throw e;
      rolls[wr.id] = (rolls[wr.id] || 0) + 1;         // the layout did not fit: roll that room again
    }
  }
}

function build() {
  rs = (SEED * 2654435761) >>> 0 || 1;
  const rooms = world.rooms.map(makeRoom);
  // Guarded vaults stand where the kit puts arena gates (0.18 a room): no gates and no waves here,
  // just a heavier garrison, and a choice of three charms once the room is cleared.
  const plain = rooms.filter(r => r.type === 'room' && r.mobs.length && r.doors.every(d => !d.lock));
  for (let b = 0; b < REGIONS; b++) {
    const mine = plain.filter(r => r.region === b && hops.get(r.id) > 1);
    const want = Math.max(1, Math.round(rooms.filter(r => r.region === b).length * 0.18));
    for (let i = 0; i < want && mine.length; i++) {
      const r = mine.splice(Math.floor(rnd() * mine.length), 1)[0];
      r.type = 'vault';
      const m = r.mobs[Math.floor(rnd() * r.mobs.length)];
      r.altar = [m.x, m.y];
      m.types = b === 0 ? ['charger', 'grunt', 'archer'] : ['brute', 'charger', 'archer'];
      m.ambush = false;
      for (const o of r.mobs) if (o !== m && o.types.length < 2) o.types.push(ROLE[weighted(mobMix)] || 'grunt');
    }
  }

  // ---- checks --------------------------------------------------------------------
  for (const r of rooms) for (const d of r.doors) {
    const back = rooms[d.to].doors.find(o => o.to === r.id);
    const OPP = { L: 'R', R: 'L', U: 'D', D: 'U' };
    if (!back || back.side !== OPP[d.side]) { console.error(`door ${r.id}->${d.to} has no matching door`); process.exit(1); }
    if ((back.lock || null) !== (d.lock || null)) { console.error(`door ${r.id}->${d.to} lock mismatch`); process.exit(1); }
  }

  const count = t => rooms.filter(r => r.type === t).length;
  console.log(`\n${rooms.length} rooms: ${count('room')} plain, ${count('vault')} vault, ${count('save')} shrine, ${count('boss')} boss, ${count('reward')} reward, ${count('fast-travel')} waystone, ${count('transition')} transition`);
  console.log(`mobs placed: ${rooms.reduce((s, r) => s + r.mobs.reduce((a, m) => a + m.types.length, 0), 0)}`);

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
  // run the proof, roll the rooms that fail again, and repeat
  for (let round = 0; round < 12; round++) {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'check-world.js')], { encoding: 'utf8', env: process.env });
    const bad = [...new Set([...r.stdout.matchAll(/^room (\d+) .*\n(?=   (?:from|CAN))/gm)].map(m => +m[1]))];
    if (r.status === 0) { console.log('proof: every door reachable from every door'); break; }
    if (!bad.length) { console.error(r.stdout.slice(-2000), r.stderr); process.exit(1); }
    console.log(`proof round ${round + 1}: rolling rooms ${bad.join(', ')} again`);
    for (const id of bad) rolls[id] = (rolls[id] || 0) + 1;
    rooms = build();
    if (round === 11) { console.error('still failing after 12 rounds'); process.exit(1); }
  }
}
const used = Object.entries(rolls).filter(e => e[1]).map(e => e.join(':')).join(',');
if (used) console.log(`rolls: --rolls ${used}`);
fs.rmSync(tmp, { recursive: true, force: true });
