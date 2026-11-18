# Furniture follow-ups: night glow, a bell to ring, a rock for storage, read lines, swaying beds

2026-11-18. The optional follow-ups listed at the end of
`2026-11-18-crafting-v2-wiring.md` and in `2026-11-18-flowers-v2-in-play.md`,
in the 2D home and plot scenes.

## What landed

- **Night glow.** A furniture row can declare `emissive: { color, radius,
  lift?, flicker? }` (`FurnitureEmissive`, `furniture-registry.ts`). There was
  no lit furniture in 2D before this, so the glow reuses the yard's outdoor
  lighting path that Ampharos and the lit anchors already use: an `emissive`
  `LightingTarget` with a bloom on the ground-light band, at zero by day and
  rising with the hour's `emissiveStrength`. The bloom takes an optional
  `BloomStyle` now (`lighting.types.ts`): a color (a FILL tint over the
  shared glow's falloff), a size, a lift off the sprite's origin, and
  `steady`. `features/home/lib/furniture-glow.ts` turns a row into that
  style, and `placed-props.ts` registers the piece's sprite with it.
  - `guild_lantern`: warm amber, radius 22, lifted to the lantern on its
    post (0.75 of its height), flickers.
  - `explorer_campfire_set`: orange, radius 34, low (0.25), flickers.
  - `statue_jirachi`: pale gold, radius 16, steady.
  - `wonder_tile_plinth`: soft violet, radius 16, steady.
  - The flicker is the lighting's own pulse and flicker
    (`lightModulation`), which the lighting already holds at 1 under
    Reduce Motion (`TownLightingService.profile` reads the setting live).
    A steady glow ignores the modulation entirely.
- **Chimecho Bell Stand: `ring`.** A new verb (visitor: yes, it writes
  nothing). A press plays `EVT_Assembly_Bell` (the guild's bell, already
  shipped and credited for the café's order bell and the Act 4 bell) through
  `BattleSfxService`, and rocks the piece's sprite about its feet: a
  decaying sine, `BALANCE.homeBellRing` (`lib/bell-sway.ts`). A second ring
  restarts the rock. Reduce Motion keeps the sound and drops the rock. Every
  placed piece's sprite now carries the name `placed:<instanceId>`
  (`placedPropName`) so the scene can find the one that was rung.
- **Kangaskhan Rock: `storage`.** A new verb beside `chest`, owner only (a
  visitor gets the usual refusal line). The plot's dispatcher sends
  `chest` and `storage` down one case: the same home `STORAGE_DIALOG`. The
  prompt says "Storage" (it reuses the chest's verb key).
- **Read lines.** A row may declare `readLines` (story keys). `read` says
  them through `sayLines` instead of opening the Team Log. The Expedition
  Map (now `interact: 'read'`) and the Pelipper post box (`read`) have three
  lines each under `story.home.interact.read-lines.*`, in en.json only.
  `i18n:state` recorded the seven new keys.
- **2D flower bed sway.** Stage-strip beds now sway with a whole-pixel shear
  about the plant's feet (row 28), the square's own technique:
  `plant-sway.ts` moved from `features/town/lib/ambient/` to
  `shared/lib/motion/` so the home feature can use it without a back edge to
  town. `lib/flower-strip-sway.ts` bakes a strip into `2·maxShift + 1` frames
  a stage (one canvas texture per strip, `<strip key>:sway`, under the
  `furniture-` budget prefix), and `scenes/flower-strip-sway.ts` drives
  them: base and petals images share one frame each tick, each bed has its
  own seeded motion (by instance id, so owner and visitor see the same
  sway), and the gust crosses the yard as on the square. A seed and a wilt
  hold still (`FlowerLook.still`), every bed stands at rest under Reduce
  Motion (read each frame), and if the bake cannot read pixels the bed draws
  still from its strip as before.

## Behavior (decided)

- **Yard only for the glow.** The outdoor lighting exists only in the yard;
  a room has its own ambient tint and no day-night cycle. So a lantern in
  the living room is unlit, like everything else indoors. Adding interior
  lights would be a second lighting path, which the brief ruled out.
- **The glow is a ground pool, drawn under the props.** It sits on the
  ground-light band (`DISTRICT_LIGHTING_DEPTHS.groundLight`), so it lights
  the grass and the area around the piece, and the piece's own art is never
  washed out.
- **The bell sound.** No chime file exists apart from move sounds
  (`DUN_Heal_Bell` is on the CDN but not in the attribution ledger), so the
  stand uses the guild's bell, which is. Swap it in one constant
  (`HOME_BELL_SFX` in `plot.scene.ts`) if a sourced chime lands. The ring is
  local only: a visitor's ring is not sent to the host.
- **No line of text on a ring.** The sound and the sway are the feedback; a
  dialog box per ring would block play. Under Reduce Motion the ring is
  sound only.
- **The post box stays a card in 3D.** Giving it a verb made it a 3D box
  candidate (`isBoxCandidate` counts `read` rows). It is a Pelipper on a
  post with no top face, so it is in `NOT_A_BOX`. The projection audit JSON
  is unchanged.
- **Wilts do not sway.** The brief said "none on the seed frame";
  `FlowerLook.still` already holds wilts still too ("a wilt cannot"), and
  that rule is kept.

## Specs

- `features/home/lib/furniture-glow.spec.ts`: which rows glow, flicker vs.
  steady, size and lift.
- `shared/lib/lighting/town-lighting.spec.ts`: a styled bloom's color, size,
  lift, and steady alpha.
- `features/home/lib/bell-sway.spec.ts`: the rock's shape.
- `features/home/lib/flower-strip-sway.spec.ts`: the bake (rest frame
  exact, feet fixed, whole rows moved) and the motion (still, seeded,
  Reduce Motion).
- `features/home/scenes/placed-props-follow-ups.spec.ts`: the lighting
  target, the sprite name, the sway path and its fallbacks.
- `features/home/scenes/plot-furniture-verbs.spec.ts`: ring (sound, rock,
  restart, Reduce Motion), storage (same dialog as the chest, refused to a
  visitor) and read lines, through the real dispatcher.
- `features/home/lib/home-read-lines.spec.ts`, plus `home-interact.spec.ts`
  and `furniture-registry.spec.ts` updates for the new verbs.

## Checks

- `pnpm run lint`: exit 0, no errors (the American spelling check passes;
  import cycles: none at run time, 116 type-only at the ceiling). The only
  warnings are older ones in files this change does not touch.
- `pnpm run typecheck`: all five projects clean.
- `pnpm run test`: 1471 files, 26,652 tests passed (17 skipped), exit 0.
- `validate-story-keys`: passes. `i18n:state` recorded the seven new keys.
- `audit:furniture-projection`: re-run; the audit JSON is unchanged.
- e2e was not run (owner rule).

## Not done here

- The glow, the sway and the ring are 2D only. The home's 3D view
  (`view-3d/`) draws none of them.
- A visitor's ring is heard only by the visitor.
- `DUN_Heal_Bell` as a real chime needs an attribution row first.
