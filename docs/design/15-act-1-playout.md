# 15 — Act 1 Playout: "Wake Up" (dungeons 1–10)

<!-- doc-followups-baseline: 2 -->

_Provenance: **written by the owner** (2026-07-11, `9c757a0`). Automated jobs have since edited it in place as each part shipped._

**Status (2026-11-03): current.** This is the as-built spec of the shipped Act
1. The scene index was checked against the code on 2026-11-03 and its stale
rows corrected (A1-6a is live; A1-7b and A1-10 are covered by e2e; A1-8's
gate). §3, which plans Act 2 on the eight-act spine, is superseded by
[doc 68](68-four-act-spine.md) (four-act spine; Act 2 approved 2026-11-03). Code drift that is
not a doc fix (the stale "Retain the template" comment on the Mt. Blaze row,
the unit spec that never passes story state) is listed in doc 61 §5.

_Status: first pass, 2026-07-11. This is the act-by-act playout pass agreed in
doc 13 — Act 1 first, because this doc doubles as the **Sprint A implementation
spec** (doc 14 §7). For every scene: trigger and gates, who is on stage, the
beat-by-beat director/stage calls, music in/out, i18n namespace, and the exact
state reads/writes. Docs 13/14 stay the "what/why"; this doc is the "exactly
how."_

_**Since 2026-09-20 the scenes below are also declared as data.** Every beat id
in this document appears in `ACT1_CAMPAIGN` (`features/story/lib/campaigns/`), and
the director in [doc 35](35-story-campaigns-and-push.md) decides **when** each
one is handed to a scene. Nothing here changed: the triggers, gates, staging,
music and state writes are as specified below, and the six beats that used to
wait at a station or a board now also come to the player if they do not go
looking. Doc 35 §4 is the table of exactly which, and by how much._

## §0 Conventions used below

- **Cast** always means `StoryStateService.cast()` — `{ hero, partner }`
  resolved from the profile's `heroRosterId`/`partnerRosterId` (doc 13 §13,
  doc 14 §2 P0.3). Scenes never read the current leader for story purposes.
- **State**: each scene lists `reads:` (gates) and `writes:`. Writes go
  through `StoryStateService` as structured beats (`spine.act1.<scene>`),
  mirrored to a flat `storyFlags` boolean of the same kebab name for legacy
  gates (`act1-awakening`). Choices write `{ arcId, choiceId: optionKey }`.
- **Keys**: every line is `story.act1.<scene>.<beat>.<n>` (doc 13 §14). Line
  counts below are budgets, not scripts — prose gets written into `en.json`
  at implementation time, in the Bidoof register (doc 13 §12).
- **Music**: `game/track` picks are from the verified R2 manifest (doc 14 §6).
  Registry slugs get confirmed when each track is added to `STORY_BGM` in
  `music-registry.ts`.
- **Primitives** are the shipped ones only: `director.wait / flashWhite /
  fadeToWhite / fadeFromWhite / stripeWipe / shake / panTo / exclaim / emote`,
  `stage.spawn / walkTo / walkPath / face / faceToward / setAlpha`, `say()`,
  waypoints. Anything a beat needs beyond these is flagged as a **dep**.
- **Cast-swap garnish** (doc 13 §13 rule 5): each E/S scene's entry hook
  checks `liveLeaderId !== cast.hero.rosterId`; if true and the once-per-act
  latch (`act1-castswap-said`) is unset, prepend `story.common.castswap.1`
  spoken by the Partner. Implemented once in the scene-entry helper, listed
  in no individual scene below.

### Act 1 scene index

_Status column updated 2026-07-12 (Sprint A implementation pass)._

The six boss-floor scenes below (A1-2, A1-6a, A1-7, A1-7b, A1-9, A1-10) are rows of the
boss-encounter table, `BOSS_ENCOUNTERS` in
`features/dungeon/config/boss-encounters.config.ts` (doc 03 §1): each dungeon
has a `first` and a `revisit` scene. Every guardian's revisit is the shared
template; Bidoof's first IS the template (owner, 2026-10-13); every Act 1
guardian without a scene of its own yet is listed with the template as its
first, so a new first-visit scene is a one-row change.

| # | Scene id | Where | Tier | Status |
|---|---|---|---|---|
| A1-1 | `awakening` | the beach (`BeachIntroScene`), between the quiz and the first square entry | S | ✅ rebuilt 2026-10-13 as the beach cold open (`features/story/scenes/beach-intro/`); on the Explorers beach painting since 2026-11-18 |
| A1-2 | `bidoof-gauntlet` | dungeon 1 boss floor | S | ✅ keyed + `bidoof-savings` choice (first battle only; revisits get the plain template) |
| A1-3 | `alakazam-intro` | hub, after dungeon 1 | E | ✅ keyed + rewritten (grounded lines, townsfolk react — 2026-07-12 feedback) |
| A1-4 | `guild-induction` | hub guild station, after A1-3 | E | ✅ built (interior = Explorers' guild hall painting `eos-g01p03a-png-878`, 2026-11-18; a town tour into the walkable hall since R84) |
| A1-5 | `first-graypatch` | dungeon 3, floor 3 (injected room) | E | ✅ built (`graypatch-room.ts`: room-transition state machine over the generated layout — music cut + desat overlay in-room, 2s silence hole + one Partner line on exit; unit-tested) |
| A1-6 | `vignette-bell` | evening hill, after dungeon 4 | E | ✅ built (bell prop = glyph placeholder; 'hill' Tiled anchor overridable) |
| A1-6a | `moltres-quarrel` | dungeon 4 boss floor, first visit only | E | ✅ live (corrected 2026-11-03): `moltres-encounter.ts`, wired through the row's `firstWithStory`; `boss-floor.ts` passes `storyState`, so a solo first visit plays it, and e2e `boss-arena-ambience.spec.ts` sides with Moltres and reaches the fight. The "Retain the template" comment on the row in `boss-encounters.config.ts` is stale, and `boss-encounters.config.spec.ts` never passes story state (doc 61 §5 item 2). A party whose peers cannot vote gets the template. Zapdos cameo; `side` vote (`moltres` / `zapdos`, seeded tie), writes `mt-blaze-quarrel` before fighting; both sides fight, outro line differs. Revisits retain the template. |
| A1-7 | `mewtwo` | dungeon 5 boss floor | H | ✅ built (`mewtwo-cutscene.ts`: full Testing-mood replacement — no longer splices into the guardian comedy template). First visit only; revisits play the template |
| A1-7b | `mew` | dungeon 6, Buried Relic boss floor | S | `mew-encounter.ts`: first-visit quiz-or-fight party vote; three distinct seeded questions, ties fail, one Reviver Seed for a perfect quiz. Revisits use the guardian template. Runtime run seed and prompt reporting wired. e2e `boss-encounters.spec.ts` ("three correct answers clear without spawning Mew") covers the quiz path. The fight path ends in the template outro and chest |
| A1-8 | `wrongness-canceled-escort` | bulletin board, after the bell vignette (the campaign's gate) and dungeon 6 unlocked (the board's own check) | A | ✅ built (pinned paper note on the daily board: request → next open cancellation (writes `spine.act1.wrongness-1`) → gone; e2e-verified) |
| A1-9 | `lugia` | dungeon 10 boss floor | S | ✅ built (`lugia-cutscene.ts`; whole-arena tint fallback for the graypatch). First visit only; revisits play the template |
| A1-10 | `articuno` | dungeon 2, Frosty Forest boss floor | H | Calm guide (`articuno-encounter.ts`): first visit passes without a fight or gift; names this player's unfinished Thunder/Blaze routes, then leads the party out. Revisits and raids play the template. Personal progress and step reporting wired. e2e `boss-encounters.spec.ts` ("Articuno leads the party out and clears Frosty Forest without a fight") covers it |

Coded Q arcs (Whismur 1–2, Magnemite outlaw + Torchic escort 3–4, roaming
beasts 7–9) run unchanged on the quest runtime; their only Sprint A work is
opportunistic key migration when touched. They are the connective tissue the
cadence rule counts between the scenes above.

---

## A1-1 `awakening` — the cold open on the beach (S)

_Rewritten 2026-10-13 (owner brief) to describe what is built. It replaced the
square's night cold open — the Partner's one question, "Hey. Is your name
Anthony?", and the walk-off — now retired from first entry. The gag lives
with the square’s Snubbull neighbor (`anthony-hater`), under
`story.square.townsfolk.anthony-hater.*`; old saved answers remain readable._

The game's first story scene: black, sounds, a beach at dusk, and the Partner
finding a hero who remembers nothing. It is its own scene,
`BeachIntroScene` (`features/story/scenes/beach-intro/`), a one-screen stage with no
walker, no HUD and no presence (`world: false`).

- **Where and when.** `beachOwed()` (`beach-intro/intro-owed.ts`) is the one
  question, and it has two answers. `'awakening'`: `!spine.act1.awakening`
  AND a cast exists (quiz done, a Partner to find the hero). `'plea'`: the
  awakening is spent, `spine.act1.tutorial` is not, `tutorial-child-found`
  is not set, and a cast exists. Four doors ask it — the quiz's first-run
  exit, the main menu's Play, the square on entry, and a tutorial run that
  came home without the child — and send the player to the beach instead of
  the square. A save that closed the tab mid-scene goes back to the beach;
  one that closed it on the plea comes back to the plea alone. A save from
  the old order (until 2026-10-17), which woke on the beach and met the plea
  in the square without answering it, is sent back to the beach for it from
  Play or from the square (the square lets two entries stay: the walk in
  from a plea that could not be asked, and a party, which the parent asks
  to come back alone). So is a save that answered "A little later" while
  that option existed (2026-10-17 to 2026-10-18): the answer was never
  persisted, only the square entry it walked into, so its next Play or
  square entry asks the plea again. Story quests (the Whismur arc's first
  is a Tiny Woods rescue) are not offered at the gate or the board until
  `spine.act1.tutorial` is recorded (`availableStoryQuests`' `tutorialSettled`).
  Records that predate the tutorial carry `spine.act1.tutorial` from the
  story-record migration, so returning players are never sent.
- **The order (owner, 2026-10-17).** beach → cold open → plea → run-off →
  tutorial B1F → … → child found (`tutorial-child-found`, the memory room's
  save) → the square, which settles the rescue (thanks, reward, plot) and
  hands over to the normal arrival routing: home. A new player does not see
  the square before the child is found.
- **The beat.** `act1.awakening` in `ACT1_CAMPAIGN`, kept rather than
  renamed so every save that saw the old scene keeps it spent and never sees
  the beach (`story-director.service.spec.ts` pins exactly that save shape).
  Its home is `{ kind: 'district', id: BeachIntroScene }` and `pushAt: []`:
  the scene raises `hub-enter` with `where: BeachIntroScene`, plays the beat
  it is handed, and records it through `StoryDirectorService.played` at the
  seam, before the plea. A scene that throws still records it and leaves
  for the square, so a broken beach cannot loop. A visit that owes only the
  plea raises no moment: the rescue's home is the square.
  reads: `!spine.act1.awakening`, the cast. writes: `spine.act1.awakening`
  (and its flat mirror `act1-awakening`). No choice.
- **Cast.** The recorded pair (`cast().original`): the hero as the quiz's
  starter, the Partner from the pick. Nobody else. Nothing in the party or
  the roster is touched.
- **The set.** `BEACH_STAGE` (`beach-stage.ts`): 640×360 world px at zoom 3,
  which is the whole 1920×1080 canvas, so the camera never moves. The art is
  the Explorers beach (`eos-d01p11a-png-878` in the zone registry, the DAY
  painting: sea across the top, sand in the middle, rocks and palms around),
  a 640×360 window cut out of the 792×384 painting at native pixels
  (`BEACH_STAGE.backdrop.crop`); a painting that fails to load leaves a plain
  dark fill. The dusk is the town-lighting grade (`DistrictLighting` on a
  clock pinned to `BALANCE.beachIntro.duskHour`, 18:00 New York), the same
  keyframes the square uses, and "always daytime" is respected; the evening
  variant (`d01p11b`) is not used, since under that grade it would be dusk
  twice. The sea's glints breathe through `mountPaintedWater` (the square
  river's shimmer), its water window derived from the painted pixels like
  every painted map's. Every anchor was read off the painting, and
  `beach-stage.spec.ts` holds each one, and every walk between them, to the
  sand of the committed PNG.
- **Music.** Silence for the cold open; `explorers_of_sky / On the Beach at
  Dusk` (2s fade) as the beach comes up. The square's own theme takes over on
  arrival there.

Beat-by-beat (`playBeachIntro`, `beach-intro-cutscene.ts`):

1. **Cold open (black).** Five narrator lines, no portrait, second person,
   each after its sound (`COLD_OPEN`): surf, wind, a cry a long way off (the
   lost child the tutorial rescue goes looking for, heard first), two clock
   ticks, and a memory that is not there — `story.act1.intro.coldopen.1–5`.
   The sounds are one-shots from `sound/battle/` picked by name; the asset
   set has no surf, wind or heartbeat loop (operator ask in the 2026-10-13
   handoff). Held as one passage, so the box stays up between them.
2. **The beach at dusk.** The hero is spawned lying down (`setAsleep`, the
   Sleep pose and its fallbacks), the cover lifts over 1.8s, and the sea and
   the sleeper hold for a beat.
3. **The Partner finds them.** Ambles in along the sand, stops ("!"),
   hurries over. `find.1–2` ("There's a {{player}} on my beach." / "You
   breathing? You'd better be."), the hero's "!" as they wake, `wake.1–2`.
4. **The sea.** The box goes away; the hero turns their back on the Partner
   to look at the water. `awe.1–4`.
5. **Names.** `who.1` (the question), the hero's "?", `who.2–6` (nothing
   there — "The sea must've rinsed your head out."), `names.1–6`: the Partner
   gives their name and hands the hero one, the species they are looking at
   ("you look like a {{player}}, so that's you now").
6. **The seam: the plea** (`playBeachPlea`, `beach-plea-cutscene.ts`).
   `act1.awakening` is recorded here. Smeargle runs down the beach from town
   (`BEACH_STAGE.exit` → `parentStop`), the pair turn to meet them, and the
   square's old plea plays unchanged: `story.act1.tutorial.plea.*`, parent
   arrival, search, worry and request, the Partner's ready and reassure, then
   the choice. A visit that owes only the plea (`stageBeachPair`) opens on
   the pair already standing, under the same theater deadline.
   **The plea has no way out (owner, 2026-10-18).** The choice is "Let's go"
   / "I'd rather not", and a "no" is never an answer: the Partner guilts the
   player (`plea.refusal.partner.1`–`3`, escalating, then the third
   repeats), the parent asks again (`plea.refusal.parent`), and the choice
   comes back until it is "Let's go" (`beachPleaRefusal`). The options
   menu's tutorial skip is the only other way off the beach.
7. **Off the beach** (`leaveBeach`). "Let's go": Smeargle leads and the
   three run off the west edge together at the dungeon's run speed, the
   beach fades to black, and the scene cuts straight to the tutorial's B1F
   (`startTutorialRun`, then `DungeonScene`). A plea that could not be
   asked or answered (the scene threw, or the story box closed with no pick)
   keeps the old ending — `leave.1`, the pair walk off toward town fading
   as they go, Smeargle waits on the beach — and the player arrives in the
   square on its default spawn with `pleaUnanswered`, the one entry that
   does not send them straight back, so a broken beach cannot loop. The
   next square entry, or the next Play, goes back to the beach for the plea.

Afterwards: the team-name prompt (`maybeAskTeamName`) is asked on the first
square entry with no beat of its own. For a new player that is the first
quiet visit after the rescue is settled (or the walk in from a plea that
could not be asked).

Failure posture: the staging up to the Partner's "!" runs under
`BALANCE.beachIntro.theaterDeadlineMs` (40s); every staging beat after it is
`bounded()`. A sprite that will not load or a wedged render loop drops the
scene to its dialog-only form — the cover comes off, the whole conversation
plays as one batch, then the plea and its choice as dialog, and the beach
fades out — and the story never soft-locks on theater. Smeargle's spawn and
run are `bounded()` too; a Smeargle that will not load leaves the keyed plea.

Optional tutorial skip (local integration, #2004): the owning intro or solo
tutorial exposes Skip tutorial in its menu and at the lower right; an active
story exposes the same action inside its focus trap. The warning defaults to
Keep playing. Confirming waives the tutorial quest reward (300 Poké, 20 RP,
wood 6, twigs 4 and plant fiber 8), while keeping ordinary dungeon items,
money and earned roster progression. Cancellation leaves that story/run in
place. A party, completed rescue or paid reward cannot be skipped this way.

Before retiring the captured scene, recovery records a local UUID manifest.
Per-document receipts retain owed goods across interruption; Play and district
entry recover it before admitting a walker. This local pending intent is not a
cross-device recovery promise. A validated save replacement supersedes the old
local intent. The skip grants the actual Partner plot without marking the child
found or awarding quest materials, then plays the genuine unpaid home welcome.
Historical home.arrival remains intact; a pending skip welcome is consumed only
after successful owned presentation. Browser acceptance of this integration is
still pending; focused core/startup checks alone do not prove the whole flow.

Line budget: 5 subtitles + 21 lines (`story.act1.intro.*`, en/es/ja).

### The home welcome (`home.arrival`, A1-H)

The plot's first visit (`home-arrival-cutscene.ts`). The Partner welcomes the
hero ("It isn't much. Luxury is a state of mind.": no tent is named, owner
#5072 R37), walks to the east road and points the way to town (R38 cut the
"conquer it before breakfast" tag), then sets out the plan: the world, its
mysteries and the hero's missing memories. The hero answers unsure rather than
breezy, an ellipsis and a "Hmm. I guess so." (R39), and the scene ends there:
the Partner's "no sensible limits" reply was removed with its key (R40).
Keys: `story.home.arrival.1–4`, en/es/ja.

The two are the party as it stands (`cast().current`), like every scene played
around the live leader: a player who put the Partner in the lead during the
tutorial is welcomed by their starter. Cast from the recorded pair, a second
copy of the leader walked beside them (in-game report, 2026-12-27).

It plays once, in the sitting of the scene that first brings the team home:
straight after the tutorial family's thanks on the plot (`PlotScene.playHomeStory`),
or after Persian's grant on a save from before the tutorial handoff. The
tutorial's tent records `square.plot` too, so Persian's grant never plays on
the normal path. The story browser models both: the welcome is the tutorial
point's "Same sitting" and no point of its own (it was point 10, and a jump
past the tutorial said it a second time, owner playtest 2026-11-29).
`story-script-repeats.spec.ts` fails when two scenes say the same line.

## A1-2 `bidoof-gauntlet` — dungeon 1 boss (S, built → migrate)

The shipped guardian cinematic already plays this beat and calibrates the
comedy register. Sprint A work is surgical:

- **Key migration**: move its strings to `story.act1.bidoof.*` (it is the
  first consumer of the keyed `say()` pipeline in a *dungeon* scene).
- **Ripple choice `bidoof-savings`** (doc 13 §8): in the outro, after
  "Here, have my life savings!", insert the choice — `take` / `refuse`.
  - `take`: existing `awardMoney()` path runs; outro line `outro.take.1`
    ("Well alrighty then...").
  - `refuse`: no money; Bidoof `emote('…')`, `outro.refuse.1–2` ("Then I
    shall INVEST it. You will not regret this, business associate.").
  - writes: `choice.spine.bidoof-savings = take|refuse`. Payoffs start at
    dungeon 3+ board notices (doc 13 §8 table) — none authored in Sprint A
    beyond the flag existing.
- **No staging changes.** The scene is the house style; touch nothing else.
- **First battle only** (owner, 2026-10-13): Bidoof keeps the template on
  the first battle because it is the joke. The choice is asked there and
  nowhere else; a revisit plays the plain template with the classic chest
  (`BOSS_ENCOUNTERS['tiny-woods']`). The chest is empty by then, and its
  line reads the recorded answer: `chest.kept` after `refuse`, `chest.empty`
  otherwise.

reads: (existing boss-floor trigger). writes: existing flags +
`spine.act1.bidoof`, the ripple above.

## A1-3 `alakazam-intro` — the celebrity team (E, built → migrate)

Shipped (`team-alakazam-cutscene.ts`, flag `team-alakazam-intro`). Sprint A:

- Key migration to `story.act1.alakazam.*` (second consumer, proves hub +
  multi-speaker + emotion params through the pipeline).
- Music was silent-over-hub; add entry sting only — the scene is 40 seconds
  and the transition flashes carry it. Candidate if it feels dry:
  `explorers_of_sky / Team Charm's Theme` under the walk, duck on the last
  two lines. Decide in playtest; the script change is one line either way.
- Add mirror write `spine.act1.alakazam-sighting` (arc `alakazam` beat 1).
- Current `meet.3` connects the restored forest song to the hero’s missing
  memories: keep the team close while searching, because the silence spreads.
  Charizard’s following “SPREADS?!” still answers that warning.

## A1-4 `guild-induction` — the lamp oath (E, new)

The Lampkeepers' Guild stops being a name and becomes the game's employer.
Establishes: the guild predates rescue work (they keep named things lit),
the board, and the oath whose words return in Act 8.

- **Trigger**: hub guild-station interact once `spine.act1.alakazam-sighting`
  is set (the town just watched a gold-rank team walk through — joining is
  the obvious next thought). reads: `!spine.act1.guild-induction`.
  writes: `spine.act1.guild-induction`.
- **Cast**: hero + Partner (staged), the **Guildmaster** — placeholder
  species **Ampharos** (the Light Pokémon; a lighthouse keeping lamps —
  placeholder name "the Lampkeeper", i18n-keyed like all placeholders),
  one desk clerk (Sentret, comic beat only).
- **Music**: `explorers_of_sky / Wigglytuff's Guild` (the guild-interior
  register players expect), out on crossfade to hub theme.

Beats: walk-up → interior set (Tier 1 assembled map or a framed corner of
the hub map for Sprint A — decide by what the hub Tiled map already has);
Sentret buries the team in forms (bureaucratic sincerity, 3 lines); the
Guildmaster enters, one `flashWhite` too dramatic for the room (comedy);
the oath — `say()` in call-and-echo form, the player's echo rendered as
dialog without choice ("Repeat after me" is not a decision): *"While one
lamp is lit, nothing lit is lost."* (`oath.1–6`); Guildmaster hands the
badge `[item]` markup line; board tutorial pointer (one line, the board UI
teaches itself). Line budget ~14 keys.

Dep note: needs only P0. The interior is the Explorers "Guild middle level"
painting the CDN hosts (zone `eos-g01p03a-png-878`, drawn 1:1, owner
2026-11-18: reuse the hosted Mystery Dungeon maps before generating art);
a failed load plays it over a plain dark fill.

**The town tour (R84, 2026-11-28).** The desk was far from the guild, so the
induction is now a walk there. At the desk Ampharos asks a story-box choice:
**Show us the town** or **Straight to the guild** (the skip, answered by key,
pad or pointer like any choice). The tour pans the square's Kecleon shop,
Persian's bank, the job board and the dungeon gate, one line each, then hands
off to the Guild Grounds (`guild-tour-handoff.ts`, the Long Walk's shape),
which pan Spinda's Café, Marowak's dojo, the Colosseum and the Play Yard. Each
of those is said as open, or as something to come, by its own gate (the
Colosseum is open only with the dojo open and the arena launched). The tour
ends at the tree-hut door and goes into the guild hall (R83), where the
induction plays with the cast as posts on the hall's own floor and the room
framed whole. The skip goes straight to the hall. Reduced motion cuts the
camera instead of panning. Only the hall records the beat, once the scene has
ended: a tour left halfway records nothing and the desk offers it again, and a
leg that fails still lands the player in the hall. It plays per client (the
party sees the player `inCutscene`, nobody else moves, no protocol change).
Bodies: `guild-tour-cutscene.ts` (both legs) and `guild-induction-cutscene.ts`
(the hall); the plain-fill fallback went with the painting over the square.

## A1-5 `first-graypatch` — dungeon 3, floor 3 (E, new; P1 deps)

The Silence's first on-screen appearance. Doc 13 §12 rule 7 governs: **no
jokes, and almost no words.**

- **Trigger**: fixed-room injection on d3 f3 (P1.6 — the registry hook
  `dungeon+floor → event id`; this scene is why that system exists).
  reads: `!spine.act1.first-graypatch`. writes: `spine.act1.first-graypatch`.
- **The room**: normal generation, one injected room whose tiles carry the
  graypatch treatment (P1.6 twin: desaturation tint + `music.stop()` on
  room entry + footstep SFX suppressed inside).
- **Beats**: entering the room — music **stops** (not fades; the cut is the
  point). No dialog fires. The Partner (if following as ally) gets one
  `emote('…')`. The player crosses; on *exit*, music resumes from silence
  after a deliberate 2-second hole, and exactly one line fires:
  Partner, `story.act1.graypatch.1` — "…I didn't say anything just now.
  Neither did you. Did you notice that?" No follow-up. No explanation.
- Board tie-in next visit to hub: nothing. The wrongness channel starts at
  A1-8; this beat is allowed to sit unexplained.

Line budget: 1 key. Cost is entirely systems (P1.6); this is the scene that
proves injection + treatment, which Act 2+ uses constantly.

## A1-6 `vignette-bell` — the evening hill (E, new)

Partner vignette #1 (doc 13 §10): the bell, shown not explained. The quiet
scene between loud ones; the format template for all ~12 vignettes.

- **Trigger**: hub entry after dungeon 4 clear, evening auto-plays once
  (vignettes interrupt nothing — fire on hub entry, not mid-anything).
  reads: dungeon 4 cleared, `!spine.act1.vignette-bell`.
  writes: `spine.act1.vignette-bell`.
- **Set**: the hill waypoint over town, evening palette tint (Tier 1 —
  same hub map, tinted, camera framed up-slope so town reads as backdrop).
- **Music**: `explorers_of_sky / At the End of the Day`.
- **Beats**: hero + Partner actors seated (facing town, backs mostly to
  camera — the PMD vignette shot). The way in comes first (owner #5072
  R41: the scene opened cold on "It doesn't ring"): `bell.intro.1–2`, the
  sun going down over a town getting ready for bed, and a quiet that some
  nights "feels like it's waiting for something" (vague, foreboding, the
  Silence adjacent). The Partner turns to the hero for `bell.intro.3` ("Can I
  show you something?"), faces town again, and only then takes out the bell
  (**prop spawn: one 16px bell sprite, the single new art asset this act**),
  turns it over. `say(bell.1–4)`: "It doesn't ring. It's supposed to. …I
  just like checking." Tone choice #2 (`ask` / `wait` / `sit-closer`) —
  Partner's reply varies one line, then `bell.close.1–2`: they put it away
  and renew the beach promise to find the hero’s memories (`close.1`), then
  say the day count for the first time ("Day nineteen, by the way.
  I keep count. …No reason."). Fade out on the two silhouettes.
- The bell prop and the day-count line are both Chekhov inventory — zero
  explanation now, per doc 13 §15 (tears earned two acts early).

Line budget: 12 keys + 3 variants (`intro.1–3` added for R41; the
`bell-response` choice and its ids are unchanged, since Act 2's well reads
`ask`). Deps: P0 only, plus the bell sprite.

## A1-7 `mewtwo` — dungeon 5 boss (H)

✅ Built as a full Testing-mood replacement (`mewtwo-cutscene.ts`) — the
guardian comedy template is fully replaced, never spliced (a solemn hook
followed by "PREPARE TO PERISH" read as a bug, and was).

- **Shape**: formal challenge intro (no panic beats, no roar, no rage snap
  — the fight is an examination), the hook pair, then the one custom beat:
  **camera, not staging** — the screen holds a breath too long in silence
  (`wait(1200)`, music dead) after *"You are not the first to be called.
  Ask yourself who called you."*
- **Outro** ("most talkative after"): memory-as-currency stated plainly
  ("Crossing here cost you your memories. Missing does not mean destroyed"),
  the Lugia pointer (remembering together can save a place), and the return
  invitation that Uxie pays off at 23–25. Formal money grant — no
  life-savings chest gag. Partner's dry-witness beat lands only after the
  Keeper is gone.
- **The loud one (owner #5072 R43).** "…Loud?" gets a dry correction:
  "not the loudest. That honor belongs to a certain pink nuisance who
  giggles" (`intro.4`), before the memory line (`intro.5`). The outro's last
  box (`outro.5`) warns that the pink one waits past the cave with its
  questions and "will call me its cousin. I am not its cousin.", which sets
  up Mew's quiz and Mew's own "grumpy cousin" line at Buried Relic.
- `hook.1` contrasts missing human memories with answering a friend;
  `after.1` keeps the homework joke and renews the Partner’s promise. The
  sole unanswered question is still who called the hero, not a new ledger
  or a claim that someone is spending the memories.
- Keys: `story.act1.mewtwo.*` (intro 5, hook 1, challenge 1, outro 5,
  reward 1, after 1 — 14 total, all three locales; es and ja brought level
  with the English in #5072).

### A1-7b `mew`: the look ahead (owner #5072 R43)

Mew's intro answers Mewtwo's disdain ("It says I'm loud. I'm not loud, I'm
ENTHUSIASTIC!", `mew.intro.2`). Both first-visit endings, a passed quiz and the
fight's `MEW_FIGHT_OUTRO`, then play the same three lines, `MEW_AHEAD`
(`story.act1.mew.ahead.1–3`): three beasts ahead still waiting for a bird
that told them to wait (dungeons 7–9), the sea gone gray with something big
singing to it alone (Lugia, 10), and "Things keep forgetting themselves
lately. …Even I can't make that one funny." Hints, not answers.
- writes: `spine.act1.mewtwo` on victory (Uxie reads this flag at 23–25:
  "So the proud one told you that much.").

## A1-8 `wrongness-canceled-escort` — the board learns to lie (A)

First wrongness posting (doc 13 §7), needs P1.5 (notice kind). A client
posts an escort-home request for a road past dungeon 6; the next board
refresh replaces it with the cancellation: *"I remember the road home. But where it stood, there’s nothing.
Sorry for the trouble. — D."* Then it vanishes entirely
at the following reset, unfulfilled.

- reads: dungeon 6 unlocked. _(As built, both hold at once: the campaign gates
  `act1.wrongness-posted` on `act1.vignette-bell`, Mt. Blaze cleared, because
  the gate union has no "unlocked" kind, and the board keeps its own
  `highestUnlockedIndex() < 6` check.)_ writes: `spine.act1.wrongness-1` (set when the
  cancellation has been displayed — the payoff needs the player to have
  had the *chance* to see it, not proof they read it).
- The cancellation says plainly what happened (owner #5072 R42: "I am
  confused by this post"): D walked to the road and it was not there, "Not
  blocked. Not washed out. Just gone.", though D remembers every step.
- **Optional Partner response (#2354, rewritten for R42):** the displayed
  cancellation offers “Talk to your partner” after its existing progression
  write settles. An explicit click reads the genuine recorded Partner
  (including benched or evolved forms) and, when the profile records one, the
  hero, closes the board, and opens the pair's reaction. The Partner is
  rattled ("Roads don't stop being places!"), the hero hears their own trouble
  in D's (remembering a place that is gone, against being somewhere real and
  remembering none of it), and the Partner says the little they know: Team
  Alakazam's "silence spreads" and the guild's form W-4, "in case anything
  un-happens to you", which they took for a joke. Nobody explains it; the
  Partner ends on keeping their eyes open and the promise to find the hero's
  past. With no recorded hero, the Partner's four lines play alone. This is a
  dialogue-only response, with no reward, choice or extra beat.
- Rendering, refreshing or normally closing the board never starts it. A
  per-board request latch and captured scene visit/emitter, account and save
  generation drop retired reads and handoffs. The deliberate CDK close may
  destroy the board before its closed event; only that handoff survives.
  A replacement dialog blocks opening, and retirement closes only this
  response. The original post → cancellation → gone cadence is unchanged.
- Keys: `story.act1.wrongness1.post`, `.cancel`, `.talk`, `.partner.1–4`,
  `.hero.1`. Eight keys in EN/ES/JA. Browser reading/closing proof belongs to the next
  combined artifact; source checks alone do not claim visual acceptance.

## A1-9 `lugia` — Surrounded Sea, the act finale (S, new)

The scene the whole act aims at: the first Keeper met *grieving*, and the
moment the player learns what the 103-boss gauntlet is *for*. Everything
before this taught routine (jobs, board, funny bosses); Lugia breaks it.

- **Trigger**: dungeon 10 boss floor entry. reads: (boss-floor trigger).
  writes: `spine.act1.lugia`, `spine.act1.complete`, mirror
  `act1-complete`.
- **Cast**: hero (live leader on camera is fine — Keeper rules, doc 13
  §13 rule 4), Partner actor (attends even if benched — first enforcement
  of rule 3), Lugia.
- **Music plan** (the scene IS its music cues):
  - Boss-floor entry: **silence.** The sea graypatch is heard first —
    `music.stop()` replaces the usual boss-approach track. Wave SFX only.
  - The song: `explorers_of_sky / Farther Away…` — quiet, as **Lugia's
    Refrain**, playing as if diegetic (this is the only Act 1 use of the
    track; it becomes grief's leitmotif for the rest of the game).
  - Fight: standard legendary fight track (`Defy the Legends`).
  - Aftermath: `explorers_of_sky / Heartwarming`, swelling as color returns.

Beat-by-beat:

1. **The gray sea.** Arena reveal: the water tiles carry graypatch
   desaturation (reuses A1-5's treatment on the boss arena's water — if
   P1.6 slips past Sprint A, fallback is a whole-arena camera tint).
   No boss visible. `panTo` across the empty water. Wave SFX. `wait(1500)`.
2. **The song.** Lugia is found singing, facing away; two `♪` emotes and
   `Farther Away…` preserve its half-asleep, grieving voice. The Partner
   identifies it and notices that it seems afraid to stop (`approach.1`).
3. **The turn.** Lugia exclaims, faces down and roars. `challenge.1–4`
   plainly identify the sea’s guardian and its duty: the water forgets its
   waves, so Lugia sings to keep it from disappearing. It mistakes the
   newcomers’ song for an interruption and fights to drive them away.
4. **Fight** via the unchanged stripe wipe and white handoff.
5. **Waking.** `aftermath.1–5` admit its mistake: grief made Lugia hear only
   itself. The fight woke it; now it hears the sea answering. The hero’s
   song has missing verses too, but **Lugia cannot restore human memories**.
   They can make new memories while searching, with their friend beside them.
   This pays off companionship without resolving the crossing’s
   toll early or adding a second mystery behind Mewtwo’s summons question.
6. **The heal.** The unchanged `flashWhite(1)`, `Heartwarming` and 3-second
   graypatch heal restore the sea.
7. **What it was (owner #5072 R45).** Lugia, seeing color again
   (`healed.1`), names the **graypatch**, the act's first use of the word,
   marked as a key term: a place forgetting its own song, which left alone
   forgets itself away (`healed.2`). It is not only the sea: the quiet is
   spreading and the other Keepers sing alone, as Lugia did (`healed.3`).
   "Find them, little song. Sing with them, and their places will remember
   too." (`healed.4`) is the act's pointer onward. Then the Partner speaks
   `aftermath.6`:
   the waves are back; the past is still missing; the beach promise stands.
   That line is the **Partner’s**, not Lugia’s. The quiet 1,000 Poké grant
   follows, with no chest or joke. Lugia hums once more before retiring.

All dialogue above is keyed in EN/ES/JA (`healed.1–4` added in #5072). Staging, combat handoff,
`spine.act1.lugia`, `spine.act1.complete` and `act1-complete` writes remain
unchanged. No boss-framing golden is regenerated.

Line budget: 16 keys. New systems: none beyond Sprint A's P0 + the
arena-tint fallback. The scene is expensive in *writing*, cheap in tech —
by design, since it anchors the act.

---

## §2 Sprint A checklist (what this playout demands, in build order)

_All ten rows shipped 2026-07-12. Implementation notes inline._

| # | Work item | Consumed by | Doc 14 ref |
|---|---|---|---|
| 1 | ✅ Keyed `say()` pipeline + params + species-variant fallback — `features/story/lib/story-script.ts` (`StoryScript`); choice option labels live in a `<promptKey>-opt.*` sibling subtree (a JSON key can't be both prose and a parent). CI-style check: `pnpm validate:story-keys` (also chained into `validate:content`) | every scene | §2 P0.1 |
| 2 | ✅ `StoryStateService` (`features/story/services/`): structured beats/choices on profile `story` (schema v3) + `cast()` + flat-flag mirror; `resetStory()`/`resetStory('act1')` on `__pmdTestApi`, plus `resetProgress()`/`resetLevels()`. Also a **F3 debug menu** (dev/?debug, `overlays/debug-menu/`) with buttons for the same resets | every scene + testing | §2 P0.2–3, §8 |
| 3 | ✅ Profile `heroRosterId`/`partnerRosterId` stamping (`completeQuiz` / new `recruitPartner`) + lazy backfill in `cast()` (oldest roster entry = hero, oldest partner-registry species = Partner; solo roster → cast null and partner scenes wait — no prompt) | `cast()` | §2 P0.3 |
| 4 | ✅ Choice UI in StoryTextDialog (inline options after the prompt types out; arrows/enter + click; dialog close result = `{ [choiceId]: optionKey }`) | A1-1, A1-2, A1-6 | §4 |
| 5 | ✅ Scene-entry helper `runStoryScene()` in hub-world.scene (input/camera/presence boilerplate, portrait pre-warm, once-per-act cast-swap garnish `story.common.castswap.1`) | A1-1/3/4/6 | new, small |
| 6 | ✅ `awakening` scene | A1-1 | §1 |
| 7 | ✅ Guardian template keyed as `story.guardian.*` (shared by all 104 — deliberately NOT an act namespace); Alakazam under `story.act1.alakazam.*`; `bidoof-savings` choice + refuse branch | A1-2, A1-3 | §3 |
| 8 | ✅ `guild-induction` scene; interior = the hosted Explorers guild hall painting (see A1-4 note) | A1-4 | — |
| 9 | ✅ `vignette-bell` scene + evening tint; bell prop is a glyph placeholder until the 16px sprite exists | A1-6 | §5 Tier 1 |
| 10 | ✅ `lugia` scene (whole-arena tint fallback; graypatch held across intro → fight → outro, healed over 3s in the aftermath) | A1-9 | — |
| — | *Deferred to Sprint B (P1)*: mood templates (A1-7 upgrade), notices (A1-8), room injection + graypatch treatment (A1-5, Lugia arena the proper way), Team Log. All built since (checked 2026-12-20): `KeeperMood` (`keeper-scene.ts`), `BOARD_NOTICES`, `graypatch-room.ts` with the `GraypatchWash` grayscale filter, which the Lugia arena uses too (`DungeonScene.setGraypatch`), and the Team Log's Vow page (#6487, doc 71) | | §2 P1 |

Sprint A ships a complete, playable Act 1 even if every deferred row slips:
A1-5 and A1-8 are the only scenes gated on P1, and the act's cadence
survives their temporary absence (the Q arcs and A1-1/2/3/4/6/9 alone beat
the "no 3-dungeon dry stretch" rule).

## §3 What the next playout sessions owe (Act 2+)

> **Superseded 2026-11-03 by [doc 68](68-four-act-spine.md) (four-act spine,
> draft).** The owner asked for Act 2's playout next, one act at a time with
> owner approval, and for only English in new acts. The paragraph below plans
> Act 2 as doc 13's eight-act "The Toll", with Azelf's vow at dungeon 25; doc
> 67 decides what Act 2 holds. The formats it lists as inherited (the
> vignette, the graypatch grammar, Keeper-grief staging) all shipped; the
> festival helper, Team Rascal's staging and the vow UI are still unbuilt.

Act 2's playout (next session) inherits: the vignette format (A1-6), the
graypatch grammar (A1-5/A1-9), Keeper-grief staging (A1-9 → Ho-Oh is its
direct mirror), and must add: the festival scene helper spec, Team Rascal's
staging language (comedy blocking — chase choreography), and the first vow
UI (Azelf, 25 — the flourish lands in P1.8). Write it after Sprint A's
pipeline proves these formats at runtime, so Act 2's spec is written against
tested primitives, not hoped-for ones.

### Square Anthony neighbor (#2005)

Snubbull wants one quiet day without an Anthony and bears an unexplained
Anthony grudge. Its normal per-visit cycle asks the name question, then two
short want/grudge lines. The question offers **No** first and **Yes** second;
only an actual confirmed result speaks the matching reply: **Yes → AKHTOOP.**,
**No → Best of luck.** No result or a retired visit records nothing.

The new answer is `spine.square-anthony-name`. The old
`spine.awakening-anthony` is read, never rewritten: an old **yes** adds one
acknowledgment before this visit’s first question. Both remain in Act 1’s
reset scope. NPC choices capture the visit, body, account version and save generation,
using the actual save mutation barrier and rechecking ownership inside the
queued profile mutation. Ordinary
line-only townsfolk, points of interest, services and emotes keep their behavior.

## Open items

- none (nothing left undone: checked 2026-12-20, every scene in the Act 1
  index is built, the Sprint B rows §2 put off have shipped, the bell prop
  has its art, `feature/story/hand-bell.png`, and doc 61 §5 item 2's stale
  "Retain the template" comment and story-state-free spec are fixed; §3's
  Act 2 plan is doc 68's)
