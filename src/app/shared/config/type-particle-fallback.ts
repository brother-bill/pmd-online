/**
 * Per-type particle fallback (doc 30 §1.7) — the guarantee that no swing is
 * invisible.
 *
 * 73 moves carry an authored `particleKey` (pmd-move-overrides.ts); every
 * other move infers `Move_Name` from its display name and hopes the
 * 665-sheet particle manifest happens to have it. When it does not,
 * `ParticleLoaderService` resolves nothing and the move renders NOTHING —
 * the attack reads as if the game ignored the input.
 *
 * This table is the floor under that: one existing particle key per type,
 * played when the inferred key misses. It is deliberately NOT a guess at
 * the move's real animation — it is "something that reads as Fire" so the
 * player sees an attack happen, and `scripts/audit-move-vfx.ts` reports how
 * many moves are still living on it so PMD_MOVE_OVERRIDES can grow.
 *
 * ## Every key here was verified against the LIVE manifest
 *
 * `https://assets.tahatime.com/particle/manifest.json`, 2026-09-14, 665
 * sheets. They are FULL manifest keys (`Ember.None`, not `Ember`) on
 * purpose: the loader's short-key path prefix-matches, so a bare `Mud`
 * would resolve to five layers (`Mud_Bomb_Ball`, `Mud_Shot_Ball`, …) and a
 * bare `Gust` to five more. A full key takes the exact-match branch and
 * plays exactly one sheet.
 *
 * The obvious names are not all there — `Water_Gun`, `Thunder_Shock` and
 * `Bubble_Beam` do not exist in the dump — which is exactly why this table
 * is checked against the CDN rather than written from memory. Re-check it
 * with `pnpm run audit:move-vfx`.
 */

/** Move types PMD renders. `???`/typeless moves take the Normal row. */
export const TYPE_PARTICLE_FALLBACK: Readonly<Record<string, string>> = {
    Normal: 'Hit_Neutral.None',
    Fire: 'Ember.None',
    // No `Water_Gun` sheet exists — the bubble family is what PMD uses for
    // the low-tier water shots (pmd-move-overrides already points there).
    Water: 'Bubbles_Blue.None',
    // No `Thunder_Shock` sheet either; Spark is the generic electric burst.
    Electric: 'Spark.None',
    Grass: 'Magical_Leaf.None',
    Ice: 'Ice_Pieces.None',
    Fighting: 'Force_Palm.None',
    Poison: 'Sludge.None',
    Ground: 'Mud.None',
    Flying: 'Gust.None',
    Psychic: 'Wave_Circle_Pink.Dir5',
    Bug: 'Bug_Buzz.None',
    Rock: 'Rock_Pieces.None',
    Ghost: 'Shadow_Ball.None',
    Dragon: 'Dragon_Pulse_Ball.None',
    Dark: 'Dark_Pulse_Front.None',
    Steel: 'Flash_Cannon.None',
    Fairy: 'Captivate_Sparkles.None',
};

/** The last-resort key when a move has no usable type at all. */
export const DEFAULT_PARTICLE_FALLBACK = TYPE_PARTICLE_FALLBACK['Normal'];

/**
 * Types whose fallback is a BEAM, not a burst (doc 30 §3.3, ticket A5).
 *
 * `beam/manifest.json` has exactly one entry that reads as an element:
 * `Lightning`, a 128-tall bolt. So Electric is the one type whose
 * unauthored moves are better served by a line of light from the attacker
 * than by the `Spark.None` puff above — Thunderbolt has no sheet of its own
 * (nor do Thunder, Thunder Shock, Volt Tackle or Zap Cannon) and a puff at
 * the target is the reading "something electric happened somewhere".
 *
 * A row here REPLACES that type's `TYPE_PARTICLE_FALLBACK` burst rather than
 * layering over it; `Spark.None` stays in the table because moves that
 * NAME it (pmd-move-overrides) still resolve it as their own key.
 */
export const TYPE_BEAM_FALLBACK: Readonly<Record<string, string>> = {
    Electric: 'Lightning',
};

/** The beam that stands in for this type's burst, or undefined for none. */
export function fallbackBeamKeyForType(type?: string): string | undefined {
    return type ? TYPE_BEAM_FALLBACK[type] : undefined;
}

/**
 * The fallback sheet for a move's type. Unknown/typeless (`???`, Stellar,
 * a mod type) lands on Normal rather than on nothing — an unrecognised type
 * is precisely the case this table exists for.
 */
export function fallbackParticleKeyForType(type?: string): string {
    return (type && TYPE_PARTICLE_FALLBACK[type]) || DEFAULT_PARTICLE_FALLBACK;
}
