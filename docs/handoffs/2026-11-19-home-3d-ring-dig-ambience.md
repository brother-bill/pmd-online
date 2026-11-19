# Home room 3D parity: the bell's rock, the dig-up outline and the ambience

2026-11-19. Closes three of the 3D room's gaps from the parity audit
(`2026-11-18-3d-parity-audit.md`, items 4, 9 and 11, room side). They read
the frame fields the effects contract added in #1532.

## What the 3D room draws now

- **The ring.** A `ring` entry in `Home3dRoomFrame.effects` rocks that
  piece about its feet by `bellSwayAngle(nowMs - startedMs)`
  (`lib/bell-sway.ts`), turning clockwise on screen as the 2D sprite does.
  - A card or turnaround turns in its own plane (`rotation.z`, after `faceView`).
  - A box and a piece's model turn about the axis that points toward the camera on the floor plan, at the camera's yaw, through the footprint's centre.
  - A second ring restarts the rock: `WalkEffectLog.endOn` replaces the old ring in the frame, so the view keeps no bookkeeping.
  - When the ring leaves the frame, the piece is set back at rest.
  - Under Reduce Motion nothing rocks. The sound still plays from the 2D scene.
  - Code: `home3dRingRocks` (`view-3d/home/home-3d-effects.ts`), `Home3dRoom.setRocks`.
- **The dig target.** `frame.dig` is drawn as a gold outline on the floor (`Home3dDigOutline`).
  - It is four bars inside the rectangle's edge, in one mesh, in `DIG_MARKER_COLOUR` at the 2D stroke's 0.95 opacity, unlit.
  - It sits at `HOME_3D.floorLift.dig` (0.005): above the rugs, below the contact shadows, and depth-tested, so actors stand over it.
  - The colour moved from a private constant in `plot.scene.ts` to `lib/garden-verbs.ts`, so both views import it from one place.
- **Ambience.** `resolveRoomEffects(layout).ambience` plays its 2D sheet: `AMBIENCE_PARTICLE`, resolved through the new `ParticleLoaderService.sheet()`, the same resolution the 2D room uses.
  - It loops at 30 fps at `AMBIENCE_SCALE`, at opacity 0.85, tinted by the room's light.
  - Emitters stand on the 2D room's cells. The lattice is now `ambienceEmitterCells` in `lib/room-effects.ts`, and `PlotScene.applyRoomAmbience` calls it too. The cells are pinned in `room-effects.spec.ts`.
  - Each emitter hangs `HOME_3D.effects.ambienceRise` above the centre of its cell.
  - Under Reduce Motion the ambience is off, not frozen, as in 2D.
  - With no sheet, nothing is drawn and no error is raised. Today `snow` names no manifest sheet, so a snow room has no ambience in either view. A picture that fails to load is the same.
- **`shared/lib/three/particle-flipbook.ts`** (`ParticleFlipbook`) plays a sheet from the particle manifest as camera-facing frames, in one draw.
  - One `InstancedBufferGeometry` quad, one `ShaderMaterial`.
  - Each spot is a centre plus a `startedMs`. It loops, or plays once and drops out of the draw.
  - Frames are computed on the CPU and passed in a per-instance attribute, so the clock never reaches a float uniform.
  - It reads the manifest's grid (every one of the 665 sheets is an untrimmed grid). The row is `down`, else row 0.
  - The camp parity ticket can reuse it as-is for the water splash: `loop: false`, one spot per splash.

## Draws

| Effect | While it plays | At rest |
|---|---|---|
| Ring | 0 (it moves meshes that already draw) | 0 |
| Dig outline | 1 | 0 (mesh hidden) |
| Ambience | 1, however many emitters (5 today) | 0 (no ambience, or Reduce Motion: no mesh; a flipbook with no spot hides its mesh) |

`home-3d-effects.spec.ts` counts these in a headless `Home3dScene`, frame by frame.

## Behaviour (decided)

- A box or model rocks about the axis toward the camera, not about its own front axis. On screen this matches the 2D lean at any camera yaw.
- Ambience particles are unlit, multiplied by the room's tint. 2D draws its tint overlay over them (`surface + 0.4` under `+ 0.5`).
- The dig outline is unlit gold. 2D draws it at cursor depth, above the tint.
- The outline is 1.5 sheet px wide (`HOME_3D.effects.digLinePx`), against 2D's 1 px, so it still reads as a line at the 3D room's distance. It is a fixed world width, not CSS px like the editor cursor, and is rebuilt only when the rectangle moves.
- The ambience follows 2D in not checking for the yard. A yard row with an ambience would play outdoors too, in both views.
- No retry if the particle manifest is not loaded when the view opens. The plot scene loads it in `create`, before any 3D view can open. Every `showRoom` re-checks anyway.

## Verification

From `apps/pmd-online`:
- `pnpm run test:dir src/app/features/home/view-3d/home`
- `pnpm run test:dir src/app/shared/lib/three`
- `pnpm exec eslint . --no-cache`
- `pnpm run typecheck`
- `pnpm run test`

Results are in the commit's job report. Nothing was run in a browser: a fleet job cannot run Playwright.
