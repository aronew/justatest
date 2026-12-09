# Hit Lab

A browser prototype of a platform-fighter metroidvania. You are a capsule climbing a
tower of connected rooms. Nothing has a health bar: hits add damage, damage makes
things fly further, and what kills is the landing, against a wall, a ceiling, the
floor, a bed of spikes or another enemy.

Three modes share the same combat:

- **Tower**: the main game. 32 rooms in two regions, an undercroft that runs along
  the ground and a belfry that climbs above it, with locked doors, guarded vaults,
  shrines, charms, two bosses and two relics. Progress is saved in the browser.
- **Arena**: the original endless waves on a floating stage, three stocks.
- **Dojo**: a training dummy, damage presets and hitbox display.

## Run it

Open `index.html` in a browser. There is no build step and no dependencies.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Move | A / D or arrow keys | Left stick / d-pad |
| Jump, double jump, wall kick | W, Up or Space | A |
| Dash (ground or air) | Shift | Right bumper / trigger |
| Rift spell (needs half the blue bar) | U, V or F | Left bumper / trigger |
| Fast fall, drop through a ledge, use a waystone | S or Down | Down |
| Jab string (press three times) | J or Z | X |
| Launcher | K or X | Y |
| Smash (hold to charge) | L or C | B |
| Air: spin / up kick / dive | J / K / L while airborne | X / Y / B |

Other keys: `T` cycles tower, dojo and arena. `P` pauses (in the tower the pause screen
lists your charms, and `N` there abandons the climb and starts over). `M` mutes. In the
arena `R` restarts. In the dojo `R` resets the dummy, `1`-`4` set its damage to
0 / 60 / 120 / 180 and `H` shows hitboxes. Touch devices get on-screen buttons.

## Movement

Ground control is immediate: top speed in three frames, a stop in four, and turning
does not slide. Every jump rises fast under its own gravity and falls under a lighter
one. A tap is a short, fixed hop (1.5 tiles); holding jump floats the top of the arc
(2.4 tiles), and letting go never jolts your speed. A jump with a direction held takes
that direction at once, so an air jump can turn you around. In tower rooms, pressing into a
wall while falling slides down it, and jump kicks off it, up and away, and gives the
air dash back. Two walls four or five tiles apart can be climbed with kicks alone, so
shafts are quicker for a player who uses them than their rungs suggest. The numbers
are in the `PHYS` table at the top of `src/fighter.js`; their shape (instant ground
acceleration, split jump gravity, a float while jump is held, a short steering lock after
a wall kick) follows the kit's movement notes.

## How the combat works

- Hits add damage to an enemy. Launch speed is `(base + growth x damage) x weight`, so
  the same move sends it further as damage climbs, and light enemies fly further.
- A launched enemy that flies into another one damages it and passes the launch on.
- Jabs cancel into the launcher or smash on hit; the launcher and aerials cancel into
  a jump on hit; the dive bounces you back up and spikes its target into the floor.
  Jabs can be walked forward, a smash can creep while it charges, anything that
  connects cancels into a dash, and the tail of every recovery gives way to a dash or
  a jump, so a miss does not root you.
- **The rift** is the spell. Landed hits fill the blue bar (2 to 6 a hit, more for
  heavier moves) and every kill drops a mote worth 8. A cast costs half the bar and can
  interrupt anything you are doing: the room darkens, one cut crosses everything in
  front of you as far as the next wall and holds it in place, and a moment later the cut
  bursts and launches all of it. You cannot be hit while casting. It goes through
  shields and armour, breaks cracked walls, and its burst can finish a boss.
- Enemies flash white before they attack, and a dash passes through attacks for its
  first few frames.
- The last enemy standing gets the full kill treatment: freeze, black-and-white
  impact frames, slow motion on release. Other kills are quicker.

### Kills in the tower

Rooms are closed, so there are no blast lines (except in a courtyard, where anything
launched out of the open top is gone). A tumbling enemy that meets a surface
dies if the impact is hard enough. The impact counts as the slower of its speed into
the surface and what is left of the launch (which fades as it flies), so a pop-up
followed by a fall does not kill, and a smash next to a wall kills far sooner than one
in the middle of a room.

- The fatal impact is 11.5 px/frame for most enemies, and drops as their damage passes
  60%. As a guide, an uncharged smash kills a grunt from about 30% next to a wall, 90%
  from mid-room, and a dive kills from about 90% anywhere.
- Softer impacts add damage and keep the combo going.
- Spikes kill anything that is launched, knocked down or above 40%.
- An enemy knocked out of the room through an open door is gone.
- The same rules apply to you (your fatal impact starts at 10.5). Touching spikes on
  your own costs 12% and puts you back on safe ground; being knocked onto them above
  60% is a death. Dying returns you to the last shrine at 0% with the rooms refilled.

In the arena and dojo the old rule still holds: an enemy is KO'd when it crosses a
blast line off-screen.

## The tower

| Thing | What it does |
|---|---|
| Doors | Walk off the side of a room, jump up through a ceiling opening, or drop through the ledge over a floor opening. Unvisited exits glow. |
| Cracked walls | Break under any attack. |
| Seals | Break only once you hold the matching relic. One closes the way into the second region; others close off side passages with a charm in plain sight behind them, to come back for. |
| Barred doors | Shortcuts. An iron grille opens only from the side its bar is on, so the long way round is walked once. From the other side it says so. |
| Chests | At the end of a side passage. Break one for healing wisps and a full spell bar. |
| Vaults (orange on the map) | A heavier garrison guards them. Clearing one heals 25% and leaves a choice of three charms. No doors lock. |
| Shrines (green) | Clear your damage, set your return point, and refill the rooms. One always stands off the room before a boss. |
| Waystones (cyan) | Light two, then press down at one to travel to the other. |
| Candles and urns | Break them for the odd healing wisp. |
| Crumbling platforms | Pale cracked slabs. They shake for under half a second once you land, fall, and re-form 2 seconds later. |
| Timed spikes | Slotted blocks in floors and walls. The spikes are out for 2 seconds and in for 2; they twitch just before they come out. |
| Hidden rooms | A dead-end wall with a faint hairline crack is false. The room behind it reads as solid rock until any attack opens it; the cache inside refills your mana and drops healing wisps. |
| Courtyards | Rooms under open sky. Anything launched out of the top is gone, and you can jump as high as you like. |
| Bosses | They do not flinch. Heavy hits fill a guard gauge; break it and they can be launched for a few seconds and take full damage. Once the bar is full, any heavy hit finishes them. |

Relics come from bosses: **Sky Step** (a third jump) and **Stormcall** (a full-charge
smash throws a shockwave). Each also breaks one kind of seal.

Charms are passive perks (`src/charms.js`): damage under conditions (low or high
damage, in the air, against fresh or airborne enemies, after a kill, after a dodge),
speed after a kill, healing on kills or revenge hits, a ward that blocks a hit, and
two that change the rules for walls and for enemies thrown into each other.

## Enemies

| Type | Behaviour |
|---|---|
| Grunt (blue) | Walks up and swipes. |
| Hopper (green) | Small and fast, leaps at you. Light, so it flies a long way when hit. |
| Brute (purple) | Heavy. Jabs and light aerials do not flinch it until it reaches 60% or is already reeling; its slam hits both sides. |
| Charger (orange) | Its shield stops jabs from the front. Dashes a long way; a dash that ends in a wall stuns it. |
| Archer (yellow) | Keeps its distance and fires bolts. Dodge them, or hit them back. |
| Swooper (pink) | Sleeps on the ceiling, wakes when you come close and dives through you. Frail. |
| The Warden, the Bellkeeper | Region bosses: sweep, charge, leap, and for the Bellkeeper a volley of bolts. Faster in their second half. |

Tower enemies stand guard or patrol until they see you, then alert their pack. Only a
few attack at once; the rest hang back.

The wind-ups and cooldowns come from the kit's enemy tables. The kit counts in 30 Hz
ticks for a hero that runs slower than this one, so one kit tick is 1.43 frames here
(2 frames per tick, divided by the 1.4 times faster run speed).

## The world is generated

`src/world-data.js` is built by `tools/build-world.js` in three steps.

1. The gothic-action-metroidvania-kit skill's `world.js` lays out the room graph on its
   24 x 13 chunk grid: regions, door-matched rooms in the kit's measured size mix, loops,
   shrines within a few rooms of everywhere, a boss at the far end of each region, fast
   travel near the entry, relic-locked doors and a backtracking pocket. The tool retunes
   it: region 1 runs along the ground with rooms up to two chunks tall, later regions
   climb, rooms are capped at 8 chunks and boss rooms are 3 x 1 halls. It also adds what
   the kit's recipe asks for and its script leaves open:
   - a shrine is hung off the room before each boss, and none beyond a boss;
   - loops are closed between rooms at very different depths, and such a loop becomes a
     barred door that opens only from its deep end (the kit's lever gates);
   - a shrine or waystone is never behind a locked door, and only a reward room hides
     behind a false wall;
   - a plain room at the end of the line is always a vault.
   The build then sweeps the graph the way a player would (seals need their relic, bars
   open from one side) and fails unless every room can be reached and each boss has its
   shrine.
2. The kit's `room.js` carves every room, chunk by chunk, the way its reference rooms
   are built: a thin shell round the room, flat floors, blocks standing on the floor or
   hanging from the ceiling, shelves out of the walls, dips, slabs with holes between
   stacked chunks, hanging dividers between side-by-side chunks, ramps on one-tile steps,
   one-way ladders in tall spaces, and spikes in some of the dips. Rooms of 2 x 2 chunks
   or more may leave a corner chunk out, which makes L shapes (the map draws them so).
   Side doors are four tiles tall and stand on their chunk's floor; hatches are four
   tiles wide. The kit sizes all of it to a double jump, which the player here always
   has, checks that the doors join with its own jump envelope, and repairs or re-rolls a
   room where they do not. The tool makes that check stricter (every door must reach
   every other door, not only the doors from one start) and gives boss halls a level
   floor.
3. `tools/rooms.js` dresses each carved room for this game without reshaping it:
   - the chunks a walk between the doors passes through are the route. Every group of
     chunks off the route is a side branch, and no branch ends at nothing: a stash stands
     at its far end (a chest, or the room's vault altar) with a pack on the way;
   - the rooms the world plan picks get a sealed pocket, three tiles wide and tall like
     the kit's own secret pockets: its doorway is filled by a relic seal, with a charm or
     a chest inside (up to three in the first region and two in the last, on that region's
     relic and the later ones in turn). It is cut into solid rock beside a floor where
     the room has rock thick enough (a thick wall, a left-out chunk), and is a small crypt
     built on a flat floor where it has not. Hidden pockets behind false walls are made
     the same way, in the rooms that have a place for one;
   - some rooms get more spikes on the route (single tiles and short lines, flush or in a
     sunken pit, since spikes are a way to win a fight here), timed spikes, or crumbling
     platforms over spikes or beside a ledge. Nothing the kit built is taken away for
     these, so no route depends on them;
   - rooms with nothing built over them may be courtyards, with stretches of roof open
     to the sky;
   - the kit rolls the enemy spawners; each pack is moved to flat ground it can be
     reached on, never within 7 tiles of a door, and more are rolled the same way up to
     about four packs for every five chunks. No room stands empty. Where the kit has
     arena gates, this game has guarded vaults;
   - shrines, waystones, altars, bosses and the start stand on the widest flat floor
     near the middle of their room.

```bash
node tools/build-world.js --kit <path to the kit's skill folder> --seed 144 --prove
```

```bash
node tools/build-world.js --kit <path to the kit's skill folder> --seed 1 --scan 60
```

```bash
node tools/check-world.js
```

`--prove` needs Playwright. After building, it runs `tools/check-world.js`, which loads
the game headless and runs a movement search with the real player physics in every room
(walks, jumps, double jumps, dashes, drops, wall kicks), and fails if any door, shrine,
waystone, altar or enemy pack cannot be reached from any door, or if there is a spot you
can get into but not out of. Crumbling platforms count as already fallen and timed spikes
as always out, so no route depends on either. A room that fails
is rolled again on its own random stream and the proof repeats; the rolls used are
printed, and `--rolls 6:1,12:2` repeats them. Run the proof after any change to `PHYS`.
`--scan` prints one line per seed (shortcuts and how many rooms each saves, whether both
bosses have their shrine, how far the last region climbs, shrines per region) to pick a
seed by. A rebuilt tower discards saved progress.

## Layout

| File | Contents |
|---|---|
| `src/moves.js` | Frame data for the player's attacks and the spell, enemy types, boss moves |
| `src/fighter.js` | Shared movement and launch physics, and the player controller |
| `src/enemies.js` | Enemy and boss AI, launched-enemy physics, enemy-on-enemy collisions |
| `src/tiles.js` | Tile grid for tower rooms: collision, walkable spans, queries |
| `src/tower.js` | Rooms, doors and locks, the impact kill rule, vaults, bosses, shrines, altars, saving |
| `src/charms.js` | Charm list and their effects |
| `src/world-data.js` | The generated tower (do not edit by hand) |
| `src/fx.js` | Particles, slash arcs, rings, lightning, trails, impact frames |
| `src/render.js` | Scene and room drawing, the bloom pass, the HUD and minimap |
| `src/audio.js` | Synthesised sound effects (WebAudio, no audio files) |
| `src/input.js` | Keyboard, gamepad and touch with input buffering |
| `src/main.js` | Game state, hit resolution, waves, hit-stop, camera and the main loop |
| `tools/` | World builder, room builder and world checker |

Most tuning lives in `src/moves.js`, the `PHYS` / `LAUNCH` tables at the top of
`src/fighter.js`, and `SPLAT` / `REGIONS` at the top of `src/tower.js`.
