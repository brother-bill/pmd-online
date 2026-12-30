import { INPUT_ACTIONS, REST_CHORD } from '../../../../shared/config/input-bindings.config';
import type { InputBinding } from '../../../../shared/config/input-bindings.config';
import { VIRTUAL_PAD_ID } from '../../../../shared/lib/input/virtual-pad';
import type { HeldInputService } from '../../../../core/services/input/held-input.service';

/**
 * How the player rests right now (`INPUT_ACTIONS.DUNGEON_REST`, owner
 * 2026-12-30): by the shipped chord, Sprint held with the attack press, or by
 * a key or pad button of their own. Each side is its own: a key set for Rest
 * leaves a pad's chord alone, and once a side has its own route the chord
 * there is a plain attack again.
 */
export interface RestRoutes {
    /** Sprint with Space rests (else it swings). */
    readonly keyChord: boolean;
    /** Sprint with the pad's Ⓐ rests (else it swings). */
    readonly padChord: boolean;
    /** A key or button of the player's own is down. */
    readonly held: boolean;
    /** How often such a key has gone down so far, so a tap between two frames still counts. */
    readonly keyPresses: number;
}

/** The shipped routes: the chord on both, nothing else. */
export const SHIPPED_REST: RestRoutes = { keyChord: true, padChord: true, held: false, keyPresses: 0 };

/**
 * The routes on `pad`, the pad gameplay reads this frame. The touch deck
 * always rests by its own Ⓑ+Ⓐ: it plays as a pad but cannot be bound apart
 * from one, and does not draw every button a controller has.
 */
export function restRoutes(
    binding: InputBinding,
    input: Pick<HeldInputService, 'isHeld' | 'keyPresses'>,
    pad: Gamepad | null,
): RestRoutes {
    const deck = pad?.id === VIRTUAL_PAD_ID;
    return {
        keyChord: binding.keys.includes(REST_CHORD.KEY),
        padChord: deck || binding.buttons.includes(REST_CHORD.BUTTON),
        held: input.isHeld(INPUT_ACTIONS.DUNGEON_REST, deck ? null : pad),
        keyPresses: input.keyPresses(INPUT_ACTIONS.DUNGEON_REST),
    };
}
