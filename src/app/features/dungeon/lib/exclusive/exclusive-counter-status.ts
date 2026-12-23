/**
 * The bag's `counterStatus` items (doc 88 §8 EX-6b): a Pokémon next to the
 * holder that damages it sometimes gets the item's status. Read by
 * `resolveDefenderOnHit` after the holder's abilities, off the same record as
 * every other kind (`exclusiveCounterStatuses`).
 *
 * The rules are Explorers of Sky's own (pret/pmd-sky at 0952645, the reaction
 * block of `ApplyDamage` in `src/overlay_29_02308FBC.c`, its table
 * `ov29_023535DC`, and the rolls in `src/overlay_29_0230BBAC.c`):
 *
 *  - only an attacker within one tile, at any hit it lands;
 *  - every item rolls the same chance, `BALANCE.exclusiveItems.
 *    counterStatusChance`;
 *  - paralysis, burn, sleep, infatuation and the poison, paralysis or sleep
 *    items need a PHYSICAL hit (the regular attack is one); the others answer
 *    any hit (`PHYSICAL_ONLY`);
 *  - infatuation needs an attacker of the other gender, tested before the
 *    roll, as Cute Charm does;
 *  - an item with several statuses draws once more to pick one, each as
 *    likely as the others.
 *
 * What fails a test before the roll draws nothing, so a body without one of
 * these items, and a hit that cannot set one off, leave the seeded stream
 * where it was.
 */
import { BALANCE } from '../../../../shared/config/balance.config';
import type { ExclusiveCounterStatus } from '../../../../shared/config/exclusive-items/exclusive-effects';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { EOS_CONSTRICTION_TURNS, EOS_SHADOW_HOLD_TURNS } from '../../../../shared/lib/pokemon-data/move-rules/trapping';
import type { StatusType } from '../../../../shared/types/status';
import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import type { ApplyStatusOptions, DungeonEntity } from '../turn-system/entity-types';
import { genderOf, isOppositeGender } from '../turn-system/gender';
import { who } from '../turn-system/log-ref';
import { exclusiveCounterStatuses, type ExclusiveHeldCounterStatus } from './exclusive-mechanics';

/** What answering a hit needs from the caller: the part of `AbilityHitHooks` these items use. */
export interface CounterStatusHooks {
    /** The seeded, host-authoritative gameplay stream. */
    rng(): number;
    /** Lay a status through the immunity-aware `StatusEngine` path. True when it stuck. */
    applyStatus(
        entity: DungeonEntity,
        status: StatusType,
        source?: DungeonEntity,
        data?: { moveName?: string },
        options?: ApplyStatusOptions,
    ): boolean;
    addMessage: AddMessage;
    /**
     * Seal one of `body`'s moves for the floor (`seal-move.ts`). True when
     * one was sealed. Absent in a harness that never reads those items.
     */
    sealMove?(body: DungeonEntity): boolean;
}

/** How one of EoS's status names lands here. */
interface LaidStatus {
    readonly status: StatusType;
    /** Laid with no author: a hold nobody squeezes. */
    readonly sourceless?: true;
    /** EoS's own length for it, in place of the status table's. */
    readonly turns?: readonly [number, number];
}

/**
 * EoS's status names as this game lays them. Two are the game's one
 * `immobilized`, told apart as `move-rules/trapping.ts` tells its moves
 * apart: Shadow Hold is Mean Look's (no author, so nobody squeezes it) and
 * Constriction is Bind's (the holder is its binder, so it squeezes and lets
 * go when the two part). Seal is missing on purpose: it is no `StatusType`
 * (`seal-move.ts`).
 */
const LAID: Readonly<Record<Exclude<ExclusiveCounterStatus, 'sealed'>, LaidStatus>> = {
    confusion: { status: 'confusion' },
    cringe: { status: 'cringe' },
    paralysis: { status: 'paralysis' },
    burn: { status: 'burn' },
    freeze: { status: 'freeze' },
    sleep: { status: 'sleep' },
    poison: { status: 'poison' },
    blinker: { status: 'blinker' },
    perishSong: { status: 'perishSong' },
    infatuation: { status: 'infatuation' },
    nightmare: { status: 'nightmare' },
    shadowHold: { status: 'immobilized', sourceless: true, turns: EOS_SHADOW_HOLD_TURNS },
    constriction: { status: 'immobilized', turns: EOS_CONSTRICTION_TURNS },
};

/** The statuses EoS lays for a physical hit alone (the rows whose roll is `ov29_0230D738`). */
const PHYSICAL_ONLY: ReadonlySet<ExclusiveCounterStatus> = new Set<ExclusiveCounterStatus>([
    'paralysis', 'burn', 'sleep', 'poison', 'infatuation',
]);

/** Whether this item can answer this attacker's hit at all. No draw. */
function canAnswer(item: ExclusiveHeldCounterStatus, attacker: DungeonEntity, holder: DungeonEntity, physical: boolean): boolean {
    if (!physical && item.statuses.some(status => PHYSICAL_ONLY.has(status))) return false;
    if (item.gender === undefined) return true;
    // Heart Tiara (Jynx and Smoochum, all female) names a male attacker.
    if (item.gender === 'male' && genderOf(attacker) !== 'M') return false;
    return isOppositeGender(holder, attacker);
}

/** Lay `status` on the attacker. True when it stuck; a refusal prints its own line. */
function lay(status: ExclusiveCounterStatus, attacker: DungeonEntity, holder: DungeonEntity, hooks: CounterStatusHooks): boolean {
    if (status === 'sealed') {
        // Decided (doc 88 §8 EX-6b): a boss's moves are never sealed. A seal
        // has no clock, and every state with one is capped on a boss.
        return !attacker.isBoss && (hooks.sealMove?.(attacker) ?? false);
    }
    const laid = LAID[status];
    return hooks.applyStatus(
        attacker,
        laid.status,
        laid.sourceless ? undefined : holder,
        undefined,
        laid.turns ? { turns: laid.turns } : undefined,
    );
}

/**
 * `holder`'s bag items answering a hit it survived. The caller has already
 * checked that the attacker is another, living body that did not slip away
 * (Hit-and-Runner). Each item rolls on its own, as in EoS, and beside the
 * holder's abilities: Cute Charm and Glameow Bow are two rolls.
 */
export function answerWithCounterStatus(
    attacker: DungeonEntity,
    holder: DungeonEntity,
    physical: boolean,
    hooks: CounterStatusHooks,
): void {
    const items = exclusiveCounterStatuses(holder.stats);
    if (items.length === 0 || chebyshev(attacker.position, holder.position) > 1) return;
    for (const item of items) {
        if (!canAnswer(item, attacker, holder, physical)) continue;
        if (hooks.rng() >= BALANCE.exclusiveItems.counterStatusChance) continue;
        const status = item.statuses.length > 1
            ? item.statuses[Math.floor(hooks.rng() * item.statuses.length)]
            : item.statuses[0];
        if (!lay(status, attacker, holder, hooks)) continue;
        const held = status !== 'sealed' && LAID[status].status === 'immobilized';
        hooks.addMessage(held ? 'dungeon.log.ability.immobilized' : 'dungeon.log.ability.affected', {
            name: who(attacker),
            source: who(holder),
            ability: item.name,
        });
    }
}
