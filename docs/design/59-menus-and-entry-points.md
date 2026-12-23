# 59 — Menus and entry points: one door per surface

_Provenance: written 2026-10-12 by automated job #2712 (docs only, no code). Every
`file:line` was read at `ee3ca58c`. Line numbers drift, so a child ticket
re-reads its lines first. Code paths are under `src/app/`. Each decision in
§3 is **Decided** by this doc and names the alternative the owner can pick
instead. All seven are built (see Status)._

**Status 2026-10-13: BUILT.** Every §3 decision landed on 2026-10-12, the
day this doc was written: §3.6 the page arrow (#796), §3.5 paging (#797),
§3.3 one Settings dialog (#800), §3.1, §3.2 and §3.4 the seven-row Tab menu
with Chansey as the Register's one door and Escape opening it in town
(#808), and §3.7 the Register's box grid (#814, merged under a
`wip(register)` title, then #826, which made the party the grid's first
cells). Only #796 cites this doc; the rest were matched by what they change.
§4's edits to docs 29 and 08 are in place. Each §3 decision now ends with an
*As built* note; §1 is the inventory **before** the build, kept as written
because it is what the decisions answer, with a note at its end on what
moved. The provenance line above said "None of them is built yet" until
2026-10-13; that was the morning of 2026-10-12.

The game has grown a second, and sometimes a third or fourth, way into most
of its dialogs. This doc lists them, sets the rule for which way is the
"real" one, and decides the cases where the current wiring breaks that rule.

---

## §1 Inventory

### 1.1 Global menus

| Menu | Where | What it holds today |
|---|---|---|
| **Hub Tab / START menu** | `features/town/ui/hub-menu/hub-menu.component.ts:75` (`MAIN_ROWS`) | 10 rows, 11 while Zosma is shown: Bag, Moves, Status, Co-op, [Zosma], Team (the Register, `:727`), Team name, Team Log (`:744`), Last expedition, Options (Settings, `:755`), Controls (`:761`). It is mounted for every scene with `hubMenu: true` in `shared/config/scene-registry.ts` (HubWorld, HomeRoom, Plot, DistrictNorth, DistrictSouth, Club, Restaurant). |
| **Escape, per scene** | see right | **Square:** opens Settings (`features/town/scenes/hub-world/hub-world.scene.ts:1726`). **Guild Grounds, Landing, Plot, HomeRoom:** nothing. **Dungeon:** the ground menu (the menu component owns the key; `dungeon.scene.ts:4714`). **Club:** leaves (`club.scene.ts:540`). **Restaurant:** pauses the kitchen (`restaurant.scene.ts:1639`). |
| **Title main menu** | `shell/scenes/main-menu/main-menu.scene.ts:52` | Play, Player Wiki, Account, Settings → (Audio, Video, Controls, Back). **Video and Controls are `console.info` stubs** (`:92`, `:99`). Only Audio does anything. |
| **Dungeon ground menu** | `features/dungeon/ui/hud/dungeon-ground-menu.component.ts` (`mainRows`, `teamRows`) | Moves, Items, Team, Options, Report a bug, then the context rows (Share seed, Stairs, Rest, Mega, Dev tools, Skip tutorial). Team lists you, your allies and your online teammates, then Connection (the party status screen), shown only in a co-op party (owner, 2026-12-17, §3.2). At `ee3ca58c` it was Moves, Items, Throw, Wait, Settings, Party (tactics), Status, Co-op status, Unstuck, Rest, Mega. |

The in-game control reference already says **"Menu / Items: Tab / Esc"**
(`settings-dialog.component.ts:210`). Only the dungeon behaves that way.

### 1.2 Stations, per map

Walk up, press E. Each map's `openStation` is the one switch.

| Map | Switch | Station → what it opens |
|---|---|---|
| **Square** | `hub-world.scene.ts:615` | gate → world map / dungeon select · shop → Kecleon shop · tmshop → Kecleon (TMs) · bank → Persian bank · storage → Kangaskhan storage (items) · board → bulletin board · party (Chimecho) → Play Together · team (Chansey) → **the Register** (`team-management-dialog`) · guild → Guildmaster story beats · visitor → today's visitor lines · plot → town-feature placeholder · appraisal → Xatu appraisal |
| **Guild Grounds** | `features/town/scenes/district/guild-grounds.scene.ts:516` | guildhall door → **Team Log** (`:524`) · megashop → Kecleon (Megas) · relearner → move relearner · quiz → quiz tent confirm · dojo → dojo · yard → Play Yard opening, then the table lobby · casino → casino · rps → hand game · stadium → Club scene · restaurant → Restaurant scene · yard-chess / yard-gummi / yard-memory → table dialog per game |
| **Landing** | `features/town/scenes/district/landing.scene.ts:223` | spring → Luminous Spring · post → Pelipper's Trade Post · pond → Whiscash Pond |
| **Plot** (anchors) | `features/home/scenes/plot.scene.ts:1981` | door → house interior · sign → home-visit dialog · pond → a line · wares → Kecleon (furniture) |
| **Plot / home** (furniture verbs) | `plot.scene.ts:2041` | sit · sleep · read (bookshelf) → **Team Log** (`:2059`) · chest → storage, home scope · water → garden · play → table dialog · craft → crafting |
| **Club** | `club.scene.ts:1767` | dance → rhythm run · bar → drink · leave → back to where you came from |
| **Restaurant** | `restaurant.scene.ts:856` | chef-table → restaurant lobby · spinda → Spinda shop · records → records board. Walking in also shows the **title card** (Continue / New run / Cook together / Records / Settings). |

### 1.3 Surfaces reachable more than one way

| Surface | Ways in |
|---|---|
| **Register** (`team-management-dialog`) | Chansey `hub-world.scene.ts:642`; Tab → Team `hub-menu.component.ts:727` |
| **Team Log** | Tab; guild door `guild-grounds.scene.ts:524`; bookshelf `plot.scene.ts:2059`; once after the charter beat `hub-world.scene.ts:1964` |
| **Party status** (Connection since 2026-12-17) | Dungeon menu → Team → Connection; party sidebar's Connection button (`party-sidebar.component.ts`); Play Together's button `party-dialog.component.ts:482` |
| **World roster** | Tab → Zosma & Reports → Zosma (Tab → Zosma in a build with no server); Play Together's button `party-dialog.component.ts:490` |
| **Play Together** (party dialog) | Chimecho; chat's invite `chat-widget.component.ts:1692` |
| **Settings** (`settings-dialog`) | Tab; square Esc; title; dungeon menu; restaurant title card `restaurant.scene.ts:980` and pause `:1688` |
| **World map** | gate (step onto it, or its `[E]` prompt); Enter in the square until 2026-11-01, when the owner gave Enter back to chat |
| **Home residents** | residents hotkey `plot.scene.ts:836`; home editor button `home-editor.component.ts:1798` |
| **Restaurant lobby, records** | their stations; the title card's Cook together / Records |

**What moved since this inventory** (2026-10-13; line numbers above are
`ee3ca58c`'s and have drifted). The Tab menu is the seven rows of §3.2
(`MAIN_ROWS`, `hub-menu.component.ts:83`), so Tab → Team no longer reaches
the Register, and Status, Team name, Options and Controls are not rows.
Escape opens that menu in the square, both districts, the plot and the
house (`escOpensMenu` in `shared/config/scene-registry.ts`), and the
square's Escape → Settings handler is gone; the Club and the Restaurant keep
theirs. The title menu has one Settings row, with no Video or Controls stub.
The Team Log is no longer reached from the menu (2026-12-10, §3.2): its
town door is the Guild Hall's left notice board, which took over from the
Guild Grounds' tree-hut door when that became the hall's entrance; the
plot's bookshelf and the charter beat's one-time opening stay.
On a floor, the dungeon ground menu's Co-op row folded into Team as its
last row, Connection (2026-12-17, §3.2).
Every other door in the tables above is unchanged.

---

## §2 Rules

1. **A contextual surface opens from its NPC or object.** If a character in
   the fiction owns it (Chansey's Register, Kangaskhan's storage, Kecleon's
   shelves), that walk-up is the one door.
2. **A global surface opens from the one menu**: Tab / START everywhere in
   town, plus Esc in town (§3.4). Global means the player needs it wherever
   they stand: bag, moves, team at a glance, co-op, logs, settings.
3. **A diegetic object that IS the thing may stay a door.** The guild's
   notice board (the tree-hut door's job until the Guild Hall opened) and
   the bookshelf are the Team Log in the fiction (the guild keeps the
   team's book, the shelf holds it), so they stay. Opening them is not a
   second menu. Since 2026-12-10 the board is the Team Log's only town
   door: the menu row is gone (§3.2).
4. **Hotkeys and in-panel links are shortcuts, documented as such.** They
   do not count as a second door. Today's shortcuts: chat → invite, the
   residents hotkey, and Play Together → status / roster. (Enter → world map
   was one until 2026-11-01: the owner found it opening the gate "no matter
   where I am", and Enter in the square is chat's now, as on every other
   town map.)
   A shortcut is listed in the control reference or labeled in its panel.
   It never opens a surface that its home door would refuse.

---

## §3 Decisions

### 3.1 The Register opens only at Chansey

**Decided.** Editing the party (leader, members, held items, release) is
Chansey's job and nobody else's. Tab → **Team** becomes a **read-only party
page**: the current members, each opening Status, plus **Rename team**.

*Why:* [doc 08 §5](08-hub-world.md) says "Editing allowed only here", and
[doc 28 §1](28-guild-register.md) puts the Register "at Chansey's desk". The
Tab row quietly made the desk optional.
*Owner's alternative:* keep Tab → Team opening the full Register, and change
doc 08 §5 to say editing is allowed anywhere in town.

*As built* (#808): Team is an in-overlay page like Bag and Moves — the
leader and party (`SaveService.getParty`, read when the page opens), each
opening the dungeon's Status panel, then **Rename team**. The Register
opens only at Chansey.

### 3.2 Tab's main rows

**Decided.** **Bag, Moves, Team, Co-op, [Zosma], Logs, Settings.**

- *Team* is the page from §3.1, so the separate Status and Team name rows
  fold into it.
- *Logs* is a sub-page with Team Log and Last expedition.
- *Settings* is §3.3's one dialog, so the separate Controls row goes.

*Why:* 11 rows is past what a retro menu shows without paging, and three
pairs of them are the same subject.
*Owner's alternative:* keep today's flat list and only drop Controls.

*As built* (#808): exactly these rows (`MAIN_ROWS`,
`hub-menu.component.ts:83`; Zosma only while the world is shown). Logs
holds Team Log and Last expedition; Settings opens the §3.3 dialog. Every
label and page title is keyed under `story.hub_menu.*` in en/es/ja.

*Regrouped* (owner, 2026-10-27: "Journal in the hub world should be
renamed to wiki", and the menu was getting cluttered). **Bag, Moves, Team,
Online, Wiki, Settings**, six rows instead of eight, and every action at
most two steps from the main page:

- *Team* keeps the party (each opening Status) and gains the team's two
  records under it, Team Log and Last expedition, before Rename team. The
  Logs row goes: both logs are the team's own history, and the Team page is
  where a player already looks for the team.
- *Online* (renamed Reports & Connection, next item) is Co-op Status and,
  while the world is shown, Zosma: the two rows about other players. Without
  Zosma it would be a page of one row, so the row opens Co-op Status itself.
- *Renamed* (owner, 2026-12-02, after Friends got its own row: "it would
  make sense to rename the Multiplayer tab to something like bug reports").
  The row, shown as Multiplayer until then, is **Reports & Connection**, and
  so is the screen it opens (the old Co-op Status / "Co-op Party"): its
  title, its accessible name, the Online page's row and Play Together's
  button. Chosen over "Bug Reports" because the screen keeps the connection
  view: in a party, each teammate's measured ping and the link-health hint,
  and in or out of one, Connection diagnostics and Send a report. Nothing
  moved between rows, so with a world shown the page still holds Zosma as
  well. es "Informes y conexión", ja "ほうこくと つうしん". The keys keep their
  names (`story.hub_menu.online`, `story.party.status.*`). The dungeon ground
  menu's and party rail's *Co-op* row opens the same screen and was left as
  it is: on a floor it is the party's view.
- *Co-op folded into Team, on a floor too* (owner, 2026-12-17, #6942). The
  dungeon ground menu's top page is Moves, Items, **Team**, Options, Report
  a bug, then the context rows: Party reads Team, as the town menu's row
  does, and the Co-op row is gone. The Team page lists you, your allies and
  your online teammates, each with the actions it had (an online teammate's
  Status still opens the party status screen), then a last row,
  **Connection**, shown only while a co-op party is up, which opens that
  screen. The party rail's Co-op button keeps its icon and reads Connection.
  es "Equipo" / "Conexión", ja "チーム" / "つうしん", after the town menu's
  Team row and the screen's "Informes y conexión" / "ほうこくと つうしん". The
  keys keep their names (`story.party.menu.title`, `dungeon.hud.menu.coop`).
- *The screen is Connection* (owner-approved layout, 2026-12-17, #6942).
  Once Report a bug attaches the connection diagnostics itself (doc 51 §6),
  the party status screen reports nothing and copies nothing: its footer's
  Report a bug, the one beside the degraded-link hint (the hint line stays),
  Copy connection report and the diagnostics view's Copy diagnostics are
  gone. It keeps the members, the hint, and the diagnostics view with
  Refresh (the view went too, under #6979 below). So the screen is renamed **Connection** (es "Conexión", ja
  "つうしん"): its title, its accessible name, the Online page's first row
  and Play Together's button, all through `story.party.status.title`,
  `.aria` and `.open`. The town menu's main row stays **Reports &
  Connection**, and its page stays Connection, Zosma, Report a bug: the
  page still holds the report, so the row's name is still true.
- *Zosma & Reports* (owner, 2026-12-17, #6979, local test: "What is the
  point of the Connection menu option if it just copies your connection to
  clipboard? Report a bug already includes the connection info"). The town
  menu's Connection row goes: Report a bug carries the diagnostics, and
  out of a dungeon the screen had little else to show. The page is Zosma
  (while the world is shown) and Report a bug (in a build with a server),
  and the main row is named after what it holds:
  - both rows: **Zosma & Reports** (es "Zosma e informes", ja "Zosmaと
    ほうこく"), the new value of `story.hub_menu.online`, which opens the
    page and is its title;
  - only Report a bug (the dev and e2e builds, which have no world): the
    row reads Report a bug (`bugReport.menu.label`) and opens the report;
  - only Zosma (a world and no server): it reads Zosma
    (`story.zosma.menu`) and opens the world roster;
  - neither: the row is not listed, and the main page has five rows.

  Back from the page still lands on the main row. The live in-play views
  of the screen stay, because there it is the party's view (teammates' HP,
  measured ping, the weak-link hint): the dungeon ground menu's Team →
  Connection row, the party rail's Connection button and Play Together's
  Connection button.

  The screen keeps no diagnostics view either (same ticket): the view was a
  read-only history of join attempts once it lost its Copy, and Report a
  bug attaches the same attempts (doc 51 §6). It is the members, the
  weak-link hint, the mesh gaps and the notes, or the solo notice out of a
  party, with no footer: Escape, the pad's B and the frame's X close it.
  Play Together's Connection diagnostics button, which opened the screen
  onto that view after a join that failed or ended, is gone with it; its
  in-party Connection button stays.
- *Wiki* is the Journal row renamed, label and dialog title alike (the
  tutorial tip and its "Read the Wiki" reply too). `JournalService`, the
  dialog component and the `story.journal.*` keys keep their internal
  names.
- Tutorial skip stays a context row after Settings, shown only while
  eligible.

*Wardrobe on the Team page* (owner, 2026-12-23, after #7316: "make it so its
available in other menus"). Between Moves and Rename team. It asks which
party member, unless there is only one, and opens the same dialog as
Chansey's Info panel over the menu; closing it is back on that row. It
dresses a Pokémon and edits nothing else, so §3.1 stands. The own card's
Edit look (and so Smeargle's studio) has an Adjust button that opens the
dialog on its Adjust tab. Both wait for Edit look's own saves to land
first, and the dialog cannot be closed while its save is being written, so
neither can put an older look over the other's.

*The Team Log is the Guild's* (owner, 2026-12-10, Discord: "Should remove
the team log from the settings menu and just make it the guild"). The Team
page's Team Log row goes, so the page is the party, Moves and Rename team.
The Guild Hall's left notice board already opened the same dialog (Ampharos
points players at it, and its prompt reads "Notice Board (Team Log)"), so
nothing new was built: that board is the log's one town door, under §2 rule
3. The dialog keeps its name, since the story calls it the Team Log
throughout. The last expedition's combat log is still the dialog's footer
button, so it is read at the board too. The `story.hub_menu.team_log` key
went with the row.

The rows are ngx-ui `libGameBtn` (ghost). The cursor is still the shared
panel's `.selected` row from `pmd-menu-panel.scss`, because the menu does
not move DOM focus off the canvas (`hub-menu.component.ts`'s docblock).

### 3.3 Settings is one dialog

**Decided.** `audio-settings-dialog` is THE settings dialog. It gains a
**Change controls** button that opens the remap screen (`ControlsDialogComponent`).
The title menu shows a single **Settings** row, so the Video and Controls
stubs go.

*Why:* there are two settings doors in Tab and three rows in the title
submenu, and two of those three do nothing.
*Owner's alternative:* keep Controls as its own Tab row and title row next
to Settings.

*As built* (#800): the Settings dialog has a **Change
controls…** button that opens `ControlsDialogComponent` over it, so the
remap screen's Done lands back in Settings, from every surface that opens
Settings. The title menu's submenu is one Settings row. #800 left the old
name, `AudioSettingsDialogComponent`, which no longer fit what it holds; it
was renamed on 2026-12-21 to `SettingsDialogComponent`
(`features/settings/ui/dialog/settings-dialog/`), opened by key as
`SETTINGS_DIALOG` (`core/dialogs/settings.dialog.ts`) and registered by
`provideSettingsDialog()`. Its element is `app-settings-dialog`.

### 3.4 Escape opens the Tab menu in town

**Decided.** In **HubWorld, HomeRoom, Plot, DistrictNorth and DistrictSouth**,
Esc opens the Tab menu. This matches the dungeon and the control reference's
"Menu: Tab / Esc". Settings stays one row away. **Club and Restaurant keep
their own Escape** (leave and pause), because those are the scenes' exits.

*Why:* today Esc means Settings in the square and nothing in four other town
scenes. Players read the control reference and press it.
*Owner's alternative:* keep Esc → Settings in the square and add it to the
other four scenes.

*As built* (#808): a per-scene `escOpensMenu` column in
`shared/config/scene-registry.ts` (on for those five, off for Club and
Restaurant). The hub menu's `escapeOpens` carries over the old square
handler's guards — a repeated or prevented press, chat input, the world
map, the gallery, a cutscene, a busy dialog, the home editor.

### 3.5 Paging acts on the active list, focus not required

**Decided.** A page key (PageUp / PageDown) or LT/RT turns the page of the
**active paged list of the pane currently driving input**. That pane is
`DialogService.drivesInput` / the topmost claim. Focus is not needed.

- **Active** = the list holding focus, else the frame's selected list
  (`PmdDialogLists.active`), else the only one.
- **Hidden tabs are not instantiated**, so they never page.
- This **supersedes [doc 29 §3.3](29-retro-lists.md)'s "filter by focus"**.
  When this was written, `pmd-cursor-list.directive.ts:324` still dropped a
  turn unless focus was inside the list.

*Why:* the owner's 2026-09-27 report ("I can't navigate between pages
easily") came after the pad trigger was fixed (`DialogPageInputService`).
The remaining failure is a pull that does nothing because focus is on the
header, Close or a tab.
*Owner's alternative:* keep the focus filter and move focus into the list
when a dialog opens.

*As built* (#797): `PageOwnerService` is the one registry. Cursor lists,
icon grids and pagers register as page owners, and a page input goes to
the active owner of the pane input is driving (`DialogService.inputPane()`,
else a live overlay): the owner holding focus, else the frame's selected
list, else the first. The hub Tab menu, the 2D home editor and the world
map hold overlay panes; the 3D room's camera is a no-op owner, so a trigger
on the room zooms and anywhere else pages the palette.

### 3.6 The page-arrow control

**Decided.** The ▲/▼ glyph **fills the button and scales with it**. The
button keeps the **WCAG 2.5.8 24 CSS px minimum** without extra padding. The
glyph is sized from the button's box, inside the focus ring's clearance
(`--lib-game-ring-clearance`). When this was written it was a fixed 10px glyph in
6px of padding (`pmd-cursor-rail.component.ts:125`).

*Why:* the target already meets 24px. The visible glyph is what reads as
too small, and padding only made the button bigger around it.
*Owner's alternative:* go back to the 44px boxes doc 29 first specified.

*As built* (#796): the ▲/▼ are an inline `currentColor` SVG that fills the
button's content box, and the button is exactly the 2.5.8 target (24px ×
`--ui-font-scale`), with only the inset focus ring's clearance between
edge and icon. The rail's width and height did not change.
`pmd-cursor-rail.spec.ts` holds it.

### 3.7 Pokémon storage is the Register as a box grid

**Decided.** "Pokémon storage" is the Register's roster shown as a
mainline-style box. A **party strip** sits above **storage cells**, each with
portrait and level, and **details show only for the selected Pokémon**. No
schema change. Named boxes would need one, and are not proposed.

*Why:* the roster already moved from Kangaskhan to the Register on
2026-07-21 (`storage-dialog.component.ts:205`). The grid it uses
([doc 29 §6b](29-retro-lists.md)) is close to a box already.
*Owner's alternative:* named, player-sorted boxes. That needs a save-schema
bump and its own doc.

*As built* (#814, then #826): the Register is one box grid of icons with a
detail pane for the selected Pokémon and a select mode for setting free; no
schema change. #814 drew a party strip above the box, as decided here; #826
replaced the strip with the party's slots as the first cells of every page
(leader, then P1, framed with a double line and labeled LEAD / P1), so
arrows, the pad and paging cross from party to storage like any other cell.
There is no drag-to-reorganize.

---

## §4 Docs this changes

- [Doc 29](29-retro-lists.md): §3.3's focus filter is marked superseded by
  §3.5 above. Its L1/R1 wording is corrected to LT/RT through
  `DialogPageInputService`. Its 44px chevron boxes (§2.2, §3.4, §3.5, §4)
  point at §3.6, which agrees with its 2026-09-17 foundation note (24px).
- [Doc 08](08-hub-world.md): §4 no longer claims Kangaskhan holds the
  Pokémon roster, and §5 points here.

---

## Not in scope

Found while taking the inventory. Each is a ticket of its own:

- ~~**The dungeon's P key opens the debug Pokémon Selector for every player.**~~
  Fixed 2026-10-12: P now sits behind the same `?debug` gate as ESC's
  generator and N/G (`setupEventHandlers`, read through
  `shared/lib/util/debug-query.ts`), and so does the walker's O overlay.
- **The `post` town feature is declared but not enforced, and `yard` is
  never checked.** Both are rows in `shared/config/town/town-features.ts`
  (`:128`, `:162`), but nothing calls `isRemembered('post')` or
  `isRemembered('yard')`. The Trade Post and Play Yard doors read story
  beats instead.
- ~~**Portrait-loading code is copied in four dialogs**, each with its own
  `loadPortraits`, for example `team-management-dialog`,
  `home-residents-dialog`, `partner-select-dialog` and
  `travelling-pokemon-pane`.~~ Fixed: a list of portraits is one
  `SpeciesArtCache` (`shared/components/species-art-note/species-art-cache.ts`,
  one lookup per `PortraitSubject`, held in a signal). Team management, the
  residents and the traveling-Pokémon pane were on it already. The partner pick,
  the starter choice, the Daily Dig and the stash labels moved onto it on
  2026-12-21, so no component keeps its own URL map any more.


## Journal (ticket 2002, 2026-10-14)

The town Tab/START menu adds Journal between Logs and Settings (renamed
Wiki on 2026-10-28, §3.2's regrouping, which also folded Logs into Team).
It opens the
existing wiki inside a dialog, retaining the live Phaser scene rather than
routing it away. `JournalService.openJournal(section)` accepts canonical
wiki section IDs such as `multiplayer`, `battle`, `floors` and `recruitment`.
The same chapters remain linkable at `/wiki#section` outside the game.
Journal chapter links scroll inside the dialog. The pinned Close button,
Escape and pad B use the existing dialog input/focus lifecycle; a scene
handoff retires a pending or open Journal.

The existing handbook remains an English edition. Journal chrome and the
Co-op turns subsection are translated into en/es/ja. The subsection cites
doc 10 §2.1: danger-scoped rounds, five tiles, a per-player 25-second clock,
and exempt cutscene readers. No server authority or new co-op rule is added.

## Open items

- none (nothing left undone: all seven §3 decisions and §4's doc edits
  landed by 2026-10-13, and the "Not in scope" findings have since been
  answered in code: the Post Office and Guild Grounds read
  `isRemembered('post')` and `isRemembered('yard')`, every portrait list
  loads through the shared `SpeciesArtCache` (2026-12-21), and §3.3's
  rename to `SettingsDialogComponent` is done (2026-12-21))
