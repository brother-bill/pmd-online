# 65 — Friend Areas (where your Pokémon live)

> **Words (2026-11-21).** This doc was titled "Friend Areas as base camps",
> after the owner's request, and below it calls a Friend Area a "camp". It is
> not one of the seven **base camps** a player's own base stands on (doc 33
> §3, doc 22). In code a Friend Area is `FriendAreaSlug` /
> `FRIEND_AREA_SLUGS`, and every map's kind is
> `shared/config/maps/map-kinds.ts` (audit:
> `records/audit/2026-11-21-base-camps-vs-friend-areas.md`).

**Status 2026-10-26: built, every camp walkable** (owner request, polish lane `basecamp`).

> "Base camps should be visitable, and pokemon you have should populate them.
> But you need to buy the friend base camps. Your pokemon will ask you to get
> them a habitat so you can use them (you can still recruit pokemon even if
> you dont have their base camp, but they cant come along with you on
> adventures until they have a place to live)."

This is Rescue Team's Friend Areas rule, on the 57 friend-area paintings the
game already ships as zones (doc 61, the zone registry).

**A Friend Area is a home for your Pokémon, not ground for your base**
(owner, 2026-11-05). The base stands only on the seven camps, which have a
3D view (doc 67), and Change of Ground offers only those. A base that stood
on a friend-area zone before is moved to the camp most like it, and gets one
free Change of Ground (doc 22's 2026-11-05 note).

## 1. Habitats

Every species lives in exactly one Friend Area: `habitatOf(species)` in
`shared/lib/camp-housing/camp-housing.ts`, which is `friendAreaFor()` (doc 33 §3):

1. the Rescue Team row for the species (`RT_FRIEND_AREA_BY_SPECIES`, all 386
   originals plus the Unown forms, from the game's own table);
2. else its evolution ancestors' row (a later evolution of an RT family lives
   with its family: Leafeon in Transform Forest with Eevee);
3. else the base ancestor's primary type (`TYPE_FALLBACK_ZONE`).

`camps.config.spec.ts` fails if any species in `SPECIES_CATALOG` (dex 1–1025,
every forme) lands outside the 57 priced camps, and if the camp list and the
two tables ever disagree.

## 2. Prices

`BALANCE.camps.price`, by tier (`FRIEND_AREA_PRICE_TIER` in
`shared/lib/camp-housing/camps.config.ts`):

| Tier | Price | Camps |
|---|---|---|
| meadow | 600 | 17 — the plains, ponds, woods, river, swamp and beach most early recruits come from |
| wild | 1,500 | 21 — mountains, caves, the volcano foot, beaches, the open sea |
| remote | 3,200 | 7 — Ancient Ruins, the two Aged Chambers, Mystic Lake, Mt. Moonview, Dragon Cave, Deep Sea Floor |
| legendary | 8,000 | 12 — one-to-three-legendary camps (the trophy shelf) |

For scale: the cabin deed is 3,500, the next deeds 9,000/20,000/45,000, and a
Change of Ground 5,000. The first camp is a run or two away; a legendary camp
is a goal.

**Free camps.** The starters always have a home: the hero, the Partner and
every quiz-retake starter are *housed by definition*, and their own habitats
are granted for free (on every ledger pass, so an evolution into another
habitat still has a camp to visit).

## 3. The rule

- **Recruiting never changes.** A recruit with no camp is kept, in storage.
- **Joining the party needs a home.** `SaveService.moveToParty` and
  `setLeader` refuse a homeless storage member; `addToRoster` sends a homeless
  recruit to storage even with the ally slot open (callers that name no
  origin — legacy and test paths — keep the old placement).
- **Nobody is benched.** A Pokémon already in the party is never removed: the
  gate is on joining only. The dungeon's leader/ally swap is untouched.
- **The Register says why.** A homeless member's cell is grayed, its name
  ends "needs a home in Boulder Cave", Join and Make leader are soft-disabled
  with the hint "Needs a home: buy Boulder Cave (1500 Poké)", and the detail
  pane says the same.
- **It asks once.** On a quiet hub entry (no story beat, no team-name
  prompt), the newest homeless recruit that has not asked yet speaks, with its
  portrait: where it used to live, and that it could come along if it had a
  place there; a narrator line names the camp, the shop and the price. It is
  marked as asked before it speaks, so it never asks twice.
- **Who is waiting** is listed at the top of the Friend Areas list, and each
  camp's row says who wants it.

## 4. Where ownership lives, and the save migration

An owned camp is a story flag, `camp.owned.<slug>`, on the profile. The
purchase is one profile write (money and flag together), so it cannot charge
without granting or grant without charging. `storyFlags` is already a
`record<string, boolean>` in the cloud blob (pmd-contracts), so this needs no
contracts change, no api-time deploy and no RxDB version bump.

**Grandfathering.** Existing saves get a one-time **ledger pass**
(`planCampLedger`, run by `SaveService.ensureCampLedger`):

- every current party member's habitat is granted, so nobody who could
  adventure yesterday is benched today;
- the starters' habitats are granted;
- every Pokémon it leaves homeless (an old save's storage box) is marked as
  having asked already, so a save with 200 resting Pokémon does not open on
  200 pleas — they are still listed as waiting;
- `camp.ledger` is stamped, and the pass never grandfathers again.

It runs on hub entry (next to `healGrantedPlot`, the same lazy-backfill
pattern) and before every housing check, so no path sees a save that has not
had it. An RxDB migration strategy was not used: every one in this codebase is
an identity step, they run per collection, and this pass reads the roster to
write the profile.

## 5. Visiting a camp

The plot's road sign now asks *Friend Areas / Visit a friend's home / Stay
here*. Friend Areas opens the list of owned camps; choosing one walks into
the zone painting in **camp mode** (`ZoneScene` with `camp: true`):

- **Residents** are the resting Pokémon whose habitat it is (not in the
  party, not living in the house), newest first, at most
  `BALANCE.camps.residentsShown` (10).
- **Where they stand** (`features/home/lib/camps/camp-layout.ts`): the map's own
  collision is flooded from the arrival with the walker's own 16×16 feet box,
  so a resident stands only where the player could stand and walk up to it.
  It also keeps clear of the painting's top edge (no clipped heads), the
  arrival spot, the road's mouth and every authored point, and residents keep
  apart from each other. `camp-layout.spec.ts` checks this on every shipped
  camp map.
- **What they do**: idle; stroll within `wanderRadiusPx` of their spot along
  straight walks that never leave walkable ground; about one in four sleeps
  (its PMDCollab sleep pose, with the square sleeper's drifting "zzZ"); now and
  then one says a line in a speech bubble, turning to a neighbor if one is
  near.
- **Talking**: `[E]` on a resident wakes it and turns it to you. It greets
  you with its portrait, then asks "Are we going somewhere?" — *Join the team*
  (ally slot open) or *Swap in for <ally>*, or *Stay here*. Joining leaves the
  camp with you; a swapped ally goes to rest in its own camp.
- **The road out** returns to the plot, at the sign.

Every camp has a map. The last five (2026-10-26, a second commit after
the first PR) were painted as water, lava or cloud, so their ground was
authored by hand over the painting (a mask from the painting's colors plus drawn shapes,
then `pnpm run author:zone-collision <slug> --mask`), each with a `spawn` and
a `square` exit at the bottom of the painting:

| Camp | Walkable ground |
|---|---|
| Tadpole Pond | The grass ring round the upper pond, its side banks, the four big lily pads, the stepping stumps between them and the dirt path in |
| Volcanic Pit | The rock floor on both sides, round the boulders and clear of every lavafall and its pool; the stone lid over the pit is not reachable (the trench round it is a drop) |
| Mystic Lake | The open water (its residents swim, as on the sea camps), clear of the coral and the glowing rocks |
| Rainbow Peak | The stair up the cliff and Ho-Oh's summit, nothing on the clouds |
| Stratos Lookout | The cloud column up to the lookout and the cloud floor below it |

A map can mark `keep-clear` points (Stations layer): the ground stays
walkable, but no resident stands within the station clearance of one.
Tadpole Pond marks its stepping stumps and Rainbow Peak its stair, so
residents stand on the pads and the summit and never block the only way up.

Nothing a resident draws goes past the painting (owner art bar, 2026-10-26):

- **Its frames.** Each resident's reach is read off its sheet's manifest:
  half its widest frame across and half its tallest above and below, over
  every animation it plays (Idle, Walk, its sleep pose), so a tail or a
  long body lying down counts. The camp is cast biggest first, each only
  where that whole box is on the painting (`campCast`), and its strolls
  stay there. A resident the ground has no room for is not shown rather
  than cut off, and every camp has room for its largest resident.
- **Its bubble.** A chat bubble slides along the painting to stay on it
  (`createSpeechBubble`'s `bounds`, for a painting narrower than the view),
  and only a resident with room for it over its head speaks
  (`campBubbleFits`).
- **Its "zzZ".** A resident sleeps only where its letters stay on.

**Waterfall Lake's water** (2026-10-26, owner art bar). The zone's walkable
ground is a grass strip under the painting's top edge, and the obstacles
layer closes the whole lake. The map carries a second, camp-only layer,
`Camp water`: rects over the open water (not the waterfall, the cliffs or
the banks), read as `DistrictMapData.campWater`. It is not collision and the
native home zone never reads it, so the zone walks exactly as before.

On a camp visit a swimmer (a Water type, or anything native to the camp:
`campSwims`, so Gyarados, Magikarp, Feebas and Milotic) stands out in that
water and only there (`campOpenWater`):

- **Its body over the water.** What it really draws (`residentBody`: the
  sheets' opaque pixels, not the padded frame; Gyarados' 88×128 frame holds
  an 88×73 body), and its feet, lie wholly over `Camp water`: never on a
  cliff, a bank or the grass.
- **Apart.** No swimmer's body overlaps another resident's, the player's at
  the arrival, or (as it strolls) a neighbor's; a chat bubble is said only
  where it lands on nobody.
- **Seen.** The camera looks out over the lake (`campLooksDown`: it keeps
  the player `CAMP_LOOK_MARGIN`, 56px, under the view's top rather than
  centered), and a swimmer stands only inside what it then shows from the
  shore (`campShoreView`, from the real camera's window at mount).
- **Talkable from the shore.** Each swimmer gets its own shore point
  (`campShorePoint`: the nearest ground the player reaches, 24px from any
  other resident's), and its walk-up prompt fires there, its label over the
  player (`DistrictPromptTarget.onPlayer`; labels are kept on the painting
  on a camp visit). One with no free shore point left is not shown.

On a desktop screen that fits two Gyarados; a full camp shows at least
four residents spread across the lake (the spec checks desktop, tablet and
phone shapes).

`camp-layout.spec.ts` stands every camp's largest possible resident (of
the species that live there, by the real frame sizes in
`sprite-frame-sizes.json`) and checks its frames, strolls and bubble against
the painting.

Leaving a camp for the square or a dungeon evicts the residents' atlases
while the camp still draws for a frame; the residents are taken down the
moment their atlas goes, so none steps its animation onto a destroyed frame
(the `sourceSize` crash). `camp-residents.spec.ts` unloads a mounted camp's
sheet and fails without that.

## 6. Buying

Sudowoodo's Wares, Ground shelf: a **Friend Areas** row beside Change of
Ground. Its *Browse* action opens the Friend Areas list in shop mode: every
camp, wanted ones first, then by price, each with who is waiting or who lives
there. Buying asks first, with the focus on *Not now* (the money rule), and
says who can now come along.

## Code

| Piece | Where |
|---|---|
| Prices, tiers, camps without a map | `shared/lib/camp-housing/camps.config.ts`, `BALANCE.camps` |
| Housing, the ledger pass, the plea order | `shared/lib/camp-housing/camp-housing.ts` |
| Resident layout and strolls | `features/home/lib/camps/camp-layout.ts` |
| Gate, purchase, ledger | `SaveService` (`campHousing`, `buyCamp`, `ensureCampLedger`) |
| Camps by resident | `features/home/services/camps.service.ts` |
| Friend Areas list | `features/town/ui/dialog/friend-areas-dialog/` |
| Camp scene | `features/town/scenes/zone/zone.scene.ts` (camp mode), `camp-residents.ts` |
| The plea | `HubWorldScene.maybeAskForHome` |
| e2e journey | `e2e/tests/base-camps.spec.ts` |

## 7. Open items

- none (not requested: no owner ask for a cap) A camp-size cap (how many
  live there) is not modeled; every resident lives in its camp and the
  scene shows ten (`BALANCE.camps.residentsShown`).
- none (nothing to build: doc 22 §7 owns the house) Moving a camp member
  into the house is unchanged; house residents are shown in the house, not
  the camp.
