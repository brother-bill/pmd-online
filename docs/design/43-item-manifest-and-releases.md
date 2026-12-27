# 43 — One item manifest, a release calendar, and the art gap

_Provenance: **written by an automated job as a proposal**, not by the owner — automated
job #1147, 2026-09-23, from the owner's brief ("find where the decoration /
base-building / wardrobe / flower art work left off, know what art is missing,
and design a system to track and release items, including seasonal and future
items"). **Design only: nothing under `src/`, `libs/` or api-time changes
until the owner approves it and implementation tickets exist.** Doc 18 is
what happens when an automated job's proposal is read as a work order. Every decision
the owner has to take is marked **Decision for the owner**, with options and
a recommendation. The recommendation is a recommendation, not an approval._

Links: [doc 22](22-home-building.md) (home building, furniture as items,
§8 the placeholder as a first-class state, §9 price bands) ·
[doc 24](24-trading-and-market.md) (the Trade Post, `TRADE_RULES`, the Import
stall) · [doc 30](30-pmd-feature-gaps.md) (§3 the CDN manifests) ·
[doc 31](31-decoration-objects.md) (decoration objects, §4 tickets D1–D6, §7 the
generated art ledger) · [doc 42](42-art-backlog.md) (the D6 work order: a
prompt per stand-in, §9 landing order, §10 the next ten accessories).

> **Owner decision, 2026-12-19 (missed-work audit):** build **M1**, the
> generated item manifest, as recommended; it also answers the Dev tools
> "asset map" question. The calendar and event decisions (O-1, O-2, R-1,
> W-1, C-1..C-6) stay open. M1 landed on 2026-12-20; "M1 as built" below
> says where each piece went and how it differs from §2. The rest of this
> doc is still a proposal.

---

## M1 as built (2026-12-20)

- **The builder** is `buildItemManifest()` in
  `src/app/features/dev-tools/lib/item-manifest/item-manifest.ts`, not under
  `shared/config/catalog/` as §2.1 drew it: the prize walls, the café's
  tables and the story quests it reads are features' own, and only the last
  feature in `FEATURE_ORDER` may import them all. Its long tail of grant
  tables (yard, pond, café, rank-ups, first clears and boss drops, the dojo,
  buried loot, the coin flip, sentry duty, story quests, the tutorial, the
  garden, camp pickups, the board's "???" rewards) is `grant-tables.ts`
  beside it. Each source is read off the table the game draws from, through
  the game's own helper (`itemSources`, `dailyShopCandidates`,
  `isWaresRollCandidate`, `BOSS_DROP_POOLS`, ...), never copied.
- **The sidecar** is `src/app/shared/config/catalog/releases.ts`, as
  drawn (the folder spelled the American way): sparse, keyed `<kind>:<id>`, carrying hand-declared grant sites
  (the Plain Seed, which only a Reviser Seed leaves behind) and `retiredIn`.
- **The JSON** is `item-manifest.generated.json` beside the builder,
  written by `pnpm run generate:item-manifest` and checked by its `--check`
  in `validate:content`: 1,258 entries (517 items, 402 furniture, 216
  swatches, 75 wardrobe pieces, 48 emotes) on the day it landed, one entry
  per line. Poké is left out (it is the wallet, never a bag item).
- **The scope is every id** (O-2's option b, the shape M1 needs to answer
  "every obtainable item"). O-1 stays open in name; the sidecar plus a
  generated join is what was built, and another shape would be a change to
  this module, not a save migration.
- **The source kinds** are §2.2's with three more the game grew after it was
  written (`stall` for a dungeon Kecleon, `craft` for a recipe, `reward`
  for a deed's thank-you) and `authored` for a `releases.ts` row. `event`
  waits for the calendar (M3), so every entry's availability is `always`.
  Each source also carries `via`, the place in English words.
- **No `introducedIn` yet**: it is M2's, and R-1 is open.
- **The validators** are `item-manifest.spec.ts` (§2.3's table, less the
  two calendar rules): one entry per registry row, a source for every entry
  that is not retired, none for one that is, no source naming a thing the
  registries lack, the placeholder column equal to the art ledger's, and the
  JSON equal to the builder's output. It found one id nothing offered on
  the day it landed, the Plain Seed, whose grant is code, so it is declared
  in `releases.ts`.
- **The F3 view** is the asset map's **Catalog** tab, not the gallery's
  Placeholders tab: one row per entry with its art state, how it is owned
  and every source, filtered by kind, by source kind, "no source" or
  "missing art". The asset map's Export JSON carries it too.

## Owner summary (one page)

**Where it left off.** D1–D4 landed (#278–#281). D5 (pipeline) is partial —
the tileset fill-strip exporter and batch crop do not exist. D6 (the art
itself) has not started; doc 42 is its ready-to-run work order. **44 stand-ins**
today (39 furniture drawn as tinted rectangles + 5 animated wallpaper/floor
strips silently falling back), **3 accessories** in code with 10 more designed,
**19 flower colors** drawn as runtime tints, and **3 crops** sitting uncleaned on
the operator machine. §4 is the full list with the next action on every row.

**What is missing is not art alone — it is a place to say *when* and *how* a
thing can be had.** Five registries each describe what a thing *is*; none says
when it was released, whether it is seasonal, or whether anything in the game
actually hands it out. That last gap was already biting: **nine furniture rows
(`bell`, `bidoof_plaque`, `card_table`, `chess_table`, `fish_mount`,
`lantern_paper`, `lantern_stone`, `punching_bag`, `trophy_shelf`) declared a
prize or fishing source, were never stocked, and no code awarded them** (§1.3).
All nine are awarded now (2026-11-18): six on the Play Yard prize wall, three
as café milestones. Nothing would have caught the next one, because "where
does this come from" is not a question any one file can answer.

**What this proposes.**

1. **One item manifest** (§2): the registries stay where they are and keep
   describing what a thing *is*; one small authored file says how and when it
   is *obtainable*; a generated, checked-in `item-manifest.generated.json` is
   the join, and every consumer (market generator, placeholder audit, F3
   gallery, Wares, wiki, patch notes) reads that one view. Validators catch the
   next row like the nine above on day one.
2. **`introducedIn` is derived, not typed** (§2.5): the release version is
   minted *after* merge, so nobody can write it into a PR. It comes from the
   release tags, with the running build's own version as the answer for
   anything newer. Patch notes list new items automatically from the same diff.
3. **A season/event calendar** (§3) declared as data in `pmd-contracts` —
   the same pattern as today's daily visitor and raid week: api-time serves
   it from `GET /pmd/calendar`, and the client computes the identical answer
   offline. Owned items are **never** taken away when a window closes.
4. **The Lantern Festival as the first event** (§3.6), kept separate from
   the two story beats of the same name, which are tied to story progress
   and never to the calendar.

**Decisions for the owner** (each is expanded where it is raised):

| # | Question | Recommendation |
| --- | --- | --- |
| **O-1** | Manifest shape: registries generated from one file, or one sidecar joined with the registries? | Sidecar + generated join (§2.1) |
| **O-2** | Scope: cosmetics only, or every obtainable id including consumables? | Every id, defaulting to `always` (§2.2) |
| **O-3** | The nine unobtainable prize rows: wire them to prize tables, put them on Wares, or keep them as model-home-only showpieces? | **Done (2026-11-18):** all nine wired to prize tables (§1.3) |
| **R-1** | How `introducedIn` is produced | Derived from release tags + the build's own version (§2.5) |
| **W-1** | Are accessories earned or free? (doc 42 §10.3) | **Not decided here.** Options and what the manifest changes about them in §2.4 |
| **C-1** | Which recurring seasons exist, and on whose clock? | Events only at first. UTC, no hemispheres (§3.1) |
| **C-2** | Can the calendar be changed without a release (a DB override)? | No, not in v1. The calendar is code (§3.2) |
| **C-3** | Offline fallback. The brief says "always"; the house pattern says "compute locally" | Compute locally from the baked calendar (§3.3) |
| **C-4** | Event items: mixed into the daily Wares roll, or a pinned event shelf? | Pinned shelf, like megas and swatches (§3.4) |
| **C-5** | After the window closes, can event items still be traded, sold back, placed, re-bought? | Keep, place, trade, sell back: yes. Re-buy: only in the next window (§3.5) |
| **C-6** | When the Lantern Festival runs, and what it offers | A fixed 14-day window. The contents are the ticket's to propose (§3.6) |

**Tickets** (§5): **M1** manifest + generator + validators · **M2** `introducedIn`
ledger + "New items" in the release draft · **M3** calendar in contracts +
`GET /pmd/calendar` + client service · **M4** availability applied to Wares,
prizes and the Import stall · **O1–O3** D5 pipeline gaps (operator) · **A1–A6**
D6 batches (operator, then a code landing per batch) · **A7** ten accessories
· **A8** flower color sets · **E1** Lantern Festival content. M1 and the art
tickets run in parallel today; M3 → M4 → E1 is the event line.

---

## 1. Where it left off (verified 2026-09-23)

This restates the brief's verified research (not redone) and adds the counts
this doc's tables rest on, each taken by evaluating the registries under
`scripts/ts-extension-resolver.mjs`, the same way `generate-market-items.ts`
does.

### 1.1 The registries, and what each one knows about obtainability

| Registry | Rows | Says what it IS | Says how you GET it | Says WHEN |
| --- | --- | --- | --- | --- |
| `furniture-registry.ts` | 97 (58 with art, 39 `placeholder`, 18 `animated`) | footprint, `art`, layer, verbs, effects, tint | `source` (`wares` 82 · `loot` 4 · `prize` 8 · `fishing` 3), `shopWeight`, `floorLoot`/`lootWeight`, `size` → price band | nothing |
| `swatch-registry.ts` | 216 (8 `sheet`-shaped, 5 of those absent from the CDN) | section, atlas or sheet art, effects | `dungeonId`: cleared ⇒ on the swatch shelf, always in stock | nothing |
| `accessories.config.ts` | 3 | pixels, slot, anchor, pivot, facing rules | nothing — the wardrobe lists every entry to everyone | nothing |
| `emote-registry.ts` | 47 (`starter` 6 · `shop` 25 · `fishing` 4 · `dojo` 7 · `ledger` 5) | kind, glyph, animation chain | `EmoteSource`, a discriminated union; ownership is *derived* from facts on disk (`deriveOwnedEmotes`) | nothing |
| `item-registry.ts` | 526 ids (313 of them `furniture` category = 97 furniture + 216 swatches folded in at runtime) | effects, category, icon | `buyPrice`/`sellPrice`/`shopWeight` | nothing |
| `shop.config.ts` | — | — | `dailyShopStock()`: a seeded weighted roll per UTC day and counter; megas, swatches, emotes and the garden shelf are whole-catalog shelves | the roll's day key only |
| `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` | one `TradeRule` per registry id | — | `vaultEligible`, `band`, `refBuy`/`refSell` | nothing |

No row anywhere carries a release version, a season, a window or a retired
flag. The Kecleon Wares daily roll (`shop.config.ts`, capped by
`BALANCE.wareStockSize`) is the only rotation. The story docs have a Lantern
Festival (doc 13 §4, §6 and §10; doc 20's lantern wall) with no code behind it.

### 1.2 The art state

- **Pipeline** (the maintainers' asset workspace, `~/pokemon-assets`, not
  public): `scripts/sheet/pixelize.py`, `crop-decor.py` (no batch mode),
  `sheet.py`, `pipeline/bin/{ingest,serve-staging,diff-cdn,upload}.sh`,
  `custom/PROMPTS.md`. The D5 tileset fill-strip exporter does not exist.
  Staging == live CDN at 93 object sheets. Three crops are uncleaned in
  `custom/wip/`: `Painting_Hut`, `Garland_White`, `Window_Round`.
- **Ledger:** 44 stand-ins, generated into doc 31 §7 by
  `pnpm run audit:placeholders --write-doc` (rules in
  `shared/lib/gallery/placeholder-art.ts`, surfaced in the F3 gallery's
  Placeholders tab and the home editor's "no art yet" badge).
- **Flowers:** five species over the ten shipped bed strips, 19
  species×color pairs (`FLOWER_SPECIES_ROWS` in `flower-species.config.ts`: daisy 4, tulip 4,
  pansy 4, hibiscus 3, lily 4), all drawn as `FLOWER_COLOUR_TINT` over the
  species' strip (`garden.ts` `flowerLook()`). `flower-genetics.ts` already
  states the landing plan: "the day the recolors land the tint table becomes
  a texture table with nothing else moving."
- **Wardrobe:** 3 accessories, code-authored pixels, no CDN, no ownership.
  Doc 42 §10.2 designs ten more.

### 1.3 A finding the manifest would have caught: nine rows nobody could get

Every `source: 'prize'` furniture row, and one of the three `fishing` rows,
had `shopWeight: 0` and **no award site anywhere in `src/app`**: grepping each
id outside `furniture-registry.ts`, `model-homes.ts` and specs found nothing.
They appeared in two model homes (`model-homes.ts`), which are showcases, not
grants. All nine were also placeholders, so they had been invisible twice
over: no art to notice, and no way to get one to notice it.

All nine are awarded now. Each goes through `ItemGrantService` once, under a
deterministic grant id:

| Row | Declared source | Awarded by |
| --- | --- | --- |
| `chess_table` | prize | Play Yard prize wall, `yard-table-chess`, 30 tickets (2026-09-28) |
| `card_table` | prize | Play Yard prize wall, `yard-table-memory` (the Concentration table, `table: 'concentration'`), 18 tickets (2026-09-28) |
| `bidoof_plaque` | prize | Play Yard prize wall, `yard-piece-bidoof-plaque`, 12 tickets (2026-11-18) |
| `fish_mount` | fishing | Play Yard prize wall, `yard-piece-fish-mount`, 15 tickets (2026-11-18). The pond never stocked it (`FISHING_PRIZES` awards `aquarium`, `FISHING_JUNK` `driftwood_table`), and its registry row still says `fishing` |
| `lantern_stone` | prize | Play Yard prize wall, `yard-piece-lantern-stone`, 20 tickets (2026-11-18) |
| `punching_bag` | prize | Play Yard prize wall, `yard-piece-punching-bag`, 24 tickets (2026-11-18). Doc 42 had it as a Marowak Dojo prize; the dojo's prizes are other pieces (doc 25 §2.2) |
| `lantern_paper` | prize | café milestone `three_star_x3` (`restaurant-quests.config.ts` `MILESTONES`) |
| `trophy_shelf` | prize | café milestone `complete` |
| `bell` | prize | café milestone `complete_remix` |

The wall's rows are `YARD_PRIZES` (`features/town/config/yard-prizes.ts`), and
`yard-prizes.spec.ts` holds each to a placeable registry row that is off
Kecleon's shelf and sold nowhere else.

> **Owner's decision O-3, as it landed.** Option (a), wire each one into a
> prize table, over (b) a Wares `shopWeight` and (c) a model-home-only
> `source: 'showcase'`. The `lantern_stone` went to the yard rather than
> being held for E1 (§3.6).

---

## 2. One item manifest

### 2.1 Shape: a sidecar and a generated join, not a mega-registry

The registries are good at what they do. `furniture-registry.ts` is 1,680
lines of footprints, overhangs and verbs, each with its reasoning in a
comment; `accessories.config.ts` is pixel strings; `emote-registry.ts` is
animation fallback chains. None of that is release metadata, and none of it
belongs in one file with the others.

What they lack is one thing they all share: **how and when a thing is
obtainable**. So the proposal is three layers:

```
 what it IS                      how/when you GET it            the one view
 ─────────────                   ───────────────────           ──────────────
 furniture-registry.ts ─┐
 swatch-registry.ts     │        catalog/releases.ts          ITEM_MANIFEST
 accessories.config.ts  ├──join──  (authored, sparse)  ──────▶  (runtime, pure)
 emote-registry.ts      │        calendar (contracts, §3)            │
 item-registry.ts      ─┘        release ledger (§2.5)               ▼
                                                     item-manifest.generated.json
                                                     (checked in, drift-guarded,
                                                      read by scripts + api-time)
```

- **`shared/config/catalog/releases.ts`** (new, authored): one row per id
  that is **not** the default, carrying `availability`, `retiredIn`,
  `unlock` overrides and any extra `sources`. Most ids never appear in it.
- **`shared/config/catalog/item-manifest.ts`** (new): `buildItemManifest()`
  — a pure function that walks the five registries, normalizes each row's
  existing obtainability fields into the common shape (§2.2), applies
  `releases.ts` over it, and attaches `introducedIn` from the ledger (§2.5).
  `ITEM_MANIFEST` is its result.
- **`item-manifest.generated.json`** (new, generated by
  `pnpm run generate:item-manifest`, `--check` in `validate:content`): the
  same view serialized, for everything that must not import app source —
  node scripts, the release tagger (which reads it at two git revisions), and
  api-time through `pmd-contracts`. Same arrangement and the same drift guard
  as `market-items.generated.ts`.

> **Decision for the owner — O-1: manifest shape.**
> (a) **One authored catalog the registries are generated from.** The
> most literally "single". It either moves footprints, pixel strings and
> animation chains into one heterogeneous file, or generates TypeScript
> registries from JSON and loses the per-row reasoning comments. That is a
> large migration of ~580 rows with no behavior to show for it.
> (b) **Sidecar + generated join (above).** The registries stay the authoring
> surface for what a thing *is*. One small authored file covers obtainability,
> one generated view is what everything reads, and validators hold the join
> honest. Nothing that works today moves.
> (c) **Add the fields to each registry type separately.** Five spellings of
> "availability", no single place to ask "what is seasonal?". Rejected.
> **Recommendation: (b).** A later ticket can move `source`/`shopWeight`
> out of the furniture rows into `releases.ts` if double-typing ever bites,
> but nothing in this doc needs that.

### 2.2 The entry

```ts
/** What the manifest calls a thing. `item` = anything in ITEM_REGISTRY that is not furniture/swatch. */
type ManifestKind = 'furniture' | 'swatch' | 'accessory' | 'emote' | 'item';

/** Where it enters a save. Normalized from FurnitureSource / EmoteSource / shopWeight / floorLoot / prize tables. */
type ManifestSource =
    | 'wares'      // a Wares row: the daily roll, or a whole-catalog shelf
    | 'shop'       // the green/purple Kecleon counters (consumables, TMs, megas)
    | 'loot'       // FLOOR_LOOT_POOL / dungeon floor items
    | 'prize'      // a prize table (yard, dojo, raid, rescue)
    | 'fishing'    // FISHING_PRIZES / FISHING_JUNK
    | 'board'      // BOARD_REWARD_POOLS
    | 'starter'    // everyone has it (starter emotes, today's accessories)
    | 'derived'    // earned from a fact on disk (belt, ledger species, cleared dungeon)
    | 'event';     // only while an event is running (§3)

/** §3. `DayKey` is pmd-contracts' `YYYY-MM-DD` (UTC). */
type Availability =
    | { kind: 'always' }
    | { kind: 'season'; id: SeasonId }
    | { kind: 'event'; id: EventId }
    | { kind: 'window'; from: DayKey; to: DayKey };   // a one-off, inclusive

type ArtRef =
    | { cdn: 'objects'; key: string; animated: boolean }     // furniture, sheet swatches
    | { cdn: 'atlas'; tileset: string; variant: string }      // atlas swatches, sheet fallbacks
    | { cdn: 'item'; key: string }                            // bag icon
    | { code: 'pmd-accessories-v1' }                          // baked accessory texture
    | { sprite: 'anim' | 'portrait' | 'particle'; key: string }; // emotes

type PlaceholderState =
    | 'none'        // real art
    | 'primitive'   // furniture drawn as a labeled rectangle (doc 22 §8)
    | 'absent'      // names an objects/ key the manifest does not carry
    | 'tint';       // drawn as a runtime tint of other art (flower colors)

interface ManifestEntry {
    id: string;
    kind: ManifestKind;
    nameKey: string;
    art: readonly ArtRef[];
    placeholder: PlaceholderState;          // DERIVED from art + the objects fixture, never typed
    sources: readonly ManifestSource[];     // ≥ 1 unless retired — the validator's key rule
    priceBand: FurnitureSize | EmotePriceTier | TradeBand | null;  // a label; numbers stay in BALANCE
    availability: Availability;             // default { kind: 'always' }
    introducedIn: GameVersion | 'unreleased';   // DERIVED, §2.5
    retiredIn?: GameVersion;                // authored in releases.ts, §2.6
    unlock: UnlockRule;                     // §2.4
}
```

Three things are deliberately **not** in it:

- **Numbers.** `balance.config.ts` stays the tuning surface: price
  magnitudes, `wareStockSize`, emote prices, weights. The manifest carries
  the *band* a price comes from, so a gallery or wiki can group by it, never
  the price.
- **Anything a registry already states that the manifest would only copy.**
  `placeholder` is derived from `art` + `src/testing/fixtures/objects-manifest.json`,
  exactly as `placeholder-art.ts` derives it today. `sources` is derived from
  `FurnitureDef.source`, `EmoteSource.kind`, `shopWeight > 0`, `floorLoot`
  and membership of the prize tables. The last one is what makes §1.3
  visible: a row claiming `prize` that no prize table lists derives zero
  sources.
- **Behavior.** The manifest answers questions; `dailyShopStock`, the prize
  dialogs and api-time's Import stall still decide.

> **Decision for the owner — O-2: scope.**
> (a) Cosmetics only: furniture, swatches, accessories, emotes (363 ids).
> (b) Every obtainable id, consumables and TMs included (576 ids).
> **Recommendation: (b), with `always` as the default** so the 213
> non-furniture items cost nothing to include. A festival candy or a winter
> seed is as plausible an event item as a lantern, and a manifest that stops
> at cosmetics is the second manifest's excuse.

### 2.3 Validators (the point of having one view)

`item-manifest.spec.ts`, run in the normal unit suite:

| Rule | What it catches today |
| --- | --- |
| Every registry id has exactly one entry, and every entry names a registry id | a row added to one registry and forgotten in the join; a `releases.ts` row for a typo |
| `sources.length ≥ 1` unless `retiredIn` is set | the next row like the nine of §1.3 (all nine are awarded now, so M1 needs no allowlist for them) |
| `sources` includes `event` ⇔ `availability.kind` is `event` | an event item quietly on sale all year because nobody wrote its window |
| `availability` names a season/event the calendar declares; a `window` has `from ≤ to` | a dangling event id |
| A `retiredIn` entry is in no live source pool (Wares candidates, prize tables, loot, board pools) | a retired piece still dropping |
| `placeholder` equals `placeholder-art.ts`'s classification for the same id | the manifest and the ledger disagreeing |
| The generated JSON equals `buildItemManifest()` (the `--check` mode) | a registry edit without a regen |

The placeholder audit's own independence is kept: `audit-placeholder-art.ts`
reads the registries **as text** on purpose (its header: "the row set it
reports is derived independently of the registry it is auditing"). It should
not start reading the manifest. The equality rule above is the cross-check.

### 2.4 Unlock and ownership

Ownership differs by kind today, and the manifest should describe that, not
flatten it:

| Kind | Owned as | Unlock today |
| --- | --- | --- |
| furniture, item | instances — bag, storage, placed (`pmdHome`) | none beyond acquiring one |
| swatch | a unique purchase | `Gate { kind: 'cleared', dungeonId }` to appear on the shelf |
| emote | a set **derived** from facts on disk ∪ purchases (`deriveOwnedEmotes`) | the `EmoteSource` rule |
| accessory | **nothing** — every entry is listed to everyone | none |

`UnlockRule` reuses doc 21's `Gate` (`shared/lib/progression-gate/gate.ts`) rather
than inventing a vocabulary:

```ts
type UnlockRule =
    | { kind: 'acquire' }                  // own an instance (furniture, items)
    | { kind: 'purchase' }                 // a one-off buy (swatches, shop emotes)
    | { kind: 'gate'; gate: Gate }         // shown/earned when the Gate passes
    | { kind: 'free' };                    // everyone, always (starter emotes, today's accessories)
```

**The wardrobe question (doc 42 §10.3).** Today every accessory is `free`.
The manifest works with any answer, and the brief asks that this doc not
decide it. What it adds to the trade-off:

> **Decision for the owner — W-1: are accessories earned?**
> (a) **All free, as today.** Ten more are a config change and 30 i18n
> lines. But a *seasonal* accessory is then impossible: with no ownership,
> "available during the festival" can only mean "listed during the festival",
> and delisting it afterwards takes it off everyone who wore it. That breaks
> §3.5's never-take-away rule.
> (b) **Earned, derived from facts** — the emote model: an owned set computed
> from what is already on disk (a rank tier, a Garden Ledger species, a prize
> row, a festival participation record) ∪ an explicit purchase list, with
> the wardrobe filtering on it. The ten ship with rules such as
> `flower-crown` ← first hybrid, `crown-gold` ← rank, `bell-collar` ← yard
> prize. That needs a save field and a dialog filter, which is a real ticket
> (A7 grows from S to M).
> (c) **Mixed:** the current three and most of the ten stay `free`, and only
> event and prize accessories are earned. This is (b)'s machinery, used
> sparingly.
> Doc 42 recommended (a) for the ten, reasoning that ungating is easy and
> taking an item away is not. **This doc makes no recommendation**, as the
> brief asks. The one fact to weigh: if the Lantern Festival (§3.6) should
> ever include something *worn*, only (b) or (c) supports it.

### 2.5 `introducedIn`: derived, because nobody can type it

The release version (`YYYY.MM.DD+<sha7>`, `guidelines/workflow/release-train.md`)
is the **singularity** release commit's date and SHA. It is minted when a
release merges to `main`, which is after the item's PR merged into `develop`.
No author can know it when they write the row.

> **Corrected 2026-11-21.** The release train and its release PR are gone
> and `develop` is frozen (superseded 2026-09-29). Work merges to `main`, and a release is
> a deploy: the deploy pipeline (from `main` or `hotfix/*`) cuts the tag and its draft, and the version names
> the singularity commit being **deployed**. The argument holds unchanged:
> the version is minted after the item's PR merged, so no author can know
> it. Read option (a)'s "bot commit on `develop`" below as a commit on
> `main`, and "the train" as the deploy's cut. So a hand-authored
`introducedIn` would be a guess, and guesses in a released-items list are
worse than no list.

> **Decision for the owner — R-1: how `introducedIn` is produced.**
> (a) **Sentinel + stamp commit:** rows are authored `introducedIn: 'next'`;
> after each release a bot commit on `develop` rewrites `'next'` to the tag.
> Needs a write credential the train does not hold for pmd-online, a commit
> per release, and the deployed build still says `'next'` until the stamp
> lands.
> (b) **Derived ledger (below).** Nothing authored, nothing to forget,
> backfills itself.
> (c) **Hand-typed date.** Wrong whenever a release slips. Rejected.
> **Recommendation: (b).**

How (b) works:

1. `item-manifest.generated.json` is checked in (§2.1), so the set of ids at
   any commit is `git show <rev>:…/item-manifest.generated.json`. That is
   plain git, with no TypeScript to evaluate at old revisions.
2. `pnpm run generate:item-releases` walks pmd-online's release tags oldest
   first (`VERSION_TAG` from `scripts/patch-notes/notes.mjs`, the same
   pattern the tagger owns) and writes `item-releases.generated.json`:
   `{ [id]: firstTagContainingIt }`. Ids that pre-date the manifest's first
   release take that release's tag as a baseline. An optional backfill can
   scan the registries' text at older tags, as `audit-placeholder-art.ts`
   already does at HEAD.
3. At runtime, `introducedIn = ledger[id] ?? BuildVersionService.version()`.
   An id missing from the ledger shipped in **this** build or later, and a
   tagged build knows its own tag (`version.json`). In `ng serve` that reads
   `'dev'`, which the manifest shows as `unreleased`. The ledger can
   therefore lag a release harmlessly, and any regeneration makes it exact.

**Patch notes list new items for free.** The release tagger (singularity
`scripts/pmd-release.mjs`) already diffs the previous tag against this one
to list merged PRs. It can diff the two revisions of
`item-manifest.generated.json` the same way and append a **New items**
section to the draft GitHub Release (added ids by kind, their English name,
and the event they belong to, if any). The draft is still rewritten for
players before Sites Deployed (`sites-deployed.yml`) publishes it after the
rollout (corrected 2026-11-21: this said "the owner rewrites the draft, the
train's rule"), but nobody has to remember what was added. The generated block goes inside the draft's existing
`pmd-release:generated` hash, so an edited draft is still left alone.
Optionally, and client-only, the in-game wiki's patch-notes page could show
"new in this version" from `ITEM_MANIFEST` filtered by `introducedIn`. That
is a nice-to-have, not part of M2.

### 2.6 `retiredIn`: stop offering, never delete

`retiredIn` means "no source offers this from that version on". It **never**
means the row is deleted. Two places today *drop unknown ids* on read:
`deriveOwnedEmotes` ("a purchase of an emote a later build removed ... dropped
rather than carried"), and `home-snapshot.ts`'s `sanitizePlaced`, which returns
`null` for a `furnitureId` with no registry row. So
deleting a registry row silently takes it off every save that owns it. The
validator holds that a retired entry keeps its registry row, and the only
thing retirement changes is the source pools.

### 2.7 Who reads it

| Consumer | Reads today | Reads after M1/M4 |
| --- | --- | --- |
| `generate:market-items` → `TRADE_RULES` | `ITEM_REGISTRY` | unchanged, plus one generated `availability` per rule so api-time's Import stall can respect windows (§3.4). Prices still come from the registry. The byte-identity contract with api-time is kept by the same `--check` |
| `audit:placeholders` / doc 31 §7 | registries as text | unchanged (independence, §2.3); the manifest's `placeholder` column is held equal to it by a spec |
| F3 Asset gallery | Placeholders tab | the same tab gains `availability`, `introducedIn`, `sources` columns, and a **Catalog** filter ("event: lantern-festival", "no source", "introduced in 2026.10.…") |
| Wares (`dailyShopStock`, the shelves) | `SHOP_PRICING` + `shopWeight` | candidates filtered by `isAvailable(entry, dayKey, calendar)` before the roll; event items on their own shelf (C-4) |
| Prize dialogs (yard, pond, dojo) | their own tables | their tables, filtered by availability |
| Wiki item table | `ITEM_REGISTRY` + `describeItem` | may add "seasonal" and "since" columns from the manifest (optional) |
| Release tagger | merged PRs | + the **New items** diff (§2.5) |

---

## 3. Seasons and events

### 3.1 The calendar is data in `pmd-contracts`

The client and api-time already share one pattern for "what does today
bring": `hubVisitorForDayKey(dayKey)` and `coinPrizeForDayKey(dayKey)` are
pure functions in `@singularity/pmd-contracts`. `GET /pmd/daily` calls them
on the server, `DailyCycleService.localDay()` calls them on the device, and
"the server's answer and this device's answer are byte-identical whenever
the two agree on the day." The raid week works the same way. The calendar
should be a third instance of that pattern, not a new kind of thing:

```ts
// libs/pmd-shared/pmd-contracts/src/calendar.ts (proposed)
export interface OccasionDef {
    id: string;                          // 'lantern-festival'
    kind: 'season' | 'event';
    /** Recurring: month-day in UTC, inclusive; may wrap the year (12-20 → 01-05). */
    recurring?: { from: MonthDay; to: MonthDay };
    /** One-off: absolute UTC days, inclusive. */
    once?: { from: DayKey; to: DayKey };
    /** Story/i18n key for the name players see. */
    nameKey: string;
}
export const OCCASIONS: readonly OccasionDef[] = [ /* §3.6 */ ];
export function activeOccasions(dayKey: DayKey): readonly string[];   // sorted ids
export function isAvailable(a: Availability, dayKey: DayKey): boolean;
```

The day key is the UTC day, `utcDayKey()`, which the Wares roll, the board
and the daily already use. A window therefore opens at 00:00 UTC for
everyone at the same instant, whatever their local time.

> **Decision for the owner — C-1: which seasons exist.**
> (a) **Events only** at first. `season:` stays in the type with no rows.
> (b) Four meteorological seasons (Mar–May, …) as recurring occasions.
> "Winter" is wrong for half the southern hemisphere, and the game has no
> locale-to-hemisphere notion to fix that.
> (c) Named in-fiction seasons that are not tied to Earth's: "the
> Lantern Month", "Blossom Weeks".
> **Recommendation: (a) now, (c) if seasons are ever wanted**, because
> in-fiction seasons have no hemisphere problem.

### 3.2 Server-authoritative: `GET /pmd/calendar`

- **Route:** `GET /pmd/calendar`, `@Public()` (the calendar is not
  per-player; the README's M-F note about the missing `@Public()` on
  `/pmd/daily` is the trap to avoid), response schema in contracts:
  `{ dayKey, active: string[], upcoming: { id, from }[], calendarVersion }`.
  `calendarVersion` is a hash of `OCCASIONS`, so a client on an older build
  can tell that the server knows occasions it does not.
- **Cache:** `Cache-Control: public, max-age=3600`. The client caches the
  last answer per day key, like `DailyCycleService`, and re-asks only when
  the UTC day changes.
- **What makes it authoritative:** the server's clock decides the day
  (skewed devices and the midnight boundary, exactly as for the daily), and
  the server alone decides anything it *mints*: Import stall stock, vault
  event drops (doc 24 §2.3's "Server events (later)" row).

> **Decision for the owner — C-2: can the calendar change without a
> release?** (a) **No, v1:** `OCCASIONS` is code in contracts, so moving a
> window is a release. (b) A `PmdCalendarOverride` table (extend, cancel,
> add by id) that the endpoint merges in.
> **Recommendation: (a).** The Wares roll and the board rewards are
> byte-identity contracts between an offline client and the server
> (`board-rewards.ts`: "the client's offline board and the server's are
> byte-identical"). An override only the server knows breaks that for every
> offline player, silently. If (b) is wanted later, overrides should only
> *add* server-minted things (Import stall, vault drops) and never change
> what a client computes.

### 3.3 Offline

The brief says: the client falls back to "always" offline. This is what
that would mean in practice, next to the alternative the codebase already
uses:

> **Decision for the owner — C-3: the offline fallback.**
> (a) **`always` (the brief as written).** With no server answer, every
> event item counts as available. Nothing is ever withheld from an offline
> player. But an event's exclusivity then has a hole anyone can walk
> through: switch to airplane mode in July and the festival shelf is open.
> The Wares roll's candidate list also differs between an offline device
> and an online one on the same day, so "same stock for everyone" (doc 08
> §3) quietly stops being true.
> (b) **Compute locally from the baked calendar** — `DailyCycleService`'s
> `source: 'local'`. Offline, the device runs the same `activeOccasions(dayKey)`
> on its own clock. It gives the same answer as the server whenever the two
> clocks agree on the day, the festival is open offline exactly when it is
> open online, and it never depends on reaching a server.
> (c) Last cached server answer, then (b).
> **Recommendation: (b), with (c)'s cache as the first step.** It keeps
> what the brief is protecting: the offline player is never locked out of
> anything they *own*, and no progression gate reads the calendar (README
> "Offline" decision). It also keeps the determinism the Wares roll and the
> board rely on. (a) is simpler, and the owner may prefer generosity to
> exclusivity. If so, event items should at least stay out of the *seeded*
> rolls (C-4's shelf does this), so the offline/online divergence is
> confined to one shelf.

### 3.4 How each surface respects availability

| Surface | Rule | Why |
| --- | --- | --- |
| **Wares daily roll** (`dailyShopStock`) | candidates filtered by `isAvailable(entry.availability, dayKey)` before weighting; seed string unchanged | every client with the same calendar computes the same stock; `always` rows roll exactly as today, so no one's current stock moves on the day M4 ships unless an event is live |
| **Event shelf** (C-4) | during a window, the event's Wares items sit on a pinned shelf, whole catalog, like `megas`, swatches and emotes | see decision below |
| **Prize tables** (yard, pond, dojo) | rows with an event availability appear only in window; ticket costs unchanged | a prize wall is a catalog, so it filters like one |
| **Floor loot** | event items **never** enter `FLOOR_LOOT_POOL` in v1 | floors are shared-seed multiplayer (doc 10): a pool that changes with the date lets two peers across 00:00 UTC, or one peer offline, generate different items on the same floor. The run's pinned day key could fix that later; v1 avoids the issue |
| **Board rewards** (`BOARD_REWARD_POOLS`) | event items **never** enter the pools | the pools are "part of the determinism contract between this client and api-time". Event rewards belong to event-specific notices (a content choice for E1), not the generic pools |
| **Trade Post listings** | event items are listable whenever they are vault-eligible, in window or not (C-5) | the secondary market is what makes a limited item worth having |
| **Kecleon Import stall** (server mint) | stocks an event item only in window, computed server-side from the same contracts calendar | the server is the only minter (doc 24 §2.3) |
| **Swatch shelf** | unchanged: `dungeonId` gates it and it never rotates. An event swatch, if E1 wants one, is `availability: event` plus the existing gate | — |

> **Decision for the owner — C-4: where event items are sold.**
> (a) **Mixed into the daily roll** with a weight. A player may never see
> the festival lantern because the dice said no for fourteen days.
> (b) **A pinned event shelf** at the Wares counter for the window's
> duration: whole catalog, one tab, the festival's name on it.
> **Recommendation: (b).** The swatch shelf's header says it best: "a
> decorating decision should never be a week's wait on a dice roll." For
> something that is only on sale for two weeks a year, the dice are crueller
> still.

### 3.5 When a window closes

- **Owned items are kept, forever.** Bag, storage, placed in a room, worn,
  on the wheel. Nothing is ever deleted or delisted from a save. This is the
  rule every other decision in §3 bends around.
- Placed pieces keep drawing and keep their verbs and effects. Visitors
  (doc 22 §6) see them as normal, because the registry row is never removed
  (§2.6).
- **Recurring events re-open** next year with the same items (plus whatever
  that year adds). "Limited" means limited in time, not a one-time scarcity
  promise, unless the owner declares a `once` event.

> **Decision for the owner — C-5: after the window.**
> Keep, place, wear: yes, not negotiable here. Still open:
> **trade** on the Post (recommend **yes** — the secondary market is where a
> missed festival is made up, and it costs nothing new: vault eligibility is
> already the rule); **sell back** to Kecleon at `refSell` (recommend
> **yes**); **re-buy** at Wares outside the window (recommend **no** — that
> is what the window means).

### 3.6 The Lantern Festival, declared as the first event

There are **two different things** called the Lantern Festival, and the
calendar must only ever touch one of them:

- **Festival #1 and #2 are story beats** (doc 13: #1 after dungeon 15, #2
  before 104; doc 20's `blank-lantern` choice). They are gated on story
  progress, happen once per save, and must play for a solo offline player on
  any date (doc 20 MP-2). **The calendar never gates or schedules them.**
- **The recurring post-game festival** (doc 13's "after 15, before 104
  (+ post-game seasonal)") is the calendar event. It is decorative and
  commercial: stock, a shelf, dressing on the square.

The event itself is a single row:

```ts
// libs/pmd-shared/pmd-contracts/src/calendar.ts
{ id: 'lantern-festival', kind: 'event',
  recurring: { from: '<MM-DD>', to: '<MM-DD>' },  // C-6
  nameKey: 'story.event.lantern-festival.name' }
```

and its items are `releases.ts` rows with
`availability: { kind: 'event', id: 'lantern-festival' }` and `sources:
['event']`. The first release that contains them has their `introducedIn`
and gets a **New items** section automatically (§2.5).

A starting set for E1 to propose (not decided here):

- **The two lantern rows that already exist**, `lantern_paper` and
  `lantern_stone`, as event dressing beside the permanent routes they now
  have (a café milestone and the Play Yard wall, §1.3). They are B4 animated
  rows, and their art is already prompted in doc 42 §6.
- **A lantern string / garland wall piece** from the uncleaned
  `Garland_White` crop (§4.4), which has no row today.
- **One emote**, e.g. an `emoji` row with a 🏮 glyph (no new art: glyph
  rows need none), sold on the event shelf.
- Optional and blocked on W-1: a worn item.

Out of scope for E1: doc 20's lantern wall (`POST/GET pmd/lanterns`) is its
own server feature with its own closed-vocabulary rules. The calendar can
tell it when to open, but it is not part of this doc.

> **Decision for the owner — C-6: when the Lantern Festival runs.**
> A fixed 14-day Gregorian window, UTC, because lunar dates (Mid-Autumn,
> Obon) move every year and a moving window is a second calendar system.
> Candidates: **mid-August** (summer lantern festivals), **late September**
> (Mid-Autumn's usual span), **mid-December** (the longest nights).
> **Recommendation: a fixed 14-day window in late September**, first run in
> 2027. The 2026 window would be now, before any of M1–M4 exist.

---

## 4. The art gap inventory

Every row has one **next action**, in the order the tools run. Verbs:
**crop** = `crop-decor.py <Map> --contact`, then `--box … --name … --bg auto`
(doc 42 §2 "lift"), with the doc 42 prompt as the fallback. **generate** =
the doc 42 prompt in the named tool, then `pixelize.py` with the Object-only
palette. **recolor** = palette-swap an existing dump sheet. **export** =
the D5 exporter (does not exist yet). **code** = an agent can do it with no
operator step. Every operator row then goes `ingest.sh objects` →
`serve-staging.sh` + judge in the F3 gallery → `upload.sh --live objects` →
the code landing (doc 42 §9b). **Upload before landing**, because
`validate:content` HEAD-checks every `baseTexture`.

### 4.1 The 44 stand-ins, by doc 42 batch

**B1 — wooden core (10), doc 42 §3.** After: 34 stand-ins.

| Row | Next action | Tool | Note |
| --- | --- | --- | --- |
| `table` | generate | RD Plus 48×48 | — |
| `chair_wood` | generate | RD Plus 24×36 | `art {16,24}` |
| `chair_soft` | generate | RD Plus 24×36 | `art {16,24}` |
| `bed` | generate | RD Plus 48×72 | — |
| `bookshelf` | crop (PostOffice), else generate | crop-decor / RD Plus 24×48 | `art {16,32}` |
| `trophy_shelf` | generate | RD Plus 48×72 | `art {32,48}`; café milestone (§1.3) |
| `driftwood_table` | generate | RD Plus 48×48 | fishing junk |
| `chess_table` | generate | RD Plus 48×48 | yard prize (§1.3) |
| `card_table` | generate | RD Plus 48×48 | yard prize (§1.3) |
| `punching_bag` | generate | RD Plus 24×48 | `art {16,32}`; yard prize (§1.3) |

**B2 — underfoot and on the table (6), doc 42 §4.** After: 28.

| Row | Next action | Tool | Note |
| --- | --- | --- | --- |
| `rug_round` | generate | RD Tile 48×48 | ledger says lift; no dump source named |
| `rug_long` | generate | RD Tile 72×24 | as above |
| `cushion` | recolor a dump cushion motif, else generate | RD Plus 24×24 | floor loot |
| `floor_tiles` | crop (TownBase plaza medallion), else generate | RD Tile 48×48 | seamless |
| `vase` | generate | RD Plus 24×24 | surface layer |
| `teaset` | generate | RD Plus 24×24 | surface layer |

**B3 — the wall (7), doc 42 §5.** Crop `MenuBorder`, `InsideHut` and
`PostOffice` contact sheets first. After: 21.

| Row | Next action | Tool | Note |
| --- | --- | --- | --- |
| `painting_small` | **clean the `Painting_Hut` crop** (§4.4) | pixelize → ingest | the crop exists |
| `window` | crop, else generate | RD Plus 48×24 | the `Window_Round` crop is a 1×1 shape; see §4.4 |
| `clock` | crop (PostOffice / InsideHut), else generate | RD Plus 24×24 | — |
| `painting_large` | crop, else generate | RD Plus 48×24 | — |
| `banner` | crop (PostOffice), else generate | RD Plus 24×24 | still; sway later |
| `fish_mount` | crop, else generate | RD Plus 24×24 | yard prize (§1.3) |
| `bidoof_plaque` | generate | RD Plus 24×24 | yard prize (§1.3) |

**B4 — things that flicker (6, animated), doc 42 §6.** Each also needs an
`ANIMATED_OBJECTS` entry (code) the same day as the upload. After: 15.

| Row | Next action | Tool | Note |
| --- | --- | --- | --- |
| `candle` | generate | RD Animation 4 f @ 4 fps | floor loot |
| `lamp` | generate | RD Animation 4 f @ 4 fps | `art {16,32}` |
| `stove` | generate | RD Animation 4 f @ 6 fps | `art {32,32}` |
| `lantern_paper` | generate | RD Animation 4 f @ 4 fps | café milestone (§1.3); E1 candidate |
| `lantern_stone` | crop, else generate | RD Animation 4 f @ 4 fps | yard prize (§1.3); E1 candidate |
| `aquarium` | generate | RD Animation 6 f @ 6 fps | pond prize (the one that is awarded) |

**B5 — the yard (10), doc 42 §7.** Judge against the West terrains (doc 33).
After: 5, and every furniture row has real art.

| Row | Next action | Tool | Note |
| --- | --- | --- | --- |
| `bench` | crop (TownBase bench) | crop-decor | — |
| `crate` | generate | RD Plus 24×24 | floor loot |
| `barrel` | generate | RD Plus 24×24 | floor loot; the row the owner named |
| `mailbox` | crop, else generate | RD Plus 24×36 | — |
| `well` | crop, else generate | RD Plus 48×72 | `art {32,48}` |
| `plant_leafy` | recolor the dump's flowerpots | recolor | — |
| `plant_tall` | recolor, else generate | RD Plus 24×72 | `art {16,48}` |
| `flowerbed` | recolor, else generate | RD Plus 48×24 | the empty bed |
| `weeds` | recolor, else generate | RD Plus 24×24 | never sold |
| `bell` | generate | RD Plus 24×48 | café milestone (§1.3) |

**B6 — the five animated fill strips, doc 42 §8. Not wanted (owner,
2026-12-19, narrowed 2026-12-21, #7148 item 5):** no strip is coming. The two
walls are retired, never offered; the three floors stay offered as named
still floors that draw their dungeon's still tile. Doc 31 §7 regenerated
empty without them. The table is kept as the record of what was planned.

| Row | Next action | Source | fps |
| --- | --- | --- | --- |
| `swatch_wall_crystalglow` | **export** `Wall_CrystalCave1.None` (O1), else RD Tile fallback | crystal-cave tileset, wall fill | 6 |
| `swatch_wall_steam` | **export** `Wall_SteamCave.None` | steam-cave, wall | 8 |
| `swatch_floor_lavaflow` | **export** `Floor_MagmaCavern2.None` | magma-cavern, floor | 8 |
| `swatch_floor_shallows` | **export** `Floor_WaterfallPond.None` | waterfall-pond, floor | 6 |
| `swatch_floor_tide` | **export** `Floor_MiracleSea.None` | miracle-sea, floor | 6 |

A room that already wears one keeps its saved ref. An animated strip offered
one day is a new row in `SHEET_SWATCH_ROWS`.

### 4.2 The ten accessories (doc 42 §10.2)

| Ids | Next action | Blocked on |
| --- | --- | --- |
| `explorer-bandana`, `leaf-hat`, `snow-cap`, `flower-crown`, `guild-cap`, `crown-gold` (hats); `explorer-scarf`, `berry-necklace`, `bell-collar`, `pearl-string` (neck) | **code**: pixel strings in `ACCESSORIES`, `accessory-pose.spec.ts` count 3 → 13, 30 i18n lines, `validate:story-keys` | **W-1** only if any is earned. If all are free, it can ship today |

No CDN, no operator. This is the only art in the backlog an agent can
produce end to end.

### 4.3 Flower color sets

| Species (base row) | Colors | Next action |
| --- | --- | --- |
| daisy (`flowers_town_1`) | white, yellow, red, gold | recolor the strip per color |
| tulip (`flowers_town_3`) | white, yellow, red, purple | recolor |
| pansy (`flowers_town_4`) | white, yellow, red, blue | recolor |
| hibiscus (`flowers_tropical_1`) | white, red, orange | recolor |
| lily (`flowers_tropical_2`) | white, yellow, red, black | recolor |

**19 recolored strips**, each the same frame count as its base, keyed e.g.
`Flowers_Daisy_Blue.None`. Then **code**: `FLOWER_COLOUR_TINT` becomes a
texture table keyed by (species, color) with the tint kept as the fallback
for a pair whose strip is not on the CDN, the same fallback the sheet
swatches use. These are not in doc 31 §7's ledger (the tint is not a
"stand-in" by its rules). The manifest's `placeholder: 'tint'` state is
what makes them countable.

### 4.4 The three uncleaned crops (`custom/wip/`)

| Crop | Becomes | Next action | Note |
| --- | --- | --- | --- |
| `Painting_Hut` | `painting_small` (B3) | clean → `pixelize.py` Object-only → rename `Painting_Hut.None` into `custom/Object/` → ingest | 1×1, 24×24 |
| `Window_Round` | **a new 1×1 row `window_round`**, not the existing `window` | clean → pixelize → ingest; the code landing adds the row + 3 i18n keys | the `window` row is 2×1 (48×24) and a round pane is square. Changing an existing row's footprint would break every saved layout that has placed one, so the round window gets its own row and `window` stays on the generate path |
| `Garland_White` | **a new wall row** (e.g. `garland_white`), and an E1 candidate | clean → pixelize → ingest; row lands with E1 or on its own | no row exists; not one of the 44 |

### 4.5 What the operator pipeline still needs (D5)

| Gap | Blocks | Shape |
| --- | --- | --- |
| **Tileset fill-strip exporter** | all of B6 | input: a tileset name + `wall`/`floor`; reads that section's animated fill tile (blob index 7) across its frames from the dungeon atlas already on the CDN; writes `objects/<Wall|Floor>_<Name>.None.png` as a horizontal 24²-per-frame strip + its JSON. Must refuse (not emit a 1-frame strip) when the source fill does not animate, which is when the doc 42 §8 RD Tile prompt is used instead |
| **`crop-decor.py` batch mode** | B3's ~7 lifts, B5's bench/mailbox/well, the 3 crops | `--batch crops.tsv` with rows `map x y w h name bg`, so a session's crops are one reviewable file rather than a shell history |
| **`emit:objects-manifest` from staging** | judging a batch in tests before upload | the app script (`scripts/emit-sheet-manifest.ts`) hard-codes the live CDN URL. A `--base http://localhost:8788` flag (an **app-side**, ~10-line change) lets the fixture be emitted from `serve-staging.sh`, which is what doc 31 D5's "picking up `custom/`" needs in practice |
| Object-only palette as `pixelize.py`'s default | every generated row | D5 lists it; whether it is already done is only checkable on the operator machine. Confirm before B1 |
| (known trap) `upload.sh --size-only` | re-cut sheets of the same byte size | doc 42 §9a: use `aws s3 cp` + a purge for a same-size re-cut. A `--checksum` mode would close it; optional |

---

## 5. Ticket breakdown

Sizes: S ≤ a day of agent work, M a few, L more. "Operator" means the owner's
machine (`~/pokemon-assets`); no automated job can run it.

| Ticket | Owner of the work | Size | Depends on | Scope |
| --- | --- | --- | --- | --- |
| **M1 — Item manifest** | code (pmd-online) | M | O-1, O-2 | **Done (2026-12-20)**, see "M1 as built". `catalog/releases.ts` (empty of events), `buildItemManifest()`, `item-manifest.generated.json` + `generate:item-manifest` (`--check` in `validate:content`), `item-manifest.spec.ts` (§2.3), F3 gallery columns + Catalog filter. **No behavior change.** §1.3's nine rows are awarded already, so it needs no allowlist for them |
| **M1b — The nine prize rows** | content | S | O-3 | **Done** (2026-11-18): each is wired into a prize table (§1.3) |
| **M2 — `introducedIn` + release notes** | code (pmd-online + singularity tagger) | S–M | M1, R-1 | `generate:item-releases` over tags → `item-releases.generated.json`; runtime `ledger[id] ?? build version`; `pmd-release.mjs` appends **New items** to the draft from the manifest diff |
| **M3 — Calendar + endpoint** | api-time + contracts + client | M | C-1, C-2, C-3 | `calendar.ts` (`OCCASIONS`, `activeOccasions`, `isAvailable`) + response schema in contracts; `GET /pmd/calendar` `@Public()`, cached; client `CalendarService` on `DailyCycleService`'s pattern (server first, local compute, per-day cache). Declares no events yet |
| **M4 — Availability applied** | code (client + api-time) | M | M1, M3, C-4, C-5 | Wares candidate filter + event shelf; prize tables filter; `TRADE_RULES` gains `availability`; Import stall filters server-side; validators for "never in loot/board pools". Golden: with no events declared, every `dailyShopStock` output is unchanged (a spec over a year of day keys) |
| **O1 — D5 fill-strip exporter** | operator | M | — | §4.5; unblocks A6 |
| **O2 — Batch crop + the 3 crops** | operator | S | — | `crop-decor.py --batch`; clean `Painting_Hut`, `Window_Round`, `Garland_White` |
| **O3 — Manifest from staging** | code (pmd-online) | S | — | `emit-sheet-manifest.ts --base <url>` |
| **A1–A5 — D6 batches B1–B5** | operator, then code | S each (code half) | O2 for crop rows; M1b before B1/B3/B4/B5 ship the nine | per doc 42 §9: upload → `prop()`/`animatedProp()` + `art` + `ANIMATED_OBJECTS` → `emit:objects-manifest` → `audit:placeholders --write-doc` → bump `furniture-registry.spec.ts`'s real-row count (68/74/81/87/97) |
| **A6 — D6 batch B6** | operator | S | O1 | export + upload; the code half is only the fixture + ledger regen |
| **A7 — Ten accessories** | code | S (free) / M (earned) | W-1 | doc 42 §10.2 art + i18n; if earned, an owned-set on the save (derived, the emote model) + a wardrobe filter |
| **A8 — Flower color sets** | operator, then code | M | — | 19 recolor strips; `FLOWER_COLOUR_TINT` → texture table with tint fallback |
| **E1 — Lantern Festival** | content (+ a little code) | M | M3, M4, C-6, O-3 (lanterns), O2 (garland) | the `lantern-festival` occasion, its `releases.ts` rows, event shelf copy + i18n ×3, square dressing during the window; **never** touches the two story beats |

Parallel today, with no decision needed: **O1, O2, O3, A1–A5's generation
halves, A8.** The event line is **M3 → M4 → E1**, with M1 able to start as
soon as O-1/O-2 are answered.

---

## 6. What this doc does not do

- It changes no code, no registry, no contract, no api-time route.
- It does not decide W-1 (the brief reserves it), and it does not pick the
  Lantern Festival's items. Those belong to E1, inside whatever C-6 says.
- It does not replace doc 42. Doc 42 is still the D6 work order, prompt by
  prompt. §4 here is the index over it, plus the items doc 42 does not
  cover (flower colors, the crops, the pipeline gaps, and where the nine
  once-unobtainable rows are awarded).

## 7. Open items

This doc is still a proposal: none of M1–M4, E1, A7 or A8 was approved or
built (no item manifest, `releases.ts`, calendar or `GET /pmd/calendar`
exists on 2026-12-20). What did happen: M1b and O-3 (the nine prize rows,
2026-11-18, §1.3), and A1–A5 through doc 42 (doc 31 §7 counts 0 furniture
placeholders).

- none (owned by doc 42 §14, proposed there as a fleet ticket) A6 and O1:
  §4.1's B6, the five animated fill strips, still absent, behind D5's
  fill-strip exporter (§4.5).
- none (proposal, not approved: O-1, O-2 and R-1 are open) M1 and M2, the
  item manifest with its validators, and `introducedIn` with a New items
  section in the release draft (§2, §5).
- none (proposal, not approved: C-1 to C-6 are open) M3, M4 and E1, the
  season/event calendar, availability on Wares, prizes and the Import
  stall, and the Lantern Festival (§3, §5). Doc 92 lists E1 as waiting on
  this decision.
- none (proposal, not approved: W-1 is open) A7, doc 42 §10.2's ten
  accessories (§4.2).
- none (proposal, not approved) A8, the 19 flower color strips replacing
  the runtime petal tint (§4.3).
- none (operator tooling, proposal, not approved) O2: `crop-decor.py
  --batch` and the three uncleaned crops `Painting_Hut`, `Window_Round`,
  `Garland_White` (§4.4, §4.5). `painting_small` got art another way.
- none (built in another shape, no ticket) O3: every asset script, the
  manifest emitter included, reads `ASSET_BASE_URL`
  (`scripts/assets/asset-base.ts`), so the fixture can be emitted from a
  staging server (§4.5).

