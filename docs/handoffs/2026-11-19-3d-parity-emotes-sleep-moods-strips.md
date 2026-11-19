# 3D parity: emotes, the sleep fade, resident moods, animated furniture

2026-11-19. This pass closes gaps 5, 7, 12 and 14 of `2026-11-18-3d-parity-audit.md`, in both 3D views (the camp and the room). Gap 8, the friend-plot signs, had already landed in #1542: the camp draws them through `PlotFacts.lotSigns`, cut by `camp3dSignCard`, with their words as chips. That was verified in the code and needed no change.

Each of these behaviors works in 2D as a Phaser object, which the 3D views never see. Each one now reaches the 3D views through a frame field (`walk-frame.ts`), built in `room-frame.ts` / `plot-frame.ts` (`walkExtras`). No new strings, no new art.

## What changed

**A body's animation (gaps 5 and 12).**
- `WalkActorFrame.anim` is the animation the 2D body shows when it is neither walking nor resting. It is read off the sprite itself, through `PMDAnimationDriver.shownAnimation`, so the 3D view shows whatever 2D plays. Examples: a restful room's Sleep on a resident (`idleResident`), an emote's Dance on the walker or a ghost, a flourish.
- Where each body's animation comes from:
  - The walker and the ghosts: `DistrictScene.bodyAnimation`.
  - The residents: their own driver (`PlotScene.residentFrames`).
- In 3D, `walkActorAnimation` picks the role. `PmdActorBillboards.playRole` plays it.
  - A role the billboard was not mounted with is loaded once, as its own one-role sheet of the same species and coat (`loadRole` in both scenes), and is then adopted (`PmdBillboard.adopt`).
  - A one-shot plays once and holds its last frame (`pmdFrameOnce`), as 2D does.
- `PmdBillboard.role` is the role that was asked for, not the manifest name. Before this, a draw compared the asked role with the loaded name. A stand-in (an `Attack` sheet playing `Throw`) would then have restarted every frame and stood frozen on frame 0.
- The one-shot hold is opt-in (`play(role, t, { once })`), so the Colosseum and the lake keep their looping behavior.

**Player emotes and `director.emote` (gap 5).**
- **Emoji emotes:** the glyph bubble already reached 3D as a chat chip.
- **The `Emote_*` particle:**
  - In 2D it is played by the emote stage. The stage now reports each particle it plays (`SceneEmoteStageDeps.onParticle`, through `SceneChatLayer` and `DistrictScene.onEmoteParticle`).
  - The plot then lists it as an `emote` effect: the speaker's feet, the sheet, and how high over the feet 2D played it (`lift`, sprite px).
  - Both views play it through `EmoteParticles` (`view-3d/home/home-3d-emote-particles.ts`, shared by the two views): one `ParticleFlipbook` per sheet, tinted by the view's light.
- **Anim emotes:** these play on the body (above).
- **Portrait emotes:** these still show the emote's name in the chip. The glyph-first fallback is unchanged.
- **A story's glyph** (`CutsceneDirector.emote`: '!', '?', '…', '♪'):
  - The director now keeps its live glyphs (`activeEmotes`), each tied to the body it pops over.
  - `PlotFrame.emotes` and `Home3dRoomFrame.emotes` carry them.
  - Each view hangs the glyph over that body's head as an `aria-hidden` chip, in the director's color on its dark stroke (`.emote-chip`).

**The sleep fade (gap 7).**
- `scenes/camera-shade.ts` reads the main camera's fade and flash, which keep running while Phaser steps headless.
- The frame carries the result as `shade` (alpha and color). Each view lays it over its canvas, through `ScreenShade` in `home-3d-walk-overlay.ts`:
  - It writes the overlay element's style directly, and only when the value changes.
  - It sits under the camera tools and the notices, as 2D's fade sits under the HUD.
- This covers sleep's fade to black and every other camera fade: a door's fade, a story's fade to white and its flashes.
- I chose a frame field over the loading curtain. The curtain would have printed its "Loading" line once a sleep's garden roll ran past 500 ms, and it would have given the 2D view a second fade.

**Animated furniture (gap 14).**
- A placed piece whose art is an animated `objects/` strip now plays it, on a card, a floor decal or a wall decal. These are the sway beds, the carpets, the signal tile, and any yard card without a model.
- `Home3dPieceBase.strip` carries the row's rate and loop (`furnitureAnimation`) and the piece's cell phase (`cellPhase`), as the 2D prop does. `Home3dStrips` (`home-3d-strip.ts`) steps them once per draw: the room through `Home3dRoom.stepStrips`, the camp through `Camp3dProps.stepStrips`.
- A row with a model keeps its model: a mesh out of the scene graph is not stepped.
- A box (the stove) keeps its frame-one faces. Its five faces are cut from one frame's pixels, and re-cutting them per frame would cost an upload every frame.
- A bed whose flower is a seed or wilted holds frame one, as 2D does (`FlowerLook.still`). The camp reads that per staging, the room in `syncGarden`.
- The editor cursor's ghost passes no strip player, so it stands on frame one.

## Behavior (decided)

- **Reduce Motion:**
  - Animated strips hold frame one.
  - A body's mood or emote animation still plays. 2D plays it too; the emote stage only shortens the hold.
  - Emote particles play, as 2D plays them.
  - The shade mirrors 2D's fade, which runs under Reduce Motion too.
- **Graphics tiers:** none of this is tiered. None of it adds a draw at rest, and strips and roles add no draws at all (see the cost below).
- **Not done:**
  - A portrait emote shows its name rather than the portrait, in 3D as in a 2D surface whose portrait fails to load.
  - The box-kind animated stove stays still.
  - The 2D particle can sit beside the bubble at the screen's top edge. In 3D it always plays over the head, at 2D's vertical offset only.

## Cost on a phone

- **Draw calls:** none at rest.
  - An emote particle is one draw per sheet while it plays, about 200–400 ms.
  - The strips are a material `map` swap on meshes already drawn.
  - The emote and shade overlays are DOM. The shade's style is written only while a fade runs.
- **Textures:**
  - A strip's frames are cut once from the picture that is already loaded, by the view's texture registry, and every piece on that strip shares them: a 4- to 25-frame strip of 16–48 px squares, a few KB each.
  - A role beyond the mounted set (Sleep, Dance) is one more atlas per species and role, fetched once per view.
  - An emote sheet is fetched on its first play, as 2D's is.
- **CPU per draw:** one loop over the animated pieces (a handful), plus the camera fade and flash read. Neither allocates while nothing fades.
- **Chunk:** the room's 3D chunk went from 157,896 B to 160,124 B gzip. `HOME_3D.maxGzipBytes` is now 157 KB (`home-3d-chunk.spec.ts`). The camp's chunk spec passes at its own budget, unchanged.

## Specs

- `scenes/camera-shade.spec.ts`
- `services/walk-frame.spec.ts`
- `view-3d/home/home-3d-strip.spec.ts`: its animated example row is picked from the registry when the spec runs. It must have a rate, no model in either view, and draw as a card or decal.
- `view-3d/home/home-3d-emote-particles.spec.ts`
- `view-3d/home/home-3d-walk-overlay.spec.ts`
- Additions to:
  - `room-frame.spec.ts`, `plot-frame.spec.ts`, `walk-effects.spec.ts`
  - `home-3d-actors.spec.ts`, `camp-3d-actors.spec.ts`
  - `pmd-billboard.spec.ts`, `pmd-billboard-math.spec.ts`, `pmd-actor-billboards.spec.ts`
  - `pmd-animation-driver.spec.ts`, `cutscene-director.spec.ts`, `scene-chat-layer.spec.ts`
- There is no e2e, as the brief asked.
