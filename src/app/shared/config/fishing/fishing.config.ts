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
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../balance.config';
import { isRefundedFurniture } from '../furniture-old.config';
import { furnitureConverts } from '../furniture-switch';
import { emotePrizeId, fishingEmotes } from '../emotes/emote-registry';

// ─── Tiers ───

/**
 * Rarity tiers, banded by BST. There is no legendary tier: legendaries and
 * mythicals are never fishable (owner, 2026-12-06), so the generator leaves
 * them out of the pools altogether.
 */
export type FishTier = 'common' | 'uncommon' | 'rare' | 'veryRare';

/** Roll order — kept stable so a weighted roll walks tiers deterministically. */
export const FISH_TIERS: readonly FishTier[] = ['common', 'uncommon', 'rare', 'veryRare'];

/**
 * Where a species sits on its evolution line, by the spawn generator's own
 * words (`scripts/generate-spawn-tables.ts`): `basic` evolves and has no
 * pre-evolution, `mid` has both, `final` only a pre-evolution, `single` has
 * neither.
 */
export type FishStage = 'basic' | 'mid' | 'final' | 'single';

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
    stage: FishStage;
    /**
     * The progress gate (owner, 2026-12-06): this species bites only once the
     * player has cleared a dungeon of at least this dungeon level
     * (`fishingProgressLevel`). 0 is open from the pond's first day, which is
     * every base-stage species: a `basic`, or a `single` weak enough that the
     * spawn rules let it appear at any depth (BST ≤ 350). Everything else
     * opens at the lowest dungeon level whose spawn table holds it, i.e.
     * where it can first be recruited in a dungeon.
     */
    opensAtLevel: number;
}

/**
 * A species is on the line only once its progress gate is open. `reached`
 * is the player's `fishingProgressLevel`.
 */
export function fishOpen(entry: FishPoolEntry, reached: number): boolean {
    return entry.opensAtLevel <= reached;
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

export type FishingJunkKind = 'money' | 'berry' | 'furniture' | 'lines' | 'material';

export interface FishingJunkEntry {
    id: string;
    kind: FishingJunkKind;
    nameKey: string;
    weight: number;
    /** kind 'money': Poké granted on the spot. */
    money?: number;
    /**
     * kind 'berry' / 'material': bag item ids to pick from (existing registry
     * entries). The pick is the roll's third draw, which every other kind
     * burns, so a material costs `rollBite` no extra draw.
     */
    itemIds?: readonly string[];
    /**
     * kind 'material': how many of the picked item land. Fixed rather than
     * rolled, so the roll keeps `DRAWS_PER_ROLL`.
     */
    qty?: number;
    /**
     * kind 'furniture': the `FURNITURE_REGISTRY` row the pond hands over —
     * a real, placeable piece, not a line in a record (doc 31).
     *
     * Deliberately a bare string rather than an import of the registry: this
     * file is node-safe for `scripts/generate-fishing-pools.ts` (see the
     * header), and `fishing-prizes-placeable.spec.ts` is what proves every id
     * here resolves to a row the home editor can place.
     */
    furnitureId?: string;
}

/**
 * Seeded junk pulls. A furniture pull hands over the `furnitureId` piece
 * (the fishing record keeps the junk id so a duplicate can still be traded
 * for pearl money); "lines" advance Whiscash's lost-lines thread toward
 * `square.pond.lines`.
 *
 * The three pieces keep their save-stable ids from when they were
 * placeholders with no object behind them — the record a player already has
 * still names them — and point at registry rows that exist today rather than
 * at art nobody has drawn. `furniture-lily-lamp` is the White Flowerpot and
 * `furniture-pebble-table` the Sanded Stump Table: the pond's own fictions
 * with the closest piece the catalogue actually has, so a pull is something
 * you can put in a room the same afternoon.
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
        nameKey: 'story.fishing.junk.furniture.hauled',
        weight: BALANCE.fishJunkWeights.furniture,
        furnitureId: 'driftwood_table',
    },
    {
        id: 'furniture-lily-lamp',
        kind: 'furniture',
        nameKey: 'story.fishing.junk.furniture.hauled',
        weight: BALANCE.fishJunkWeights.furniture,
        furnitureId: 'flowerpot_white',
    },
    {
        id: 'furniture-pebble-table',
        kind: 'furniture',
        nameKey: 'story.fishing.junk.furniture.hauled',
        weight: BALANCE.fishJunkWeights.furniture,
        furnitureId: 'stump_table_indoors',
    },
    {
        id: 'lines',
        kind: 'lines',
        nameKey: 'story.fishing.junk.lines',
        weight: BALANCE.fishJunkWeights.lines,
    },
    {
        // Crafting flotsam (doc 53 §2.2): shells, a driftwood log, a tangle
        // of string. `wood` is the log — the `Mat_Log` icon.
        id: 'material',
        kind: 'material',
        nameKey: 'story.fishing.junk.material',
        weight: BALANCE.fishJunkWeights.material,
        itemIds: ['shell', 'wood', 'string'],
        qty: 2,
    },
];

// ─── Prizes (Rods & Prizes tab, pond tickets) ───

/**
 * What a bought prize IS, which is the same question as "where does it live
 * once it is bought" (doc 27 §7.3 × doc 31).
 *
 * - `furniture` — a real `FURNITURE_REGISTRY` row, handed over as the item
 *   the home editor places. `furnitureId` is required.
 * - `rod-skin` — a cosmetic on the rod itself (`fishing.rodSkin`, §7.3):
 *   a bobber colour and a cast particle, never an object. Declared, not
 *   an oversight.
 * - `emote` — a quick-chat row; ownership is derived from `prizesOwned`
 *   by `EmoteService` (doc 23 §11.4).
 *
 * The union is exhaustive ON PURPOSE. A wall row that is none of these has
 * nowhere to go once it is bought, which is precisely the bug
 * `fishing-prizes-placeable.spec.ts` exists to catch.
 */
export type FishingPrizeKind = 'furniture' | 'ware' | 'rod-skin' | 'emote';

export interface FishingPrizeDef {
    id: string;
    kind: FishingPrizeKind;
    nameKey: string;
    costTickets: number;
    /** `furniture` only: the registry row this prize hands over. */
    furnitureId?: string;
}

/**
 * Rod skins, the aquarium, and the pond's emotes (doc 27 §7, doc 23 §11.4).
 *
 * The emote rows are DERIVED from `emote-registry.ts` rather than typed
 * again here: the registry's `source` is the single source of truth for
 * where an emote comes from, so a row cannot be a pond prize here and a
 * shop row there. `buyPrize` already stores what was bought, which is what
 * lets `EmoteService` derive ownership from this table with no new record
 * and no grant call — the ask's "hook the existing prize tables, do not
 * invent a fifth economy".
 *
 * The aquarium is the one row that is NOT records-only, and it was the bug:
 * it was sold, recorded as owned, and then existed nowhere a player could
 * reach it. It now names its registry row, and `FishingService` hands the
 * piece over on purchase (and backfills anyone who bought one before this
 * landed — `furnitureOwed` in `fishing-records.ts`).
 */
export const FISHING_PRIZES: readonly FishingPrizeDef[] = [
    {
        id: 'skin-reed',
        kind: 'rod-skin',
        nameKey: 'story.fishing.prize.skinReed',
        costTickets: 15,
    },
    {
        id: 'skin-gilded',
        kind: 'rod-skin',
        nameKey: 'story.fishing.prize.skinGilded',
        costTickets: 40,
    },
    {
        id: 'aquarium',
        kind: 'furniture',
        nameKey: 'story.fishing.prize.aquarium',
        costTickets: 100,
        furnitureId: 'aquarium',
    },
    ...fishingEmotes().map(def => ({
        id: emotePrizeId(def.id),
        kind: 'emote' as const,
        nameKey: def.nameKey,
        costTickets: def.costTickets,
    })),
];

/** The art packs' prize (`PACK_PRIZES`; owner, 2026-12-23), in the place of the aquarium. */
export const PACK_FISHING_PRIZES: readonly FishingPrizeDef[] = [
    { id: 'pond-pack-telescope', kind: 'ware', nameKey: 'story.fishing.prize.telescope', costTickets: 100 },
];

/**
 * What the wall offers. Once the old furniture is converted, a piece that is
 * only paid back has left it (`FISHING_PRIZES` keeps it, for whoever is still
 * owed one) and the packs' stands in its place.
 */
export function fishingPrizesOffered(): readonly FishingPrizeDef[] {
    if (!furnitureConverts()) return FISHING_PRIZES;
    return FISHING_PRIZES.flatMap(prize => (isRefundedFurniture(prize.furnitureId) ? PACK_FISHING_PRIZES : [prize]));
}

/**
 * Everything the pond can write into `prizesOwned` — the wall's rows AND the
 * junk table's furniture, which lands in the same array and is owned in the
 * same sense.
 *
 * One list because the audit is one question ("is there an object behind
 * this?") and asking it of two tables is how the junk pieces went three
 * releases without one.
 */
export interface FishingOwnable {
    id: string;
    kind: FishingPrizeKind;
    furnitureId?: string;
    /** Which table it came off, for the audit's failure message. */
    from: 'wall' | 'junk';
}

export function fishingOwnables(): readonly FishingOwnable[] {
    return [
        ...[...FISHING_PRIZES, ...PACK_FISHING_PRIZES].map(prize => ({
            id: prize.id,
            kind: prize.kind,
            furnitureId: prize.furnitureId,
            from: 'wall' as const,
        })),
        ...FISHING_JUNK.filter(junk => junk.kind === 'furniture').map(junk => ({
            id: junk.id,
            kind: 'furniture' as const,
            furnitureId: junk.furnitureId,
            from: 'junk' as const,
        })),
    ];
}

// ─── Daily contest ───

/**
 * The day's contest species — one seeded pick over the common and uncommon
 * species open from the pond's first day (`opensAtLevel` 0), so every player
 * can catch it whatever their progress. Keyed on `hash(dayKey + 'fish')` so
 * every client (and an offline one) agrees.
 * Keyed on the same game day as the daily board (`ServerClock.gameDay()`).
 *
 * Draws from its own stream, never the gameplay RNG (established pattern:
 * seeded day-key pickers stay off it so a contest lookup can never consume a
 * gameplay draw). The shared `mulberry32` is a factory — every call returns
 * an independent generator — so using pmd-contracts' copy keeps that.
 */
export function contestSpeciesForDayKey(
    dayKey: string,
    pools: { common: readonly FishPoolEntry[]; uncommon: readonly FishPoolEntry[] },
): FishPoolEntry | null {
    const eligible = [...pools.common, ...pools.uncommon].filter(entry => fishOpen(entry, 0));
    if (eligible.length === 0) return null;
    const rng = mulberry32(hashString(`${dayKey}fish`));
    return eligible[Math.floor(rng() * eligible.length)];
}
