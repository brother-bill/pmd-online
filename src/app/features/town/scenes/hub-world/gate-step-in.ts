import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';

/**
 * Walking onto the dungeon gate opens it (owner 2026-10-21): "when you walk
 * into the dungeon gate it should open the dialog automatically".
 *
 * Position-based, never key-based, so it is the same for every way the
 * walker moves — keyboard, gamepad stick, touch joystick, tap-to-walk. The
 * `[E]` / pad-X walk-up prompt over the gate stays as it was; this is the
 * extra way in.
 *
 * The latch is what keeps it from being a trap. It fires once, on the step
 * IN, and then not again until the walker has stepped OUT of a wider band
 * — so dismissing the world map while standing on the updraft does not put
 * it straight back up, and a few pixels of drift on the zone's edge does not
 * either. Two more rules fall out of the same latch:
 *
 * - it starts DISARMED, so a walker who arrives already inside (a scene
 *   that sets the leader down on the gate, a cutscene that walks them there)
 *   has to leave and come back before it opens;
 * - a step in that lands while something else owns the screen (a dialog,
 *   a cutscene, the chat input) is spent, not deferred: the gate never pops
 *   up later on its own when that other thing closes.
 */
export interface GateStepInZone {
    /** Inside this (the walker sprite's point, as the walk-up prompt measures), a step in opens the gate. */
    readonly enter: MapRect;
    /** Outside this, the latch re-arms. It holds `enter` with a margin, so the edge cannot flicker. */
    readonly leave: MapRect;
}

/**
 * The square's gate zone, from the gate's own point (`SQUARE_STATIONS`'
 * `gate`, 881,318 — the south edge of the east road, under the updraft).
 *
 * A band across the WHOLE road, not a ring round the point: the road is
 * 32px deep there (sprite y 288…319, `gate-step-in.spec.ts` measures it off
 * the obstacle fixture), and a walker keeping to its north verge has walked
 * into the gate just as much as one on its south. It starts 12px short of
 * the point and runs on to the map's east edge, which is where the road
 * ends. The latch re-arms 28px west of the point — the bulletin board's
 * walk-up spot on the road in front of it (850,304) is past that, so
 * reading the board never opens the gate, and stepping back to it re-arms.
 */
export const GATE_ENTER_WEST_PX = 12;
export const GATE_LEAVE_WEST_PX = 28;
const GATE_ROAD_NORTH_PX = 40;
const GATE_ROAD_SOUTH_PX = 16;
const GATE_LEAVE_MARGIN_PX = 12;
const GATE_EAST_REACH_PX = 128;

export function gateStepInZone(gate: MapPoint): GateStepInZone {
    const top = gate.y - GATE_ROAD_NORTH_PX;
    const bottom = gate.y + GATE_ROAD_SOUTH_PX;
    const right = gate.x + GATE_EAST_REACH_PX;
    const enterLeft = gate.x - GATE_ENTER_WEST_PX;
    const leaveLeft = gate.x - GATE_LEAVE_WEST_PX;
    return {
        enter: { x: enterLeft, y: top, w: right - enterLeft, h: bottom - top },
        leave: {
            x: leaveLeft,
            y: top - GATE_LEAVE_MARGIN_PX,
            w: right - leaveLeft,
            h: bottom - top + GATE_LEAVE_MARGIN_PX * 2,
        },
    };
}

function inside(point: MapPoint, rect: MapRect): boolean {
    return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

export class GateStepInLatch {
    private armed = false;

    constructor(private readonly zone: GateStepInZone) {}

    /**
     * One frame. `walker` is the leader sprite's point, or null when there
     * is none (the latch then re-arms only once the walker is seen outside).
     * `blocked` is whether anything else owns the screen right now.
     *
     * Returns true on exactly the frame the gate should open.
     */
    step(walker: MapPoint | null, blocked: boolean): boolean {
        if (!walker) return false;
        if (!inside(walker, this.zone.leave)) {
            this.armed = true;
            return false;
        }
        if (!this.armed || !inside(walker, this.zone.enter)) return false;
        this.armed = false;
        return !blocked;
    }
}
