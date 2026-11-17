import { BALANCE } from '../../../../shared/config/balance.config';
import { randInt } from '../../../../shared/lib/util/rng';
import type { LightingPhase } from '../../../../shared/lib/lighting/lighting-clock';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';

/**
 * Spinda's Café from the street while nobody is cooking (owner 2026-11-06):
 * now and then a Pokémon steps out of the café's door and strolls off down
 * the lawn, or strolls up it and goes in. Pure ambience, like the room's own
 * crowd (`restaurant/ambience/cafe-crowd.ts`): nothing is scored, nothing is
 * solid, and each player sees their own.
 *
 * ## The lane
 *
 * One fixed walk, in px from the café's station anchor (Spinda's post in
 * the doorway, `restaurant` on `north.json`): out of the door onto the right
 * end of its doorstep (the approved café art's facade has one door, and
 * Spinda stands in it), across the step below her, down past `restaurant-door` (where a player leaving the café
 * stands) and on down the open strip of lawn between the picnic ground's
 * stump table and the east hedge, to where it fades. `cafe-street.spec.ts`
 * floods the walker's 16×16 body along every pixel of it against the map's
 * real colliders (`north-obstacles.json`): it never overlaps one, and never
 * reaches the Colosseum's painting, which is drawn over the lawn only while
 * the arena is open and so is not in that fixture.
 */
export const CAFE_STREET_LANE: readonly MapPoint[] = [
    // Out of the door, onto the right end of the doorstep (the painting's step runs ±10 px).
    { x: 10, y: 4 },
    // Below Spinda's feet, before the jar's corner (808,152) starts.
    { x: 0, y: 10 },
    // `restaurant-door`'s line, down to just past it.
    { x: 0, y: 58 },
    { x: 16, y: 76 },
    // Down the lawn, to above the Colosseum's painted towers (its image
    // starts at y 260 and spans x 717…823, `colosseumBuildingLayout`).
    { x: 16, y: 120 },
];

const S = BALANCE.restaurant.ambience.street;

/** Which way a stroller is going: out of the café and away, or up the lawn and in. */
export type StreetWay = 'out' | 'in';

export interface StreetStroller {
    id: number;
    species: string;
    way: StreetWay;
    /** Px walked along the lane so far. */
    walked: number;
}

/** The lane in world px for a café anchored at `anchor`. */
export function streetLane(anchor: MapPoint, lane: readonly MapPoint[] = CAFE_STREET_LANE): MapPoint[] {
    return lane.map(p => ({ x: anchor.x + p.x, y: anchor.y + p.y }));
}

/** The lane's length, px. */
export function laneLength(lane: readonly MapPoint[]): number {
    let total = 0;
    for (let i = 1; i < lane.length; i++) total += Math.hypot(lane[i].x - lane[i - 1].x, lane[i].y - lane[i - 1].y);
    return total;
}

/** Where `s` px along `lane` is, and the way it heads there. */
export function pointAlong(lane: readonly MapPoint[], s: number): { x: number; y: number; dx: number; dy: number } {
    let left = Math.max(0, s);
    for (let i = 1; i < lane.length; i++) {
        const a = lane[i - 1];
        const b = lane[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (left <= len || i === lane.length - 1) {
            const f = len === 0 ? 0 : Math.min(1, left / len);
            return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, dx: b.x - a.x, dy: b.y - a.y };
        }
        left -= len;
    }
    const end = lane[lane.length - 1];
    return { x: end.x, y: end.y, dx: 0, dy: 1 };
}

/** A stroller's place on the lane: position, heading, and how faded in they are (0 at either end). */
export function strollerAt(
    lane: readonly MapPoint[],
    stroller: StreetStroller,
): { x: number; y: number; dx: number; dy: number; alpha: number } {
    const length = laneLength(lane);
    const fadePx = (S.walkPxPerSecond * S.fadeMs) / 1000;
    const s = stroller.way === 'out' ? stroller.walked : length - stroller.walked;
    const at = pointAlong(lane, s);
    const heading = stroller.way === 'out' ? { dx: at.dx, dy: at.dy } : { dx: -at.dx, dy: -at.dy };
    const alpha = Math.max(0, Math.min(1, stroller.walked / fadePx, (length - stroller.walked) / fadePx));
    return { x: at.x, y: at.y, ...heading, alpha };
}

/** How many may be on the lane at once: one at a time at night, two otherwise. */
export function streetCap(phase: LightingPhase): number {
    return phase === 'night' ? 1 : 2;
}

/**
 * Who walks the lane, and when. Sparse, and sparser at night: the gap
 * stretches by the room's own `arrivalGapMult`.
 */
export class CafeStreet {
    readonly strollers: StreetStroller[] = [];
    private nextId = 1;
    private untilNextMs: number;

    constructor(
        private readonly lane: readonly MapPoint[],
        private readonly cast: readonly string[],
        private readonly rng: () => number,
    ) {
        // The first one soon after you arrive: a lawn you only ever see empty reads as dead.
        this.untilNextMs = this.gapMs('day') * 0.3;
    }

    /** `dtMs` of the street. `open` false: nobody new comes (the café is shut); those walking carry on. */
    step(dtMs: number, phase: LightingPhase, open: boolean): void {
        const length = laneLength(this.lane);
        const stride = (S.walkPxPerSecond * dtMs) / 1000;
        for (const stroller of this.strollers) stroller.walked += stride;
        for (let i = this.strollers.length - 1; i >= 0; i--) {
            if (this.strollers[i].walked >= length) this.strollers.splice(i, 1);
        }
        this.untilNextMs -= dtMs;
        if (this.untilNextMs > 0) return;
        this.untilNextMs = this.gapMs(phase);
        if (!open || this.cast.length === 0 || this.strollers.length >= streetCap(phase)) return;
        const way: StreetWay = this.rng() < 0.5 ? 'out' : 'in';
        // Two going the same way keep a gap between them: never stacked on one spot.
        const clear = this.strollers.every(s => s.way !== way || s.walked > 24);
        if (!clear) return;
        this.strollers.push({ id: this.nextId++, species: this.cast[randInt(this.cast.length, this.rng)], way, walked: 0 });
    }

    /** Everybody off the lane at once (a cutscene wants the lawn). */
    clear(): void {
        this.strollers.length = 0;
    }

    private gapMs(phase: LightingPhase): number {
        const [lo, hi] = S.gapSeconds;
        const mult = BALANCE.restaurant.ambience.arrivalGapMult[phase] ?? 1;
        return (lo + (hi - lo) * this.rng()) * 1000 * mult;
    }
}
