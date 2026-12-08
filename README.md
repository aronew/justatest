# Hit Lab

A browser prototype for the core of a roguelite platform fighter: one capsule, one
training dummy, and a small moveset tuned for feel. No enemies or progression yet.
The only question this build answers is whether hitting things is fun.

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

Lab keys: `R` resets the dummy, `1`-`4` set its damage to 0 / 60 / 120 / 180,
`H` shows hitboxes and the blast lines, `M` mutes. Touch devices get on-screen buttons.

## How the combat works

- Hits add damage to the dummy. Launch speed is `base + growth x damage`, so the same
  move sends it further as damage climbs.
- The dummy is KO'd when it crosses a blast line off-screen. It will try to recover
  with an air jump and a boost, so a weak launch at low damage will not kill.
- Hitting during hit-stun continues the combo. Jabs cancel into the launcher or smash
  on hit; the launcher and aerials cancel into a jump on hit; the dive bounces you back
  up and spikes the dummy into the floor.
- A blow that will KO gets the full treatment: freeze, black-and-white impact frames,
  slow motion on release.

## Layout

| File | Contents |
|---|---|
| `src/moves.js` | Frame data for every attack: timings, damage, knockback, angle, hitbox |
| `src/fighter.js` | Movement physics, the player controller, the dummy and its recovery |
| `src/fx.js` | Particles, slash arcs, rings, lightning, trails, impact frames |
| `src/render.js` | Scene drawing, the bloom pass and the HUD |
| `src/audio.js` | Synthesised sound effects (WebAudio, no audio files) |
| `src/input.js` | Keyboard, gamepad and touch with input buffering |
| `src/main.js` | Game state, hit resolution, hit-stop, camera and the main loop |

Most tuning lives in `src/moves.js` and the `PHYS` / `LAUNCH` tables at the top of
`src/fighter.js`.
