# Base camps vs Friend Areas (owner playtest 2026-11-21)

> "I also dont understand base camps in the map browser, a lot of options are
> native home, and it has a home appearing on these many maps. but i thought
> we only did 7 maps for base camps (places where the player can live), and
> the rest belong to friend areas. but it seems thats not the case, feels like
> there is a lot of confusion in the codebase about this section."

**Short answer: the owner's model is the design, and the code had drifted.**
There are seven base camps and 57 Friend Areas. The map browser's "Base camps"
group listed 7 camps + 51 "native home" rows + `peak`, and it previewed every
one of those 51 on the plot scene. The plot scene draws the player's house, so
a house appeared on 51 Friend Areas. Nothing in play ever did that after
2026-11-05. It was the developer preview alone, kept alive by a registry
(`HOME_ZONES`) left over from three weeks when a base could stand on a friend
area.

**No design conflict.** No design doc intends more than seven livable maps
today. Doc 22's 2026-11-05 note and doc 65's header both say a base stands on
the seven camps only. The one doc line that described a house on friend areas
was a status note, not a design intent (§4). So this PR deletes the retired
layer rather than only relabeling it.

## 1. The two concepts

| | Base camp | Friend Area |
|---|---|---|
| What it is | Ground the **player** lives on: the base's terrain, house, yard, 3D camp view | Where a **recruit** lives (doc 65, Rescue Team's rule) |
| How many | 7 | 57 (Rescue Team's 58 rows minus one alternate painting) |
| Ids | `forest`, `cliff`, `cavestop`, `snow`, `canyon`, `spring`, `garden` (`CampId`, `CAMP_IDS`, `terrain-registry.ts`) | `FRIEND_AREA_SLUGS` (`shared/lib/camp-housing/camps.config.ts`) |
| Map files | `public/maps/<id>.json`, painting `feature/district/<id>.png` | `public/maps/zone-<slug>.json`, painting `feature/zone/<slug>.png` |
| Scene | `PlotScene` (and `Camp3dScene` over it) | `ZoneScene`, camp mode, from the plot's road sign |
| House | Yes | No |
| Gained by | Persian's deed, Change of Ground at Sudowoodo's | Bought at Sudowoodo's Wares, Friend Areas row |
| Design docs | doc 33 §3 (W5a), doc 22 (2026-11-05 note), doc 67 | doc 65 |

## 2. Every map id

The single source of truth is now `src/app/shared/config/maps/map-kinds.ts`
(`MAP_KINDS`), held to the disk, `CAMPS` and the priced friend areas by
`map-kinds.spec.ts`.

**Base camps (7):** `forest`, `cliff`, `cavestop`, `snow`, `canyon`, `spring`,
`garden`.

**Friend areas (57)**, as `zone-<slug>`, in Rescue Team order:
beau-plains, sky-blue-plains, sacred-field, safari, wild-plains,
ravaged-field, magnetic-quarry, thunder-meadow, turtleshell-pond,
tadpole-pond, healing-forest, mushroom-forest, transform-forest,
secretive-forest, jungle, mist-rise-forest, flyaway-forest, overgrown-forest,
energetic-forest, scorched-plains, crater, volcanic-pit, ancient-ruins,
aged-chamber-an, aged-chamber-o, furnace-desert, waterfall-lake, mystic-lake,
rub-a-dub-river, mt-deepgreen, mt-cleft, mt-moonview, mt-discipline,
darkness-ridge, rainbow-peak, peanut-swamp, poison-swamp, echo-cave,
dragon-cave, boulder-cave, cryptic-cave, decrepit-lab, power-plant,
shallow-beach, ice-floe-beach, frigid-cavern, legendary-island,
southern-island, final-island, enclosed-island, treasure-sea, deep-sea-floor,
seafloor-cave, bountiful-sea, serene-sea, deep-sea-current, stratos-lookout.

`seafloor-cave-glowing` is a zone-registry `friend-area` row with no map. It
is an alternate painting of Seafloor Cave (same `placeId`), so it is not a
58th Friend Area. The browser files it under Other and says so.

**Other (12):** the town (`square`, `north`, `south`), the six region maps
(`region-saltlight`, `region-skyreach`, `region-halfturn`,
`region-harrowfield`, `region-lastlight`, `region-observatory`, doc 68), and
three imports nothing plays (`hut`, `postoffice`, and `peak`, the PMDO camp
with no collision layer).

Besides `public/maps`, the zone registry holds 11 boss-arena paintings and
the rest of the EoS painting dump; none of those is a walkable map.

## 3. What "native home" meant in code

"Native home" / "home zone" is one idea from #945 (2026-10-15) and #2613:
**a friend area used as the base's ground**. The tutorial plot grant put a
new base on the partner's own friend area ("native" to the partner), and any
of the 51 authored friend areas could be picked through Change of Ground.

On 2026-11-05 the owner limited the base to the seven camps ("don't let us
change our camps to something that doesn't support 3d"). Saves were
migrated to the nearest camp (`sanitizeBaseTerrain`, one free re-pick), and
the picker offered `CAMPS` only. But the plot-on-friend-area layer stayed:

| Piece | What it did after 2026-11-05 |
|---|---|
| `HOME_ZONE_ROWS` (`shared/config/home-zone-rows/`, 8 batch files) | 51 rows of spawn, size and pond flag |
| `HOME_ZONE_IDS`, `HomeZoneId`, `isHomeZone`, `HOME_ZONES` (`terrain-registry.ts`) | Friend-area `TerrainDef`s, each a **plot** descriptor (`key: Scenes.Plot`) |
| `TERRAINS` = `[...CAMPS, ...HOME_ZONES]`, `terrainFor`, `getTerrain` | Let the plot scene draw any of the 51 |
| `PLOT_LIGHTING` home rows, `litPlotDescriptor`'s zone ambience | Lit a plot standing on a zone |
| `PlotScene.districtMapReady` / `onDistrictUnavailable` ("a native home is admitted only when…") and `story.home.terrain.unavailable` | Refused a zone plot that could not be stood on |
| `FRIEND_PLOT_SIGNS` (51 zone rows) | Neighbor-lot signs beside a house on a zone |
| `story.home.terrain.<zone>.blurb` (58 × 3 packs) | The picker's pitch for a zone as base ground; read by nothing |
| `home-map-acceptance.spec.ts`, six `zone-*.geometry.spec.ts`, the house checks in the seven `home-zones-*.witness.spec.ts` | Held every friend-area map to "the house, porch, yard and tent fit here" |
| Map browser `camps:<zone>` rows named "… (native home)" | **Stood the plot, and so the house, on each of the 51** |
| Zone browser "home" / "offered home" badges | Marked 51 zones as homes |

## 4. Where a house was drawn on a map that is not a base camp, and why

Only one path: Dev tools → Maps → Map browser → "Base camps" → any
"(native home)" row. Its target was `{ kind: 'camp', terrain: <zone slug> }`,
`MapPreviewService` put the slug in `MapPreviewStateService.terrain`,
`HomeTerrainService.terrainDef()` returned `terrainFor(slug)` (a
`HOME_ZONES` row), and `PlotScene` mounted the zone map with the player's
house at its `house` point. Fifty-one maps.

In play no path reached it: a base and a peer snapshot are both clamped to a
camp (`BaseTerrainId`, `sanitizeBaseTerrain`), and a Friend Area visit is
`ZoneScene`, which draws no house.

The doc text that described it, quoted in full, is doc 22's 2026-11-05
note: "The home-zone registry below still exists: Friend Areas (doc 65) walk
those zones, the developer map preview stands a plot on them, and cutscenes
use them as backgrounds." This is a description of what the code still did,
in a note whose subject is that "a base stands only on the seven camps". It
is not a design intent, so it is not a conflict. (The "cutscenes use them as
backgrounds" part is about the zone *paintings*, which this PR does not
touch.)

## 5. Every place the two concepts were mixed

**Types and tables**
- `TerrainId = CampId | HomeZoneId`: "terrain" meant both a base camp and a
  friend area.
- `CampId` / `CAMP_IDS` / `isCampId` (base camps) beside `CampSlug` /
  `CAMP_SLUGS` / `isCampSlug` / `campPrice` / `campNameKey` /
  `CAMP_PRICE_TIER` (Friend Areas). Same word, two meanings, one letter apart.
- `HOME_ZONES` ("homes" that no player could live in).
- `FRIEND_PLOT_SIGNS` / "friend plots" (doc 22 §6.4, the three neighbor lots
  beside a base) vs "Friend Areas" (doc 65). Not fixed here, see §7.

**Map browser**
- Group "Base camps" held 59 rows (7 camps, 51 native homes, `peak`).
- Group "Friend Areas" held only the 6 friend areas that had never been homes
  (`WALKABLE_NON_HOME_ZONES`), so 51 friend areas were not under Friend Areas.
- "Other" held `seafloor-cave-glowing` labeled "(friend area)".
- Group labels were English literals in the registry, not en.json keys.

**Names and words**
- Doc 65's title, "Friend Areas as base camps", and `camps.config.ts`'s header,
  from the owner's original request ("friend base camps").
- In code, "camp" for a Friend Area: `camp.owned.<slug>` (a persisted story
  flag), `CampsService`, `SaveService.buyCamp` / `campHousing`,
  `ZoneScene`'s camp mode, `camp-layout.ts`, `camp-residents.ts`,
  `story.camp.*` strings.
- `terrain-registry.ts` said of the seven camp maps: "these maps ARE the
  friend areas". True in PMDO, false in this game.
- The Friend Areas' display names live at `story.home.terrain.<slug>.name`.
- Dev-tools zone browser: "offered home" badges.
- Spec titles: "native home geometry", "a native home-zone plot after dark",
  "the friend-area home batches".

## 6. What this PR changes

- **One source of truth:** `shared/config/maps/map-kinds.ts`, `MAP_KINDS`:
  `base-camp` / `friend-area` / `other` for every file in `public/maps`, with
  `map-kinds.spec.ts` (disk, `CAMPS`, the priced friend areas, and "every
  ground the plot can draw is a base camp").
- **A house only where a player can live:** `TerrainId` is `CampId`;
  `TERRAINS` is `CAMPS`; `terrainFor` / `getTerrain` resolve camps only. The
  plot-on-friend-area layer in §3 is deleted: `home-zone-rows/`, `HOME_ZONES`
  and friends, the native-home admission and its notice string, the zone
  lighting and friend-plot sign rows, and the house-fit specs. The painted-
  hazard witnesses stay (a Friend Area visit walks the same collision), with
  their house and pond checks removed.
- **Map browser:** "Base camps (7)" is exactly `mapsOfKind('base-camp')`,
  previewed on the plot. "Friend areas (57)" is exactly
  `mapsOfKind('friend-area')`, previewed in `ZoneScene` with no house.
  `peak` and the glowing Seafloor Cave painting are under Other. Target kinds
  are `base-camp` and `friend-area` (were `camp` and `zone`). Group labels
  are `devTools.mapBrowser.group.*` keys. The zone browser's "home" badges
  are gone.
- **Names:** `CampSlug` → `FriendAreaSlug`, `CAMP_SLUGS` →
  `FRIEND_AREA_SLUGS`, `isCampSlug` → `isFriendAreaSlug`, `campPrice` →
  `friendAreaPrice`, `campNameKey` → `friendAreaNameKey`, `CAMP_PRICE_TIER` →
  `FRIEND_AREA_PRICE_TIER`, `CampPriceTier` → `FriendAreaPriceTier`. Headers
  of `terrain-registry.ts` and `camps.config.ts` say which is which.
- **Strings:** the 57 orphaned friend-area blurbs, the glowing painting's
  name and blurb, and `story.home.terrain.unavailable`, in en/es/ja
  (`i18n/translation-state.json` reconciled).

## 7. Left as it is, on purpose

- **The persisted `camp.owned.<slug>` flag** and the `story.camp.*` keys:
  renaming them is a save migration and three packs of moved strings for no
  player-visible change. The keys `story.home.terrain.<slug>.name` stay for
  the same reason (`friendAreaNameKey`'s comment says why the key is there).
- **`CampsService`, `buyCamp`, `ZoneScene`'s `camp` mode, `camp-layout.ts`:**
  a wider rename across the Friend Area feature, best done as its own PR.
- **The `house` / `sign` / `pond` points in 51 `zone-*.json` maps:** inert
  now (no scene reads them as a house), but `ZoneScene`'s resident layout
  keeps clear of every authored point, so removing them would move residents.
- **"Friend plots"** (doc 22 §6.4's neighbor lots): a third "friend" word
  next to Friend Areas, but it names a different, still-live thing.
- **The region maps** are not in the map browser at all; a row for each
  would be a separate change.
