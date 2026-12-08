# Hit Lab

A browser prototype for the core of a roguelite platform fighter. You are a capsule
on a floating stage; enemies drop in by the wave, and you knock them off the screen
or into each other. There are no upgrades or progression between runs yet.

## Run it

Open `index.html` in a browser. There is no build step and no dependencies.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Move | A / D or arrow keys | Left stick / d-pad |
| Jump, double jump | W, Up or Space | A |
| Dash (ground or air) | Shift | Bumpers / triggers |
| Fast fall, drop through a platform | S or Down | Down |
| Jab string (press three times) | J or Z | X |
| Launcher | K or X | Y |
| Smash (hold to charge) | L or C | B |
| Air: spin / up kick / dive | J / K / L while airborne | X / Y / B |

Other keys: `T` switches between waves and training, `R` restarts the run (or resets
the dummy in training), `P` pauses, `M` mutes. In training, `1`-`4` set the dummy's
damage to 0 / 60 / 120 / 180 and `H` shows hitboxes and the blast lines. Touch devices
get on-screen buttons.

## How the combat works

- Hits add damage to an enemy. Launch speed is `(base + growth x damage) x weight`, so
  the same move sends it further as damage climbs, and light enemies fly further.
- An enemy is KO'd when it crosses a blast line off-screen. Enemies try to recover
  with an air jump, so a weak launch at low damage will not kill.
- A launched enemy that flies into another one damages it and passes the launch on.
- Jabs cancel into the launcher or smash on hit; the launcher and aerials cancel into
  a jump on hit; the dive bounces you back up and spikes its target into the floor.
- You have your own damage and three stocks. Enemies flash white before they attack,
  and a dash passes through attacks for its first few frames.
- The last enemy of a wave gets the full kill treatment: freeze, black-and-white
  impact frames, slow motion on release. Kills mid-wave are quicker.

## Enemies

| Type | Behaviour |
|---|---|
| Grunt (blue) | Walks up and swipes. |
| Hopper (green) | Small and fast, leaps at you. Light, so it flies a long way when hit. |
| Brute (purple) | Heavy. Jabs and light aerials do not flinch it until it reaches 60% or is already reeling; its slam hits both sides. |

Only a limited number of enemies attack at once; the rest hang back. That number, the
wave sizes and the mix of types all grow with the wave count (`nextWave` and `waveList`
in `src/main.js`).

## Layout

| File | Contents |
|---|---|
| `src/moves.js` | Frame data for the player's attacks and the enemy type definitions |
| `src/fighter.js` | Shared movement and launch physics, and the player controller |
| `src/enemies.js` | Enemy AI, launched-enemy physics and enemy-on-enemy collisions |
| `src/fx.js` | Particles, slash arcs, rings, lightning, trails, impact frames |
| `src/render.js` | Scene drawing, the bloom pass and the HUD |
| `src/audio.js` | Synthesised sound effects (WebAudio, no audio files) |
| `src/input.js` | Keyboard, gamepad and touch with input buffering |
| `src/main.js` | Game state, hit resolution, waves, hit-stop, camera and the main loop |

Most tuning lives in `src/moves.js` and the `PHYS` / `LAUNCH` tables at the top of
`src/fighter.js`.
