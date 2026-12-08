'use strict';
// Frame data. All timings are in 60 Hz frames.
//   startup/active/recovery  phases of the move
//   dmg                      percent added to the victim
//   bkb + kbg * victim%      launch speed in px/frame
//   angle                    degrees above horizontal, in the attacker's facing
//   box                      hitbox centre offset from the attacker's feet and half-extents
//   power                    0..3, picks how big the effects and sounds are

const MOVES = {
  jab1: { name: 'jab1', startup: 3, active: 3, recovery: 10, dmg: 3, bkb: 3.2, kbg: 0.008, angle: 18, hitstop: 4,
    box: { cx: 48, cy: -56, hw: 42, hh: 26 }, lunge: 4, next: 'jab2', power: 0 },
  jab2: { name: 'jab2', startup: 3, active: 3, recovery: 10, dmg: 3, bkb: 3.4, kbg: 0.008, angle: 18, hitstop: 4,
    box: { cx: 50, cy: -50, hw: 44, hh: 28 }, lunge: 4.5, next: 'jab3', power: 0 },
  jab3: { name: 'jab3', startup: 5, active: 3, recovery: 15, dmg: 5, bkb: 7.6, kbg: 0.03, angle: 50, hitstop: 7,
    box: { cx: 54, cy: -58, hw: 48, hh: 36 }, lunge: 6.5, power: 1 },

  launcher: { name: 'launcher', startup: 6, active: 7, recovery: 16, dmg: 9, bkb: 12, kbg: 0.07, angle: 86, hitstop: 9,
    box: { cx: 36, cy: -96, hw: 52, hh: 94 }, rise: -10.5, power: 2 },

  smash: { name: 'smash', chargeable: true, maxCharge: 45, startup: 7, active: 4, recovery: 26, dmg: 16, bkb: 9, kbg: 0.15,
    angle: 38, hitstop: 13, box: { cx: 64, cy: -50, hw: 74, hh: 48 }, lunge: 12, power: 3 },

  nair: { name: 'nair', air: true, startup: 4, active: 9, recovery: 9, dmg: 6, bkb: 6.5, kbg: 0.035, angle: 48, hitstop: 5,
    box: { cx: 0, cy: -46, hw: 72, hh: 64 }, power: 1 },
  uair: { name: 'uair', air: true, startup: 4, active: 6, recovery: 11, dmg: 7, bkb: 9, kbg: 0.06, angle: 84, hitstop: 6,
    box: { cx: 10, cy: -108, hw: 58, hh: 54 }, power: 1 },
  dive: { name: 'dive', air: true, startup: 9, active: 45, recovery: 10, dmg: 12, bkb: 10.5, kbg: 0.06, angle: -64, hitstop: 11,
    box: { cx: 16, cy: -34, hw: 42, hh: 50 }, power: 2 },
};

// Ground shockwave when a dive lands next to a grounded target.
const DIVE_SHOCK = { name: 'shock', dmg: 5, bkb: 10, kbg: 0.03, angle: 78, hitstop: 5, power: 1, range: 120 };

// Enemy types. `weight` scales how far they fly (higher = lighter). `jumps` and
// `boost` are what they can spend recovering to the stage after a launch.
// Attack specs use the same damage / knockback fields as the player's moves.
const ENEMY = {
  dummy: { name: 'dummy', hw: 22, h: 92, weight: 1, jumps: 1, boost: 1, drift: 5.5, skin: 'dummy', passive: true },

  // Walks up and swipes. The baseline enemy.
  grunt: { name: 'grunt', hw: 22, h: 92, weight: 1, jumps: 1, boost: 0, drift: 4.6, speed: 2.9, skin: 'grunt', glow: 'blue',
    atk: { range: 110, windup: 22, active: 5, recovery: 28, cd: [45, 110], dmg: 7, bkb: 6.5, kbg: 0.07, angle: 38,
      box: { cx: 50, cy: -50, hw: 50, hh: 38 }, lunge: 8.5 } },

  // Small and light: leaps at the player, and flies a long way when hit.
  hopper: { name: 'hopper', hw: 16, h: 62, weight: 1.35, jumps: 1, boost: 0, drift: 5.5, speed: 4.2, skin: 'hopper', glow: 'green',
    atk: { range: 280, windup: 18, recovery: 34, cd: [70, 150], dmg: 5, bkb: 5.5, kbg: 0.06, angle: 50,
      box: { cx: 0, cy: -31, hw: 28, hh: 36 } } },

  // Big and heavy. Light hits do not flinch it until it is worn down; its slam hits both sides.
  brute: { name: 'brute', hw: 32, h: 124, weight: 0.6, jumps: 1, boost: 0, drift: 3.2, speed: 1.5, skin: 'brute', glow: 'purple',
    armor: 60,
    atk: { range: 125, windup: 44, active: 5, recovery: 52, cd: [70, 140], dmg: 14, bkb: 9.5, kbg: 0.1, angle: 62, reach: 170 } },
};
