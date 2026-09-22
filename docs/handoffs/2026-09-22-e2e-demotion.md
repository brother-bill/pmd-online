# Handoff — 2026-09-22, the e2e suite down to what needs a browser

| repo | branch |
|---|---|
| `apps/pmd-online` | `fleet/job-1069` |

**98 Playwright tests in 54 files → 52 in 31** (`npx playwright test --list`
from `e2e/`). The ticket counted 92 and aimed for ≤55; its named list alone
removes ~34 and would have left ~63, so twelve more tests that fail the same
test ("does this assert something only a browser has?") went too. They are
listed separately below so they can be argued with.

The rule now written into `CLAUDE.md`: engine state and store state are unit
specs with the same seed; layout is the two probes in `ui-scale-probe.spec.ts`;
only `landing-round-trip` walks a route, everything else warps, and the routes
it skipped are proved standable in `src/testing/station-reach.ts`.

## Kept deliberately

- **`turn-pacing-probe`.** Its stall tally counts `awaitAnimation` awaits the
  2s bound cut short, and what it proves is that the real completion callbacks
  fire in a live round: tween `onComplete`, the `delayedCall` safety net in
  `EnemyEntity`, sprite `animationcomplete`, `DungeonPlayer.onTurnActionComplete`.
  Those run on Phaser's own loop with real atlases. Under jsdom the phaser stub
  decides what `tweens.add` does, so a zero-stall result there would only prove
  the stub. `turn-pacing.spec.ts` already covers the counter itself.
- **`dungeon-run`**, now ONE test: it clicks the real screens into Tiny Woods
  (`TURN_PACING_RUN_SEED`), asserts the entry and the IndexedDB quicksave,
  then takes three keypress turns (`turnNumber` +3, the floor clock moved,
  the run still live).
- **`square-river`** is unchanged. It never walked; it reads the river's
  sprites, which needs a running game.

## Code changes that came with it

- `PlotScene` now overrides `DistrictScene.openStation`. The anchor switch
  that `interact()` ran (door / sign / pond / wares) moved into `openAnchor`,
  so `__pmdTestApi.openDistrictStation('wares')` runs the plot's own E-key
  handler. Before this it was the base class's no-op, and the merged wares
  spec would have had to open the counter through the hub's hook instead.
- `DungeonScene`'s home-bag → run-bag carry moved out of `initTurnSystem`
  into `core/scenes/dungeon/carry-bag.ts` (`carryBagIntoRun`), so
  `loot-return.spec.ts` drives the real carry rather than a copy of it.
- `e2e/helpers/boot.ts`: `bootToHub` is `openApp` + a new `playFromMenu`,
  which the phone probe uses after measuring the menu.

## Traceability: every deleted e2e assertion

"new" means added in this change; "existing" means it was already there.

### Dungeon turn engine

| e2e spec › assertion | unit spec › test | |
|---|---|---|
| status › `applyStatusToPlayer('poison')` lands; log "Charmander was poisoned!"; snapshot carries it | `status-engine.spec` › "poison sticks, says so in the log, and reaches the HUD snapshot" | new |
| status › chat `.message` aria-label is the line | `chat-widget.component.spec` › "prints combat and chat into one quiet log…" (+1 expect) | new |
| status › HUD chip "Poison" | `dungeon-status-panel.component.spec` › "a poisoned leader gets a Poison chip" | new |
| status › a second major status is refused | `status-engine.spec` › "a second major status is refused while poison holds"; "allows only one major status at a time" | new + existing |
| status-badges › nothing drawn before a status | `status-badge-rig.spec` › "draws nothing over a head with nothing wrong with it" | new |
| status-badges › sleep lands | `status-engine.spec` › "sleep sticks on an unafflicted leader and reaches the HUD snapshot" | new |
| status-badges › `sheet:icon:Sleep.None`, visible, alpha > 0, anim playing | `status-badge-rig.spec` › "sleep puts one visible, playing Sleep.None badge over the head" | new |
| status-badges › the strip has more than one frame | `status-badge-icons.spec` › "draws only one-row, square-framed, animated strips" | existing |
| status-badges › chip "Sleep", img `Sleep.None.png`, `alt=""` | `dungeon-status-panel.component.spec` › "a sleeping leader gets a Sleep chip…" | new |
| status-badges › one status, one badge across ticks | `status-badge-rig.spec` › "one status, one badge — re-sending the same row every tick adds nothing" | new |
| confusion › the leader moves at all | `confusion.spec` › "an unconfused press steps onto the pressed tile" | new |
| confusion › redirected steps in 20 (seeded); "is confused!" | `confusion.spec` › "a confused leader is sent somewhere other than the pressed direction"; "a redirected press steps onto the REDIRECTED tile" | new |
| confusion › (implicit) a wall or a hold spends the turn | `confusion.spec` › "a redirect into a wall spends the turn holding"; "a 'hold' roll spends the turn standing still" | new |
| confusion › (implicit) the redirect reaches the input layer | `confusion.spec` › "wires the hook through to the Phaser input layer" | existing |
| friendly-fire › Surf slot `hitsAllies`, `alliesInBlast > 0` | `friendly-fire.spec` › "tags Surf and counts the partner…" | new |
| friendly-fire › row says "hits allies"; the confirm asks; Cancel spends no turn | `dungeon-ground-menu-friendly-fire.spec` › "tags Surf "hits allies" on its row…"; "asks first when a teammate is in the blast…" | new |
| trap-step › `placeTrap` lays it; the leader steps on and springs it; log "Mud Trap" | `trap-effects.spec` › "the leader stepping onto a laid Mud Trap springs it…"; "a committed leader step springs the trap underfoot (engine loop)" | new |
| trap-step › `trapSpriteAt` is true | `trap-draw.spec` › "TRAP_TRIGGERED puts the trap's own sprite on that tile"; "springing it again does not stack a second sprite" | new |
| floor-advance › floor 1 live; a keypress moves the leader | `dungeon-run` smoke | kept |
| floor-advance › floor 2, run active, the new engine prompts again, `endReason` null | `core/scenes/dungeon/floor-advance.spec` › "tears floor 1 down without ending the run, and floor 2's engine prompts for input"; "is exactly what stop() would break — the guard can tell" | new |
| floor-turn-limit › a live floor has a clock, and a step moves it | `floor-turn-limit.spec` › "a fresh engine runs the shipped clock…"; the smoke's `floorClock()` checks | new + kept |
| floor-turn-limit › the HUD banner says "windy" | `dungeon-floor-banner.component.spec` › "puts the last wind warning up as a polite status, in words" | new |
| floor-turn-limit › the log's windy line | `floor-turn-limit.spec` › "prints each warning exactly on its threshold…" | existing |
| floor-turn-limit › still live after the warning | `floor-turn-limit.spec` › "a warning is only a warning — the run is still live after the last one" | new |
| floor-turn-limit › the limit ends the run as a defeat; "blew you out" | `floor-turn-limit.spec` › "ends the run as a defeat on the limit turn, and stops the engine"; banner › "says the eject in words too" | existing + new |
| floor-turn-limit › "You were defeated" screen | `dungeon-defeat-dialog.component.spec` › "a wind eject puts up this same modal…" | new |
| ally-tactics › the default order is 'together' | `party-orders-store.spec` › "an ally with no order given reads as the default" | existing |
| ally-tactics › Party → Tactics listbox → "Wait there", `aria-selected`, stored, Esc | `dungeon-ground-menu-party.spec` › "\"Wait there!\" chosen in the listbox is the order the store now holds" | new |
| ally-tactics › the order reaches the ally AI | `ally-tactics.spec` › "the engine's AI context answers with the store's order, per ally" | new |
| ally-tactics › holds while the leader walks 4 tiles; released, closes in | `ally-tactics.spec` › "'Wait there' holds while the leader walks four tiles off; 'together' brings it back" (≤1 tile; the e2e allowed ≤3) | new |
| ally-tactics › an unknown order is refused | `ally-tactics.spec` › "an order that does not exist is refused…" | new |
| ally-tactics › switch refused with no run | `leader-switch.spec` › "refuses with 'no-run' on no live run" | existing |
| beam-vfx › Thunder_Shock asks for its sheet with a Lightning fallback | `beam-vfx.spec` › "asks for its own sheet first, carrying the Lightning fallback…" | new |
| beam-vfx › `usedFallback`, resolved Lightning, drawn | `beam-vfx.spec` › "renders the Lightning beam, reported under the beam's key…"; `beam-fallback.spec` | new + existing |
| beam-vfx › Thunder_Shock is absent from the live CDN manifest | **not asserted.** A precondition about the asset host, not the code, and there is no committed particle-manifest fixture; the new test's comment says so | dropped (explicit) |
| beam-vfx › Ice Beam is a line from the caster's tile | `beam-vfx.spec` › "one line cast, starting on the caster tile…"; `pmd-beam-moves.spec` | new + existing |
| beam-vfx › floor-entry Column_White lands on the leader | `floor-advance.spec` › "drops a Column_White straight down onto the tile the leader landed on"; "gives every local ally its own column…" | new |

### Bag, items, run state

| e2e spec › assertion | unit spec › test | |
|---|---|---|
| bag-stacking › 120 Oran Berries → [99, 21], total 120, 2 slots | `turn-system/bag-stacking.spec` › "overflows past the cap into a NEW stack" | existing |
| bag-stacking › bag cap > 2 | `save/bag-stacking.spec` › "charges a 120-berry row two slots" (+1 expect) | new |
| bag-stacking › Items menu shows ×99 and ×21 rows | `dungeon-ground-menu-bag.spec` › "shows 120 Oran Berries as two rows…" | new |
| bag-stacking › a Sticky Trap sticks exactly one stack | `turn-system/bag-stacking.spec` › "glues exactly one of the two stacks" | new |
| bag-stacking › stuck row: name, the word, `aria-disabled`, clickable, no submenu, "stuck to your bag" | `dungeon-ground-menu-bag.spec` › "marks the stuck row in WORDS…" | new |
| dungeon-give › the carried Power Band is in the run bag | `loot-return.spec` (drives `carryBagIntoRun`) | new |
| dungeon-give › Tab → Items → Give → (you) | `dungeon-ground-menu-bag.spec` › "bag → Power Band → Give → (you) submits the give" | new |
| dungeon-give › equipped, attack +10, out of the bag | `give-held-item.spec` › "…equips the Power Band" | new |
| loot-return › entry empties the home bag into the run bag | `loot-return.spec` › "items carried in are back in the bag after a live exit"; `save/bag-stacking.spec` › "carries the whole bag into a run" | new + existing |
| loot-return › the Escape Orb ends the run as 'escape' | `item-registry-effects.spec` (escape kind → `endReason 'escape'`) | existing |
| loot-return › results say "brought home"; "Return to town" goes home | `expedition-results-dialog.component.spec` › "lists the carried supplies as brought home"; "Return to town closes the results"; `loot-return.spec` (`changeScene` once) | new |
| loot-return › home bag oran 3 / apple 2, nothing to storage | `loot-return.spec` (the scene's real `RETURN_TO_HUB` settlement, real SaveService) | new |
| run-state › none on a fresh install; a reload restores dungeon/seed/floor/belly/bag/status; clear → none | `database/run-state.spec` › "a quicksave survives a reload…" | new |
| run-state › awaiting-rescue + job id survive; a later save overwrites | `database/run-state.spec` › "the awaiting-rescue freeze round-trips…" | new |

### Visual and scale probes (16 tests → the 2 in `ui-scale-probe.spec.ts`)

P-D is the desktop probe (2560×1440, shared page). P-P is the portrait phone
(390×844, cold boot, `isMobile`/`hasTouch`).

| e2e spec › assertion | where now | |
|---|---|---|
| canvas-rendering › canvas visible, non-zero (+2 `test.skip()` placeholders with no assertions) | P-D / P-P canvas rect | probe |
| proportional-rendering › the canvas grows uncapped; the HUD box grows with it | `ui-scale.config.spec` › "lets the canvas fill its container, uncapped"; "sizes the design box to cover the container"; P-D | new + existing |
| proportional-rendering › scale tracks up to 1920, splits above it, 4K under the ceiling | `ui-scale.config.spec` › "tracks the container above the floor"; "splits a container bigger than the canvas"; "zooms CDK panes…" | existing |
| proportional-rendering › the canvas and the HUD box agree; the published magnification = the model | `proportional-rendering.spec` (unit) `boxesAgree`; P-D and P-P | existing + probe |
| main-menu-fit ×4 › both panels drawn, zero overlap, on screen, ≥4 options inside the region, ≥24px tall | P-P (390×844); `ui-scale.config.spec` › "lays the main menu out as one flex column" and the tap-target tests | probe + new |
| dialog-focus-ring ×3 › focus in the pane; solid `--pmd-gold` ring ≥2px, negative offset, unclipped; the cursor moves | P-D (the log dialog, the nested-scroller worst case); `dialog-focus-indicator.spec` (gold token, inset, focused control) | probe + existing |
| mobile-dialogs › shop / storage / bank frames inside a portrait and a landscape phone | P-P (shop); `ui-scale.config.spec` › "caps every dialog frame at the real viewport"; "undoes the pane zoom exactly" | probe + new |
| mobile-dialogs › portrait dungeon HUD: status panel, minimap, party rail >60×18 and on screen | P-P, second half (enters Tiny Woods at 390×844) | probe |
| chat-widget-scale › pill in the square, solo aria copy, Y opens, live field, describedby | `chat-widget.component.spec` (pill, Y/Esc, live field); `hub-solo-chat.spec` › "names the solo state on the pill"; "describes the solo field" | existing + new |
| chat-widget-scale › Start Party → Play Together → Create → code → Close | `chat-widget.component.spec` › "routes to Play Together"; `party-dialog.component.spec` | existing + new |
| chat-widget-scale › send: bubble over self, composer closes, logged once, pill returns | `chat.service.spec` › "sends: log line in, bubble over self"; `chat-widget.component.spec` › "sends, closes the composer"; "a solo line lands in the log" | existing |
| chat-widget-scale › 6 texts ≥12px at 1× and 1.5×, 1.5× really 1.5×, the field inherits the font | `ui-scale.config.spec` › "magnifies the chat widget from --ui-magnification" plus the new ≥12px / 1:1 / one-host-font tests; P-D computed host font | existing + new |
| chat-bubble-crispness › log line from self, kind `t`; bubble text | `chat.service.spec` › "sends…" | existing |
| chat-bubble-crispness › at the player's x, y−26; rastered at the camera zoom; one texel per pixel; whole-px edges; world text sizes | `hub-solo-chat.spec` › "anchors 'self' to the walker"; `speech-bubble.spec` › "rasterises at the camera zoom" and the whole-pixel tests; `canvas-text.spec`; `chat-bubbles.spec` | new + existing |

### Hub walks and the Kecleon pair

| e2e spec › assertion | where now | |
|---|---|---|
| landing-pond-reach › the Landing mounts a pond | `landing-round-trip`; `district-station-reach.spec` › "map ships the station list" | existing |
| landing-pond-reach › not offered from the spawn; the spring on the way; the pond at the pier end; clears 120px back; back again | `district-lane-reach.spec` › "names the spring … then the pond"; `district-station-reach.spec` › "offers all three … the pond from the pier"; `district.scene.spec` (`nearestWithin` outside the radius); `landing-round-trip` now checks the prompt ≠ pond before its walk | new + existing |
| landing-pond-reach › E opens "Whiscash Pond" | `landing-round-trip` (now also by accessible name) | new |
| guild-grounds-round-trip › spawn → north road → exit, walked | `hub-station-reach.spec` › "walks from the spawn to the north road and up into it" | new |
| guild-grounds-round-trip › south lane → cross lane → the dojo, prompt up | `district-lane-reach.spec` › "walks up the south lane … to the dojo, prompt up" | new |
| guild-grounds-round-trip › back off the plaza through the 48px gap into the road home | `district-lane-reach.spec` › "walks back off the plaza … into the road home"; "lands arrivals already inside the road home" | new |
| guild-grounds-round-trip › arrive at spawn-south, zoom 3; Marowak → dojo dialog; home to spawn-north | `guild-grounds-round-trip` (warped in with `enterNorth`, dojo via `openDistrictStation`) | kept |
| plot-round-trip › walking away moves >8px without leaving | `terrain-station-reach.spec` › "arrival can walk west … road home" | existing |
| plot-round-trip › holding toward the exit reaches the square | `plot-round-trip` (`walkIntoExit`); `terrain-station-reach.spec` › "holding the road-home key … crosses into the hub rect" (7 camps) | kept + new |
| plot-wares › the square lost `wareshop`; the plot mounts `wares`; a buy lowers money | `wares-shelves` (merged); `hub-station-reach.spec` › "leaves Meowth …" | kept + existing |
| plot-wares › walk to the stall, prompt says wares | `terrain-station-reach.spec` › "forest … the walk plot-wares took ends at the stall, prompt up"; "every walk-up point is OFFERED …" | new |
| plot-wares › E opens the wares counter | `wares-shelves` via `openDistrictStation('wares')`, which is now `PlotScene`'s own handler | kept |

### Beyond the ticket's list (to reach ≤55)

| e2e spec › assertion | where now | |
|---|---|---|
| rps ×3 › tell and three labelled throws; a set to a decision in a live region, two `hand-text`, "Again"; arrows reach a throw and Enter plays | `rps-dialog.component.spec` (real `DialogService`) › "opens on the opponent's greeting, their tell, and three throws"; "plays a full set…"; "announces the round in a live region…"; "announces the set result…"; "offers another set…"; "walks the throws with the keyboard and plays the focused one"; "names every throw…" | existing |
| app-loads ×2 › title "pmd-online"; something visible | `app.component.spec` › "ships an index.html titled pmd-online that mounts app-root"; every cold boot's `openApp` waits for `app-root` + the hook | new |
| mission-board › 8–12 missions, the same ids across a reload | `pmd-contracts.spec` › "generates a deterministic 8–12 mission board per date" + the golden | existing |
| emote-wheel › a fresh save owns the starter six, six slots filled | `emote-slots.spec` › "fills a fresh wheel with the free starters…"; "gives a brand-new save exactly the starters…"; `emote-registry.spec` › "gives a brand-new save six free emotes…" | existing |
| emote-wheel › the "pad" test (it only called `playEmote`) | `emote-wheel.component.spec` › "completes the whole loop on the pad alone"; the keyboard test's bubble | existing |
| emote-wheel › a slot set and cleared reads back | `emote-slots.spec` › "clears a slot with null"; "round-trips through the stored string…" | existing |
| emote-wheel › Esc sends nothing and releases the walker | merged into the surviving keyboard test; `emote-wheel.component.spec` › "Esc cancels…" | kept |
| emote-wheel › anim emote + unowned refusal (two tests) | merged into one surviving test | kept |
| furniture-anchoring › the yard statue: feet-anchored, 32 wide, at the grid cell, ambient band | `yard-set.spec` › "draws the piece the player placed, at the yard origin"; "sits in the hubs ambient band, sorted by row"; the scene drawing a yard piece at all is `base-terrain` (`yard.placed > 0`) | existing |

## Found on the way (not fixed here)

- **Chat help text under 12px on narrow phones.** `.chat-help { font-size:
  0.85em }` has no floor, so below 434px wide it drops under the widget's own
  12px minimum: 11.9px at 390, 11.0 at 360, 9.8 at 320. The likely fix is
  `max(12px, 0.85em)`. The new ui-scale unit test stops at 434px wide and
  says why.
- **An Escape Orb exit may be headed "Dungeon cleared!".** `results.outcome`
  defaults to `'clear'` and only the defeat branch changes it. Nothing new
  asserts either way.
- **Duplicate `track` keys in the results dialog.** `@for (… track
  entry.itemId)` gets two rows with the same id when stuck items come home
  (oran 4 + oran 2), which triggers Angular's dev warning.
- **Hard-coded English**: the friendly-fire confirm text
  (`friendly-fire-confirm.ts`) and "· hits allies"
  (`dungeon-ground-menu.component.ts`).
- **`large-sprite-reach.spec.ts` calls `test.setTimeout(150_000)`**, which
  `CLAUDE.md` forbids. Left alone because it is outside this change.
- **`landing-round-trip` overshot a waypoint** on its return leg (off by 24,
  bound 20) during a 4-worker local run, while three other tests were booting
  alongside it. It passed alone. It's the one walking spec left, so keep an
  eye on it.
- **Test-api hooks with no e2e caller now**, all left in place:
  `applyStatusToPlayer`, `placeTrap`, `trapSpriteAt`, `grantRunItems`,
  `runBagSlots`, `stickRandomItem`, `saveRunState`. The helper `atPlayerPhase`
  in `boot.ts` was already unused before this change.
