import type { Direction8 } from '../../../shared/types/grid';
import type { KitchenDir } from '../lib/kitchen/kitchen-protocol';

/**
 * Walking a chef around the kitchen: a held direction → the wire's `mv`
 * direction (doc 45 §3.3), and the wire's direction back → the facing a
 * sprite plays.
 *
 * The MOVE half of the service's input, and only that: it is what "walk its
 * floor during a service" (R2) needs, fed by the same three sources the
 * walker already reads — arrows/WASD, the pad's stick or d-pad, and the touch
 * deck's virtual stick (`gamepad-poll.ts` returns the virtual pad when no
 * real one is connected) — and the facing sent beside it (`steerFacing`,
 * `stickDirFor`). Interact and work (`ia`, `wk`), `InteractEdge`,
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

/** Is a wire direction one of the four diagonals (up-right, down-right, down-left, up-left)? */
function isDiagonal(dir: KitchenDir): boolean {
    return dir === 2 || dir === 4 || dir === 6 || dir === 8;
}

/** Is `cardinal` one of `diagonal`'s two halves (↑ or → of ↑→)? Wire order puts them either side. */
function isHalfOf(cardinal: KitchenDir, diagonal: KitchenDir): boolean {
    return cardinal === diagonal - 1 || cardinal === (diagonal % 8) + 1;
}

/** A diagonal's two halves, horizontal first (wire order: 1 up, 3 right, 5 down, 7 left). */
function halvesOf(diagonal: KitchenDir): { x: KitchenDir; y: KitchenDir } {
    const a = (diagonal - 1) as KitchenDir;
    const b = ((diagonal % 8) + 1) as KitchenDir;
    return a === 3 || a === 7 ? { x: a, y: b } : { x: b, y: a };
}

/**
 * When the keys of each axis last went up (their keyups' own stamps): what a
 * stop read straight from a held diagonal uses to tell which half went up
 * first, and how long the other was held after it.
 */
export interface KeyReleaseStamps {
    readonly xUpAt: number;
    readonly yUpAt: number;
}

/**
 * The stick, snapped to eight ways WITH HYSTERESIS (owner 2026-11-26): the
 * octant the stick is already in holds it out to `hysteresisDeg` past its
 * own 45° arc, while a new octant is entered only inside its arc. So a stick
 * springing back to centre from a diagonal, which crosses a cardinal's arc on
 * the way, does not turn the chef to that cardinal, and a thumb resting on an
 * arc's edge does not flicker between two directions. 0 at rest, which also
 * forgets the octant. `current` is what this returned last frame.
 */
export function stickDirFor(x: number, y: number, current: KitchenDir, hysteresisDeg: number): KitchenDir {
    if (Math.hypot(x, y) < REST) return 0;
    if (current !== 0) {
        const angle = Math.atan2(x, -y);
        const centre = ((current - 1) * Math.PI) / 4;
        const off = Math.abs(Math.atan2(Math.sin(angle - centre), Math.cos(angle - centre)));
        if (off <= Math.PI / 8 + (hysteresisDeg * Math.PI) / 180) return current;
    }
    return moveDirFor(x, y);
}

/**
 * The facing latch (owner 2026-11-26, replacing #4264 item 5's release
 * grace): what the move filter remembers between frames. `face` is the
 * facing last sent; `diagonal` the diagonal a release is easing out of (0
 * for none), `held` the half of it still held and `droppedAt` when the other
 * half let go (null while both are held).
 */
export interface FacingLatch {
    readonly face: KitchenDir;
    readonly diagonal: KitchenDir;
    readonly held: KitchenDir;
    readonly droppedAt: number | null;
}

export const FACING_IDLE: FacingLatch = { face: 0, diagonal: 0, held: 0, droppedAt: null };

/**
 * One frame of the facing latch: the facing to send beside the move `dir`.
 *
 * The MOVE is never held back: `dir` goes out as it is, the frame it is
 * read, so a press starts the chef at once and letting go of a key turns or
 * stops them at once. Only the FACING is forgiving, and only on release:
 * letting go of a diagonal never lifts both keys (or centres a stick) on the
 * same instant, and the corner station a chef aimed at (the Diner's sink,
 * `facingTarget`) is faced only on the diagonal.
 *
 * - A diagonal faces itself.
 * - Dropping from a diagonal to one of its own halves keeps facing the
 *   diagonal while the chef walks the half, for `windowMs` from the drop.
 *   The other half let go too inside the window: the diagonal facing stays
 *   (a stop never turns a chef). The half still held when the window is up:
 *   the chef faces it from then on.
 * - Anything else (a cardinal from rest, a cardinal that is not one of its
 *   halves, another diagonal) faces itself at once.
 *
 * `changedAt` is when the input took the state it is in now (a key event's
 * own timestamp, so the window judges the player's hands rather than the
 * frame rate: a stop read on a late frame is still timed from the keyup);
 * `nowMs` the time this frame reads, on the same clock. Pure, so a spec
 * plays frames at any spacing it likes.
 *
 * `release` is for a stop read straight from a held diagonal: both keyups
 * landed between two frames (a frame late on a busy machine, or two keyups
 * closer than a frame), so no frame saw the half held between them. Their
 * stamps still say which went up first and how long the other was held, and
 * the window judges that gap as it judges any other: the stamps, never
 * which frame read them (the kitchen e2e's keyups 83 ms apart, read on one
 * frame on the deploy runner, run 46713486014).
 */
export function steerFacing(
    state: FacingLatch,
    dir: KitchenDir,
    changedAt: number,
    nowMs: number,
    windowMs: number,
    release?: KeyReleaseStamps,
): { face: KitchenDir; state: FacingLatch } {
    if (isDiagonal(dir)) return { face: dir, state: { face: dir, diagonal: dir, held: 0, droppedAt: null } };
    if (dir === 0) {
        // A stop never turns the chef — unless a half outlived its window
        // before the stop, and no frame read the window's end in between.
        let { held, droppedAt } = state;
        if (state.diagonal !== 0 && droppedAt === null && release) {
            const halves = halvesOf(state.diagonal);
            const xLast = release.xUpAt >= release.yUpAt;
            held = xLast ? halves.x : halves.y;
            droppedAt = Math.min(release.xUpAt, release.yUpAt);
        }
        const late = state.diagonal !== 0 && droppedAt !== null && changedAt - droppedAt >= windowMs;
        const face = late ? held : state.face;
        return { face, state: { ...FACING_IDLE, face } };
    }
    if (state.diagonal !== 0 && isHalfOf(dir, state.diagonal)) {
        const droppedAt = state.droppedAt ?? changedAt;
        if (nowMs - droppedAt < windowMs) {
            return { face: state.diagonal, state: { face: state.diagonal, diagonal: state.diagonal, held: dir, droppedAt } };
        }
    }
    return { face: dir, state: { ...FACING_IDLE, face: dir } };
}
