import type { TypeName } from '@pkmn/data';
import { pmdGenerations } from './pmd-move-adapter';
import { calcPMDTypeEffectiveness } from './pmd-type-effectiveness';
import { isOneOfSpecies } from './species-gate';

/**
 * PMD Gummi → IQ system (docs/faq/iq skill.txt).
 *
 * The IQ a Gummi grants is derived ENTIRELY from the type chart — how the
 * Gummi's type fares against the eater's type(s) — so it generalizes to all
 * 1000+ gen-9 mons for free with no per-species table:
 *
 *   favourite (Gummi type == one of the mon's types) → +5
 *   super effective                                   → +4
 *   neutral                                           → +3
 *   not very effective                                → +2
 *   immune / doubly resisted                          → +1  (best of the two for dual types)
 *
 * Plus flat sources: Wonder Gummi +15, Nectar +10 (their `iq-gain` `flat` in
 * `item-registry.ts`), and the Rainbow Gummi (`allTypes`), a Gummi of every
 * type: the best of the 18 gains, which is its own type's +5 for any mon
 * with a type.
 *
 * IQ is a static per-mon progression value (0–999); feeding is a deliberate
 * hub/roster action on an owned member, so there is no netcode/RNG concern —
 * the gain is a pure function of (gummiType, monTypes).
 */

/** The 18 real types each have a Gummi; keyed by canonical @pkmn TypeName. */
export const GUMMI_TYPES: readonly TypeName[] = [
    'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark',
    'Steel', 'Fairy',
];

/** Max IQ a single mon can hold (EoS caps around here). */
export const MAX_IQ = 999;

/**
 * IQ granted by feeding a `gummiType` Gummi to a mon of `monTypes`.
 * Pure, deterministic, works for every generation.
 */
export function gummiIqGain(gummiType: TypeName, monTypes: TypeName[]): number {
    if (monTypes.includes(gummiType)) return 5; // favourite
    const gen = pmdGenerations.get(9);
    let best = 1;
    for (const t of monTypes) {
        // PMD effectiveness: 1.4 super / 1 neutral / 0.7 nve / 0.5 immune.
        const eff = calcPMDTypeEffectiveness(gummiType, [t], gen);
        const gain = eff > 1 ? 4 : eff === 1 ? 3 : eff >= 0.7 ? 2 : 1;
        best = Math.max(best, gain);
    }
    return best;
}

/**
 * The IQ an `iq-gain` item grants a mon of `monTypes`: its `flat` amount
 * (Wonder Gummi, Nectar), else the type-derived gain (for `allTypes`, the
 * Rainbow Gummi, the best over every Gummi type), else 0. The one rule for
 * a Gummi eaten in a dungeon, fed at the team desk, and used from the bag
 * or storage in town.
 */
export function iqGainFor(
    effect: { gummiType?: TypeName; flat?: number; allTypes?: true },
    monTypes: TypeName[],
): number {
    if (effect.flat !== undefined) return effect.flat;
    if (effect.allTypes) return Math.max(...GUMMI_TYPES.map(type => gummiIqGain(type, monTypes)));
    return effect.gummiType ? gummiIqGain(effect.gummiType, monTypes) : 0;
}

/**
 * The IQ a species-gated item (the Gravelyrock, `species-iq`) grants a
 * Pokémon of `species`: its `iq` for one of its `species`, else 0. Beside
 * `iqGainFor` so the dungeon's eat (`SaveService.applyGummiIq`) asks one
 * module for every IQ an item gives.
 */
export function speciesIqGain(effect: { species: readonly string[]; iq: number }, species: string): number {
    return isOneOfSpecies(species, effect.species) ? effect.iq : 0;
}

/** Clamp an IQ total to the valid range. */
export function clampIq(iq: number): number {
    return Math.max(0, Math.min(MAX_IQ, Math.round(iq)));
}

/**
 * IQ star rating (EoS displays IQ as stars). ~120 IQ per star, capped at 10★.
 * Returns a value in half-star steps for a "★★★½" style readout.
 */
export function iqStars(iq: number): number {
    return Math.min(10, Math.round((iq / 120) * 2) / 2);
}

/** "★★★½ (420 IQ)"-style label for the hub info boxes. */
export function iqLabel(iq: number): string {
    const stars = iqStars(iq);
    const full = Math.floor(stars);
    const half = stars - full >= 0.5;
    const glyphs = '★'.repeat(full) + (half ? '½' : '') || '—';
    return `${glyphs} (${iq} IQ)`;
}
