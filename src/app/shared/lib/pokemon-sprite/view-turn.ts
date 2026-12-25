import type { Scene } from 'phaser';
import type { Direction8 } from '../../types/grid';
import { deltaToDir, dirToDelta, rotateStepQuarterTurns } from '../grid/grid-util';
import { DUNGEON_SORT_MAX_Y } from './dungeon-depth';

/**
 * A scene whose camera has turned (Giratina's arena, `inverted-arena.ts`),
 * and the bodies in it standing upright all the same (owner 2026-12-24).
 *
 * The camera turns everything it draws, so a Pokémon would lie on its side
 * at 90° and stand on its head at 180°. `PMDAnimationDriver` reads the turn
 * here and undoes it for the body, its shadow and what it wears: the sprite
 * is turned back by as much, the row drawn is the way the body faces on the
 * SCREEN (`seenDirection`), and bodies sort by who is nearer the bottom of
 * the screen (`seenFeetY`). A body's `facing` stays the board's.
 *
 * What hangs over a head reads the turn off the body's own `rotation`
 * (`standingAt`), so it needs no scene.
 *
 * Kept on the scene, never in a module flag, as `enableDungeonYSort` is.
 */
export interface ViewTurn {
    /** The camera's turn, clockwise. */
    readonly radians: number;
    /** The same to the nearest quarter, 0 to 3: the row a body is drawn in. */
    readonly quarters: number;
}

const STRAIGHT: ViewTurn = { radians: 0, quarters: 0 };
const turned = new WeakMap<object, ViewTurn>();

/** Say how far `scene`'s camera is turned now. 0 puts every body back as drawn. */
export function setViewTurn(scene: Scene, radians: number): void {
    if (!radians) {
        turned.delete(scene);
        return;
    }
    const quarters = ((Math.round(radians / (Math.PI / 2)) % 4) + 4) % 4;
    turned.set(scene, { radians, quarters });
}

export function viewTurnOf(scene: Scene): ViewTurn {
    return turned.get(scene) ?? STRAIGHT;
}

/** The way a body facing `direction` on the board faces on a screen turned `quarters` clockwise. */
export function seenDirection(direction: Direction8, quarters: number): Direction8 {
    if (quarters % 4 === 0) return direction;
    const { x, y } = dirToDelta(direction);
    const { dx, dy } = rotateStepQuarterTurns(x, y, quarters);
    return deltaToDir(dx, dy);
}

/** How far down the screen `feet` stand, in the y-sort's world px: their own y on a straight view. */
export function seenFeetY(feet: { readonly x: number; readonly y: number }, radians: number): number {
    if (!radians) return feet.y;
    const down = Math.cos(radians);
    // Past 90° the board's far rows are the screen's near ones: count from the last row.
    return feet.x * Math.sin(radians) + feet.y * down + Math.max(0, -down) * DUNGEON_SORT_MAX_Y;
}

/** Where something goes that stands (`dx`, `dy`) from a body turned `rotation` to stand upright. */
export function standingAt(
    body: { readonly x: number; readonly y: number },
    rotation: number,
    dx: number,
    dy: number,
): { x: number; y: number } {
    if (!rotation) return { x: body.x + dx, y: body.y + dy };
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    return { x: body.x + dx * cos - dy * sin, y: body.y + dx * sin + dy * cos };
}

/** Turn `object` to `rotation`, touching it only when that changes something. */
export function turnTo(object: { rotation?: number; setRotation?(radians: number): unknown }, rotation: number): void {
    if ((object.rotation ?? 0) !== rotation) object.setRotation?.(rotation);
}
