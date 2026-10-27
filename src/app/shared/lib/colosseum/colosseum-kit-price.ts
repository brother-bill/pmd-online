import { BALANCE } from '../../config/balance.config';
import { COLOSSEUM_KIT_POWER } from '../../config/colosseum-kit-power.generated';
import { createEntityStats } from '../dungeon/turn-system/entity-stats-factory';
import { kitTemplate, pieceSignature } from './colosseum-kit';
import type { ColosseumMatchup, ColosseumSide, KitPiece, KitRarity } from './colosseum-types';
import { otherSide } from './colosseum-types';

/**
 * Pricing the kit into the line (doc 64 §4.4). The book cannot simulate a
 * bet's kit at the counter (a Finale is ~45 ms a bout), so it reads each
 * piece's MEASURED lift from the harness's table
 * (`colosseum-kit-power.generated.ts`, `pnpm sim:colosseum items`): the
 * win share a piece adds to the side that carries it, per bout, on the
 * bank's closest-to-even rows, both sides, on common random numbers.
 *
 * - A plain piece is measured at the middle of its rarity's roll and scales
 *   with its value; a type piece by the share of the side it reaches, a
 *   titan piece only when the side is outnumbered, a swarm piece by the
 *   bodies past `swarmFrom`.
 * - An effect piece is its template's lift; a second copy of an effect that
 *   does nothing twice adds nothing.
 * - Every piece is priced at zero or more: the book never pays more for a
 *   kit than for none (the weather can hurt the side that brings it).
 * - The pieces combine by compounding the cuts they make to the side's
 *   chance of losing (`kitLift`), from the side's own bank share.
 *
 * The book then charges the kit in full up to the TYPICAL kit's lift for
 * that bout, and `kitPriceShare` of whatever a build adds past it
 * (`pricedKitLift`), so an ordinary kit is paid for and a lucky, strong one
 * keeps part of its edge.
 */

const C = BALANCE.colosseum;

export interface KitPowerTable {
    /** The sim it was measured on (`colosseumSimVersion`). */
    simVersion: string;
    /** Per bout: lift by key (`plainKey`, or a template id). */
    lift: readonly Readonly<Record<string, number>>[];
    /** Per bout: the typical kit's lift (the median carried into that bout). */
    typical: readonly number[];
    /** Per bout: the mean bodies past `swarmFrom` a swarm piece was measured on. */
    swarmRef: readonly number[];
}

/** The table key of a plain piece of `rarity`. */
export function plainKey(template: string, rarity: KitRarity): string {
    return `${template}:${rarity}`;
}

/** The middle of a plain template's roll at `rarity`: the value its lift was measured at. */
export function referenceValue(template: string, rarity: KitRarity): number | null {
    const range = kitTemplate(template)?.affix?.rolls[rarity];
    return range ? (range[0] + range[1]) / 2 : null;
}

const typesCache = new Map<string, readonly string[]>();
function typesOf(species: string, mega?: string): readonly string[] {
    const key = mega ? `${species}-${mega}` : species;
    let types = typesCache.get(key);
    if (!types) {
        types = createEntityStats(key, 50).types;
        typesCache.set(key, types);
    }
    return types;
}

/** The share of `side` a type piece of `type` reaches. */
export function typeReach(matchup: ColosseumMatchup, side: ColosseumSide, type: string): number {
    const specs = matchup[side];
    return specs.filter(s => typesOf(s.species, s.mega).includes(type)).length / Math.max(1, specs.length);
}

/** One piece's lift on `side` of `matchup` (the base matchup, before the kit), unpriced. */
export function pieceLift(
    piece: KitPiece,
    matchup: ColosseumMatchup,
    side: ColosseumSide,
    table: KitPowerTable = COLOSSEUM_KIT_POWER,
): number {
    const bout = Math.min(matchup.bout, table.lift.length - 1);
    const row = table.lift[bout] ?? {};
    const t = kitTemplate(piece.template);
    let lift = 0;
    if (t?.affix) {
        const affix = piece.affixes[0];
        const ref = referenceValue(t.id, piece.rarity);
        const base = row[plainKey(t.id, piece.rarity)] ?? 0;
        if (affix && ref) {
            lift = (base * affix.value) / ref;
            const own = matchup[side].length;
            if (affix.kind === 'typePct') lift *= affix.type ? typeReach(matchup, side, affix.type) : 0;
            if (affix.kind === 'titanPct' && own > matchup[otherSide(side)].length * C.titanShare) lift = 0;
            if (affix.kind === 'swarmPct') lift *= Math.max(0, own - C.swarmFrom) / Math.max(1, table.swarmRef[bout] ?? 1);
        }
    } else if (t) {
        lift = row[t.id] ?? 0;
    }
    return Math.max(0, lift);
}

/**
 * The losing share a piece's lift was measured against. The reference rows
 * are measured from both sides, so the backed side's mean share there is
 * one half, less the draws, and its mean chance of losing is the same half.
 */
export const REFERENCE_LOSS = 0.5;

/**
 * A kit's lift on `side`, whose share without the kit is `base`.
 *
 * Each piece CUTS THE SIDE'S CHANCE OF LOSING by the fraction it was
 * measured to cut it on the reference rows (its lift over
 * `REFERENCE_LOSS`), and the cuts compound: two pieces that each halve the
 * losses leave a quarter, not none. So a kit never lifts a side past
 * certainty, a 90% favourite gains less from a piece than a 50/50 side
 * does (it has less to gain), and adding the pieces' lifts, which counted
 * a strong kit's lift two and three times over, is gone. A repeated unique
 * effect counts once.
 */
export function kitLift(
    kit: readonly KitPiece[] | undefined,
    matchup: ColosseumMatchup,
    side: ColosseumSide,
    table: KitPowerTable = COLOSSEUM_KIT_POWER,
    base = 1 - REFERENCE_LOSS,
): number {
    const seen = new Set<string>();
    let kept = 1;
    for (const piece of kit ?? []) {
        const sig = pieceSignature(piece);
        if (kitTemplate(piece.template)?.unique) {
            if (seen.has(sig)) continue;
            seen.add(sig);
        }
        kept *= 1 - Math.min(1, pieceLift(piece, matchup, side, table) / REFERENCE_LOSS);
    }
    const loss = Math.max(0, 1 - base);
    return loss * (1 - kept);
}

/**
 * What the book charges for a kit of lift `lift` at `bout`: all of it up to
 * the typical kit's lift, `kitPriceShare` of the rest, and `kitPriceMargin`
 * on top. The lift is a bout's average over its reference rows; on one row
 * a kit can fit better (a type piece on an all-Fire side, a Giant's Belt on
 * two Onix), and the margin is what keeps a player who could see that
 * exactly from finding the rows the average flattered (doc 64 §9.2).
 */
export function pricedKitLift(lift: number, bout: number, table: KitPowerTable = COLOSSEUM_KIT_POWER): number {
    const typical = table.typical[Math.min(bout, table.typical.length - 1)] ?? 0;
    const charged = lift <= typical ? lift : typical + C.kitPriceShare * (lift - typical);
    return charged * (1 + C.kitPriceMargin);
}

/**
 * The kit's priced lift for backing `side` of `matchup`, whose bank share is
 * `base`: what the line adds to the side's share.
 */
export function kitPriceLift(
    kit: readonly KitPiece[] | undefined,
    matchup: ColosseumMatchup,
    side: ColosseumSide,
    base?: number,
): number {
    if (!kit?.length) return 0;
    return pricedKitLift(kitLift(kit, matchup, side, COLOSSEUM_KIT_POWER, base), matchup.bout);
}
