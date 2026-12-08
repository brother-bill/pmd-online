/**
 * Half EXP for a foe felled by regular attacks alone (owner 2026-12-07,
 * `BALANCE.regularOnlyExpScale`).
 *
 * The rule: a defeated enemy pays the reduced award only when EVERY point of
 * damage it took came from the regular attack (the leader's, a partner's, an
 * Extra or Quick Striker repeat of one). A move that landed on it at any
 * point (damage or a status), Struggle, a thrown item, a trap, a status tick
 * or anything else that hurt it pays the whole award, alone or mixed with
 * regular hits, whoever finished it.
 *
 * The ledger keeps one mark per enemy:
 * - absent: nothing has hurt it yet, as far as the ledger knows;
 * - a number: the HP the latest regular hit left it on, with nothing but
 *   regular hits having hurt it so far;
 * - `'mixed'`: something else hurt it (or a move landed on it). Final.
 *
 * Two keepers use it: `TurnEngine` for a floor it runs alone, and the party
 * floor's shared state (`FloorSimState.enemyRegularOnly`), which the floor
 * host freezes onto the ordered `enemyDefeated` (`regularOnly`).
 *
 * Damage nobody reports to the ledger (a trap, a tick, weather) is still
 * caught: a regular hit checks that the HP it leaves is what the last mark
 * minus its own damage allows. Less than that, and something else took the
 * difference in between. More (a heal) is fine, healing is not damage. And
 * a kill by anything but a regular hit leaves the mark above 0, so it pays
 * in full: only a regular hit that leaves its target on 0 HP writes 0.
 */
export type RegularOnlyMark = number | 'mixed';

/** The mark of an enemy something other than a regular attack hurt. */
export const MIXED_DAMAGE = 'mixed' as const;

/**
 * The mark after one regular-attack hit that dealt `damage` and left its
 * target on `hpAfter`. `fullHp` is the HP of a body nothing has hurt (its
 * max HP), read for the first hit when it is known.
 */
export function noteRegularHit(
    mark: RegularOnlyMark | undefined,
    damage: number,
    hpAfter: number,
    fullHp?: number,
): RegularOnlyMark {
    if (mark === MIXED_DAMAGE) return MIXED_DAMAGE;
    const after = Math.max(0, hpAfter);
    const before = mark ?? fullHp;
    if (before !== undefined && after < before - Math.max(0, damage)) return MIXED_DAMAGE;
    return after;
}

/**
 * Was this enemy felled by regular attacks alone? Only a regular hit that
 * left it on 0 HP writes a 0, and nothing writes over `'mixed'`.
 */
export function felledByRegularOnly(mark: RegularOnlyMark | undefined): boolean {
    return mark === 0;
}
