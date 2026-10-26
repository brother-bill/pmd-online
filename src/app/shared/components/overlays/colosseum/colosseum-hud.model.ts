import type {
    ColosseumFighterSpec,
    ColosseumMatchup,
    ColosseumSide,
    KitAffix,
    KitAffixKind,
    KitPiece,
} from '../../../lib/colosseum/colosseum-types';
import { kitTotals, type KitTotals } from '../../../lib/colosseum/colosseum-kit';

/**
 * What the Colosseum overlay shows, derived (doc 64 §1.2): the scouting
 * groups, the kit's lines. Pure, so the copy the player bets on is tested.
 */

export interface ScoutGroup {
    species: string;
    count: number;
    /** "12" or "12–15". */
    levels: string;
    moves: string[];
}

/** A side grouped by species, biggest group first (§1.2: "Rattata ×9"). */
export function scoutSide(fighters: readonly ColosseumFighterSpec[]): ScoutGroup[] {
    const groups = new Map<string, { count: number; lo: number; hi: number; moves: Set<string> }>();
    for (const f of fighters) {
        const g = groups.get(f.species) ?? { count: 0, lo: f.level, hi: f.level, moves: new Set<string>() };
        g.count++;
        g.lo = Math.min(g.lo, f.level);
        g.hi = Math.max(g.hi, f.level);
        f.moves.forEach(m => g.moves.add(m));
        groups.set(f.species, g);
    }
    return [...groups]
        .map(([species, g]) => ({
            species,
            count: g.count,
            levels: g.lo === g.hi ? `${g.lo}` : `${g.lo}–${g.hi}`,
            moves: [...g.moves],
        }))
        .sort((a, b) => b.count - a.count || a.species.localeCompare(b.species));
}

export const AFFIX_ORDER: readonly KitAffixKind[] = [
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

/** One kit line: an i18n key under `story.colosseum.affix.*` and its params. */
export interface KitLine {
    key: KitAffixKind;
    value: string;
    type?: string;
}

/** "+0.36" — two decimals at most, never a float tail. */
export function pct(value: number): string {
    const rounded = Math.round(value * 100) / 100;
    return `${rounded}`;
}

export function affixLines(affixes: readonly KitAffix[]): KitLine[] {
    return [...affixes]
        .sort((a, b) => AFFIX_ORDER.indexOf(a.kind) - AFFIX_ORDER.indexOf(b.kind))
        .map(a => ({ key: a.kind, value: pct(a.value), ...(a.type ? { type: a.type } : {}) }));
}

/**
 * What a kit adds up to on the side it backs (§1.2 step 3: type and
 * head-count affixes depend on the side, so the totals are the real ones,
 * after the caps).
 */
export function kitTotalLines(kit: readonly KitPiece[], matchup: ColosseumMatchup, side: ColosseumSide): KitLine[] {
    if (kit.length === 0) return [];
    const own = matchup[side].length;
    const other = matchup[side === 'red' ? 'blue' : 'red'].length;
    const totals: KitTotals = kitTotals(kit, own, other);
    const lines: KitLine[] = [];
    for (const key of ['atkPct', 'spAtkPct', 'defPct', 'spDefPct', 'hpPct', 'regenPct'] as const) {
        if (totals[key] > 0) lines.push({ key, value: pct(totals[key]) });
    }
    for (const [type, value] of Object.entries(totals.typePct)) {
        // A type no fighter on this side carries adds nothing, so it is not listed.
        if (value > 0) lines.push({ key: 'typePct', value: pct(value), type });
    }
    return lines;
}

/** The species in a matchup, both sides (the title card's names). */
export function titleSpecies(matchup: ColosseumMatchup): { red: ScoutGroup[]; blue: ScoutGroup[] } {
    return { red: scoutSide(matchup.red), blue: scoutSide(matchup.blue) };
}

/** Quick buy-ins offered (clamped to what the player carries). */
export function quickBuyIns(carried: number, min: number, max: number, step: number): number[] {
    const top = Math.floor(Math.min(max, carried) / step) * step;
    if (top < min) return [];
    const picks = [min, 1000, 2500, 5000, top].filter(v => v >= min && v <= top);
    return [...new Set(picks)].sort((a, b) => a - b);
}
