/**
 * The bag items that answer a hit with something other than a status on the
 * attacker (doc 88 §8 EX-6c): the holder sometimes turns Invisible, speeds
 * up or warps away, or the attacker is sometimes slowed. `CombatResolver`
 * calls it after the holder's abilities and `answerWithCounterStatus`, off
 * the same grant record.
 *
 * The rules are Explorers of Sky's own (pret/pmd-sky at 0952645, the
 * reaction block of `ApplyDamage` in `src/overlay_29_02308FBC.c`):
 *
 *  - only an attacker within one tile, at any hit it lands, physical or
 *    special;
 *  - Invisible, the speed and the slow roll `BALANCE.exclusiveItems.
 *    hitReactionChance`, the constant the counter statuses roll;
 *  - the warp rolls `lowHpWarpChance`, and only while the holder has less
 *    than `lowHpWarpFraction` of its max HP left.
 *
 * What fails a test before the roll draws nothing, so a body without one of
 * these items leaves the seeded stream where it was.
 */
import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import type { DungeonEntity } from '../turn-system/entity-types';
import { who } from '../turn-system/log-ref';
import { exclusiveItemOfKind } from './exclusive-mechanics';

/** What answering a hit needs from the resolver. */
export interface HitReactionHooks {
    /** The seeded, host-authoritative gameplay stream. */
    rng(): number;
    /** Is the holder Invisible already? Then there is nothing to roll for. */
    isInvisible(holder: DungeonEntity): boolean;
    /** Turn the holder Invisible through the status engine. True when it took. */
    turnInvisible(holder: DungeonEntity): boolean;
    /** Move `body` one timed speed level, `source` as the one who did it. */
    changeSpeed(body: DungeonEntity, step: 1 | -1, source: DungeonEntity): void;
    /**
     * The holder leaves once the strike is over (`item` names what sent it).
     * Absent where nothing can warp (the Colosseum's pit): nothing is rolled.
     */
    warpAway?(holder: DungeonEntity, item: string): void;
    addMessage: AddMessage;
}

/** Low on HP as EoS reads it (`HasLowHealth`): less than a quarter of max HP, floored. */
export function isLowForWarp(stats: { hp: number; maxHp: number }): boolean {
    return stats.hp < Math.floor(stats.maxHp * BALANCE.exclusiveItems.lowHpWarpFraction);
}

/**
 * `holder`'s bag items answering a hit it survived. The caller has checked
 * that the attacker is another, living body that did not slip away
 * (Hit-and-Runner), and that the holder is free to act. Each item rolls on
 * its own; no Pokémon has two of them today.
 */
export function answerStruckHolder(attacker: DungeonEntity, holder: DungeonEntity, hooks: HitReactionHooks): void {
    if (chebyshev(attacker.position, holder.position) > 1) return;
    const { stats } = holder;
    const fires = () => hooks.rng() < BALANCE.exclusiveItems.hitReactionChance;
    const tookEffect = (item: string) =>
        hooks.addMessage('dungeon.log.ability.hit-stats', { name: who(holder), ability: item });

    const cloak = exclusiveItemOfKind(stats, 'invisibleWhenHit');
    if (cloak && !hooks.isInvisible(holder) && fires() && hooks.turnInvisible(holder)) tookEffect(cloak);

    const haste = exclusiveItemOfKind(stats, 'speedUpWhenHit');
    if (haste && fires()) {
        tookEffect(haste);
        hooks.changeSpeed(holder, 1, holder);
    }

    const slow = exclusiveItemOfKind(stats, 'attackerSlow');
    if (slow && fires()) {
        tookEffect(slow);
        hooks.changeSpeed(attacker, -1, holder);
    }

    const exit = exclusiveItemOfKind(stats, 'lowHpWarp');
    if (exit && hooks.warpAway && isLowForWarp(stats) && hooks.rng() < BALANCE.exclusiveItems.lowHpWarpChance) {
        hooks.warpAway(holder, exit);
    }
}
