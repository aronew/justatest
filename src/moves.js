'use strict';
// Frame data. All timings are in 60 Hz frames.
//   startup/active/recovery  phases of the move
//   dmg                      percent added to the victim
//   bkb + kbg * victim%      launch speed in px/frame
//   angle                    degrees above horizontal, in the attacker's facing
//   box                      hitbox centre offset from the attacker's feet and half-extents
//   power                    0..3, picks how big the effects and sounds are
//   lift                     an aerial that hits an airborne target carries the attacker up at this speed

const MOVES = {
  jab1: { name: 'jab1', startup: 2, active: 3, recovery: 7, dmg: 3, bkb: 3.2, kbg: 0.008, angle: 18, hitstop: 4,
    box: { cx: 48, cy: -56, hw: 42, hh: 26 }, lunge: 5, next: 'jab2', power: 0 },
  jab2: { name: 'jab2', startup: 2, active: 3, recovery: 7, dmg: 3, bkb: 3.4, kbg: 0.008, angle: 18, hitstop: 4,
    box: { cx: 50, cy: -50, hw: 44, hh: 28 }, lunge: 5.5, next: 'jab3', power: 0 },
  jab3: { name: 'jab3', startup: 4, active: 3, recovery: 11, dmg: 5, bkb: 7.6, kbg: 0.03, angle: 50, hitstop: 7,
    box: { cx: 54, cy: -58, hw: 48, hh: 36 }, lunge: 7.5, power: 1 },

  launcher: { name: 'launcher', startup: 5, active: 7, recovery: 12, dmg: 9, bkb: 12, kbg: 0.07, angle: 86, hitstop: 9,
    box: { cx: 36, cy: -96, hw: 52, hh: 94 }, rise: -13.2, power: 2 },

  smash: { name: 'smash', chargeable: true, maxCharge: 45, startup: 6, active: 4, recovery: 19, dmg: 16, bkb: 9, kbg: 0.15,
    angle: 38, hitstop: 13, box: { cx: 64, cy: -50, hw: 74, hh: 48 }, lunge: 13.5, power: 3 },

  nair: { name: 'nair', air: true, startup: 3, active: 9, recovery: 6, dmg: 6, bkb: 6.5, kbg: 0.035, angle: 48, hitstop: 5,
    box: { cx: 0, cy: -46, hw: 72, hh: 64 }, lift: -4.5, power: 1 },
  uair: { name: 'uair', air: true, startup: 3, active: 6, recovery: 8, dmg: 7, bkb: 9, kbg: 0.06, angle: 84, hitstop: 6,
    box: { cx: 10, cy: -108, hw: 58, hh: 54 }, lift: -7.5, power: 1 },
  dive: { name: 'dive', air: true, startup: 7, active: 45, recovery: 10, dmg: 12, bkb: 10.5, kbg: 0.06, angle: -64, hitstop: 11,
    box: { cx: 16, cy: -34, hw: 42, hh: 50 }, power: 2 },
};

// The spell. Landed hits and fallen enemies fill the mana bar; a cast cuts a line through
// everything in front of the caster and holds it there, then the cut bursts.
const SPELL = {
  name: 'rift', spell: true, cost: 50, max: 100, gain: [2, 3, 4, 6], orb: 8,
  windup: 13, burstAt: 37, end: 56,           // frames of the cast, after its opening freeze
  startup: 13, active: 24, recovery: 19,      // the same timeline in the shape the other moves use
  reach: 660, up: 200, down: 80,
  CUT: { name: 'cut', spell: true, dmg: 6, bkb: 1.5, kbg: 0, angle: 30, hitstop: 4, power: 1 },
  BURST: { name: 'burst', spell: true, dmg: 15, bkb: 10, kbg: 0.13, angle: 36, hitstop: 12, power: 3 },
};

// Ground shockwave when a dive lands next to a grounded target.
const DIVE_SHOCK = { name: 'shock', dmg: 5, bkb: 10, kbg: 0.03, angle: 78, hitstop: 5, power: 1, range: 120 };

// Enemy types. Their telegraphs and cooldowns follow the kit's archetypes. The kit counts in
// 30 Hz ticks and its hero runs 5.2 tiles a second; this one runs 7.3, so a kit tick is worth
// 2 frames / 1.4 = about 1.43 frames here (an archer's 35-tick aim is 50 frames).
// `weight` scales how far they fly (higher = lighter). `jumps` and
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
    armor: 60, tough: 10,
    atk: { range: 125, windup: 56, active: 5, recovery: 52, cd: [80, 150], dmg: 14, bkb: 9.5, kbg: 0.1, angle: 62, reach: 170 } },

  // ---- tower enemies, built on the kit's archetypes ----------------------

  // Shield soldier: slow walk, long dash. Its shield stops jabs from the front, and
  // a dash that ends in a wall leaves it stunned.
  charger: { name: 'charger', hw: 24, h: 96, weight: 0.85, jumps: 0, boost: 0, drift: 3, speed: 1.6, skin: 'charger', glow: 'orange', shield: true,
    atk: { range: 460, windup: 28, active: 32, recovery: 44, cd: [190, 250], dmg: 10, bkb: 8.5, kbg: 0.085, angle: 32,
      box: { cx: 24, cy: -50, hw: 36, hh: 44 }, dash: 12.5 } },

  // Keeps its distance and fires bolts. Bolts can be dodged, or struck back at it.
  archer: { name: 'archer', hw: 19, h: 84, weight: 1.15, jumps: 0, boost: 0, drift: 4, speed: 2.5, skin: 'archer', glow: 'yellow', ranged: true,
    atk: { range: 640, windup: 50, recovery: 30, cd: [100, 160], dmg: 6, bkb: 5, kbg: 0.055, angle: 30, shot: 9.5, keep: [290, 500], flee: 170 } },

  // Sleeps on the ceiling, wakes when you come close and dives through you. Frail.
  swooper: { name: 'swooper', hw: 17, h: 34, weight: 1.5, jumps: 0, boost: 0, drift: 4, speed: 3.6, skin: 'swooper', glow: 'pink', flier: true, tough: 8,
    atk: { range: 430, windup: 50, active: 30, recovery: 26, cd: [130, 180], dmg: 5, bkb: 5.5, kbg: 0.06, angle: 40,
      box: { cx: 0, cy: -17, hw: 24, hh: 24 }, dive: 12 } },

  // Region bosses. They do not flinch until their guard breaks, and they fall once
  // their damage passes `limit` and a heavy hit sends them flying.
  warden: { name: 'warden', title: 'THE WARDEN', hw: 42, h: 166, weight: 0.42, jumps: 0, boost: 0, drift: 3, speed: 2.1, skin: 'warden', glow: 'red',
    boss: true, limit: 300, poise: 100, moves: ['sweep', 'charge', 'leap'],
    atk: { windup: 30, recovery: 40, dmg: 12, bkb: 9, kbg: 0.085, angle: 36 } },
  bellkeeper: { name: 'bellkeeper', title: 'THE BELLKEEPER', hw: 36, h: 150, weight: 0.48, jumps: 0, boost: 0, drift: 3, speed: 2.8, skin: 'bellkeeper', glow: 'teal',
    boss: true, limit: 360, poise: 115, moves: ['sweep', 'charge', 'leap', 'volley'],
    atk: { windup: 26, recovery: 34, dmg: 13, bkb: 9.5, kbg: 0.085, angle: 38 } },
};

// Boss attacks: prepare (telegraph), release (the hit), recover (the opening), with a cooldown each.
const BOSS_MOVES = {
  sweep: { windup: 30, active: 6, recovery: 38, cd: 70, dmg: 12, bkb: 9, kbg: 0.085, angle: 35, box: { cx: 96, cy: -70, hw: 118, hh: 78 }, lunge: 9 },
  charge: { windup: 36, active: 40, recovery: 52, cd: 210, dmg: 13, bkb: 10, kbg: 0.085, angle: 30, box: { cx: 30, cy: -80, hw: 56, hh: 80 }, dash: 13.5 },
  leap: { windup: 26, recovery: 56, cd: 250, dmg: 14, bkb: 9.5, kbg: 0.095, angle: 62, reach: 230 },
  volley: { windup: 34, recovery: 40, cd: 190, dmg: 7, bkb: 5.5, kbg: 0.06, angle: 30, shot: 10.5 },
  wave: { dmg: 9, bkb: 8, kbg: 0.07, angle: 70 },
};

// A bolt struck back by the player, and the shockwave a full charge adds with the Storm relic.
const SHOT_HIT = { name: 'shot', dmg: 7, bkb: 8, kbg: 0.07, angle: 30, hitstop: 4, power: 1 };
const STORM_HIT = { name: 'storm', dmg: 9, bkb: 9, kbg: 0.1, angle: 34, hitstop: 5, power: 2 };
