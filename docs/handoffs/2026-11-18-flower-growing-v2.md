# Flower growing v2: rules landed, wiring to do

Owner request, 2026-11-18: "much more robust flower growing … Needing a
shovel to move a flower without picking it would be a neat mechanic. There
should be other unique and fun mechanics like that (similar to Animal
Crossing flower breeding)." Design: doc 31 §2.4. Art: 
`docs/handoffs/2026-11-18-flower-art-order.md`.

This ticket shipped the **rules** (pure, seeded, spec-covered) and the
**service verbs**. It did not touch the scene, the editor, the item or
furniture registries, the model registry, crafting, the wiki or multiplayer,
which are other tickets' files. Every verb whose item has no registry row
answers `unavailable` and changes nothing, so nothing half-works in play.

## What landed

| File | What |
|---|---|
| `shared/config/flower-species.config.ts` (new) | One row per species: colors, 27-row table, hybrid, beds and seed stock, seed row, Wild row, `firstSeed`, `stageStrip`, model slots. The tables moved here from `balance.config.ts`. |
| `shared/config/flower-genetics.ts` | `FlowerSpecies` and `FlowerColour` are now the keys of their tables; every lookup reads the rows. Item ids (`SHOVEL_ITEM_ID`, `COMPOST_ITEM_ID`, …, `bloomItemId`), the radiant mark (`RADIANT_MARK`, `lociOf`, `isGenotype`, `isRadiantGenes`). |
| `shared/config/balance.config.ts` | `BALANCE.gardenV2`: every v2 number (cans, visitors, cap, radiant, weeds, compost, helpers, seasons, seed bags). `flowerCrossPollination` is gone (it is the rows now). |
| `shared/lib/garden/garden-tend.ts` (new) | Cans, seasons, resident helpers, the breed-chance sum and cap, the radiant chain test, and the clamp for the record's v2 fields. |
| `shared/lib/garden/garden-tools.ts` (new) | Shovel transplant, picking, Compost, pulling weeds, seed bags and their gift token, can reach. |
| `shared/lib/garden/garden.ts` | The roll reads tend marks, helpers, seasons and weeds (each opt-in; off is D4 draw for draw), gives radiant seeds, sprouts weeds, leaves honey; the Ledger records radiant blooms. |
| `shared/types/records/garden.ts` | `radiant`, `tended`, `seedBags` on the record; event kinds `helped`, `weeds`, `honey`; `radiant`, `by`, `roomId` on an event. |
| `features/home/services/garden.service.ts` | `water` uses the best can and its reach; `waterForVisitor`, `transplant`, `pick`, `compost`, `pullWeeds`, `bagSeed`, `plantSeedBag`, `giveSeedBag`, `receiveSeedBag`, `seedBags`, `hasShovel`; the roll passes residents, seasons and weeds and prunes tend marks; Honey granted per room and day. |
| `features/home/view-3d/camp/camp-3d-garden.ts` | A gold ring at the feet of every radiant flower (`camp3dRadiantMarks`). |
| `scripts/validate-story-keys.ts` | Reads species and Wild rows off `flower-species.config.ts` instead of a hand list. |
| `public/i18n/en.json` | `story.home.garden.roll.{helped,weeds,honey,radiant}`, `.verb.*`, `.done.*`, `.radiant`, `.refused.*` (English only, owner rule). |

## Behavior (decided)

- **Moving a flower.** With a Shovel, a flower is dug up whole: genes,
  stage, water stamp, birth day and instance id all go with it, so a
  hybrid is never lost by rearranging. Without one, the only verb is
  **Pick**: a bloom becomes `bloom_<colour>` and the plant drops back to a
  bud (a stem that opens again after one watered day). Picking never removes
  a plant. Doc 31 said nothing on picking, so this is the decision; removing
  a plant entirely stays the editor's Store (genes lost — the Shovel keeps
  them).
- **Seed bags** take only a SEED (a grown flower moves whole instead), hold
  species and genes, cap 24, and travel as a `species:genes` token for gifts
  and trades.
- **Watering cans** are tiers: the shipped can waters one bed; a Copper can
  waters a 3×3 patch and adds 0.05 to tonight's breed chance; a Gold can
  adds 0.1 and is the radiant chain's first link. The bag's best can is used.
- **Friends** who water add 0.1 each (two at most) to that flower's chance
  tonight. The visitor never writes: the owner's client applies it.
- **Radiant** is a trait, not a color: a hybrid-genotype (`222`) bloom of a
  species that has a hybrid, watered with the Gold can, that breeds or
  clones that night gives a radiant seed 20% of the time. It rides `genes`
  as a `+` suffix (`'222+'`), the one field the wire already carries, so no
  contract change. A radiant clone stays radiant; a cross never inherits it.
  First radiant bloom of a species pays 10 Play Yard tickets, once.
- **Weeds** sprout beside a flower dry two days or more (20% a flower a
  night, one a room a night, none in winter). Pulling needs no tool and pays
  two Plant Fiber, with a 5% Lucky Clover (doubled in autumn).
- **Compost** climbs a seed, sprout or bud one stage, once a flower a day.
  It does not water.
- **Residents help, in character**: a Grass type waters the thirstiest bed a
  night (up to two residents), a Bug type pollinates (+0.05 each, up to two),
  a Combee or Vespiquen leaves Honey beside a room with four blooms (50% a
  night). A resident's watering can save a wilt.
- **Seasons**, by the game day's month: spring +0.05 breed, summer 1.5× weeds,
  autumn 2× clover, winter −0.05 breed and no weeds. Rain is unchanged.
- **The cap**: no stack of bonuses takes a roll past 0.6.
- **Cloning** (a watered bloom with no partner duplicates itself) was
  already D4's; v2 bonuses apply to it as to a cross.
- **Saves** need no RxDB bump: the garden record is free-form
  `pmdTownRecords.home.garden`, and its v2 fields are clamped on every read
  (`sanitizeGardenRecord`). A pre-v2 save comes back as the same object.

## Call-site changes for the wiring ticket (exact)

Done: 1 to 5 and 8 to 12 in `2026-11-18-flowers-v2-in-play.md`; 6 and 7
in #1517 and #1518.

1. **`features/home/scenes/plot.scene.ts`, `narrateRoll`**: after the
   wilted/died lines add
   `if (report.events.some(e => e.kind === 'weeds')) lines.push('story.home.garden.roll.weeds');`,
   a `helped` line (`roll.helped` with `{ name: <display name of event.by> }`),
   `if (report.events.some(e => e.kind === 'honey')) lines.push('story.home.garden.roll.honey');`,
   and `if (report.firstRadiant?.length) lines.push('story.home.garden.roll.radiant');`.
2. **Walk-up verbs** (`features/home/lib/home-interact.ts` +
   `plot.scene.ts`'s water handler near `this.garden.water(...)`): on a
   flower bed offer, in order, **Water** (today), **Pick** when its stage is
   `bloom` (`garden.pick`), **Dig up** when `garden.hasShovel()`
   (`garden.transplant`, target cell from the editor-style cursor) or **Put
   in a seed bag** on a seed (`garden.bagSeed`), and **Compost** when the bag
   holds Compost (`garden.compost`). Labels are
   `story.home.garden.verb.*`, success lines `story.home.garden.done.*`,
   refusals `story.home.garden.refused.<reason>` (a placement reason uses
   `story.home.editor.blocked.<reason>`). The refusal key is built from a
   union, so register `'story.home.garden.refused.*'` in
   `src/app/i18n-keys.spec.ts`'s `FAMILIES` when the scene builds it.
3. **Weeds row** (`shared/config/furniture-registry.ts`, `prop('weeds', …)`):
   add an `interact` verb (`'pull'`) and its `HOME_INTERACT` row
   (`story.home.garden.verb.pull`), handled by `garden.pullWeeds`.
4. **Editor lift** (`features/home/services/home-editor.store.ts`, `lift()`):
   when `isFlowerRow(target.furnitureId)` and the bag has no Shovel, refuse
   with `story.home.garden.refused.no-shovel` and do not lift. With a Shovel
   the existing lift already keeps the state, which IS the transplant. The
   store needs the bag's Shovel as a signal (it is sync).
5. **A friend's water** (`features/multiplayer`): a party message from a
   visitor, `{ roomId, instanceId }`, through a new `parse*` validator in
   `lib/parse.ts`; the owner's client calls
   `garden.waterForVisitor(roomId, instanceId, peerId)`. Let the `water`
   verb past `visitorRefusal` for a visitor holding a can, and have it send
   the message instead of writing.
6. **Item rows** (`shared/config/item-registry.ts`): `bloom_white`,
   `bloom_yellow`, `bloom_red`, `bloom_orange`, `bloom_gold`, `bloom_purple`,
   `bloom_blue`, `bloom_black` (and `bloom_pink`, `bloom_green` with the new
   colors), `compost`, `lucky_clover`, `honey` (materials), and the tools
   `watering_can_copper` and `watering_can_gold` (on `gardenShelf()` after the
   plain can, or crafted). The service starts granting each the moment its
   row exists.
7. **Crafting recipes** (the crafting ticket, `craft-recipes.config.ts`):
   - Bouquet (decor): 5 blooms of any colors + 1 String.
   - Flower Crown (wardrobe): 4 blooms + 2 Plant Fiber.
   - Wreath (wall decor): 6 blooms + 3 Twigs.
   - Compost: 3 Plant Fiber + 1 berry (a fishing junk berry or any).
   - Copper Watering Can: Watering Can + 3 Copper Ore + Hammer.
   - Gold Watering Can: Copper Watering Can + 2 Gold Nugget + Hammer.
   - Lucky Charm (a trinket): 1 Lucky Clover + 1 String.
   Blooms are by color so a recipe can ask for "3 red blooms".
8. **2D drawing** (`features/home/scenes/placed-props.ts`): draw a sparkle
   when `FlowerLook.radiant`, and draw `row.stageStrip` (base, then tinted
   petals, frame `FLOWER_STRIP_FRAMES.indexOf(stage)`) when a row has one.
9. **3D drawing** (`features/home/view-3d/camp/camp-3d-props.ts`): in the
   `swapIn` callback, tint the model's `petals` mesh with `flower.tint` and
   pose its `head` node for bud and wilted (art order §3); draw one plant per
   footprint cell for a 2×2 bed. Slot consolidation in `model-registry.ts`
   (`flower_seed`, `flower_sprout`, `flower_<species>_bloom`) changes
   `flowerModelId` and the rows' `models` together.
10. **Team Log Ledger** (`features/story/ui/dialog/team-log-dialog`): show
    `rec.radiant` per species (a "Radiant" mark, `story.home.garden.radiant`,
    in words, not color alone) and a seed bag list.
11. **Wiki** (`features/wiki/wiki.content.ts`): it reads `FLOWER_SPECIES_DEFS`
    and still compiles. Add the v2 mechanics to the garden page (typed
    English).
12. **Dev tools** (`debug-garden-panel`): grant a Shovel, Compost and the
    two cans; plant a `222` daisy for the radiant chain.

## The e2e spec

`e2e/tests/garden-breeding.spec.ts` needs no change. Its assumptions still
hold: the plain can still waters one bed, so the second `waterFlower` on the
same flower is still `already-watered`; a seed's genes still match
`/^[0-2]{3}$/` (radiant needs a Gold can and a `222` parent); no residents
live on the test plot, so nobody else waters; seasons only raise or lower
the chance and the spec waits on nights, not one roll. `gardenState()` gained
a `radiant` field, which the spec does not read. One thing to watch: a weed
patch can now appear beside a flower left dry two nights, which takes a free
cell; the spec waters both parents every night, so it should not.

## Wire and old clients

No contract change: `HomePlacementSchema.state.genes` is `z.string().max(8)`,
and `'222+'` is 4 characters. A client from before v2 refuses `'222+'` in its
sanitizer and draws that one bed as plain furniture, which is the safe
direction.
