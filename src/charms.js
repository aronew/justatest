'use strict';
// Charms: passive perks found in the tower. The families follow the kit (conditional
// damage, speed, sustain, safety, world rules), with effects restated for a game where
// health is a damage percentage and kills come from knockback.

const CHARMS = {
  unbroken: { name: 'UNBROKEN', col: 'white', text: '+25% damage while you are under 20%' },
  lastlight: { name: 'LAST LIGHT', col: 'red', text: '+30% damage while you are over 80%' },
  skybound: { name: 'SKYBOUND', col: 'cyan', text: '+25% damage with attacks made in the air' },
  firstblood: { name: 'FIRST BLOOD', col: 'crimson', text: '+40% damage to enemies at 0%' },
  juggler: { name: 'JUGGLER', col: 'teal', text: '+35% damage to enemies that are in the air' },
  bloodrush: { name: 'BLOODRUSH', col: 'orange', text: '+25% damage for 3 seconds after a kill' },
  quicksilver: { name: 'QUICKSILVER', col: 'blue', text: '+35% move speed for 7 seconds after a kill' },
  riposte: { name: 'RIPOSTE', col: 'yellow', text: 'Dodge an attack with a dash: +30% damage for 3 seconds' },
  vengeance: { name: 'VENGEANCE', col: 'green', text: 'Strike an enemy that hit you: recover 7%' },
  siphon: { name: 'SIPHON', col: 'green', text: 'Recover 3% on every kill' },
  ward: { name: 'WARD', col: 'purple', text: 'Blocks one hit and freezes nearby enemies. Recharges in 45 seconds' },
  thickskin: { name: 'THICK SKIN', col: 'violet', text: 'After being hit, take half damage for 4 seconds' },
  concussion: { name: 'CONCUSSION', col: 'pink', text: 'Enemies stay stunned 30% longer' },
  mason: { name: 'MASON', col: 'hot', text: 'Walls, floors and ceilings hurt enemies 50% more, and kill sooner' },
  pinball: { name: 'PINBALL', col: 'teal', text: 'Enemies thrown into each other take double damage' },
};

const Charm = {
  t: { rush: 0, quick: 0, riposte: 0, skin: 0, ward: 0 },   // timers, in frames
  on: () => G.mode === 'tower',
  has(id) { return G.mode === 'tower' && Tower.s.charms.includes(id); },
  reset() { for (const k in this.t) this.t[k] = 0; },

  tick(p) {
    const t = this.t;
    for (const k in t) if (t[k] > 0) t[k]--;
    p.speedMul = t.quick > 0 ? 1.35 : 1;
  },

  // Multiplier on the damage of a player hit.
  damage(p, e, m) {
    if (!this.on()) return 1;
    let k = 1;
    if (this.has('unbroken') && p.damage < 20) k += 0.25;
    if (this.has('lastlight') && p.damage > 80) k += 0.3;
    if (this.has('skybound') && m.air) k += 0.25;
    if (this.has('firstblood') && e.damage <= 0) k += 0.4;
    if (this.has('juggler') && !e.grounded) k += 0.35;
    if (this.t.rush > 0) k += 0.25;
    if (this.t.riposte > 0) k += 0.3;
    return k;
  },

  onHitEnemy(p, e) {
    if (e.hitMe && this.has('vengeance')) { e.hitMe = false; Tower.heal(7); }
  },
  onKill() {
    if (!this.on()) return;
    if (this.has('bloodrush')) this.t.rush = 180;
    if (this.has('quicksilver')) this.t.quick = 420;
    if (this.has('siphon')) Tower.heal(3, true);
  },
  onDodge() { if (this.has('riposte') && this.t.riposte < 150) { this.t.riposte = 180; FX.glint(G.player.x, G.player.y - 100, 60, { col: 'yellow', life: 12 }); } },

  // Called before the player takes a hit. Returns true if the hit is blocked outright.
  block(p, e) {
    if (!this.has('ward') || this.t.ward > 0) return false;
    this.t.ward = 45 * 60;
    FX.ring(p.x, p.y - 46, 20, 300, { w: 12, col: 'purple', life: 20 });
    FX.ring(p.x, p.y - 46, 10, 180, { w: 6, col: 'white', life: 14 });
    FX.light(p.x, p.y - 46, 420, 'purple', 22, 0.7);
    FX.flashScreen(0.18, 'purple');
    FX.shake(0.4);
    Sfx.ward();
    for (const o of G.enemies) {
      if (Math.hypot(o.x - p.x, o.y - p.y) > 420 || o.T.boss) continue;
      o.frozen = 100; o.ai = 'chase'; o.tele = 0; o.leaping = false; o.cd = Math.max(o.cd, 60);
    }
    p.invuln = 40;
    return true;
  },
  // Multiplier on damage the player takes.
  taken() {
    const k = this.has('thickskin') && this.t.skin > 0 ? 0.5 : 1;
    if (this.has('thickskin')) this.t.skin = 240;
    return k;
  },
};
