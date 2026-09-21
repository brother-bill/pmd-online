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
 * Tier 1 filters `VAULT_KEY_ITEM_IDS` through the registry rather than
 * trusting it: that list is doc 24 §5's, maintained for the Trade Post, and
 * a row it names that no longer exists must not become an `undefined` prize.
 */
export function depositBoxPrizes(tier: DepositBoxTier): string[] {
    const all = Object.values(ITEM_REGISTRY);
    const pool =
        tier === 3
            ? all.filter(item => item.megaStone).map(item => item.id)
            : tier === 2
              ? all.filter(item => item.evolutionItem).map(item => item.id)
              : VAULT_KEY_ITEM_IDS.filter(id => !!ITEM_REGISTRY[id]);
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
    const clamped = Math.min(0.999999, Math.max(0, roll));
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
 * Weighted so the cheap tiers are the usual find and a mega stone is a story
 * you tell: 4 parts tier 1, 2 parts tier 2, 1 part tier 3. Depth is
 * deliberately NOT a term — a Key is already rare, a chamber rarer, and
 * making the reward depend on where you spent the Key would push players to
 * carry keys down instead of using them.
 *
 * A hash of the floor seed rather than a gameplay draw, like every other
 * thing about a detour: the chamber is bucket 1 (doc 10 §2.1), so a party
 * walks in on one box.
 */
export function chamberTreasure(floorSeed: number): string {
    const TIER_WEIGHTS: Record<DepositBoxTier, number> = { 1: 4, 2: 2, 3: 1 };
    const bag = DEPOSIT_BOXES.flatMap(box =>
        Array<string>(TIER_WEIGHTS[box.tier]).fill(box.id),
    ).sort((a, b) => a.localeCompare(b));
    return bag[hash32(floorSeed ^ 0xb0bed) % bag.length];
}
