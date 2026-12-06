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
}

/**
 * What one body takes from an explosion (`CalcExplosionDamage`): a team
 * member half its current HP, rounded down and at least 1, anyone else the
 * blast's flat number, and a Fire type half of either.
 */
export function explosionDamage(blast: MoveExplosion, body: ExplosionBody): number {
    let damage = body.onTeam ? Math.floor(body.hp / 2) : blast.foeDamage;
    if ((body.types as readonly string[]).includes('Fire')) damage = Math.floor(damage / 2);
    return body.onTeam ? Math.max(1, damage) : damage;
}
