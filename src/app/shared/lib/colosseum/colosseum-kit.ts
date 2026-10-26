import { BALANCE } from '../../config/balance.config';
import type { DungeonEntity } from '../dungeon/turn-system/entity-types';
import { addCombatBonus } from '../dungeon/turn-system/entity-stats-factory';
import type { KitAffix, KitAffixKind, KitPiece, KitRarity } from './colosseum-types';

/**
 * The Backer's Kit (doc 64 §4): three slots of SMALL, RANDOMIZED pieces.
 *
 * The owner's mitigation for a real-Poké buy-in (2026-10-26) is that a strong
 * build is never huge: every piece is a few budget points spread over one to
 * three affixes, a side's total per stat is capped, and the book already
 * prices an average kit in (`allowanceKit`). Every number is
 * `BALANCE.colosseum`.
 *
 * Rolls take an explicit `rng`, never the gameplay stream: a Spoils draw is
 * the RUN's (seeded from the run), not a bout's.
 */

const C = BALANCE.colosseum;

/** Affix kinds a piece may roll, and how often (equal weights except type). */
const ROLLABLE: readonly KitAffixKind[] = [
    'atkPct',
    'spAtkPct',
    'defPct',
    'spDefPct',
    'hpPct',
    'regenPct',
    'swarmPct',
    'titanPct',
    'typePct',
];

/** The types a `typePct` affix may name: the 17 that species actually carry often. */
export const KIT_TYPES: readonly string[] = [
    'Normal', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel',
];

const RARITIES: readonly KitRarity[] = ['common', 'uncommon', 'rare'];

function weighted<T extends string>(rng: () => number, weights: Record<T, number>, keys: readonly T[]): T {
    const total = keys.reduce((sum, key) => sum + weights[key], 0);
    let roll = rng() * total;
    for (const key of keys) {
        roll -= weights[key];
        if (roll < 0) return key;
    }
    return keys[keys.length - 1]!;
}

function intIn(rng: () => number, [lo, hi]: readonly [number, number]): number {
    return lo + Math.floor(rng() * (hi - lo + 1));
}

/** Round to two decimals: a piece reads "+0.75% Atk", never a float tail. */
function hundredth(n: number): number {
    return Math.round(n * 100) / 100;
}

/**
 * Roll one piece. Its budget is split into whole points over 1–3 distinct
 * affixes, so a rare piece is a little of several things, never a lot of one.
 */
export function rollKitPiece(rng: () => number, id: string, rarity?: KitRarity): KitPiece {
    const tier = rarity ?? weighted(rng, C.pieceRarityWeights, RARITIES);
    const budget = C.pieceBudget[tier];
    const count = Math.min(budget, intIn(rng, C.pieceAffixes[tier]));
    const kinds: KitAffixKind[] = [];
    while (kinds.length < count) {
        const kind = ROLLABLE[Math.floor(rng() * ROLLABLE.length)]!;
        if (!kinds.includes(kind)) kinds.push(kind);
    }
    // Every affix gets one point; the rest land at random.
    const points = kinds.map(() => 1);
    for (let left = budget - count; left > 0; left--) points[Math.floor(rng() * count)]! += 1;
    const affixes = kinds.map((kind, i): KitAffix => {
        const affix: KitAffix = { kind, value: hundredth(points[i]! * C.affixPerPoint[kind]) };
        if (kind === 'typePct') affix.type = KIT_TYPES[Math.floor(rng() * KIT_TYPES.length)]!;
        return affix;
    });
    return { id, rarity: tier, affixes };
}

/**
 * The kit the book assumes a backer brings to bout `bout` (doc 64 §1.3): an
 * average piece's budget, spread evenly over the five plain stats, once per
 * piece an average player holds by then.
 */
export function allowanceKit(bout: number): KitPiece[] {
    const pieces = C.allowancePieces[Math.min(bout, C.allowancePieces.length - 1)] ?? 0;
    const each = C.allowancePieceBudget / 5;
    return Array.from({ length: pieces }, (_, i) => ({
        id: `allowance-${i}`,
        rarity: 'common' as const,
        affixes: (['atkPct', 'spAtkPct', 'defPct', 'spDefPct', 'hpPct'] as const).map(kind => ({
            kind,
            value: hundredth(each * C.affixPerPoint[kind]),
        })),
    }));
}

/** A piece's budget points, for pricing and for the harness's ratings. */
export function pieceBudget(piece: KitPiece): number {
    return C.pieceBudget[piece.rarity];
}

/** What a side's kit adds up to, after the caps — the thing the fighters get. */
export interface KitTotals {
    atkPct: number;
    spAtkPct: number;
    defPct: number;
    spDefPct: number;
    hpPct: number;
    regenPct: number;
    /** Per type: atk and spAtk percent for fighters carrying it. */
    typePct: Record<string, number>;
}

/**
 * Fold a side's pieces into capped totals. Swarm and titan are conditional
 * and resolve here against the opening head counts, into plain atk/spAtk and
 * hp percentages, so the fighters only ever see stats.
 */
export function kitTotals(
    pieces: readonly KitPiece[] | undefined,
    ownBodies: number,
    otherBodies: number,
): KitTotals {
    const totals: KitTotals = {
        atkPct: 0, spAtkPct: 0, defPct: 0, spDefPct: 0, hpPct: 0, regenPct: 0, typePct: {},
    };
    for (const piece of pieces ?? []) {
        for (const affix of piece.affixes) {
            switch (affix.kind) {
                case 'swarmPct': {
                    const extra = Math.max(0, ownBodies - C.swarmFrom) * affix.value;
                    totals.atkPct += extra;
                    totals.spAtkPct += extra;
                    break;
                }
                case 'titanPct':
                    if (ownBodies <= otherBodies * C.titanShare) totals.hpPct += affix.value;
                    break;
                case 'typePct':
                    if (affix.type) totals.typePct[affix.type] = (totals.typePct[affix.type] ?? 0) + affix.value;
                    break;
                default:
                    totals[affix.kind] += affix.value;
            }
        }
    }
    const cap = (n: number) => Math.min(C.kitStatCapPct, n);
    totals.atkPct = cap(totals.atkPct);
    totals.spAtkPct = cap(totals.spAtkPct);
    totals.defPct = cap(totals.defPct);
    totals.spDefPct = cap(totals.spDefPct);
    totals.hpPct = cap(totals.hpPct);
    totals.regenPct = Math.min(C.kitRegenCapPct, totals.regenPct);
    for (const type of Object.keys(totals.typePct)) totals.typePct[type] = cap(totals.typePct[type]!);
    return totals;
}

/**
 * Round `x` to a whole number up or down with the odds of its fraction, so
 * the expected value is exactly `x`; with no `rng`, to the nearest.
 */
function wholeOf(x: number, rng?: () => number): number {
    if (!rng) return Math.round(x);
    const floor = Math.floor(x);
    return floor + (rng() < x - floor ? 1 : 0);
}

/**
 * Put a side's totals onto one fighter: percentages become the flat
 * `combatBonuses` the damage calc reads (it rebuilds stats from species and
 * level, so a raw stat edit would be invisible), and max HP grows in place.
 * A type affix stacks with the plain one, under the same per-stat cap.
 *
 * Stats are whole numbers, and a kit is a fraction of a percent: +0.36% of
 * an Attack of 60 is 0.2, which rounds to nothing, so a plain round made
 * every small kit worth exactly zero. With `rng` (the sim's kit stream) each
 * bonus rounds up with the odds of its fraction instead, so across a side
 * the kit is worth what it says.
 */
export function applyKitToFighter(fighter: DungeonEntity, totals: KitTotals, rng?: () => number): void {
    const stats = fighter.stats;
    const typeBonus = Math.max(
        0,
        ...stats.types.map(type => totals.typePct[type] ?? 0),
    );
    const atk = Math.min(C.kitStatCapPct, totals.atkPct + typeBonus);
    const spAtk = Math.min(C.kitStatCapPct, totals.spAtkPct + typeBonus);
    addCombatBonus(stats, 'atk', wholeOf((stats.atk * atk) / 100, rng));
    addCombatBonus(stats, 'spAtk', wholeOf((stats.spAtk * spAtk) / 100, rng));
    addCombatBonus(stats, 'def', wholeOf((stats.def * totals.defPct) / 100, rng));
    addCombatBonus(stats, 'spDef', wholeOf((stats.spDef * totals.spDefPct) / 100, rng));
    const extraHp = wholeOf((stats.maxHp * totals.hpPct) / 100, rng);
    if (extraHp > 0) {
        stats.maxHp += extraHp;
        stats.hp += extraHp;
    }
}
