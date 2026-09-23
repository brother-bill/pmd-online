import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { KitchenDir } from '../../../shared/lib/kitchen/kitchen-protocol';

/**
 * Walking a chef around the kitchen: a held direction → the wire's `mv`
 * direction (doc 45 §3.3), and the wire's direction back → the facing a
 * sprite plays.
 *
 * The MOVE half of the service's input, and only that: it is what "walk its
 * floor during a service" (R2) needs, fed by the same three sources the
 * walker already reads — arrows/WASD, the pad's stick or d-pad, and the touch
 * deck's virtual stick (`gamepad-poll.ts` returns the virtual pad when no
 * real one is connected). Interact and work (`ia`, `wk`), `InteractEdge`,
 * hold-vs-toggle and the reach animation are R4's `input/` layer, which takes
 * this over.
 */

/** Wire order after 0 = stop: up, up-right, right, down-right, down, down-left, left, up-left. */
const WIRE_FACING: readonly Direction8[] = [
    'up',
    'up-right',
    'right',
    'down-right',
    'down',
    'down-left',
    'left',
    'up-left',
];

/** A stick below this magnitude is at rest (the walker's `padVector` deadzone is already applied). */
const REST = 0.2;

/**
 * Snap a direction vector (screen y down) to the nearest octant — the
 * walker's own rule (`HubWorldPlayer.updateDirection`: equal 45° arcs, so a
 * pad's never-quite-zero axis does not read as a diagonal). 0 at rest.
 */
export function moveDirFor(x: number, y: number): KitchenDir {
    if (Math.hypot(x, y) < REST) return 0;
    // atan2 with up = 0 and clockwise positive, so octant 0 is `up`.
    const angle = Math.atan2(x, -y);
    const octant = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
    return (octant + 1) as KitchenDir;
}

/** The facing a wire direction plays; 0 has none, so it keeps `fallback`. */
export function facingFor(dir: KitchenDir, fallback: Direction8 = 'down'): Direction8 {
    return dir === 0 ? fallback : WIRE_FACING[dir - 1];
}

/** Keyboard state → a vector: left/right and up/down each cancel to 0 when both are held. */
export function keyVector(keys: { left: boolean; right: boolean; up: boolean; down: boolean }): {
    x: number;
    y: number;
} {
    return {
        x: (keys.right ? 1 : 0) - (keys.left ? 1 : 0),
        y: (keys.down ? 1 : 0) - (keys.up ? 1 : 0),
    };
}
