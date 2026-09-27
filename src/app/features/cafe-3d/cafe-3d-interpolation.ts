import { BALANCE } from '../../shared/config/balance.config';
import type { KitchenState } from '../../shared/lib/kitchen/kitchen-machine';

/**
 * What the 3D café draws each animation frame: the last two applied kitchen
 * ticks and how far the wall clock is into the next one.
 *
 * Owner playtest 2026-09-27: "movement is very choppy — it feels like moving
 * tile by tile instead of free control like the hub world." The kitchen
 * machine ticks at `BALANCE.restaurant.tickHz` (20 Hz) and the renderer ran
 * at the display's rate, drawing every actor at its LAST tick's position —
 * so at 60 Hz a walking chef held still for two frames in three and then
 * jumped a whole tick's stride. Nothing about the chef's motion was
 * quantized in the machine (a held direction moves it every tick); only the
 * drawing was.
 *
 * The fix is the one the 2D café already uses (`KitchenLink.frame()` →
 * `KitchenView.render`): draw every chef and customer at
 * `prev + (cur - prev) × alpha`, where
 * `alpha = (now − when cur was applied) / tick length`, clamped to 0…1 — the
 * session's own `interpolation()`. The picture runs one tick (50 ms) behind
 * the machine, which is what buys a position for every frame between two
 * ticks. The machine is untouched: this is render-side only, and no value
 * here ever goes back into an intent.
 */
export interface Cafe3dFrame {
    /** The last applied tick — everything that is not a position is drawn from this. */
    readonly state: KitchenState;
    /** The tick before `state`. */
    readonly prev: KitchenState;
    /** 0…1 through the tick after `state`: draw `prev → state` at this fraction. */
    readonly alpha: number;
}

export interface Cafe3dPoint {
    readonly x: number;
    readonly y: number;
}

/** The session's `interpolation()` shape (`KitchenInterpolation`). */
export interface Cafe3dInterpolationSource {
    readonly prev: KitchenState;
    readonly cur: KitchenState;
    readonly alpha: number;
}

/**
 * The frame to draw: the session's interpolation when it has one, else the
 * current state standing still (a session's first tick, a spectator's first
 * snapshot — there is no `prev` to come from yet).
 */
export function cafe3dFrameOf(interpolation: Cafe3dInterpolationSource | null, state: KitchenState): Cafe3dFrame {
    if (!interpolation || interpolation.cur !== state) return { state, prev: state, alpha: 1 };
    return { state, prev: interpolation.prev, alpha: clamp01(interpolation.alpha) };
}

/**
 * A point `alpha` of the way from `from` to `to`, in kitchen units.
 *
 * A move longer than a cell in one tick is not a walk — a chef placed at a
 * new day's spawn, a restarted service, a checkpoint loaded, a customer set
 * down at the door — so it is drawn at `to` at once rather than slid across
 * the room. A walking chef covers a small fraction of a cell per tick.
 */
export function cafe3dLerpPoint(from: Cafe3dPoint | undefined, to: Cafe3dPoint, alpha: number): Cafe3dPoint {
    if (!from) return { x: to.x, y: to.y };
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > BALANCE.restaurant.cellUnits) return { x: to.x, y: to.y };
    const a = clamp01(alpha);
    return { x: from.x + dx * a, y: from.y + dy * a };
}

/** Where to draw chef `index` this frame, in units; null when the roster has no such chef. */
export function cafe3dChefAt(frame: Cafe3dFrame, index: number): Cafe3dPoint | null {
    const to = frame.state.chefs[index];
    if (!to) return null;
    return cafe3dLerpPoint(frame.prev.chefs[index], to, frame.alpha);
}

/**
 * Where to draw member `member` of customer group `groupId` this frame, in
 * units. Groups come and go and are matched across the two ticks by id,
 * never by array position; a group that was not there a tick ago is drawn
 * where it is.
 */
export function cafe3dCustomerAt(frame: Cafe3dFrame, groupId: number, member: number): Cafe3dPoint | null {
    const to = frame.state.customers.find(group => group.id === groupId)?.members[member];
    if (!to) return null;
    const from = frame.prev.customers.find(group => group.id === groupId)?.members[member];
    return cafe3dLerpPoint(from, to, frame.alpha);
}

/**
 * Did the machine move this body over the last tick? What the walk cycle
 * follows — "moved", not "a key is held", so a chef pressed against a
 * counter stands as a walker pressed against a wall does. Compared tick to
 * tick, never frame to frame: two frames inside one tick read the same state
 * and would flicker the cycle off between ticks.
 */
export function cafe3dMoved(from: Cafe3dPoint | undefined, to: Cafe3dPoint): boolean {
    return !!from && (from.x !== to.x || from.y !== to.y);
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.min(1, Math.max(0, value));
}
