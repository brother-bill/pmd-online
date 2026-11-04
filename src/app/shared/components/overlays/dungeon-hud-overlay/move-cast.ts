import type { MoveSlotSnapshot } from '../../../lib/dungeon/turn-system';
import type { DialogService } from '../../../../core/services/dialog/dialog.service';
import type { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { confirmFriendlyFire } from './friendly-fire-confirm';

/** Why a slot cannot be cast right now, or null when it can. */
export type MoveCastRefusal = 'empty' | 'sealed' | 'no-pp';

/**
 * The guard both quick casters share (doc 69 §12 risk 2): the move wheel and
 * the bottom bar's move cards. A Seal Trap shuts a slot as surely as an
 * empty PP bar does; sealed is reported first because it is the stranger of
 * the two and the one a player will not guess.
 */
export function moveCastRefusal(slot: MoveSlotSnapshot | null | undefined): MoveCastRefusal | null {
    if (!slot) return 'empty';
    if (slot.sealed) return 'sealed';
    if (slot.currentPp <= 0) return 'no-pp';
    return null;
}

/** What `castMoveSlot` did. */
export type MoveCastOutcome = 'refused' | 'cast' | 'confirming';

export interface MoveCastDeps {
    readonly dialog: DialogService;
    readonly actions: Pick<DungeonActionService, 'submitAction'>;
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
        void confirmFriendlyFire(deps.dialog, slot.name, inBlast).then(go => {
            if (go) deps.actions.submitAction({ type: 'attack', moveName: slot.name });
        });
        return 'confirming';
    }
    deps.actions.submitAction({ type: 'attack', moveName: slot.name });
    return 'cast';
}
