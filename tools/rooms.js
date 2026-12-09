'use strict';
// Room dresser for the tower.
//
// The stone of every room is carved by the kit's room builder (build-world.js runs it): a thin
// shell round the room's chunks, flat floors, blocks standing on the floor or hanging from the
// ceiling, shelves, dips, slabs with holes between stacked chunks, ramps on one-tile steps,
// one-way ladders, spikes in some dips, and corner chunks left out for L-shaped rooms. Its own
// movement check has already joined the doors. This file takes that room as it is and adds
// what this game puts in a room:
//
//   - doors where the kit opened them (side doors 4 tall, ceiling and floor doors 4 wide);
//   - the chunks a walk between the doors passes through are the route. Every group of chunks
//     off the route is a side branch, and it must be worth the walk: a stash stands at its far
//     end (a chest, or a vault's altar) with a pack on the way;
//   - a sealed pocket for the rooms the world plan picks: a doorway filled by a relic seal with
//     a charm or a chest behind it. The pocket is cut into solid rock beside a floor where the
//     room has rock thick enough, and is a small crypt built on a flat floor where it has not;
//   - a hidden pocket behind a false wall, made the same way, in the plain rooms that have a
//     place for one;
//   - more spikes on the route in some rooms (they are a way to win a fight here), timed spikes,
//     and crumbling platforms over spikes or beside a ledge. Nothing the kit built is taken
//     away for these, so no route depends on them;
//   - a room with nothing built over it may be a courtyard: stretches of its roof are open sky;
//   - packs from the kit's spawner roll, moved to flat ground away from the doors, and more
//     rolled the same way up to about four packs for every five chunks;
//   - the shrine, waystone, altar, boss and start spots, candles, urns and hanging lamps.
//
// tools/check-world.js proves each room with the game's own physics; build-world.js re-rolls
// the ones that fail.
//
// Rows are top-down strings: '#' solid, '.' air, '=' one-way, '^' spikes, '/' '\' half steps,
// 'c' crumbling platform, 't' timed spikes.

const CW = 24, CH = 13;

function buildRoom(wr, kit, rnd, opt) {
  const w = wr.w, h = wr.h, TW = w * CW, TH = h * CH;
  if (!kit.rowsTopDown || kit.rowsTopDown.length !== TH || kit.rowsTopDown[0].length !== TW) throw new Error('the carved room has the wrong size');
  const KEEP = new Set(['.', '=', '/', '\\', '^']);
  const g = kit.rowsTopDown.map(r => [...r].map(c => (KEEP.has(c) ? c : c === 'o' ? '.' : '#')));
  const pick = a => a[Math.floor(rnd() * a.length)], chance = p => rnd() < p, rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const weighted = es => { let x = rnd() * es.reduce((s, e) => s + e[1], 0); for (const e of es) { x -= e[1]; if (x <= 0) return e[0]; } return es[es.length - 1][0]; };
  const inb = (x, y) => x >= 0 && y >= 0 && x < TW && y < TH;
  const get = (x, y) => (inb(x, y) ? g[y][x] : '#');
  const set = (x, y, c) => { if (inb(x, y)) g[y][x] = c; };
  const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c); };
  const all = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (get(x, y) !== c) return false; return true; };
  const air = (x0, y0, x1, y1) => all(x0, y0, x1, y1, '.');
  const type = wr.type, boss = type === 'boss';
  const calm = ['save', 'fast-travel', 'boss', 'reward'].includes(type), gentle = calm || type === 'start';
  // which rooms get more spikes, crumbling platforms, timed spikes and a hidden pocket is shared out over the whole world
  const flags = gentle ? {} : opt.flags(wr.id);

  // chunks count upward from the room's bottom left, rows count downward from its top
  const off = new Set((wr.off || []).map(c => c.join(',')));
  const enabled = (cx, cy) => cx >= 0 && cy >= 0 && cx < w && cy < h && !off.has(cx + ',' + cy);
  const ck = c => c[0] + ',' + c[1];
  const chunkAt = (x, row) => [Math.floor(x / CW), h - 1 - Math.floor(row / CH)];

  // ---- doors -----------------------------------------------------------------------
  const kd = kit.entities.filter(e => e.kind === 'door');
  if (kd.length !== wr.doors.length) throw new Error('a door was left out');
  const doors = wr.doors.map((d, i) => {
    const e = kd[i], side = d.side, o = { side, to: d.to, lock: d.lock || null };
    if (e.side !== side) throw new Error('doors out of order');
    if (side === 'L' || side === 'R') {
      const L = side === 'L';
      if (e.x !== (L ? 1 : TW - 2)) throw new Error('a side door is not on the edge of the room');
      o.tx = L ? 0 : TW - 1; o.ty = TH - 4 - e.y;
      if (o.ty < 1 || o.ty + 4 > TH - 1) throw new Error('a side door is out of range');
      fill(L ? 0 : TW - 3, o.ty, L ? 2 : TW - 1, o.ty + 3, '.');
      if (!all(L ? 0 : TW - 2, o.ty + 4, L ? 1 : TW - 1, o.ty + 4, '#')) throw new Error('no floor at a side door');
    } else {
      o.tx = e.x - 1; o.ty = side === 'U' ? 0 : TH - 1;
      if (o.tx < 2 || o.tx + 3 > TW - 3) throw new Error('a ceiling or floor door is out of range');
      if (side === 'U') { for (let x = o.tx; x < o.tx + 4; x++) for (let y = 0; y < 9 && get(x, y) === '#'; y++) set(x, y, '.'); }
      else {
        // the hole runs clean through the floor, up to the higher of its two lips
        const lip = x => { let y = TH - 1; while (y > 0 && get(x, y - 1) === '#') y--; return y; };
        const top = Math.max(TH - 9, Math.min(lip(o.tx - 1), lip(o.tx + 4)));
        for (let x = o.tx; x < o.tx + 4; x++) for (let y = top; y < TH; y++) if (get(x, y) === '#') set(x, y, '.');
      }
    }
    o.cx = d.chunk[0]; o.cy = d.chunk[1];
    return o;
  });
  const doorCell = (x, y) => doors.some(d => (d.side === 'L' || d.side === 'R' ? x === d.tx && y >= d.ty && y < d.ty + 4 : y === d.ty && x >= d.tx && x < d.tx + 4));
  // the shell is whole everywhere else
  for (let y = 0; y < TH; y++) for (const x of [0, TW - 1]) if (!doorCell(x, y)) set(x, y, '#');
  for (let x = 0; x < TW; x++) for (const y of [0, TH - 1]) if (!doorCell(x, y)) set(x, y, '#');
  if (gentle) for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) if (g[y][x] === '^') g[y][x] = '.';

  // ---- where you can stand ------------------------------------------------------------
  // The kit's movement check hands over the cells it reached from the doors (x, rows counted upward).
  const reach = new Set(kit.reach || []);
  const open = (x, y) => get(x, y) === '.';
  const stand = [];                      // [x, floor row, tile, clearance] with at least three clear tiles above
  for (let y = 3; y < TH; y++) for (let x = 1; x < TW - 1; x++) {
    const t = g[y][x];
    if ((t === '#' || t === '=') && open(x, y - 1) && open(x, y - 2) && open(x, y - 3) && reach.has(x + ',' + (TH - y))) { let c = 3; while (c < 12 && open(x, y - c - 1)) c++; stand.push([x, y, t, c]); }
  }
  const solidRun = s => { let n = 1; for (const dx of [-1, 1]) for (let i = 1; i < 6; i++) { if (get(s[0] + dx * i, s[1]) === '#' && open(s[0] + dx * i, s[1] - 1)) n++; else break; } return n; };
  const doorDist = s => {
    let best = 99;
    for (const d of doors) {
      const dx = d.side === 'L' ? s[0] : d.side === 'R' ? TW - 1 - s[0] : Math.abs(s[0] - (d.tx + 1.5));
      const dy = d.side === 'L' || d.side === 'R' ? Math.abs(s[1] - (d.ty + 4)) : d.side === 'U' ? s[1] : TH - 1 - s[1];
      best = Math.min(best, dx + (dy > 5 ? dy : 0));
    }
    return best;
  };
  const still = s => get(s[0], s[1]) === '#' && air(s[0], s[1] - 3, s[0], s[1] - 1);      // not built over or spiked since
  const ground = () => stand.filter(s => s[2] === '#' && still(s) && solidRun(s) >= 3);
  // what already stands somewhere: fixtures, stashes and hazards keep clear of each other
  const taken = [];
  const clearOf = (x, y, r) => !taken.some(t => Math.abs(t[0] - x) < r + t[2] && Math.abs(t[1] - y) < 4);
  const take = (x, y, r) => taken.push([x, y, r]);

  // ---- the route through the room, and the branches off it ------------------------------
  const nbrs = c => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [c[0] + a, c[1] + b]).filter(n => enabled(n[0], n[1]));
  const spread = from => { const dist = new Map(from.map(c => [ck(c), 0])); for (const q = from.slice(); q.length;) { const c = q.shift(); for (const n of nbrs(c)) if (!dist.has(ck(n))) { dist.set(ck(n), dist.get(ck(c)) + 1); q.push(n); } } return dist; };
  const route = new Map();
  doors.forEach((a, i) => {
    route.set(ck([a.cx, a.cy]), [a.cx, a.cy]);
    const dist = spread([[a.cx, a.cy]]);
    for (const b of doors.slice(i + 1)) for (let c = [b.cx, b.cy]; dist.get(ck(c)) > 0;) { route.set(ck(c), c); c = nbrs(c).find(n => dist.get(ck(n)) === dist.get(ck(c)) - 1); }
  });
  const fromRoute = spread([...route.values()]);
  const onRoute = (x, row) => route.has(ck(chunkAt(x, row)));
  const branches = [];                   // each: the chunks of one group off the route
  if (!gentle) {
    const seen = new Set();
    for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
      if (!enabled(cx, cy) || route.has(cx + ',' + cy) || seen.has(cx + ',' + cy)) continue;
      const group = [];
      for (const q = [[cx, cy]]; q.length;) { const c = q.pop(); if (seen.has(ck(c)) || route.has(ck(c))) continue; seen.add(ck(c)); group.push(c); q.push(...nbrs(c)); }
      branches.push(group);
    }
  }
  const inChunk = (s, c) => { const k = chunkAt(s[0], s[1] - 1); return k[0] === c[0] && k[1] === c[1]; };

  const room = { id: wr.id, region: wr.biome, type, x: wr.x, y: wr.y, w, h, rows: null, doors: doors.map(d => ({ side: d.side, to: d.to, lock: d.lock, tx: d.tx, ty: d.ty })), mobs: [], props: [], lamps: [], secrets: [] };
  if (off.size) room.off = wr.off;

  // ---- alcoves and crypts ------------------------------------------------------------------
  // A pocket three wide and three tall (the size of the kit's own secret pockets), entered through
  // a doorway that a seal or a false wall fills. Three kinds, best first:
  //   0. an alcove: a reached floor ends at a wall with five tiles of rock behind it (a thick side
  //      wall, a chunk that was left out, a big block), and the pocket is cut out of the solid;
  //   1. a crypt against a wall: a flat floor runs into a wall with open air over it, and a roof
  //      four tiles up closes off its last three tiles;
  //   2. a crypt standing free on a flat floor: the same with a back wall of its own.
  // A crypt is a block five wide and four tall with three tiles of air kept over it, which is a
  // block the kit itself stands on floors, so it can be climbed over like any other.
  const alcoves = () => {
    const out = [];
    for (const s of ground()) for (const dir of [-1, 1]) {
      const [x, f] = s, wx = x + dir, far = wx + dir * 4, lo = Math.min(wx, far), hi = Math.max(wx, far), mid = wx + dir * 2;
      if (far < 1 || far >= TW - 1 || f - 4 < 0) continue;
      if (get(x - dir, f) !== '#' || !air(Math.min(x, x - dir), f - 3, Math.max(x, x - dir), f - 1) || doorDist(s) < 6) continue;
      const at = { x, f, dir, wx, deep: fromRoute.get(ck(chunkAt(x, f - 1))) || 0, away: doorDist(s) };
      if (all(lo, f - 4, hi, f, '#')) { out.push({ ...at, kind: 0 }); continue; }
      const inner = [Math.min(wx, far - dir), Math.max(wx, far - dir)];             // the face and the three tiles inside
      if (f - 7 < 1 || !all(lo, f, hi, f, '#') || !air(Math.min(x - dir, inner[0]), f - 7, Math.max(x - dir, inner[1]), f - 1) || doorDist([mid, f]) < 8 || !clearOf(mid, f, 3)) continue;
      if (all(far, f - 4, far, f - 1, '#')) out.push({ ...at, kind: 1 });
      else if (air(far, f - 7, far, f - 1) && get(far + dir, f) === '#' && air(far + dir, f - 7, far + dir, f - 1) && far + dir > 1 && far + dir < TW - 2) out.push({ ...at, kind: 2 });
    }
    const best = Math.min(...out.map(a => a.kind));
    return out.filter(a => a.kind === best);
  };
  const cut = a => {
    const lo = Math.min(a.wx, a.wx + a.dir * 3), hi = Math.max(a.wx, a.wx + a.dir * 3), far = a.wx + a.dir * 4;
    fill(lo, a.f - 3, hi, a.f - 1, '.');
    if (a.kind) fill(lo, a.f - 4, hi, a.f - 4, '#');
    if (a.kind === 2) fill(far, a.f - 4, far, a.f - 1, '#');
    take(a.x, a.f, 3); take(a.wx + a.dir * 2, a.f, 4);
    return [0, 1, 2].map(i => [a.wx, a.f - 3 + i]);
  };
  // the world plan asks whether this room can hold a sealed alcove, and then for some rooms to hold one
  let sideEnds = 0;
  if (!gentle) {
    const spots = alcoves();
    const gate = spots.length && opt.gate ? opt.gate(wr.id, sideEnds++) : null;
    if (gate) {
      // the deepest spot off the route, else the one farthest from a door
      const a = spots.sort((p, q) => q.deep - p.deep || q.away - p.away)[0];
      (room.gates = room.gates || []).push({ cells: cut(a), lock: gate });
      (room.stashes = room.stashes || []).push({ x: a.wx + a.dir * 2, y: a.f, gate: room.gates.length - 1 });
    }
  }
  if (flags.secret) {
    const spots = alcoves();
    if (spots.length) {
      const a = pick(spots);
      room.secrets.push({ cells: cut(a), cache: [a.wx + a.dir * 2, a.f] });
      room.props.push({ x: a.wx + a.dir * 3, y: a.f, kind: 'urn' });
    }
  }

  // ---- courtyards ----------------------------------------------------------------------
  // Stretches of the roof are left off: the sky is a way out for anything launched hard enough.
  let sky = false;
  if (!calm && opt.sky(wr.id) && !doors.some(d => d.side === 'U')) {
    for (let cx = 0; cx < w; cx++) {
      if (!enabled(cx, h - 1) || !chance(0.75)) continue;
      const len = rint(8, 16), a = cx * CW + rint(4, CW - 4 - len);
      for (let x = a; x < a + len; x++) {
        let n = 0; while (n < 7 && get(x, n) === '#') n++;
        if (n > 0 && n < 7 && open(x, n) && open(x, n + 1) && open(x, n + 2)) { fill(x, 0, x, n - 1, '.'); sky = true; }
      }
    }
  }

  // ---- fixtures -------------------------------------------------------------------------
  // the widest flat reached floor near a point of the room, as fractions of its width
  const spot = fx => {
    for (const wide of [9, 7, 5, 3]) {
      const ok = ground().filter(s => solidRun(s) >= wide && s[3] >= 4 && doorDist(s) >= 4 && clearOf(s[0], s[1], 4));
      if (ok.length) return ok.sort((p, q) => Math.abs(p[0] - TW * fx) - Math.abs(q[0] - TW * fx) || q[1] - p[1])[0].slice(0, 2);
    }
    throw new Error('no floor for what the room holds');
  };
  const put = (key, fx) => { const s = spot(fx); room[key] = s; take(s[0], s[1], 3); };
  if (type === 'save') put('shrine', 0.5);
  if (type === 'fast-travel') put('waystone', 0.5);
  if (type === 'reward') put('altar', 0.5);
  if (boss) { put('boss', 0.68); put('altar', 0.5); }
  if (type === 'start') put('spawn', doors.some(d => d.side === 'L') && !doors.some(d => d.side === 'R') ? 0.8 : 0.2);

  // ---- a stash at the far end of every branch ---------------------------------------------
  for (const group of branches) {
    const far = Math.max(...group.map(c => fromRoute.get(ck(c))));
    const ends = group.filter(c => fromRoute.get(ck(c)) === far);
    let best = null;
    for (const c of ends) {
      const way = nbrs(c).find(n => fromRoute.get(ck(n)) === far - 1), wx = way[0] * CW + CW / 2, wy = (h - 1 - way[1]) * CH + CH / 2;
      for (const s of ground()) {
        if (!inChunk(s, c) || doorDist(s) < 6 || !clearOf(s[0], s[1], 3)) continue;
        const d = Math.abs(s[0] - wx) + Math.abs(s[1] - wy) + (solidRun(s) >= 5 ? 3 : 0);
        if (!best || d > best.d) best = { d, s };
      }
    }
    if (!best) continue;
    const st = { x: best.s[0], y: best.s[1], group };
    (room.stashes = room.stashes || []).push(st);
    take(st.x, st.y, 3);
  }

  // ---- packs -----------------------------------------------------------------------------
  // The kit rolls the spawners (how many, how big, what stands in them, which lie in wait);
  // each is moved to the nearest flat reached ground away from the doors.
  const packSpot = (near, far) => ground().filter(s => solidRun(s) >= 4 && doorDist(s) >= far && clearOf(s[0], s[1], 2) && !room.mobs.some(m => Math.abs(m.x - s[0]) < 6 && Math.abs(m.y - s[1]) < 4)
    && !(room.spawn && Math.abs(s[0] - room.spawn[0]) < 14 && Math.abs(s[1] - room.spawn[1]) < 6))
    .sort((p, q) => Math.abs(p[0] - near[0]) + 2 * Math.abs(p[1] - near[1]) - Math.abs(q[0] - near[0]) - 2 * Math.abs(q[1] - near[1]))[0];
  const pack = (s, types, ambush, guard) => {
    let brutes = 0;
    const size = Math.max(1, Math.min(types.length, solidRun(s) >> 1));
    const m = { x: s[0], y: s[1], types: types.slice(0, size).map(t => (t === 'brute' && brutes++ ? 'grunt' : t)), ambush };
    if (guard) m.guard = true;
    room.mobs.push(m);
    take(s[0], s[1], 1);
  };
  if (!calm) {
    const rolled = kit.entities.filter(e => e.kind === 'spawner');
    for (const sp of type === 'start' ? rolled.slice(0, 1) : rolled) {
      const s = packSpot([sp.x, TH - sp.y], 7) || packSpot([sp.x, TH - sp.y], 5);
      if (!s) continue;
      if (type === 'start') pack(s, ['grunt'], false);
      else pack(s, sp.mobs.map(opt.role), sp.initial === 0 && chance(0.75));
    }
    // This is a fighting game first: a room holds about four packs to every five chunks, so
    // more are rolled the same way where the kit's roll came up short. No room stands empty.
    const chunks = w * h - off.size;
    for (let n = type === 'start' ? 1 : Math.max(1, Math.round(chunks * 0.8 + rnd() - 0.5)), tries = 0; room.mobs.length < n && tries < 12; tries++) {
      const near = [rint(2, TW - 3), rint(3, TH - 1)];
      const s = packSpot(near, 7) || (room.mobs.length ? null : packSpot(near, 4));
      if (!s) continue;
      const role = weighted(opt.mobMix);
      pack(s, type === 'start' ? ['grunt'] : Array.from({ length: weighted(opt.packSizes) }, () => opt.role(chance(0.75) ? role : weighted(opt.mobMix))), type !== 'start' && chance(0.42));
    }
    // an open stash has a pack standing in its branch, between it and the way in
    for (const st of room.stashes || []) {
      if (st.gate !== undefined) continue;
      const mine = s => st.group.some(c => inChunk(s, c));
      if (room.mobs.some(m => mine([m.x, m.y]))) continue;
      const s = ground().filter(p => mine(p) && solidRun(p) >= 4 && Math.abs(p[0] - st.x) >= 4 && doorDist(p) >= 7 && clearOf(p[0], p[1], 2) && !room.mobs.some(m => Math.abs(m.x - p[0]) < 6 && Math.abs(m.y - p[1]) < 4))
        .sort((p, q) => Math.abs(p[0] - st.x) + 2 * Math.abs(p[1] - st.y) - Math.abs(q[0] - st.x) - 2 * Math.abs(q[1] - st.y))[0];
      if (s) pack(s, Array.from({ length: rint(2, 3) }, () => opt.role(weighted(opt.mobMix))), false, true);
    }
  }
  for (const st of room.stashes || []) delete st.group;

  // ---- hazards ---------------------------------------------------------------------------
  // flat stretches of reached floor on the route, clear of doors and of what already stands there
  const flat = len => {
    const ok = [];
    for (const s of ground()) {
      const [x, f] = s;
      if (!onRoute(x, f - 1)) continue;
      let good = true;
      for (let i = 0; i < len && good; i++) if (get(x + i, f) !== '#' || !air(x + i, f - 4, x + i, f - 1) || get(x + i, f + 1) !== '#' || doorDist([x + i, f]) < 7 || !clearOf(x + i, f, 2)) good = false;
      if (good && get(x - 1, f) === '#' && get(x + len, f) === '#') ok.push([x, f]);
    }
    return ok.length ? pick(ok) : null;
  };
  if (flags.traps) for (let k = rint(1, 3); k > 0; k--) {
    const at = flat(4);
    if (!at) break;
    set(at[0] + 1, at[1], 't'); set(at[0] + 2, at[1], 't');
    take(at[0] + 1.5, at[1], 3);
  }
  if (flags.spikes) {
    let have = 0;
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) if (g[y][x] === '^' && g[y][x - 1] !== '^') have++;
    for (let k = rint(2, 3) + (w * h > 3 ? 1 : 0) - have; k > 0; k--) {
      // single tiles and short lines; a line may sit in a sunken pit
      const wd = pick([1, 1, 2, 3, 3, 4]), at = flat(wd + 2);
      if (!at) continue;
      const [a, f] = at, sunk = wd >= 2 && f + 2 < TH && all(a + 1, f + 2, a + wd, f + 2, '#') && chance(0.5);
      for (let x = a + 1; x <= a + wd; x++) { if (sunk) { set(x, f, '.'); set(x, f + 1, '^'); } else set(x, f, '^'); }
      take(a + (wd + 1) / 2, f, wd / 2 + 1);
    }
  }
  if (flags.crumble) {
    // crumbling platforms: three tiles in the open, either over a line of spikes or two or
    // three above a reached floor and two tiles out from a ledge they help up to
    const ok = [];
    for (let y = 6; y < TH; y++) for (let x = 2; x < TW - 2; x++) {
      if (g[y][x] !== '^' || g[y][x - 1] === '^') continue;
      let n = 1; while (g[y][x + n] === '^') n++;
      const a = x + ((n - 3) >> 1), r = y - 3;
      if (n >= 3 && air(a, r - 2, a + 2, y - 1) && air(a - 1, r, a + 3, r) && doorDist([a + 1, y]) >= 7) ok.push({ x: a, r, f: y, over: true });
    }
    for (const s of ground()) for (const up of [2, 3]) {
      const [x, f] = s, r = f - 1 - up;
      if (r < 3 || !air(x, r - 2, x + 2, f - 1) || !air(x - 1, r, x + 3, r) || !all(x, f, x + 2, f, '#') || doorDist(s) < 7 || !clearOf(x + 1, f, 2)) continue;
      if ([-2, 4].some(dx => get(x + dx, r) === '#' && open(x + dx, r - 1) && open(x + dx, r - 2))) ok.push({ x, r, f });
    }
    for (let k = rint(1, 2); k > 0; k--) {
      const from = ok.filter(o => (o.over || clearOf(o.x + 1, o.f, 3)) && air(o.x - 1, o.r, o.x + 3, o.r));
      if (!from.length) break;
      const o = pick(from);
      for (let i = 0; i < 3; i++) set(o.x + i, o.r, 'c');
      take(o.x + 1, o.f, 3);
    }
  }

  // ---- candles and urns on the floors, lamps hanging from the ceilings ------------------------
  const floors = stand.filter(s => s[2] === '#' && still(s));
  const dress = (s, kind) => {
    if (!s || doorDist(s) < 3 || !clearOf(s[0], s[1], 1) || room.props.some(p => Math.abs(p.x - s[0]) < 2 && p.y === s[1])) return;
    if ((room.stashes || []).some(o => Math.abs(o.x - s[0]) < 2 && o.y === s[1])) return;
    room.props.push({ x: s[0], y: s[1], kind });
  };
  const rolled = kit.entities.filter(e => e.kind === 'breakable-prop' || e.kind === 'candle');
  for (const e of rolled) dress(floors.slice().sort((p, q) => Math.abs(p[0] - e.x) + Math.abs(p[1] - (TH - e.y)) - Math.abs(q[0] - e.x) - Math.abs(q[1] - (TH - e.y)))[0], e.kind === 'candle' ? 'candle' : 'urn');
  for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
    if (!enabled(cx, cy)) continue;
    const mine = floors.filter(s => inChunk(s, [cx, cy]));
    // a quiet room, or a chunk the kit left bare, still gets a candle or two
    if (mine.length && !room.props.some(p => inChunk([p.x, p.y], [cx, cy]))) for (let k = rint(1, 2); k > 0; k--) dress(pick(mine), chance(0.6) ? 'candle' : 'urn');
    const y0 = (h - 1 - cy) * CH;
    for (let k = 0; k < 2; k++) {
      const x = cx * CW + rint(3, CW - 4);
      let y = y0; while (y < y0 + 6 && get(x, y) === '#') y++;
      if (y > y0 && y < y0 + 6 && air(x, y, x, y + 4) && !room.lamps.some(l => Math.abs(l[0] - x) < 5 && Math.abs(l[1] - y) < 5)) room.lamps.push([x, y + 1]);
    }
  }

  if (sideEnds) room.sideEnds = sideEnds;
  if (!room.secrets.length) delete room.secrets;
  if (sky) room.sky = true;
  room.rows = g.map(r => r.join(''));
  return room;
}

module.exports = { buildRoom, CW, CH };
