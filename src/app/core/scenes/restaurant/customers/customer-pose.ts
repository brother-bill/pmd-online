import { stageDirection } from '../../../../features/dungeon/lib/cutscene/cutscene-stage';
import type { StageActor } from '../../../../features/dungeon/lib/cutscene/cutscene-stage';
import type { Direction8 } from '../../../../features/dungeon/lib/dungeon-player/pmd-animation-driver';
import { cellCentre } from '../restaurant-map';

/**
 * How a café customer's body is posed — walking, standing, eating at their
 * table — for the shift's customers and the idle café's guests alike.
 */

export interface CustomerBody {
    actor: StageActor;
    facing: Direction8;
    mode: 'idle' | 'walk' | 'eat';
}

/** Seated: the way from a seat to its table. */
export function seatFacing(w: number, seat: number, table: number): Direction8 {
    const from = cellCentre(w, seat);
    const to = cellCentre(w, table);
    return stageDirection(to.x - from.x, to.y - from.y);
}

/** Play `mode` facing `facing`, restarting only what changed. */
export function poseCustomer(body: CustomerBody, mode: CustomerBody['mode'], facing: Direction8): void {
    const { driver, sprite } = body.actor;
    if (mode === 'eat') {
        // `Eat` plays once; start it again whenever it finishes, so a
        // meal is a loop — and a sheet without one sits in `Idle` (§4.3).
        if (body.mode !== 'eat' || facing !== body.facing || !sprite.anims.isPlaying) {
            driver.playNamed('Eat', facing);
        }
    } else if (mode !== body.mode || facing !== body.facing) {
        if (mode === 'walk') driver.playWalk(facing);
        else driver.setIdle(facing);
    }
    body.mode = mode;
    body.facing = facing;
    body.actor.direction = facing;
}
