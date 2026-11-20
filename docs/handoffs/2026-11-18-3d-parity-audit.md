# 2D and 3D home parity audit

2026-11-18. The owner may remove the 2D view of the base camp and the
home, so every 2D behavior the 3D views lack is a gap to close. Read from
the code, nothing was run. Tickets #4379 to #4389 cover the effects
contract, furniture lights, flower sway, the bell, the watering splash,
the dig outline, shadows and surfaces; the rest of the list below is
filed separately.

All paths below are relative to `src/app/features/home/` unless they start with `shared/` or `docs/`.

**How the 3D views work.** Both 3D views only draw. The Phaser `PlotScene` keeps running headless behind a hidden canvas (`camp-3d-view.component.ts:512-522`). The interior is the same class: `HomeRoomScene extends PlotScene` (`scenes/home-room.scene.ts:4`). The scene still hears every key, pad button and touch-deck press (`camp-3d-input.ts` header, lines 120-140), and every verb still runs through one dispatcher (`scenes/plot.scene.ts:3699-3794`).

So nearly every action can be triggered in 3D. A feature only reaches the player in 3D if one of these carries it:
- an Angular dialog,
- a sound,
- a field in the 3D frame (`PlotFrame` / `Home3dRoomFrame`),
- the yard object being replaced (which makes the camp redraw).

Anything the scene draws as a Phaser object (particles, tweens, rectangles, camera fades) is invisible in 3D. The typical gap is therefore "the action works, but its visual feedback is missing in 3D".

### Parity table

| Behavior | 2D plot | 2D interior | 3D camp | 3D room |
|---|---|---|---|---|
| Verb dispatch and prompt text | yes, `plot.scene.ts:3134-3160, 3699` | yes, `plot.scene.ts:3146-3155` | yes: scene dispatches; prompt shown as a chip, `camp-3d-view.component.ts:587-610` | yes: chip, `home-3d-view.component.ts:203,420` |
| sit | yes, `plot.scene.ts:3828-3860` (moves walker onto seat, faces down, no sit animation) | yes | partial: walker billboard shows on the seat via the frame; `sitting` flag unused (`camp-3d-actors.ts:40`); whether a seat model hides the billboard not determined | partial, same (`home-3d-actors.ts:27`) |
| sleep | yes: confirm, Phaser camera fade, garden roll, lines (`plot.scene.ts:3909-3950`) | yes | yes since 2026-11-19: the camera's fade rides the frame (`PlotFrame.shade`, `scenes/camera-shade.ts`) and the view lays it over the canvas | yes since 2026-11-19, as the camp |
| read (readLines / Team Log) | yes, `plot.scene.ts:3722-3730` | yes | yes (Angular dialog) | yes |
| chest / storage | yes, `plot.scene.ts:3731-3739` | yes | yes (dialog) | yes |
| play (table) | yes, `plot.scene.ts:3767-3776` | yes | yes (dialog) | yes |
| craft | yes, `plot.scene.ts:3777-3786` | yes | yes (dialog; covered by e2e step 5, `docs/design/67-base-camp-3d.md` §11) | yes |
| ring (bell) | yes: sound plus sprite rock, `plot.scene.ts:3803-3819` | yes | partial: sound only, no rock | partial: sound only |
| water / harvest | yes, `plot.scene.ts:3743-3763, 2299-2368` | yes | partial: works; drops and splash not seen; damp mark redraws after the write (`camp-3d-garden.ts:75-94`) | partial: works; no drops; damp mark since 2026-11-19 |
| Watering drops and splash | yes, `plot.scene.ts:2376-2396` (Phaser particles) | yes | no | no |
| Glint on a watered bloom | yes: Aqua_Ring frame, `plot.scene.ts:1944-1955`, `placed-props.ts:245` | yes | partial: a brighter, full-size damp disc (`camp-3d-garden.ts:27, 90`) | partial since 2026-11-19, as the camp |
| Pull weeds | yes, `plot.scene.ts:3764, 2138-2150` | n/a (weeds are yard rows) | yes: lines, and the camp redraws on the new yard object (`camp-3d-scene.ts:894-895`) | n/a |
| Weeds drawn | yes | n/a | yes: flat floor-layer decal from the 2D art (registry rows `shared/config/furniture-registry.ts:879-915`) | n/a |
| Garden verb menu (water/pick/dig/bag/compost) | yes, `plot.scene.ts:2055-2108` (story-dialog choice) | yes | yes (Angular dialog) | yes |
| Dig up and carry: target outline | yes, `plot.scene.ts:2188-2216` (Phaser rectangle) | yes | partial: "Plant it here" prompt shows; outline not drawn | partial, same |
| Transplant / put back | yes, `plot.scene.ts:2224-2260` | yes | yes (dialog, then redraw) | yes (room redraws through the store) |
| Shovel gate (editor lift) | yes, `home-editor.store.ts:856-857` | yes | yes in whatever editor opens (store-level) | yes |
| Flower stages | yes: strips, `placed-props.ts:206-247, 342-398` | yes (flower beds may stand indoors: `stageStripBed` is `outdoors` but not `yardOnly`, `shared/config/furniture-registry.ts:616-630`) | yes: one model per stage, `lib/camp-model-ids.ts:55-58` | yes since 2026-11-19: the camp's model slot, `home-3d-models.ts` |
| Petal tint | yes | yes | yes, `camp-3d-flower.ts:47-56` | yes since 2026-11-19, as the camp |
| Radiant marker | yes: gold star, `placed-props.ts:246-247, 414` | yes | yes: gold ring, `camp-3d-garden.ts:30, 233-236` | yes since 2026-11-19, as the camp |
| Wilt | yes (wilt frame) | yes | yes: head tipped by per-species pose, `camp-3d-flower.ts:74-81`, `config/flower-pose.config.ts` | yes since 2026-11-19, as the camp |
| Flower sway | yes, `plot.scene.ts:1660-1661`, `lib/flower-strip-sway.ts` | yes | no: wind shader is foliage-only (`camp-3d-materials.ts:101-112`); props do not use it | no |
| Furniture night glow | yes: yard emissive bloom, `placed-props.ts:144-154`, `lib/furniture-glow.ts` | no, by design (handoff "Yard only for the glow") | no for placed pieces; only the camp's own campfire glows (`camp-3d-props.ts:340-349`) | yes, ahead of 2D: lamps, `home-3d-lamps.ts`, `home-3d-scene.ts:279, 349-350, 640` |
| Day/night lighting | yes, `scenes/plot-lighting.ts` (town cycle) | partial: style tint leaned to the hour once at staging, `plot.scene.ts:4806-4831` | yes: town clock re-read on a timer, `camp-3d-view.component.ts:534-557` | yes: window daylight and the night, `home-3d-scene.ts:335-370` |
| Weather / ambience | no rain drawn (garden rain is narrated only, `garden.service.ts:830`) | yes: room ambience particles, `plot.scene.ts:4867-4907` | 3D-only extras: snowfall, cloud sea, light column, water (`camp-3d-scene.ts:305-330`) | partial: room light tint yes (`home-3d-scene.ts:323-377`); ambience particles no |
| Room BGM | yes (scene, MusicService) | yes, `plot.scene.ts:4840-4852` | yes (scene-owned) | yes |
| Furniture editor (place, move, rotate, remove, undo) | yard is edited through the editor's room list; pointer placement is indoor only (`plot.scene.ts:1607-1647`) | yes | no: the camp's 3D view closes while the editor is open (`camp-3d-walk.service.ts:184-188`); the editor's docked 3D box can draw the yard | partial: docked 3D editor with tap-to-place and aim (`home-3d-input.ts:458-477`); free-placement drag not on the 3D pointer (taps place at whole `hit.cell`); friend-plot editing refused in 3D (`home-editor.component.ts:1578-1580`; doc 58 §1.6) |
| Visitor water | yes: drops, splash, `sendGardenWater`, `plot.scene.ts:2266-2296` | yes | partial: works; drops and splash not seen | partial, same |
| Visitor ring | yes (sound and rock, local only) | yes | partial: sound only | partial: sound only |
| Visitor refusals | yes, `plot.scene.ts:3704-3713` (story dialog) | yes | yes | yes |
| Residents | none outdoors (`plot.scene.ts:5808`) | yes: wander, talk (`plot.scene.ts:5318-5521`), mood idle animation (`5410-5417`) | n/a | yes since 2026-11-19: billboards and talk, and the mood idle the 2D driver shows (`WalkActorFrame.anim`, a restful room's Sleep) |
| Ghosts and chat bubbles | yes | yes | yes, `camp-3d-actors.ts:45`, chips at `camp-3d-view.component.ts:613-631` | yes |
| Emotes (emote ring, cutscene `director.emote`) | yes, DistrictScene emote stage (`town/scenes/district/district.scene.ts:257, 408`) | yes | yes since 2026-11-19: the glyph bubble (chat chip), the body animation (`anim`), the `Emote_*` particle (an `emote` effect) and a story's glyph (`PlotFrame.emotes`) | yes since 2026-11-19, as the camp |
| Story cast and director camera | yes | n/a | yes, `camp-3d-actors.ts:49-67` | n/a (`Home3dRoomFrame` has no stage actors) |
| Ground pickups | yes: draw, take, sound, line (`plot.scene.ts:3224-3299`) | n/a | yes: drawn from the frame (`camp-3d-props.ts:435`); take, sound and line from the scene | n/a |
| Road sign | yes | n/a | yes: card, `camp-3d-props.ts:410-416` | lot-view sign yes (doc 58 §1.6) |
| Friend-plot signs (`plot-<n>`) | yes, `plot.scene.ts:3196-3199, 3326-3340` | n/a | yes since 2026-11-18 (#1542): `PlotFacts.lotSigns`, cards from `camp3dSignCard`, words as chips | n/a |
| Exits | yes | n/a | yes, `camp-3d-exits.ts`; leaving uses the curtain, `plot.scene.ts:5698-5703` | n/a |
| Pond | yes (says a line) | n/a | yes, `camp-3d-water.ts` | n/a |
| House and entering it | yes, `plot.scene.ts:4305-4350` | door leaves, `plot.scene.ts:4470-4511` | yes: house model or facade, night flicker (`camp-3d-scene.ts:907`); entering keeps 3D through the door (`home-3d-walk.service.ts`, `carryThroughDoor`) | yes: leaving through the door via the scene |
| Animated furniture | yes (animated sheets) | yes | yes since 2026-11-19: a card or decal plays its strip (`home-3d-strip.ts`); a model keeps its model, a box its frame-one faces | yes since 2026-11-19, as the camp |
| Camera | fixed-zoom follow | same | turn / zoom / recenter, `camp-3d-input.ts:22-28`; walking input is not turned with the camera (no remap found) | zoom / recenter only, `home-3d-input.ts:165-187` |
| Keyboard / gamepad walk and interact | yes | yes | yes (Phaser listens on the window) | yes |
| Touch | touch deck; a canvas tap stands a sitter up (`plot.scene.ts:1626`); a visitor's tap points a cursor (`1638-1640`) | yes | partial: deck yes; one finger on the canvas does nothing (`camp-3d-input.ts` header); pinch zooms | partial: walk-mode taps do nothing (`home-3d-view.component.ts:787, 1016`) |
| Reduce Motion | yes: sway at rest (`plot.scene.ts:1660`), no rock (3807), ambience off (4871), glow held steady | yes | yes: wind, water, actors, camera and fire (`camp-3d-scene.ts:883-915`, `camp-3d-fire.ts:227-234`) | yes: lamps steady, actors held, camera snaps (`home-3d-scene.ts:637-651`, `home-3d-view.component.ts:529-531`) |
| Sounds (bell, pickup, chimes) | yes, `plot.scene.ts:3805, 3289-3290` | yes | likely yes: played by the scene through Phaser WebAudio (`core/services/battle-sfx/battle-sfx.service.ts:124`); not checked at runtime | likely yes, same |
| Sprint (`running` flag) | in frame | in frame | ignored (Walk/Idle only); whether 2D draws a distinct run animation was not determined | ignored |
| Where 3D exists at all | all grounds | all rooms | the 7 camps (`shared/config/camp-3d-pilot.config.ts:16`), which are the only grounds a base stands on (owner, 2026-11-05, doc 65). The home-zone grounds (`shared/config/home-zone-rows/`) have no 3D view, but no player reaches them: only the developer map preview puts a plot on one, and a 3D ground for them was declined on 2026-11-20 (doc 78). Needs a capable device and falls back to 2D on context loss (`camp-3d-walk.service.ts:184-188, 313-317`) | needs a capable device (`services/home-3d-capability.ts`) |

### Gaps to close, most visible to the player first

1. **2D is still the fallback.** It is the only view on save-data or no-WebGL devices, and it is what a lost graphics context falls back to. Removing 2D would leave those players with nothing.
   Corrected on 2026-11-20: this gap first counted about 51 home-zone grounds as 2D-only. They are not player-facing. A base stands only on the seven camps (owner, 2026-11-05, doc 65), zones are reached only through the developer map preview, and a 3D ground for them was declined on 2026-11-20 (doc 78). What remains of this gap is the fallback above.
   Files: `services/camp-3d-walk.service.ts`, `services/home-3d-capability.ts`.
2. **Flowers in the 3D room have no garden look.** There is no stage, tint, damp mark, glint or radiant mark. This hits indoor beds, the docked editor's yard box and slot views.
   Files: `view-3d/home/home-3d-layout.ts`, `home-3d-room.ts`, `home-3d-models.ts`, `home-3d-scene.ts` (reuse `lib/camp-model-ids.ts`, `view-3d/camp/camp-3d-flower.ts`, `camp-3d-garden.ts`). It also needs the garden day passed into the room facts (`services/home-3d-overlay.service.ts`, `plot.scene.ts:4381-4393`).
   Done on 2026-11-19: a bed stands as its stage's model, tinted and posed, one plant a cell, on the camp's soil with its damp mark, glint and radiant ring, in the room, the yard box and a slot's view (`docs/handoffs/2026-11-19-room-3d-flowers.md`). The room's beds do not sway yet.
3. **No watering drops or splash in either 3D view** (owner and visitor). The fix needs a one-shot effect event in the frame or the services.
   Files: `scenes/plot.scene.ts:2376-2396`, `services/walk-frame.ts`, `camp-3d-walk.service.ts`, `home-3d-overlay.service.ts`, and a new effect in `view-3d/camp/` and `view-3d/home/`.
4. **No dig-target outline in 3D.** Carrying a flower shows only the prompt.
   Files: `plot.scene.ts:2172-2216` (publish the target cell and size in the frame), `walk-frame.ts`, `camp-3d-scene.ts` and props, `view-3d/home/home-3d-cursor.ts` or the room scene.
5. **Emotes are not drawn in 3D** (player emotes and cutscene `director.emote`).
   Done on 2026-11-19 (`docs/handoffs/2026-11-19-3d-parity-emotes-sleep-moods-strips.md`).
   Files: `town/scenes/district/district.scene.ts` (expose the emote stage), `walk-frame.ts`, `scenes/plot-frame.ts`, `scenes/room-frame.ts`, `camp-3d-view.component.ts`, `home-3d-view.component.ts`.
6. **Placed yard pieces do not glow at night in the 3D camp** (lantern, campfire set, Jirachi, plinth). The 3D room already has this.
   Files: `view-3d/camp/camp-3d-props.ts`, `camp-3d-scene.ts` (port `home-3d-lamps.ts` / `lib/furniture-light-3d.ts`).
7. **Sleep's fade to black is not seen in 3D.**
   Done on 2026-11-19: the camera's fade and flash ride the frame (same handoff).
   Files: `plot.scene.ts:3909-3950` (use the loading curtain or a frame flag instead of only `cameras.main`), or a fade in both 3D view components.
8. **Friend-plot signs are not drawn on the 3D camp.**
   Done on 2026-11-18 (#1542, "Lot signs on the owner's 3D camp").
   Files: `camp-3d-walk.service.ts` (`PlotFacts`), `plot.scene.ts:5743-5763`, `camp-3d-props.ts` (reuse `camp3dSignCard`).
9. **The bell does not rock in 3D** (sound only).
   Files: `plot.scene.ts:3803-3819` (publish ring events), `camp-3d-props.ts`, `view-3d/home/home-3d-room.ts`, reuse `lib/bell-sway.ts`.
10. **Flower beds do not sway in the 3D camp.**
    Files: `camp-3d-props.ts`, `camp-3d-flower.ts`, `camp-3d-materials.ts`.
    Done on 2026-11-19: every head node leans in the camp's wind, and the sprout leans whole
    (`camp-3d-flower-sway.ts`, `docs/handoffs/2026-11-19-flowers-3d-sway.md`).
11. **No room ambience particles in the 3D room.**
    Files: `view-3d/home/home-3d-scene.ts` (read `resolveRoomEffects(...).ambience` and `shared/config/room-effects.config.ts`).
12. **No resident mood idle animations in the 3D room** (for example Sleep).
    Done on 2026-11-19 (same handoff as gap 5).
    Files: `home-3d-overlay.service.ts` / `walk-frame.ts` (add an animation name), `plot.scene.ts:5809-5818`, `view-3d/home/home-3d-actors.ts`.
13. **Editor gaps.**
    - The camp's 3D view closes while the editor is open.
    - Friend-plot editing is refused in 3D.
    - Free-placement drag is not on the 3D pointer.
    Files: `camp-3d-walk.service.ts:184-188`, `ui/home-editor/home-editor.component.ts:1578-1584`, `view-3d/home/home-3d-input.ts:458-477`, `home-3d-view.component.ts:1014-1016`.
14. **Animated furniture is frozen on its first frame in both 3D views.**
    Done on 2026-11-19 for cards and decals (same handoff); a box (the stove) still stands on frame one.
    Files: `view-3d/home/home-3d-art.ts`, `home-3d-layout.ts`, `camp-3d-props.ts`.
15. **Minor ones.**
    - Canvas taps do nothing in 3D walk (no tap to stand up, no visitor pointing cursor).
    - Walking input does not turn with a turned camp camera.
    - The `running` and `sitting` flags are never read.
      Done on 2026-11-19 (doc 77 §6, P1): both views read them through `walkActorPose` (`services/walk-frame.ts`). A running leader plays Walk at `BALANCE.walkerRunLegsTimeScale` (`PmdBillboard.setSpeed`). A seated leader holds Idle facing down and is drawn in front of its own seat (`PmdBillboard.clearDepthOf`, over `Home3dRoom.pieceBounds` / `Camp3dProps.seatBounds`).
    Files: `camp-3d-input.ts`, `home-3d-input.ts`, `camp-3d-actors.ts:40`, `home-3d-actors.ts:27`.

### Could not determine from the code
- Whether a seat model hides a seated billboard in 3D. Answered 2026-11-19: it could, since a billboard sorts at its feet nudged 0.35 towards the camera and a seat taller than that reached past it. Now a seated billboard's depth clears every point of its seat's drawn bounds, card, box or model (doc 77 §6).
- Whether 2D draws a separate run animation. Answered 2026-11-19: it does not. `HubWorldPlayer.playWalk` plays Walk faster by `BALANCE.walkerRunLegsTimeScale`.
- Whether scene sound effects definitely play while Phaser steps headless. It looks likely, because WebAudio playback does not depend on rendering, but I did not check it at runtime.

**Where the 3D views are ahead of 2D.** These are not gaps:
- Lamps in the 3D room.
- The window's day/night in the 3D room.
- Biome snowfall, cloud sea and light column in the 3D camp.

**Sources.** `docs/handoffs/2026-11-18-furniture-follow-ups.md` already says the glow, sway and ring are 2D only. `docs/handoffs/2026-11-18-flowers-v2-in-play.md` and `docs/handoffs/2026-11-18-flowers-3d-poses.md` cover only the 3D camp's flower models.
