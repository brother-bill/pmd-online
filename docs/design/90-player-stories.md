# 90. Player-made stories: a scene editor and story sequencer in the scene ledger

_Provenance: Written by an automated job as a proposal from the owner's
2026-12-09 brief (#6274); not an approved design. Fleet job 9274 wrote it on
2026-12-12, and §13 answers the owner's addition of 2026-12-10. Every fact
about the code was read on 2026-12-12: pmd-online at `b6093a37e`, and
api-time's pmd module on its `origin/main` (`bb363704`). Each section ends
in a **Recommendation**. They are this job's picks, not decisions. §12
lists what the owner decides. **On 2026-12-12 the owner approved all nine
§12 answers as recommended** (recorded below and in §12 by fleet job 9307
on 2026-12-13), and asked for the §11 tickets to be filed. The gate on
approving this design and phase plan as written stays open on #6275 until
the owner answers it there._

## Owner decision (2026-12-12)

> **Owner:** approved all nine answers in §12 as recommended, and asked for
> the PS-0 to PS-14 tickets to be filed.

What that settles:

- **Q1:** pictures stay on the device. Exports and parties carry slots
  only, and a guest or importer sees a placeholder they can fill (§6).
- **Q2:** bespoke code scenes are valid at the line level only. Keeper
  scenes convert in full (§1.6).
- **Q3:** shared packs, when §10 is built, start friends only, filtered
  and reportable. A public list comes only with a person reviewing each
  pack.
- **Q4:** a player's story reads nothing of the real save in v1. Save
  conditions become premises (§1.5).
- **Q5:** packs live in device-local IndexedDB outside the save, with
  Export as the backup (§8).
- **Q6:** the code goes in a new `features/player-stories/`, after `town`
  in `FEATURE_ORDER` (§3).
- **Q7:** suggestions get a hash and commit anchor and an `outdated`
  status, are never applied automatically, and key moves go in a map
  (§13). PS-13 lands before the owner's story pass.
- **Q8:** each guest opts in to watch a party member's story (§9).
- **Q9:** the editor opens from a second tab of the Team Log's scene
  ledger, "Your stories".

What it does not settle: §10's sharing still needs its own approval
before PS-14 is built, and the gate on #6275 (approve the design and phase
plan as written) is the owner's to close.

## §0 In one screen

- **What it is.** Players write their own scenes: who stands where, who says
  what, a choice and its replies, music, a painting or a picture of their
  own. They string scenes into acts and play them alone or show them to
  their party. The editor sits beside the Team Log's scene ledger, the
  read-only replay of the story scenes a save has already seen.
- **The format** (§1) is one versioned JSON **scene pack** (pack, then acts,
  then scenes, then blocks), defined as a zod schema in `pmd-contracts`. It
  is a superset of a Keeper scene's blocks (`KeeperSceneSpec`) and of the
  ledger's entries (`LedgerEntry`). A line holds either one of our i18n keys
  or the player's own text with a language tag. All 156 Keeper scenes
  convert in full. A spec converting every `ACT*_KEEPER_SCENES` entry
  and validating the result is the proof. The bespoke code scenes convert
  only at the line level, through the screenplay catalog.
- **The player** (§2) is a new data-driven interpreter built on the
  cutscene-stage primitives. It never writes the real save: no beat, flag,
  choice, reward or witness.
- **The code** (§3) goes in a new feature folder, `features/player-stories/`,
  entered in `FEATURE_ORDER` after `town`.
- **Storage** (§8) is a device-local IndexedDB database outside the save.
  Packs travel as files (§7) and to a party (§9). Pictures never leave the
  device (§6).
- **Sharing** with other players (§10) comes later and needs its own owner
  approval.
- **§13** covers what happens to players' open story-script suggestions when
  we rewrite, re-key or remove the lines they point at.
- **§11** lists fifteen build tickets, contract first; **§12** has nine
  questions for the owner.

## §1 Data format

### §1.1 What exists to build on

Three shapes already describe a scene as data:

- **`KeeperSceneSpec`** (`features/dungeon/scenes/keeper-scene.ts`). Its
  fields are `mood`, `keeperName`, `intro`, `choice`, `outroChoice`, `cast`,
  `wash`, `challenge`, `outro`, `reward`, `results`, `parting`, `after`,
  `entranceSfx`, `formeChanges` and `pass`. A `KeeperBlock` is an array of
  `KeeperBeat | KeeperVariant`. A beat is a `KeeperLine` (`who`, `key`,
  `emotion`, `offstage`, `thought`) or a `KeeperDirection`. There are 23
  direction kinds, read by their keys (`KEEPER_DIRECTION_KEYS`): `enter`,
  `leave`, `black`, `pause`, `prompt`, `prop`, `cameo`, `white`, `music`,
  `sfx`, `walk`, `face`, `emote`, `pan`, `shake`, `flash`, `anim`, `rings`,
  `fire`, `chains`, `silhouette`, `shade` and `ascend`. A `KeeperCondition` is
  `choice`/`is`, `flag`, `beat`, `cleared`, `all`, `not` or `guest`. A
  `KeeperChoice` has `id`, `promptKey`, `asker`, `options`, `replies`,
  `skipWhen` and `local`. `local` means the question is asked on each client
  alone and never put to a party vote. A cast member has `id`, `species`,
  `dexNo`, `name`, `offset` (tiles from the Keeper), `present`, `guest`,
  `offstage` and `silhouette`. Act 1 has 16 specs, Act 2 has 53, Act 3 has
  53 and Act 4 has 34: **156 scenes** (counted 2026-12-13; it was 154 when this was written).
- **`LedgerEntry`** (`features/story/lib/scene-ledger.ts`): a tagged union
  of `line`, `choice` and `branch`. A line names a speaker (`hero`,
  `partner`, `narrator`, a `LedgerCast` with species and dex number, or a
  `LedgerVoice` with no face) and carries `key`, `emotion`, `params` and
  `thought`.
- **`SceneLine` / `SceneCastMember`** (`features/story/scenes/story-staging.ts`):
  the town scenes' line tables. Beside them are `StoryLight`
  (`day`/`dawn`/`dusk`/`night`/`heat`), rain, lanterns and `overBlack`. A
  painting comes from `STORY_BACKDROPS` (15 paintings,
  `story-backdrops.ts`) and a staged object from `STORY_PROPS`. With no
  painting, the black can hold a blank stage (`BLANK_STAGE_SIZE`, 320×180).

Lines resolve through the keyed pipeline (`StoryScript`,
`features/story/lib/story-script.ts`). It fills `{{player}}` and
`{{partner}}`, tries the Partner's per-species variant first, and renders a
missing key as the raw key.

### §1.2 The pack

One file, one pack. Every object in it is `.strict()`, so an unknown field
is refused rather than ignored:

```text
ScenePack {
  format: 'pmd-online-scene-pack'
  version: 1                        // SCENE_PACK_VERSION
  id: uuid                          // minted on creation; kept across edits
  title: Text
  lang: LanguageTag                 // the pack's default language for Text
  cast: CastMember[]                // up to 24
  premises: Premise[]               // §1.5: what the pack assumes, chosen before playing
  images: ImageSlot[]               // §6: slots only, never bytes
  acts: Act[]                       // 1..8
  start: { act, scene }
}
Act    { id, title: Text, scenes: Scene[] }                  // up to 16 scenes an act
Scene  { id, title: Text, stage: StageRef, light?: StoryLight,
         music?: TrackId | null, arrival?: KeeperMood,
         blocks: Block[] }
CastMember { id, species: SpeciesId, name?: Text, shiny?: true,
             place?: AnchorRef, present?: true, silhouette?: true, offstage?: true }
Text   { key: I18nKey } | { text: string, lang?: LanguageTag }
```

`Block` is the union of these block kinds:

| Kind | Shape | Comes from |
|---|---|---|
| `line` | `who` (`hero`, `partner`, `narrator`, `cast:<id>`, `voice:<Text>`), `say: Text`, `emotion?`, `thought?`, `offstage?` | `KeeperLine`, `LedgerLine`, `SceneLine` |
| `direction` | One of the 23 Keeper kinds, with positions as anchors (§1.4), plus `set` (a pack flag) | `KeeperDirection` |
| `branch` | `when: Condition`, `then: Block[]`, `otherwise?: Block[]` | `KeeperVariant`, `LedgerBranch` |
| `choice` | `id`, `prompt: Text`, `asker?`, `options: { id, label: Text, replies: Block[] }[]`, `skipWhen?`, `local?` | `KeeperChoice`, `LedgerChoice` |
| `goto` | `{ act, scene }`: the sequencer, so a choice can lead to a different scene | new |
| `end` | Ends the pack here | new |

The blocks are tagged (`kind`). Keeper's untagged, key-sniffed beats
(`isKeeperDirection`) work in hand-written TypeScript, but a parser for
input nobody trusts needs a discriminator. The converter (§1.6) adds the
tags.

**Limits** (`SCENE_PACK_LIMITS`, in the contract so the client, the party
parser and a future server refuse the same things): 4,000 blocks in a
pack, 400 characters of inline text in a line, 64 in a title or name, block
nesting 8 deep, 16 options in a choice, 10,000 blocks played in one sitting
(so a `goto` loop ends), and 256 KiB of canonical JSON in total. Measured
on 2026-12-12, the largest Keeper scene (`PECHARUNT_FIRST`) is 11.6 KB as
JSON with 184 blocks and cast entries, the next (`CALYREX_FIRST`) 9.2 KB,
and every other one under 3.6 KB. With tags added, a pack holds about
fifteen scenes of the heaviest kind, and dozens of ordinary ones, inside
both caps.

**Recommendation.** Add `libs/pmd-shared/pmd-contracts/src/scene-pack.ts`
with the schema, the limits, a reader that names its refusal (like
`readSaveImport`) and `scenePackHash = canonicalHash(pack)`
(`canonical-json.ts`). The client and api-time then cannot disagree on what
a pack is.

### §1.3 A line: our key or the player's own text

`say` is either `{ key }` or `{ text, lang }`:

- **`key`** names a line of ours. It resolves through `StoryScript` at play
  time in the reader's language, so the pack follows our rewrites, and a
  Spanish reader of an English player's pack built from our lines reads
  Spanish. The reader checks every key against en.json. A pack naming a key
  we do not have is refused, because a raw key on screen reads as broken
  (but see §13.4: a key we renamed is rewritten first).
- **`text`** is the player's own words, with a BCP 47 tag (`en`, `es`,
  `ja`, `fr`, anything well-formed, defaulting to the pack's `lang`). The
  tag goes on the rendered line as `lang`. That meets WCAG 3.1.2 (Language
  of Parts) for a screen reader, and it is what the fallback-face line
  height already keys on (`:lang(ja)`, the app's CLAUDE.md, "Line boxes").
  Inline text is never translated. A Spanish reader of an English inline
  line reads English, and the editor says so on the pack's card.

A third form, "Make this line my own", turns a `key` into `text`: the
pack's language, as the pack reads today. A player who wants a line frozen
against our future rewrites uses it.

The only placeholders allowed are `{{player}}`, `{{partner}}` and
`{{team}}`, filled from the **reader's** save on read. That is a display
read, never a write (§1.5). Any other `{{…}}` is refused. The ledger's own
replay already drops lines with an unfilled placeholder
(`ledgerReplayLines`), and a pack should never get that far.

### §1.4 Stages and anchors, never pixels

`stage-direction.ts` states the rule: scripts name points, and points come
from live map data. A pack follows it. `StageRef` is one of:

- `{ blank: true }`: the blank stage (`BLANK_STAGE_SIZE`) on black;
- `{ backdrop: StoryBackdrop }`: one of the 15 paintings;
- `{ image: slotId }`: a player's own picture (§6), shown the way a
  painting is;
- `{ map: MapPreviewEntry id }`: a map the Dev tools' map preview can
  already stand up (`MAP_PREVIEW_ENTRIES`, `map-preview-registry.ts`).
  This form is **solo only** (§9).

An **anchor** is a name the stage publishes: `center`, `left`, `right`,
`front`, `back` and the eight `Direction8` edges on a painted stage, and a
map's Tiled object-layer anchors on a map stage (the hub's stations, a
district's named points). A position is `{ at: AnchorRef, step?: { x, y } }`
with `step` in whole tiles, so "two tiles left of the well" is
`{ at: 'well', step: { x: -2, y: 0 } }`. On a map stage `StageGround` keeps
spots and walks on standable ground, as it does for every outdoor story
stage. A pack never holds a world pixel. A Keeper scene's `offset`, in
tiles from the Keeper's own tile, converts to `{ at: 'keeper', step: offset }`.
`keeper` is an anchor that boss arenas and the painted stages both publish.

**Recommendation.** v1 ships the blank, backdrop and image stages; map
stages come later (PS-6 in §11). An image or painting places its cast by
anchors and wings, which `clampToFrame` (`stage-frame.ts`) already holds
to the art.

**As built (PS-6, 2026-12-13).** Map stages play, alone:

- **Which maps.** `mapStageOf(entry)` (`map-preview-registry.ts`) says
  which `MAP_PREVIEW_ENTRIES` rows stand a story up, and `MAP_STAGE_ENTRIES`
  lists them: the outdoor maps whose ground is the same for every reader.
  That is the square, the Guild Grounds and the Landing (each under its
  town row and its story-stage row), the seven base camps (with the house
  and stall the plot stands on them) and every friend area with a map. The
  café, the Stadium floor, the player's own house and camp, the beach and
  every painting are not map stages (a painting is a `{ backdrop }`).
- **Which anchors.** `MAP_STAGE_ANCHOR_NAMES` (`map-stage-anchors.ts`),
  `spawn` first on every map, then the map's own points: a district's
  "Stations" layer, the square's stations. Numbered dressing (`pot_3`), the
  friend areas' `keep-clear` markers and four points too far from their
  ground (the Cave Stop's `entrance_north`, the Garden's `start` and
  `house`, Mt. Cleft's `house`) are left out. The painted names are
  published on every map too, laid out around `spawn` with one painted
  tile to one map tile (`BALANCE.playerStories.mapTilePx`, 16 px: the
  walker's body), so a cast member's `place`, which every scene shares,
  and a converted Keeper scene's `keeper` steps mean something on a map.
  `map-anchors.spec.ts` stands every map up from its committed files and
  holds every published anchor to `station-reach.ts`'s flood: the spot the
  stage sends a body to (`StageGround.nearest`) is reachable from `spawn`
  and within `BALANCE.walkUpPromptRadiusPx` of its point. It also fails a
  map point the table neither publishes nor explains.
- **The validator** takes a map stage (`unknownMap` for a row that is none;
  `mapStageNotYet` is gone) and checks a `{ walk }` or `{ fire }` anchor on
  it against that map's names plus the painted ones. A cast member's
  `place` stays painted names only.
- **The scene** lends itself: `DistrictScene.holdForMapStage`
  (`town/scenes/district/map-stage-host.ts`) holds and hides the walker,
  builds the director and the cast stage on the map's own `StageGround`
  and y-sort, adopts them as its story's (so the camp's 3D view draws
  them), and gives everything back on `release`.
- **The stage** is `MapPackStage` (`player-stories/scenes/`): the cast at
  anchor points in world space, `{ walk }` routed round what is solid
  (`StageActor.walkTo`; set down under Reduce motion), `{ pan }` onto a
  body and back to `spawn` at the next scene, a cameo or prop placed by
  painting pixels laid out around `spawn`, and `{ black }` over the map,
  where silhouettes and shades play. `{ fire }` and `{ chains }` are
  skipped, as on a painting. `SwitchingPackStage` strings stages together
  in one sitting: painted scenes over whatever the player stands in, a
  run of scenes on one map on one map stage, travel only when the map
  changes.
- **The save.** `SceneLedgerStageService.openMapStage` is the ledger
  replay's park and put back around a whole sitting. The real save is
  parked (`kind: 'replay'`, so a reload puts it back at boot) and nothing
  is written over it, and every map is entered in the map browser's quiet
  (`MapPreviewStateService`: no beat, no square entry flow, a camp on its
  own ground). `close` imports the parked blob without `keepPlaytime`, so
  the save comes back exact, ends the quiet, and walks the player back.
  The banner reads "Playing your story on the map. Nothing here is kept."
  with Leave story. `map-stage-save.spec.ts` proves it over the real
  `SaveService` and `SyncService`: a sitting on two maps that writes money,
  a flag, a bag row, the team name and rank leaves the save blob identical
  to the byte (apart from `buildSaveBlob`'s own `savedAt` stamp) and every
  row holding the same fields and values.
  - The save blob does not carry a starter's `quizNature`
    (`PmdRosterEntrySchema` does not declare it), so every park and put
    back, the ledger's replays included, used to drop it. The park now
    keeps each roster entry's nature beside the blob and writes it back
    after the import. Declaring it in the contract (pmd-shared) would fix
    the cloud round trip too.
- **Solo.** `ScenePackPlayerService.play` answers `solo` for a pack with a
  map scene while other players are here, and `busy` while a replay, a
  preview or a dungeon floor holds the stage. The shelf answers `solo`.

### §1.5 Conditions are the pack's own

`Condition` is `{ flag }` (a pack flag, set by a `{ set: flag }` direction
or by a `choice`), `{ choice: id, is: option }` (a choice made earlier in
this pack), `{ premise: id, is: option }` (§ below), `all`, `not` and
`{ seen: sceneId }`, which asks whether a scene of this pack has been
played in this sitting. Every one of them is held in memory for one
sitting and discarded at the end. A pack has nothing to write to, so it
writes nothing.

Reading the real save is a separate question. Allowing reads would let a
pack say "if you've met Zapdos…". It would also make a pack behave
differently for each reader, and it would let a shared pack probe how far
someone has played. Two shapes are possible:

- **Read nothing** (recommended for v1). A Keeper scene's save conditions
  (`{ choice: 'mt-blaze-quarrel', is: 'zapdos' }`, `{ beat }`, `{ cleared }`,
  `{ guest }`) convert to **premises**. A premise is a question the pack asks
  its player before it starts ("In this telling, whose side did you take at
  Mt. Blaze?"), with a default. The template plays every branch it had, and
  the player picks which one they hear. That is the story browser's state
  picker, as data.
- **A small allow-list**, later, if the owner wants it: `{ save: 'cleared',
  dungeon }` and `{ save: 'beat', beat }` for beats the save has seen. Both
  are read once at the start through the same `LedgerMemory` read the
  ledger uses (`SceneLedgerService.memory`). They are never choices or
  flags, which are more personal, and never written.

### §1.6 What converts, honestly

- **Keeper scenes convert in full.** Every line, choice, reply, variant,
  cast member and direction becomes a pack block. The rest of the scene is
  gameplay or a floor hook, and each has a stated substitute:

  | Keeper field | In a pack |
  |---|---|
  | `intro`, `choice`, `challenge`, `outro`, `outroChoice`, `parting`, `after` | One scene, those blocks in play order |
  | the fight itself | A `{ pause }` and a `{ flash: 1 }` between `challenge` and `outro` (the "after the battle" cut) |
  | `formeChanges` | Their blocks, in order, at that cut |
  | `mood`, `entranceSfx` | `arrival` and a `{ sfx }` direction; the interpreter plays the mood's entrance cues |
  | `keeperName`, the boss | A `keeper` cast member placed at the `keeper` anchor |
  | `wash: 'graypatch'` | A scene field of the same name: a gray tint over a painted stage, and the Lugia treatment (`setGraypatch` / `healGraypatch`) on a map stage |
  | `reward`, `results` | Dropped and listed in the conversion report: a pack pays nothing and has no results screen |
  | `ambience` | Dropped and listed in the conversion report: it is the floor's sound bed under the arrival, a floor hook with no place in a pack (added by PS-2, which found the field this table missed) |
  | a `{ sky }` direction (Arceus's sky of wells, doc 70 §14 item 12) | Dropped and listed in the conversion report as `sky`: a sky drawn in code over the boss floor, which the pack contract has no direction for; the lines around it tell it, and the rest of the block converts |
  | `guest` members and `{ guest }` conditions | An ordinary cast member, and a premise ("Is Chime with the team?") |
  | `pass` | Nothing to do: there is no fight to skip |
  | conditions on the save | Premises (§1.5) |

- **Bespoke code scenes are valid only at the line level.** The Act 1
  set the catalog names (the beach, the tutorial, Team Alakazam, the
  guild, the square tours, Articuno, Moltres, Mewtwo, Mew's quiz, Lugia,
  the bell and the board) and every town scene of Acts 2 to 4 staged with
  `story-staging.ts` are TypeScript: their staging is code that reads the live map, and no data
  holds it. What does exist as data is their screenplay: who says which key,
  the choices and the save-readable variants. That is the catalog
  (`town/lib/story-script/story-script-catalog.ts`), already converted once
  for the ledger (`scene-ledger-scripts.ts`). The same conversion gives a
  pack scene with the lines, choices and branches, on a blank stage, with
  no staging. The template says so on its card: "Lines from the story.
  Stage it yourself."

**The proof** is a spec, `keeper-to-pack.spec.ts`, that converts every
entry of `ACT1_KEEPER_SCENES` through `ACT4_KEEPER_SCENES`. For each one it
checks three things:

1. the result passes the contract's strict schema;
2. its set of keys equals `keeperSceneKeys(spec)` (`keeper-scene.ts`): no
   line lost, none invented;
3. the conversion report names only the dropped fields in the table above.

A second spec converts every built catalog scene and checks its keys
against the ledger's conversion. A Keeper scene added later converts
without code, or the first spec fails and names it.

**Recommendation.** Keep both converters pure, in
`features/player-stories/lib/`. They are the only code that reads our
scene formats, so a later change to a Keeper field breaks one spec, not
the editor.

**As built (PS-2, 2026-12-13).** `keeperSceneToPack`
(`player-stories/lib/keeper-to-pack.ts`) takes a scene with its table
name, its Keeper's species (`keeperSpeciesOf` reads it off the name, and
a small table covers Team Rascal and Chime) and a pack id the caller
mints. It returns a one-act, one-scene pack on the blank stage and the
dropped fields with the keys each held. `keeper-to-pack.spec.ts` runs over
the live tables (156 scenes on 2026-12-13), with no pinned count. Each pack
also passes the game's validator (PS-4). Where the table above left a choice
open, the build chose:

- **Play order**: an `entranceSfx` first, then each story guest's entrance,
  then `intro`, `choice`, `challenge`, a `{ pause }`
  (`BALANCE.playerStories.keeperFightCutMs`), the forme changes, one
  `{ flash }`, `outro`, `outroChoice`, `parting` and `after`. A `pass`
  scene has no `challenge` and no cut. A forme change's Keeper lines stay
  the Keeper's: the forme's own face is not carried.
- **The keys check** is exact as a multiset. The pack's keys plus the
  reward line the report drops equal `keeperSceneKeys(spec)`.
  `keeperSceneKeys` now counts forme changes' lines, which it had left out
  although they are spoken. `results` keys are reported but were never
  counted, because a banner is not a spoken line.
- **Premises.** Each save fact is one premise. A flag, a beat, a clear and
  a guest are Yes or No. A save choice is one premise whose answers are
  the ones the scene reads, plus "None of these". The default is always
  what a save that remembers nothing hears, which is how the Keeper reads a
  memory with no reader. A condition on the scene's own `choice`, read
  after it is asked (the outro reads the save again once the intro's
  answer is recorded), is the pack's own `{ choice }` condition. If that
  choice has a `skipWhen`, it reads "asked and answered so, or skipped and
  the premise says so".
- **Premise wording is a working description**, not player copy. It is
  inline English built from the story-script site's `describeKeeperCondition`
  ("In this telling, play it as if you have already cleared Lightning
  Field?"), and a quest flag still shows its title key. PS-9 has to key it
  before a template ships, because no template may hold `text`.
- **Inline names**: `keeperName` and a cast member's `name` (Chime, Nib)
  are `{ text }` in the pack's `en`, because no key holds them. A cast
  member's `dexNo` and an `offstage` reason are not carried: the species
  names the first, and the second is an author's note.

### §1.7 The contract as built (PS-0, 2026-12-13)

`libs/pmd-shared/pmd-contracts/src/scene-pack.ts` holds the schema,
`SCENE_PACK_LIMITS`, `checkScenePack`, `readScenePack`,
`migrateScenePack` and `scenePackHash`. Its spec is
`test/scene-pack.spec.ts`, and the committed v1 file is
`test/fixtures/scene-pack-v1.pmdstory.json`, which holds every block kind
and every direction kind. Where §1.2 to §1.5 left a shape open, the build
chose:

- **A direction block is tagged twice**: `kind: 'direction'` and
  `do: '<kind>'` (`{ kind: 'direction', do: 'walk', who: 'nib', to: { at:
  'center' } }`). Each field is named, never keyed by its kind
  (`{ do: 'black', on: true }`, `{ do: 'flash', times: 2 }`), so every
  direction has a discriminator too. `set` is the 24th kind.
- **Bodies stand at anchors; art sits at painting points.** `walk.to`,
  `fire.at` and a cast member's `place` are `{ at, step? }` with a step in
  whole tiles. A cameo, a silhouette, a shade's walk and a prop on a
  painting take `{ x, y }` in the painting's own pixels, as Keeper's
  `BackdropPoint` does. A painting is the same picture wherever it is shown,
  so those are not world pixels.
- **Cast ids are not reserved words.** `hero`, `partner`, `narrator`, `all`
  and the eight facings are refused as cast ids, so a `{ face }` or a
  chain's `from` reads one string as a body or a direction without
  ambiguity. The Keeper is the cast member `keeper`.
- **Text limits**: `lineChars` (400) for a line, a prompt, a premise's
  question and a picture's `alt`; `nameChars` (64) for a title, a name, a
  voice and an option's label. Lengths are UTF-16 code units. Inline text
  also refuses a lone surrogate, because two encoders hash it differently.
- **The file** is `{ format: 'pmd-online-scene-pack-file', version: 1,
  exportedAt, hash, pack }`. Its `version` is the envelope's, and the pack
  carries its own. `fileBytes` is `packBytes` plus 1 KiB for the envelope.
  `hash` is checked against the pack as written, before migration. A
  mismatch is refused as `hashMismatch`.
- **Refusals** are `tooLarge`, `notJson`, `notAPack`, `newer`, `invalid`
  and `hashMismatch`, each with issues led by their path. The reader is
  async (the hash is WebCrypto's), and `checkScenePack` is the synchronous
  check for a pack already in memory (the editor's Check).
- **Map stages are in v1's shape** (`{ map }`). The game refuses them until
  PS-6, so adding them later needs no version bump.

### §1.8 The catalog converter as built (PS-3, 2026-12-13)

`features/player-stories/lib/catalog-to-pack.ts` turns one built catalog
scene into a pack scene: `catalogSceneToPack(scene)` returns the scene, its
cast, its premises and a report, and `catalogScenePack(conversion, id)`
wraps that in a pack of one act and one scene. Its spec is
`catalog-to-pack.spec.ts`. It converts every built scene of `STORY_SCRIPT`
(249 on 2026-12-13). Each converted pack passes `checkScenePack` and
`validateScenePack` with no findings, and stands on `{ blank: true }` with
no light, music, arrival or wash. Its keys equal the ledger's: per beat
against `sceneLedgerScripts()`, and for a scene with no beat against the
same function run over that scene alone. Where §1.6 left a choice open,
the build chose:

- **It reads the ledger's conversion, not the catalog a second way.**
  `scene-ledger-scripts.ts` now exports `sceneLedgerEntries(scene)`, which
  `sceneLedgerScripts` uses, and the converter maps those entries to blocks.
  What the ledger drops (stage directions, and variants only a person can
  read, both sides) is dropped here too, and counted in the report.
- **Blocks**: lines, choices and branches, and one more. A one-option
  choice with no replies (a Keeper's "Show me." prompt, recorded nowhere)
  becomes a `{ do: 'prompt' }` direction. It names the same two keys.
- **Ids**: catalog ids holding characters a pack id refuses (an option
  named by its own key, `story.act1.mew.offer.quiz`, or the prompt's
  `(one option, recorded nowhere)`) have them turned into `-`. Repeats in
  a scene or a choice get `-2`, `-3`. When the catalog records one answer
  under several options (`refusal`'s three ways to say "the well"), each
  option gets its own id, and a variant reading that answer reads any of
  them.
- **Conditions**: a choice asked earlier in the same scene is read as that
  pack choice. Every other condition becomes a premise worded with keys we
  already have, so a converted pack holds no inline text but its names:
  - a choice from another scene asks that choice's own prompt and labels
    (one answer per recorded value, default the first);
  - `north-dragon`, which the save records without asking, asks a new
    question with the two dragons' ledger titles as answers;
  - a beat asks its ledger title, a quest's flag its quest title, and a
    cleared dungeon its name. A story guest's flag (and `{ guest }`, which
    the ledger reads as that flag) asks the guest's dungeon name. Each has
    two shared answers under `story.playerStories.premise.*`: "Already
    happened" / "Not yet", "Cleared" / "Not cleared yet", "A guest came
    along" / "No guest came along". The default is the second.
  - Anything else throws `CatalogConversionError` naming the subject, so a
    catalog scene with a new kind of condition fails the spec until it has
    words.
- **Cast**: one member per species, name and coat, with an id from the
  name or species. A proper name ('Nib', 'Chime', '▯▯▯') is inline text in
  the pack, as the game shows it untranslated. **PS-9's "no template holds
  `text`" check must allow cast names.** A fixed coat other than shiny (the
  purple TM Kecleon) has no pack field and is listed in the report.
- **Titles**: a scene with a beat takes its ledger title. Any other scene
  (a revisit, an off-story Keeper, the guardian template) takes
  `story.playerStories.catalog.title`, "Lines from the story".
- **Params**: a pack line carries no params. The line keeps its key, and
  the report lists the key with the params the catalog gave it (a guardian's
  `species`, `way`, `nib`). PS-5's player decides how to show those lines,
  and PS-9 decides whether to offer such a scene.

## §2 The player

**What it has to do.** It reads a pack, puts a stage up, stages the cast,
plays blocks in order through the story box, asks choices, follows
`goto`, and takes everything down in a `finally`. It must never touch the
real save.

**What exists.** `KeeperStage` (`keeper-scene.ts`) is the closest
executor, but it is a boss floor's. It is built over a
`BossEncounterContext`: the live floor, `ctx.bossTile`, `ctx.spawn`, the
party readers and the story guest's live body. The staging directions it
plays go through the one executor in `floor-staging.ts`. That executor is
already host-agnostic: it acts on a `StagingHost` (`bodies`, `origin`,
`director`, `camera`, `reducedMotion`, `mayWalk`, `reframe`). Below both
sit the shared primitives in `shared/lib/cutscene-stage/`:
`CutsceneStage` (actors, declared animation sets, `ensureLoaded`),
`CutsceneDirector` (flashes, emotes, pans, rumbles), `TalkStaging` (who
faces whom), `StageGround`, the stage frame, silhouettes, legend rings and
the light ascent.

**The options.**

- **Generalize `KeeperStage` out of `dungeon`.** One executor for both. But
  it would mean reshaping the class every boss floor plays through, in a
  party, under the host-ordered scene phases (`scene-sync.ts`) and beside
  the combat replay golden. A player feature would carry that risk on day
  one.
- **Write a new interpreter beside it** (recommended). `ScenePackPlayer`
  goes in `features/player-stories/scenes/`, with a pure stepper
  (`lib/pack-runtime.ts`: blocks in, the next line, direction, choice or
  jump out, flags and choices in memory). The stepper is unit-tested without
  Phaser. The Phaser half composes `CutsceneStage`, `CutsceneDirector` and
  `TalkStaging`, puts painted stages up through `overBlack` /
  `overBackdrop` (`story-staging.ts`, `story-backdrops.ts`) and lighting
  through `lightScene`, and implements `StagingHost` so the staging
  directions run through `floor-staging.ts` unchanged. It may import that
  file, because `player-stories` comes after `dungeon` (§3). The Keeper
  effects that are only Phaser (`keeper-fire.ts`, `keeper-chains.ts`,
  `keeper-memory.ts`, prop placement) move into
  `shared/lib/cutscene-stage/` one at a time, as the player first needs each
  one. Each move changes no behavior, and the Keeper code imports the moved
  file. Duplication then shrinks over time and never grows, and the boss
  floor changes only by imports.

**Never writing the real save, by construction.** The scene ledger's two
replays show two ways to get this: read once and write nothing (the lines
replay), or park the save and play on a throwaway (`SceneLedgerStageService`).
A pack needs the first only. Its conditions are its own (§1.5), and it has
no beats, so nothing is ever due to write. The player therefore:

- injects no `SaveService`, `StoryStateService` writer, `ProgressService`
  or reward path. Its one read of the save is the display params
  (`{{player}}`, `{{partner}}`, the team name, the hero's and Partner's
  species and coats), taken through `StoryStateService.peekCast()` and
  `storyParams()`, the reads `SceneLedgerService.replayLines` already uses;
- speaks through its own `StorySayService` session, which it retires at the
  end, like the ledger;
- shows a choice through the box's choice UI but records the answer in the
  sitting's memory, never with `setChoice`;
- is tested with a stand-in save that throws on any write
  (`pack-player.no-save-writes.spec.ts`), with every template played
  through it.

Map stages (PS-6) need travel. They go through the ledger stage's
park-and-restore, so even a scripted scene's own write on arrival lands on
a throwaway save.

**Assets.** The player declares its sprite needs before the first block,
as every cutscene does (`CutsceneStage.ensureLoaded`). It loads each cast
member's species with a set from `sprite-animation-sets.ts`
(`CUTSCENE_WALK_ANIMATIONS`, Idle and Walk), plus every `{ anim }` name the pack uses for that member (the way
`keeperSceneAnimations` in `cutscene-assets.ts` declares them). It never
loads a full variant. Portraits go through `loadSpeciesPortraitUrl` by dex
number and forme, never by `spriteId`. A species with no sprite plays as the
Substitute, as a boss does.

**Recommendation.** Build a new `ScenePackPlayer` on the shared primitives
and the `StagingHost` executor. Move Keeper-only Phaser helpers to
`shared/` one at a time, with no behavior change. It never injects a save
writer.

**As built (PS-5, 2026-12-13).** Four layers, each with its spec:

- **The stepper**, `player-stories/lib/pack-runtime.ts` (`PackRuntime`,
  `packConditionHolds`, `resolvePremises`). Pure: a pack in, one step out
  (a scene to stage, a line, a direction, a choice, or the end), with
  premises, flags, choices and scenes seen held for the sitting.
- **The words**, `lib/pack-speech.ts` (`PackSpeech`). Our keys resolve
  through `StoryScript` in the reader's language, with the Partner's
  species line first. The player's own words show as written, with their
  language set as the line's `lang`. `StoryLine.lang` and
  `StoryChoiceOption.lang` are new, and the story box sets them on the line
  and the option button (WCAG 3.1.2). The three placeholders are filled
  from the reader's save.
- **The player**, `scenes/scene-pack-player.ts` (`ScenePackPlayer`, with
  no Phaser and no Angular in it). It drives the stepper, batches
  consecutive lines into one box batch as `sayBeats` does, asks choices,
  `{ prompt }`s and (on request) the premises in the box, and strikes its
  stage in a `finally`. It holds only a box, a stage (`PackStage`) and
  the words.
- **The painted stage**, `scenes/painted-pack-stage.ts`
  (`PaintedPackStage`), over `overBlack` on the scene the player stands
  in. Its anchors are `lib/painted-anchors.ts`: the five named points,
  `keeper` and the eight edges on the 320 by 180 frame, with a step of
  `BALANCE.playerStories.paintedTilePx`. Walk, emote, anim, shake, flash
  and rings go through `floor-staging.ts`'s executor over a `StagingHost`
  built there. `CutsceneDirector.emote` took an optional layer (depth and
  scroll factor) so a glyph can sit over a painting. Bodies come from
  `CutsceneStage`, declared up front (`lib/pack-assets.ts`,
  `packAnimationNeeds`: the walk set plus each `{ anim }` on its body),
  and `TalkStaging` turns listeners toward the speaker.
- **The service**, `services/scene-pack-player.service.ts`
  (`ScenePackPlayerService`). It builds all of that on
  `SceneService.getCurrentScene()`. Its reads are `peekCast`,
  `storyParams`, `speciesName` and the profile's team name. A picture
  comes from `PlayerImageStore` by its hash and is announced by its words
  through `LiveAnnouncer`. `PlayerStoryShelfService.play` now validates the
  stored pack over the loaded English pack (a finding is `'unreadable'`)
  and plays it. `__pmdTestApi.playScenePack(text, premises?)` does the
  same from a pack's JSON for a probe or PS-8's e2e journey. A save with
  no Partner yet has no cast to speak, and answers `noCast`.
- **The first move to `shared/`**: `keeper-memory.ts` is now
  `shared/lib/cutscene-stage/memory-shades.ts`, with a structural
  `ShadeActor` in place of the dungeon's `CutsceneActor` (moved with
  `scripts/restructure/move.mjs`). The Keeper scene and the Act 4 square
  import it from there, and its spec moved unchanged.

Where §2 left a choice open, the build chose:

- **Order**: when a scene runs out of blocks, the next scene plays (the
  next in its act, then the next act's first). After the last scene the
  sitting is over. `goto` jumps and `end` stops, so `end` is what keeps a
  branch scene from falling into the one after it.
- **The cap** counts every block taken, nested blocks, `goto`s, `set`s
  and skipped choices included. The block that would be the 10,001st is
  not played, and the sitting ends as `cap`.
- **A choice's answer** that is not one of its options reads as the first
  option, as a box closed unanswered does in a Keeper scene. Asked again
  in a loop, the newer answer wins. A choice whose `skipWhen` holds records
  nothing.
- **Premises** are asked in the box before the first scene when the
  player plays from the shelf. One closed unanswered keeps its default. A
  caller can pass answers instead (a party host, the editor's preview).
- **A painted stage's effects last for the scene**: a `{ black }`, a
  `{ white }`, a prop or a cameo lasts until undone or until the next
  scene, because a pack has no Keeper blocks to end them.
- **The hero and the Partner** stand on a painted stage only in a scene
  whose directions stage them (`scenesStaging`), in front of the `keeper`
  spot. Their lines need no body.
- **Not drawn on a painting yet**: `{ pan }` (a painting fills the view),
  and `{ fire }` and `{ chains }`, which draw in the room's world space,
  under a painting. They are skipped, as a host that cannot draw rings
  skips rings, and the lines play on. Moving `keeper-fire.ts` and
  `keeper-chains.ts` to `shared/` with a screen-space layer is the next
  step. `{ ascend }` is the hero fading where they stand, the Reduce motion
  form of the climb.
- **Arrival** plays its mood's reveal sound (`KEEPER_REVEAL_CUES`) and a
  "!" over the `keeper` cast member.
- **A picture this device lacks** is the blank stage with an empty
  painting frame drawn on it. The box says
  `story.playerStories.player.pictureMissing`, then the slot's `alt`.
- **The music** a scene or a direction changes is put back to the room's
  track when the stage comes down.

`pack-player.no-save-writes.spec.ts` (in the feature's folder) plays every
converted Keeper scene, every built catalog scene, the contract's v1 file
and a hand-written sequencer pack through the real service and the real
`StoryStateService`. It runs them over a save and an unlock ledger that
throw on any write, twice (first answers, then last). It also holds the
folder's source to the rule: only the service touches the save side, and
only through those four reads. PS-9's template rows play there too
(§5.1), and the shelf's one read, the ledger's `memory()`, is held the same way.

## §3 Where the code lives

`pmd/feature-order` (`eslint-rules/feature-order.mjs`) lists `multiplayer`,
`story`, `dungeon`, `home`, `restaurant`, `rhythm`, `fishing`,
`colosseum`, `town`, `settings`, `wiki`, `dev-tools`. A feature imports
only the features before it. The pieces this feature needs live in:

- the scene ledger and its dialog: `story`;
- `KeeperSceneSpec`, the Keeper tables and `floor-staging.ts`: `dungeon`;
- the screenplay catalog, the ledger's scripts, `StoryStageService` and the
  map previews' travel: `town`.

The converters need all three, so the feature must come after `town`.

**Option A (recommended): a new feature, `features/player-stories/`**,
entered in `FEATURE_ORDER` between `town` and `settings`. Its folders are
`lib/` (converters, stepper, validator glue, the template shelf), `scenes/`
(the player), `services/` (the store, the image store, the co-op session),
`ui/` and `ui/dialog/` (the editor, so the dialog audits sweep it). The
ledger, in `story`, cannot import it, so the seam is the existing pattern:

- `story` publishes a `PLAYER_STORY_SHELF` token in
  `scene-ledger.service.ts`. It names what the ledger's second tab reads (a
  list of the player's packs, and Play and Edit) and defaults to an empty
  shelf, as `SCENE_LEDGER_SCRIPTS` does. `player-stories` provides it with
  `providePlayerStoryShelf()`, called in `app.config.ts`, which
  `shell/app-seams.spec.ts` checks.
- The editor dialog opens by key: `SCENE_EDITOR_DIALOG` in
  `core/dialogs/scene-editor.dialog.ts`, registered by
  `provideSceneEditorDialog()`.

**As built (PS-1, 2026-12-13).** `PLAYER_STORY_SHELF` is a
`PlayerStoryShelf`: `available()`, `list()` (entries of id, title as the
pack's `Text`, scene count and `savedAt`, newest first, plus a count of
unreadable packs), `play(id)` and `edit(id | null)`. Its default,
`NO_PLAYER_STORY_SHELF`, keeps nothing. `PlayerStoryShelfService`
(`player-stories/services/player-story-shelf.ts`) fills it over
`PlayerStoryStore`. Since PS-5 its Play validates the pack and plays it
(`played`), or answers `missing`, `unreadable` or `unavailable`. `SCENE_EDITOR_DIALOG` takes
`{ packId? }` (no id is a new story) and closes with nothing.
`SceneEditorDialogComponent` was only the frame and one keyed line saying
the editor was not built until PS-8 (§4.7).

**Off the boot path (PS-6, 2026-12-14).** `providePlayerStoryShelf()`
(`player-story-shelf.lazy.ts`) provides `LazyPlayerStoryShelf`, a stand-in
that fetches `PlayerStoryShelfService`'s chunk on the shelf's first list,
play or edit (`PLAYER_STORY_SHELF_LOADER`), and asks again after a failed
fetch. The store, validator, player and stages behind it are that chunk,
so the production boot closure (`scripts/boot-js.mjs`) went from 10,127 KB
to 10,052 KB of its 10,240 KB cap, and holds 1.5 KB of this feature (the
stand-in and the editor's frame). Before the chunk is in, `available()`
answers by the store's own rule (no IndexedDB, no store).

**Option B: put the editor in `town`.** No new `FEATURE_ORDER` entry, and
`town` already holds the catalog. But `town` is the busiest folder in the
app, and the player-story code shares nothing with walking the square. A
third reason matters more: a new folder makes the "never writes the save"
rule one boundary to audit. That audit is a grep that `player-stories`
injects no save writer, not a review of `town`.

## §4 Editor UX: keyboard and controller first

### §4.1 Layout

The editor is one dialog in `PmdDialogFrameComponent`, with three columns
on a landscape screen:

1. **The outline**, a cursor list (`appPmdCursorList` / `appPmdCursorRow`,
   the local primitive that still builds lists today). It shows acts, then
   scenes, then blocks, collapsible as the ledger's acts and chapters are.
   Each block's row reads like the story: "Partner (Happy): Let's go!",
   "→ Choice: Which way? (3)", "Stage: walk Pikachu to the well".
2. **The entry**, a form for the row under the cursor.
3. **The preview.** For a line, the story box itself, with the portrait.
   For a scene, Play from here.

Tabs across the top (Q/E, LB/RB, the `DIALOG_TAB_*` bindings) are Script,
Cast, Stages, Pictures and Check. Check lists every validation finding as a
link to its row.

### §4.2 Input, by doc 86's rules

The editor follows [doc 86](86-input-focus-standards.md): one Tab stop
for each list, roving focus inside it, arrows, Home and End, Enter or
Space or A to open a row, Escape or B to go back, and focus put back where
it came from.

- **Insert.** Every scene ends in an "Add…" row. It opens a
  `lib-game-menu` of block kinds (Line, Choice, Branch, Stage direction,
  Go to scene, End). The new row lands under the cursor.
- **Reorder.** Each row has a `libGameDragHandle` for a pointer, and Move
  up / Move down actions in the row's menu (Alt+↑/↓, or the pad's row menu)
  for everyone else. That is the WCAG 2.5.7 (Dragging Movements)
  alternative.
- **Undo and redo** (Ctrl+Z / Ctrl+Y, and the row menu's Undo). An edit is
  never more than one step from being taken back, which matters more on a
  pad, where a mis-press is easy.
- **Every action has a key path and a pointer path**, and every binding goes
  in `input-bindings.config.ts`.

### §4.3 Pickers

- **Pokémon** is a text list: `lib-game-search` over
  `SPECIES_CATALOG` (`species-catalog.generated.ts`, 1,417 entries, names
  and formes) in a cursor list. It holds no images. A portrait is fetched
  only for the row that is **picked**, never for rows passed over, by dex
  number (`loadSpeciesPortraitUrl`). `SpeciesArtNoteComponent` says
  whether that species has full art, only a portrait, or no art yet, so a
  player is not surprised by a Substitute. A sprite loads only when the
  preview stages the scene, with a role set (§2).
- **Emotion** is the portrait emotions the picked species actually has,
  from its portrait manifest after the pick, with words, never faces only.
- **Music** is a list of `MUSIC_CATALOG` grouped by use (`tracksFor`),
  retired tracks left out. Preview plays through `MusicService.play`, and
  leaving the picker restores what was playing (`MusicService.current()`
  before, `play` after). Nothing plays on focus alone. A track starts only
  on its Preview action, which honors the music volume setting.
- **Paintings, props and sounds** are lists by name from
  `STORY_BACKDROPS`, `STORY_PROPS` and the `sound/battle` keys. A painting's
  thumbnail is fetched only for the row picked.
- **Anchors** are a list of the names the chosen stage publishes, shown on
  the preview with a marker for the one under the cursor.

### §4.4 WCAG 2.2 AA

| Criterion | How |
|---|---|
| 2.1.1 Keyboard, 2.1.2 No trap | Every action by key and by pad. Escape or B always leaves a picker, then the entry, then the editor, which asks first if there are unsaved changes |
| 2.4.3 Focus order, 2.4.7 Focus visible, 2.4.11 Not obscured | ngx-ui's game focus ring only (`game-focus-ring()`), no component focus styles. The outline scrolls the focused row clear of the preview and the band sheet |
| 2.5.7 Dragging | Move up and Move down (§4.2) |
| 2.5.8 Target size | ngx-ui sizes; 44px rows in the phone sheet |
| 1.3.1 Info and relationships, 4.1.2 Name, role, value | Each outline row's accessible name is its reading ("Line 3 of 12, Partner, Happy: Let's go!"). Collapsible rows expose `aria-expanded` |
| 1.4.3, 1.4.11 Contrast | The `--pmd-*` and `--lib-game-*` tokens only |
| 3.1.2 Language of parts | Inline text carries its `lang` (§1.3) in the editor's fields and in the box |
| 3.3.1 Error identification, 3.3.3 Error suggestion | Check lists each finding in words, with where it is and how to fix it ("Scene 2: 'Go to' names a scene that was deleted. Pick another scene."). Input is never blocked mid-edit |
| 4.1.3 Status messages | Saved, imported and validation counts go to a polite live region |
| 2.2.1 Timing | The editor has no timer. Autosave runs on every change and never interrupts |
| 2.3.1 Three flashes | `{ flash }` is capped at 2 (as `floor-staging.ts` caps it), and `shake` is dropped under Reduce motion |

The game rules apply as well: `libGameBtn` everywhere, Enter and Space both
press (`LibKeyActivation` where a non-button acts), canvas-sibling text
magnified as the app's CLAUDE.md requires, and Reduce motion honored in
the preview.

**Text entry** uses ngx-ui's `libInput` on an `input` or `textarea`. If its
look does not sit right in a game frame, the game-themed variant is added
to `libs/ngx-ui`, never made locally. On a pad with no keyboard, a text
field opens the platform's keyboard where one exists. Where none does, the
"Our lines" picker (search our en.json lines by speaker and act) still lets
a pad-only player build a whole scene out of keys.

### §4.5 A portrait phone

Three columns do not fit under a ~200px canvas strip. On
`TouchDeviceService.isPortraitTouch` the editor docks as a band sheet
(`PmdBandSheetDirective`, `ng-template[appPmdBandSheet]`) under the canvas
and shows one column at a time: the outline, then the entry, then the
preview, with a Back row on each, because the sheet covers the deck's B.
The game canvas above it **is** the preview's stage, so a line previewed
from the sheet plays in the box on the real stage. Rows are 44px, text is
14px or more, and the sheet sets `--ui-font-scale` as that directive's
contract says.

### §4.6 i18n: our words keyed, the player's exempt

- **The editor's own text** (tabs, buttons, row readings, Check's
  findings, the premises' framing, template titles and blurbs) gets keys
  under `stories.*` in en, es and ja. `i18n-keys.spec.ts` and
  `pnpm run i18n:state` cover them like any other.
- **The player's text is exempt by design**, and both checks already
  allow for that without an exception:
  - `pmd/no-hardcoded-text` reads **template source**: static text and
    static `aria-*`, `title` and `alt` attributes. A player's line reaches
    the template only as a bound value (`{{ line.text }}`,
    `[attr.aria-label]`), and a bound value is never reported. The rule
    needs no change and no allowlist row.
  - `scripts/english-literals.mjs` counts **string literals in our
    TypeScript**. Player text is data read from IndexedDB, a file or a
    party message, never a literal. The one risk is ours: template content
    shipped in source. Templates are converted from our scenes and carry
    keys (§5), and the "blank" templates' sample lines are keys too, so
    `player-stories` gets no `english-literals.json` count. A spec states
    that the shipped templates hold no `text`.

### §4.7 The editor as built (PS-8, 2026-12-14)

`player-stories/ui/dialog/scene-editor-dialog/` is the editor, over the
pure model in `lib/` (`pack-editing.ts` for every edit, `editor-outline.ts`
for the rows and their readings, `editor-check.ts` for Check,
`edit-history.ts` for undo, `editor-choices.ts` for what each picker
offers) and `services/scene-editor-session.ts` for the draft, its undo and
its autosave. The ledger's second tab is in `story`'s
`scene-ledger-dialog`, through `PLAYER_STORY_SHELF`. Where §4.1 to §4.6
left a choice open, the build chose:

- **The editor is not in the boot closure.** The key's component,
  `SceneEditorDialogComponent`, is a shell that `app.config.ts` registers;
  the editor itself (`SceneEditorComponent`, its model and the catalogs its
  pickers read) is an `@defer` block there and its own lazy chunk (80 KB
  raw in the 2026-12-14 production build, which measured the boot closure
  at 10,082 KB of the 10,240 KB cap).
- **Three tabs, not five**: Script, Cast and Check. A scene's stage and
  music are pickers in its own entry. PS-11 added a fourth, Pictures
  (§6.1), between Cast and Check.
- **The outline starts with a Story row**, whose entry is the pack's
  title, so a Check finding about the title has a row to go to.
- **Selection follows the cursor**: the entry shows the row under it, and
  Enter, Space or A move focus into the entry. Act, scene, branch and
  choice rows carry `aria-expanded`, and their entries hold Fold. Escape,
  and B through a pad claim (`DialogService.claimInput`), go back a picker,
  then the entry or the phone's column, then close.
- **Undo and moving rows by key** are Ctrl+Z, Ctrl+Y (or Ctrl+Shift+Z)
  and Alt+↑/↓, handled in the editor: they are modifier chords, which
  `input-bindings.config.ts` cannot express. Each has a button too, and the
  buttons are the pad's path.
- **The close asks only when it must.** Autosave writes every draft the
  contract accepts, so closing a valid draft writes it and closes. A draft
  the contract refuses (a line left empty), or one blocked by a conflict or
  a full device, asks first, through the dialog's `closePredicate`.
- **Play from here closes the editor.** The painted stage draws on the
  canvas under every dialog, so the draft is written if it can be, parked
  in memory either way (`SceneEditorDrafts`), and the editor opens again by
  key on it afterward, saying how the play went. Play is offered only when
  Check is clear. A line or a choice previews in the story box over the
  editor, staging nothing.
- **A portrait phone gets the whole screen, not the band.** The editor
  shows one column at a time with a Back row on each, 44px rows and 14px
  text, in the frame's phone fill mode. Docking it under the canvas was
  built and measured on the e2e build at 390x844 (2026-12-14): the portrait
  canvas is now a fill scene 494px tall, so the band held a 285px editor
  whose outline showed one row a page, and the Team Log and the ledger it
  opens from fill the screen under it, so no canvas showed anyway.
  `PmdBandSheetDirective` itself was not used: the editor must stay a CDK
  dialog for its focus trap, its pad walk (which reads only the topmost
  dialog's pane) and its close check.
- **Emotions and animations are listed by their names** (`Happy`, `Nod`),
  as the contract spells them, not translated. Anchors and music uses have
  words in all three packs. The emotion list is the game's known portrait
  emotions, not yet the picked species' own manifest.
- **Text fields are native** `input` and `textarea`, styled as the issue
  report's are, not ngx-ui's `libInput`, which is a form-field control.

## §5 Templates

A template is a pack the game ships, made by the converters at build time
(never hand-copied), or a short hand-written pack whose every line is a
key. Picking one opens a copy for editing. A template from the story is
offered only once the save has **seen** its beat (`hasSeenBeat`, the
ledger's rule), so the shelf spoils nothing. That is a read of the save
for the shelf, not for the pack.

| Template | Built from | Why it teaches something |
|---|---|---|
| **Two friends talk** | Hand-written, keys only | The blank stage, two cast members, lines and emotions: the smallest scene |
| **A memory, narrated** | Hand-written | A painting, the narrator, `{ black }` and back, a `{ pause }` |
| **A question with three answers** | `ZAPDOS_FIRST` | A choice with three replies, and save-memory variants turned into a premise |
| **Someone bursts in** | `HO_OH_FIRST` | A second speaker who `{ enter }`s mid-scene, two-Keeper staging |
| **The gang and the smoke** | `TEAM_RASCAL_CHASE` | A three-member cast, `present`, `{ leave: 'keeper' }` |
| **No fight tonight** | `JIRACHI_WISH_CAVE` | A scene with no battle cut: the shape of a quiet scene |
| **The bell** | `CHIME_BELL` | A named cast member (Chime), `sfx`, a gentle arrival |
| **Shapes in the dark** | `CALYREX_FIRST` | The memory black, `{ silhouette }` and `{ shade }`: staging without sprites |
| **Chains of light** | `PECHARUNT_FIRST` | The most complex scene: chains, `{ white }`, `{ music }`, `{ sfx }` and a local choice |
| **A road that forks** | Hand-written | The sequencer: a choice whose options `goto` different scenes, and a pack flag read later |
| **Lines from the story** | Each built catalog scene, line level (§1.6) | Our bespoke scenes' words and choices, unstaged, for a player to stage |

**Recommendation.** Ship these eleven. The two complex ones (Calyrex and
Pecharunt) show what the format can do, and their conversion is the
hardest case the proof spec covers. The template list is a table in
`player-stories/lib/templates.ts`, and a spec plays every row through the
no-save-writes stand-in (§2).

### §5.1 The shelf as built (PS-9, 2026-12-14)

`player-stories/lib/templates.ts` is the table (`TEMPLATE_ROWS`, the eleven
rows in §5's order), and `templates.spec.ts` holds it to the ticket: every
template passes the contract and `validateScenePack`, the stepper plays
each to its end answering first and then last, none holds an inline
`text`, and a template from an unseen beat is not offered. Every template
also plays in `pack-player.no-save-writes.spec.ts` (524 packs there now).
Where §5 left a choice open, the build chose:

- **Built when asked, never copied.** Each Keeper row runs PS-2's
  converter on the live spec when it is built, and each "Lines from the
  story" row runs PS-3's. A copy (`templateCopy`) is the build under a
  fresh `mintPackId()`, so the template itself never changes.
- **"Lines from the story" is one template per beat the ledger replays**:
  the 106 beats `sceneLedgerScripts` holds on 2026-12-14, with a beat's
  scenes as the scenes of one act (two beats have more than one:
  `act1.awakening` and `act1.tutorial`), titled by the ledger's title for
  the beat. A built catalog scene with no beat (a boss floor's first or
  revisit scene, a guardian's voice) is not offered: nothing in the save
  says it was seen. The spec holds the rows to the ledger's beats and each
  row's keys to the ledger's keys for that beat.
- **The gate** is the ledger's rule, `hasSeenBeat` (played, or witnessed
  as a guest), read through `SceneLedgerService.memory()`, which is now
  public. That is the shelf's one read of the save, and the folder rule in
  `pack-player.no-save-writes.spec.ts` holds the shelf to it. The Keeper
  rows wait for `act2.ho-oh`, `act2.rascal-chase`, `act2.jirachi-day-7`,
  `act3.chime`, `act4.calyrex` and `act4.pecharunt`. `ZAPDOS_FIRST`
  writes no beat (a boss floor's first visit), so "A question with three
  answers" waits for Mt. Thunder cleared, which no save reaches without
  that floor's first visit. The spec checks each Keeper row's lines are in
  a catalog scene under its gate. `fromTemplate` asks the gate again rather
  than trusting the list, so an id from an old list opens nothing.
- **Our words only.** The Keeper converter writes premises and some names
  in English (`keeper-to-pack.ts`, PS-2), so it now also returns the save
  fact behind each premise (`premiseFacts`), and a template puts each
  premise in the keys the catalog converter uses for the same fact (now
  exported: `beatPremiseWords`, `clearedPremiseWords`, `flagPremiseWords`,
  `choicePremiseSource`), with "None of these" as
  `story.playerStories.premise.none`. A name the species already carries is
  dropped, and the others are keys (`CAST_NAME_KEYS`: Chime, Nib, the
  peach-shaped shadow and the erased name ▯▯▯). A fact or a name with no
  key fails the spec by name. The packs the converters make outside the
  shelf are unchanged.
- **Where §5's table no longer matches the scene.** `CHIME_BELL` has no
  `{ sfx }` today (its arrival is `solemn` and a shadow walks on), and
  `PECHARUNT_FIRST` has no `{ white }` (the hero goes up as a light,
  `{ ascend }`). The spec asserts what the scenes hold, and the rows' blurbs
  say that.
- **The hand-written three** use keys under
  `story.playerStories.templates.*` in all three packs: Two friends talk
  (Bulbasaur and Squirtle on the blank stage, six lines, a face each), A
  memory, narrated (`pond-morning` at dawn, the narrator, black, a 1.2 s
  pause, back, and the Partner's thought), and A road that forks (four
  scenes: a choice whose answers `goto` the woods or the river, a flag
  raised on one side and read at home, and an `end`).
- **The ledger's "Your stories" tab** lists "Start from a template" under
  the player's own stories: each template's title, its blurb and Use, with
  "Lines from the story (n)" folded behind one button (`aria-expanded`),
  because it holds a row per scene seen. `PLAYER_STORY_SHELF` gained
  `templates()` and `fromTemplate(id)` (the empty shelf offers none). Use
  opens the editor by key with `startFrom`, the copy, as a new story: kept
  once the player changes it, exactly as New story is, so a template looked
  at and closed leaves nothing on the shelf.

## §6 Local images

A player may put their own picture in a pack, as a stage (`{ image }`) or
as a painting in a memory. The picture stays on their device.

- **Storage.** A raw IndexedDB store, outside the save (§8), keyed by the
  SHA-256 of the **re-encoded** bytes. The precedent for a store outside
  RxDB is `IndexedDbDeviceKeyBackend` (`core/services/registry/device-key.store.ts`).
  RxDB holds JSON, and a picture is a `Blob`.
- **Import.**
  1. Check the size first: a picked file over 4 MiB is refused before it
     is read into memory.
  2. Sniff the type from the magic bytes, never from the extension or the
     browser's MIME type. PNG, JPEG, WebP and GIF are accepted (a GIF's
     first frame only).
  3. **SVG is refused**, because it is a document that can carry script and
     external references. So is everything else.
  4. Decode with `createImageBitmap`, scale to fit 640×360 (twice the blank
     stage) with nearest-neighbor for pixel art at or below the stage's
     size, and re-encode to PNG through an `OffscreenCanvas`.
  5. Store only the re-encoded bytes. The original is never kept, so the
     EXIF block, including a phone photo's GPS position, never reaches
     storage.
  6. Limits: 24 pictures in a pack and 32 MiB in the store. Over the quota,
     the editor lists pictures no pack uses, to delete.
- **In the pack.** An `ImageSlot` is `{ id, hash, alt: Text, width, height }`.
  `alt` is required: it is the picture's words, read by a screen reader and
  shown wherever the picture is not (below).
- **Never uploaded, never sent peer to peer.** The export (§7) writes the
  slot and not the bytes, the party channel (§9) sends the slot and not
  the bytes, and a future shared pack (§10) does the same.
- **What an importer or a co-op guest sees** in the picture's place is the
  slot drawn as a placeholder: the painting frame on the blank stage, with
  the slot's `alt` as a caption. The scene plays on around it. In the
  editor, an importer sees "Picture missing: pick one for this slot". The
  picture they pick is stored on their device and bound to the slot **by
  the pack's id**, which leaves the pack itself (and its hash) unchanged.
  A guest who imported the same pack earlier and filled its slots sees
  their own pictures when the host plays it.

**Recommendation.** Keep pictures local, re-encoded, and limited to the
four raster types. Exports and parties carry slots only.

### §6.1 Pictures as built (PS-11, 2026-12-15)

`player-stories/lib/picture-import.ts` is the importer,
`services/player-image.store.ts` holds the pictures and their bindings,
and `ui/dialog/scene-editor-dialog/scene-pictures.component.ts` is the
editor's Pictures tab. Where §6 left a choice open, the build chose:

- **What "polyglot" means.** A file is read as the type its magic claims,
  to that format's own end: PNG chunks to IEND, GIF blocks to the trailer
  and WebP chunks to the RIFF's size. Bytes after that end are refused as
  `polyglot`. So is a file holding markup a browser would run as a page
  (`<script`, `<svg`, `<html`, `<iframe`, `<body`, `<object`, `<embed`,
  `<?php`, `<!doctype html`), a ZIP whose End Of Central Directory closes
  the file exactly (so a GIFAR or a JPEG-ZIP), or a PDF header in the
  first kilobyte. XMP metadata (`<x:xmpmeta>`, `<rdf:RDF>`) is none of
  these and passes.
- **A JPEG may carry bytes after its end.** Phones write there: a
  Samsung's trailer, a motion photo's video. Refusing them would refuse
  most phone photos, so for a JPEG only the markup, ZIP and PDF checks
  read the bytes after EOI. Its size is read from its frame header.
- **A header that claims more than 50 megapixels is refused**
  (`tooManyPixels`, `BALANCE.playerStories.pictureDecodePixels`) before
  anything is decoded. A 4 MiB PNG of one color can claim a 30,000 by
  30,000 canvas, which a phone's tab dies decoding. A 48 megapixel phone
  photo (8064 by 6048) passes. A decode and re-encode that takes longer
  than 15 seconds is `undecodable`.
- **The decoder is handed a Blob typed by the sniffed bytes**, never the
  file's own type. `createImageBitmap` decodes it upright by the photo's
  own orientation (`imageOrientation: 'from-image'`), and a GIF gives its
  first frame.
- **The fit**, as §6 step 4 reads: a picture at or below the blank stage
  (320 by 180) is pixel art, scaled up by the largest whole factor that
  fits 640 by 360, nearest-neighbor. One between the stage and the limit is
  kept at its own size. A larger one is scaled down to fit, smoothed.
- **EXIF absent is checked by the code, not trusted to the encoder.** The
  original bytes are never stored. After the browser writes its PNG,
  `stripPngMetadata` keeps only IHDR, PLTE, tRNS, IDAT, IEND, sRGB, gAMA,
  cHRM and sBIT, so an encoder's eXIf, text, time or ICC chunk never
  reaches the store either. The store hashes the stripped bytes.
- **A binding is its own store, not a field of the pack.** A row in
  `bindings` is keyed `<pack id>/<slot id>` and names a picture's hash. A
  slot is drawn from its own picture when this device holds it, else from
  the picture bound to it, else as the empty frame with its words
  (`PlayerImageStore.forSlot`). The stage scales positions to the picture
  actually drawn, since a bound picture may be another size than the slot
  says (`StagePicture`).
- **The Pictures tab.** Add a picture opens the browser's file picker.
  The new slot's words start empty, and the contract requires them, so
  Check lists the slot until they are written and its finding goes to the
  words. A slot whose own picture is here offers Replace, which edits the
  pack (one undo step). A slot whose picture is not here says "Picture
  missing: pick one for this slot" and offers Pick one, which binds and
  leaves the pack and its hash as they are. A bound slot offers Pick
  another and Show no picture. Remove from the story takes the slot out
  and leaves its uses for Check, as removing a cast member does. A scene's
  stage picker lists the pack's pictures by their words, after the blank
  stage.
- **Over the limit**, the tab lists the pictures no stored story uses
  (`imagesNoPackUses`): no slot of a stored pack or of the open draft
  names them, and no binding of a stored pack does. A binding of a deleted
  pack frees its picture. A pack row this build cannot read (one from a
  newer build) cannot be counted, so when there is one the list says that
  a picture it uses may be among those listed.
- **Refusals are said in words** in the tab's polite status line, and
  focus goes back to the button that opened the picker: `tooLarge`,
  `empty`, `svg`, `notAPicture`, `damaged`, `polyglot`, `tooManyPixels`,
  `undecodable`, and the store's `quota`, `deviceFull` and `unavailable`.

## §7 Export, import and validation: data only

**Export** writes `<title>.pmdstory.json`: the pack's canonical JSON in an
envelope (`format`, `version`, `exportedAt`, `hash`), through
`downloadTextFile` (`shared/lib/page/download-text-file.ts` since PS-10,
moved out of `settings/lib/save-file.ts`), the save file's download. Copy to clipboard sits beside it, as the music page's Export
does (`dev-tools/ui/dialog/music-page-dialog/`).

**Import** reads a picked file, a pasted text or a party offer through one
reader, `readScenePack` in the contract. It refuses with a named reason,
as `parseSaveFile` turns `readSaveImport`'s verdict into words:

1. **Size before anything:** over 256 KiB (`SCENE_PACK_LIMITS.fileBytes`)
   is `tooLarge`, judged from `File.size` before it is read.
2. **`JSON.parse`, and nothing else.** No `eval`, no `Function`, no
   template evaluation, no HTML, no markup interpreter. A pack is data.
3. **Envelope and version.** A version newer than the game's is `newer`
   ("made by a newer version of the game"). An older one goes through
   `migrateScenePack`, a chain of pure steps (`v1 → v2 → …`) in the
   contract. Each step has a committed fixture file from the version before,
   and a spec reads that fixture with today's reader, as
   `database.migration-round-trip.spec.ts` does for the save.
4. **The strict schema.** Every object is `.strict()`, so an unknown field
   is `invalid` and names its path. That includes `__proto__`: zod builds a
   fresh object, so nothing an import carries reaches a prototype. Every
   limit in §1.2 is enforced here.
5. **Registries.** Each species id must be in `SPECIES_CATALOG`, each track
   in `MUSIC_CATALOG` and not retired, each backdrop in `STORY_BACKDROPS`,
   each prop in `STORY_PROPS`, each sound a known `sound/battle` key, each
   `{ anim }` name in the set `keeperSceneAnimations` knows, each map stage
   an entry in `MAP_PREVIEW_ENTRIES`, and each `key` in en.json (after the
   key-moves map, §13.4). These checks are game-side, because the registries
   are the game's. The contract checks shape and the game checks meaning.
6. **References.** Every `goto`, `cast:<id>`, anchor, image slot, premise
   and choice id must resolve, and ids must be unique where they name
   something.
7. **Text.** Control characters other than a newline are refused, and so
   are the bidirectional overrides (U+202A–U+202E, U+2066–U+2069), which
   can make a line read differently from what it holds. Inline text is
   rendered as text: it goes through `parseStoryMarkup` like ours, which
   yields runs for the template to draw. The closed set of bracket marks
   (`[item]…[/item]` and the rest) is allowed, and anything else in
   brackets shows as typed. Nothing is ever bound to `innerHTML`.

A pack that fails is never half-imported. The player sees the reasons,
each with its location.

**Recommendation.** One reader in the contract for shape and migration,
one game-side validator for registries and references, and both
specified against hostile fixtures (oversized, deep, unknown fields,
prototype keys, bidi overrides, SVG data URLs in text).

### §7.1 The validator as built (PS-4, 2026-12-13)

`features/player-stories/lib/validate-pack.ts` is steps 5 to 7.
`validateScenePack(pack, registries)` takes a pack the contract accepted
and returns findings. `readAndValidateScenePack(text, registries)` is the
whole import: the contract's reader, then the key-moves renames, then the
validator. `pack-registries.ts` builds the game's registries over the
English pack the game has loaded. Its specs are `validate-pack.spec.ts`
(the hostile fixtures, every finding code, the contract's v1 file) and
`pack-registries.spec.ts`. Where §7 left a choice open, the build chose:

- **A finding is structured**: `{ path, code, subject, message }`. The path
  follows the contract (`acts[0].scenes[1].blocks[3].who`, under `pack.`
  in a file). The editor and the importer render a keyed sentence from
  `code` and `subject`, and `message` is English for specs and logs only.
  A refusal leads with one of three headlines beside the contract's:
  `unknownName` (step 5), `brokenReference` (step 6) or `unsafeText`
  (step 7).
- **Animations** are the one-shots the 156 Keeper scenes play (Hop, Hurt,
  Idle, Nod, Pose, Sleep) and the cutscene walk set. A spec holds the list
  equal to the Keeper tables. **Emotions** are the sixteen standard faces
  and the aliases the portrait lookup maps (`Thinking`, `Doubtful`, …),
  which the Keeper scenes use. **Sounds** are `BATTLE_SFX_KEYS`, which moved
  from `scripts/audio/` to `shared/config/battle-sfx-keys.ts` so the game
  can read it. **Species** are spelled as the catalog spells them
  (`Nidoran-F`, not `Nidoran♀`).
- **A map stage** was refused until PS-6. Since PS-6, `unknownMap` refuses
  only a row that is no map stage (§1.4, as built).
- **Ids**: scene ids are unique across the pack (`{ seen }` names a scene
  alone), and so are choice ids. Option ids are unique within their choice
  or premise. A `{ flag }` must be raised by some `{ set }` in the pack. A
  `{ shade }` must name a silhouette its own scene shows.
- **The party rule** covers more than §9's sentence. Under a `local`
  choice, under a branch whose condition reads one, and on a party choice
  whose `skipWhen` reads one, a `goto`, an `end`, a `set` or a choice is
  `splitsParty`. Lines and directions are allowed. The Keeper scenes' local
  choices reply with lines and directions only, so their templates pass.
- **Unsafe text** is a `data:` URL with a media type, `javascript:` or
  `vbscript:`, read with format characters and spaces removed and width
  folded. Markup that would be a document (`<svg`, `<script`, `<img` …)
  counts too. Ordinary words such as "The data: three stones" and "I <3
  you" pass.
- **Key moves**: `applyKeyMoves` rewrites a plain `rename` silently, and
  the read hands back the rewritten pack's hash. A split, a merge or a
  removal is a finding (`keySplit`, `keyMerged`, `keyRemoved`) that names
  the new keys or the last English. Turning a removed line into inline
  text (§13.4) is the importer's, and PS-10 built it (§7.2). The map itself is
  PS-13's (`i18n/key-moves.json`). Until it lands the game passes none.
- **Templates**: none exist before PS-2 and PS-9. The specs hold the
  nearest proof: every name the 156 Keeper scenes use resolves in the
  game's registries, and the contract's v1 file (every block and direction
  kind) resolves except its one made-up title key, `story.act1.title`.
  PS-9's template spec runs `validateScenePack` over every row (§5.1).
- **The folder**: `player-stories` is in `FEATURE_ORDER` between `town` and
  `settings`, which this ticket and PS-7 each needed for their first files.
  PS-1's shelf token, dialog key and providers landed with PS-1 (§3).

### §7.2 Export and import as built (PS-10, 2026-12-15)

`features/player-stories/lib/pack-file.ts` is the file: `writeStoryFile`,
`readStoryFile` / `readStoryText`, `storyFilePlace` and `storyCopy`.
`services/story-import.ts` (`StoryImportService`) reads against the game
the player is running and keeps the result in `PlayerStoryStore`.
`ui/dialog/story-import-dialog/` is the importer. Export is two buttons on
the editor's Story row. Specs: `pack-file.spec.ts` (the acceptance), the
importer's own spec (with the service's), and the editor's and the
ledger's specs. Where §7 left a choice open, the build chose:

- **The file** is the contract's `ScenePackFile` envelope as canonical
  JSON, named `<title>.pmdstory.json` (`fileNameSlug`, shared with the save
  file's name, 60 characters of the title at most, `pmd-online-story` for a
  title with no letters or digits). A pack the contract refuses is never
  written. A pack at the contract's ceiling still fits the file's, and a
  spec holds that.
- **Export is offered only when Check is clear.** The editor already runs
  Check on every change, so the buttons say why they are off ("Fix the
  {{n}} things Check found first") instead of writing a file the importer
  would refuse. It exports the draft as shown, saved or not. **Copy as
  text** puts the same file on the clipboard through ngx-ui's `copyText`,
  and says so when the browser refuses.
- **Import lives on the ledger's "Your stories" tab**, beside New story
  (`PlayerStoryShelf.importStory`), not in the editor: an import makes a
  new story rather than changing the open one. A picked file (the
  browser's own picker, no `accept` filter, since a phone may label a
  download anything) and a pasted text go through the same read. A paste
  may also be a bare pack, as a party offer arrives.
- **Every refusal is one named reason** (`STORY_FILE_REFUSALS`): the
  contract's six, the validator's three headlines, and `unreadable` (the
  browser could not hand the file over). The service adds `noWords`: the
  English pack the keys are checked against never loaded (offline before
  it ever did). Each reason is a sentence in all three packs, and each
  problem under it reads "Act 2, scene 1, row 4: …" in the editor's own
  Check words for its code. A refusal lists at most
  `BALANCE.playerStories.importProblemsShown` (20) problems, then says how
  many more.
- **Keeping it** compares the file's hash with the story of its id on this
  device. None: kept (written only if still none, so another tab's import
  is never overwritten). The same hash: said, nothing written (an export
  imported back). A different one, or a row this build cannot read: asked,
  **Keep both** (first, and focused: a copy under a new id) or **Replace
  mine**. A full store, a device with no storage and a race with another
  tab each have their own sentence.
- **Our removed lines** (§13.4): `inlineRemovedKeys` in `validate-pack.ts`
  turns a key the key-moves map removed with its last words into the
  pack's own text (the pack's language when the map kept it, otherwise
  English marked `lang: 'en'`), then the contract checks the result again.
  `readAndValidateScenePack` does it only when asked
  (`keepRemovedLines`): an import asks, and a party offer (PS-12) will not,
  because its hash must stay the one every client was offered. A removal
  with no last words stays `keyRemoved`.
- **The v1 fixture** (`libs/pmd-shared/pmd-contracts/test/fixtures/`)
  imports with today's game except for its one made-up title key, which is
  refused as `unknownName` and located. Against an English pack that has
  that key, it imports whole under the hash the file names, and exports
  again to the same hash.

## §8 Storage

Two places a pack could live:

- **A new RxDB collection in the save** (`pmdScenePacks` in
  `database.schema.ts`). It would come with the save's guarantees (Web
  Lock, `openSaveDatabase`) and the save's rules: a strategy per version
  in `saveCollections()`, `pnpm run generate:save-schema-fixture`, and a
  migration-round-trip check. To reach the cloud, it would also need a
  field in `PmdSaveBlob` (a contract change), room under
  `SAVE_LIMITS.maxBodyBytes` (3 MiB, shared with everything else in the
  save), and an answer for save slots and for the replay's park and
  restore, which imports the whole blob back.
- **A device-local IndexedDB database outside the save**
  (`pmd-player-stories`, with a `packs` store holding canonical JSON and an
  `images` store holding PNG blobs), beside the device keys' database. A
  pack's own `version` and `migrateScenePack` carry its format changes, so
  RxDB's schema migrations never see them.

A pack is something the player made, not game progress. Keeping it out of
the save also keeps it out of the replay's park and restore, the save
file, the 3 MiB body, slot switching and the foreign-save rules
(`sync/save-owner.ts`). Its loss is covered by Export, and later by
per-account storage (§10).

**Recommendation.** Use the store outside the save, device-local, not
scoped to a save slot, and not in the cloud save or the save file. Export
is the backup. The service is `PlayerStoryStore`, with a memory backend
for specs, as `DeviceKeyBackend` has.

### §8.1 The store as built (PS-7, 2026-12-13)

`features/player-stories/services/`: `player-stories-db.ts` (the database,
its two row backends and the unreadable report), `player-story.store.ts`
(`PlayerStoryStore`) and `player-image.store.ts` (`PlayerImageStore`).
`player-stories.testing.ts` holds the specs' fixtures. Where §6 and §8
left a shape open, the build chose:

- **One database, two stores, out-of-line keys.** `pmd-player-stories`
  version 1 holds `packs`, keyed by the pack's `id`, and `images`, keyed by
  the SHA-256 of the PNG bytes. Each has a `bytes` index, so a write totals
  its store with a key cursor and reads no pack or picture to do it. The
  database's version moves only when a store or an index is added. A pack's
  format moves with its own `version`.
- **A pack row** is `{ json, hash, bytes, savedAt }`: the canonical JSON,
  `scenePackHash`, its UTF-8 length and the time of the save. A pack the
  contract refuses (`checkScenePack`) is never written, so the store holds
  no draft that would read back unreadable.
- **A picture row** is `{ hash, bytes, png, width, height, savedAt }`. The
  bytes are an `ArrayBuffer`, not a `Blob`, because every IndexedDB clones a
  buffer the same way. `get` hands back an `image/png` Blob. The width and
  height come from the PNG's own IHDR, never from the caller, and a file
  that is not a PNG by its signature, or is over 640×360, is refused before
  anything is stored. The same picture is stored once (`alreadyStored`).
- **Two tabs.** `save` takes `expect`: the hash the editor read, or null for
  a new pack. The check and the write run in one transaction, and IndexedDB
  runs two `readwrite` transactions on one store one after the other. So
  the slower of two tabs saving one pack gets `conflict` with the winner's
  hash, and two tabs racing for the last room under a limit cannot both
  fit. `player-stories-db.spec.ts` races two connections over
  fake-indexeddb, and those tests fail against a check made in a
  transaction of its own.
- **Quota** is two things. The store's own limits are
  `BALANCE.playerStories`: 16 MiB of packs (64 at the contract's ceiling)
  and §6's 32 MiB of pictures. A save over one is `quota` with the bytes
  used. The browser refusing for space (`QuotaExceededError`) is
  `deviceFull`. Neither throws.
- **An unreadable row** is skipped, kept and reported. `list` and `get`
  check every row: its shape, its JSON, its hash against its bytes (or a
  PNG's header and hash against its key), then the contract's reader, which
  migrates an older pack and refuses a newer one. A skipped row comes back
  in `unreadable` with one of `shape`, `notJson`, `damaged`, `newer`,
  `invalid` or `notPng`. It goes to the crash reporter once a session as a
  warning (`player-stories/unreadable`) tagged with its store and reason,
  and never its key or text. It is never deleted for being unreadable,
  because a pack from a newer build reads again once this device runs that
  build. `delete` removes it by its key when the player asks.
- **No IndexedDB** (jsdom, or a browser that withholds it):
  `available` is false, lists are empty and a write answers `unavailable`.
  Specs give the stores `MemoryRowBackend`.
- **PS-11 added a third store**, `bindings`, for the importer's own
  pictures bound to a slot by the pack's id (§6.1). The database is at
  version 2, and an upgrade from version 1 adds the store and keeps every
  row (`player-stories-db.spec.ts`).

## §9 Co-op playback

**Today.** The shared-cutscene channel is retired: boss cutscenes play
locally on every client since #583, and `cutscene-barrier.ts` keeps only
the old builds' parsers. On a dungeon floor, the host orders a scene's
**phase** on the floor's ordered stream (`scene-sync.ts`: `intro`,
`battle`, `outro`, `done`, each with a `step` of closed batches). A
forward-only reducer (`advanceScene`) keeps it, and a wait always has a
notice and a bound (`sceneWaitNotice`). Choices go through `party-vote.ts`
(`pVote`: ballots, a host result, a stand-in after
`partyVoteHostGraceMs`). Every channel has a `parse*` validator in
`multiplayer/lib/parse.ts`, a row in `BALANCE.partyReceiveBudgets`, and
the 1 MiB inbound ceiling (`partyMaxInboundBytes`).

**The design.**

- **Who shows.** Any party member may offer a pack. The one who offers is
  its host for that sitting, whoever hosts the floor. Each guest gets
  "*Team name* wants to show you a story: *Title* (4 scenes). Watch / Not
  now".
  Watching is opt-in, because the pack holds another player's free text.
- **The pack goes once,** on a new channel `spPack`: `{ hash, pack }`, the
  pack's canonical JSON. `parseScenePackOffer` in `parse.ts` checks the
  length against `BALANCE.scenePackMaxBytes` (256 KiB, well inside the 1 MiB
  ceiling), runs the contract reader, recomputes `scenePackHash`, and drops
  a message whose hash differs. The game-side validator (§7) runs before
  anything plays. A guest who already holds that hash skips the transfer
  (`spHave`).
- **Each client plays it locally** with its own `ScenePackPlayer`, at its
  own reading pace.
- **The host orders the phases** on `spPhase`: `{ hash, scene, step }`,
  where `step` counts the blocks the host has closed. That is the shape of
  `FloorSceneState`, with `advanceScene`'s forward-only rule; the reducer is
  pure, and the sceneId becomes `pack:<hash>:<scene>`. A guest who reads
  faster waits at a choice or a `goto` until the host's stream reaches it,
  with `sceneWaitNotice`'s visible notice and bound. A guest who falls
  behind skips ahead on the next phase, as a floor's guest does.
- **Choices** are a party vote: voteId `pack:<hash>:<choice>:<n>` (with `n`
  the visit, so a looped choice is a new vote) and `tieBreak: 'seeded'`. A
  `local` choice is asked on each client alone, and its replies may hold
  lines and directions only. The validator refuses a `goto`, `end` or
  `set` under a local choice, so the party can never split across scenes.
- **Stages in a party** are the painted ones only (blank, backdrop,
  picture), drawn over wherever each player stands. A map stage would walk
  a player away from the others, which is why the ledger's staged replay
  already refuses company (`SceneStageBlock` `'company'`). The offer
  button says why a map-stage pack is solo.
- **Pictures** are not sent (§6). Guests see the placeholder.
- **Nothing is credited to anyone.** There is no beat, witnessed mark,
  choice, flag, mission, reward or unlock-ledger row, on the host or on a
  guest. The player has no write path (§2), and a party sitting adds none.
- **Free text in a party.** On receive, every guest passes the pack's
  inline text through `filterChatText`, as chat is filtered on receive. The
  guest's box has a Report action that files a player report. That needs a
  `story` reason in `PLAYER_REPORT_REASONS` (`player-report.ts`), with the
  pack's hash in the note.
- **Budgets.** `spPack` gets a tight row (an honest host sends one pack per
  sitting) and `spPhase` a modest one. An older build ignores both
  channels, and the host sees "not watching" after the offer's bound.

**Recommendation.** As above: send once with a hash, play locally, let the
host order phases with `scene-sync`'s reducer, vote on choices, use painted
stages only in a party, filter on receive, and credit nothing.

### §9.1 Co-op playback as built (PS-12, 2026-12-16)

The wire is `multiplayer/lib/story-share.ts`, its parsers are in
`multiplayer/lib/parse.ts`, and both ends of a sitting are
`player-stories/services/pack-session.service.ts` (`PackSessionService`).
`party-story-listener.ts` holds the party session's three slots from boot
(the game host starts it, as it starts the party invite) and fetches the
session's chunk on the first story message, so the boot closure gains only
the listener. Specs: `story-share.spec.ts` (the parsers and the reducer),
`party-pack.spec.ts` (the receive path), `scene-pack-player.spec.ts` (the
player's party hooks) and `pack-session.two-client.spec.ts` (two real
party sessions over a fake bus, the real vote and the real player). Where
this section left a choice open, the build chose:

- **Three channels, one stream.** `spPhase` is the host's whole ordered
  stream: `offer` (the title, filtered on receive, and the scene count, for
  the prompt), `start` (the host's premise answers and who watches), `phase`
  and `end`. `spHave` is a guest's answer to the host alone: `watch` (send
  the story), `have` (this device holds that hash: a story shown earlier in
  the session, or its own stored copy) or `decline`. `spPack` is
  `{ hash, pack }`, the pack's canonical JSON as text, to one guest.
- **The receive path.** `parseScenePackOffer` judges the text's length
  against `BALANCE.scenePackMaxBytes` (256 KiB, held equal to
  `SCENE_PACK_LIMITS.packBytes`) before parsing, runs `readScenePack`,
  refuses a pack file (a party carries the bare pack), and drops a pack
  whose hash is not the one it came under. Then `checkPartyPack` holds it
  to the game's validator, its `splitsParty` rule included, and passes
  every one of its own words through `filterChatText`. A story refused here
  is never half played: the guest is told, and the host hears `decline`.
- **Forward only, across a `goto`.** A phase is `{ hash, scene, step }`,
  where `step` is `PackRuntime.blocksPlayed` at the host. `advanceStoryPhase`
  keeps the later step and ignores a duplicate or a late older one.
  `advanceScene` is not reused: it starts over on a new scene id, and a
  story may jump back to an earlier scene, which is still the host moving
  on.
- **Where a guest waits.** At each scene's start and each choice, after the
  box before it closed (`PackPartyHooks.reach`), until the host's step has
  got there. Directions are not held. The wait shows the party's waiting
  notice (`PartySceneWaitService`, "Waiting for … to read on…"), which offers
  Stop watching past `partyWaitLeaveAfterMs`. A guest behind the host is
  never held.
- **Stop watching in the box** (2026-12-21). While a guest reads, every line
  of its box carries Stop watching, a button with the pad's START beside it
  (`PackPartyHooks.leave`, the box's `StorySceneSkip` slot, one object for
  the sitting so the box is reused between batches). Pressed, the box
  closes, the host hears `decline`, and the sitting ends there: no later
  line of that batch, no direction, and no wait for a party vote's verdict
  (`PackPartyHooks.left`). The host's box carries nothing. After the host's `end` (or its link going), a guest still
  reading plays on to the host's last step and stops there.
- **Premises** are the host's: it answers them in its box as when playing
  alone, and `start` carries the answers, which every guest plays with.
- **Votes.** The id is `sp:<the hash's first 16 hex digits>:<choice>:<visit>`
  (`storyVoteId`), because a `pVote` id is bounded at 128 characters and a
  choice id may take 64. Ties are broken on a seed from the hash. The
  voters are the host and the guests watching, as the latest `start` or
  `phase` names them. A vote that cannot be held (an older peer in the
  party, the party gone) is this client's own pick. A `local` choice is
  asked on each client alone.
- **Asking and answering.** The host's offer waits `partyOfferMs` (30 s)
  for answers, with the waiting notice naming who has not answered and a
  Start now button. Whoever has not answered by then is not watching, which
  is what an older build without the channels looks like. Nobody watching
  is the outcome `nobody`, and nothing plays. A guest who says Watch late
  is still let in, and starts from the start. A guest is never asked while
  busy (`injectActivityBusy`, a cutscene included) or in another sitting:
  the host hears `decline`.
- **The prompt** is a yes or no question (`DialogService.ask`): "*Team*
  wants to show you a story: *Title* (*n* scenes)", with a note that a
  player wrote it and nothing of it is kept, Watch and Not now, focus on Not
  now. It is withdrawn when its host ends the offer or leaves.
- **Show the party** is a button on each row of the ledger's Your stories
  tab while others are in the party (`PlayerStoryShelf.show`). A story that
  stands a scene on a map has it off, and the row says why in words
  (`PlayerStoryShelfEntry.solo`). The ledger opens again after, saying when
  nobody watched (`story.ledger.stories.result.nobody`).
- **Report** is offered in the guest's box when the sitting ends ("That was
  *Team*'s story", Done or Report this story), to a signed-in guest only.
  A guest who pressed Stop watching (in the box or on the notice) gets the
  same box at once, saying "You stopped watching *Team*'s story", so Report
  is one press past Stop watching at any line. Report is never a button of
  its own beside the reading (owner, 2026-12-21): the box stays one action,
  and nobody is asked to read on to report.
  It files a player report with the `story` reason, which pmd-contracts
  gained for this (`PLAYER_REPORT_REASONS`), and `story <hash>` in the note.
  A party member is named by their world id, as a world stranger is, so a
  host who is not in Zosma cannot be reported from here, and the box says
  so (`player-gone`). The player card does not offer `story`: its reports
  carry no hash.
- **Nothing is credited**, on the host or a guest: the sitting plays through
  `ScenePackPlayerService` as a solo one does, and the session adds no
  write path.

## §10 Sharing and submission (later, with its own owner approval)

This section is **not** part of the plan's first build (PS-0 to PS-13).
It is a sketch of what sharing would take, so that nothing in the earlier
steps closes it off. Building any of it needs the owner's separate approval.

- **Storage.** An api-time `pmd/stories` module that keeps a copy of a
  pack, re-validated server-side with the same contract reader (shape,
  limits, hash), as `home.ts` gives api-time `PmdHomeSchema` and
  `HOME_LIMITS` for the home snapshot it stores and serves whole. It stores
  no pictures, ever: slots only.
- **Moderation queue.** The suggestion queue is the model
  (`story-suggestions.ts`, api-time's `StorySuggestionsService`):
  `pending` → `approved` / `rejected`, an admin list oldest first, a reason
  on rejection, and pseudonyms the only names on any public surface.
- **Reporting.** `player-report.ts`'s flow, with the pack's hash: a record
  for a person to read, never an automatic sanction.
- **Rate limits.** A per-account bucket like `story-suggest` (100 an
  hour) and `home-write` (30 an hour), a cap on published packs per
  account, and the same 256 KiB body ceiling.
- **The free-text problem.** Inline text can carry harassment, personal
  details, links spelled out, or a slur the word filter does not know.
  `filterChatText` is a word-level list made for a chat line, not a
  story. The options, from safest:
  1. **Shared packs hold keys only**: our lines, their staging. It is safe,
     and much of the creativity is lost.
  2. **Friends only**: a share code between mutual friends (the home's
     `friends` visibility), filtered on display, with Report. No public
     listing.
  3. **Public listing after human review of every pack**: the suggestion
     queue's model, where a person reads all the text before anyone else
     can.

  The recommendation is 2 first, and 3 only with a person reviewing every
  listed pack. Never a public listing without review.

## §11 Phases

One row per build ticket, in dependency order. The contract comes first,
because the game, the party parser and any future server all read it.
**Filed on 2026-12-13** at the owner's 2026-12-12 instruction, as children
of #6274. Each ticket carries its id (PS-0 to PS-14) in its title, so the
board and this table name the same work. PS-14 is filed so the plan is
whole, and is not started until the owner approves §10.

| Id | Scope | Files it would touch | Depends on | Acceptance checks |
|---|---|---|---|---|
| **PS-0** | The scene-pack contract: schema, limits, `readScenePack`, `migrateScenePack` (v1, no steps yet), `scenePackHash` | `libs/pmd-shared/pmd-contracts/src/scene-pack.ts`, its export in `index.ts`, `pmd-contracts/test/scene-pack.spec.ts` | none | Strict-schema specs: unknown field, prototype key, each limit, newer version, bidi overrides, placeholders other than the three; a v1 fixture committed |
| **PS-1** | The feature folder and its seams: `FEATURE_ORDER` entry, `PLAYER_STORY_SHELF` token, `SCENE_EDITOR_DIALOG` key, providers | `eslint-rules/feature-order.mjs`, `features/story/services/scene-ledger.service.ts`, `core/dialogs/scene-editor.dialog.ts`, `app.config.ts` | PS-0 | `feature-order.test.mjs` and `app-seams.spec.ts` green; a whole-app `pnpm run lint` (a new `FEATURE_ORDER` entry is lint config) |
| **PS-2** | The Keeper converter and **the proof** | `features/player-stories/lib/keeper-to-pack.ts`, `keeper-to-pack.spec.ts` | PS-0, PS-1 | Every `ACT*_KEEPER_SCENES` entry (156 on 2026-12-13) convert, pass the schema, and match `keeperSceneKeys` exactly; the report lists only the §1.6 drops |
| **PS-3** | The catalog converter (line level) | `features/player-stories/lib/catalog-to-pack.ts` and spec | PS-0, PS-1 | Every built catalog scene converts; its keys equal the ledger conversion's (`sceneLedgerScripts`); stage is blank |
| **PS-4** | The game-side validator: registries, references, keys | `features/player-stories/lib/validate-pack.ts` and spec | PS-0 | Hostile fixtures refused with a located reason each; every template valid |
| **PS-5** | The pure stepper and the player on painted stages | `features/player-stories/lib/pack-runtime.ts`, `scenes/scene-pack-player.ts`, moves out of `dungeon/scenes/` into `shared/lib/cutscene-stage/` as needed | PS-2, PS-4 | Stepper specs (`goto` loops end at the play cap, premises, flags); `pack-player.no-save-writes.spec.ts` plays every template with a save that throws on write; Keeper and boss-floor specs and the replay golden unchanged |
| **PS-6** | Map stages and their anchors (solo) | `scenes/scene-pack-player.ts`, `town/services/story-stage/` (park and restore reused), `map-preview-registry.ts` (anchor publishing) | PS-5 | Every anchor every preview map publishes is standable (`station-reach.ts`); a map-stage play leaves the real save byte-identical |
| **PS-7** | The store: packs and pictures in `pmd-player-stories` | `features/player-stories/services/player-story.store.ts`, `player-image.store.ts`, memory backends | PS-0 | Round trip, quota, two tabs writing at once, an unreadable record skipped and reported |
| **PS-8** | The editor: outline, entry, preview, pickers, undo, Check, band sheet, the ledger's second tab | `features/player-stories/ui/dialog/scene-editor-dialog/`, `features/story/ui/dialog/scene-ledger-dialog/`, `public/i18n/{en,es,ja}.json` | PS-4, PS-5, PS-7 | `test:dir` plus the folder's AOT run; `activation-keys.spec.ts` covers the editor; lint with no new `lib-allowlist` or `english-literals` counts; one e2e journey (build a two-line scene, play it) |
| **PS-9** | Templates and the shelf, spoiler-gated by seen beats | `features/player-stories/lib/templates.ts` and spec | PS-2, PS-3, PS-8 | The eleven rows of §5 valid and playable; a template from an unseen beat not offered; no template holds `text` |
| **PS-10** | Export and import files | `features/player-stories/lib/pack-file.ts`, editor actions | PS-4, PS-7 | Export then import is identical (hash); every refusal named; the v1 fixture imports |
| **PS-11** | Local pictures: import, re-encode, slots, placeholders | `player-image.store.ts`, `lib/picture-import.ts`, editor Pictures tab | PS-7, PS-8 | SVG, oversized, wrong-magic and polyglot files refused; EXIF absent after re-encode; a pack without its pictures plays with placeholders |
| **PS-12** | Co-op playback: `spPack`, `spHave`, `spPhase`, votes, consent, receive filter, Report | `multiplayer/lib/parse.ts`, `balance.config.ts`, `features/player-stories/services/pack-session.service.ts`, `player-report.ts` (`story` reason) | PS-5, PS-10 | Parser specs (oversize, hash mismatch, a local choice with `goto` refused); a two-client spec in which the phases stay forward-only and a vote resolves; `party-receive-budget.spec.ts` green |
| **PS-13** | **Story changes and open suggestions** (§13): suggestion anchors, `outdated`, key moves, "my suggestions" | `pmd-contracts/src/story-suggestions.ts`, api-time's suggestion entity, service and migration, `i18n/key-moves.json` with its spec, the scene ledger's lines dialog (`features/story/ui/dialog/scene-lines-dialog/`) | none (independent of PS-0 to PS-12) | Migration up and down on a copy; a sweep marks an edited, removed and moved line `outdated` with both texts; nothing is applied automatically; the lines dialog's "My suggestions" shows outdated rows; the pack importer applies a rename (with PS-10) |
| **PS-14** | Sharing (§10), **only with its own owner approval** | api-time `pmd/stories` module, contracts routes | PS-0 to PS-12, and the owner's decision | Written when approved |

PS-13 is listed last because it is independent, but it is the one row
that touches a live server and players' existing data. It can ship before
anything else, and the owner's story pass makes it the most urgent (§13).

## §12 Questions for the owner

Each question has options and this job's recommendation. **All nine were
answered on 2026-12-12: the owner approved every recommendation** (see
"Owner decision" at the top).

1. **Local pictures, co-op and export.** (a) Pictures stay on the device
   and only slots travel, so guests and importers see placeholders they can
   fill (§6). (b) An export may bundle pictures in a zip for the player's
   own backup, never to a party. (c) Pictures travel to a party too.
   **Recommend (a)**, with (b) possible later as a backup-only file. (c)
   sends arbitrary images to other players with no review. **Answered:
   (a), as recommended.**
2. **Do bespoke scenes count as valid only at the line level?** (a) Yes:
   Keeper scenes convert in full, and the bespoke code scenes give
   their lines, choices and branches on a blank stage (§1.6). (b) Port the
   bespoke scenes' staging to data first, a large job across the story
   files. **Recommend (a).** Porting staging is a separate decision about
   our own scenes, not about this feature. **Answered: (a).**
3. **Free text in shared packs** (applies when §10 is built). (a) Keys
   only. (b) Free text, friends only, filtered and reportable. (c) Free text
   in a public list, after a person reviews each pack. **Recommend (b)
   first, (c) only with review**, never public without it. **Answered: as
   recommended.**
4. **May a player's story read the real save?** (a) No: conditions are the
   pack's, and our save conditions become premises the player picks (§1.5).
   (b) A small allow-list (dungeons cleared, beats seen), read once, never
   written. **Recommend (a)** for v1. (b) can come later without breaking
   a v1 pack. **Answered: (a).**
5. **Where packs are stored.** (a) Device-local IndexedDB outside the save,
   backed up by Export (§8). (b) A new RxDB collection in the save, synced
   with the cloud save. **Recommend (a).** (b) puts a creative file inside
   the 3 MiB save and its migrations, slots and park and restore.
   **Answered: (a).**
6. **Where the feature sits.** (a) A new `features/player-stories/` after
   `town` in `FEATURE_ORDER`. (b) The editor in `town`. **Recommend (a)**
   (§3). **Answered: (a).**
7. **Our story edits against open suggestions** (§13). (a) Anchor each
   suggestion to a hash and the commit it was made against, mark it
   `outdated` with old and new text when its line changes, never
   apply it automatically, keep it for credit, show it to its author, and
   record key moves in a map. (b) Leave it as it is today: the approval
   fails with `key_moved` and a moderator rejects by hand. **Recommend
   (a)**, as PS-13, and land it before the owner's story pass. **Answered:
   (a), as recommended.**
8. **Co-op consent.** (a) Each guest opts in to watch (§9). (b) A party
   member's story plays for everyone. **Recommend (a).** It is another
   player's free text. **Answered: (a).**
9. **Where the editor opens.** (a) A second tab in the Team Log's scene
   ledger, "Your stories" (the brief's "in the scene ledger"). (b) Its own
   station in town. **Recommend (a)**, with (b) possible later as
   flavor. **Answered: (a).**

## §13 Story changes vs open suggestions

### §13.1 What a suggestion is anchored to today

From `story-suggestions.ts` (contracts) and api-time's
`StorySuggestionsService` and `PmdStorySuggestion` entity (read on
`origin/main`):

- A suggestion is **`key` + `locale` + `current`**. `current` is the exact
  string the story-script page showed (null for a missing translation),
  and the page is built from the packs at build time
  (`scripts/site-pages/pages/story-script/page.ts`).
- **No version or hash is stored.** `current` is the whole text, so it
  works as an implicit anchor. The submit check reads the line from `main`
  through `PmdI18nService.line(key)`, which also returns the `mainSha`, but
  the row keeps neither the sha nor a hash. It does not record the English a
  translation was written against either, although
  `i18n/translation-state.json` knows that per key and locale
  (`sourceHash`, `translation-state.ts`).
- **On submit**, a key en lacks is 404 `story_line_not_found`, and a
  `current` that differs from `main` is 409 `story_line_changed`.
- **On approve**, the changeset uses each suggestion's `current` as the
  edit's `expected`. A line that has changed since makes the **whole
  batch** fail with 409 `key_moved`, and every suggestion in it stays
  `pending`.
- **The statuses are `pending`, `approved` and `rejected`.** Nothing else.
- **The suggester sees nothing after "Sent".** The player routes are one
  POST (`pmdSubmitStorySuggestion`). There is no "my suggestions" read, and
  the static page shows no suggestion state.

So today a suggestion against a line we have since rewritten sits pending
forever. It blocks any batch it is in, and it goes away only if a moderator
rejects it by hand, which tells the author nothing.

### §13.2 What should happen, by state and change

A suggestion gets a new status, **`outdated`**, with a reason and the
line's new text beside the old, so a reader sees the diff.

| Change to the line | `pending` | `approved` | `rejected` |
|---|---|---|---|
| **Text edited** (same key) | → `outdated`, reason `edited`, keeping `current` (old) and `currentNow` (new) | Stays `approved` (it is credit and history). Marked "since rewritten" for display | Unchanged |
| **Re-keyed** (in the moves map as a rename) | → `outdated`, reason `moved`, with the new key proposed as `retargetKey` | Stays; shows the new key | Unchanged |
| **Split or merged** | → `outdated`, reason `split` / `merged`, listing the new keys | Stays | Unchanged |
| **Moved to another scene** with the same key | Nothing: a suggestion is about the words, not the scene | Nothing | Nothing |
| **Removed** | → `outdated`, reason `removed`, keeping the last text | Stays, "line since removed" | Unchanged |
| **One language's translation removed or regenerated** (es or ja) | That locale's pending rows → `outdated`, reason `retranslated` | Stays | Unchanged |
| **English edited**, with a pending es or ja suggestion | → `outdated`, reason `source-changed`: it translated words that now say something else | Stays | Unchanged |

Rules that hold throughout:

- **Never apply automatically.** An outdated suggestion is never put on
  the new text by a machine, even when the change was a typo fix. A person
  decides.
- **Keep it readable.** Outdated rows stay forever, with the author's
  pseudonym, the text they wrote and both versions of the line, for credit
  and history. Only the account's deletion removes them, as today.
- **Moderator bulk actions**, in client-time's admin queue: filter by
  `outdated` and reason under a key prefix. Then:
  - "Close all" moves them to `rejected` with the review note
    `line changed`;
  - "Re-target" applies to a `moved` row only: it reopens the row as
    `pending` against the new key and the new text, keeping the author's
    words, marked `retargeted` so the reviewer reads it again;
  - "Reopen against the new text" puts an `edited` row back to `pending`
    with `current` set to today's text, marked as rebased.
- **Approval stops refusing whole batches over one line.** The queue
  lists outdated rows apart, and an approve that names one is refused with
  that row's id alone.

### §13.3 How "outdated" gets set

api-time already reads pmd-online's `main` through `PmdI18nService` (the
translation editor's cached read). A sweep compares each `pending` row
with `main`:

- the key is gone: look it up in the key-moves map (§13.4) for `moved`,
  `split`, `merged` or `removed`;
- the locale's text differs from `current`: `edited` for en, and
  `retranslated` for es and ja;
- for es and ja, the English hash differs from the stored `englishHash`:
  `source-changed`.

The sweep runs when `main`'s sha changes, or once an hour, whichever comes
first. A row's anchor is therefore:

- `mainSha`: the commit the line was read at;
- `currentHash`: translation-state's `sourceHash` of `current`;
- `englishHash`: the English line's `sourceHash`, for an es or ja row.

All three are stored at submit. For existing rows they are backfilled:
`currentHash` from `current`, and `englishHash` and `mainSha` null
("unknown"). The sweep treats an unknown `englishHash` as unchanged.

### §13.4 A key-moves map

When we rename, split, merge or remove keys, a committed file says so:
`i18n/key-moves.json`, beside `translation-state.json` and, like it,
outside `public/`. Each row is `{ from, to: string[], kind: 'rename' |
'split' | 'merge' | 'remove', date, lastText?: { en, es?, ja? } }`. A spec
holds it true: every `from` is absent from en.json, every `to` is present,
nothing is renamed in a loop, and every `remove` carries `lastText`.
Two readers use it:

- **api-time's sweep** (§13.3), to set `moved`, `split`, `merged` or
  `removed`, and to propose `retargetKey`;
- **the scene-pack importer** (§7). A `rename` rewrites the pack's key
  silently. A `split` or `merge` becomes a Check finding ("This line was
  split into two. Pick one, or keep the old words as your own."). A
  `remove` turns the line into inline text from `lastText` in the pack's
  language, flagged in Check. A player's pack therefore never shows a raw
  key because we tidied our own.

A rename tool (`pnpm run i18n:move <from> <to>`) moves the key in all three
packs and in `translation-state.json` and writes the map row in one step,
so the map cannot be forgotten.

### §13.5 What the suggester and the page see

A line is suggested in the game, from the scene ledger's Lines on a scene
the save has seen (`scene-lines-dialog.component.ts`, #6273 part 2). The
wiki's Story script pages took suggestions until #6273 part 3 and are the
read-only script now, with the voices and the stale-translation flags and a
pointer to the ledger, so the author view lives in the lines dialog.

- **"My suggestions"**: a new author-only read,
  `GET /pmd/story/suggestions/mine`, with the existing
  `StorySuggestionSchema` plus `outdatedReason`, `currentNow` and
  `retargetKey`. The scene ledger's lines dialog shows it in a panel. An
  outdated row reads "This line changed after you suggested it", with the
  old and new lines side by side and two actions: "Suggest again for the
  new wording" (a fresh submit) and "Withdraw". Nothing the author wrote
  silently disappears.
- **On each line** of the lines dialog, a mark reads "You have a
  suggestion waiting" or "Your suggestion is outdated", from that same
  read. Other players' suggestions are never shown: the queue is for the
  owner, not a public thread.
- **A line we changed recently** is marked on the Story script page from
  the git history at build time ("Changed on 2026-12-20"), so a
  proofreader knows the newest text is the one to read.

### §13.6 Contract and migration

Yes, it needs both, as PS-13 in §11:

- **contracts**: `STORY_SUGGESTION_STATUSES` gains `outdated`, and a new
  `STORY_SUGGESTION_OUTDATED_REASONS` lists `edited`, `moved`, `split`,
  `merged`, `removed`, `retranslated` and `source-changed`. The author
  shape gains the fields in §13.5, the mine route is added, and the
  admin's list, bulk close and re-target routes are added in
  `@singularity/contracts`.
- **api-time**: the entity gains `mainSha`, `currentHash`, `englishHash`,
  `outdatedReason`, `outdatedAt`, `currentNow` and `retargetKey`. A
  MikroORM migration widens the status enum and backfills `currentHash`;
  it is reversible while no row is `outdated`. Then come the sweep, the
  bulk actions and the mine read.
- **pmd-online**: `i18n/key-moves.json`, its spec, the `i18n:move` tool,
  and the lines dialog's panel and marks (§13.5).

Order: the contract widens first; api-time deploys accepting the old and
new shapes; then the game's lines dialog. That is the house order for a widening.

**Recommendation.** Build PS-13 before the owner's story pass, so the
first rewrite of a line already marks the suggestions it leaves behind.

## Open items

- none (the build work is the PS-0 to PS-14 tickets filed 2026-12-13 under #6274, named by id in §11)
- none (the design-approval gate stays on #6275 for the owner; PS-14 is not started until the owner approves §10's sharing)
- none (built 2026-12-21: Stop watching on every line of a guest's box, and Report in the box it closes into, §9.1)
- none (not filed by PS-12's job, which proposes it as a ticket: api-time accepting the `story` report reason, its pmd-shared pin moved, and the admin inspector naming it, §9.1)
