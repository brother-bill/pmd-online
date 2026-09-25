/**
 * The Lakeside fishing presentation rules as plain numbers and strings.
 * No three.js and no Angular, so the spec reads them directly and the view
 * and the tackle share one answer.
 */

/** A world-space point, three-free. */
export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

/** The phases the lake can reach. */
export type LakePhase = 'idle' | 'starting' | 'wait' | 'bite' | 'landed' | 'missed';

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

/** One configured interaction is available only while there is a bite. */
export type LakeAction = 'waiting' | 'strike';

export function lakeActionFor(phase: LakePhase): LakeAction {
    return phase === 'bite' ? 'strike' : 'waiting';
}

/** All phases except the bite wait for the next automatic action. */
export function lakeActionIdle(phase: LakePhase): boolean {
    return phase !== 'bite';
}

/** Explicit, so every key is greppable (validate:story-keys). */
export const LAKE_ACTION_KEYS: Readonly<Record<LakeAction, string>> = {
    waiting: 'story.fishing.ui.lake.action.waiting',
    strike: 'story.fishing.ui.lake.action.strike',
};

/**
 * What the canvas's accessible name adds for each phase (§3.4) — said on a
 * phase change, never per frame. Idle adds nothing: the scene is the view.
 */
export const LAKE_PHASE_SCENE_KEYS: Readonly<Partial<Record<LakePhase, string>>> = {
    starting: 'story.fishing.ui.lake.phase.cast',
    wait: 'story.fishing.ui.lake.phase.wait',
    bite: 'story.fishing.ui.lake.phase.bite',
    landed: 'story.fishing.ui.lake.phase.landed',
    missed: 'story.fishing.ui.lake.phase.missed',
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
