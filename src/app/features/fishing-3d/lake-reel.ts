import { FISHING_3D } from '../../shared/config/fishing-3d.config';
import type { FishingUiPhase } from '../../core/services/fishing/fishing.service';
import type { RodPull3d, SwimDir3d } from '../../shared/lib/fishing/fishing-machine-3d';
import type { PullVector } from './lakeside-camera';

/**
 * The Lakeside reel's presentation rules (doc 44 §2.1, §2.5, §3.4) as plain
 * numbers and strings: what the rod means, where the bobber flies, how the
 * fish drifts, what the action button says and what the scene is called.
 * No three.js and no Angular, so the spec reads them directly and the view
 * and the tackle share one answer.
 */

const R = FISHING_3D.reel;

/** A world-space point, three-free. */
export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

/**
 * The rod the machine is told about, from the camera's pull vector (y DOWN,
 * the Gamepad API's): the dominant axis past `threshold`, else slack. Down
 * is `back` — the rod pulled towards the player — and up is `forward`, which
 * only exists so an `away` fish can be followed by mistake (doc 44 §2.2).
 */
export function rodPullFromVector(v: PullVector, threshold = R.pullThreshold): RodPull3d | null {
    const ax = Math.abs(v.x);
    const ay = Math.abs(v.y);
    if (Math.max(ax, ay) < threshold) return null;
    if (ax >= ay) return v.x > 0 ? 'right' : 'left';
    return v.y > 0 ? 'back' : 'forward';
}

/**
 * A point on a parabolic hop from `from` to `to`, `t` in [0, 1], peaking
 * `height` over the straight line between them — the cast's bobber and the
 * catch's leap both fly on it.
 */
export function arcPoint(from: Vec3, to: Vec3, t: number, height: number): Vec3 {
    const k = Math.min(1, Math.max(0, t));
    return {
        x: from.x + (to.x - from.x) * k,
        y: from.y + (to.y - from.y) * k + 4 * height * k * (1 - k),
        z: from.z + (to.z - from.z) * k,
    };
}

/** Where a swim direction heads, as a unit XZ step (the leader looks down -z). */
const SWIM_HEADING: Readonly<Record<SwimDir3d, { x: number; z: number }>> = {
    left: { x: -1, z: 0 },
    right: { x: 1, z: 0 },
    away: { x: 0, z: -1 },
};

/**
 * The fish's next offset from the bobber's rest, XZ: it swims its segment's
 * way at `fishSpeed` and stays inside the box around the bobber, drifting
 * back towards the line on the axis it is not swimming along — so the wake
 * always reads as heading the way the machine says, never parked on a wall.
 */
export function stepFishOffset(
    offset: { x: number; z: number },
    swim: SwimDir3d,
    dtSec: number,
): { x: number; z: number } {
    const heading = SWIM_HEADING[swim];
    const step = R.fishSpeed * dtSec;
    const settle = Math.min(1, dtSec * 1.5);
    let x = offset.x + heading.x * step;
    let z = offset.z + heading.z * step;
    if (heading.x === 0) x -= x * settle;
    if (heading.z === 0) z -= z * settle;
    return {
        x: Math.min(R.fishRangeX, Math.max(-R.fishRangeX, x)),
        z: Math.min(0, Math.max(-R.fishRangeAway, z)),
    };
}

/** The one button that casts, strikes and stops the marker, per phase. */
export type LakeAction = 'cast' | 'strike' | 'stop' | 'reeling' | 'again';

export function lakeActionFor(phase: FishingUiPhase): LakeAction {
    switch (phase) {
        case 'idle':
        case 'starting':
            return 'cast';
        case 'wait':
        case 'bite':
            return 'strike';
        case 'wrangle':
        case 'reel':
            return 'reeling';
        case 'timing':
            return 'stop';
        default:
            return 'again';
    }
}

/** The phases whose button does nothing when pressed (it says why instead). */
export function lakeActionIdle(phase: FishingUiPhase): boolean {
    return phase === 'starting' || phase === 'wrangle' || phase === 'reel';
}

/** Explicit, so every key is greppable (validate:story-keys). */
export const LAKE_ACTION_KEYS: Readonly<Record<LakeAction, string>> = {
    cast: 'story.fishing.ui.lake.action.cast',
    strike: 'story.fishing.ui.lake.action.strike',
    stop: 'story.fishing.ui.lake.action.stop',
    reeling: 'story.fishing.ui.lake.action.reeling',
    again: 'story.fishing.ui.lake.action.again',
};

/**
 * What the canvas's accessible name adds for each phase (§3.4) — said on a
 * phase change, never per frame. Idle adds nothing: the scene is the view.
 */
export const LAKE_PHASE_SCENE_KEYS: Readonly<Partial<Record<FishingUiPhase, string>>> = {
    starting: 'story.fishing.ui.lake.phase.cast',
    wait: 'story.fishing.ui.lake.phase.wait',
    bite: 'story.fishing.ui.lake.phase.bite',
    wrangle: 'story.fishing.ui.lake.phase.wrangle',
    timing: 'story.fishing.ui.lake.phase.timing',
    landed: 'story.fishing.ui.lake.phase.landed',
    escaped: 'story.fishing.ui.lake.phase.escaped',
    missed: 'story.fishing.ui.lake.phase.missed',
};

/** The HUD's "pull this way" word for each swim, beside the fish's arrow. */
export const LAKE_PULL_KEYS: Readonly<Record<SwimDir3d, string>> = {
    left: 'story.fishing.ui.lake.pull.right',
    right: 'story.fishing.ui.lake.pull.left',
    away: 'story.fishing.ui.lake.pull.back',
};

/** The fish's direction as a glyph — a shape, never a colour (§2.2). */
export const SWIM_GLYPHS: Readonly<Record<SwimDir3d, string>> = {
    left: '←',
    right: '→',
    away: '↑',
};

/**
 * The lines `next` added over `prev`, for a log capped at a length: the
 * longest tail of `prev` that `next` starts with is what was already said.
 * `FishingService` keeps the last eight lines, so a full log shifts by one
 * and only the new one comes back.
 */
export function addedLines(prev: readonly string[], next: readonly string[]): string[] {
    for (let k = Math.min(prev.length, next.length); k > 0; k--) {
        let same = true;
        for (let i = 0; i < k && same; i++) same = prev[prev.length - k + i] === next[i];
        if (same) return next.slice(k);
    }
    return [...next];
}
