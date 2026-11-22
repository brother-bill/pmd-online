# pmd-online: Ampharos's guild desk moves behind its own counter (2026-11-22)

Builds the second half of option (b) in
`docs/handoffs/2026-11-22-smeargle-building.md`. Smeargle's half landed first
(#1724, `2e2a820a2`, on main before this branch). Before starting, this
branch checked that Smeargle is gone from (760,479) on main: the square has
no Smeargle row and no `SQUARE_V5_TOWNSFOLK_SPOTS`.

Owner, 2026-11-22: "Their booth looks like ampharos …". The south-east house
on square v5 (`guild-ampharos`, `counter-lampkeepers`) was drawn for
Ampharos's guild. Its keeper now stands behind it.

## What the player sees

- In the square (v5, every player's), Ampharos stands behind the counter of
  the Ampharos-shaped house in the south-east corner, facing the plaza, at
  (760,479). The walk-up prompt "Lampkeepers' Guild" and `[E]` work from the
  sand in front of the counter, the way they do at Persian's or Chansey's.
- He is no longer walked into on the crossroads. The crossroads is open.
- At night, his tail light (`SquareGuildLight`, which follows him) and the
  house's red orb window are on the same column, one pixel apart.
- Team Alakazam's scene (A1-3, the beat that opens the guild's books) now
  ends on the guild. After the Partner's aside, the camera pans to
  Ampharos at his desk and a "!" goes up over him. Then the Partner says,
  in words: "Ampharos should hear about this. The guild's desk is over
  there, to the southeast of here." The way is worked out live from where
  the player stands to where the desk is, as one of eight compass words.
- On the shipped fallback square (5327.png, shown only when v5 fails to
  load), Ampharos stands on the doorstep of the same south-east house,
  inside its fenced yard, at (752,474). He is served across the fence from
  the sand to its south-west.

## How a new player finds the guild (asked by the brief)

There was no pointer or arrow before. A new player found Ampharos because he
stood next to the spot a fresh entry lands on (the crossroads). Nothing
"crossroads" pointed at him: v5's contract names no crossroads POI and no
signposts, and the fallback's Crossroads Stone POI never mentioned the guild.
The director's summons was the backstop (`act1.guild-induction`,
`patience: 1`): Ampharos comes to find the player one visit later.

Now:

1. **The pointer** is the end of Team Alakazam's scene
   (`team-alakazam-cutscene.ts`, `pointToGuild`). Every new player sees that
   scene before the induction can play, because the induction requires
   `act1.alakazam-sighting`. The camera goes to the desk and a "!" goes up
   over Ampharos. The Partner says which way the desk is
   (`story.act1.alakazam.after.2`, `{{way}}` from `story.act1.alakazam.way.*`),
   so the words match the pan for any player, including one who missed it.
2. **The backstop** is unchanged: the summons.
3. **The crossroads** is left open, as the brief asks. On v5 the crossroads
   has nothing to read (no POI), so the scene's pan from the crossroads
   area to the south-east house is the wayfinding.

Both the pan and the way are read off the live desk (`npcAt('guild')`). Until
the operator uploads the contract below, the live square still stands him on
the crossroads, and the pointer points there.

## For the operator: the one change to the live `square-v5.json`

File: `feature/hub-world/square-v5/square-v5.json` on the asset CDN
(`s3://pmd-online-images/feature/hub-world/square-v5/square-v5.json`).

| Key | Old value | New value |
|---|---|---|
| `stations.guild` | `{ "x": 476, "y": 340 }` | `{ "x": 760, "y": 479 }` |

Nothing else changes. On 2026-11-22 the live file was byte for byte the
committed fixture from before this change, so the new
`src/testing/fixtures/square-v5.json` is exactly the file to upload: it
differs from the live one only on those two numbers. FNV-1a 32: live
`1fc7eb50`, new `c6f4f99f`.

Re-checked after merging #1750 (Sudowoodo's stall left the square for the
player's base): the list above is unchanged. #1750 asks for no edit to the
live file. Its stall (`stations.wareshop`, `stall-back`, `stall-counter` and
the collider [832,440,48,32]) stays in the contract and is dropped as the
contract is read (`SQUARE_V5_RETIRED` in `square-v5-contract.ts`). The live
file fetched again after the merge still differs from the committed fixture
only on `stations.guild`.

**Then re-run the atlas**, or the square ignores it. The atlas index records
the contract's fingerprint (live `meta.contract` is `1fc7eb50`), and an atlas
cut from another contract is not used. The square then loads its ~272 sheets
one by one: slow, never wrong. Re-pack with `scripts/square_v5_atlas.py`
(its header has the sync, pack and upload commands) and upload
`atlas/square-v5-atlas-<fnv>.png` and `atlas/square-v5-atlas.json`.

Until both are uploaded, the game works on the old value, as it does today:
Ampharos on the crossroads, walked into, stepping out for Jirachi's Week,
paired with the crossroads in the presence map, and the pointer pointing
there.

## What changed

| File | Change |
|---|---|
| `src/testing/fixtures/square-v5.json` | `stations.guild` (476,340) → (760,479), nothing else |
| `src/testing/square-v5-night.fixture.ts` | The same point in the night snapshot |
| `square-stations.ts` | `SQUARE_GUILD_DOORSTEP` (752,474), the fallback's desk and the guild's wire point. `SQUARE_GUILD_CROSSROADS` (476,340), the old point, read only to keep the old contract value working. The `guild` row stands at the doorstep and is no longer `swappable` |
| `square-v4-layout.ts` | `V4_SWAPPABLE` is gone (it held only `guild`). `v4GuildOnCrossroads`: a contract that still says (476,340) keeps him `swappable` there, and his presence anchor pairs with (476,340) on the wire. Any other point is read as it is |
| `square-lighting.ts` | `guild` leaves `OPEN_AIR_SQUARE_STATIONS`. The fallback's south-east house (`orangeSE`) claims it |
| `jirachi-week-cutscene.ts` | `JIRACHI_STAGE_CLEARS` → `jirachiStageClears(stone, npcAt)`: the rim keepers (`guild`) step out only while standing within `JIRACHI_STAGE_REACH_PX` (128) of the stone |
| `act4-square-cutscenes.ts` | A4-0a "Two seats" uses the same rule |
| `team-alakazam-cutscene.ts` | `pointToGuild`, `guildPointerWay`, `GUILD_POINTER_WAYS` (see above), on the staged path and on the sprite-failed path |
| `public/i18n/{en,es,ja}.json` | `story.act1.alakazam.after.2` and `story.act1.alakazam.way.*` (eight) |
| `i18n/translation-state.json` | `pnpm run i18n:state` |
| `story-script-catalog.ts` | The scene's script ends on the pointer |
| `balance.config.ts` | `squarePromptReachPx.guild`'s comment: 38 still reaches the counter frontage (25 px) |
| `square-pois.ts` | A comment (the stone's rim) |
| `docs/design/60-character-bible.md` | Ampharos's row |

Every scene that stages off the guild station, and its spec:

| Scene | What it does with the desk now | Held by |
|---|---|---|
| `guild-induction-cutscene.ts` | Plays inside the guild hall painting, centered on the player, with camera bounds off. The player now stands on the counter frontage near the square's east edge | `guild-induction-cutscene.spec.ts`: new case, the hall centered on (760,505) with the room running past the east edge |
| `charter-cutscene.ts` | Ampharos's twin steps off his post across the counter (the counter keepers' convention), walks to Kangaskhan and back | `hub-cutscene-ground.spec.ts` (`square.charter` on both squares, every arrival, audited against the flood) |
| `act3-north-cutscenes.ts` (`GUILD_DESK_STATION`) | Team Rascal's row stands in front of the counter (marks dy +30, y 509 against the counter's foot row 504), Nib floating | `worst-oath-cutscene.spec.ts` (row within 16 px of its marks, below the desk), `hub-cutscene-ground.spec.ts` |
| `jirachi-week-cutscene.ts` (`JIRACHI_STAGE_CLEARS`) | Ampharos is 285 px off the stage, so nobody steps out; on the old contract he still does | `square-actors.spec.ts` (every day's marks against the keepers left in view, both squares), `act4-stone-hill-cutscene.spec.ts` (both values, and the give-back on a failed box) |

Other specs: `hub-station-reach.spec.ts` (the guild is served across the
fence on the fallback, inside the obstacle layer), `square-v5-reach.spec.ts`
(he stands behind `counter-lampkeepers`, a walker stops at the counter and is
offered the guild there, and the crossroads is clear),
`square-v5-station-lights.spec.ts` (his glow on the orb's column, every keeper
lit at night), `hub-story-moments.spec.ts` (unchanged: the desk's moment is
keyed by station, not by place), `square-v4-layout.spec.ts` (new: both
contract values, stations, `swappable` and the presence anchor both ways),
`team-alakazam-cutscene.spec.ts` (the pointer, the compass sectors, a square
with no desk), `guild-grounds-studio.spec.ts` (the counter's one keeper is
the guild), `story-script-reader.component.spec.ts`.

## Merged with main after #1750 (Sudowoodo leaves the square)

#1750 and this branch both edited the square's station tables. The merge
keeps both changes: there is no `wareshop` station in the square (and no
stall object, box, lantern or prompt where it stood), and the guild is at
(760,479) behind `counter-lampkeepers`. Resolved by hand:

| File | Resolution |
|---|---|
| `square-stations.ts` | This branch's `SQUARE_GUILD_DOORSTEP` / `SQUARE_GUILD_CROSSROADS`, under main's "The counters in the square." heading (no count) |
| `square-lighting.ts` | `OPEN_AIR_SQUARE_STATIONS` is `gate`, `board`, `plot`: no `wareshop` (main) and no `guild` (this branch) |
| `hub-station-reach.spec.ts` | `acrossACounter` and the inside-the-obstacle-layer list have `guild` and no `wareshop` |
| `square-v5-reach.spec.ts` | Both tests kept (Ampharos behind his counter; open ground where the stall stood), and `COUNTERS` has `counter-lampkeepers` serving `guild` and no `stall-counter` |

`square-v4-layout.ts`'s comment no longer counts a hedge keeper.

## Behavior (decided)

- **The fallback square moves too**, to the doorstep of its own south-east
  house (752,474), Smeargle's old spot. The shipped table's point is the
  guild's presence anchor on the wire. Leaving it on the crossroads would
  pair the wire's crossroads with v5's south-east corner and drag every peer
  near either one toward the other. The fallback's house is in a fenced yard,
  so he is served across the fence (not `swappable`), within his 38 px reach
  (nearest standable ground ~32 px off).
- **Both contract values work, and nothing in the app overrides the
  contract.** The old point is named once (`SQUARE_GUILD_CROSSROADS`) and
  only used to treat him as what he is there: walked into, paired with the
  crossroads on the wire. That was "drop 'guild' from `V4_SWAPPABLE`" without
  breaking the live square before the upload. The Jirachi stage reads where
  he stands instead of a list. Delete `SQUARE_GUILD_CROSSROADS` and its two
  reads once the live contract has moved.
- **The pointer is words plus a pan, not a new on-screen arrow.** The square
  has no objective-arrow system, and adding one is a larger UI decision. A
  pan and "!" on the beat that opens the guild, plus a compass word worked
  out from the live positions, reaches keyboard, pad, touch and
  screen-reader players alike (the box text is read aloud).
- **The way is computed, not written into the line**, so it is right from
  wherever the player stands, on either contract value and on the fallback.
- **The prompt reach stays 38**: it reaches the counter frontage and keeps
  clear of the visitor on the old value.
- **The e2e fixture `e2e/fixtures/square-v5/square-v5.json` is unchanged.**
  It is a trimmed cut (no guild house or counter), and nothing in it
  measures the guild. `square-v5.spec.ts`'s first test compares the square
  against the live CDN contract, so it passes on either value.

## Verification

- `pnpm run test:dir src/app/features/town/scenes src/app/features/dev-tools src/app/features/story src/app/i18n-keys.spec.ts`: green.
- `pnpm run test` (the full unit suite): 27,999 passed, 17 skipped, 1
  failed. The failure is `camp-3d-chunk.spec.ts`, whose bundle measures
  179,206 B gzip against `CAMP_3D.maxGzipBytes` 179,200. It is outside this
  change: the spec bundles only `features/home/view-3d/camp`,
  `features/home/view-3d/home` and `shared/lib/three`, and this branch
  changes none of them (`git diff --stat HEAD~1` over those folders is
  empty). Its budget cannot simply be raised, because the spec also caps it
  at 175 KiB. It needs a camp-side trim: proposed as a ticket below.
- `pnpm run typecheck`: green. `pnpm run lint`: exit 0, 0 errors (warnings
  only, none in the files changed here). `pnpm run validate:story-keys`:
  green. `pnpm run i18n:state -- --check`: green. `pnpm run lint:spelling`:
  green after this note.
- The live contract was fetched and compared with the committed fixture from
  before this change: identical bytes (FNV `1fc7eb50`, the same as the live
  atlas's `meta.contract`).
- Not run: Playwright. A fleet job cannot (`config/fleet-e2e-guard.mjs`).
  No e2e spec was touched. The nearest browser check is `square-v5.spec.ts`'s
  first test (the live contract's stations in the real square).

## Proposed ticket (outside this lane)

- **Camp 3D chunk is 6 bytes over its gzip budget** (`camp-3d-chunk.spec.ts`:
  179,206 > 179,200, measured 2026-11-22 on this branch with the camp, home
  and three folders as on main). Trim the camp view's chunk back under
  175 KiB, or have the owner re-decide the 175 KiB ceiling.
