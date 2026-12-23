import type { TypeName } from '@pkmn/data';
import type { MoveExplosion } from './mechanics-types';

/**
 * Explorers of Sky's explosion (doc 83 §3.16, `TryExplosion` and
 * `CalcExplosionDamage` in the ROM): a leaf, so the damage formula
 * (`pmd-move-power.ts`) and the self-KO rule (`self-ko.ts`) read one table
 * without importing each other. The rest of the EoS facts are in
 * `self-ko.ts`'s file comment.
 */

/** `EXPLOSION_FIXED_DAMAGES` (overlay 29), by radius: what a non-team body takes. */
export const EOS_EXPLOSION_FOE_DAMAGE: Readonly<Record<MoveExplosion['radius'], number>> = Object.freeze({
    1: 40,
    2: 80,
});

/** The explosion of one radius, with its flat bite. */
export function explosionOf(radius: MoveExplosion['radius']): MoveExplosion {
    return Object.freeze({ radius, foeDamage: EOS_EXPLOSION_FOE_DAMAGE[radius] });
}

/** Explorers of Sky's explosions, by dex id. */
export const EOS_EXPLOSIONS = Object.freeze({
    explosion: explosionOf(2), // DoMoveExplosion
    selfdestruct: explosionOf(1), // DoMoveSelfdestruct
});

/** One body caught in an explosion, as `explosionDamage` reads it. */
export interface ExplosionBody {
    readonly hp: number;
    /** On the player's team (EoS's `!is_not_team_member`). */
    readonly onTeam: boolean;
    readonly types: readonly TypeName[] | readonly string[];
    /** A bag item's guard (doc 88 §8 EX-6f), absent without one. */
    readonly guard?: ExplosionGuard;
}

/** What a bag item leaves of an explosion: 1 damage, or half (EoS's effects 7 and 6). */
export type ExplosionGuard = 'one' | 'half';

/**
 * `damage` from an explosion once the body's guard has had its say, after
 * every other rule, as `CalcExplosionDamage` has it. Half is rounded down and
 * at least 1, this game's floor for a blast (EoS lets it reach 0). No guard
 * leaves the number alone.
 */
export function guardExplosion(damage: number, guard: ExplosionGuard | undefined): number {
    if (guard === undefined || damage <= 0) return damage;
    return guard === 'one' ? 1 : Math.max(1, Math.floor(damage / 2));
}

/**
 * What one body takes from an explosion (`CalcExplosionDamage`): a team
 * member half its current HP, rounded down and at least 1, anyone else the
 * blast's flat number, a Fire type half of either, and a bag item's guard
 * last.
 */
export function explosionDamage(blast: MoveExplosion, body: ExplosionBody): number {
    let damage = body.onTeam ? Math.floor(body.hp / 2) : blast.foeDamage;
    if ((body.types as readonly string[]).includes('Fire')) damage = Math.floor(damage / 2);
    return guardExplosion(body.onTeam ? Math.max(1, damage) : damage, body.guard);
}
