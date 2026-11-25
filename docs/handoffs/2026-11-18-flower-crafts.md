# Flower crafts: Bouquet, Wreath, Bloom Crown, Lucky Charm, clover weeds

Owner request, 2026-11-18: "a more robust garden with fun crafted things
from flowers." This ticket wires the 'Wiring' section of
`2026-11-18-flower-craft-art.md`. The art was already live.

## What landed

| File | What |
|---|---|
| `src/testing/fixtures/objects-manifest.json` | Re-emitted: 513 sheets, the five new ones among them. |
| `shared/config/furniture-registry.ts` | `bouquet_vase`, `bouquet_wrapped` (surface pieces, `tables`), `wreath_flower`, `wreath_ribbon` (wall, `wall-art`): craft-only, 1×1, the 32² frame drawn at 16×16, size `small`. `weeds_clover`: the weeds row's twin on `Weeds_Clover.None`, `feet: 1.5`. Labels and the article. |
| `shared/config/flower-genetics.ts` | `WEEDS_CLOVER_FURNITURE_ID`, `isWeedsRow`, `LUCKY_CHARM_ITEM_ID`. |
| `shared/config/item-registry.ts` | `lucky_charm`, a `tool` (owned, never spent), tool price, Info-pane line. |
| `shared/config/craft-recipes.config.ts` | Six table recipes, all scrolls (see below). A bloom input themes its scroll like plant fiber. |
| `shared/config/accessories.config.ts`, `shared/lib/wardrobe/wardrobe-sources.ts`, `docs/art/wardrobe-src/` | The Bloom Crown (`bloom-crown`, hat, head anchor), converted with `pnpm run convert:wardrobe-art Bloom_Crown`. |
| `shared/config/balance.config.ts` | `gardenV2.luckyCharmBreedBonus: 0.03`; the weeds comment now says the clover is chosen at sprout time. |
| `shared/lib/garden/garden-tend.ts` | `carriesLuckyCharm(bag)` and `luckyCharmBonus(carried)`. |
| `shared/lib/garden/garden.ts` | `GardenRollOptions.luckyCharm` adds the bonus beside the residents and the season, under `breedChance`'s cap. Neglect's weed patch is a `weeds_clover` patch with `luckyCloverChance × cloverFactor`, drawn from its own stream. The `weeds` event carries `clover: true`. |
| `shared/lib/garden/garden-tools.ts` | `pullWeeds(room, instanceId)`: either patch; a clover patch always pays the Lucky Clover, and a plain one never does. Nothing is drawn at the pull. |
| `shared/lib/home-snapshot/placement-pose.ts` | `isGardenPiece` knows both patches. |
| `shared/lib/craft-resolver/craft-catalog.ts` | A `garden` material source: the ten blooms, the Lucky Clover, Honey. |
| `features/town/ui/dialog/crafting-dialog` | One `case 'garden'` (`story.crafting.from.garden`, "your garden"). |
| `features/home/services/garden.service.ts` | The `pullWeeds` call loses its two dropped arguments, and the roll passes `luckyCharm: carriesLuckyCharm(bag)`. |
| `public/i18n/en.json`, `i18n/translation-state.json` | Five `story.home.furniture.*` keys, `story.wardrobe.bloom-crown` and `story.crafting.from.garden`. English only. |
| `THIRD_PARTY_NOTICES.md`, `credits.generated.ts` | Rows for the five sheets and three icons; wardrobe 58 → 59. |
| `docs/art/furniture-projection-audit.json` | Rerun: 351 rows, all five new rows `ok`. |

## Recipes (all at the Crafting Table, learned from a scroll)

| Recipe | Inputs | Makes |
|---|---|---|
| `bouquet_vase` | 2 red, 2 yellow, 1 white bloom, 1 String | Vase Bouquet |
| `bouquet_wrapped` | 2 pink, 2 blue, 1 yellow bloom, 1 String | Wrapped Bouquet |
| `wreath_flower` | 2 red, 2 white, 2 blue bloom, 3 Twigs | Flower Wreath |
| `wreath_ribbon` | 3 pink, 3 blue bloom, 3 Twigs | Ribbon Wreath |
| `bloom_crown` | 4 red bloom, 2 Plant Fiber | Bloom Crown (wardrobe) |
| `lucky_charm` | 1 Lucky Clover, 1 String | Lucky Charm |

## Behavior (decided)

- **Fixed colors, not "any bloom".** A recipe input is one item id, and an
  "any of" input would mean changing the resolver and the dialog. Each look
  asks for the colors its art shows (measured on the PNGs).
- **Two looks = two rows and two recipes.** The furniture table has no
  variants.
- **Bouquets are `small`, not `decor`.** Five blooms and a String sell for
  25, and `decor` sells for 12, which breaks doc 53 §7's first invariant.
  Wreaths are `small` for the same reason.
- **The Flower Crown already existed** (`flower-crown`, fiber and twigs, its
  own PixelLab source). The new art is a different crown made of blooms. It
  became a second piece, the **Bloom Crown** (`Wear_Bloom_Crown.None.png`),
  so nobody's owned crown changes look. The old crown and its recipe are
  untouched.
- **The Lucky Charm is a `tool`.** It is owned and never spent, and a `held`
  item can never be crafted (`isNeverCraftable`). It does nothing from the
  bag. While the bag holds one at the roll, every breed and clone roll gets
  +0.03, which is less than any bonus a player works for (a Copper can, a
  Bug resident, a friend's water). The 0.6 cap still applies, and a second
  charm adds nothing.
- **The clover is chosen when the patch comes up**, so a player can see
  which patch is worth pulling. Each patch has the same odds as the old
  pull-time roll (5%, 10% in autumn). The clover draws from its own stream,
  so no weed moves. A flower that dies of thirst still leaves plain weeds:
  that path is D4's and stays the same draw for draw.

## Left for other tickets (exact)

1. **Pull verb** (v2 handoff item 3): when the `weeds` row gets
   `interact: 'pull'`, give `weeds_clover` the same verb. Both rows go
   through `garden.pullWeeds`, which already handles them.
2. **Roll narration** (`plot.scene.ts` `narrateRoll`): optional. When a
   `weeds` event has `clover: true`, a line like "A four-leaf clover came
   up in the weeds." needs a new `story.home.garden.roll.clover` key.
3. **Drawing**: nothing is needed. The clover patch is an ordinary prop row,
   drawn by its texture in 2D and as a floor decal in 3D.
4. **Market items**: `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` was
   already stale before this ticket (`validate:market-items` fails on the
   base commit too). Regenerating it adds `weeds_clover` (furniture 50 / 12,
   the weeds row's twin). The crafted pieces, the charm and the crown are
   not market rows.
5. **es / ja**: the seven new keys are English only (owner rule).
   `bloom-crown` is in `wardrobe-art.spec.ts`'s `ENGLISH_FIRST` until its
   translations land.

## Checks

`pnpm exec eslint . --no-cache`: 0 errors. Import cycles are at the ceiling
(116). Typecheck passes on all five projects, and so do
`i18n:state --check` and `validate:story-keys`. Full unit suite: 1460
files, 26,561 tests passed. e2e skipped (owner rule).
