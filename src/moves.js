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
