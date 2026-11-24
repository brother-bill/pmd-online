# 3D camps: a campfire flame that reads as fire (#4858)

The owner turned down the campfire's flame: 46 alpha-blended point sprites
over a disc, which read as a blob, and asked for "flame animations", never a
low-poly or blob look. This ticket replaces that layer with a reusable,
noise-driven flame at the same draw count. The embers, the smoke, the light
and the glow are unchanged. **Not for auto-land: the owner judges the
pictures.**

## What changed

- **`CampFlame`** (`view-3d/camp/camp-3d-flame.ts`, in the effects chunk
  beside `camp-3d-vfx.ts`, never the camp chunk). One mesh, so one draw: a
  few cards, one per tongue, each turned to the lens in the vertex shader.
  The fragment shader draws each tongue:
  - **Silhouette:** a teardrop with a flattened root, eaten by value noise
    that scrolls up the card. The noise bites harder the higher it goes, so
    the upper half splits into licking tongues and the odd wisp breaks off
    and rises. The whole tongue sways, most at the tip.
  - **Edge:** crisp. One pixel of antialiasing off `fwidth`, not a soft
    falloff. The root is ragged and melts into the logs.
  - **Layers:** a warm yellow core low in the middle tongue, an orange body,
    a darker red rim and deep red tips. The flanking tongues show less core
    (`sideHeat`), so the fire is hottest at its heart.
  - **Flicker:** each tongue's height breathes on two sines of its own, and
    its brightness a little.
- **A kind and a size.** `new CampFlame({ kind, size, seed, time })`, where
  `kind` is a row of `CAMP_3D_VFX.flame.kinds` (`campfire`: five tongues,
  `torch`: two, `lantern`: one calm one) and `size` is the tallest tongue's
  height in world units. The next ticket can stand small ones on torches and
  lanterns with no new code (see the harness pictures below).
- **Layout in view space.** The flanking tongues stand left and right of the
  middle one and a little behind it, in view space, so they flank it at
  every camera stop. A first try put them on a ring in the world, and the
  near ones stood in front of the fire as pale cut-out bulbs.
- **Drawn after the glow.** The flame's `renderOrder` is 7, after the
  fire's additive glow sprite (6). Drawn under the glow, the flame's heart
  washed white at night (the first in-game capture showed it).
- **Colors.** `FIRE_COLOURS` moved into `camp-3d-flame.ts`, and
  `camp-3d-vfx.ts` re-exports it. The rule holds: hue 0 to 45 degrees,
  saturation over 0.8, never white, and the brightest flame pixel is
  `root × flameGain` (1.25), over the bloom's threshold in its own hue. The
  values are deeper than before (`root` 1, 0.5, 0.08; `body` 1, 0.22, 0.02;
  `tip` 0.45, 0.05, 0.01), with `bodyGain` 0.75 and `tipGain` 0.7. The old
  `body` (1, 0.36, 0.05) is a light orange once encoded to sRGB, and under
  ACES at the camp's exposure the whole flame read as pale cream.
- **Time.** Only `CampFire.step(seconds, …)` moves the flame: its clock is
  the fire's `time` uniform, so the frozen capture clock drives it.
  Reduced motion holds that clock at 0, which is one still shape. Low keeps
  only the glow: no chunk is fetched and no layer is drawn.
- **Shadows.** The flame's mesh carries `userData.castsNoShadow`, and the
  camp's `castShadows` skips it. Without that, a restaged yard would have
  set `castShadow` on the flame and drawn it into the shadow map.
- **`CampFireParticles.points` is now `layers`** (the flame's mesh, the
  embers' points and the smoke's points). `CampFire.drawCalls` is unchanged:
  the glow plus one draw per visible layer, so 4 at Medium and up with
  motion, 2 under reduced motion, 1 on Low.
- `discPoints` uses `mulberry32` from `@singularity/pmd-contracts` in place
  of its private copy (the same function, bit for bit).
- **The capture script's `--lit` staging now works**
  (`scripts/capture-camp-3d-look.cjs`). Init scripts run in the order they
  are added, so `INIT` had already stored the 3D renderer for the staging
  visit. The visit opened the 3D camp, and F never opened the yard editor.
  The staging script now stores 2D as well, and F is pressed again if the
  editor is not up after 15 s.

## Draw budget

Unchanged: `CAMP_3D_VFX.drawBudget.full` is still `{ main: 3, shadow: 0,
ao: 0 }` (the flame, the embers and the smoke), and Light is still none.
`camp-3d-scene.spec.ts`'s budget test counted `THREE.Points` under the fire.
It now counts `THREE.Points` and `THREE.Mesh` (every draw under the fire but
its glow sprite), with the same numbers. That is the only change to the
scene spec.

## Pictures (High, SwiftShader, motion on, the frozen film clock)

The befores are today's `main` (f43c458d8), taken for this ticket with the
same script and the same film times, in `before-flame/`. The afters are in
`after-flame/`. Each shot is 1920×1080 at the camera's start distance.

<!-- table:flame -->

| Shot | Before | After | Fires drawn |
|---|---|---|---|
| Forest, day (built-in campfire) | [before](before-flame/camp-3d-forest-day-start.jpg) | [after](after-flame/camp-3d-forest-day-start.jpg) | 1 / 1 |
| Forest, golden hour | [before](before-flame/camp-3d-forest-golden-start.jpg) | [after](after-flame/camp-3d-forest-golden-start.jpg) | 1 / 1 |
| Forest, night | [before](before-flame/camp-3d-forest-night-start.jpg) | [after](after-flame/camp-3d-forest-night-start.jpg) | 1 / 1 |
| Spring, lit yard, day | [before](before-flame/camp-3d-spring-lit-day-start.jpg) | [after](after-flame/camp-3d-spring-lit-day-start.jpg) | 1 / 1 |
| Spring, lit yard, golden hour | [before](before-flame/camp-3d-spring-lit-golden-start.jpg) | [after](after-flame/camp-3d-spring-lit-golden-start.jpg) | 1 / 1 |
| Spring, lit yard, night | [before](before-flame/camp-3d-spring-lit-night-start.jpg) | [after](after-flame/camp-3d-spring-lit-night-start.jpg) | 1 / 1 |

Each shot's counts (grass, foliage, pieces, fires, film time) are in
`before-flame/counts.json` and `after-flame/counts.json`. Both runs counted
0 wild flowers: the two-minute flower wait ran out under SwiftShader on
every run, before and after alike.

**At night the Forest's flame still reads paler than in the close-ups.**
The fire's own light, its glow and the bloom light the ground under it near
white, and the flame sits on that. It is orange with red tips at day and
golden hour. If the owner wants more orange at night, the levers are
`FIRE_COLOURS.bodyGain` and the fire's night `timeFactor`, not the shape.

**The Spring's lit yard does not show its fire at the start camera.** The
script places the pieces on the free cells nearest the leader, and the one
fire that burns there (`fires=1`) stands behind the house from this camera:
its light reaches the house's front, the flame does not show. The paper and
iron lanterns could not be placed (no free cell). The Forest's built-in
campfire is the in-game shot of the flame.

### Close-ups from a harness (not the camp's scene)

The flame is about 50 px tall at the start distance, so these close-ups show
its shape. They are the game's own `CampFire` with its effects chunk (light,
glow, flame, embers, smoke) on a plain ground with a few cylinder logs,
under ACES at the night's exposure (1.25) with the camp's bloom numbers,
rendered by SwiftShader in headless Chromium. The logs and the ground are
stand-ins.

| Picture | What it shows |
|---|---|
| [night strip](after-flame/harness-campfire-night-strip.jpg) | Five frames, 0.2 s apart: the tongues lick, split and breathe |
| [reduced motion](after-flame/harness-campfire-reduced-motion.jpg) | The one still shape (clock held at 0): flame only, no embers or smoke |
| [kinds](after-flame/harness-kinds-torch-campfire-lantern.jpg) | `CampFlame` alone at the harness's sizes: a torch (0.25), a campfire (0.51) and a lantern (0.12), same shader |

## Behavior (decided)

- **Procedural cards, not a CDN sheet.** A flipbook from the particle
  manifest would have cost a texture fetch and a fixed loop, and a sheet at
  High would have shown its pixels at the camera's near stop. The shader
  costs nothing to fetch, never repeats, and scales to any size.
- **View-space billboards, not crossed cards.** The camp's camera is pitched
  and turns between azimuth stops. Crossed cards go edge-on at some stops;
  a lens-facing card never does and keeps its full height under the pitch.
- **Alpha-blended and nearly opaque inside**, so where tongues overlap the
  nearer one's color shows, never a sum to white (owner 2026-11-04).
- **The campfire flame is 0.6 units tall** (`size` 1 × `scale` 0.6), a
  little over the old points' reach (about 0.55).
- **The smoke stays**, as it was: the ticket names the embers, and the layer
  count (and so `drawCalls`) stays the same with it.

## Checks

From `apps/pmd-online/`: `pnpm run lint`, `pnpm run typecheck`, `pnpm run
test:dir src/app/features/home/view-3d/camp` and `pnpm run test`. Results
are in the job's handoff summary.
