# Pokémon forms with SpriteCollab art that players cannot get (scan, 2026-12-15)

The owner asked for this on 2026-12-14, after the Lycanroc report (#6646:
Rockruff only ever became Midday). SpriteCollab draws Lycanroc's Midnight
and Dusk forms, so the game should use them. This scan looks for every
other form that has art and that a player cannot get, and says how each
one should be reached.

This is a report. It adds no form. Lycanroc is left out, because #6646
covers it, but it is the model the other gaps are measured against
([below](#the-model-lycanroc)).

## Source and method

-   **The art** comes from SpriteCollab's `tracker.json` at
    **`522d851a31d43cc8af99e1d8bbfda2b96bf770cb`** (2025-08-25). That is the
    commit the CDN's `meta/versions.lock.json` names, and the one
    `portrait-forms.generated.ts` was generated from.
    -   Phases are SpriteCollab's: 0 incomplete, 1 exists, 2 full. The counts
        in brackets are the number of emotions or animations drawn.
    -   **What the CDN actually carries** comes from the committed fixture
        `src/testing/fixtures/sprite-sets.json`, emitted on 2026-12-05. It
        lists each sprite manifest's variants and the core animations each
        variant lacks. That column decides whether the game can draw a form.
        It differs from the tracker phase in 26 cases where the CDN holds a
        usable sheet that SpriteCollab has not marked "exists" yet (Rotom-Wash
        and -Fan, eleven Vivillon patterns, Meowth-Galar, Avalugg-Hisui, six
        Megas).
-   **The forme** a SpriteCollab form is drawn as is matched with the same
    rule `generate-portrait-forms.ts` uses, so the report and the game agree.
    The rule now lives in `scripts/lib/spritecollab-tracker.ts`, shared by both
    scripts; the generator's output is byte-identical.
-   **How a player gets the forme.** The scan reads the game's own tables:
    -   wild spawns (`dungeon-spawn-tables.generated.ts`, which the Guild
        Register's wild pool is built from);
    -   evolution (`evolution.ts`'s `HOUR_EVOLUTIONS` and the Explorers of Sky
        table, plus the Luminous Springs' regional rule, computed the way
        `regional-evolution.ts` does it);
    -   fishing;
    -   battle formes (`battle-formes.ts`);
    -   Mega stones (`pmd-mega.ts`'s rule);
    -   admin gifts (`gift-catalog.generated.ts`);
    -   Minecraft arrivals (`cobblemon-forms.generated.ts`).
-   **Starters, the partner, eggs, raids, shops, rescues and bosses** hand out
    base formes only. The one exception is Deoxys: its Meteor Cave boss
    changes formes during the fight, but a revisit recruits plain Deoxys.
    Eggs could carry the seven Alolan bases that have egg moves, but hatching
    (EG-6) is not on the client yet. So none of these is a source.
-   **Script:** `scripts/scan-sprite-variants.ts`.

    ```bash
    node --experimental-strip-types scripts/scan-sprite-variants.ts            # tracker at the CDN's commit
    node --experimental-strip-types scripts/scan-sprite-variants.ts --tracker tracker.json --json
    ```

    The output is sorted, so the same tracker always prints the same report.
    It is about 1,000 lines of Markdown, one table per group. This document
    summarizes it.

Each forme gets one **status**:

-   **play**: a source in normal play hands it out.
-   **mode only**: only Minecraft, an admin gift, or evolving something that
    is itself mode only.
-   **not reachable**: no source at all.

A fourth note, **broken**, marks a forme the game can hold but draws,
stats or moves wrongly. The two kinds of broken that matter most are
cross-cutting, and get their own [section](#defects-a-player-can-already-meet).

## Headline numbers

-   **949 named forms** across dex numbers 1–1025:
    -   426 canon forms on 193 species;
    -   522 SpriteCollab variants of its own (Altcolor, Cutscene, Alternate,
        Beta and so on), which are [out of scope](#spritecollabs-own-variants);
    -   Mega Dragonite, which SpriteCollab has not marked canon yet.
-   Of the 426 canon forms:
    -   302 have a tracker sprite, 117 of them full.
    -   **331 are on the CDN as a sprite**.
    -   93 are portrait only.
    -   229 have a shiny sprite.
-   **57 species have a female sprite** of the base form (`0000/0000/0002`).
    The game drew none of them at the time of the scan; it draws them by
    gender since 2026-12-29 ([defect B](#b-female-sprites-were-never-drawn-fixed-2026-12-29)).
-   **373 @pkmn formes** are drawn with one of the canon forms:
    -   83 are reachable in play, 48 of them Megas.
    -   227 are mode only.
    -   63 are not reachable.
    -   **166 roster formes start on Tackle**: they have no level-up learnset
        under their own id, and 160 of them already reach players
        ([defect A](#a-formes-with-no-learnset-of-their-own-start-on-tackle-and-learn-nothing)).
        The script counts 272 with the Megas, battle-only, Totem and Tera
        formes, but a body in one of those keeps its own moves.

| group                                                                        | forms | sprite in tracker | sprite on CDN | in play | mode only | not reachable        |
| ---------------------------------------------------------------------------- | ----- | ----------------- | ------------- | ------- | --------- | -------------------- |
| [Regional](#1-regional-forms)                                                | 57    | 53                | 56            | 28      | 29        | 0                    |
| [Branch evolution](#2-branch-and-inherited-evolutions)                       | 6     | 5                 | 5             | 2       | 4         | 0                    |
| [Inherited evolution](#2-branch-and-inherited-evolutions)                    | 4     | 2                 | 2             | 1       | 3         | 0                    |
| [Gender](#3-gender-differences-and-female-formes)                            | 57    | 57                | 57            | 0       | 3         | 0 (54 have no forme) |
| [Cosmetic](#4-cosmetic-forms)                                                | 91    | 72                | 83            | 0       | 89        | 2                    |
| [Wild variant](#5-wild-variants-with-their-own-stats-or-ability)             | 12    | 9                 | 9             | 0       | 12        | 0                    |
| [Event and costume](#6-event-forms-and-costumes)                             | 18    | 5                 | 5             | 0       | 18        | 0                    |
| [Held-item form](#7-held-item-forms)                                         | 47    | 46                | 47            | 0       | 44        | 3                    |
| [Out-of-battle form change](#8-out-of-battle-form-changes)                   | 25    | 14                | 16            | 3       | 22        | 0                    |
| [Battle-only form](#9-battle-only-forms)                                     | 17    | 11                | 14            | 1       | 0         | 16                   |
| [Mega and Primal](#10-mega-and-primal)                                       | 52    | 26                | 32            | 48      | 0         | 4                    |
| [Gigantamax, Eternamax](#11-gigantamax-eternamax-and-totem-deliberately-out) | 34    | 0                 | 3             | 0       | 1         | 33                   |
| [No dex forme](#12-forms-with-no-dex-forme)                                  | 64    | 59                | 59            | —       | —         | —                    |

"Forms" counts SpriteCollab forms. One form can be several formes:
Ogerpon-Wellspring and Ogerpon-Wellspring-Tera share a sheet. A form's
status is the best status among its formes.

## The model: Lycanroc

Lycanroc was fixed on 2026-12-14 (fleet #6648, merged as `b84357e62`).
Every gap below is sized against it.

1. **A small table admits the alt-forme targets.** `evolution.ts`'s
   `HOUR_EVOLUTIONS` lists them past `evolutionEdges`' rule that keeps base
   formes only:

    ```ts
    rockruff: { Lycanroc: 'day', 'Lycanroc-Dusk': 'dusk', 'Lycanroc-Midnight': 'night' },
    ```

2. **The condition comes from a system the game already has.**
   `evolution-hours.ts` reads the windows off the town sky's lighting
   keyframes.
3. **Where the main series needs something the game cannot tell apart, the
   gap is written down.** Only an Own Tempo Rockruff becomes Dusk, and the
   game has no per-Pokémon ability, so Dusk is open to any Rockruff at dusk.
4. **The Luminous Spring shows the rule** to the player.

The forme is stored as the species name (`Lycanroc-Midnight`). It already
has its own stats, types, learnset and sprite (`PORTRAIT_FORMS`), so no new
storage was needed. That is the cheap case. The gaps below are costlier
when the forme has no learnset of its own (defect A), no art on the CDN, or
needs a mechanic the game does not have.

## Defects a player can already meet

These need no new form. They break formes that Minecraft and admin gifts
already deliver. They are independent of each other and small.

### A. Formes with no learnset of their own start on Tackle and learn nothing

-   **The cause.** @pkmn keeps a cosmetic or appliance forme's moves under
    the BASE species' id. `getDefaultMoveset`
    (`entity-stats-factory.ts`) and `movesLearnedAtLevel` (`move-learn.ts`)
    read `gen.learnsets.get(<forme>)` and do not fall back.
-   **The result.** Such a forme starts on `['Tackle']` and never learns a
    move by level.
-   **Who it hits.** 166 roster formes, 160 of which Minecraft or an admin
    gift already deliver:
    -   Rotom-Heat/-Wash/-Frost/-Fan/-Mow;
    -   all 17 Arceus and 17 Silvally types;
    -   the Genesect drives;
    -   Vivillon's 17 wild patterns, Minior's six cores, Deerling's seasons,
        Burmy-Sandy and Alcremie's creams, all of which Minecraft delivers as
        species formes;
    -   Basculin-Blue-Striped, Pumpkaboo-Small and -Large, Tatsugiri-Droopy,
        Gimmighoul-Roaming;
    -   Oricorio, the Therians, Hoopa-Unbound, Zygarde-10%, Dialga- and
        Palkia-Origin.
-   **Where it does not show.** A Minecraft arrival keeps the moves it came
    with (`arrival-moves.ts`), so there it shows only when that set is empty,
    and on level-up.
-   **The fix.** Fall back to `changesFrom ?? baseSpecies`, as
    `levelUpLearnset` (`pmd-learnset.ts`) already does for the Colosseum.
    **S.**

### B. Female sprites were never drawn (fixed 2026-12-29)

-   **The cause.** `pickSpriteVariant` (`sprite-variant.ts`) filtered female
    variants out, and `SpriteVariantSource` carried no gender.
-   **The result.** The female base sprites on the CDN (57 at the scan, 61
    on 2026-12-29: Pikachu, Eevee, Wooper, Hippowdon, Unfezant...) never
    showed.
-   **The three female formes are fixed (2026-12-24).** Meowstic-F,
    Indeedee-F and Basculegion-F have their own stats and moves, and were
    drawn with the male body under a female portrait. `formeFormVariant` now
    names their variant (`'0000/0000/0002'`), so they draw and speak as
    female. Oinkologne-F speaks as female and keeps the male sprite until
    SpriteCollab draws one.
-   **The fix.** `SpriteVariant.female`, for sprites and portraits alike:
    -   A roster Pokémon is drawn by its stored `gender`.
    -   A wild one is drawn by the gender its id already gave it in battle
        (`wildFemale`), and joins with that gender. A shiny whose question
        is asked again after a reload is the exception: the parked run keeps
        no gender, so it is rolled as it joins.
    -   Another player's leader is drawn by presence `gd` (0 none, 1 male,
        2 female). In a party it needs only the new game. In Zosma the relay
        drops the key until it runs the pmd-contracts version that lists it,
        and the usual art shows until then.
    -   Bosses, outlaws, escorts and townsfolk keep the one drawing they had.
-   **The fallback.** No female art: the usual art. The coat comes before the
    gender, so a shiny with no shiny female sheet (Rhyhorn) wears the usual
    shiny. A species can have one and not the other: Pikachu has a female
    sprite and no female portrait.
-   **Not drawn.** SpriteCollab draws the male apart for a few species
    instead (sprites: Xatu and Camerupt; portraits: Seaking, Quagsire and
    Pachirisu). Those males still wear the usual art.

### C. Two base formes are drawn with another form's art

-   **Maushold.** @pkmn's base `Maushold` is the Family of Three
    (`baseForme: 'Three'`). SpriteCollab's base `0000` is the Family of Four,
    and its form `0001` is `Three`. So every Maushold is drawn as four mice,
    while Maushold-Four is right by accident.
-   **Minior.** @pkmn's base `Minior` is the Red Core with Core stats.
    SpriteCollab's base is the Meteor Form, and its `0001` is `Red`. So the
    game's Minior has Core stats and Meteor art. Wild Minior are in Meteor
    Form in the main series, so this one is arguably right.
-   **The fix.** A base-forme override in the shared matcher
    (`Maushold → 0001`), and a decision on Minior. **S.**

### D. Unown ! and ? from Minecraft

Cobblemon sends both as `unown` with `form: "!"` or `"?"`. The art is
aliased in `arrivedFormVariant`, but the arrival keeps no letter-specific
id. This is minor and only a note; the scan's id match misses them too.

## 1. Regional forms

**57 forms, 59 formes (Tauros-Paldea counts three breeds). 56 are on the
CDN; Stunfisk-Galar has no sprite.** All have their own stats, types and
learnsets, and none is broken.

-   **In play (28).**
    -   The 18 Alolan forms spawn wild in 14 dungeons: #6340, wave 1, pinned by
        `regional-form-spawns.spec.ts`.
    -   Twelve evolve from a usual form at their region's Luminous Spring:
        -   Pikachu, Exeggcute and Cubone at the Sealed Coast;
        -   Koffing and Mime Jr. at the Hollow Crown;
        -   Quilava, Dewott, Dartrix, Rufflet, Petilil, Goomy and Bergmite at the
            Spine of the Sky.
    -   Same-region steps (Vulpix-Alola → Ninetales-Alola) work at any Spring.
-   **Mode only (29):** every Galar, Hisui and Paldea form that is a first
    stage, and what evolves from it.

    | region | forms with no way in                                                                                                                                              | sprite on CDN           |
    | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
    | Galar  | Meowth, Ponyta, Rapidash, Slowpoke, Slowbro, Slowking, Farfetch'd, Corsola, Zigzagoon, Linoone, Darumaka, Darmanitan, Yamask, Stunfisk; Articuno, Zapdos, Moltres | 16 of 17 (not Stunfisk) |
    | Hisui  | Growlithe, Arcanine, Voltorb, Electrode, Qwilfish, Sneasel, Zorua, Zoroark                                                                                        | 8 of 8                  |
    | Paldea | Wooper, Tauros (Combat, Blaze, Aqua)                                                                                                                              | 4 of 4                  |

    So the regional-only evolutions are not reachable in normal play either:
    Perrserker, Sirfetch'd, Cursola, Obstagoon, Runerigus, Overqwil,
    Sneasler, Clodsire and Basculegion.

    **Correction (2026-12-29):** those nine cannot be reached by evolving, but
    each is wild in a late dungeon, and was when this was written. The plan for
    the forms themselves is
    [design doc 109](design/109-regional-forms-wave-2.md).

-   **Way in: wave 2 of #6340, the same pattern as wave 1.**
    -   Hand-placed wild rows for each first stage, in dungeons that fit the
        form: Galarian forms nearest the Hollow Crown, Hisuian ones nearest the
        Spine of the Sky, the Spring regions `regional-evolution.ts` already
        maps.
    -   Paldea has no Spring and needs none: Wooper-Paldea evolves into
        Clodsire, its own species, and Tauros-Paldea does not evolve.
    -   The Galarian birds are legendaries. The spawn generator drops those, so
        they belong with the legendary encounters (a boss, a raid), the owner's
        call.
    -   Basculin-White-Striped (section 5) belongs to the same Hisui wave,
        since Basculegion needs it.
    -   **M** for the 26 non-legendary forms; **M** again for the birds.

## 2. Branch and inherited evolutions

**10 forms.** "Branch" means the evolution itself decides the forme.
"Inherited" means the forme carries over from the pre-evolution's own form.

| forme                     | CDN sprite           | today                                                           | main series                                                                                                 | recommended way in                                                                                                                                                                  | size              |
| ------------------------- | -------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Lycanroc-Midnight, -Dusk  | yes                  | **play** (#6646)                                                | time of day                                                                                                 | done: the model                                                                                                                                                                     | —                 |
| Wormadam-Sandy            | yes                  | play: Crystal Crossing wild, from Explorers of Sky's floor list | Burmy's cloak, set by the last battle's terrain                                                             | with Burmy's cloaks (section 4): a Sandy or Trash Burmy that is female evolves into the same Wormadam. Explorers of Sky carries `burmytrash`, `wormadamtrash` in its learnset table | M, with section 4 |
| Wormadam-Trash            | yes                  | mode only                                                       | as above                                                                                                    | as above                                                                                                                                                                            | (same)            |
| Urshifu-Rapid-Strike      | yes                  | mode only                                                       | the player picks a tower in the Isle of Armor                                                               | Kubfu's evolution at the Spring offers both, as the player's choice. The game already has the Tower of Two Fists route (Mt. Travail with Kubfu, Mt. Horn with Urshifu)              | S                 |
| Toxtricity-Low-Key        | yes                  | mode only                                                       | Toxel's nature (Lonely, Bold, Relaxed, Timid, Serious, Modest, Mild, Quiet, Bashful, Calm, Gentle, Careful) | the game has no natures. **Owner's call**: leave Amped only, or a hidden per-Pokémon roll at the main series' 12-in-25 odds                                                         | S                 |
| Maushold-Four             | yes (the CDN's base) | mode only                                                       | 1 in 100 at evolution                                                                                       | a seeded 1-in-100 roll at Tandemaus's evolution, after defect C                                                                                                                     | S                 |
| Dudunsparce-Three-Segment | **no**               | mode only                                                       | 1 in 100 at evolution                                                                                       | the same roll, once SpriteCollab draws it                                                                                                                                           | S, art-blocked    |
| Gourgeist-Small, -Large   | **no**               | mode only                                                       | from Pumpkaboo's size                                                                                       | with Pumpkaboo's sizes (section 5); drawn as Average until SpriteCollab has the art                                                                                                 | S, art-blocked    |
| Gourgeist-Super           | yes                  | mode only                                                       | as above                                                                                                    | as above                                                                                                                                                                            | (same)            |

The female evolutions (Meowstic-F, Oinkologne-F, Basculegion-F) are in
section 3. Polteageist-Antique and Sinistcha-Masterpiece have no
SpriteCollab form, and look the same as their base apart from a stamp, so
there is nothing to draw.

## 3. Gender differences and female formes

**57 female sprites.**

-   **54 are pure visual differences** (Pikachu's tail, Hippowdon's color)
    with no forme. They were reachable and only drawn wrong. That was
    defect B, fixed on 2026-12-29.
-   **Three are female formes with their own stats and moves:** Meowstic-F,
    Indeedee-F and Basculegion-F. All three are mode only (admin gift,
    Minecraft).
-   **Oinkologne-F** has no SpriteCollab female sprite, so it would be drawn
    as the male until art exists.

**Way in.** Follow the game's existing gender branch: the Explorers of Sky
table already sends a male Burmy to Mothim and a female one to Wormadam
(`method: 'gender'`).

-   A female Espurr becomes Meowstic-F.
-   A female Lechonk becomes Oinkologne-F.
-   A female Basculin-White-Striped becomes Basculegion-F, once section 1's
    Hisui wave gives Basculin-White-Striped a way in.
-   A wild or recruited Indeedee rolled female is stored as Indeedee-F.

This is faithful, and invents nothing. **S** for the evolutions, plus
defect B for the art.

## 4. Cosmetic forms

**91 forms.** In @pkmn these are cosmetic formes: identical stats, and
moves kept under the base species, so defect A bites all of them. The game
holds some of them two ways today. Minecraft sends Vivillon-Polar,
Deerling-Summer, Minior-Blue and Burmy-Sandy as species formes. It sends
Unown-B, Sawsbuck's seasons, the Flabébé line's colors and Furfrou's
trims as the base species with `arrivedAs`, which only the art reads.
Nothing in normal play gives any of them.

| family                           | forms                           | CDN sprite     | main series                                                                            | recommended way in                                                                 |
| -------------------------------- | ------------------------------- | -------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Unown letters                    | 27                              | 27             | random wild letter; the Explorers games have Aged Chamber dungeons for them            | a letter rolled at spawn wherever Unown spawns                                     |
| Burmy cloaks                     | 2                               | 2              | set by the last battle's terrain                                                       | a cloak by the dungeon's terrain: sand, a building or ruins, grass                 |
| Shellos, Gastrodon East          | 2                               | 2              | east or west of Mt. Coronet. Explorers of Sky carries `shelloseast`, `gastrodoneast`   | by dungeon, East Sea in the eastern regions (owner's map call)                     |
| Deerling, Sawsbuck seasons       | 6                               | 6              | Black and White's calendar: the season moves each month                                | the season by the game clock's month, the same rule                                |
| Flabébé, Floette, Florges colors | 12                              | 12             | random wild color                                                                      | a color rolled at spawn; it evolves along                                          |
| Minior cores                     | 6                               | 6              | random core color                                                                      | a core rolled at spawn (see defect C for Meteor art)                               |
| Vivillon patterns                | 19 (2 event)                    | 19             | set by the player's region (X and Y's console region, Scarlet and Violet's spawn area) | **owner's call**: no faithful rule exists here. Fancy and Poké Ball are event-only |
| Furfrou trims                    | 9                               | **1** (Kabuki) | a groomer trims it                                                                     | art-blocked for 8 trims; a trimming service later                                  |
| Alcremie creams                  | 8 (+54 sweet mixes, section 12) | 8              | the cream from how and when it spins, the sweet from the held Sweet                    | **owner's call**; the art is complete for all 63 mixes                             |

**Storage.** Store the cosmetic form as the species forme (`Unown-B`), as
regional forms and Lycanroc are stored and as Minecraft already sends
Vivillon. Fix defect A first, and add one rule: an evolution keeps the
cosmetic form (Deerling-Summer → Sawsbuck-Summer, Flabébé-Blue →
Floette-Blue). Then retire `arrivedAs`' art-only path for these families,
so one Unown-B is one thing however it arrived.

**Size.** **M** for the spawn roll, the evolution rule and the storage
switch. Each family after that is **S**.

## 5. Wild variants with their own stats or ability

**12 forms, all mode only.**

| forme                                 | CDN sprite | main series                            | recommended way in                                                          | size |
| ------------------------------------- | ---------- | -------------------------------------- | --------------------------------------------------------------------------- | ---- |
| Basculin-Blue-Striped, -White-Striped | yes        | wild: Blue beside Red, White in Hisui  | Blue beside Basculin's rows; White in the Hisui wave (section 1)            | S    |
| Pumpkaboo-Small, -Large, -Super       | yes        | wild sizes                             | sizes rolled at spawn; evolution keeps the size (section 2)                 | S    |
| Tatsugiri-Stretchy, -Droopy           | yes        | wild forms                             | rolled at spawn                                                             | S    |
| Gimmighoul-Roaming                    | yes        | the roaming form, caught in Pokémon GO | already drawn with the Roaming art either way (`2910b71e8`). Nothing to add | —    |
| Ursaluna-Bloodmoon                    | yes        | one Scarlet and Violet DLC encounter   | an event, like section 6                                                    | S    |
| Squawkabilly-Blue, -Yellow, -White    | **no**     | wild colors                            | art-blocked: SpriteCollab has no Squawkabilly sprite at all                 | —    |

## 6. Event forms and costumes

**18 forms, all mode only:** Pikachu's eight caps and its six Cosplay
forms, Pichu-Spiky-eared, Floette-Eternal, Magearna-Original and
Zarude-Dada.

-   The main series gave these out at events or in one story, so the game's
    own event path is the faithful one: the admin gift (all but Zarude-Dada
    are giftable today) and the Register's `event` origin.
-   No new mechanic.
-   **Only 5 have a sprite** (Pikachu-Libre, Pikachu-Cosplay,
    Pichu-Spiky-eared, Floette-Eternal, Magearna-Original). The eight caps,
    the other four costumes and Zarude-Dada are portrait only. A gift of one
    today draws plain Pikachu.
-   **No ticket needed**, beyond defect A for Pikachu-Libre's moves.

## 7. Held-item forms

**47 forms, all with a CDN sprite. 44 mode only, 3 not reachable.**

-   Arceus's 17 types, from a Plate.
-   Silvally's 17, from a Memory.
-   Genesect's 4, from a Drive.
-   Ogerpon's 3 masks.
-   Giratina, Dialga and Palkia's Origin formes, from the Griseous Core and
    the Adamant and Lustrous Crystals.
-   Zacian-Crowned and Zamazenta-Crowned, from the Rusted Sword and Shield:
    not reachable, since the dex files them as battle-only and the gift
    catalog leaves those out.
-   Necrozma-Ultra, from a Z-Crystal: not reachable.

Arceus and Silvally are full sprites on the CDN: 34 finished sheets the
game cannot use.

**Way in.** In the main series a held item sets the forme, and the game
has a held-item slot. So: one rule that a body holding the item is that
forme, for the dungeon, the way `pmd-mega.ts` already swaps a leader's body.
That needs:

-   the items: 17 Plates, 17 Memories, 4 Drives, 3 Masks, 3 Origin items, the
    Rusted Sword and Shield. None is in `item-registry.ts` today.
-   the rule. This is the main series' own trigger, on a slot the game
    already has.

Necrozma-Ultra stays out: Z-Moves are not in the game. **L** for both
parts. The owner may want to stage it: Arceus first, the rule plus
17 Plates, then Silvally and Genesect on the same rule.

## 8. Out-of-battle form changes

**25 forms.**

-   **In play (3):** Deoxys's Attack, Defense and Speed, which spawn in
    Temporal Tower, from Explorers of Sky's floor list.
-   **Mode only (22):** the rest.

| forme                                 | CDN sprite | main-series trigger                                         |
| ------------------------------------- | ---------- | ----------------------------------------------------------- |
| Rotom-Heat, -Wash, -Frost, -Fan, -Mow | 5 of 5     | an appliance: Platinum's Rotom room, the Rotom Catalog      |
| Shaymin-Sky                           | yes (full) | the Gracidea, by day. Explorers of Sky carries `shayminsky` |
| Kyurem-Black, -White                  | yes        | the DNA Splicers, with Zekrom or Reshiram                   |
| Hoopa-Unbound                         | yes        | the Prison Bottle                                           |
| Landorus-, Enamorus-Therian           | yes        | the Reveal Glass                                            |
| Tornadus-, Thundurus-Therian          | **no**     | as above                                                    |
| Zygarde-10%                           | yes        | the Zygarde Cube                                            |
| Oricorio-Pom-Pom                      | yes        | a nectar                                                    |
| Oricorio-Pa'u, -Sensu                 | **no**     | a nectar                                                    |
| Keldeo-Resolute                       | **no**     | knowing Secret Sword                                        |
| Necrozma-Dusk-Mane, -Dawn-Wings       | **no**     | the N-Solarizer or N-Lunarizer, with Solgaleo or Lunala     |
| Calyrex-Ice, -Shadow                  | **no**     | the Reins of Unity, with Glastrier or Spectrier             |

**Way in.** A town use of the main series' own key item, at the Luminous
Spring or one form-change counter:

-   the Spring already shows the rule for its evolutions;
-   the roster's `forme` field (pmdRoster v15) already stores a kept forme
    for Meloetta;
-   each trigger is an item a player is given or finds, not an invented one.

Two cases need two Pokémon (Kyurem's fusion, and Necrozma's and Calyrex's
when they get art). **M** for the counter and the Rotom and Shaymin items
(art and learnsets ready, once defect A is fixed). Then **S** per trigger
with art. Kyurem's fusion is its own **M**.

## 9. Battle-only forms

**17 forms.**

-   **In play (1):** Meloetta-Pirouette, through Relic Song: the model
    `battle-formes.ts` (#2656).
-   **Not reachable (16):**
    -   Castform's three weathers;
    -   Cherrim-Sunshine (Explorers of Sky carries `cherrimsunshine`);
    -   Darmanitan-Zen, and -Galar-Zen with no art;
    -   Aegislash-Blade;
    -   Wishiwashi-School;
    -   Mimikyu-Busted;
    -   Eiscue-Noice;
    -   Morpeko-Hangry (the CDN sheet lacks Attack);
    -   Palafin-Hero;
    -   Zygarde-Complete;
    -   Terapagos-Terastal, and -Stellar with no art;
    -   Greninja-Ash, with no art.

None of these is a roster forme, so defect A does not apply: the body keeps
its moves.

**Way in.** Widen `BATTLE_FORME_TOGGLES` from a move trigger to an ability
trigger:

-   Forecast and Flower Gift on the dungeon's weather;
-   Stance Change on attacking or King's Shield;
-   Zen Mode, Schooling and Shields Down on an HP threshold;
-   Disguise on the first hit;
-   Ice Face on a physical hit;
-   Hunger Switch each turn;
-   Zero to Hero on switching back in.

Explorers of Sky already has Castform and Cherrim change with the weather,
so those two are the first and most faithful pair. Forecast does nothing in
the game today (`pmd-ability-effects.ts`).

**M** for the trigger mechanism with Castform and Cherrim. Then **S** per
ability.

## 10. Mega and Primal

**52 forms.**

-   **In play (48):** Mega Evolution in a dungeon, the leader holding a stone,
    or Rayquaza with Dragon Ascent. Megas are never a roster species, by
    design (`pmd-mega.ts`).
-   **On the CDN (32).** The 19 without a CDN sheet fall back to the base
    sprite: Venusaur, Charizard Y, Blastoise, Beedrill, Pidgeot, Pinsir,
    Gyarados, Mewtwo X, Ampharos, Scizor, Heracross, Blaziken, Swampert,
    Aggron, Salamence, Metagross, Garchomp, Abomasnow, Audino. That is known
    and art-blocked.
-   **Gaps in the CDN sheets.** Slowbro, Sceptile and Sharpedo's Mega sheets
    lack Hurt and Sleep, and Sceptile's lacks Attack too.
-   **Not reachable (4):**
    -   **Primal Kyogre and Primal Groudon.** Both have sprites. In the main
        series the Blue or Red Orb, held, triggers Primal Reversion on entering
        battle. Adding both to `pmd-mega.ts`'s table with the orbs as their
        stones is the faithful way, on the existing mechanism. **S.**
    -   **Mega Victreebel and Mega Dragonite** are Legends: Z-A Megas, which
        @pkmn marks `Future` and `pmdExists` leaves out. They wait for the dex,
        with the other Z-A Megas (none of which SpriteCollab has drawn yet).

## 11. Gigantamax, Eternamax and Totem: deliberately out

-   **34 Gigantamax and Eternamax forms.** None has a complete sprite. The CDN
    has partial sheets for Charizard, Alcremie and Eternatus, each missing
    core animations.
-   The game has no Dynamax and refuses Gmax and battle-only arrival forms
    their art (`arrivedFormVariant`).
-   **Totems** (Raticate-Alola-Totem and the others) are drawn as their usual
    form, and have no gameplay code.
-   Both stay out. Neither has a Pokémon Mystery Dungeon counterpart, and
    Dynamax would be a new mechanic.

## 12. Forms with no dex forme

| forms | what                           | note                                                                                                                                             |
| ----- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 54    | Alcremie's cream × sweet mixes | @pkmn names the 9 creams only; the sweet is not a forme there. SpriteCollab has full sprites for all 63 mixes. Part of section 4's Alcremie call |
| 1     | Arceus `Question_Mark`         | the ??? type form in Gen 4's game data, never obtainable. Not in the Gen 9 dex. Out                                                              |
| 2     | Minior `Red`, Maushold `Three` | the base-forme art swap, defect C                                                                                                                |
| 5     | Revavroom's Starmobiles        | no art at all. Out                                                                                                                               |
| 1     | Xerneas-Neutral                | the dex marks it nonstandard. Out                                                                                                                |
| 1     | Dragonite `0002`               | a SpriteCollab alternate color marked canon. Out                                                                                                 |

## SpriteCollab's own variants

The remaining **522** forms are SpriteCollab's own, not main-series forms.
Most are `Altcolor`, `Cutscene`, `Alternate` and `Beta`; there are also
`Shadow` Lugia and Mewtwo, and Rotom-Drone. They are not species forms, so
they are out of this scan.

The `Altcolor` forms are a player's choice since 2026-12-19: a Pokémon whose
species has one can wear it, picked at Chansey's desk (the colors switch in
the Team Register), and it shows in dungeons, in town and on its portrait.
217 species have one on the CDN, read off `sprite-sets.json` into
`altcolor-looks.generated.ts`; an animation an alt has no sheet for is drawn
from the base coat's sheet. Magearna's `Original` (its Original Color) joined
them on 2026-12-19 as a recolor of the same rule class: every SpriteCollab
form name is now classified in
[`audit/sprite-variants.md`](audit/sprite-variants.md), and the looks are
the names of class `look`.

Two are worth knowing about for story scenes, not for the roster:

-   `Kecleon Purple` is the purple shopkeeper brother of the Pokémon Mystery
    Dungeon games. It has a CDN sprite.
-   The 115 `Cutscene` forms are poses drawn for scenes.

## Proposed tickets

The owner picks. None is filed by this change. Sizes as above.

| #   | ticket                                                                                                | groups              | size   | depends on               |
| --- | ----------------------------------------------------------------------------------------------------- | ------------------- | ------ | ------------------------ |
| P1  | Formes with no own learnset read their base species' (`getDefaultMoveset`, `movesLearnedAtLevel`)     | defect A            | S      | —                        |
| P2  | Draw female sprites by gender (roster, wild, peers), and the female formes' bodies                    | defect B, section 3 | built  | —                        |
| P3  | Base-forme art overrides in the shared matcher (Maushold; a Minior decision)                          | defect C            | S      | —                        |
| P4  | Regional forms wave 2: Galar, Hisui and Paldea first stages in the wild (+ Basculin-White-Striped)    | section 1           | M      | —                        |
| P5  | Galarian Articuno, Zapdos and Moltres as legendary encounters                                         | section 1           | M      | owner's call on where    |
| P6  | Gender evolutions: Meowstic-F, Oinkologne-F, Basculegion-F, Indeedee-F                                | section 3           | S      | P2, P4 (for Basculegion) |
| P7  | Kubfu → Urshifu: choose the style at the Spring                                                       | section 2           | S      | —                        |
| P8  | Toxtricity-Low-Key without natures                                                                    | section 2           | S      | owner's call             |
| P9  | Cosmetic forms: spawn roll, evolution keeps the form, one storage                                     | section 4           | M      | P1                       |
| P10 | Cosmetic families on P9: Unown, Flabébé line, Minior, Deerling line, Burmy (+ Wormadam), Shellos line | sections 2, 4       | S each | P9                       |
| P11 | Wild variants: Basculin-Blue, Pumpkaboo sizes (+ Gourgeist), Tatsugiri                                | sections 2, 5       | S      | P1                       |
| P12 | 1-in-100 at evolution: Maushold-Four (and Dudunsparce once drawn)                                     | section 2           | S      | P3                       |
| P13 | Held-item formes: the rule, and Arceus's Plates                                                       | section 7           | L      | —                        |
| P14 | Held-item formes on P13: Silvally, Genesect, Ogerpon, Origin formes, Crowned                          | section 7           | M      | P13                      |
| P15 | Form-change counter: Rotom appliances, Gracidea, Reveal Glass, Prison Bottle, Zygarde Cube, nectars   | section 8           | M      | P1                       |
| P16 | Kyurem's fusion (DNA Splicers)                                                                        | section 8           | M      | P15                      |
| P17 | Ability battle formes: the trigger, with Castform and Cherrim                                         | section 9           | M      | —                        |
| P18 | Primal Reversion with the Blue and Red Orbs                                                           | section 10          | S      | —                        |

Owner's calls in them:

-   P5's place for the birds.
-   P8's rule, or none.
-   Vivillon's and Alcremie's rule (section 4).
-   Shellos's east and west map.
-   Minior's art (defect C).

P1, P3 and P18 are independent and small enough to file at once, if
wanted.

## Open items

-   none (proposed tickets P1 and P3–P18 above; the owner picks which to file. P2
    was built on 2026-12-29)
-   none (proposed by fleet job 12474 as a ticket): males SpriteCollab draws
    apart (defect B, "Not drawn")
