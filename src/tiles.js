'use strict';
// Tile rooms for the tower: the collision grid, fighter movement against it,
// walkable spans for the AI, and a few queries (ground below, line of sight).

const TILE = 64;
const STEP = 34;                       // ledges this low are walked up without a jump
const T = { AIR: 0, SOLID: 1, HALF: 2, ONEWAY: 3, SPIKE: 4, CRACK: 5, GATE: 6, SEAL: 7, SECRET: 8, TRAP: 9, CRUMB: 10, BAR: 11 };
const TILE_CHARS = { '#': T.SOLID, '.': T.AIR, '=': T.ONEWAY, '/': T.HALF, '\\': T.HALF, '^': T.SPIKE, x: T.SECRET, t: T.TRAP, c: T.CRUMB };
// One-way ledges and crumbling platforms: you land on them from above and pass through from below.
const softTile = t => t === T.ONEWAY || t === T.CRUMB;
const SPIKE_TOP = 28;                  // spikes sit this far below the floor they are set into

const Tiles = {
  on: false, w: 0, h: 0, pw: 0, ph: 0, g: null, runs: [], tops: [], dirty: true,

  load(rows) {
    this.h = rows.length; this.w = rows[0].length;
    this.pw = this.w * TILE; this.ph = this.h * TILE;
    this.g = new Uint8Array(this.w * this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.g[y * this.w + x] = TILE_CHARS[rows[y][x]] || T.AIR;
    this.on = true; this.dirty = true;
  },
  unload() { this.on = false; this.g = null; },

  // Outside the room the border repeats, so door openings carry on as corridors.
  at(tx, ty) {
    if (tx < 0) tx = 0; else if (tx >= this.w) tx = this.w - 1;
    if (ty < 0) ty = 0; else if (ty >= this.h) ty = this.h - 1;
    return this.g[ty * this.w + tx];
  },
  set(tx, ty, v) { if (tx >= 0 && ty >= 0 && tx < this.w && ty < this.h) { this.g[ty * this.w + tx] = v; this.dirty = true; } },
  // Top edge (px) of the solid part of a tile, or null if nothing there blocks a body.
  top(tx, ty) {
    const t = this.at(tx, ty);
    if (t === T.AIR || softTile(t)) return null;
    return ty * TILE + (t === T.HALF ? TILE / 2 : t === T.SPIKE ? SPIKE_TOP : 0);
  },
  solidAt(x, y) { const t = this.at(Math.floor(x / TILE), Math.floor(y / TILE)); return t === T.SOLID || (t >= T.CRACK && t !== T.CRUMB); },
  blocked(x, y) { return this.top(Math.floor(x / TILE), Math.floor(y / TILE)) !== null; },

  // First surface at or below y in the column under x, within `maxDown` px. Returns its y or null.
  groundBelow(x, y, maxDown = 520) {
    const tx = Math.floor(x / TILE);
    for (let ty = Math.floor((y - 1) / TILE); ty <= Math.floor((y + maxDown) / TILE); ty++) {
      const t = this.at(tx, ty);
      const top = softTile(t) ? ty * TILE : this.top(tx, ty);
      if (top !== null && top >= y - 1) return top;
      if (ty >= this.h) return null;
    }
    return null;
  },
  // Lowest ceiling above y in the column over x, or -Infinity.
  ceilingAbove(x, y, maxUp = 900) {
    const tx = Math.floor(x / TILE);
    for (let ty = Math.floor((y - 1) / TILE); ty >= Math.floor((y - maxUp) / TILE); ty--) {
      if (this.top(tx, ty) !== null) return (ty + 1) * TILE;
      if (ty < 0) break;
    }
    return -Infinity;
  },
  los(x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 28);
    for (let i = 1; i < n; i++) { const t = i / n; if (this.solidAt(lerp(x0, x1, t), lerp(y0, y1, t))) return false; }
    return true;
  },
  clearAbove(x, y0, y1) {                // no solid between two heights in one column (y1 above y0)
    for (let y = y0 - 8; y > y1; y -= 30) if (this.solidAt(x, y)) return false;
    return true;
  },

  // The walkable strip a fighter standing at (x, y) is on: how far it can walk each way
  // (crossing low steps) before a wall, a drop or spikes, and whether stepping off is safe.
  span(x, y) {
    const scan = dir => {
      let cur = y, tx = Math.floor(x / TILE), edge = dir > 0 ? (tx + 1) * TILE : tx * TILE, drop = false;
      for (let i = 0; i < 80; i++) {
        tx += dir;
        let s = null, spike = false;
        for (let ty = Math.floor((cur - STEP) / TILE); ty <= Math.floor((cur + STEP) / TILE); ty++) {
          const t = this.at(tx, ty), top = softTile(t) ? ty * TILE : this.top(tx, ty);
          if (top === null || Math.abs(top - cur) > STEP) continue;
          if (s === null || top < s) { s = top; spike = t === T.SPIKE || t === T.TRAP; }
        }
        const wall = s !== null && (this.blocked(tx * TILE + 32, s - 40) || this.blocked(tx * TILE + 32, s - 88));
        if (s === null || spike || wall || tx < 0 || tx >= this.w) {
          if (s === null && tx >= 0 && tx < this.w && !this.blocked(tx * TILE + 32, cur - 40)) {
            const below = this.groundBelow(tx * TILE + 32, cur + 1, 7 * TILE);
            const under = this.at(tx, Math.floor(below / TILE));
            drop = below !== null && under !== T.SPIKE && under !== T.TRAP;
          }
          break;
        }
        cur = s; edge = dir > 0 ? (tx + 1) * TILE : tx * TILE;
      }
      return [edge, drop];
    };
    const [x0, dropL] = scan(-1), [x1, dropR] = scan(1);
    return { tiles: true, x0, x1, y, dropL, dropR, soft: false };
  },

  // Row runs for drawing, rebuilt when the grid changes.
  build() {
    this.runs = []; this.tops = [];
    for (let y = 0; y < this.h; y++) {
      let x = 0;
      while (x < this.w) {
        const t = this.g[y * this.w + x];
        if (t === T.AIR) { x++; continue; }
        let x1 = x;
        while (x1 + 1 < this.w && this.g[y * this.w + x1 + 1] === t) x1++;
        this.runs.push({ t, y, x0: x, x1 });
        x = x1 + 1;
      }
      // lit top edges: solid with open air above
      x = 0;
      while (x < this.w) {
        const lit = tx => { const t = this.g[y * this.w + tx]; return (t === T.SOLID || t === T.SECRET || t === T.TRAP) && y > 0 && this.top(tx, y - 1) === null; };
        if (!lit(x)) { x++; continue; }
        let x1 = x;
        while (x1 + 1 < this.w && lit(x1 + 1)) x1++;
        this.tops.push({ y, x0: x, x1 });
        x = x1 + 1;
      }
    }
    this.dirty = false;
  },
};

// Moves a fighter by its velocity and resolves it against the tile grid.
// Sets grounded / justLanded / landSpeed, hitWall (+ wallV) and hitCeil like the arena version.
function moveTiles(f) {
  const wasGrounded = f.grounded, hw = f.hw, h = f.h;
  f.justLanded = false; f.hitWall = 0; f.wallV = 0; f.hitCeil = 0; f.landSpeed = 0;

  // horizontal
  if (f.vx !== 0) {
    const dir = f.vx > 0 ? 1 : -1;
    let nx = f.x + f.vx;
    const tx = Math.floor((nx + dir * hw) / TILE);
    let blockTop = Infinity;
    for (let ty = Math.floor((f.y - h + 1) / TILE); ty <= Math.floor((f.y - 1) / TILE); ty++) {
      const top = Tiles.top(tx, ty);
      if (top !== null && top < f.y - 0.01) blockTop = Math.min(blockTop, top);
    }
    if (blockTop < Infinity) {
      let step = wasGrounded && f.vy >= 0 && f.y - blockTop <= STEP && !f.noStep;
      if (step) {
        for (let ty = Math.floor((blockTop - h + 1) / TILE); ty <= Math.floor((blockTop - 1) / TILE) && step; ty++) {
          const top = Tiles.top(tx, ty);
          if (top !== null && top < blockTop - 0.01) step = false;
        }
      }
      if (step) f.y = blockTop;
      else {
        nx = dir > 0 ? tx * TILE - hw - 0.01 : (tx + 1) * TILE + hw + 0.01;
        f.hitWall = -dir; f.wallV = Math.abs(f.vx);
      }
    }
    f.x = nx;
  }

  // vertical
  const c0 = Math.floor((f.x - hw + 0.5) / TILE), c1 = Math.floor((f.x + hw - 0.5) / TILE);
  let ny = f.y + f.vy, landed = false, soft = true;
  if (f.vy >= 0) {
    const reach = ny + (wasGrounded && f.vy < 1 ? STEP : 0);
    let best = Infinity;
    for (let ty = Math.floor((f.y - 0.01) / TILE); ty <= Math.floor(reach / TILE); ty++) {
      for (let tx = c0; tx <= c1; tx++) {
        const t = Tiles.at(tx, ty);
        let top;
        if (softTile(t)) { if (f.dropT > 0 || f.passSoft) continue; top = ty * TILE; }
        else top = Tiles.top(tx, ty);
        if (top === null || top < f.y - 0.01 || top > reach) continue;
        if (top < best - 0.01) { best = top; soft = softTile(t); }
        else if (Math.abs(top - best) <= 0.01 && !softTile(t)) soft = false;
      }
    }
    if (best < Infinity) { f.landSpeed = f.vy; ny = best; f.vy = 0; landed = true; }
  } else {
    const head = ny - h;
    for (let ty = Math.floor((f.y - h) / TILE); ty >= Math.floor(head / TILE); ty--) {
      let hit = false;
      for (let tx = c0; tx <= c1; tx++) if (Tiles.top(tx, ty) !== null) hit = true;
      if (hit && head < (ty + 1) * TILE && f.y - h >= (ty + 1) * TILE - 0.01) {
        ny = (ty + 1) * TILE + h + 0.01; f.hitCeil = -f.vy;
        if (!f.tumble) f.vy = 0;
        break;
      }
    }
  }
  f.y = ny;
  if (landed) {
    f.justLanded = !wasGrounded;
    f.grounded = true;
    const g = f.ground;
    if (!g || !g.tiles || f.justLanded || f.x < g.x0 - 2 || f.x > g.x1 + 2) f.ground = Tiles.span(f.x, f.y);
    f.ground.soft = soft;
  } else {
    f.grounded = false; f.ground = null;
  }
}

// True if the fighter's feet rest on spikes.
function onSpikes(f) {
  if (!f.grounded) return false;
  const ty = Math.floor((f.y + 2) / TILE);
  return Tiles.at(Math.floor(f.x / TILE), ty) === T.SPIKE && Math.abs(ty * TILE + SPIKE_TOP - f.y) < 3;
}
