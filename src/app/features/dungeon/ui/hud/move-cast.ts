import type { MoveLockReason, MoveSlotSnapshot } from '../../lib/turn-system';
import type { DialogService } from '../../../../core/services/dialog/dialog.service';
import type { DungeonActionService } from '../../services/dungeon-action.service';
import { confirmFriendlyFire } from './friendly-fire-confirm';

/** Why a slot cannot be cast right now, or null when it can. */
export type MoveCastRefusal = 'empty' | 'sealed' | 'locked' | 'no-pp';

/**
 * The guard both quick casters share (doc 69 §12 risk 2): the move wheel and
 * the bottom bar's move cards. A Seal Trap shuts a slot as surely as an
 * empty PP bar does; sealed is reported first because it is the stranger of
 * the two and the one a player will not guess. A status that shuts the slot
 * (`lockedBy`: Taunt, Torment, Disable, Encore, Heal Block) comes next, so
 * the player learns it here rather than from the log after casting.
 */
export function moveCastRefusal(slot: MoveSlotSnapshot | null | undefined): MoveCastRefusal | null {
    if (!slot) return 'empty';
    if (slot.sealed) return 'sealed';
    if (slot.lockedBy) return 'locked';
    if (slot.currentPp <= 0) return 'no-pp';
    return null;
}

/** The short word a menu shows on a slot a status shuts ("Taunted"). */
export const MOVE_LOCK_WORD_KEYS: Readonly<Record<MoveLockReason, string>> = {
    taunt: 'dungeon.hud.moves.locked.taunt',
    terrified: 'dungeon.hud.moves.locked.terrified',
    torment: 'dungeon.hud.moves.locked.torment',
    disable: 'dungeon.hud.moves.locked.disable',
    encore: 'dungeon.hud.moves.locked.encore',
    healBlock: 'dungeon.hud.moves.locked.healBlock',
};

/** The reason in a sentence, for the slot's accessible name. */
export const MOVE_LOCK_REASON_KEYS: Readonly<Record<MoveLockReason, string>> = {
    taunt: 'dungeon.hud.moves.locked_aria.taunt',
    terrified: 'dungeon.hud.moves.locked_aria.terrified',
    torment: 'dungeon.hud.moves.locked_aria.torment',
    disable: 'dungeon.hud.moves.locked_aria.disable',
    encore: 'dungeon.hud.moves.locked_aria.encore',
    healBlock: 'dungeon.hud.moves.locked_aria.healBlock',
};

/** What `castMoveSlot` did. */
export type MoveCastOutcome = 'refused' | 'cast' | 'confirming';

export interface MoveCastDeps {
    readonly dialog: DialogService;
    readonly actions: Pick<DungeonActionService, 'submitAction'>;
    /** The friendly-fire prompt's words (`TranslationService.instant`). */
    readonly t: (key: string, params?: Record<string, unknown>) => string;
}

/**
 * Cast one move slot the one way a quick caster may: refuse a shut slot,
 * ask first when a teammate stands in a room-wide blast (canon, so it asks
 * rather than blocks; `friendly-fire-confirm.ts`), and otherwise submit the
 * attack through `DungeonActionService.submitAction`, which owns PP, the
 * turn gate, the buffered pick and MP round lockstep. Fires in the leader's
 * current facing.
 */
export function castMoveSlot(slot: MoveSlotSnapshot | null | undefined, deps: MoveCastDeps): MoveCastOutcome {
    if (!slot || moveCastRefusal(slot) !== null) return 'refused';
    const inBlast = slot.alliesInBlast ?? 0;
    if (inBlast > 0) {
        void confirmFriendlyFire(deps.dialog, slot.name, inBlast, deps.t).then(go => {
            if (go) deps.actions.submitAction({ type: 'attack', moveName: slot.name });
        });
        return 'confirming';
    }
    deps.actions.submitAction({ type: 'attack', moveName: slot.name });
    return 'cast';
}
