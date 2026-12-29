/**
 * What is inside a deposit box (doc 30 §1.3.4), and the draw that decides.
 *
 * The rows are data (`config/deposit-box.config.ts`); this is the rule, and
 * it lives here because it reads the item registry — which builds an
 * `ItemDef` from each of those rows, so the config cannot read it back.
 * Same config/runtime split as `kecleon-shop.config.ts` → `lib/dungeon/
 * kecleon-shop.ts`.
 */
import { BALANCE } from '../../config/balance.config';
import { ITEM_REGISTRY, VAULT_KEY_ITEM_IDS } from '../../config/item-registry';
import { DEPOSIT_BOXES, depositBox } from '../../config/deposit-box.config';
import type { DepositBoxTier } from '../../config/deposit-box.config';
import { EVOLUTION_BANDS } from '../../config/evolution-band.config';
import { clamp, clamp01 } from '../util/clamp';
import { hash32, unitHash } from '../util/rng';
import { itemsInBand, registryRows } from './evolution-bands';

/**
 * What a tier can hold, sorted so the draw is an index into one agreed
 * order (the same reason the bazaar's trade pool is sorted).
 *
 * Tier 1 filters `VAULT_KEY_ITEM_IDS` two ways rather than trusting it:
 *
 *  - through the registry, because that list is doc 24 §5's, maintained for
 *    the Trade Post, and a row it names that no longer exists must not
 *    become an `undefined` prize;
 *  - and past anything with `floorLoot`. Eight of its rows (the three orbs,
 *    Max Elixir and, since 2026-12-07, the four vitamins:
 *    `BALANCE.vitaminSupply`) are ordinary floor drops, and a box you
 *    carried out of a dungeon to have Xatu hand you a Luminous Orb is a box
 *    that was worth less than the tile it was sitting on. What is left is
 *    the part of that list you can only buy or earn — Max Reviver Seed, the
 *    ribbons, the bow, the band.
 *
 * Tier 2 here is every item with an evolution band: the union of the three tier-2 boxes'
 * pools. A tier-2 box draws from its own band's share of it
 * (`depositBoxPrizesFor`), never from the whole list.
 *
 * `deposit-box.spec.ts` holds all three tiers to the no-floor-loot rule, so
 * a prize pool cannot quietly fill up with common drops again.
 */
export function depositBoxPrizes(tier: DepositBoxTier): string[] {
    const all = registryRows();
    const pool =
        tier === 3
            ? all.filter(item => item.megaStone).map(item => item.id)
            : tier === 2
              ? EVOLUTION_BANDS.flatMap(itemsInBand)
              : VAULT_KEY_ITEM_IDS.filter(id => ITEM_REGISTRY[id] && !ITEM_REGISTRY[id].floorLoot);
    return [...pool].sort((a, b) => a.localeCompare(b));
}

/** The three tier-2 boxes, each with its own evolution band (`tier2BoxBands`). */
type Tier2BoxId = keyof typeof BALANCE.evolutionItems.tier2BoxBands;

function isTier2BoxId(boxId: string): boxId is Tier2BoxId {
    return Object.hasOwn(BALANCE.evolutionItems.tier2BoxBands, boxId);
}

/**
 * What ONE box can hold, sorted, so its draw is an index into one agreed
 * order.
 *
 * A tier-2 box holds its own bands (owner, 2026-12-04, #5498 option 2):
 * the sorted union of `itemsInBand` over its
 * `BALANCE.evolutionItems.tier2BoxBands` row, so a Pretty Box is a common
 * evolution item, a Shiny Box a special one and a Deluxe Box a special or
 * treasure one. Every other box holds its tier's pool (`depositBoxPrizes`).
 * Empty for an id that is not a box.
 */
export function depositBoxPrizesFor(boxId: string): string[] {
    const box = depositBox(boxId);
    if (!box) return [];
    if (box.tier !== 2 || !isTier2BoxId(boxId)) return depositBoxPrizes(box.tier);
    const bands = BALANCE.evolutionItems.tier2BoxBands[boxId];
    return [...new Set(bands.flatMap(itemsInBand))].sort((a, b) =>
        a.localeCompare(b),
    );
}

/**
 * Each box's pool, built once per registry. The registry is fixed when its
 * module loads, and past 1,020 rows (doc 06 section 3.11's TMs took it to
 * 1,115) V8 keeps it as a dictionary, where every `Object.values` walk costs
 * about ten times what it did, so a pool is not rebuilt on every open.
 * Keyed on the registry object rather than held in one module-wide slot,
 * so a spec's stand-in registry gets pools of its own, and on the Mirror
 * Ribbon's switch, which a spec turns on.
 */
const PRIZE_CACHE = new WeakMap<object, Map<string, readonly string[]>>();

function cachedPrizes(boxId: string): readonly string[] {
    let pools = PRIZE_CACHE.get(ITEM_REGISTRY);
    if (!pools) PRIZE_CACHE.set(ITEM_REGISTRY, (pools = new Map()));
    const key = `${boxId}:${BALANCE.genderItem.dropsEnabled}`;
    let prizes = pools.get(key);
    if (!prizes) pools.set(key, (prizes = Object.freeze(depositBoxPrizesFor(boxId))));
    return prizes;
}

/**
 * A caller's roll held inside [0,1). A non-finite one reads as 0, so it opens
 * the first prize rather than indexing with NaN and minting `undefined` into
 * somebody's bag. `Math.random()` cannot produce one; a caller that scales
 * its own number can.
 */
export function unitRoll(roll: number): number {
    return Number.isFinite(roll) ? clamp(roll, 0, 0.999999) : 0;
}

/** The prize a roll lands on, each as likely as the next; null from an empty pool. */
export function prizeAt<T>(prizes: readonly T[], roll: number): T | null {
    return prizes.length === 0 ? null : prizes[Math.floor(unitRoll(roll) * prizes.length)];
}

/**
 * Open a box: which item comes out, drawn uniformly from that box's own
 * pool (`depositBoxPrizesFor`).
 *
 * `roll` is a number in [0,1) supplied by the caller — `Math.random()` from
 * the appraisal dialog, a fixed value from a spec. The draw is a parameter
 * and not a call so that "what did this box give" is testable without
 * stubbing globals, and so the hub never reaches into the dungeon's seeded
 * gameplay stream (which belongs to a floor, not to a save).
 *
 * Returns null for an id that is not a box — what an appraisal of something
 * Xatu will not open looks like.
 */
export function openDepositBox(itemId: string, roll: number): string | null {
    if (!depositBox(itemId)) return null;
    return prizeAt(cachedPrizes(itemId), roll);
}

/**
 * Each box's weight in a sealed chamber's draw, by the box's tier.
 *
 * The weight is applied PER BOX, not per tier: every box of a tier sits in
 * the bag this many times. With three tier-1, three tier-2 and two tier-3
 * boxes (`DEPOSIT_BOXES`) that is 3x2 : 3x3 : 2x2 = 6 : 9 : 4 out of 19, so
 * a chamber holds a tier-1 box 6/19 of the time (~32%), tier 2 9/19 (~47%)
 * and tier 3 4/19 (~21%). Each tier-1 or tier-3 box is 2/19. Which tier-2
 * box fills the tier's 9/19 is the depth ramp's choice (`tier2BoxWeightsAt`),
 * not these weights. `TREASURE_RATES` (`treasure-rates.ts`) derives these from this
 * table, and `treasure-rates.spec.ts` holds `chamberTreasure` to them.
 */
export const CHAMBER_TIER_WEIGHTS: Readonly<Record<DepositBoxTier, number>> = { 1: 2, 2: 3, 3: 2 };

/**
 * The tier-2 boxes in `DEPOSIT_BOXES` order: the order the box draw walks
 * its cumulative shares in, so every peer lands on the same box.
 */
const TIER2_BOX_IDS: readonly Tier2BoxId[] = DEPOSIT_BOXES.filter(box => box.tier === 2)
    .map(box => box.id)
    .filter(isTier2BoxId);

/**
 * Each tier-2 box's share of a tier-2 chamber draw at `dungeonLevel`, the
 * depth ramp (`BALANCE.evolutionItems.tier2BoxByDepth`): the `shallow`
 * weights at `shallowLevel` and every shallower level, moving linearly to
 * the `deep` weights at `deepLevel` and every deeper one. Returned as
 * shares summing to 1, so the rate table and the wiki read odds, not raw
 * weights.
 *
 * Pure, and the one place the ramp is computed: `chamberTreasure` draws
 * from it and `treasure-rates.ts` reports it. A non-finite level reads as
 * the shallow end.
 */
export function tier2BoxWeightsAt(dungeonLevel: number): Readonly<Record<Tier2BoxId, number>> {
    const { shallowLevel, deepLevel, shallow, deep } = BALANCE.evolutionItems.tier2BoxByDepth;
    const t = Number.isFinite(dungeonLevel)
        ? clamp01((dungeonLevel - shallowLevel) / (deepLevel - shallowLevel))
        : 0;
    const raw = TIER2_BOX_IDS.map(id => shallow[id] + t * (deep[id] - shallow[id]));
    const total = raw.reduce((sum, w) => sum + w, 0);
    return Object.fromEntries(TIER2_BOX_IDS.map((id, i) => [id, raw[i] / total])) as Record<Tier2BoxId, number>;
}

/**
 * Which tier-2 box a chamber at `dungeonLevel` holds, from a hash of its
 * floor seed in [0,1) laid over `tier2BoxWeightsAt`'s cumulative shares.
 */
function tier2BoxFor(floorSeed: number, dungeonLevel: number): Tier2BoxId {
    const shares = tier2BoxWeightsAt(dungeonLevel);
    let roll = unitHash(floorSeed, 0xde1b0c5);
    for (const id of TIER2_BOX_IDS) {
        roll -= shares[id];
        if (roll < 0) return id;
    }
    // Float residue from the shares' sum: the last box, never undefined.
    return TIER2_BOX_IDS[TIER2_BOX_IDS.length - 1];
}

/**
 * Which box is sitting in this floor's sealed chamber (doc 30 §1.3.3).
 *
 * Two steps, both hashes of the floor seed rather than gameplay draws, like
 * every other thing about a detour: the chamber is bucket 1 (doc 10 §2.1),
 * so a party walks in on one box. Never `Math.random`.
 *
 * 1. **The tier.** Weighted toward the tiers a floor never drops: only the
 *    three tier-1 boxes and the Pretty Box (common evolution items, since
 *    2026-12-07) are floor loot, so a chamber is where the good ones
 *    come from and the weights say so (`CHAMBER_TIER_WEIGHTS`: 2 per tier-1
 *    box, 3 per tier-2 box, 2 per tier-3 box, which makes the tiers
 *    6 : 9 : 4). A tier-1 box is still possible, because a Key that
 *    guaranteed a mega stone would make every other reward in the game look
 *    like a rounding error. Depth is NOT a term here: the tier odds are the
 *    same on every floor, so a Key is worth using where it is found rather
 *    than carried down.
 * 2. **Which tier-2 box** (owner, 2026-12-04, #5498 option 2). Each tier-2
 *    box holds one band, and depth picks the box, by `tier2BoxWeightsAt` and
 *    a second hash with its own salt. It has to be chosen here: a box in the
 *    bag is `{itemKey, count, sticky?}` and cannot remember its floor, and
 *    Xatu opens it in town with `Math.random`. A tier-1 or tier-3 box is the
 *    one the tier draw landed on, exactly as before depth was a term.
 *
 * `dungeonLevel` is the run's (`run.dl()`, 1 off a run), the same value the
 * floor's Poké piles scale by.
 */
export function chamberTreasure(floorSeed: number, dungeonLevel: number): string {
    const bag = DEPOSIT_BOXES.flatMap(box =>
        Array<string>(CHAMBER_TIER_WEIGHTS[box.tier]).fill(box.id),
    ).sort((a, b) => a.localeCompare(b));
    const drawn = bag[hash32(floorSeed ^ 0xb0bed) % bag.length];
    return depositBox(drawn)?.tier === 2 ? tier2BoxFor(floorSeed, dungeonLevel) : drawn;
}
