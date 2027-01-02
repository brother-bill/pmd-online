# 69 — The dungeon HUD and the Dungeon Gate, after the owner's two references

<!-- doc-followups-baseline: 2 -->

_Provenance: written 2026-11-03 in an operator session, from the owner's
brief the same day (quoted in §0) and doc 68 §0's "UI" line, which names
this doc. **Design + implementation spec, written before the build** (what
was built, and how it deviated, is in §11's tables). The owner's words
are marked **Owner**; every other decision is this planning run's and is
marked **Proposed**, so a later reader does not mistake it for an owner
ruling (README's provenance rule). Four questions only the owner can answer
are in §13. File:line references were read on 2026-11-03 at pmd-online
`98077de7`; lines drift, so open the file before trusting one._

**Status 2026-12-20: built.** §13 was answered on 2026-11-03. Phase 0
(F1-F6), the HUD (H1-H10), the gate (G1-G9) and Phase 3 (R1-R4) were built
on 2026-11-03, and the owner's second playtest round (H11-H19, G10, G11,
U1) on 2026-11-04 (each marked in §11, deviations noted there). G7's
thumbnail art is staged, not uploaded yet (§14).

**2026-12-12: the gate's approved concept** (owner, #6365) is written into
§4 [K]–[Q] and §6.2's gate keys: no armed state, Enter! on the cursor's
place, a phone's pinned back bar, the rail down to Story, Free Exploration
and Events, a region strip, a story line heading or picker, two badges a
row and a detail that opens by section. **Built the same day** under #6365
(#6440 the region strip, #6441 the story picker, #6442 the detail by
section, #6443 fewer things at once). This doc owns that design; the build
tickets do not edit it.

---

## §0 The brief

**Owner (2026-11-03), verbatim:**

> "The 'image1' image is the in dungeon UI I would like to make similar.
> Having a bottom bar with a UI portrait of the pokemon you are, with its
> moves and items on the right, and other settings/icons/toggles to click on
> would be really nice. The minimap preview being in the top right. Partner /
> multiplayer players appear as portraits with their improved UI/health bar
> that is also collapsible. And the dungeon chat being in the bottom left,
> also collapsible, but the UI text should be more colored and bolded and
> makes it easy to see what is going on."

> "The other image ('dungeongate-ui'), is an example of how we can improve
> the UI for dungeon gates (use more icons/portraits of pokemon instead of
> just plain text). A left side section with 'Featured', or 'Story - Chapter
> X / Act x', Free Exploration, Base Camps, Events, Raids. We can have all
> that on the side since they might not all be map nodes anymore. Then also
> async loading the local wildlife for a dungeon (only show the common
> pokemon, uncommon, rare, and very rare would remain question marks until
> you complete that dungeon for the first time). Showing the requests in a
> list for the place is a good idea too."

> "Region visits should be distinguishable icons/animated svgs in the
> dungeon gate/menus where its used."

> "Creating a new dungeon gate map to more connect with the story would make
> sense too."

Context the brief leans on: doc 68 §1 (four acts, regions per act) and §5
(region visits: the gate gets **Visit [region]** per region node, each region
map is a `DistrictScene` and a Zosma world room, party status shows where
each member is).

### The two references

The owner supplied two screenshots on 2026-11-03. Where they came from was
not recorded, so they were treated as third-party and taken out of the
repository on 2026-11-25 (epic 74). This is what they showed, as layout
only. Later sections say "the HUD reference" and "the gate reference" for
these two descriptions.

**The HUD reference** (a wide desktop frame, a dungeon floor filling it):

- *Top left:* a small leader card. The portrait, the name, a level pill, one
  HP bar and `HP / max`, with a chevron tab under it that folds the team.
- *Top center:* one pill, `Floor 1/3 · Turn 44`.
- *Top right:* the minimap in its own dark panel, explored rooms and
  corridors only.
- *Bottom left:* the message log, five lines, newest at the bottom with a
  caret beside it, Pokémon names bold, with a fold chevron above its top
  edge.
- *Bottom center to right:* one bar along the bottom edge. From left to
  right: a round portrait with an HP ring and `HP / max` under it; the
  name, a level pill and a status pill (Poisoned); EXP and Belly as two
  thin labeled bars with their values; four move cards (a number badge,
  the move name, a type pill, the target such as Front or Self, the
  category and power, `PP / max`, and a row of PP pips), the fourth slot
  empty; then a 4×2 grid of quick item slots; and at the far right two
  round buttons, the bag and a menu.
- *Above the bar's left end:* four small round icon buttons (map, view,
  team, target).
- *Above the bar's right end:* a requests card, `REQUESTS 0/3`, with its
  key hint and one line of text.

**The gate reference** (a large centered pane over the dimmed town):

- *Header:* a compass icon, the title "Set Out Exploring" and a one-line
  subtitle; on the right a difficulty switch (Easy, Normal, Hard, with a
  short caption beside it), a "Requests taken 0/3" counter and a round
  close button.
- *Left rail:* category tiles with an icon, a name and a one-line status
  (Featured "Pick up here", Story "Chapter 1", Free Exploration, Sanctuaries
  and Spin-offs "Coming soon", Events "Open"), and a filter box at the
  bottom ("Places with notices").
- *Middle list:* grouped rows (Featured, Requests on the board, Coming
  soon), each row a thumbnail or portrait, a small colored kicker
  (Continue the story, Event, the sanctuary's owner), the place name, a
  meta line (chapter, floors, level range) and a pill on the right (a
  notice count, Ongoing, Coming soon). Locked rows show a padlock.
- *Right detail pane:* a banner of the place with a category tag and a
  "Current chapter" tag, the place name large and its chapter line; three
  stat tiles (floors, wild level range, team level cap); "Local wildlife"
  as portrait rows by rarity (Common, Uncommon, then Rares and Very rare
  shown as "?"); flag chips (Recruiting possible, a Monster House may be
  here, the story moves on when you clear it); and "Requests for this
  place" as rows with their state on the right.
- *Footer:* "Setting out" with the bag state and one line on what fainting
  costs, the team as small portrait cards, and on the right a Play
  Together button beside the large primary button (Leave).

They are references for **layout and information density**, not art to copy
pixel for pixel. Our panel family (`--dhud-*`, `_dungeon-hud-chrome.scss`),
our font and our focus ring stay.

---

## §1 Goals

1. **One glance tells you how you are doing.** Your face, HP, belly, EXP,
   status and four moves are in one bar at the bottom, always visible,
   without opening a menu.
2. **Your team is faces, not text.** Partner, recruits and multiplayer peers
   are portrait cards with real HP bars, statuses and (for peers) where they
   are. The group folds to a compact strip.
3. **The log reads like a fight, not a terminal.** Names bold and colored
   by side, numbers bold, a tone glyph per line. Color adds; it never
   carries the meaning alone.
4. **The gate shows places, not rows.** A category rail (Featured, Story,
   Free Exploration, Base Camps, Events, Raids), a list with thumbnails and
   portraits, and a detail pane with the local wildlife, flags and the
   place's requests.
5. **Discovery is a reward.** Rare and very rare wildlife stay "?" until the
   first clear.
6. **Regions are recognizable at a glance** wherever they appear: an
   animated SVG icon per region, the same icon in the gate, the map, the
   party cards and the loading card.
7. **Nothing regresses for keyboard, pad, touch or screen readers.** Every
   new panel has a focus order, a pad path and a spoken name. WCAG 2.2 AA.
8. **Mergeable in small pieces.** Each ticket in §11 lands on its own and
   leaves the game shippable.

**Non-goals.** No change to combat, damage, the turn system or RNG
(`combat-replay.golden.spec.ts` stays bit-identical). No new party editor in
the gate (doc 59 §3.1: the party is edited at Chansey). No rebuild of the
world map's graph (doc 41 §2 stands); §9 adds a story layer over it.

---

## §2 What exists today (the inventory this spec builds on)

### 2.1 The HUD

| Piece | Today | Where |
|---|---|---|
| Root overlay | `app-dungeon-hud-overlay`, design space inside `.overlay-wrapper`; grid `'leader leader rail' / 'map banner rail'`, rail 260px (200px phone) | `features/dungeon/ui/hud/dungeon-hud-overlay.component.ts:15`, grid `:108-124`; mounted at `shell/phaser-game/base-ui/base-ui-overlay.component.html:7` |
| Leader strip | floor plate, name + level, HP meter, belly meter, weather/status chips (icon + text), ally HP pills under it. **No portrait, no EXP bar** | `dungeon-status-panel.component.ts:21`, chips `:49-59`, ally tray `:62-86` |
| Meter | `app-dungeon-hud-meter`, tones `ok/warn/low/belly`, host `role="img"` + aria-label | `leader-panel/hud-meter.component.ts:37`, tones `:8-18` |
| Minimap | Angular 2D `<canvas>`, 6px/tile, max 600×400, **top-left** under the strip, no size toggle | `dungeon-minimap.component.ts:126`, consts `:19-21`, markers `:35-45` |
| Party rail | solo: turn banner + buffered action; MP: round banner, sync chip (`aria-live`), peer cards (badge, name, crown, mute, down chip, location, ping, HP meter). **No portraits, no peer status chips, no collapse** | `party-sidebar.component.ts:66`, peer card `:219-317` |
| Job tracker | `missionObjectives(): {label, done}[]`, labels pre-resolved by the scene. **No N/M count** | `dungeon-mission-tracker.component.ts:30`; store `dungeon-turn.store.ts:207`; published `features/dungeon/scenes/dungeon.scene.ts:10173` |
| Floor / turn | floor in the strip's plate only; `turnNumber` is in the store but **nothing renders it** | store `dungeon-turn.store.ts:133` |
| Message log | lives in the **chat widget**, a screen-space canvas sibling; `LogLine {key, params}` resolved at render time; one plain `<p>` per line, **no coloring**; `role="log"`, `aria-live="off"` | store `addMessage` `dungeon-turn.store.ts:421-424`; types `shared/lib/log-line/log-line.ts:30-39`; render `features/multiplayer/ui/chat/chat-widget.component.ts:284-294` |
| Move wheel | hold Q / LT / RT; four spokes with name and PP; casts through `DungeonActionService.submitAction`. **No always-on move cards** | `dungeon-move-wheel.component.ts:62`, cast `:527-533`; `MoveSlotSnapshot` `features/dungeon/lib/turn-system/entity-types.ts:787` |
| Ground menu | Tab/Esc/Start/X; pages main, moves, items, throw, party, tactics, more. **No item quick slots** | `dungeon-ground-menu.component.ts:190`, toggles `:1080-1099`, `:1174-1196` |
| HUD dock | `app-hud-dock`, screen space, bottom-right desktop / top-right on a touch screen on its side while its touch buttons are up (`TouchDeckService.corners`, 2026-12-23); its start lane, the chat's, is bottom-left / top-left the same way | `shared/components/overlays/hud-dock/hud-dock.component.ts` |
| Touch deck | shoulders, Start, stick (or the D-pad, Settings → Controls), face diamond into `virtual-pad.ts` | `features/dungeon/ui/touch-controls/touch-controls.component.ts:39` |
| Folding | only automatic: `PhoneLayoutService.hudFolded` (phone, cutscene); the chat's resting/idle fade. **No player-facing collapse, no persisted HUD prefs** | `features/dungeon/services/phone-layout/phone-layout.service.ts:34`; prefs `core/services/ui-settings/ui-settings.service.ts:9-19` |

Input today: arrows/WASD move, Space attacks (`dungeon-player.ts:1252-1260`),
Z/C/R face (`shared/config/dungeon-grid/dungeon.config.ts:52`), Tab/Esc ground menu, hold Q
wheel, Enter chat. **No number keys, no item hotkeys, no log/map key.**
Rebinding exists (`shared/config/input-bindings.config.ts:25,427`,
`core/services/input/input-bindings.service.ts`) but has **no dungeon group**.
HUD panels are `pointer-events: none` and have no tab stops except the party
rail's buttons and the open chat log.

### 2.2 The Dungeon Gate

| Piece | Today | Where |
|---|---|---|
| Door | the square's gate station → `openDungeonSelect()` → `WorldMapService.open()`; step-on latch | `features/town/scenes/hub-world/hub-world.scene.ts:882`, `:3226`, `:3248-3274`; `features/town/scenes/hub-world/gate-step-in.ts:73` |
| World map | one node per region + Pit + Raid; activating a region docks the dialog beside it. **No "Visit region"** | `features/town/ui/world-map/world-map-overlay.component.ts`, `activate()` `:1643`, `openPanel` `:1664-1684` |
| Gate dialog | `DungeonSelectDialogComponent`, one list (`DungeonRow`, `GroupRow`, `SpecialRow`), info pane (facts, rules, story quests, party, bag), footer (under-level warning, accept story quests, Cancel/Enter, two-step `guardConfirm`) | `features/dungeon/ui/dialog/dungeon-select-dialog/dungeon-select-dialog.component.ts` rows `:74-160`, template `:242-574`, confirm `:1565-1620`; helpers `dungeon-entry-info.ts` |
| Confirm | Pit → `launchPit`, Raid → `launchRaid`, else `launchRun(def)` (SOS refusal, parked run resume, rescue seed, `startPartyRun` when in a party) | `hub-world.scene.ts:3264-3272`, `:3456-3493` |
| Categories / filters | **none**; only collapsible region/route groups | `:1280-1309` |
| Difficulty | **does not exist** (rank band words are cosmetic) | `shared/config/dungeon-registry.ts:350-359` |
| Party in gate | read-only `save.getParty()`; Play Together is Chimecho's | `:1436`; `party-dialog.component.ts:376` |

### 2.3 Region and story data

- `REGIONS` (10, ids `the-hometown-wilds` … `the-worlds-edge`) and `THREADS`
  (10 lateral routes): `shared/config/regions/regions.config.ts:133`, `:288`;
  `placementFor(id)` `:545`.
- World-map nodes, edges, node state, emblems:
  `shared/config/town/world-map.config.ts:27-176`, `:327`, `:344-371`;
  `WORLD_MAP_EMBLEM_KEYS` (12 stems) `:265`. The emblem PNGs (32×32) are
  **committed but not on the CDN** (doc 41, W2 art package); the game draws
  W1 placeholders.
- Campaigns: only `act1` and `square`
  (`features/story/lib/campaigns/index.ts`); a beat's `home` can name a
  dungeon (`features/story/lib/campaign.ts:43-87`); `StoryStateService.hasBeat`
  (`features/story/services/story-state.service.ts:136`).
- **No dungeon → act field.** Act bands survive only as comments over
  `DUNGEON_FLOORS` (`dungeon-registry.ts:167-182`, the old eight acts).

---

## §3 The HUD: layout, region by region

Mapped to the HUD reference (§0), as revised after the owner's
2026-11-03 playtest (the "2026-11-03 pass" notes below) and again after
the 2026-11-04 playtest ("round 2" notes, which win where the two differ).
Lengths are design-space px (1920×1080) unless a piece is a canvas sibling
(§7).

```
┌───────────────────────────────────────────────────────────────────────┐
│ [A] party panel ─────┐<  [B] Floor 2 · Turn 44          [C] minimap   │
│ │ ⟂ Exploring  (chips)│                                 ┌──────────┐  │
│ │ ──────◆──────       │                                 │          │  │
│ │ ▣ Turtwig  Lv 6     │                                 └──────────┘  │
│ │   HP ▬▬▬▬▬ 19/19    │                                 [D] REQUESTS  │
│ │   EXP ▬  BELLY ▬    │                                 │ 0/8      ˅ │  │
│ │ ──────◆──────       │                                               │
│ │  ▫ Bulbasaur Lv 6   │        [level-up panel, beside the leader]    │
│ │    HP ▬▬▬▬▬ 22/22   │                                               │
│ └─────────────────────┘                               [E] ◎ Face Z    │
│ ┌[F] Log ──────── ˅┐   ┌[H] moves 1–4 ──────────────◆[I] items ▢▢▢▢ [J]┐│
│ │ HP +3, Atk +2 …  │   │ 1 Tackle (type icon)│ … │ … │       ▢▢▢▢ 🎒 ≡ ││
│ │ Mira: hello      │   │ Normal · Front      │   │   │               ││
│ │[Quick][Enter…][➤]│   │ Physical 35  PP 35/35                       ││
│ └──────────────────┘   └─────────────────────────────────────────────┘│
└───────────────────────────────────────────────────────────────────────┘
```

**The family.** Every panel is `_dungeon-hud-chrome.scss`'s `panel-frame`:
a dark-blue gradient (`--dhud-panel-top` #18306b to `--dhud-panel-bg`
#0b1633), a 1px soft frame (`--dhud-frame-soft`), a 12px radius. **Round
2:** both ends are OPAQUE ("I don't like the transparency in this
container"), so a panel carries its own contrast over any floor; the TS
mirror is `DHUD_PANEL_BG` in `ui-colours.config.ts`. Sections inside a panel,
and the bar's cells, are split by `app-hud-divider` (`chrome.gem-divider`): a
gold hairline fading out at both ends with a small cut gem at its center
(`--dhud-divider`, `--dhud-gem`, `--dhud-gem-lit`, `--dhud-gem-shade`),
`aria-hidden`. Levels read in gold (`--dhud-level-text`, the `--pmd-gold`
primary). Bars (`bar-track`/`bar-fill`) and chips are fully rounded. No emoji
anywhere in the HUD: icons are `app-hud-icon` (inline 16-unit SVGs in
`currentColor`, always decorative, never carrying a meaning their words do
not). Every text color is held to 4.5:1 on the gradient's light end over a
white floor (`ui-colours.config.spec.ts`).

**Round 2 grid** (`dungeon-hud-overlay.component.ts`): areas
`party pill map / party banner map / party . requests / bar bar bar`. The
party panel is the whole left column; the requests card sits right under
the minimap; the bar row holds the Face strip over the move cards and quick
items. The log is not in this grid: it is the chat widget's, docked
bottom-left by the HUD dock's start lane.

### [A] Party panel, top-left (2026-11-03 pass: "one combined panel"; round 2: the team joins it)

The old "In combat"/"Exploring" banner, the weather and status chips and
the multiplayer rail are ONE panel. **Round 2** (owner, 2026-11-04: the team
"should move to the top left in the same container as in combat / status"):
the panel is `section#dhud-side-panel` (named `dungeon.hud.side.aria`), three
sections under gem dividers:

- `app-party-sidebar part="rail"`: a state line, icon + word,
  **Exploring** / **In combat** / **Down** (the down line says what revives
  you); multiplayer adds the round, whose turn, "Enemy near" and the sync
  chip, the host line (crown icon) and the Status / Co-op / Forfeit buttons;
  the leader's weather and status chips and the buffered-action chip.
  **Since 2026-12-29** (owner: folded, the chip's words broke to a few
  letters a line) the panel's own width (`@container dhud-side`) decides how
  a queued move shows. A computer's open panel has the chip. A folded one, and
  every phone's, has one square button beside the panel, under the fold tab:
  a dashed gold ring turning round the move's type or the item's icon, no
  text, the sentence in its name and tooltip. It covers no row and moves none.
- the leader's row (`app-dungeon-status-panel`, which was [G]): the
  largest face in a gold frame, the name row with the level in gold, the HP
  meter on one line (numbers printed; the fill solid, hatched or segmented
  with the step, WCAG 1.4.1), then EXP and belly in the same columns.
  **Since 2026-12-24** (owner, a player's request on Discord): HP and belly
  are the top vitals', and EXP is a light blue ring round the leader's face
  (`app-dungeon-hud-exp-ring`), open or collapsed, with the number under the
  name in the open panel ("651 EXP to Lv 26"). The ring's accessible name
  carries the number and describes the row's button, so HUD focus hears it
  collapsed too. It reads `xpToNextLevel`, the battle log's own reading: a
  first-clear-capped body fills toward its REAL next level, and level 100 is
  a full ring and "Max level". A level up starts a new ring rather than
  sweeping backward, and with reduced motion (OS or Settings) nothing moves.
  A dojo bout or a spar pays no EXP, so there is neither.
  **Partners too** (owner, the same day, on the pictures): every partner's
  face wears the same ring, a size down (`chrome.ringed-face`), open and
  collapsed, in its group and describing its button, named by the leader's
  line. No number is printed for them. A ring is drawn only where the EXP is
  really known: `isRosterMember`, set where the scene fields a roster ally.
  An escort's client and a story guest have none (nobody keeps their EXP),
  nor has a co-op teammate (presence carries no EXP).
  Pictures: `docs/design/previews/exp-ring/`.
- the teammates' rows (`app-party-sidebar part="team"`, only when there is a
  team): smaller faces, INDENTED so every HP bar in the panel starts at the
  same x (`$member-face-lead == $member-indent + $member-face` in
  `_dungeon-hud-chrome.scss`). AI allies first, then peers, as [A'] had them.

A tab flush on the panel's right edge (`.side-collapse`, a ghost
`libGameBtn` with `aria-controls="dhud-side-panel"` and `aria-expanded`;
`P` too) collapses it sidenav-style to a column of faces over thin HP bars
(340px open, 84px collapsed, design px). The readings stay in the DOM for a
screen reader. Remembered per device as `DungeonHudPrefs.partyCards`.

**A party of up to 8** (owner 2026-12-24: "it's not scrollable? how does it
look when doing a coop party with 8 players?"). It scrolled as one box, with
no bar on a phone, and took the round and the leader away with it; at the
largest text not one teammate was on screen. Since then the head (the round,
the leader, the fold tab) holds still and only the teammates' list scrolls:
the wheel, a finger, the drawn bar, or focus, which brings the focused card
into view (Up / Down, the d-pad). Before it scrolls the panel gives up room a
step at a time (`party-fit.ts`, measured by the overlay's `fitParty`):

| Step | Cards | Head | When |
|---|---|---|---|
| 0 | full | whole | up to 4 teammates (`BALANCE.partyFullCardsMax`) that fit |
| 1 | small: face, name, conditions as icons, HP bar | whole | over 4, or full cards would scroll |
| 2 | small | the round and the leader; host line, conditions and buttons follow the last teammate in the list | under 3 cards in view (`BALANCE.partyListMinRows`) |
| 3 | small | one line: whose move it is, the leader's face | still under 3 |

- The steps start again when the team, the fold or the room changes, and only
  go up in between, so a condition that comes and goes flips nothing.
- A small card leaves out the level, rank, seal, ping and mute. They are on
  the member's own page, in Connection and on their chat lines.
- A small card names where a teammate is when that is not here, on the name's
  line: "B2F" on another floor of this dungeon, else the full card's words.
  The line is one line high whatever it holds, so the card is never taller.
  The whole name comes first: a place with no room beside it is not drawn
  (`.small-who`), and is still read by a screen reader.
- The log under the column makes room for what the party asked for at its
  first step, never for what it fell back to.
- On a phone the column ends over the bar where the bar really stands, and
  starts under HP / Belly where they reach over it (`partyColumnSpan`).
  Upright, HP / Belly and the floor pill keep to the map's side. Sideways,
  the folded column runs down past L only where the lane beside L is wide
  enough for it (`--pmd-touch-edge-lane`).
- A long name is cut with an ellipsis and the level after it never is; on a
  phone a card starts at the panel's edge and its meter drops the word HP, so
  the bar is not a sliver beside "235/235".
- Before and after, 8 players, at four screens and two text sizes:
  `docs/design/previews/party-of-8/`, from `scripts/capture-party-panel.cjs`,
  which also reaches every teammate by each input and fails where one cannot.

### [A'] Team cards: folded into [A] (round 2)

The 2026-11-03 strip of teammate cards above the bottom bar is gone; its
cards are the third section of [A]. `party-sidebar`'s own fold went with it
(the panel's tab folds the whole panel).

### [B] Floor and turn pill, top-center

`Floor {{n}}/{{total}} · Turn {{t}}`, where `total` is `def.floors + 1`
(boss floor included). **2026-11-03 pass:** the total is shown only once
the local save has cleared the dungeon (`floorCountKnown` in
`features/dungeon/lib/floor-reveal.ts`, the gate's own rule); before that it
reads `Floor n · Turn t`. The tutorial's two floors are the whole of it and
always show their total; the Pit and raids never have one. `role="status"`
is **not** put on it (the turn changes every step; see §6.1).

### [C] Minimap, top-right (Owner: "The minimap preview being in the top right")

The existing canvas component in the top-right grid cell. Three sizes,
cycled by `M` / pad View (Back): **small** (default), **large**, **hidden**.
Persisted (§3.1). The toolbar's map button is gone (2026-11-03 pass); M is
the way.

**The other players** (owner 2026-12-26) are yellow diamonds, solid on their
feet and hollow when down, wherever on the floor they are; the Pokémon you
brought keep the yellow dot. The fill is the difference between the two, so
the diamond is one and a half tiles wide (`TEAMMATE_ARM`): at the fallen one's
old size its hole was a single pixel. They are drawn above items and stairs
and below you. Only the party is marked: never an opponent in a match, nor
somebody on the same floor number of another dungeon. A marker on ground you
have not walked shows nothing else there. The map's cursor stops on it as a
mouse can click it, and says "a teammate".
Pictures: `docs/design/previews/teammate-markers/`.

### [D] Requests tracker, right under the minimap (round 2)

The reference's "REQUESTS 0/3" card: a header `Requests {{done}}/{{taken}}`
plus the objective lines it lists today, collapsible (chevron, `J`). The
count is *objectives done / missions taken into this run*. With none taken
it says "No requests taken. The square's board has some." **Round 2:** it
moved from the right edge above the bar to right under the minimap (320px
wide, `.requests-slot`), because a scene's story box floats the speaker's
portrait up its right side, where the bottom-anchored card sat under it.
The chevron is its only arrow (owner 2026-12-27): a long list scrolls by the
wheel, a finger, its bar, or the keys from the chevron.

### [E] HUD toolbar: Face only (2026-11-03 pass)

"All the buttons aren't even needed … the Face button is helpful though."
The toolbar is one `aria-pressed` toggle, **Face in place**, at the right
end of the strip above the bar, still a `libRovingToolbar` named "HUD view"
(HUD focus mode's first group). Beside its word it draws the input that does
the same thing, ngx-ui's `lib-game-glyph` (it was pmd's own `app-input-glyph`
until audit LIB-04, 2026-11-10; PMD's look is in `styles.scss`): a **Z**
key cap on a keyboard (C and R also work; `aria-keyshortcuts="Z C R"`), the
pad's own top face button once a pad is in use (Xbox's yellow **Y**,
PlayStation's green △), nothing on touch. No conflicts:
the floor's `dhud.*` keys are digits, M, P, L, J and F6; Y is the move
wheel's up spoke only while the wheel is open. Turning the toggle on also
turns the leader to the nearest foe in sight, as the held key does
(2026-12-24, from player feedback); the right mouse button held never does,
because it faces the pointer. The glyph component is
reusable for any control that wants its key drawn.

### [F] Log + chat, bottom-left (2026-11-03 pass: "one panel")

The chat widget's dungeon transcript (chat and log are one transcript), as
ONE HUD panel docked in the HUD dock's start lane, resting **and** composing
(touch keeps its own corner):

- head: the word "Log" and, top-right, the **fold arrow** (newest line only /
  all; `L` too). No close button: Esc, pad B or sending puts the composer
  away and the panel stays.
- the transcript: scrollable with the wheel (the panel takes pointer
  events, and the scene only answers a wheel over the canvas,
  `features/dungeon/lib/wheel-target.ts`, so scrolling the log or Quick Chat
  never says "Your eyes won't pull that far"); a thin game scrollbar; no idle
  fade on a floor.
- footer: **the chat input**, always there: Quick Chat, the field ("Press
  Enter to chat"; a click or tap on it opens it too), the on-screen keyboard
  and send as small icon buttons. A sent line lands in the transcript.
- **Line styling:** §5.

**Round 2** (owner, 2026-11-04: "on the bottom left with a scrollwheel and
set height (should match the height of the bottom right container row
too)"): on a desktop floor the resting panel is exactly `chrome.$bar-height`
(156 design px) tall, converted to the widget's em (`design-em()` in
`chat-widget.component.ts`), so both bottom corners share one line at every
UI size. The word "Log" rides the top edge as a gold tab and the fold arrow
sits in the corner, so neither costs a row; the transcript takes what the
input row leaves and scrolls. Composing may grow it; folded it is the newest
line only. Touch keeps the end corner.

**As narrow as the player likes** (owner, 2026-12-31: "resized real small
instead of a high min width"; `panel-corner.ts`). One number is the least:
160 CSS px, or 4.5 of the panel's own em where that is more (162 px at
1920x1080, 324 there at the largest HUD size), so a line still wraps at words.
The town's chat is the same panel and follows the same rule.

| Panel's width | Head | Footer |
|---|---|---|
| wide | name, channel, handles, fold | Quick Chat with its word, field, keyboard, send |
| under the word's room | the same | Quick Chat's icon, field, keyboard, send |
| under 140 px + 4.5em (340 px by touch) | an icon for the channel, handles, fold | Quick Chat's icon, and one button that opens the composer |

- The open composer is at least that last width, wider than the log, and the
  log is its own width again when it closes. Where that does not fit beside
  the bar, the composer keeps off the bar.
- Only the player makes it that narrow: a menu in a wide log's way squeezes it
  to 12em at the most, and then moves it aside.

**In the corner.** A log dropped within 48 px of the bottom-left corner, or
sized where it rests there, stands in it (`PanelLayout.corner`): on the party
panel's left line and the bar's foot, up to 60% of the picture tall, with the
party panel stopping over it. The Resize grip stops at the bar. An arrow key
out of the corner is never pulled back.

### [G] Leader block: moved into [A] (round 2)

The 2026-11-03 bottom-bar block (a 96px portrait in a conic ring that was
the HP meter, numerals under it, name, level pill, mega and shiny marks, EXP
and belly bars) is now the leader's row of the party panel [A]. The
component keeps its name, `app-dungeon-status-panel`, so imports, specs and
the cover measure keep theirs. The ring is gone; the HP meter is a bar on
one line with the numbers printed. (Since 2026-12-24 a ring is back, for
EXP: see [A].) EXP stays light blue (`--dhud-exp`) and
belly burnt orange (`--dhud-belly`).

### [H] Move cards, bottom bar center

Four cards on a fixed five-row grid so every card's sections line up whatever
their text (2026-11-03 pass: "Physical · power" wrapping pushed the rest):
1. slot key, move name, linked mark (link icon);
2. type chip and range ("Front", "Self", "Room");
3. category and power (`—` when it has none);
4. `PP cur/max` and the state word (Sealed / No PP / Allies in range);
5. PP pips.

Rows never wrap (ellipsis; the key ring never clips). The bottom bar is ~15%
wider than before: cards are `width: 210px` (a width, not a basis, so the bar
sizes to them), giving to a 140px floor beside the log while the leader block
and quick items keep their size (about 170px each at 1080p). Click/tap or key 1–4 casts through `submitAction`; the wheel
stays. An empty slot is a dashed card that says "Empty".

**Round 2** (owner, 2026-11-04: "Physical/power and PP numbers should all
fit on the same row"; "fine if the cards are a little wider to make sure we
save on height"): THREE rows that never wrap, then the pips along the foot:
1. slot key, move name and the type's badge (`app-type-icon`);
2. the type and range words, plus any state (Sealed / No PP / Allies in
   range / Linked);
3. category, power and `PP cur/max` together.

Each card is tinted by its move's type (`typeTint` in
`type-colours.config.ts`: a faint body mixed into `DHUD_PANEL_BG`, a lit top
corner, a strong edge of the type's color down the left; held to AA by its
spec). The bar is shorter (`chrome.$bar-height`, 156px) and the leader left
it, so it is the move cards, a vertical gem divider, then the quick items
with Bag and Menu. The accessible name is unchanged (the whole card in
reading order).

**Sized by its left edge** (owner, 2026-12-31: "making the left edge
draggable [...] minimum of two abilities"; `bar-size.ts`, `BarSizer`). A
handle on the edge works as the log's do: drag it, or press it, then the
arrows, the d-pad or the stick; A or Enter keeps it, B or Escape puts it
back. The right edge stays, and so do the quick items, Bag and Menu.

1. The cards get narrower, down to 124 design px, the least a twelve-letter
   name is readable at. From the first step they are the compact card, whose
   name has a line of its own.
2. Three moves, then two, which is the least. Slots keep their numbers.
3. A button beside them ("More") opens the move wheel. The moves out of sight
   still work by their keys and buttons. When one of them is charging (its aim
   is held with it) or queued, the button says so in place of "More".

Only in the `roomy` and `cards` shapes (§7), never on a phone. The camera, the
notices, the wheels and the party panel read the bar's real box, so they
follow it.

### [I] Item quick slots, bottom bar right

Eight slots (2×4), **the player's own** since 2026-12-09 (#6105, D13, see
the last paragraph). Each is an `app-item-icon` with a count badge, and
slot n is pressed by Shift+n (`DUNGEON_ITEM_ACTIONS`). As first built they
filled themselves with the first eight *usable* stacks in the bag's own
order. Click/tap used it on the leader, and a throwable opened the throw
page.

**2026-12-04 (owner report: a slot used the item at once).** Activating a
slot (click, tap, Enter / Space / A on a focused slot, Shift+1…8) opens the
stack's action list, the same page the bag opens on that stack
(`DungeonGroundMenuComponent.activateQuickSlot` → `openItemActions`), with
the default action under the cursor: Use, or Throw for throw-only
ammunition. So the quick path is two presses (Shift+1 then Enter, A then
A); the A that pressed the slot in HUD focus mode does not also press the
row. Back (Escape, Backspace, B, the backdrop) closes to the floor, not to
the bag, and when the slot held focus (HUD focus mode) focus and the mode
return to that slot. A slot pressed from the floor never held focus, so
focus stays with the game. Settings → Controls → "Quick slots use
instantly" (`UiSettingsService.quickSlotsInstant`, default off) restores
the one-press use: Use on the leader, the "on whom?" picker where the bag
would ask, throw-only stacks open the Throw page. A stuck stack is refused
with the bag's reason either way, and the menu opens only on the player's
turn.

**2026-12-04 (owner: a bag with more than eight stacks had no way to reach
the rest from the bar).** The slots are a paged strip now: every usable
stack, eight to a page, with ‹ › at its sides (disabled at the ends) and a
"2/3" count. Shift+1…8 press the page on show. The keys, the wheel, a swipe
and LT / RT follow doc 86 §3-§4
([86-input-focus-standards.md](86-input-focus-standards.md)).

**2026-12-09 (#6105, owner-approved; D13, "Quick-slot pinning (v2)").**
The slots are eight the player fills from the bag, and nothing fills them
by itself. The pages went with the auto-fill (‹ ›, the "2/3" count, the
wheel and the swipe), on the reasoning that the Bag key (`dhud.bag`, I by
default) reached the rest. **Superseded on 2026-12-10**: the pages are
back, after the slots (below). Which item each
slot holds is `QuickSlotsService`, one string in the profile's synced
settings bag (`QUICK_SLOTS_SETTING`, no schema bump), read when the HUD
mounts on a floor; each cell is that item read against the bag
(`resolveQuickSlots`), so sorting the bag or using a stack never moves a
slot. The strip is one 4×2 roving toolbar (Up / Down move a row),
and every cell is a `libGameBtn`, pressed by click, tap, Enter, Space, A or
its key, whatever it holds:

- **Filled** ("Oran Berry, 3, Shift + 1"): the stack's action list, as
  above. A slot whose only stacks are stuck is filled too (🔒 in the
  badge, "Oran Berry, Stuck, Shift + 1"), and pressing it gets the bag's
  refusal.
- **Assigned, none left** ("Oran Berry, none left, Shift + 1"): the item
  dimmed with 0, `aria-disabled`. Pressing it says "No Oran Berry left."
  through the HUD announcer and opens nothing. The slot keeps the item,
  and fills again when one is picked up. ngx-ui's roving toolbar steps over
  an `aria-disabled` item, so the arrows and F6 skip such a cell; Shift+n
  and a click still reach it.
- **Empty** ("Quick slot 3, empty, Shift + 3. Choose an item", a dashed
  frame and a +): opens the bag in "choose for slot 3" mode
  (`DungeonGroundMenuComponent.chooseForQuickSlot`): the Items page titled
  "Choose for quick slot 3", where picking a stack puts it in the slot,
  says "Oran Berry is in quick slot 3." and closes to the floor. Back
  closes to the floor too, and either way focus returns to the slot when
  it held it (HUD focus mode).

Filling a slot from the bag: an item's action list ends in **Quick
slot…**, which opens a picker page ("Slot 1: Oran Berry" … "Slot 8:
empty", the item's own slot marked ▶, then "Remove from slot n" when it
has one). The cursor starts on the item's slot, else the first empty one.
Choosing a slot puts the item there, moving it if it sat in another and
replacing whatever that slot held; the result is said ("Oran Berry is in
quick slot 3." / "Oran Berry is out of quick slot 4."). Any item may be
assigned, throw-only ammunition and stuck stacks included (a stuck stack
through the choose mode, since the bag refuses to open its actions).

**2026-12-10 (owner playtest, a release blocker): the pages are back,
with the quick slots first.** Without them the bar could reach eight items
and no more. Page 1 is the eight quick slots, exactly as above (the same
cells, the empty and spent states). Pages 2 and on are the rest of the
usable bag, eight to a page, leaving out every item that is in a quick slot
(`restOfBag`: no stuck or empty stacks, berries, seeds and orbs first, the
bag's order inside each, as the strip ordered them before #6105). The pager
is the one #6105 took out, restored: ‹ › at the strip's sides (disabled at
the ends), a "2/3" count under the cells, the wheel, a sideways swipe,
PageUp / PageDown and the pad's LT / RT while focus is in the strip, and an
arrow off either end of a page, each turn said once ("Quick slots 1 to 8,
page 1 of 3", "Rest of the bag, page 2 of 3"). Doc 86 §4 has the keys.

- **Shift+n always presses quick slot n**, whichever page shows; the page
  is only what is drawn, and it stays where it was. A later page's cells
  have no key. They are pressed by click, tap, or focus and Enter / Space
  / A, and do what a filled slot does: the stack's action list, or the
  one-press use with "Quick slots use instantly" on. They are named
  "Pecha Berry, 2", and the toolbar's name says which page shows.
- **A quick slot wears its number** in its top-left corner, on the same
  chip as the count, so page 1 reads as the slots and a later page as the
  bag without relying on color.
- **The bag marks a slotted item** with its slot ("Slot 3", a gold-framed
  chip after the name, never color alone) and its row's name ends ", in
  quick slot 3". The choose-for-slot mode is the same list, so the mark
  shows where the player picks an item for a slot too. Players cannot tell
  seeds apart by icon (owner).
- **Focus:** a later page's stack pressed in HUD focus mode gets focus back
  when the player backs out of its list (that position of the page on
  show, or the nearest stack before it when the stack ran out). Shift+n
  pressed in focus mode while slot n is not drawn hands focus back to the
  cell that held it.

**Low on space** (owner 2026-12-27, §7): the eight are in the bar, or where
they do not fit behind one button, never both. In small room, a phone held
upright included, the slots that hold an item scroll in one slim row. On its
side the slim row never has room for the eight, so it has the button alone
(§7).

**Behavior (decided), #6105:** choosing a row of the picker goes back to
the item's action list, the cursor on Quick slot… (the question is
answered and the bag is still under it), rather than closing the menu; the
choose-for-slot mode closes to the floor, as the brief asks.

### [J] Bag and menu buttons, bottom bar far right

**Bag** opens the ground menu on its items page; **Menu** opens the main
page. **2026-11-03 pass:** Bag is disabled ("The bag is empty") while the bag
is empty, and the menu's Items row is grayed out the same way.

### The ground menu's main page (2026-11-03 pass)

Moves, Items, Party, Co-op, Options (then Rest, Mega, the tutorial skip when
they apply):

- **Wait** is gone (the only voluntary turn-pass; nothing else used the
  row). **Throw** is gone: choose the item, then Throw (its submenu is Use /
  Give / Throw; throw-only ammunition opens the Throw page directly).
- **Status** moved into **Party**: every member's submenu starts with
  Status. The leader and allies open the Status panel on that body; online
  teammates (listed after the team, "Name (Species)", "Online") open the
  co-op status screen, fed from their own presence.
- **Co-op Status** reads **Co-op**.
- **Unstuck** (the softlock rescue) moved to **Options**, shown only while a
  floor is live (`app-unstuck-row`): same run, same cooldown, same log line.
  Since 2027-01-02 it has a last step: when nobody on the team has any way to
  the stairs, it sets one of them down where there is one, for a turn
  (doc 10 §3.3).

### 3.1 Fold and size state

One new pref object, **Proposed** in `UiSettingsService`
(`pmd:ui-settings`), not the save (it is per-device, like UI scale):

```ts
interface DungeonHudPrefs {
    partyCards: 'expanded' | 'collapsed';
    log: 'expanded' | 'collapsed';
    requests: 'expanded' | 'collapsed';
    minimap: 'small' | 'large' | 'hidden';
}
```

Defaults: everything expanded, minimap small; on a phone layout the party
cards and log default to collapsed. Reads go through try/catch like the
other prefs. A HUD short of room (§7, "A big text size") starts with all
three collapsed and keeps its own choices (`SNUG_HUD_FOLDS`).

**Sizes** (2026-12-31). The log's place and size are `chatLayout`; the move
bar's width is `hudPieces['move-bar']`, one map by piece id
(`hud-piece-prefs.ts`) that another HUD piece joins with its id, kept under
`pmd:hud-pieces` since 2027-01-01, with a second map for text over normal
under `pmd:hud-pieces-large` (doc 116 §8). Both are in
the HUD's em (36 design px), so they hold in another window and at another HUD
size, and each piece holds them to its own least and most when it is drawn.
Only what the player chose is stored. Settings, Interface puts each back.

---

## §4 The Dungeon Gate: layout, region by region

Mapped to the gate reference (§0). The gate becomes a **CDK pane
through `DialogService`**, chromed by `PmdDialogFrameComponent`, so it is in
*screen space, zoomed* (§7): author real px.

```
┌ [K] ◎ Set Out Exploring     [M] Requests 2/8                    [X] ┐
├[N] rail ────┬[O] list ────────────────────┬[P] detail ─────────────────────────────┤
│★ Featured   │ CONTINUE THE STORY          │ [banner art]  STORY · CURRENT CHAPTER  │
│▤ Story · A2 │ ▣ The Thickets  12 notices  │ The Thickets                           │
│◎ Free expl. │ EVENT                       │ Chapter 1 · Them Again · Act I         │
│⌂ Base camps │ ▣ The Underside   EVENT     │ [3 floors][Lv 3–5][Lv 8 cap]           │
│✦ Events     │ REQUESTS ON THE BOARD       │ LOCAL WILDLIFE                         │
│⚔ Raids      │ ▣ The Thickets  ONGOING     │ Common    ▣▣▣▣▣▣▣▣                     │
│◈ Regions    │ COMING SOON                 │ Uncommon  ▣                            │
│             │ ▣ Thunderstruck Plain       │ Rare      ?                            │
│ FILTER      │                             │ Very rare ?                            │
│ ☐ with      │                             │ [Recruiting][Monster House][Story]     │
│   notices   │                             │ REQUESTS FOR THIS PLACE                │
│             │                             │ ▤ Drive off 1 Rattata     On the board │
├[Q] SETTING OUT: ▣ Turtwig Lv6  ▣ Bulbasaur Lv6   · rules line   [Play Together][▶ Enter]┤
└────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.0 Decided 2026-11-03 after the owner's playtest (supersedes the sketch above where they differ)

Built the same day (`set-out-dialog/**`, `overlays/world-map/gate-map.component.ts`):

> **Superseded in part on 2026-12-12** (owner, #6365). The approved concept in
> [K]–[Q] below replaces item 1's removable region scope chip (a Map node now
> picks the region in Free Exploration's strip), item 2's dormant Regions
> tab (gone; Visit moved to the region strip) and item 6's choosing step
> (there is no chosen row and no Back). The sketch above, with Featured,
> Base camps, Raids and Regions in the rail, is the 2026-11-03 first draft.

1. **One surface.** A **List / Map** toggle in the header (two `aria-pressed`
   buttons, `data-set-out-view`); pressing one never moves focus. The Map
   view (`app-gate-map`) draws the painting, the region nodes with their
   animated icons, the story route (always on, subtle: 8px at 0.7 opacity)
   and its beacons; the act banners are gone and so is the Story checkbox
   (dropped, not restyled). Moving over or onto a node selects it (the
   detail follows); activating a region node switches to the List view on
   Free Exploration **scoped** to that region (a removable "{{region}} ✕"
   chip), focus on its first open place; the Pit and Raid nodes open their
   rows on Events. The doc 41 overlay, its own dungeon list (the region
   panel, `DungeonSelectDialogComponent`) and `StoryRouteStateService` are
   deleted; `WorldMapService.openGate()` is the door and `isOpen`/`close()`
   track the gate. "How do I get back from the map?": you never leave.
2. **Rail**: vertical on every desktop (the breakpoint is the pane's own
   width, `setOutLayoutFor`: ≥560 zoomed px, which a 1080p screen (≈614) and
   the owner's 1440p (≈710) both clear; a phone below pages list then
   detail). Tabs: **Story, Free Exploration, Events** (Regions stays dormant
   until a region has a map). Default: Story when a story scene waits in an
   open place of the current act (`storyWaiting`), else Free Exploration.
   An empty tab is hidden. Featured is gone, and Raids folded into Events
   with type chips (All / Events / Raids / Trials, shown when two or more
   kinds are on).
3. **Nesting**: regions (and Story's acts, and routes) are fold headers
   styled as labels; places sit indented under them with a guide line
   (`data-depth` 0/1/2, the indent a margin). Rows are one fixed 36px
   stride (places and headers alike: 5px padding on every side, the inset
   focus ring's clearance), a 32×24 thumbnail, 12px name, 10px line: five
   rows at 1080p (the short-pane chrome, `setOutShortFor` < 350 zoomed px,
   folds the footer to one line), six at 1440p, two on a phone held
   sideways.
4. **Filter**: "Has requests" (was "Places with notices"), a pressed-state
   chip over the list on Story and Free Exploration; the filter rows' padding
   went with the rail's old filter box.
5. **Emblem**: a 16×16 pixel signpost (inline SVG, crispEdges, drawn at 32px)
   replaces the compass, centered in the header.
6. **No focus hijack**: choosing a place marks it (gold edge, Back appears)
   and leaves focus on the row. Activating the chosen row again (A, Enter,
   a click) does nothing: the footer's Enter! is the only way in (owner
   2026-12-06, after players double-clicked a place to read it and set out
   unprepared). Under the recommended level,
   Enter asks in `DialogService.confirm({ defaultTo: 'cancel' })`, the old
   focus-on-Back rule kept only inside that question. The only focus moves
   left are where the focused element disappears (a phone's detail page, a
   map node).
7. **Floors hidden until the first clear**: ONE helper,
   `features/dungeon/lib/floor-reveal.ts` (`floorCountKnown(id, reads)`,
   `revealsFloorCount(cleared)`, `revealedFloorTotal(total, run)`), read by
   the gate's Floors tile ("Unknown until cleared") and the HUD floor pill.
8. **Requests stay fresh**: the gate re-reads the save's missions and its
   story quests whenever a board it opened closes and after taking quests
   (`refreshRequests`), so a quest abandoned on the board can be taken again
   at once (the playtest bug).
9. **Detail**: one scroller with a "More below ▾" fade while content waits
   under the fold; tighter banner and tiles. **Footer**: one row, 28px faces,
   Enter's triangle drawn (SVG, vertically centered) with a 6px gap.
10. **Story quests are requests** (owner report 2026-11-06). A place's open
   story quests (`availableStoryQuests`, not yet taken) count in
   `requestCounts` as `story`, apart from the board's and the taken ones: a
   gold `!N` row chip (its words in `sr-only`, `set_out.row.story`), a gold
   `!N` pin beside the board's sheet pin on the Map view's region node (the
   node's name says "Requests here: …"; open places only), and the "Has
   requests" filter on Story and Free Exploration. In the detail, story
   quests come first, above "Requests for this place". A quest once taken is
   a mission doc and counts as taken, never twice.

### The approved concept (owner, 2026-12-12, #6365)

[K] to [Q] below are the gate as the owner approved it on 2026-12-12
(#6365). They replace what these subsections said before, and where §4.0
disagrees with them, they win. Owner-approved points are marked **Owner**.
Points this doc adds to fill a gap are marked **Proposed**. **This doc owns
the gate's design.** The tickets that build it do not edit §4 or §6.2. A build
that has to deviate says so in its pull request, and a doc ticket brings this
section up to date.

What changes, in one list:

1. **No armed state on wide.** There is no "chosen" step, no gold edge on a
   chosen row and no footer Back. The footer's **Enter!** enters the place
   under the cursor and says its name. On a pad, Start is Enter!.
2. **B and Escape close the gate**, and the frame's X is always shown. Until
   now the X hid while a place was chosen.
3. **On a phone**, the detail page gets a **back bar pinned at the top**
   ("‹ Free Exploration"). B and Escape do the same as the bar and put focus
   back on the row the page was opened from. There is no Back in the footer.
4. **Rail: Story, Free Exploration, Events.** The dormant Regions tab is
   gone. Its one job, Visit a region, moves into Free Exploration's region
   strip.
5. **Free Exploration shows one region at a time**, picked from a strip of
   region buttons. A Map node picks the region the same way.
6. **Story** names the story and "Act N of M", and offers a picker strip when
   two or more story lines run at once.
7. **Less at once.** A row shows at most two badges. The requests-taken count
   moves from the header into the detail's Requests section. The detail
   shows the title, Why go and one at-a-glance line, and the rest is in
   sections that open.

#### Wide (three columns), before and after

Before (as built up to 2026-12-12, Free Exploration with Tiny Woods chosen):

```
┌ ⊓ Set Out Exploring   [☰ List][◈ Map]   ▤ 2/8      (X hidden while chosen) ┐
│ (one banner line: the festival, or a beat a clock holds; only when due)    │
├ rail ─────────────┬ list ──────────────────────────┬ detail ───────────────┤
│▤ Story            │ [Has requests]  [Grasslands ✕] │ [banner] Tiny Woods   │
│  Act 2 · The Toll │ ▾ GRASSLANDS                   │ Why go: …             │
│◎ Free Exploration │ ┃ ▣ Tiny Woods  Next !1 2 on…★ │ [Floors][Wild][Cap]   │
│  All open places  │   ▣ Thunderwave Cave  2 taken  │ Story quests …        │
│✦ Events           │ ▸ COAST                        │ Requests for this …   │
│  2 on now         │ ▸ PEAKS                        │ Local wildlife …      │
│                   │                                │ Rules …  More below ▾ │
├ Setting out ▣ Turtwig Lv6 ▣ Bulbasaur Lv6 · rule line ─────────────────────┤
│                    [Invite] [Play Together (X)] [Back] [Enter!]            │
└────────────────────────────────────────────────────────────────────────────┘
  ┃ = the chosen row's gold edge. A press chose a row; B/Escape un-chose it.
  The footer is one row in the pane; it is wrapped here to fit the sketch.
```

After:

```
┌ ⊓ Set Out Exploring   [☰ List][◈ Map]                                  [X] ┐
│ (one banner line: the festival, or a beat a clock holds; only when due)    │
├ rail ─────────────┬ list ──────────────────────────┬ detail ───────────────┤
│▤ Story            │ [Grasslands 3][Coast 1][⊘Peaks]│ Tiny Woods            │
│  Act 2 · The Toll │ [Visit Grasslands (Y)]         │ Why go: …             │
│◎ Free Exploration │ [Has requests]                 │ 3 floors · Lv 3–5 ·   │
│✦ Events           │ ▣ Tiny Woods         Next  !1  │   Lv 8 cap            │
│  2 on now         │ ▣ Thunderwave Cave      2   ★  │ ▸ Requests · 2        │
│                   │ ▣ Mt. Steel   Locked: clear …  │ ▸ Local wildlife      │
│                   │                                │ ▸ Rules               │
├ Setting out ▣ Turtwig Lv6 ▣ Bulbasaur Lv6 · rule line ─────────────────────┤
│         [Invite] [Play Together (X)] [Enter Tiny Woods! (Start)]           │
└────────────────────────────────────────────────────────────────────────────┘
```

The Story tab, after, with one story line:

```
│▤ Story            │ THE MAIN STORY · Act 2 of 3    │
│  Act 2 · The Toll │ [Has requests]                 │
│◎ Free Exploration │ ▾ Act 2 · The Toll             │
│✦ Events           │   ▣ Tiny Woods       Next  !1  │
│  2 on now         │   ▣ Thunderwave Cave Story  2  │
│                   │ ▸ Act 1 · Them Again           │
```

And with two story lines running at once:

```
│▤ Story            │ [The main story][Frozen Coast] │
│  Act 2 · The Toll │ THE MAIN STORY · Act 2 of 3    │
│◎ Free Exploration │ [Has requests]                 │
│✦ Events           │ ▾ Act 2 · The Toll             │
│  2 on now         │   ▣ Tiny Woods       Next  !1  │
│                   │ ▸ Act 1 · Them Again           │
```

#### Phone (pages), before and after

Before (list page, then the detail page after a press chose Tiny Woods):

```
┌ Set Out Exploring   ▤ 2/8  [X]┐   ┌ Set Out Exploring   ▤ 2/8      ┐
│[Story][Free Exploration][Ev…] │   │ (X hidden while chosen)        │
│[Has requests]                 │   │ [banner] Tiny Woods            │
│▾ GRASSLANDS                   │   │ Why go: …                      │
│  ▣ Tiny Woods  Next !1 2 on… ★│   │ [Floors][Wild][Cap]            │
│  ▣ Thunderwave Cave  2 taken  │   │ Story quests … Requests …      │
│▸ COAST                        │   │ Local wildlife … Rules …       │
├───────────────────────────────┤   ├────────────────────────────────┤
│▣▣ Setting out        [Enter!] │   │▣▣          [Back] [Enter!]     │
└───────────────────────────────┘   └────────────────────────────────┘
```

After:

```
┌ Set Out Exploring          [X]┐   ┌ Set Out Exploring          [X] ┐
│[Story][Free Exploration][Ev…] │   │ ‹ Free Exploration             │ ← back bar, pinned
│[Grasslands 3][Coast 1][⊘Pea…›]│   │ Tiny Woods                     │
│[Visit Grasslands (Y)]         │   │ Why go: …                      │
│[Has requests]                 │   │ 3 floors · Lv 3–5 · Lv 8 cap   │
│ ▣ Tiny Woods       Next  !1   │   │ ▸ Requests · 2                 │
│ ▣ Thunderwave Cave    2   ★   │   │ ▸ Local wildlife               │
│                               │   │ ▸ Rules                        │
├───────────────────────────────┤   ├────────────────────────────────┤
│▣▣ Setting out [Enter Tiny W…!]│   │▣▣        [Enter Tiny Woods!]   │
└───────────────────────────────┘   └────────────────────────────────┘
```

### [K] Header

The signpost emblem (§4.0 item 5), the title "Set Out Exploring"
(`pmdDialogHeader`, the shared `h2.title`) and the **List | Map** toggle
(§4.0 item 1). Under them is the one banner line (the festival, or a beat a
real-time clock holds), shown only when one is due. **Owner:** the frame's X
is the one Close and is **always shown**. Until now `[closable]` hid it while
a place was chosen, and with no chosen state there is nothing to hide it for.
The requests-taken count is no longer here ([M]).

### [L] Difficulty: removed

The game has no difficulty levels (owner, 2026-11-03, §13 Q1).

### [M] Requests taken: moved into the detail's Requests section

**Owner:** the count leaves the header. It is the head of the detail's
Requests section ([P]): "Requests · 2", and inside it "Taken 2 of 8"
(`taken / BOARD.maxAcceptedMissions`, missions with
`status === 'accepted'`, the same count as before). It reads the same on
every place, because the limit is the team's, not the place's. A screen
reader hears it in words ("Requests taken: 2 of 8") as part of the section,
not as a live region: it changes only when you take one, and taking one
already announces.

### [N] Category rail (Owner: "A left side section with …")

A vertical tab list on wide and a horizontal strip on a phone (`pmd-tab-strip`
in its two orientations, until ngx-ui owns one). **Owner:** three tabs, in
this order. The Regions tab is gone (`GateTab` loses `'regions'`), and a tab
with nothing in it is still hidden. A tab's **second line appears only where
it carries status**:

| Tab | Second line | Contents of [O] |
|---|---|---|
| **Story** | The current act, "Act 2 · The Toll"; "The story so far" once the approved story is done | The story line's heading or picker, then its acts as folds (below) |
| **Free Exploration** | none | The region strip, then the picked region's places (below) |
| **Events** | "{{count}} on now" | Everything time-boxed or special, with the type chips (All / Events / Raids / Trials), as built |
| **Favorites** (**Owner**, 2026-12-24) | none | The dungeons the player starred ([O]), from every region, flat, in the registry's order. Hidden until something is starred, and kept while it is the open tab |

The default tab is unchanged: Story when a story scene waits in an open
place of the current act (`storyWaiting`), otherwise Free Exploration.
LB/RB (Q/E) cycle the tabs from anywhere (§6.2).

Four tabs are taller than the rail on a phone held sideways, so there the rail
scrolls in its own height (`overflow="scroll"` on `app-pmd-tab-strip`), with
the selected tab kept in view and a ▴ or ▾ at the edge while there are tabs
past it, and the columns beside it stay put. Japanese at 1280×720 is the other
case: its footer takes two lines.

### [O] Place list

`appPmdCursorList` rows: a 32×24 thumbnail, a 12px name and a 10px line
(§4.0 item 3), on one 36px stride. **The row is not a step any more**
(**Owner**): moving the cursor onto a row selects it, the detail follows,
and Enter! enters it. There is no chosen row, no gold edge and no second
press that does anything else. Pressing a row on wide (A, Enter, a click)
selects it, exactly like moving onto it, so a double-click to read a place
can never set out (the owner's 2026-12-06 rule, kept). On a phone, pressing
a row opens its detail page ([P]).

**Badges: at most two per row** (**Owner**), picked in this order:

1. **Next**: the gold "Next for the story" marker (#6270, `story-next.ts`),
   kept as built. It sits on the ONE entry the story needs next, and its
   words ("Next for the story. …") stay in the row's accessible name.
2. **Story**: a story scene waits here (the beacon), or there are open story
   quests (the gold `!N`). **Proposed:** one badge for both, `!N` when there
   are quests and "Story" when only a scene waits.
3. **Requests**: the board's notices for this place plus the ones taken,
   one number (`2`). **Proposed:** taken and on-the-board are told apart
   inside the Requests section, not on the row.
4. **Cleared**: ✓, the mark the detail's Cleared kicker carries. It was ★
   until 2026-12-24, when ★ became the favorite star beside the row.

The first two that apply are shown. The ones left over are not lost: the
row's accessible name still says every one, in words, and the detail
carries each in full. **Proposed:** a lock and its reason, and the Story
tab's Required / Side trip, are words on the row's second line, not badges,
so they never compete for the two places. A locked row still says why in
words (`lockLabel`).

**The favorite star** (**Owner**, 2026-12-24, a player's request): every
dungeon's row, on every tab that lists dungeons, has a star beside it, hollow
or filled. It is a button of its own (`aria-pressed`, "Favorite: Tiny Woods"),
not a badge, so it is outside the cap of two. Pressing it never enters, and on
a phone never opens the detail page. Right (or Tab) from a row is its star, on
a pad too, and Left is back. A shut place has none until it opens; the Pit, the
raid and the seeded runs have none, because Events already lists them on their
own. Taking a star off on the Favorites tab moves focus to the row that takes
its place. The stars are in the save, not on the device: one comma-separated
string of dungeon ids in the profile's synced settings bag
(`FAVORITE_DUNGEONS_SETTING`, `core/services/save/favorite-dungeons.ts`), so
there is no schema bump and an older save reads as none starred.
**Owner**, 2026-12-24: ✓ is Cleared and ★ is a favorite only. Pictures, in en,
es and ja: `docs/design/previews/gate-favorites/`.

**"Has requests"** (**Owner**: kept): the pressed-state filter chip over the
list on Story and Free Exploration. On Free Exploration it filters the
picked region's places.

#### Free Exploration: the region strip (Owner)

Over the list sits a strip of **region buttons**, one per region in
`REGIONS` order, and **one region is shown at a time**: the list holds the
picked region's places (and its lateral routes, as folds). Each button names
its region and carries that region's **requests count** (story quests plus
board notices for its open places, the number the Map node's pins already
add up). It is a pressed-state group (`aria-pressed` on `libGameBtn`), so
the button's name says "Grasslands, 3 requests, shown".

- **A shut region is pickable.** Its button carries a lock glyph and
  "shut" in its name. Picking it shows **its lock reason** where the places
  would be (a `role="status"` line, the same words as the Map node's), not
  an empty list.
- **Visit <region>** (pad **Y**, `pmdSetOutVisit`): a button beside the
  strip for an **open region that has a map** (`mapSceneKey`). It is absent,
  not disabled, for a region without one. Six regions have a map (built
  2026-12-12: the button is the strip's last item, outside its scroller).
  This is the Regions tab's old job.
- **A Map node sets the same pick.** Activating a region node on the Map
  view switches to the List view on Free Exploration with that region
  picked, focus on its first open place. The removable "{{region}} ✕" scope
  chip (§4.0 item 1) goes, because the strip already says which region is
  shown.
- **Decided (built 2026-12-12):** the first pick is the region last picked
  on this device (`pmd:gate-region` in `gate-prefs.ts`, beside the filter),
  otherwise the most recently reached region. A remembered region that is
  unknown or shut falls back the same way. When the Next marker's place is
  in another region, that region's strip button carries the marker.
- **The gate opens on the last dungeon entered** (owner 2026-12-23, a
  player's report): its group is unfolded and its row has the cursor and
  focus. The tab is still the default one. With a story scene waiting that is
  Story, with the act that lists the dungeon unfolded (the act in progress
  first, else the latest one done); when no act lists it, and with no scene
  waiting, it is Free Exploration on the dungeon's region, which wins over
  the remembered one for that open. A dungeon that is locked or gone changes
  nothing. "Has requests" stays as the player left it: when it hides the
  dungeon, the gate still opens on its region or act, with the cursor on the
  first row. A gate opened for a row (`focus`) goes to that row. The Pit, raids, seeded runs and story runs are not remembered. The
  record is `WorldMapHereService.dungeon` (doc 41 §5), the pick
  `last-place.ts`.
- On a phone the strip scrolls sideways in one line (`lib-game-scroll-strip`,
  as the header does), so a region's name is never cut.

#### Story: the story line, then its acts (Owner)

The tab is **driven by story lines** (doc 35). A story line is one story a
player follows, and doc 35's campaign registry is where they come from: the
main story (Acts 1 to 4 in `CAMPAIGN_ROUTE` today) is one, and each
post-game or downloadable campaign that doc 35 §7 adds is another.

- **One active story line:** its name and "Act N of M" stand as a heading
  over the list ("The main story · Act 2 of 4"). M counts the approved acts
  `CAMPAIGN_ROUTE` holds, so an act still being written never shows up as
  a count the player cannot finish.
- **Two or more:** a **picker strip** of story lines (the same pressed-state
  group as the region strip) above the heading. The heading follows the
  pick. **Proposed:** the first pick is the story line the Next marker is
  in, otherwise the first by doc 35 §6.2's `order`.
- **The acts fold beneath** the heading, as built (`data-depth` 0/1/2): the
  current act open, the others folded, required places marked in words.
- **The gold Next marker (#6270) is kept** as built, on its one entry.

### [P] Detail pane

For the place under the cursor. **Owner:** less at once. **Three things stay
open:**

1. **The title**: the place's name (with the kicker words a row's Story or
   Event status gives it).
2. **Why go**: the place's lead line (`set_out.detail.lead.why`, Act 1's
   "why you go and what changed since").
3. **One at-a-glance line**: the fact tiles folded into one line of words,
   "3 floors · Lv 3–5 · Lv 8 cap", with the floor count hidden until the
   first clear (`floor-reveal.ts`, §4.0 item 7) and the story's descent when
   one applies ("Story: 4 of 9 floors").

**Everything else is a section that opens** (a disclosure button with
`aria-expanded`, the game ring on it, Enter / Space / A to toggle):

- **Requests**: the head says how many ("Requests · 2"). Inside are the
  taken count ([M]: "Taken 2 of 8"), then story quests (first, as today),
  then the board notices and taken missions for this place, each with its
  state ("Taken", "On the board"). A board row still opens the board scoped
  to it. Take every story quest stays here.
- **Local wildlife**: §4.1 unchanged. **Proposed:** the faces load when the
  section is first opened, not when the place is selected, so moving the
  cursor down a list fetches nothing.
- **Materials** (**Owner**, 2026-12-23): the crafting materials a clear of the
  place can bring home, each a chip with its icon and name, under Common,
  Less common and Rare (the wiki's words). The head carries the count,
  "Materials (3)". The list is the haul's own pool (`haulPoolByBand` over
  `BALANCE.crafting.haul.table`), so it cannot name a material a clear never
  pays; no odds. A raid lists its source dungeon's. No section where a clear
  brings nothing (the Pit, the seeded runs) or on a shut place.
- **The kind of place** (**Owner**, 2026-12-24) is one open line right over
  Materials, not a section: "Kind of place: ice, forest". It is the place's
  theme tags, which also decide its materials, in the crafting window's words
  (`story.crafting.biome.*`). A raid says its source dungeon's; none on the
  Pit, the seeded runs or a shut place.
- **Rules**: the place's rules and flags (Recruiting, Monster House, "The
  story moves on when you clear it", the party cap note).

**Proposed:** every section starts closed and stays as the player left it
while the gate is open. The detail is still one scroller with the
"More below ▾" fade.

### [Q] Footer: Setting out

- **Party cards**, the rule line, **Invite** and **Play Together** (pad X)
  as built (§11 G8).
- **Enter!** (**Owner**) enters **the place under the cursor and names it**:
  "Enter Tiny Woods!" (the visible label, not only `enter_aria`). With
  nothing under the cursor it reads "Pick a place first" and is
  `aria-disabled`. **On a pad, Start is Enter!**, and its hint names it
  ("(Start)"), as Play Together's names X. It keeps `guardConfirm`, and under
  the recommended level it still asks first in
  `DialogService.confirm({ defaultTo: 'cancel' })`.
- **No Back button** (**Owner**). On wide there is nothing to step back
  from. On a phone the way back is the detail page's pinned back bar ([P],
  §6.2).
- On a phone held upright the footer stays on the first screen
  (`fillBody="rest"`). Held sideways (**Owner**, 2027-01-01) the title, the
  filters, a screenful of the list, the whole detail and the footer are one
  scrolling column (`../ui-accessibility.md`). Either way
  a long place name in Enter! is cut with an ellipsis, while its accessible
  name keeps the whole name.

### 4.1 Local wildlife: the reveal rule

**Tiers.** There is no rarity field; `SpawnEntry` has only `weight`
(`dungeon-registry.ts:39-54`). A new pure function derives tiers:

```ts
// features/dungeon/lib/wildlife/wildlife-tiers.ts (new)
export type WildTier = 'common' | 'uncommon' | 'rare' | 'veryRare';
export function wildlifeTiers(dungeonId: string): readonly { species: string; tier: WildTier }[];
```

- For each floor `f` of the dungeon, a species' share is
  `weight / Σ weights of entries live on f` (an entry without `floors` is
  live on every floor). Its **dungeon share** is the mean over floors where
  the dungeon spawns anything; a species absent on a floor contributes 0.
- `r = share / max share in the dungeon`. **Common** `r > 0.5`, **uncommon**
  `r ≥ 0.2`, **rare** `r ≥ 0.08`, **very rare** below. The cut points live in
  `BALANCE.gate.wildlifeTierCuts`. Checked against both table shapes: the
  generator's 10/5/1 (`scripts/generate-spawn-tables.ts:262-266`) gives
  common / uncommon / rare; EoS percentages such as 30/20/10/5/2 give
  common, common, uncommon, rare, very rare.
- The boss is excluded; species without a sprite are already out of pools
  (`hasSprite`).
- Pit: "Changes every five floors" instead of a list. Raid: the source
  dungeon's pool at the raid's band.

**Reveal (Owner).** Common and uncommon show their portraits always. Rare and
very rare show **one "?" tile per tier** until `ProgressService.isCleared(id)`
(`core/services/progress/progress.service.ts:109`); after the first clear
every species shows. **Proposed:** one "?" per tier rather than one per
species, so the count is not spoiled either. In a party, the local player's
own clear decides (no peer data needed, no leak). A tier with no species is
omitted, not shown empty.

**Async loading (Owner).** The tables are already in the main bundle
(`dungeon-spawn-tables.generated.ts`, imported by
`dungeon-run.service.ts:19`), so the tier math is synchronous and cheap
(memoised per dungeon). What is async is the **faces**: the pane uses an
Angular `resource()` keyed on the selected dungeon that asks
`SpeciesArtCache.load` (`shared/components/species-art-note/species-art-cache.ts:21`)
for the visible species; tiles render as skeletons with the species' name
for screen readers, and fill as faces arrive. Changing the selection aborts
the previous request's pending faces (the cache keeps what landed).
`app-pokemon-icon` (`shared/components/pokemon-icon/pokemon-icon.component.ts`)
already draws the "?" placeholder, but it requires a `level`; the wildlife
tile is a small new component that wraps the same portrait URL without one.

---

## §5 The log: color and bold that still mean something without color

**Owner:** "more colored and bolded and makes it easy to see what is going on."

### 5.1 The data change

`LogLine` stays `{key, params}` and keeps render-time translation (CLAUDE.md
"Content rules"). Two additive pieces:

1. **An entity reference param.** `LogParamValue` gains
   `{ ref: 'self' | 'ally' | 'foe' | 'peer' | 'neutral'; name: string }`.
   The engine already knows the side when it writes `{{name}}`; call sites
   switch one at a time (the plain string still renders, uncolored).
2. **A tone per line**, derived, not stored: from the key family
   (`dungeon.log.<family>.*`, 27 families in `en.json`, e.g. `combat`,
   `status`, `exp`, `recruit`, `item`, `belly`, `trap`) through one table,
   `LOG_TONES` in a new `log-tone.ts`: `hit`, `hurt` (self or ally took
   damage), `heal`, `status`, `levelUp`, `reward` (item, money, recruit),
   `danger` (belly empty, ally down, trap), `info`. A call site can override
   with an explicit `tone`.

### 5.2 Rendering

Translate with each param replaced by a sentinel, split on sentinels, render
segments: an entity segment is `<b>` + its side class, a number segment is
`<b>`. The line gets a **leading tone glyph** (an inline SVG,
`aria-hidden`, since the sentence already says what happened) and a
`data-tone` for its color. Older lines dim, but only to the floor in §6.3.

**A Pokémon that wants to join (owner, 2026-12-29, report 8121).** Its line
(`dungeon.log.recruit.offer`, `-shiny`) has a HUD icon in place of the tone
glyph, as tall as the words: two heads (`RECRUIT_ASK_ICON`), so it is not
missed. The question's title has the same one. Both are `aria-hidden`. A line
gets one through `LOG_LINE_ICONS` (`dungeon-log-view.ts`), and only a line
that asks the player something should.

| Element | Weight | Color token (new where marked) |
|---|---|---|
| Your leader's name | bold | `--pmd-gold` |
| Ally name | bold | `--pmd-ok` |
| Peer name | bold | `--pmd-info` (as chat names today) |
| Foe name | bold | `--dhud-log-foe` (new, ~#ff9e8f) |
| Numbers (damage, HP, EXP) | bold | inherit the line |
| `levelUp`, `reward` lines | regular | `--pmd-gold` text, ▲ / ✦ glyph |
| `hurt`, `danger` lines | regular | `--dhud-log-danger` (new) text, ! glyph |
| `heal` | regular | `--pmd-ok`, ✚ glyph |
| `status` | regular | the status's own chip color if it passes, else `--pmd-warn` |

**Not by color alone (SC 1.4.1).** Every colored meaning is also in the
words (the sentence names who and what), in weight (names are bold whatever
their side), and in the glyph's shape. A player who sees no color loses
nothing they need.

### 5.3 Repeated ticks fold

**Owner (2026-12-24):** a wild Pokémon's burn or poison must not push what
matters out of the log. The rule:

- Consecutive damage-over-time lines (burn, poison, Nightmare, a curse, a
  bind) for the same wild Pokémon are one row with a count: "The burn hurt
  Zubat! (−3 HP) ×3". The row keeps its first line's place and turn, and no
  sentence changes.
- "Consecutive" means nothing but such ticks was logged in between, so two
  burning foes that tick in turn are two rows, each with its count. Two foes
  of one species never share a row.
- Never folded: anything about the player's team (Leech Seed's line names
  the seeder, so it is out), a boss or its crew, an outlaw, and the tick
  that knocks its foe out.
- The engine marks the lines that may fold (`foe-tick-lines.ts`,
  `LogLine.tickOf`). The store still keeps every line. The log panel, the
  defeat page and the last expedition's log fold them as they show or keep
  them (`fold-ticks.ts`).
- "Read battle log aloud" says a folded row once, at its first tick. A
  screen reader reading the log hears the sentence and its count.

---

## §6 Accessibility, per panel

### 6.1 Screen readers

| Panel | Name / role | What is spoken, and when |
|---|---|---|
| Party cards [A] | `region` "Team", each card a `group` named by the teammate | Nothing live per card (HP changes every turn). Changes that matter go to the HUD announcer: "{{name}} is down", "{{name}} is at low HP" (once per crossing of 25%), "{{peer}} went to Saltlight" |
| Floor pill [B] | plain text | Floor change is already announced by the floor card; turn count is not announced |
| Minimap [C] | `img`, name "Map: {{explored}}% explored, stairs found / not found" | Not live |
| Requests [D] | `region` "Requests", list of objectives | "Request done: {{label}}" through the announcer |
| Toolbar [E] | `toolbar` "HUD view" | Buttons say their state: "Party cards, expanded" (`aria-expanded`) |
| Log [F] | `role="log"`, focusable, scrollable | See below |
| Leader block [G] | `region` "{{name}}, you" | HP/belly meters keep `role="img"` + label; low HP and hunger thresholds go to the announcer |
| Move cards [H] | `toolbar` "Moves", each a `libGameBtn` | Name reads "1, Tackle, Normal, Front, Physical 35, 35 of 35 PP"; sealed/no-PP states in the name |
| Item slots [I] | `toolbar` "Quick items", or the page on show once there are two: "Quick slots 1 to 8, page 1 of 3", "Rest of the bag, page 2 of 3" | "Oran Berry, 3, Shift+1"; "Oran Berry, none left, Shift+1" (`aria-disabled`); "Quick slot 3, empty, Shift+3. Choose an item"; a later page's stack "Pecha Berry, 2". Each page turn is said once through the announcer |
| Bag/Menu [J] | buttons | |

**The HUD announcer.** One visually-hidden `role="status"` (polite) owned by
the HUD overlay, rate-limited to one message per 700ms with coalescing (the
last of a burst wins, except `danger`, which queues). **The log stays
`aria-live="off"`** as today: a dungeon writes several lines a turn and a
live log is unusable. Instead, a new setting **"Read battle log aloud: Off /
Important / Everything"** (default *Important*) forwards lines whose tone is
`danger`, `levelUp`, `reward` or `hurt`-to-self to the announcer;
*Everything* forwards all, coalesced. The log itself is reviewable: focus
it (§6.2) and read with arrow keys like any `role="log"`.

### 6.2 Keyboard, pad, touch

**Focus model.** Gameplay keeps the keyboard; the HUD is not in the Tab
order while walking (Tab is the ground menu's, and must stay so). A new
**HUD focus mode**: `F6` (keyboard) or pad **R3** enters it, putting focus on
the toolbar [E]; `F6` cycles panel groups (toolbar → moves → items → bag/menu
→ party cards → requests → log → back to the game), arrows move within a
group (roving tabindex), Enter/A activates, Esc/B returns to the game. While
in it, Phaser's walker input is suppressed through the existing flag pattern
(`groundMenuOpen`, `moveWheelOpen`) with a new `hudFocusActive`. The scoped
keyboard capture (`shared/lib/input/scope-phaser-keyboard.ts`) already lets
the focused control keep its keys.

**Direct keys** (a new `dungeon` group in `INPUT_ACTIONS`, so all rebindable
in the Controls dialog):

| Action | Default key | Pad |
|---|---|---|
| Use move 1–4 | 1–4 | hold LT (move wheel) |
| Use quick item 1–8 | Shift+1–8 | hold RT (item wheel) |
| Minimap size | M | (none: R3 to the map button) |
| Fold party cards | P | |
| Fold log | L | |
| Fold requests | J | |
| HUD focus mode | F6 | R3 |
| Open the bag (again, or on any page of the menu: close it) | I | (none: X → Items, or R3 to Bag) |

The ground menu (Tab/Esc/Start/X) is unchanged. The two quick wheels (#6105,
owner 2026-12-09, option A) split the triggers: holding LT (or Q, or the
deck's L pill) fans out the move wheel, and holding RT (or the R pill) the
quick item wheel (`DungeonItemWheelComponent`). The item wheel lays out
like the pad: slots 1–4 on a face-button diamond (Ⓨ up, Ⓑ right, Ⓐ down,
Ⓧ left, the move wheel's order, the left stick too) and slots 5–8 on a
d-pad diamond. A pick is the bar slot's own press, routed through
`QuickSlotsService.press` to the overlay. While either wheel is open it
holds the store's one wheel flag (`moveWheelOpen`, "a quick wheel is
open"), so neither opens over the other and A never attacks while it
picks. The item wheel lets go of the flag before it hands the slot to the
ground menu.

An open wheel covers no HUD panel on a computer (owner 2026-12-24).
`quick-wheel-fit.ts` measures the panels and the cards, and
`quick-wheel-layout.ts` pulls the cards together into the free middle: round
the leader where there is room, else beside them, narrower next, and then in
smaller text. The text has a smallest size (`BALANCE.quickWheel`), and icons
and padding are in proportion to it: 85% of the wheel's size at the normal UI
size, 46% of the size a larger setting asks for, and never under 20px for a
name, which is 14px for the smallest line. Where the largest text leaves less
room than that (full HD and under), the wheel stands a little over the panels
instead, by the same depth into each and drawn above them (owner 2026-12-24:
"it can overlap a little once its that constrained"). It takes the largest
text, from 55% down, that keeps the depth under 0.9 of a name's height. The
hint stands on a dark plate, so it reads on snow. Pictures:
`previews/quick-wheel/`.

At the largest text size the bar and the Face strip are put away while
either wheel is up, as on a phone on its side: the wheel shows the same moves
or slots, and takes their room for its text. The item wheel, with eight cards,
puts the log away too (`PhoneLayoutService.logAway`). Measured on 1920x1080
at 2x with a full party, a name went from 46px to 56px on the move wheel and from 39px to 47px
on the item wheel (#7763).

On a phone, and in a window too small even for that, the cards stay on the
edges of the screen and may cover the HUD, but never leave the screen or
meet each other. A new
panel is kept clear by `data-hud-obstacle` or `data-screen-notice-avoid`, or
by `data-wheel-avoid` when only the wheels should know it.
`scripts/probe-quick-wheel.cjs` measures what a wheel covers in a browser.

The
bag key (`dhud.bag`, #6105) is the bottom bar's Bag button as a key: the
ground menu answers it (`DUNGEON_MENU_ACTIONS`, not the overlay's
`DUNGEON_ACTIONS`), opening the bag with the main page under it, and an
empty bag opens nothing and is announced. Every pad button already has a
job on a floor, so it ships with none; one bound in the Controls dialog
works at once. The Bag button names the key ("Bag (I)"). Every
on-screen key hint names the bound key and the pad button. Since
2026-12-19 B opens the bag too, beside I (Discord QoL request 2026-12-18,
owner: build as recommended): B was Sprint's second key, and Sprint keeps
Shift, the key the game teaches, and pad B.

**Pad routes for the direct keys** (#6105). Every row of the table is
rebindable to a pad button as well as a key, and a bound button answers.
The overlay registers each move, quick slot, map size and fold action on
its bound buttons with `LibGamepadService` (one effect per action over
`InputBindingsService.buttonsFor`, so a remap is live at once, under the
name `hudPadActionName` gives it), and a down press runs `runAction` under
the keys' own guard (`hudInputLive`: a live floor, no dialog, no ground
menu, neither wheel, no scene). A held button is one press, as a held key
is. HUD focus mode and the map's cursor keep their own routes
(`HUD_FOCUS_PAD`), Talk is the scene's prompt, and the bag's route is the
ground menu's, so none of them is registered twice. The pure part is
`hud-pad-actions.ts`.

The floor's own buttons are refused. A, X, START, Y, LT, RT, LB (the emote
ring is live on a floor), RB, SELECT and the d-pad do their work outside
the binding map (`DUNGEON_FLOOR_PAD_BUTTONS`, each with its owner), so a
`dungeon`-group action bound to one would answer on the floor's own press:
RT would open the item wheel and use a slot at once. `findBindingConflict`
refuses them, and the Controls dialog names the floor's use ("RT opens the
quick-item wheel on a dungeon floor."). B, L3 and R3 stay bindable: their
owners on a floor are bindings (Sprint, the map's cursor, HUD focus mode),
so a player who moves Sprint off B may give B to a quick slot. A binding
saved before the refusal is kept, but it gives way on a floor (the routes
drop those buttons, `floorFreeButtons`), and its row in the dialog says so.

**Touch.** Every toolbar button, move card, item slot, fold chevron and the
Bag/Menu buttons are ≥ 44×44 CSS px (the deck's floor). A tap on a move card
casts it with the same two-step friendly-fire confirm the wheel uses
(`FriendlyFireGuardService`). The fold chevrons are the touch player's way to
fold.

**Gate** (the owner-approved concept of 2026-12-12, #6365; §4 [K]–[Q]).
There is no armed state. The cursor is the selection, and nothing a player
presses on a row sets out.

| Where | Keyboard | Pad | Touch / mouse |
|---|---|---|---|
| Rail | Up/Down along it, Right to the list | d-pad / stick | tap a tab |
| Any tab, from anywhere | Q / E cycle the tabs | LB / RB | tap a tab |
| Story picker, region strip | Left/Right along the strip, Enter / Space picks | d-pad, A | tap |
| List | Up/Down, Home/End, PgUp/PgDn page it, Left to the rail | d-pad / stick, LT / RT page it | tap |
| Row (wide) | Enter / Space selects (the same as moving onto it) | A | click selects |
| Row (phone) | Enter / Space opens its detail page | A | tap opens it |
| Detail | the right stick scrolls it; section heads toggle with Enter / Space | right stick, A | scroll, tap a head |
| Enter! | Tab to it, Enter / Space | **Start** (from anywhere) | tap |
| Play Together | Tab to it | X | tap |
| Visit <region> | Tab to it | Y | tap |
| Back from a phone's detail page | Escape | B | the pinned "‹ <tab name>" bar |
| Close the gate | Escape (outside a phone's detail page) | B | the frame's X, always shown |

- **Enter! enters the place under the cursor** and says its name. Under the
  recommended level it asks first (`DialogService.confirm`, focus on its
  safe answer). Enter / A on a row never enters (owner, 2026-12-06).
- **Back on a phone** (the bar, B or Escape) returns to the list page with
  focus on **the row the detail was opened from**, the row's own index
  kept, so the list is where the player left it. That is one of the two
  focus moves left (the focused page goes away). The other is a Map node
  that picks a region.
- **B and Escape close the gate everywhere else**, with no "un-choose" step
  first. `disableClose` is needed only while a phone's detail page is
  showing.
- **Tab order:** header (List | Map) → rail → story picker or region strip,
  then Visit → "Has requests" → list → detail (a focusable scroll region,
  `data-lib-focus-target`; its section heads and request rows are buttons) →
  footer (Invite, Play Together, Enter!). On a phone's detail page the back
  bar comes first.
- Every prompt names the key and the pad button ("Enter Tiny Woods!
  (Start)", "Visit Grasslands (Y)", "Play Together (X)").

### 6.3 Contrast and motion

- Every new text token is held to **4.5:1** (bold names too: they are below
  the 18.66px-bold large-text size) against `--dhud-log-bg` and
  `--dhud-panel-bg` **composited over pure white** (the existing rule in
  `ui-colours.config.spec.ts`). The new tokens (`--dhud-log-foe`,
  `--dhud-log-danger`) join that spec. Dimmed older lines and the idle fade
  stop at 4.5:1, not at an opacity.
- Non-text (meter fills, ring arc, type chips' edges, fold chevrons, the
  minimap marks) at **3:1** (SC 1.4.11).
- Focus: the game ring (`game-focus-ring()`) everywhere; the HUD root takes
  `.lib-game-focus-strong` (over a busy game view). No component focus CSS
  (`pmd/no-component-interaction-styles`).
- `prefers-reduced-motion` and the in-game reduce-motion setting: the region
  icons hold their first frame; the HP ring and meters snap; skeleton
  shimmer is off.
- SC 2.5.8 target size, SC 2.4.11 focus not obscured: the fold states must
  never cover the focused element (the HUD announcer and the log do not
  overlap the bar).

---

## §7 Scaling: `--ui-scale`, phones and landscape

The model is `shared/config/ui-scale.config.ts`; nothing here adds a scale.

| Piece | Mount | How it authors lengths |
|---|---|---|
| Party cards, floor pill, minimap, requests, **the bottom bar** (portrait, moves, items, toolbar, Bag/Menu) | inside `app-dungeon-hud-overlay` → design space | raw 1920×1080 px; font sizes × `--ui-font-scale`; no `vh`/`vw`, no `--ui-scale` |
| Log | chat widget, canvas sibling | as today: one magnified font size on the host, everything else in `em` |
| Touch deck, HUD dock | canvas siblings | as today |
| Gate | CDK pane | real px; `zoom` applied by the pane; explicit unitless `line-height` (`UI_FONT_LINE_HEIGHT` for game-font text) |

`ui-scale.config.spec.ts` sweeps canvas siblings; the bottom bar is in design
space, so it does not add one.

**Bottom-bar budget.** At 1920 design px: log 560, gap, portrait 300, moves
4×190, items 4×64 + gaps, Bag/Menu 72. The bar is 150 tall; the overlay
reserves it like `--hud-dock-block-size` today (`dungeon-hud-overlay.component.ts:83`).

**The bottom bar goes by the room there is, never by the device** (owner
2026-12-27; `HudBarShape`, `hud-fit.ts`, read by `PhoneLayoutService.barShape`):

| Shape | Where | What it draws |
|---|---|---|
| `roomy` | everywhere else | the cards with every fact, the eight slots with their pages, Bag and Menu with their words, the log beside it |
| `cards` | **low on space**: a window 800 CSS px tall or less, a text size over normal, a box under 1900 design px wide, a phone layout, or the touch pad over the picture (`hudLowOnSpace`) | the four cards in one row with the name on a line of its own, the slots in two rows of four, Bag and Menu as icons, and the log on one line over the bar |
| `row` | **small room**: a picture under 720 CSS px wide (`hudRoomSmall`; once small, 744 to go back, so a window dragged along the edge does not flicker) | one slim row: the moves, the items, which scroll, then Bag and Menu, which stand still |

- **The slots are in plain view or behind one button, never both**
  (`slotsFitBar`). On a computer they always fit, but for a window about 720
  to 780 px wide at the largest text; on a tablet with the pad up, not at
  the larger text sizes. The button opens the same strip over the bar until
  an item is picked, Escape or B, or a press beside it, which costs no turn.
- **The slim row** (`itemRow`) shares its width in this order: four moves of
  47 to 55 CSS px or more, Bag and Menu, then the items. An arrow stands on
  a side with more, on a whole cell, so no item shows cut, and goes on by the
  items in sight; a swipe, the wheel, Page Up / Page Down, LT / RT and focus
  scroll it too. Every button is 24 CSS px or more both ways (WCAG 2.2
  SC 2.5.8) and follows the HUD size setting. Items in sight on a phone:

  | Picture's width | Smallest HUD size | Normal | Largest |
  |---|---|---|---|
  | 360 CSS px | 3 | 3 | 2 |
  | 393 CSS px | 3 | 3 | 2 |
  | 430 CSS px | 4 | 3 | 2 |

- **A move's name** is made smaller to fit its card, down to 12 CSS px, and
  then ends in an ellipsis; its accessible name has it whole.
- **The floor counter is on the screen's center line** in every shape
  (`hudTopRow`). HP and Belly give way: beside it on one line, one over the
  other, then under it; then the map shrinks; the counter wraps last.
- **The log beside the bar** (owner 2026-12-31). A log the player put in the
  corner ([F]) stands left of the bar instead of over it, as tall as they made
  it, while it fits the room there less 16 px (`PhoneLayoutService.logBesideBar`).
  Made narrow enough where it rests over the bar, it goes there by itself.
  When the room is gone, a smaller window or a wider bar, it is the one line
  over the bar again, and it returns with the room: what is stored never
  changes for that. The room is measured from the width the bar wants, never
  the one it is drawn at, so the two cannot chase each other.
- **The log** starts as narrow as its footer allows, and its grip sizes it.
  On one line over the bar, the arrow or L opens it, Enter or its chat button
  opens it on the text field, and a line sent or Escape folds it back.

A big text size (#7763, owner 2026-12-24) makes the design box smaller: a
1920x1080 window at 2x lays out in 960x540. Under 1200 wide or 650 tall
(`PhoneLayoutService.snug`) the party panel, the log and the requests start
folded. The bar's slot is contained, so its width widens no column.
Pictures: [`hud-small-screens`](../reference/hud-small-screens/index.md).

What a player opens in a snug HUD is remembered apart from the roomy one
(`dungeonHudSnug`, §3.1), so changing the text size never changes the other
layout. `e2e/tests/hud-text-size.spec.ts` measures five windows at every
step; `scripts/probe-hud-fit.cjs` prints the same with pictures. Before and
after: `previews/hud-text-size/`.

**Breakpoints** (`PhoneLayoutService.phone`, `UI_PHONE_LAYOUT_QUERY`,
short side ≤ 500px):

- **Desktop / tablet**: as §3.
- **Phone, landscape (e.g. 844×390)**: on a touch phone the bar is one slim
  row, always there (below). A desktop window this small has the bar its
  width has room for (above). Party cards default collapsed. Minimap
  defaults small.
  - **Decided 2026-12-27 (owner): the bar is always there.** Players lost
    their moves on turning the phone, and the owner: "the ability bar should
    always be present even if we have some overlap". It had been hidden until
    asked for in Settings since 2026-12-22, because the on-screen buttons
    reach everything on it. They still do, and
    `scripts/capture-phone-landscape.cjs` presses them: L for the moves, R for
    all eight quick slots, START or X for the menu, hold Y to face in place.
    The setting ("Moves and items on screen") and the Dev tools switch
    `hudBarSide` are gone; a choice stored for them is dropped on reading.
    It is for a touch phone on its side alone (`PhoneLayoutService.sideways`).
  - **The slim row:** 42 CSS px high at the normal HUD size (31 at the
    smallest, 83 at the largest; a name on two lines takes 46), above START.
    First each known move, with its name, type and PP (or the word for why it
    is shut), then the items button on top of Bag, both as icons at half the
    height (24 CSS px at the least). They are the
    bar's own buttons drawn small, with the same names for a screen reader.
    - **The items button is always there** (owner 2026-12-27: "the quickslot
      can't be hidden"). It opens all eight slots over the row until one is
      picked, Escape or B, or a press beside them. No slot stands in the row as
      well (owner 2026-12-28: "we shouldn't be showing quickslot items in two
      places").
    - **The moves come first, then those two.** A long name takes two lines at
      the HUD's text floor ("Dynamic / Punch") where the row is narrow. The Menu button is drawn only while the touch
      buttons are hidden, since START is it.
    - **It never pages** and has no arrows.
  - **A notch and the home bar** (owner 2026-12-27: the party panel was under
    the notch): every piece starts inside the screen's safe area
    (`$safe-left`, `$safe-right`). `PMD_PROBE_NOTCH=1` on
    `scripts/capture-hud-small-screens.cjs` draws it with an iPhone's.
  - **The log** rests as its newest line under HP and Belly, from the party
    panel to the map (`chat-log-strip.component.ts`; one line, owner
    2026-12-27). The camera keeps the leader in the middle of what the line
    and the bar leave. The log button between ! and START opens it, between
    the stick and the face buttons, with the chat field; the requests step
    aside meanwhile, and the same button closes it.
  - **The requests** are under the map, folded until they are opened
    (`PhoneLayoutService.requestsSnug`; this layout keeps its own fold).
    Opened, they run down behind the touch buttons.
  - **Always on screen:** HP, Belly, the floor and turn, the map, the party
    column with its faces and HP, the wind warning, and the requests once one
    is taken.
  - **L and R** stand level, 12 px over the face buttons, each centered over
    its thumb's cluster. **The menu and the bag** are centered over START.
- **Phone, portrait**: the slim row (above). Party cards collapsed; the log
  in the band under the picture.
  - Shift+5 and R's wheel have all eight slots, whatever is in sight. An
    empty slot is not drawn; the bag's own "Quick slot" fills one.
  - `ui-scale-probe.spec.ts` holds the boxes and takes the arrows to the last
    item and back; `hud-text-size.spec.ts` holds the shapes and the setting.
  - The bar's cover (`hudBarCover`) and the camera framing measure the
    row as they measure any bar contents.
- **Cutscene** (`hudFolded`): bar, cards, map and requests hide, as today.

**Gate breakpoints** (pane width in zoomed px): **≥ 1100** three columns;
**700–1099** rail becomes a horizontal tab strip over the list, detail pane
stays right; **< 700** rail as strip, list full width, selecting pushes the
detail as a page with a Back button (focus goes to its heading; Back returns
focus to the row). Doc 29 §6.1's row-budget lesson applies: the thumbnail row
height is fixed, text clamps to two lines with the full name in the row's
accessible name.

---

## §8 Multiplayer portraits and region-visit icons

### 8.1 Peers in the HUD

Peer cards [A] read `PeerPresence` (`features/multiplayer/services/party-session.service.ts:233-367`):
`species`, `shiny`, `mega` (portrait), `level`, `hp/maxHp`, `st` (statuses,
comma-joined; parse to chips with the same `STATUS_META`), `name`, rank
badge, host. **Location today is coarse** (`PresenceLocation` = hub, dungeon,
zone, plot, north, south, club, restaurant; `shared/config/scene-registry.ts:111-119`)
and a dungeon shows only `B{floor}F`
(`party-status-dialog.component.ts:508-515`). Doc 68 §5 wants
"Saltlight", "Mt. Faraway B6F", "the square". That needs two optional
presence fields (§12): `dungeonId` and `placeKey` (a region map / district
id). Labels then come from one function, `locationLabelFor(presence)`, used
by the HUD card, the party status dialog and the gate footer, so the three
never disagree. In a shared run, peers are on your floor by construction; the
location line shows only when it differs ("on B5F", "in town").

The Zosma world presence strips `floor` and `hp`
(`libs/pmd-shared/pmd-contracts/src/world.ts:90-110`); strangers keep that rule. The new
fields are party-room only.

### 8.2 Region icons (Owner: "distinguishable icons/animated svgs … where its used")

- **One icon per region** (the 10 `REGIONS`), plus Pit, Raid and Base Camp:
  13 icons. Each is an **inline SVG component** (`app-region-icon`,
  `[region]` input, sizes 16/24/32/48), animated with CSS on its own groups
  (a 1.5-3s loop: waves lapping on the Sealed Coast, a wind streak on the
  Spine of the Sky, a clock hand stutter on the Riven Hours …), static under
  reduced motion.
- **Distinguishable without color**: each has a unique silhouette (the
  world map's emblems' brief, doc 41 §4.3, is the starting sketch) and its
  own hue; tested at 16px in grayscale.
- **Decorative where a name is beside it** (`aria-hidden`), `role="img"` +
  the region's name where it stands alone.
- **Where it appears**: gate rail rows and the Regions tab, Story act group
  headers, list row fallback thumbnails, the detail banner's chip, the
  world map node (replacing the unpublished PNG emblems, or beside them:
  §13 Q4), party cards' location line, the party status dialog, the loading
  curtain's title card for a region map (doc 66), and the region map's own
  board.
- **Why SVG, not PNG strips**: crisp at every `--ui-magnification`, tiny,
  themeable through tokens, and CSS animation pauses with reduced motion for
  free. Pixel style is kept by drawing on a 32-unit grid with
  `shape-rendering: crispEdges`.

---

## §9 A new gate map that follows the story (Owner: "a new dungeon gate map to more connect with the story")

**Decided 2026-11-03 (§4.0 item 1):** the story layer is the gate's Map view, always on and subtle; no act banners, no toggle.

The world map (doc 41) draws the graph of regions. **Proposed:** a **story
layer** over the same painting, shown from the gate's **Story** tab with a
"Map" toggle (list ↔ map), and from the Regions tab:

- **The pinned campaign's route** drawn as a path through its regions in act
  order (doc 68 §1: Hometown Wilds → Sealed Coast → Spine of the Sky →
  Riven Hours → World's Edge), each segment labeled with its act, walked
  segments solid, the next one dashed.
- **Act banners** at each region: "Act 2 · The Toll", with required /
  total dungeons cleared.
- **Story beacons** (doc 68 §3.6's lamp) on any region holding an unplayed
  scene; the pinned campaign's beacons bright, others dim (doc 68 §4).
- **Region nodes get both actions** (doc 68 §5): Enter a dungeon (opens the
  Story/Free list scoped to that region) and Visit [region] (when a map
  exists).
- **Your party** on it: a small portrait flag per member at their region
  (from §8.1's `placeKey`).
- Regions outside the pinned campaign stay drawn but desaturated (still
  enterable: "Dungeons stay enterable from the plaza gate so nobody gets
  lost", doc 68 §5).

Data: a new `CAMPAIGN_ROUTE` per campaign (ordered `{act, regionId,
dungeonIds, required}`) beside the campaign module, the single source for
the Story tab, the map layer and the act card (doc 68 §3.6). Art: one
overlay layer (path, banners, lamps) in SVG over the existing backdrop; no
new painting is needed for v1. A repainted map with the act regions
foregrounded is an art ticket for later (§11 G7).

---

## §10 Data the screens need: what exists, and what has to be made

### 10.1 Exists

| Need | Source |
|---|---|
| Spawn pools with weights and floor bands | `DUNGEON_SPAWN_TABLES` `features/dungeon/config/dungeon-spawn-tables.generated.ts:5`; `SpawnEntry` `dungeon-registry.ts:39-54`; floor filter `buildEnemyPool` `features/dungeon/services/dungeon-run.service.ts:853-883` |
| First clear | `PmdProgress.clearedIds`, `firstClearedAt` `core/services/database/database.service.ts:399-415`; `ProgressService.clearedIds`/`isCleared` `progress.service.ts:52,109` |
| Floors, levels, boss, band | `DungeonDef` `dungeon-registry.ts:104-127`, `DUNGEON_FLOORS` `:166-183`, `enemyLevelForFloor` `:297`, `bossLevel` `:308`, `recommendedLevel` `:345` |
| Team level cap | `firstClearLevelCap` `features/dungeon/lib/progression/first-clear-cap.ts:92`; previews `dungeon-entry-info.ts:57,96`; threshold `BALANCE.firstClearCapMinRecommendedLevel` `balance.config.ts:694` |
| Accepted missions per dungeon | `dungeon-select-dialog.component.ts:1925-1934`; cap `BOARD.maxAcceptedMissions` `balance.config.ts:4888-4891` |
| Story quests per dungeon | `features/story/config/story-quests.ts:14-35`, `availableStoryQuests` `:487` |
| Story beats homed in a dungeon | `StoryBeatDef.home` `features/story/lib/campaign.ts:43-87`; Act 1 anchors `campaigns/act1.campaign.ts:69-149`; `StoryStateService.hasBeat` `:136` |
| Regions, threads, placements, gates | `regions.config.ts:63-118`, `:133`, `:288`, `:545`; `ProgressionService` `progression.service.ts:65-101` |
| Raid, Pit | `RAID_SCHEDULE` `libs/pmd-shared/pmd-contracts/src/raid-gen.ts:65`; `RaidScheduleService.current` `:54`; `raid-config.ts:51-101`; `pit-config.ts:18-50` |
| Base camps | `camps.config.ts:33-125`; `habitatOf` `shared/lib/camp-housing/camp-housing.ts:71`; doc 65 §5 |
| Portraits | `loadSpeciesPortraitUrl`/`loadSpeciesArt` `shared/lib/portraits/species-portrait.ts:67,76`; `PortraitLoaderService` `portrait-loader.service.ts:33` (URL shape `:53-57`); `SpeciesArtCache` `species-art-cache.ts:21`; `app-pokemon-icon` |
| Moves | `PMDMove` `shared/lib/pokemon-data/pmd-types.ts:4-46`; `moveDetails` `pmd-move-adapter.ts:251-282`; range keys `move-details.component.ts:8,11` |
| Items | `ITEM_REGISTRY` `shared/config/item-registry.ts:681`, `ItemDef` `:201`; icons `item/<texture>.png` `shared/lib/items/item-icon.ts:40`; `app-item-icon` |
| Type colors | `TYPE_COLOURS`, `typeChipColours` `shared/config/type-colours.config.ts:7,47`; `app-type-chip` |
| EXP | `EntityStats.xp` `entity-types.ts:322`; `levelForXp` `xp-engine.ts:52` |
| Peer state | `PeerPresence` `party-session.service.ts:233-367`; `peers` `:803`; `party-status.ts:78-130` |
| Log lines | `LogLine` `log-line.ts:36-39`; `addMessage` `dungeon-turn.store.ts:421` |
| HUD tokens | `src/styles.scss:70-135` (`--pmd-*`, `--hud-panel-*`, `--dhud-*`); `_dungeon-hud-chrome.scss` mixins |

### 10.2 Does not exist (the screens need it)

| # | Missing | Proposed home | Blocks |
|---|---|---|---|
| D1 | **Wildlife rarity tiers** | `wildlifeTiers()` (§4.1), derived from weights; cut points in `BALANCE.gate` | gate wildlife |
| D2 | **Dungeon → campaign act** | `CAMPAIGN_ROUTE` per campaign (§9); Act 1 from `act1.campaign.ts`, Acts 2-4 from doc 68 §1 as each act is approved | Story tab, Featured, map layer |
| D3 | **Per-dungeon thumbnail art** | `feature/gate/thumb/<tileset>.png` (128×96), cut offline from each tileset's atlas by a script; fallback chain in §4 [O] | list rows, banner |
| D4 | **Events registry** | `GATE_EVENTS`: `{id, kind, startsAt, endsAt (server day), dungeonId?, titleKey, iconKey}`, read on the server game day (doc 68: Jirachi on the server clock) | Events tab |
| D5 | **Difficulty** setting | none until §13 Q1 | [L] |
| D6 | **Peer location detail** | presence fields `dungeonId?`, `placeKey?` + `parse.ts` validator + `locationLabelFor` | location lines, map flags |
| D7 | **Region maps** | doc 68 §5 / §3.2 item 2 (Saltlight, Skyreach Steps as `DistrictScene` + Zosma rooms) | Visit [region] |
| D8 | **Region icons** (animated SVG) | `app-region-icon` + 13 SVGs | §8.2 everywhere |
| D9 | **Log entity refs and tones** | `LogParamValue` ref variant + `LOG_TONES` | §5 |
| D10 | **HUD prefs** | `DungeonHudPrefs` in `UiSettingsService` | folds, minimap size |
| D11 | **Dungeon input group** | `INPUT_ACTIONS` `dungeon` group | 1-4, Shift+1-8, M/P/L/J, F6 |
| D12 | Per-dungeon **recruit** and **monster house** flags | `DungeonDef` optional `recruit?: 'yes'|'boss'|'no'`, `monsterHouse?: number`; the generator reads the latter. Until then the chips use the global rules | flag chips (accurate per dungeon) |
| D13 | **Quick-slot pinning** (v2) | **Built 2026-12-09** (#6105): one string in the profile's synced settings bag (`QUICK_SLOTS_SETTING`, no schema bump), held by `QuickSlotsService`; see [I] | pinned [I] |
| D14 | Dungeon **name i18n** | `DungeonDef.nameKey` (`dungeon.name.<id>`) read through `dungeonName` / `dungeonNameById` (`dungeon-registry.ts`). **Keyed 2026-11-18**: every registry dungeon has its en row; es and ja wait for the translation pass, and a def with no key (a raid, a story run, the dojo) still says `displayName` | es/ja gate |
| D15 | A **"seen" dex** | not needed: the reveal is tied to the clear (Owner rule). Noted because a later "seen in the wild" reveal would need it | none |
| D16 | **Story descent length** ("Story: N of M floors", doc 71 §15 items 3 and 4) | `storyDescentFor(dungeonId, beat)` in `story-descents.config.ts` (the floors) and the director's `bossBeatAt(dungeonId)` (whether the descent applies now); the full depth is the registry's `floors + 1`. **Built 2026-11-04** (G11): the detail pane's Floors tile and the Story row say both while a descent applies (eight Act 4 dungeons; the Silent Chasm's is 40 of 99), the full depth hidden until the first clear | Story tab, [P] Depth tile |

---

## §11 Phased plan: independently mergeable tickets

Each ticket names its narrow `touches`. All paths under `src/app/` unless
written in full. Every ticket follows the app's checklist (lint, typecheck,
`test:dir` while iterating, one full `pnpm run test`), adds i18n keys with an
English row (`i18n-keys.spec.ts`), and keeps `combat-replay.golden.spec.ts`
green. UI tickets prove keyboard, pad and screen-reader paths in specs; e2e
changes go into an existing probe (`ui-scale-probe` for layout), not a new
file (CLAUDE.md "A browser test has to need a browser").

### Phase 0: foundations (no visible change; parallel)

| # | Ticket | Touches | Depends |
|---|---|---|---|
| F1 | **Built 2026-11-03.** `wildlifeTiers()` + `BALANCE.gate.wildlifeTierCuts` + table spec over every registry dungeon (each has ≥1 common; no species twice). Also exports the pure `tierWildlife(table, floors)`; sprite-less species are dropped exactly as `buildEnemyPool` drops them | `features/dungeon/lib/wildlife/**` (new), `shared/config/balance.config.ts` | — |
| F2 | **Built 2026-11-03.** Log entity refs + `LOG_TONES` + segment renderer (pure: `segmentLine(line, translate)`), specs; no call site changes. Deviations: `LogTone` lives in `log-line.ts` (so `LogLine.tone` needs no import cycle); tone is family default, then `LOG_TONE_OVERRIDES` per key, then a side rule for damage and faint keys (your side, peers included: `hurt`/`danger`; a foe: `hit`). The two readers of stored/wire lines learned the ref variant so H9 cannot drop lines: `parseLogLine` (refs and an optional `tone`, validated) and the last-run log reader in `dungeon-run.service.ts` | `shared/lib/log-line/log-line.ts`, `log-tone.ts` (new), specs | — |
| F3 | **Built 2026-11-03.** `DungeonHudPrefs` in `UiSettingsService` (`dungeon-hud-prefs.ts`). Only CHOSEN fields are stored (`dungeonHud` in `pmd:ui-settings`); `dungeonHudPrefs(phone)` fills the rest from the layout default, so a phone keeps its folded cards/log until unfolded. `toggleDungeonHudFold`, `cycleMinimapSize` for H1/H5-H7 | `core/services/ui-settings/**` | — |
| F4 | **Built 2026-11-03.** `dungeon` input group (move 1-4, item 1-8, M, P, L, J, F6/R3) in `INPUT_ACTIONS` + Controls dialog section "In a dungeon". Deviations: the minimap ships with **no pad button**, not View: SELECT already toggles chat in a dungeon and is the report shortcut (the pad reaches the map button through focus mode, and can bind one); digits are matched by physical key (`event.code`) in `eventToken`, so Shift+1 is item 1 on US and AZERTY alike; the section is listed after the town surfaces so their refusals still name their own action first. P is also the ?debug species picker in a dungeon (developer only); H5 should move that hotkey; the action ids are `dhud.*` (`dhud.move-1`, `dhud.minimap`, …), not `dungeon.*`, which is an en.json namespace the key spec would read them as | `shared/config/input-bindings.config.ts`, `features/settings/ui/dialog/controls-dialog/**` | — |
| F5 | **Built 2026-11-03.** `app-region-icon` + 13 inline pixel-art SVGs (32-unit grid, crispEdges, doc 31 outline) + reduced motion (in-game or OS, live) + grayscale-distinct spec (pairwise silhouette and luminance margins, also at 16px). Art is run-length data in `region-icon.art.ts`; each icon loops 1.5-3s on its own layers | `shared/components/region-icon/**` (new), inline | — |
| F6 | **Built 2026-11-03.** New tokens `--dhud-log-foe` (#ff9e8f, 4.9:1 on the log scrim) and `--dhud-log-danger` (#ffa0be, 5.1:1; rose, not the doc's unspecified red, so it reads apart from the foe salmon) + contrast rows for every log color on the scrim and the panel over white; canvas mirrors `DHUD_LOG_FOE`/`DHUD_LOG_DANGER` | `src/styles.scss`, `shared/config/ui-colours.config.ts` + spec | — |

### Phase 1: the HUD

| # | Ticket | Touches | Depends |
|---|---|---|---|
| H1 | **Built 2026-11-03.** Grid re-layout: minimap to top-right, floor/turn pill top-center, bottom-bar slot reserved. Areas `party pill map / party banner map / party . requests / bar bar bar`; M cycles the map large, small (360x240 cap), hidden (its Specs/Blinder notices stay up). The pill (`floorPillTotal`: `def.floors + 1` counting the boss floor; none in the Pit, raids, dojo bouts) is plain text, not live. Deviations: the chat log stays in the HUD dock (bottom-right) until H8, so the bar sits above the dock's reach; the bar folds in any cutscene (the story box covers it) and with the phone fold, so it is NOT a boss-camera cover: `measureHudCovers` now reads the team, the pill and the map. The camera framing offset for the bar (§12 risk 1) is not done: the bar is translucent over the floor edge, measure it with H10 | `dungeon-hud-overlay.component.ts`, `dungeon-minimap.component.ts` (size input), new `dungeon-floor-pill.component.ts`, `features/dungeon/lib/cutscene/scene-covers.ts` | F3 |
| H2 | **Built 2026-11-03.** Leader block [G]: the face (`app-dungeon-hud-portrait`, grayscale when down) inside a conic ring that IS the HP meter (`role=img`, "HP 14 of 19"; its edge goes solid, dashed, dotted with the tone, so not color alone), numerals under the ring, name row, weather and status chips, EXP bar (`expProgress`: this level's threshold to the next; a capped body fills toward its REAL next level; "top level reached" at 100), belly. The top strip, floor plate and ally tray are gone (the floor is the pill's, allies are H5's cards). Deviation: no "Pain" face swap (portraits load the Normal emotion only) | `dungeon-hud-overlay/leader-panel/**` (`hud-portrait.component.ts`, `exp-progress.ts` new), `dungeon-status-panel.component.ts` | H1 |
| H3 | **Built 2026-11-03.** Move cards [H]: four `libGameBtn` cards in ONE roving toolbar "Moves" (key, name, linked flag, type chip, short range word, category/power, PP and 10 pips, state word); named in reading order with the state ("Sealed", "no PP", "Allies in range"), refused cards `aria-disabled`, empty slots dashed cells. Keys 1-4 through the overlay. Cast via `castMoveSlot` (new `move-cast.ts`), the SAME guard and friendly-fire confirm the wheel now calls (§12 risk 2). Blocked while the ground menu, wheel, a dialog or a scene owns input; a pointer press never takes focus (Space stays the walker's). Deviation: hidden on a phone until H10 (the wheel is the phone's caster) | new `dungeon-move-cards.component.ts`, `move-cast.ts`, `dungeon-move-wheel.component.ts`, `dungeon-hud-overlay.component.ts` | H1, F4 |
| H4 | **Built 2026-11-03.** Quick items [I] (auto-fill: `quickItemSlots`, berries, seeds, orbs, then the rest, bag order inside each, sticky stacks left out) in a 4x2 roving toolbar named "Oran Berry, 3, Shift + 1"; Shift+1-8 through the overlay. A slot goes through the ground menu's OWN Use path (`quickUse`: target picker where the bag would ask, sticky refusal, throw-only opens Throw); since 2026-12-04 it opens the stack's action list instead (`activateQuickSlot`, see [I]). Bag/Menu buttons [J] (`openFromHud('items'/'main')`, a second press closes). Deviation: "usable" read as every non-sticky stack; on a phone the slots fold away (the Bag shows the count) until H10 | new `dungeon-quick-items.component.ts`, `quick-items.ts`, `dungeon-ground-menu.component.ts` (`openFromHud`, `quickUse`) | H1, F4 |
| H5 | **Built 2026-11-03.** Party cards [A]: AI allies first, then peers, each a `role=group` card labeled by its name, with portrait, level, HP meter, Down and status chips (peers' from presence `st`); a peer's place (`locationLabelFor`) only when it is not our floor. Folds (P or the chevron, `aria-expanded`) to a strip of faces whose bars are `role=img` "Bulbasaur, 13 of 22 HP" / "…, down". The `?debug` species picker moved from P to O. Deviations: kept as `party-sidebar.component.ts` (no rename); the rail's MP controls (chat, mute, report) stay in the rail under the cards and hide while the cards are folded, rather than moving into a group footer | `party-sidebar.component.ts`, `dungeon-status-panel.component.ts` (ally tray removed), `dungeon.scene.ts` (debug key) | H1, F3 |
| H6 | **Built 2026-11-03.** Requests tracker [D]: headed `Requests {{done}}/{{taken}}` (spoken "Requests: 1 of 2 done"), always shown, with "No requests taken. The square's board has some." when empty; folds with the chevron (`aria-expanded`, `aria-controls`) or J. Deviation: no store change, `taken` is `missionObjectives().length` (one objective per accepted mission today); the cap stays 8 | `dungeon-mission-tracker.component.ts` | F3, F4 |
| H7 | **Built 2026-11-03.** Toolbar [E] (`app-dungeon-hud-toolbar`, a roving toolbar "HUD view" over the bar: Map cycles the size and names it, Team and Log fold with `aria-expanded`, Face in place is an `aria-pressed` toggle read by `DungeonPlayer` through `faceInPlaceToggled`; pointer presses never take focus). HUD focus mode: F6 / pad R3 (`dhud.hud-focus`) walks `HUD_FOCUS_GROUPS` (toolbar, moves, items, Bag/Menu, party, requests, log) and past the last hands the game back; Escape / pad B leave and restore focus; d-pad is arrows and A presses inside it; focus leaving every group, the floor ending or a scene ends it. `hudFocusActive` is read by the scene's `isDungeonInputCaptured`, the ground menu (keys and pad), the move wheel, the emote wheel, the chat picker and `reportPadClaimed`. Announcer: one hidden polite `role=status`, `HudAnnouncerService` (700 ms gap, a burst coalesces to its newest, urgent lines queue, cap 4); `hudAnnouncements` says crossings only (down, low HP at a quarter, a peer's new place, a request done). Deviations: no Shift+F6 (backwards); "is down" is left to the log when read-aloud already speaks danger lines (§12 risk 5); peers' place words are said only where the watch has them (no new wire field) | `dungeon-hud-overlay.component.ts`, new `dungeon-hud-toolbar.component.ts`, `hud-announcer.service.ts`, `hud-announcements.ts`, `hud-focus.ts`, `dungeon-turn.store.ts`, `dungeon.scene.ts`, `dungeon-player.ts`, ground menu, move wheel, emote wheel, `phaser-game.component.ts`, specs | `dungeon-hud-overlay.component.ts`, new `dungeon-hud-toolbar.component.ts`, `hud-announcer.service.ts` (new), the scene's input-suppression read | H2-H6 |
| H8 | **Built 2026-11-03.** Dungeon rows render `dungeonLogView` (new `chat/dungeon-log-view.ts`): `data-tone`, an `aria-hidden` 8-unit glyph whose SHAPE differs per tone (SC 1.4.1), names bold and colored by side, numbers and terms bold; the row's name stays the plain sentence. Fold: L, the toolbar's Log and a chevron on the resting log (`aria-expanded`) fold it to its newest line. "Read battle log aloud" (Off / Important / Everything, default Important, stored once chosen) is a native radio row in Settings under Language; Important forwards danger, level-ups, rewards and your own hurt, through the H7 announcer. The log moves bottom-left on a desktop (§3 [F]): the HUD dock gained a start lane (`dockSide`), publishing `--hud-dock-start-inline-size` / `-block-size`, which the bar's width and the party column's height give way to. Deviations: older-line dimming not done; on a touch device the log stays in the end corner (the dock's touch anchors) | `chat-widget.component.ts`, `dungeon-log-view.ts`, `hud-dock.*`, `audio-settings-dialog.component.ts`, `ui-settings.service.ts`, `en.json`, specs | `chat-widget.component.ts` (dungeon line template), settings dialog row | F2, F3, F6, H7 |
| H9 | **Built 2026-11-03.** One pass, not several PRs: `who(entity)` (new `log-ref.ts`: peer, self, ally, neutral for passives, else foe) replaces the bare `speciesName` in every `dungeon.log.*` call in ability, combat, confusion, IQ, item-use, party-strike, adapter, status, tile, trap and turn-engine code (combat, status, exp, item and belly families); recruit lines tag the asking wild `neutral` and the joiner `ally`. Received lines map a sender's `self` to `peer` (`multiplayer/parse.ts`). Words and outcomes unchanged: `combat-replay.golden` green and not regenerated; `party-strike.golden.spec`'s replacer prints refs as their names, so its fixture is unchanged too. Deviation: lines emitted outside `turn-system/**` (boss floor, the scene's declined recruit) still pass bare names and render plain bold | `features/dungeon/lib/turn-system/**`, `multiplayer/parse.ts`, `testing/log-text.ts`, specs | `features/dungeon/lib/turn-system/**` | F2 |
| H10 | **Built 2026-11-03.** Landscape phone: two move cards and a "More" card that opens the wheel latched (`requestMoveWheel`; a tap, Escape or a spoke closes it, a Q release does not), the quick slots stay folded behind the Bag count. Portrait phone (`PhoneLayoutService.portrait`): the bar is the leader block plus Bag/Menu, no move cards (the wheel casts). Camera framing (§12 risk 1): the overlay measures the bar's cover (`hudBarCover`) into `DungeonTurnStore.hudBarCover`, and the scene sets `followOffset.y = hudBarFollowOffsetY(...)` every frame (new `rendering/hud-bar-framing.ts`). `ui-scale-probe` now checks the pill, `.bottom-bar`, move cards (not on a portrait phone, where they must have no box), quick items and the toolbar against the chat button, and the bar against the resting log. **Playwright NOT run.** Deviations: the offset is measured, not a constant; the minimap's pad button is still unset. Original note: Note from H1-H6 (not run, no e2e in that batch): the probe's `expectHudClearOfChat` and portrait-phone box checks still read `app-dungeon-status-panel` (now the leader block, inside the bottom bar), the minimap and the rail; add `app-dungeon-floor-pill`, `.bottom-bar`, `app-dungeon-move-cards` and `app-dungeon-quick-items`, and hold the bar clear of the dock's chat button on every viewport | HUD components above, `e2e/tests/ui-scale-probe.spec.ts` | H2-H8 |

### Phase 1, round 2: the owner's 2026-11-04 playtest

Built 2026-11-04 in one pass (no separate tickets), after the owner's second
local playtest. §3 is rewritten to match; these notes say what changed and
where.

| # | Change | Touches |
|---|---|---|
| H11 | **Built 2026-11-04.** Opaque panel family: `--dhud-panel-bg` #0b1633 and `--dhud-panel-top` #18306b, both solid (was translucent navy), mirrored as `DHUD_PANEL_BG`; every text pair re-measured on them in `ui-colours.config.spec.ts`. Gold levels (`--dhud-level-text`) and gem dividers (`app-hud-divider`, `chrome.gem-divider`, `axis` x or y, `aria-hidden`) between panel sections and bar cells | `src/styles.scss`, `_dungeon-hud-chrome.scss`, new `hud-divider.component.ts`, `ui-colours.config.ts` + spec |
| H12 | **Built 2026-11-04.** Party panel [A]: the rail, the leader's row (`app-dungeon-status-panel`, moved out of the bar) and the teammates' rows in ONE top-left `section#dhud-side-panel`, HP bars aligned at one x by indented faces, collapsed by a right-edge tab (`aria-controls`, `aria-expanded`, P) to a column of faces over thin bars. Deviations: the leader's conic HP ring is gone (a one-line bar with numbers); [A'] the team strip above the bar no longer exists; `party-sidebar`'s own fold was dropped | `dungeon-hud-overlay.component.ts`, `dungeon-status-panel.component.ts`, `party-sidebar.component.ts`, `_dungeon-hud-chrome.scss` (`$member-*`, `$side-width*`) |
| H13 | **Built 2026-11-04.** Bottom bar shorter (`chrome.$bar-height` 156px) and wider cards: three rows (key, name, `app-type-icon` badge / type, range, state / category, power, PP) plus pips, tinted by type (`typeTint` in `type-colours.config.ts`, AA by its spec). The bar is move cards, a vertical gem divider, quick items with Bag and Menu | `dungeon-move-cards.component.ts`, `dungeon-quick-items.component.ts`, `type-colours.config.ts` + spec |
| H14 | **Built 2026-11-04.** Log bottom-left at the bar's height: the resting chat panel is `chrome.$bar-height` tall in the widget's em (`design-em()`), "Log" as a gold tab on the top edge, the fold arrow in the corner, the transcript scrolls | `chat-widget.component.ts` |
| H15 | **Built 2026-11-04.** Requests tracker [D] right under the minimap (320px, `.requests-slot`), since a scene's story-box portrait covered it by the bar | `dungeon-hud-overlay.component.ts` |
| H16 | **Built 2026-11-04.** Level-up panel `app-level-up-panel`: face, name, "Lv. 5 > 6" ticking, six stat rows dropping in with "+N" and a sparkle each (`LEVEL_UP_TIMING`, ~1.3s intro, 2s hold), PMDO's `sound/fanfare/LevelUp.ogg` at 0.25 plus a menu tick per row through Phaser's sound manager. Fed by `AppEvents.LEVEL_UP` (our team only, never sent to the party; repeats merge). `aria-hidden`, one sentence to `HudAnnouncerService`; reduced motion drops pop, tick and sparkles. Anchored beside the leader's row through the overlay's `--dhud-side-edge` / `--dhud-leader-top` (top center on a phone). **2026-12-27:** on a phone, and wherever the picture is too short for it at the player's text size (`level-up-fit.ts`), it stands in the middle of the whole screen instead, through `PmdBandSheetDirective` ([pictures](../reference/level-up-panel/index.md)) | new `level-up-panel/**`, `features/dungeon/lib/progression/level-up-summary.ts` + spec, `event-types.ts`, `turn-engine.ts`, `item-use-handler.ts` |
| H17 | **Built 2026-11-04.** Settings navigation: Up/Down (arrows, W/S, d-pad) move between rows, Left/Right change the focused slider or radio, through `DialogService`'s existing roving walk (`adjustFocusedRange`, `cycleFocusedRadio`), not a new pattern | `audio-settings-dialog.component.ts`, `core/services/dialog/dialog.service.ts` + specs |
| G10 | **Built 2026-11-04.** Gate Map view no longer stalls the open: `app-gate-map` shows the existing loading line and indeterminate `lib-progress-bar` (`aria-busy` on the host) and stages the painting only two animation frames after first paint; the node buttons are there from the first frame, so the keyboard never waits on the art | `overlays/world-map/gate-map.component.ts` |
| G11 | **Built 2026-11-04.** D16 "Story: N of M floors": while the director's due boss beat makes a run a story descent (`storyDescentFor` + `bossBeatAt`, read once when the gate opens), the Story row's line and the detail pane's Floors tile give the descent's length and the full depth (`def.floors + 1`). The full depth follows the floor-reveal rule: before the first clear it reads "Story: N floors (full depth unknown until cleared)" (`revealedStoryDepth` in `floor-reveal.ts`) | `set-out-dialog.component.ts`, `dungeon-select-dialog/gate-info.ts`, `features/dungeon/lib/floor-reveal.ts` + specs, `dungeon_select.info.value.floors_story*` and `set_out.row.story_floors*` |
| H18 | **Built 2026-11-04.** Hub clock (#3118) in the HUD panel family: `chrome.panel-frame` (the opaque #0b1633 gradient), a gold "Town time" header strip (`story.hub.clock.label`) naming it as the server town's clock and not the player's own zone, the time in the gold level color, a vertical gem divider (`app-hud-divider`) before the phase. The Zosma online badge under it re-measures its offset from the clock's new height | `overlays/hub-clock/hub-clock.component.ts`, `overlays/hub-online-badge/hub-online-badge.component.ts` |
| H19 | **Checked 2026-11-04.** Dungeon menu declutter (#3116) is covered by the 11-03 HUD pass: Throw lives in Items, no Wait row, Unstuck in Options, Status first in each party member's actions. "Co-op" stays a top-level row (owner playtest 11-03), which replaces the ticket's "Connection under Party" | `dungeon-menu` rows, `wiki.content.ts` |
| U1 | **Built 2026-11-04.** Dialog follow-ups: the frame's close X top-aligns to the header's first row (not the center of a multi-row header); the duplicate rule above footers (team, wareshop and similar) is gone, the frame's foot band draws the one divider; the Set Out gate and the most-used dialogs use the UI foundation tokens (`--ui-space-*`, `--ui-icon-*`, `--ui-target-*`, `--ui-radius-*`) in place of raw px | `pmd-dialog-frame/**`, `set-out-dialog/**`, team, shop, storage, board dialogs |

### Phase 2: the gate

| # | Ticket | Touches | Depends |
|---|---|---|---|
| G1 | **Built 2026-11-03.** The square's gate (`hub-world.scene.ts` `openDungeonSelect`) now calls `WorldMapService.openGate()`, which opens Set Out Exploring; the doc 41 map stays one press inside it (header **World map** button, `data-set-out-world-map`) and `open()`/`close()` are unchanged. Row builders extracted to `dungeon-select-dialog/gate-rows.ts` and the entry facts to `gate-info.ts`; the old dialog uses both, its specs unchanged. Breakpoints follow the pane's own width (`setOutLayoutFor`: wide ≥1100 is three columns with a vertical rail, medium ≥700 puts the rail on top, narrow pages list then detail). `PmdTabStrip` gained `orientation="vertical"` (Up/Down, Home/End) and a per-tab state line. Deviations: tabs are partial. Free Exploration (the default) is today's region list; Raids already lists the Pit and the weekly raid (a head start on G6); Featured, Story and Events show a `role=status` empty state; Regions is hidden until R2. The header [M] count (taken / `BOARD.maxAcceptedMissions`, in words for a screen reader) is built here; G4's per-place requests and filter are not. The list's thumbnail slot kept the index glyph until G7 filled it. Outside these files: `libs/pmd-shared/pmd-capture`'s `openGateMap` expected the map straight off the door, so `e2e/helpers/boot.ts` wrapped it locally (open the gate, press World map); the lib's copy has since learned that step. e2e not run | `features/dungeon/ui/dialog/set-out-dialog/**` (new), `dungeon-select-dialog/gate-rows.ts` + `gate-info.ts` (extracted), `features/town/services/world-map.service.ts` (door), `pmd-tab-strip/**`, `e2e/helpers/boot.ts` | — |
| G2 | **Built 2026-11-03.** Pure model `gateDetail()` (every word decided there, spec'd) + presentational `app-set-out-detail`: banner (kickers Story/Cleared/New/Trials/Raid/Locked, title, region + band subtitle, F5's `app-region-icon` at 48px, decorative), the old pane's facts as tiles plus a level-cap tile that always states an answer (cap / possible cap online / none), flag chips (recruit, recruit-boss, recruit-none, Monster Houses, Story), story quests with their take button, rules and the party-cap note. Selecting a row updates it; choosing arms it. A shut door shows `???` and its reason only. Deviations: Wildlife is G3, requests are G4; no placeholders left for them. The Story flag reads `playableStoryCampaigns` beats homed in the dungeon (`dungeonBeatHomes`) that the save has not played | `set-out-dialog/detail/**` | G1 |
| G3 | **Built 2026-11-03.** Pure `gateWildlife()` / `revealTiers()` (`detail/wildlife.ts`, spec'd): common and uncommon always show; rare and very rare are ONE "?" tile per tier until the local player's first clear (`ProgressService.isCleared`), so neither species nor count leaks; empty tiers are left out; the Pit gets a sentence (its wildlife changes every five floors), the raid reads its source dungeon. `app-set-out-wildlife` loads faces with a `resource()` keyed on the dungeon, four at a time, stopping between batches when the selection changes; tiles (`app-wildlife-tile`) are named skeletons (shimmer off under reduced motion) until the face lands, one list per tier named by its label. Deviation: faces go through `SpeciesArtCache` (gained `has()`), not a new cache | `set-out-dialog/detail/wildlife.ts`, `wildlife-tile.component.ts`, `set-out-wildlife.component.ts` (new), `species-art-note/species-art-cache.ts` | G2, F1 |
| G4 | **Built 2026-11-03.** `placeRequests()` / `requestCounts()` (`detail/place-requests.ts`, spec'd): a place's taken requests first (by doc id, the board's Accepted row id), then today's untaken notices, each a button whose name says title, floor, difficulty, state in words and that it opens the board; pressing it opens the bulletin board on that tab with the cursor on that posting (new optional `BulletinBoardDialogData`; the board's one-shot cursor move is an `afterRenderEffect`). Rows carry a "N on the board" chip. The rail's "Places with notices" filter (Story and Free Exploration) is an `aria-pressed` toggle remembered per device (`gate-prefs.ts`, guarded storage). Deviations: the board is the day's seeded `generateDailyBoard(serverClock.gameDay())`, the board's own offline source, rather than a new board-service read; a toggle button stands in for a checkbox (ngx-ui has no checkbox primitive) | `set-out-dialog/**`, `bulletin-board-dialog.component.ts` (`DIALOG_DATA`) | G2 |
| G5 | **Built 2026-11-03.** `CAMPAIGN_ROUTE` derived from the campaign modules for the approved acts, 1-4 (a spec holds it to exactly those; Acts 1-3 since 2026-11-03, Act 4 since 2026-12-14, doc 71 §15 items 3 and 20): Act 1 is dungeons 1-10 with seven required (its beats' dungeons plus the Frosty Forest and Buried Relic boss scenes), Acts 2-4 from `movements`, Acts 3 and 4's required groups from `completionRequires` (Wyvern Hill OR Far Amp Plains is one group; Act 4's six clears are six). No epilogue is an act of the route (`act4-epilogue` has no dungeons). On the map's story layer (R3), Act 4's segment, once the act is open, is the road in Alakazam's hand: the cutscene map's dotted red line, one shared style (`alakazam-hand.styles.ts`), whose dash and weight differ from the other acts' trail as well as its color (WCAG 1.4.1). Featured is now the gate's first tab: continue the story (the current act's first open place with an unplayed scene, else its first needed one), events on now, places with a request taken ("Ongoing"), the weekly raid while unclaimed; at most six, each place once, every kicker a word. Story lists each act as a fold (state word, required met/needed; a locked act says which act opens it, an unreleased one "Coming soon"), its places marked Required/Side trip (the second word read "Optional" until 2026-11-10, when the owner took it to grade the quest taken there: a side-trip place's detail now adds "A side trip: Act N can finish without it") with the "Story waits" beacon chip, and a **Show on the map** button that opens the world map with the story layer (R3). Deviations: one module `features/story/lib/campaigns/campaign-route.ts` for every act rather than `act1.route.ts`; Act 1's two boss-scene dungeons are listed by hand (no beat names them) | `set-out-dialog/**` (`set-out-rows.ts`, `detail/route-detail.ts` new), `features/story/lib/campaigns/campaign-route.ts` (new) | G1, D2 |
| G6 | **Built 2026-11-03.** Raids lists the Pit under a "Trials" kicker and the weekly raid under "Weekly raid"; Events lists `GATE_EVENTS` that are on (`activeGateEvents`: dated events by game day, inclusive; Jirachi's Week from day 1 until its last day is played, "Day 3 of 7" in the row), else a status line; the rail's line counts what is on. No Base Camps tab. Deviation: Jirachi's Week is per save (it follows the save's Jirachi day beats), not a server event | `set-out-dialog/**`, `features/dungeon/config/gate-events.ts` (new) | G1 |
| G7 | **Built 2026-11-03** (art not uploaded). `pnpm run gate:thumbs [--from dir] [--out dir] [Tileset...]` cuts a 128x96 room (wall band, floor, a strip of the secondary terrain) from each tileset's dungeon atlas (`composeGateThumb`, pure and spec'd) and prints the upload list; tested on TinyWoods and MtBlaze. `app-gate-thumb` (decorative) follows `gateThumbSource`. **Owner, 2026-12-22:** pictures on uncleared places only, a cleared one keeps its boss's portrait. So: the boss portrait once cleared, the thumbnail on an open uncleared place once its file has loaded, else the region icon, else the row glyph; a locked row never asks. There is no publish flag: a missing file is asked for once a session and leaves the icon. The cut takes the first wall variant with something drawn on it (variant 0 was one flat color in 37 tilesets). The set is staged in `docs/reference/gate-thumbs/`, not uploaded (§14) | `scripts/gate-thumbs.ts` (new), `features/dungeon/lib/gate/gate-thumb.ts` (new), `set-out-dialog/gate-thumb.component.ts` (new), `package.json` | G1 (art upload by operator) |
| G8 | **Built 2026-11-03.** `settingOutMembers()` (pure, spec'd) + `app-set-out-footer`: solo, the local team in slot order (leader, ally); online, you plus every connected player with a state in words (ready, in a dungeon, in a scene: only ready ones go), and partners stay home; invites from `PartyInviteService.outcomes()` named from the Zosma roster (pending, declined, busy, full, no answer; a joiner folds into their presence card). Each card is one spoken label (species, level or capped level, state). Bag summary and a rule line beside the heading; Invite (only inside a world room) opens `openWorldRoster(…, { invitableOnly: true })`; Play Together (pad X, `pmdSetOutPlayTogether`) opens the party dialog; Enter names its place, is `aria-disabled` with nothing chosen and guarded by `claimInput({ guardConfirm: true })`; under the recommended level focus opens on Back and the warning describes both. Deviations: the rule line is the place's first rule or its party-cap note, since §4 [Q]'s "defeat empties the bag" rule could not be confirmed in code; the Invite filter is a new optional `WorldRosterDialogData`. Since #6463 (doc 50 §7a.5) a secondary Join per party run in progress (`joinablePartyRuns`, "Join Ana in Tiny Woods B3F") sits beside Play Together while a member is in a run, with no pad binding of its own, and closes the gate with `{ kind: 'join-run', dungeonId }` for the square to follow. | `set-out-dialog/footer/**`, `world-roster/world-roster-dialog.component.ts` | G1 |
| G9 | **Done 2026-11-03** with §4.0: `DungeonSelectDialogComponent` and its two specs deleted (its only opener was the map overlay's region panel); `dungeon-entry-info`'s helper tests moved to `dungeon-entry-info.spec.ts`; `gate-rows.ts`/`gate-info.ts` stay. Doc 29's sweep now lists `set-out-dialog` | `dungeon-select-dialog/**` | G1-G8 |

### Phase 3: regions, the story map, multiplayer location

| # | Ticket | Touches | Depends |
|---|---|---|---|
| R1 | **Built 2026-11-03** (dialog half; HUD cards adopt it in H5). Presence `dungeonId?`/`placeKey?` (party room only, not in `WORLD_PRESENCE_KEYS`: no `libs/pmd-shared/pmd-contracts` change) + `parse.ts` slug validator (sender checks it too, since a refused field drops the whole heartbeat) + `locationLabelFor` (`features/multiplayer/lib/location-label.ts`) used by the party status dialog. The dungeon scene sends `dungeonId`; nothing sends `placeKey` until region maps exist (D7) | `features/multiplayer/services/party-session.service.ts`, `features/multiplayer/lib/parse.ts`, `features/multiplayer/lib/party-status.ts`, `party-status-dialog.component.ts` | — |
| R2 | **Since 2026-12-12 (#6365 item 3) the Regions tab is gone: Visit is a button at the end of Free Exploration's region strip, pad Y, and Enter a dungeon is the strip's pick itself.** **Built 2026-11-03** (dormant: no region has a map yet). `RegionDef.mapSceneKey?`; the Regions tab exists only once a region sets one. Each region row's detail offers **Visit [region]** (primary, pad Y) only for an open region with a map, absent otherwise, and **Enter a dungeon**, which jumps to the region in Free Exploration; a shut region shows its reason. Visit closes the gate with `{ kind: 'visit', regionId, sceneKey }` and the square transitions to that scene (curtain titled by the region, R4). `DistrictDescriptor.placeKey?` is sent as presence `placeKey`, so a region map built on `DistrictScene` places its party members. Deviations: activating a region row moves focus to its actions rather than arming it; world map nodes keep their own region panel, Visit lives on the gate | `set-out-dialog/**`, `regions.config.ts`, `world-map.service.ts`, `hub-world.scene.ts`, `district-descriptor.ts`, `district.scene.ts` (one line) | G1, F5, D7 |
| R3 | **Built 2026-11-03.** Pure `storyLayer()` (spec'd) + `app-story-route-layer` in the stage's own transform, between the painting and the node buttons: each drawn act's road node to node (Act 1 from the square; an unwritten act draws nothing), an act banner with required met/needed over its first region, a beacon on each region where a scene waits (bright in the current act, still under reduced motion), and a flag per party member (their dungeon's region, the Pit or raid node, a region map's region, else the square). The art is `aria-hidden`; its facts are a polite live summary line and a sentence added to each node's accessible name. The map gains an `aria-pressed` **Story** toggle; the gate's Story tab opens the map with it on (`WorldMapService.layer`). Data (`StoryRouteStateService`, the party) is fetched only when the layer is first shown | `world-map-overlay.component.ts`, `overlays/world-map/story-layer.ts` + `story-route-layer.component.ts` (new), `features/story/services/story-route-state.service.ts` (new), `world-map.service.ts` | G5, R1, F5 |
| R4 | **Built 2026-11-03.** World map nodes draw the animated `app-region-icon` (48, doubled to the old 96 emblem; a shut node grays it with the old filter); the PNG emblems are no longer fetched or waited on (`WorldMapArtService`), and `emblemKey` is typed `RegionIconId`. Party status: a 16px icon beside each member's location (`locationRegionIcon`: dungeon region, Pit, raid, region map; none in town). Loading curtain: `LoadingTitle.regionId?` draws a 48px icon over the card, set for a dungeon floor (`dungeonCardRegion`, by the floor card's dungeon name, so `dungeon.scene.ts` is untouched) and for a region map. All decorative beside words. Deviation: subregion drill-down is later, as briefed | `world-map-overlay.component.ts`, `world-map-art.service.ts`, `world-map.config.ts`, `party-status-dialog.component.ts`, `scene-loading-curtain.component.ts`, `scene-loading.service.ts`, `loading-titles.ts`, `dungeon-floor-entry.service.ts`, `location-label.ts` | F5 |

Phase 3's region maps themselves (Saltlight, Skyreach Steps) are doc 68
§3.2 item 2's tickets, not this doc's.

**Order.** F1-F6 in parallel → H1 → H2-H6 in parallel (2-3 at a time, the
batch rule) → H7 → H8/H9 → H10. G1 can start beside H1; G2-G8 after it.
R1 any time.

---

## §12 Risks

1. **The bottom bar eats the playfield.** 150 design px is 14% of the height.
   Mitigations: the bar is translucent over the floor's bottom edge, the
   camera's framing offset accounts for it (as the HUD dock's reserve does),
   and phone variants shrink it. Measure on the boss floor camera
   (`BossSceneCamera`) before H2 merges.
2. **Two ways to cast.** Move cards and the wheel must go through one
   `submitAction` path, or a sealed/no-PP rule will diverge. H3 reuses the
   wheel's guard functions; no copy.
3. **Focus mode vs. gameplay input.** A missed suppression flag means a key
   both moves the cursor and walks. H7 adds `hudFocusActive` to the same
   place the ground menu's flag is read, with a spec per key.
4. **Log color drift.** Color is only as good as the side passed in.
   Partial sweeps (H9) are safe: an untagged name renders plain bold.
5. **Live-region noise.** "Everything" read-aloud can still flood. Coalescing
   and the default *Important* are the guard; get a screen-reader pass before
   H8 merges.
6. **Spawn tables in the main bundle (604 KB).** Not new, but the gate makes
   it more visible. Moving them to a lazy chunk is a separate perf ticket;
   §4.1's `resource()` already tolerates an async source.
7. **Doc 59 door rules.** Play Together and Base Camps in the gate are second
   doors. Rule 4 permits a shortcut its home door would not refuse; §13 Q3
   asks the owner anyway.
8. **Difficulty touches determinism.** Any Easy/Hard scalar changes combat
   outputs; Normal must stay 1.0 and the golden must stay green; a party
   runs at the host's choice. Not in this doc's tickets until §13 Q1.
9. **Unpublished art.** Region emblems (doc 41 W2) and thumbnails (D3) need
   an operator CDN upload. The SVG icons do not; the thumbnails' fallback
   chain keeps G7 non-blocking.
10. **Doc 68 is a draft.** No act's route (D2) is written into
    `CAMPAIGN_ROUTE` until the owner approves that act. Acts 1-4 are
    approved (Act 4, doc 71, on 2026-11-03) and routed (Act 4 since
    2026-12-14); `campaign-route.spec.ts` holds the route to exactly those
    four, so a fifth act fails it until the owner approves one.
11. **The old gate's specs.** `dungeon-select-dialog` carries a lot of
    behavior (SOS refusal, parked runs, under-level focus). G1 extracts row
    builders rather than rewriting them, and G9 only deletes once every spec
    has a new home.

---

## §13 Questions for the owner: answered 2026-11-03

1. **Difficulty: none.** The game has no difficulty levels. Slot [L] is
   removed from the gate for good, along with D5 and risk 8.
2. **Requests: the cap stays 8** (`BOARD.maxAcceptedMissions`). The gate's
   [M] reads `taken / 8`. The HUD's [D] header reads
   `Requests {{done}}/{{taken}}`: objectives done out of missions taken
   into this run, as §3 [D] proposed.
3. **Play Together: yes, on the gate.** The footer [Q] carries Play
   Together, and its party strip shows **the whole party that will set
   out**: the local team and every multiplayer member who will embark,
   with portrait, name, level and whether they are ready. Base Camps was
   not asked for, so it stays on the plot's sign (doc 59 §2).
   **Joining from the Zosma world:** the invite already exists (doc 50
   §7a.2: the world roster's Invite sends the party code privately in one
   targeted `pInvite`, and the other player gets an Accept/Decline prompt),
   but it is hidden in the roster dialog. The gate's party strip gets an
   **Invite** button that opens the same roster filtered to players in your
   world room, and the strip shows each invite's state (waiting, joined,
   declined, busy) from `PartyInviteService.outcomes()`. A team code stays
   the way to play with someone who is not in your world room.
4. **Region icons: yes, on the world map too.** The animated SVGs replace
   the PNG emblems on the world map nodes. Drilling down into subregions is
   a later idea; build for the regions that exist now.

---

## §14 Open items

- none (owner: a later wish, 2026-12-31) Moving and sizing every HUD piece, not
  only the log and the move bar. The store takes them by id (§3.1); no other
  piece has a handle yet.
- none (proposed as a fleet ticket by job 12663) The log's one line over the
  bar draws its two buttons past its own right end (§7).
- #6365 done: the gate's approved concept (§4 [K]–[Q], §6.2), built on
  2026-12-12 as #6440 to #6443.
- none (the owner's upload, `cdn.plan` with `dir=feature/gate/thumb`) G7's
  104 thumbnails are staged in `docs/reference/gate-thumbs/`, whose README
  has the commands. Nothing in the code waits on it: until a file answers,
  its row keeps the region's icon. Known and left alone: five have a black
  square for the secondary terrain, which is what their tilesets draw
  (Spacial Rift, The Nightmare, Chasm Cave, Chasm Cave Depths, Mystery Jungle
  Depths).
- none (proposed as a fleet ticket by job 10667) D12's recruit half (§10.2):
  a per-dungeon `recruit?: 'yes' | 'boss' | 'no'` on `DungeonDef`, read by
  the gate's flag chips, which still show the global recruit rule. The
  Monster House chip already reads the dungeon (`buildsMonsterHouses`).
- none (owned by doc 68 §3.2 item 2) The region maps behind Visit [region]
  (D7, §11 Phase 3).
- none (idea, not approved) Moving the spawn tables out of the main bundle
  into a lazy chunk (§12 risk 6), and a repainted gate map with the act
  regions foregrounded (§9).
- none (owner: a later idea, §13 Q4) Drilling down from a region icon into
  subregions.
