/**
 * What is inside a deposit box (doc 30 §1.3.4), and the draw that decides.
 *
 * The rows are data (`config/deposit-box.config.ts`); this is the rule, and
 * it lives here because it reads the item registry — which builds an
 * `ItemDef` from each of those rows, so the config cannot read it back.
 * Same config/runtime split as `kecleon-shop.config.ts` → `lib/dungeon/
 * kecleon-shop.ts`.
 */
import { ITEM_REGISTRY, VAULT_KEY_ITEM_IDS } from '../../config/item-registry';
import { DEPOSIT_BOXES, depositBox } from '../../config/deposit-box.config';
import type { DepositBoxTier } from '../../config/deposit-box.config';

/**
 * What a tier can hold, sorted so the draw is an index into one agreed
 * order (the same reason the bazaar's trade pool is sorted).
 *
 * Tier 1 filters `VAULT_KEY_ITEM_IDS` two ways rather than trusting it:
 *
 *  - through the registry, because that list is doc 24 §5's, maintained for
 *    the Trade Post, and a row it names that no longer exists must not
 *    become an `undefined` prize;
 *  - and past anything with `floorLoot`. Four of its rows (the three orbs
 *    and Max Elixir) are ordinary floor drops, and a box you carried out of
 *    a dungeon to have Xatu hand you a Luminous Orb is a box that was worth
 *    less than the tile it was sitting on. What is left is the half of that
 *    list you can only buy or earn — Max Reviver Seed, the four vitamins,
 *    the ribbons, the bow, the band — which is the honest reading of
 *    "exclusive item" this game can offer (see the config header).
 *
 * `deposit-box.spec.ts` holds all three tiers to the no-floor-loot rule, so
 * a prize pool cannot quietly fill up with common drops again.
 */
export function depositBoxPrizes(tier: DepositBoxTier): string[] {
    const all = Object.values(ITEM_REGISTRY);
    const pool =
        tier === 3
            ? all.filter(item => item.megaStone).map(item => item.id)
            : tier === 2
              ? all.filter(item => item.evolutionItem).map(item => item.id)
              : VAULT_KEY_ITEM_IDS.filter(id => ITEM_REGISTRY[id] && !ITEM_REGISTRY[id].floorLoot);
    return [...pool].sort((a, b) => a.localeCompare(b));
}

/**
 * Open a box: which item comes out.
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
    const box = depositBox(itemId);
    if (!box) return null;
    const prizes = depositBoxPrizes(box.tier);
    if (prizes.length === 0) return null;
    // A non-finite roll opens the first prize rather than indexing with NaN
    // and minting `undefined` into somebody's bag. `Math.random()` cannot
    // produce one; a caller that scales its own number can.
    const safe = Number.isFinite(roll) ? roll : 0;
    const clamped = Math.min(0.999999, Math.max(0, safe));
    return prizes[Math.floor(clamped * prizes.length)];
}

function hash32(n: number): number {
    let h = (n ^ 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Which box is sitting in this floor's sealed chamber (doc 30 §1.3.3).
 *
 * Weighted toward the tiers a floor never drops: only the three tier-1 boxes
 * are floor loot, so a chamber is where the good ones come from and the
 * weights say so — 2 parts tier 1, 3 parts tier 2, 2 parts tier 3. A tier-1
 * box is still possible, because a Key that guaranteed a mega stone would
 * make every other reward in the game look like a rounding error.
 *
 * Depth is deliberately NOT a term. A Key is already rare and a chamber
 * rarer; making the reward depend on WHERE the Key was spent would push
 * players to carry keys down instead of using them, which is the opposite of
 * what a consumable is for.
 *
 * A hash of the floor seed rather than a gameplay draw, like every other
 * thing about a detour: the chamber is bucket 1 (doc 10 §2.1), so a party
 * walks in on one box.
 */
export function chamberTreasure(floorSeed: number): string {
    const TIER_WEIGHTS: Record<DepositBoxTier, number> = { 1: 2, 2: 3, 3: 2 };
    const bag = DEPOSIT_BOXES.flatMap(box =>
        Array<string>(TIER_WEIGHTS[box.tier]).fill(box.id),
    ).sort((a, b) => a.localeCompare(b));
    return bag[hash32(floorSeed ^ 0xb0bed) % bag.length];
}
