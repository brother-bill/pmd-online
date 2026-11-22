import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { exitPathRect } from '../../../../core/scenes/district-kit/district-exit-signs';
import type { ExitSign } from '../../../../core/scenes/district-kit/district-exit-signs';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';

/**
 * The Dungeon Gate as a way out of the square (owner playtest 2026-11-22):
 * "just like the other sections in the pokemon square, it should have
 * arrows or some indicator like a light telling the user that something
 * other than the bulletin board is in that direction."
 *
 * On a square whose gate opens by touch (v5's `gateTrigger`) the gate had
 * no walk-up prompt and nothing drawn, so the only prompt in reach of the
 * east edge was the bulletin board's. This makes the touch strip an
 * `ExitSign` like the three roads' (`district-exit-signs.ts`), so the
 * shared `DistrictExitMarkers` draws it with the same gold outline, wash and
 * chevrons, and the walk-up prompt and the screen reader name it:
 * "Set Out Exploring →". It is not a scene exit: `HubWorldScene.useWalkUp`
 * answers its key by opening the gate, as walking into the strip does.
 *
 * Its prompt reach is `BALANCE.squarePromptReachPx.gate` (16 px off the
 * strip), and its drawn road patch is `BALANCE.squareGateMarker.pathLengthPx`
 * long, so neither reaches the board's zone (`square-prompt-zones.spec.ts`).
 *
 * At night the two gate lamps reach the mouth (`SQUARE_V5_LAMP_REACH`).
 *
 * Phaser-free: a spec builds the sign from a layout.
 */

/** The sign's name, and so its walk-up key's (`exitPromptKey('gate')`). */
export const SQUARE_GATE_SIGN = 'gate';

/** The destination's name, as the prompt and the announcement say it. */
export const SQUARE_GATE_PLACE_KEY = 'story.square.gate.place';
/** "Set Out Exploring →". */
export const SQUARE_GATE_PROMPT_KEY = 'story.square.gate.prompt';
/** What a screen reader hears as the strip comes into reach. */
export const SQUARE_GATE_ANNOUNCE_KEY = 'story.square.gate.announce';

/** The gate's sign on a square with a touch strip; null on one without (the shipped square). */
export function squareGateSign(
    gateTrigger: MapRect | undefined,
    map: { width: number; height: number },
): ExitSign | null {
    if (!gateTrigger) return null;
    const trigger = { ...gateTrigger };
    return {
        name: SQUARE_GATE_SIGN,
        // The gate hands off to the dungeon, through the Set Out dialog; no
        // scene is entered from the strip itself.
        to: Scenes.Dungeon,
        dir: 'right',
        trigger,
        path: exitPathRect(trigger, 'right', map, BALANCE.squareGateMarker.pathLengthPx),
        placeKey: SQUARE_GATE_PLACE_KEY,
        reachPx: BALANCE.squarePromptReachPx.gate,
    };
}
