# 14 — Story Production: Systems, Pipelines, Feasibility

<!-- doc-followups-baseline: 1 -->

_Provenance: **written by the owner** (2026-07-11, `9f54e5b`). Automated jobs have since edited it in place as each part shipped._

**Status (2026-11-03): partly stale.** Current: the dialog i18n pipeline (§3),
the choice system (§4, built), backgrounds (§5), music (§6), the decisions and
the stories-as-modules rule (§8, built as the campaign registry of doc 35).
Corrected in place on 2026-11-03: §1's gap table now says which gaps closed.
Historical: §2's build order (P0 shipped in Sprint A, 2026-07-12; P1 is
partly built and the order things landed in differs). Superseded: §7's
content sequencing past Sprint A, which plans Acts 2 onward on the eight-act
spine; [doc 68](68-four-act-spine.md) (four-act spine, draft) replaces it.

_Status: first pass, 2026-07-11. Companion to [doc 13](13-story-and-narrative.md):
doc 13 says what the story is; this doc says what it costs and what has to be
built. Verified against code on this date — the inventory below is what is
**implemented**, not planned._

## §1 System inventory (verified in code)

### Shipped and proven

| System | Where | What it gives story |
|---|---|---|
| **CutsceneDirector** | `shared/lib/cutscene-stage/cutscene-director.ts` | Awaitable primitives: `wait`, `flashWhite`, `fadeToWhite/FromWhite`, `stripeWipe`, `shake`, `panTo`, `exclaim`/`emote` (`! ? … ♪ 💢` glyphs), SFX hooks. Scripts read as sequential beats; parallelism via un-awaited calls |
| **CutsceneStage** | `shared/lib/cutscene-stage/cutscene-stage.ts` | Spawn cutscene-only Pokémon (no turn entity), awaitable `walkTo`/`walkPath`/`face`/`faceToward`/`setAlpha`, waypoints resolved from live map data |
| **Story dialog** | `features/story/ui/dialog/story-text-dialog/` | Portraits with PMD emotions (SpriteCollab CDN, alias fallback table), typewriter (25ms/char + `textSpeak` blips), skip/advance, speaker nameplate, `[item]…[/item]` gold markup, next-line portrait prefetch |
| **Guardian boss cinematic** | `features/dungeon/scenes/boss-cutscene.ts` + `dungeon.scene.ts` | Generic intro/outro for all 104 guardians (walk-in, flashes, whiteout reveal, dialog, stripe-wipe into fight; outro with chest gag). The template that Layer-1 moods will specialize |
| **Hub story cutscene** | `features/town/scenes/hub-world/team-alakazam-cutscene.ts` | Proof of the E-tier format: NPC team spawns at waypoints, walks, talks, vanishes. Flag-gated in `maybePlayStoryCutscenes()` |
| **Story flags** | `SaveService.get/setStoryFlag`, RxDB `pmdProfile.storyFlags` | Arbitrary boolean gates, persisted client-side (server snapshot sync planned, doc 09). ~40 flags already defined by quests |
| **Story quests** | `features/story/config/story-quests.ts` + bulletin-board dialog | 26 coded quests with prereqs (dungeon/rank/quest), intro/outro dialog, mission payloads on the daily runtime, flag writes on claim |
| **Bulletin board** | `features/town/ui/dialog/bulletin-board-dialog/` | Tabbed daily/story/rescue board; seeded shared dailies via `@singularity/pmd-contracts` |
| **Hub stations** | `hub-world.scene.ts` | Walk-up + interact stations anchored from Tiled object layer; NPC sprites; input/cutscene locking; multiplayer ghosts see "🎬 in a scene…" |
| **MusicService** | `core/services/music/music.service.ts` | HTMLAudio streaming (survives scene transitions), crossfade/fade, CDN-resolved `<game>/<slug>` keys, registry in `music-registry.ts` (incl. `BOSS_CUTSCENE_BGM {depths, fight, heartwarming}`) |
| **BattleSfx + fanfares** | `core/services/battle-sfx/` | `DUN_*`/`EVT_*` one-shots (~759 files), fanfare loads, 404 negative-cache |
| **i18n plumbing** | `provideTranslation` + `TranslationService` (`@singularity/ngx-utils`), `public/i18n/{en,es,ja}.json` | `.instant(key, params)` works inside Phaser scenes (personality quiz proves it); app bootstrap blocks until default language loads, so `.instant()` in `create()` is safe |
| **Partner pick** | `features/story/config/partner-registry.ts` + partner-select dialog | Species-agnostic candidate pool (~30), one-time post-quiz pick |

### Gaps (build order in §2)

_Status column added 2026-11-03 from the code. ✅ shipped, ◐ partly, ✗ not
built._

| Gap | Why story needs it | Status (2026-11-03) |
|---|---|---|
| **Dialog choices** | §8 of doc 13 (tone/ripples/vows). StoryTextDialog advances linearly; no option UI. Closest widget to borrow: `MenuControllerService` + ngx-ui `<lib-game-menu>` (already drives quiz answers) | ✅ Shipped in Sprint A: inline options in `StoryTextDialog`, party votes in co-op (`story-party-choice.spec.ts`) |
| **i18n-keyed dialog** | All narrative text is hardcoded TS strings today (guardian scene, Team Alakazam, all quest intros). Doc 13 §14 makes keys mandatory for new content | ✅ Shipped: every Act 1 line, the guardian template (`story.guardian.*`), Team Alakazam and the quest dialogue (#845) are keys |
| **Partner marker + name interpolation** | **Half closed 2026-09-21.** The marker shipped as `PmdProfile.partnerRosterId` (a pointer on the profile, not an `isPartner` boolean per roster entry — see doc 13 §13's correction), resolved in `story-state.service.ts`. The other half, name interpolation, closed later (see the status column) | ✅ Shipped: `StoryScript` (`features/story/lib/story-script.ts`) injects `{{player}}`/`{{partner}}` from `cast()` and names the speakers; the hero no longer renders as "You" |
| **Keeper mood templates** | Doc 13 §11 Layer 1: registry `mood` enum + per-species line tables + per-mood staging variants of the guardian cinematic | ✗ Not built: one guardian template, no `mood` field |
| **Board notices/wrongness** | Doc 13 §7: text-only, flag-gated postings (no mission payload). New posting kind in the board model | ◐ `BOARD_NOTICES` (`features/town/config/board-notices.ts`) carries the town's notices; the wrongness posting is still its own hand-rolled note |
| **Mid-floor scripted rooms** | Graypatch discoveries, inscriptions, Rascal run-ins on a fixed floor. Needs: a registry hook (dungeon+floor → event id) and a fixed-room injection into generation | ◐ One room: the first graypatch (`features/dungeon/scenes/graypatch-room.ts`); nothing else uses the floor hook |
| **Graypatch treatment** | Palette desaturation + music duck + footstep silence. Phaser camera post-pipeline (or tile-tint fallback) + `MusicService.stop/duck` — no new art | ◐ Music cut and silence hole shipped; the desaturation is a flat gray overlay stand-in, not a camera pipeline |
| **Story-quest dialog upgrade** | Quest intro/outro are plain string arrays; should accept `StoryLine[]` (portraits/emotions) and i18n keys | ◐ Keyed (#845) but still a speaker name typed into the string, no portraits or `StoryLine[]` |
| **Letter/mailbox UI** | Rascal-run mailbox (Act 3+), dead letters, thank-you notes. Pure UI panel + i18n text | ✗ Not built |
| **Dream sequence format** | Black bg + portraits + music. Trivial: StoryTextDialog over a full-screen fade — mostly a convention, barely a feature | ✗ Not built |
| **Festival/crowd scene** | CutsceneStage can already spawn many actors; needs a lantern prop + crowd choreography helper | ✗ Not built |
| **Vow recording UI** | One-shot "the game writes it down" animation (doc 13 open q3) | ✗ Not built |
| **Story beacon on dungeon-select** | Doc 13 §4 retro drops: a lit-lamp badge on dungeons holding an anchored event the player's story record hasn't seen. Computed from arc-manifest anchors vs. `StoryStateService` — no per-drop UI code | ✗ Not built |
| **World-map recolor** | Graypatches shrinking on the dungeon-select map as Keepers are freed. Later; cosmetic | ✗ Not built |
| **Cutscene backgrounds** | No painted-still system exists (scenes play over live maps). See §5 | ◐ The beach plays on the Explorers beach painting (doc 15 A1-1); no general painted-still system |

## §2 Build order (P0 → P2)

> **Historical, 2026-11-03.** P0 (items 1–3) shipped in Sprint A on
> 2026-07-12 (doc 15 §2). Of P1, item 6 shipped as one room and item 5 as the
> town's notice list; items 4 (mood templates), 7 (`StoryLine[]` quests) and
> 8 (vow flourish and Team Log story page) are open. Nothing in P2 is built.
> The list below is kept as the original plan, not as the order work landed
> in.

**P0 — blocks all new writing** (do before authoring Act 1 content):
1. **i18n dialog pipeline** (§3): key-based `say()`, interpolation params,
   species-variant fallback. Every line written before this exists is a line
   migrated later.
2. **Choice support in StoryTextDialog** (§4) + the structured
   `StoryStateService` record it writes to (§8 — build the store with the
   first consumer).
3. **Story cast record + partner plumbing** (doc 13 §13 decision): profile
   fields `heroRosterId` + `partnerRosterId`, stamped once — `completeQuiz()`
   stamps the hero, the partner pick stamps the Partner (today both are
   anonymous `addToRoster()` calls; after one evolution the game can't tell
   who the main cast is). Roster ids survive `applyEvolution`, so the record
   is evolution-safe by construction. `StoryStateService.cast()` resolves
   live `{ species, dexNo, name }` for both; the say-pipeline injects
   `{{player}}`/`{{partner}}` from it centrally. Scenes never ask "who is
   the leader" — story scenes stage the cast, boss templates stay
   party-agnostic, and the Partner attends story beats even when benched.

**P1 — unlocks the cadence** (doc 13 §5 needs these to fill dungeons):
4. **Mood templates**: `mood` enum in dungeon-registry + line-table module +
   per-mood variations of the guardian cinematic (music, camera, structure).
5. **Board notices**: `kind: 'notice'` postings, flag/act-gated, defined in a
   config module like story-quests.
6. **Mid-floor scripted rooms** + **graypatch treatment** (they ship together:
   the first graypatch IS a mid-floor room). **Decided: fixed-room injection
   during generation** — the PMD-faithful shape — not a pre-floor
   interstitial. The generator already supports guaranteed placements
   (`MissionDestinationInfo`); this extends that hook.
7. **Story-quest `StoryLine[]` upgrade** (portraits in quest dialog).
8. **Vow flourish + Team Log journal** (decided yes, doc 13 §8) — needed by
   the first vow (dungeon 25, Sprint B), so it's P1, not polish. Ripple
   discoveries surface there too.

**P2 — scene formats** (each unlocks specific beats):
9. Letter/mailbox UI (Rascal defection payoff).
10. Festival scene helper (two fixed story uses + seasonal).
11. Dream-sequence convention doc.
12. World-map recolor; restored-town epilogue map (the one new map the story
    strictly requires).

## §3 Dialog i18n pipeline (spec)

- **Files**: `public/i18n/{en,es,ja}.json`, namespace `story.*`. Keys:
  `story.<arc-or-scene>.<beat>.<n>`; speaker emotion stays in code (it's
  direction, not prose).
- **Authoring**: cutscene scripts declare `{ key, speaker, emotion }`; the
  shared say-pipeline resolves `trans.instant(key, params)` with standard
  params injected once (`player`, `partner`, plus scene-locals). Scenes can
  fetch a whole beat sub-tree in one `.instant('story.act1.lugia')` call —
  the personality quiz already uses this sub-tree pattern.
- **Species cute-variants** (doc 13 §13): resolve `<key>_species_<slug>`
  first, fall back to `<key>`. One helper, opt-in per line.
- **Plurals**: `_one`/`_other` sibling keys chosen in TS (repo convention;
  no ICU dependency).
- **Speaker nameplates** (decided): `species.<slug>` keys wired through every
  tool/asset that renders a species name, with **English values in all
  languages at launch**. Translated name tables land later as pure data
  drops — no code changes. The key discipline is the deliverable; the
  translations are deferred content (#5348, species, ability and IQ skill
  names; item names have Spanish rows, #7288).
- **Migration**: opportunistic. Touch a scene → move its strings. The
  guardian cinematic and Team Alakazam are the first two candidates since
  they'll be edited for mood templates anyway.
- **Validation**: a CI check that every `story.*` key referenced in TS exists
  in `en.json` (and warns on es/ja gaps) — same spirit as
  `validate-dungeon-registry`.

## §4 Choice system (spec)

- **Data**: `Choice { id, options: [{ key, textKey }], tier: 'tone'|'ripple'|'vow' }`,
  appearing inline in a `say()` line list. On pick, the structured story
  record (§8) stores `{ arcId, choiceId: optionKey }` via
  `StoryStateService`. No branching runtime — later scenes/lines/postings
  read the recorded choice.
- **UI**: option list rendered inside StoryTextDialog after the prompt line
  finishes typing; borrow interaction from ngx-ui `<lib-game-menu>`
  (keyboard/gamepad support comes free — the quiz already drives it).
  WCAG: focus-trapped list, arrow/enter, visible focus ring — same bar as
  the rest of the UI.
- **Vows** additionally trigger the recording flourish and land in the
  **Team Log** journal ("What you said at the lake…" — a diary line, not a
  menu); discovered ripples append there when they fire. Both P1 (§2 item 8):
  legibility to players is part of the choice design, not polish.

## §4a Thought lines: the hero's own mind (2026-11-29)

The owner, playing Act 2: the hero "could have thoughts for themselves
before answering", and "shouldn't need to validate their partner's feeling
all the time". A **thought** is a line the hero thinks and nobody on stage
hears, shown before they answer, where they doubt, disagree or hesitate.

- **Data.** `StoryLine.thought` (`story-text-dialog.component.ts`). A Keeper
  scene writes `{ who: 'hero', key, emotion, thought: true }`
  (`heroThinks` in `keeper-scenes.act2.ts`); a town scene's table writes
  `sceneThought('hero')(key)` (`story-staging.ts`). The Script tab marks the
  row "thought", and the Team Log replays it as one (`LedgerLine.thought`).
- **Words.** In brackets in the pack, in the hero's voice, short: "(She's
  asking us. Not her brother, not herself. Whatever we say, she'll do it.)".
  Brackets are also how a pack writes a stage direction ("(to Chime)"), so
  the brackets alone are not what marks a thought; the box does that.
  `keeper-scenes.act2.spec.ts` holds every Act 2 thought to the hero and to
  its brackets.
- **The box.** The words are slanted behind a dotted rule on the line slot
  (the typed line and its sizer share it, so the box's height does not
  change). In Japanese they stay upright, since a synthesized slant reads
  badly there; the rule, the brackets and the tag remain. The name tag
  reads "<name>, thinking" (`story.box.thinking`, en/es/ja), and so does
  the screen reader's speaker label. Not color alone (WCAG 1.4.1). The
  words still go through the inline markup (`story-markup.ts`, #5072 R32),
  so a key term or an item is marked inside a thought as anywhere.
- **The face.** PMDCollab has no "thinking" or "doubtful" portrait. Every
  species the personality quiz can give (`nature_to_pokemon`, 21 of them,
  checked on the CDN 2026-11-29) has `Sigh`, `Worried`,
  `Stunned`, `Teary-Eyed` and `Crying`, so the emotion aliases
  (`PORTRAIT_EMOTION_ALIASES`) read `Thinking` as Sigh then Worried,
  `Doubtful` as Worried then Sigh, and `Shocked` as Stunned then
  Surprised. A species with none of them shows its Normal face, as for any
  missing emotion.
- **Sparingly.** A thought is for a turn in the story: before a choice that
  matters, when the Partner says something the hero is not sure they agree
  with, or when the hero notices something the Partner hides. Act 2 has
  eight, at Latias's question, Latios (before the fight and after it),
  Mesprit's confession (before it and after it), and the old well (in the
  silence, and before the un-wish reply).

## §5 Backgrounds & scene art

Reality check: there is **no painted-cutscene system**, and that's mostly
fine — the shipped grammar (live map + camera effects + staged actors) is
the PMD house style. Tiers, cheapest first:

1. **Tier 0 — the live scene is the set** (shipped): hub/dungeon + director
   effects. Default for everything.
2. **Tier 1 — assembled sets** (cheap, consistent): build small Tiled maps
   from the **141 existing dungeon tilesets** + hub tiles for fixed story
   locations: the evening hill, the well at night, the restored town
   (epilogue), festival square variant. Evening/night = palette tint, not
   new art. This should cover most vignettes.
3. **Tier 1.5 — the dream format**: black screen + portraits + music. The
   cheapest scene we can make and the most atmospheric; use for the
   crossing-night visions before Calyrex shows the real thing.
4. **Tier 2 — painted full-screen stills** (~8–12 total, rationed for the
   biggest beats): beach awakening, the sky of wells (Arceus), the night of
   the crossing (Calyrex), the farewell, the reunion hill, 2–3 act cards.
   Precedent exists: main-menu already ships 6 full-screen stills
   (`feature/main-menu/{1..6}.png`).

**Tier-2 production pipeline (honest version):** AI generation gets us to
draft, not to done.
- Generate at high res with a pixel-art-tuned service/model (Retro Diffusion
  is purpose-built; SDXL pixel-art LoRAs or GPT-image also workable), prompt
  for GBA-era PMD palette and composition.
- **Post-process to spec**: downscale to target res, quantize/palette-lock to
  a shared story palette (a small script — we can write it), then a human
  cleanup pass in Aseprite (AI pixel output always needs hand-truing on
  edges/faces). Portraits are NEVER AI — SpriteCollab covers all speakers.
- **Animation layers**: export each still as 2–4 layers (sky / far / near /
  fx) for slow parallax + Phaser tweens; layer the **existing 665 particle
  effects** (fireflies, snow, lantern glow, sparkles) on top; palette/tint
  lerps for time-of-day. A still + parallax + particles reads as "animated"
  for a fraction of animation cost.
- Budget stance: if Tier 2 slips, every beat has a Tier 0/1 fallback by
  construction — the story never blocks on paintings.

## §6 Music & SFX

Inventory (verified against the R2 CDN manifest, `sound/manifest.json`):

- **297 music tracks + 24 fanfares** across `blue_rescue_team` (60+16),
  `explorers_of_sky` (148+8), `rescue_team_dx` (89+0). Local
  `local-assets/sound/` mirrors the library (~1937 files incl. extra
  fanfare/SE sets); runtime streams from the CDN.
- **SFX**: ~759 `DUN_*`/`EVT_*` one-shots already power cutscenes
  (`EVT_CH01_Transition`, `EVT_Roar`, `DUN_Transform`…).

Verdict: **we already own the emotional vocabulary this story needs.**
Candidate mapping for the load-bearing beats (final picks at scene-writing
time; add a `STORY_BGM` map to `music-registry.ts` mirroring
`BOSS_CUTSCENE_BGM`):

| Story use | Candidate tracks (EoS unless noted) |
|---|---|
| Graypatch | **Silence** (the absence is the cue) — exit with "Air of Unease" |
| Partner vignettes / hill | "On the Beach at Dusk", "At the End of the Day", "Goodnight" |
| Grief/Keeper mourning (Lugia, Ho-Oh, Kyurem) | "Sympathy", "Farther Away…", "Living Spirit" |
| Reveals (Uxie, Calyrex) | "I Saw Something Again…", "It Can't Be…", "Memories Returned" |
| Dread/buyer/wrongness | "Growing Anxiety", "Rising Fear", "The Power of Darkness" |
| Team Rascal comedy | "Team Skull" |
| Festival | "Ludicolo Dance", "Spinda's Café", BRT "Pokémon Square" |
| Cosmog/parenthood | "Beyond the Dream", "Star Cave", "In the Morning Sun" |
| Necrozma / Eternatus / late dread | "In the Hands of Fate", "Planet's Paralysis" |
| Finale approach | BRT "**Silent Chasm**" (the track literally exists for dungeon 104) |
| Unbinding / farewell | "Don't Ever Forget…", "A Wish for Peace", "Time Restored" |
| Credits / reunion | "Ending Theme", "Epilogue Theme", "Life Goes On!" |

Gaps/tasks:
- Audit fanfare coverage for story stingers (vow recorded, name returned,
  bell ring) — the bell ring may be the one **new** SFX worth sourcing;
  everything else exists.
- The manifest lists `rescue_team_dx` with 0 fanfares while local extra sets
  exist — reconcile local `fanfare/` sets against the CDN and have a
  maintainer upload what's missing.
- Rule from doc 13 §12: the Silence gets no music; scenes must be authored
  with explicit `music.stop()` beats, not just track swaps.

## §7 Content sequencing

> **Superseded 2026-11-03 by [doc 68](68-four-act-spine.md) (four-act spine,
> draft).** Sprint A shipped as written. Sprints B and C plan the eight-act
> spine and every Keeper on a mood template; the owner has since condensed
> the story to four acts, made the dex-order Keeper gauntlet a fallback, and
> asked for one act at a time with owner approval, Act 2's playout first.
> Only English is required for new acts.

Writing lands in the same order players meet it, one act-band per content
sprint, each independently shippable (doc 13 §16):

1. **Sprint A (with P0 systems)**: Act 1 rewrite onto keys — guardian + Team
   Alakazam migration, guild induction E, first graypatch room, vignette #1,
   Mewtwo H. This sprint proves the whole pipeline end-to-end.
2. **Sprint B (with P1)**: mood templates + line tables for all Act 1–2
   Keepers; board notices; Act 2 beats (festival #1, Rascal intro,
   Rayquaza/Jirachi S, lake trio arc + first vow).
3. **Sprint C+**: one act-band each, S scenes batched by arc (they share
   staging/music). Side arcs (`rascal`, `nib`, `alakazam`) ride along with
   the act that hosts their next beat.
4. Template Keepers are canon, not placeholders — any act can ship on
   templates and upgrade to H/S later without retcon.

## Decisions (2026-07-11 story session)

1. **Mid-floor scripted rooms: injection.** A fixed room injected during
   generation on the designated floor — the closer we stay to the PMD
   formula, the better. Builds on the generator's existing guaranteed-
   placement support (§2 item 6).
2. **Multiplayer story state: shared, host-anchored.** Scenes gate on the
   **host's** story state (host state is what advances a room). Multiplayer
   is *rewarded*, not just tolerated:
   - All room members present for a beat receive shared credit — quest/
     mission progress and arc flags land on everyone, so playing together
     never wastes a run.
   - Spine beats a guest hasn't reached in their own game are marked
     **witnessed**: their own playthrough still plays the scene (witnessing
     a friend's Act-7 reveal must not spoil-skip your own Act-2 game), but
     witnessed scenes replay fast-forwardable and carry a small RP bonus.
     Fiction: you heard the story from a friend first — which is the theme.
     _(2026-11-03: `witnessed` is declared on the story record and
     defaulted, but nothing writes it yet.)_
   - **Level sync (mentor play): temporary level cap** (decided). An
     over-leveled player joining a lower-band room is constructed at the
     room's cap level for the run (restored on leave), **keeping their real
     moveset and held items**. Feasibility verified: the damage layer
     (`pmd-damage.ts`) passes `level` straight into `@smogon/calc`, which
     never validates learnsets — so capped stats with retained moves "just
     work," and damage scales down naturally with the capped level. A
     level-40 move in a level-15 body is the mentor fantasy, PMD-style.
     Remaining doc-10 detail: reward scaling for the synced-down veteran.
3. **Species display names:** keyed, English values at launch in all
   languages (§3); translated tables are later data drops.
4. **No scene-script DSL.** Staging stays TS scripts (typed, debuggable,
   testable — the shipped scripts prove the style); *content* stays in data
   modules (i18n JSON for prose, config modules for line tables, notices,
   quests). That split already gives data-driven variation where it pays.
   Revisit only if mood-template variation outgrows config.
5. **Story cast anchoring.** Leader switching and party edits never bend
   the story: the hero and Partner are recorded on the profile at creation
   (`heroRosterId`/`partnerRosterId`), story scenes stage that cast as
   cutscene actors regardless of the active party, the Partner attends
   story beats even when benched, and boss/mood dialog stays party-agnostic
   so the live leader is always valid on camera. Full rules in doc 13 §13;
   scene-level application in [doc 15](15-act-1-playout.md).

## §8 Longevity: stories as modules

Decision that supersedes the "witnessed flags vs. parallel map" question:
neither ad-hoc answer is good enough, because the real requirement is
**longevity — one day other people will author their own stories in this
game.** Every P0/P1 system choice biases toward that future:

- **Structured story state, not loose booleans.** Story persistence becomes
  a typed, arc-scoped record on the profile — per arc: beats completed,
  choices made (`{ choiceId: optionKey }`), scenes witnessed — behind a
  `StoryStateService` API (`getChoice(arcId, choiceId)`,
  `markWitnessed(arcId, sceneId)`, …). The existing flat `storyFlags` stays
  for backward compat and simple gates; new story systems read/write the
  structured record. Migration is additive, not a rewrite.
- **A story module is a contract**, and first-party content is its first
  consumer (dogfooding is the whole strategy):
  1. an **arc manifest** (id, flag namespace, prerequisites, board entry
     point, and **anchors** — which dungeon/floor/hub-station each beat
     binds to, so retro-drop beacons (doc 13 §4) and revisit triggers are
     computed, never hand-wired),
  2. **data**: quests, notices, line tables (config modules),
  3. **an i18n namespace** (`story.<arcId>.*` language packs),
  4. **scenes**: TS scripts written against the stable scene context
     (`CutsceneDirector` + `CutsceneStage` + keyed `say()` + choices +
     `StoryStateService`) — never against scene internals.
- **Not building a mod loader now.** The deliverable is discipline: if the
  Spine, `rascal`, and `nib` all ship through the same contract without
  private backdoors, third-party arcs become a packaging problem later, not
  an architecture problem.
- Doc 13 §4's structural rules (spine independent of side arcs, namespaced
  flags, board-drop entry) are the design-side half of this same decision.

## Open questions

1. Reward scaling for level-synced veterans (doc 10).
2. Story-module manifest shape — finalize when the second first-party arc
   (`rascal`) is built against it; one consumer proves nothing, two force
   honesty.

## Open items

§1's gap table is dated 2026-11-03, before Acts 2 to 4 were built (docs 68
to 71). Checked against the code on 2026-12-20, these gaps have closed since:
Keeper moods (`KeeperMood`, `keeper-scene.ts`), the graypatch's real
grayscale filter (`GraypatchWash`, `graypatch-room.ts`), the Lantern
Festival (`festival-afterglow.ts`, `lantern-dialog`), the story beacons on
the world map (`story-layer.ts`, doc 69 §9), the Vow page (#6487, doc 71)
and the bell sound (`storySfxKey('bell')`). This is what is left.

- #5348 Translated name tables for species (and ability and IQ skill)
  names (§3): every speaker is keyed, with English values in all languages.
- none (historical P1 plan item, §2 item 7; no act since doc 68 has needed
  it) Story-quest dialog as `StoryLine[]` with portraits and emotions: quest
  intros and outros are keys with the speaker typed into the line.
- none (cosmetic, "later" in §1's table; doc 68 does not plan it) The
  world-map recolor, graypatches shrinking on the dungeon-select map as
  Keepers are freed.
- none (P2 scene format, §2 item 9, tied to the eight-act Rascal beats doc
  68 re-places) A letter and mailbox panel: the square's mailbox opens the
  Gifts list, and there is no letter UI.
- none (open questions with no recorded owner answer) Reward scaling for
  level-synced veterans, and the story-module manifest shape (Open
  questions 1 and 2 above).
- none (a maintainer's CDN upload, §6) Reconciling the local
  `rescue_team_dx` fanfare sets against the CDN manifest, which lists none.
