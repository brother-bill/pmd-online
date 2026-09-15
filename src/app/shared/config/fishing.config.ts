/**
 * Whiscash Pond fishing — rods, tiers, junk, contest (doc 27 / T3 brief).
 *
 * Deliberately free of Angular and Phaser (same rule as dungeon-registry.ts)
 * so `scripts/generate-fishing-pools.ts`, the generated pool file and
 * node-side specs can import it. Every tuning number lives in BALANCE; this
 * file holds structure.
 *
 * It imports `emote-registry.ts` as well as `balance.config` (doc 23 §11.4's
 * pond emotes). That is still node-safe — the registry's own imports are
 * balance.config, dojo.config and flower-genetics, none of which reach a
 * framework — and the one node consumer takes only `import type` from here,
 * which is erased before it runs. If a future script needs the VALUES, check
 * that chain before adding a fourth link to it.
 */
import { BALANCE } from './balance.config';
import { emotePrizeId, fishingEmotes } from './emote-registry';

// ─── Tiers ───

export type FishTier = 'common' | 'uncommon' | 'rare' | 'veryRare' | 'legendary';

/** Roll order — kept stable so a weighted roll walks tiers deterministically. */
export const FISH_TIERS: readonly FishTier[] = [
    'common',
    'uncommon',
    'rare',
    'veryRare',
    'legendary',
];

/** One species in a fishing pool (see fishing-pools.generated.ts). */
export interface FishPoolEntry {
    species: string;
    dexNo: number;
    /** Base stat total — what banded the species into its tier. */
    bst: number;
    /**
     * Species size in cm for the catch record. @pkmn/dex publishes no
     * height, so the generator derives a proxy from dex weight
     * (40·∛weightkg — lands within ~10% of real dex height for most fish);
     * best-catch cm = baseSizeCm × seeded variance.
     */
    baseSizeCm: number;
    /**
     * Legendary tier only: the dungeon whose Keeper this is. The Freed-Keeper
     * rule gates the roll on `progress.isCleared(keeperDungeonId)`.
     */
    keeperDungeonId?: string;
}

// ─── Rods ───

export type FishingRodId = 'old' | 'good' | 'super';

export interface FishingRodDef {
    id: FishingRodId;
    nameKey: string;
    descKey: string;
    /** i18n key describing the unlock requirement (shown in Rods & Prizes). */
    gateKey: string;
}

export const FISHING_RODS: readonly FishingRodDef[] = [
    {
        id: 'old',
        nameKey: 'story.fishing.rod.old.name',
        descKey: 'story.fishing.rod.old.desc',
        gateKey: 'story.fishing.rod.old.gate',
    },
    {
        id: 'good',
        nameKey: 'story.fishing.rod.good.name',
        descKey: 'story.fishing.rod.good.desc',
        gateKey: 'story.fishing.rod.good.gate',
    },
    {
        id: 'super',
        nameKey: 'story.fishing.rod.super.name',
        descKey: 'story.fishing.rod.super.desc',
        gateKey: 'story.fishing.rod.super.gate',
    },
];

/**
 * Player state a rod gate reads. Everything here is a local RxDB read
 * (OFF-1) — nothing network-derived may appear in this context.
 */
export interface RodGateContext {
    /** The pond itself is open (`square.pond` beat). */
    pondUnlocked: boolean;
    rankTier: number;
    totalCatches: number;
    /** `square.pond.lines` beat — all of Whiscash's lines found. */
    hasLinesBeat: boolean;
}

/**
 * Would-be `Gate` predicates (doc 21 §2.1) written as plain functions
 * because the Gate type has not merged yet (T0). When it does, these become
 * three declarative gates and this function is the evaluator's test oracle.
 */
export function rodUnlocked(rod: FishingRodId, ctx: RodGateContext): boolean {
    switch (rod) {
        case 'old':
            return ctx.pondUnlocked;
        case 'good':
            return (
                ctx.pondUnlocked &&
                (ctx.rankTier >= BALANCE.fishGoodRodRankTier ||
                    ctx.totalCatches >= BALANCE.fishGoodRodCatches)
            );
        case 'super':
            return (
                ctx.pondUnlocked &&
                ctx.hasLinesBeat &&
                ctx.totalCatches >= BALANCE.fishSuperRodCatches
            );
    }
}

/** Best rod the context allows — the pond always fishes with the best rod. */
export function bestRod(ctx: RodGateContext): FishingRodId | null {
    if (rodUnlocked('super', ctx)) return 'super';
    if (rodUnlocked('good', ctx)) return 'good';
    if (rodUnlocked('old', ctx)) return 'old';
    return null;
}

/** Effective tier weight for a rod (base weight × rod multiplier). */
export function tierWeightFor(rod: FishingRodId, tier: FishTier): number {
    return BALANCE.fishTierWeights[tier] * BALANCE.fishRodTierMult[rod][tier];
}

// ─── Junk table ───

export type FishingJunkKind = 'money' | 'berry' | 'furniture' | 'lines';

export interface FishingJunkEntry {
    id: string;
    kind: FishingJunkKind;
    nameKey: string;
    weight: number;
    /** kind 'money': Poké granted on the spot. */
    money?: number;
    /** kind 'berry': bag item ids to pick from (existing registry entries). */
    itemIds?: readonly string[];
}

/**
 * Seeded junk pulls. Furniture pieces are doc 22 placeholders recorded on
 * the fishing record (no registry items — their textures don't exist);
 * "lines" advance Whiscash's lost-lines thread toward `square.pond.lines`.
 */
export const FISHING_JUNK: readonly FishingJunkEntry[] = [
    {
        id: 'pearl',
        kind: 'money',
        nameKey: 'story.fishing.junk.pearl',
        weight: BALANCE.fishJunkWeights.pearl,
        money: BALANCE.fishPearlMoney,
    },
    {
        id: 'big-pearl',
        kind: 'money',
        nameKey: 'story.fishing.junk.bigPearl',
        weight: BALANCE.fishJunkWeights.bigPearl,
        money: BALANCE.fishBigPearlMoney,
    },
    {
        id: 'berry',
        kind: 'berry',
        nameKey: 'story.fishing.junk.berry',
        weight: BALANCE.fishJunkWeights.berry,
        itemIds: ['oran_berry', 'pecha_berry', 'cheri_berry', 'chesto_berry'],
    },
    {
        id: 'furniture-driftwood-shelf',
        kind: 'furniture',
        nameKey: 'story.fishing.junk.furniture.driftwoodShelf',
        weight: BALANCE.fishJunkWeights.furniture,
    },
    {
        id: 'furniture-lily-lamp',
        kind: 'furniture',
        nameKey: 'story.fishing.junk.furniture.lilyLamp',
        weight: BALANCE.fishJunkWeights.furniture,
    },
    {
        id: 'furniture-pebble-table',
        kind: 'furniture',
        nameKey: 'story.fishing.junk.furniture.pebbleTable',
        weight: BALANCE.fishJunkWeights.furniture,
    },
    {
        id: 'lines',
        kind: 'lines',
        nameKey: 'story.fishing.junk.lines',
        weight: BALANCE.fishJunkWeights.lines,
    },
];

// ─── Prizes (Rods & Prizes tab, pond tickets) ───

export interface FishingPrizeDef {
    id: string;
    nameKey: string;
    costTickets: number;
}

/**
 * Rod skins, the aquarium placeholder, and the pond's emotes (doc 27 §7,
 * doc 23 §11.4). All cosmetic, all records-only.
 *
 * The emote rows are DERIVED from `emote-registry.ts` rather than typed
 * again here: the registry's `source` is the single source of truth for
 * where an emote comes from, so a row cannot be a pond prize here and a
 * shop row there. `buyPrize` already stores what was bought, which is what
 * lets `EmoteService` derive ownership from this table with no new record
 * and no grant call — the ask's "hook the existing prize tables, do not
 * invent a fifth economy".
 */
export const FISHING_PRIZES: readonly FishingPrizeDef[] = [
    { id: 'skin-reed', nameKey: 'story.fishing.prize.skinReed', costTickets: 15 },
    { id: 'skin-gilded', nameKey: 'story.fishing.prize.skinGilded', costTickets: 40 },
    { id: 'aquarium', nameKey: 'story.fishing.prize.aquarium', costTickets: 100 },
    ...fishingEmotes().map(def => ({
        id: emotePrizeId(def.id),
        nameKey: def.nameKey,
        costTickets: def.costTickets,
    })),
];

// ─── Daily contest ───

/**
 * FNV-1a + mulberry32, duplicated from rng.ts on purpose (established
 * pattern: scripts and seeded day-key pickers stay off the gameplay RNG
 * stream so a contest lookup can never consume a gameplay draw).
 */
function hashString(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function mulberry32(seed: number): () => number {
    let a = seed | 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * The day's contest species — one seeded pick over common + uncommon, keyed
 * on `hash(dayKey + 'fish')` so every client (and an offline one) agrees.
 * Uses the same UTC day key as the daily board (`utcDayKey`, pmd-contracts).
 */
export function contestSpeciesForDayKey(
    dayKey: string,
    pools: { common: readonly FishPoolEntry[]; uncommon: readonly FishPoolEntry[] },
): FishPoolEntry | null {
    const eligible = [...pools.common, ...pools.uncommon];
    if (eligible.length === 0) return null;
    const rng = mulberry32(hashString(`${dayKey}fish`));
    return eligible[Math.floor(rng() * eligible.length)];
}
