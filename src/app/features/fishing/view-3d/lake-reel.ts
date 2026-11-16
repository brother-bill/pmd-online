/**
 * The Lakeside fishing presentation rules as plain numbers and strings.
 * No three.js and no Angular, so the spec reads them directly and the view
 * and the tackle share one answer.
 */

import { BALANCE } from '../../../shared/config/balance.config';

/** A world-space point, three-free. */
export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

/** The phases the lake can reach. */
export type LakePhase = 'idle' | 'starting' | 'wait' | 'bite' | 'reel' | 'landed' | 'missed';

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

/**
 * Where the line and bobber are, as drawn: hanging from the rod tip, out on
 * the water, or coming back to the rod after a catch or a miss.
 *
 * The service's phase alone cannot say this: it goes straight from `wait` /
 * `bite` to `landed` / `missed` and stays there until the next cast, so a
 * tackle drawn from the phase alone left the bobber floating in the water
 * under the result card and the Cast button (owner report, 2026-10-05).
 */
export type TacklePose = 'stowed' | 'out' | 'reeling';

export interface TackleState {
    readonly pose: TacklePose;
    /** When this pose began, on the presentation clock (ms). */
    readonly sinceMs: number;
}

/** A lake that has just opened: the bobber hangs from the rod. */
export const TACKLE_AT_REST: TackleState = { pose: 'stowed', sinceMs: 0 };

/**
 * The service's phase moved to `phase` (an edge). A cast from rest starts on
 * the rod, a line in the water is out, and a result reels the line in —
 * at once under reduced motion. Anything that ends the session (the pond
 * closing, a failed cast) stows the tackle where it is, so nothing is ever
 * left in the water for the next cast or the next visit.
 */
export function tackleOnPhase(state: TackleState, phase: LakePhase, nowMs: number, reducedMotion: boolean): TackleState {
    switch (phase) {
        case 'idle':
        case 'starting':
            return state.pose === 'stowed' ? state : { pose: 'stowed', sinceMs: nowMs };
        case 'wait':
        case 'bite':
        case 'reel':
            return state.pose === 'out' ? state : { pose: 'out', sinceMs: nowMs };
        case 'landed':
        case 'missed':
            if (state.pose !== 'out') return state;
            return { pose: reducedMotion ? 'stowed' : 'reeling', sinceMs: nowMs };
    }
}

/** The tackle at `nowMs`: a reel-in that has run its course is stowed. */
export function tackleAt(state: TackleState, nowMs: number, reducedMotion: boolean): TackleState {
    if (state.pose !== 'reeling') return state;
    if (!reducedMotion && nowMs - state.sinceMs < BALANCE.fish3dReelInMs) return state;
    return { pose: 'stowed', sinceMs: nowMs };
}

/** How far the reel-in has come, 0 at the water to 1 at the rod tip. */
export function reelInProgress(state: TackleState, nowMs: number): number {
    if (state.pose !== 'reeling') return state.pose === 'stowed' ? 1 : 0;
    return Math.min(1, Math.max(0, (nowMs - state.sinceMs) / BALANCE.fish3dReelInMs));
}

/**
 * The lake's one button, by phase. The player casts (owner playtest
 * 2026-09-27: nothing casts on its own), waits while the line is out, and
 * strikes on the bite, then HOLDS the same button to reel (owner ask
 * 2026-10-21: FriendSlop's hold-to-lift band); after a catch or a miss the lake is back at Cast once
 * the line has been reeled in — never while the bobber is still on its way
 * back, so the next cast always leaves from the rod.
 */
export type LakeAction = 'cast' | 'waiting' | 'reeling' | 'strike' | 'reel';

export function lakeActionFor(phase: LakePhase, tackle: TacklePose = 'stowed'): LakeAction {
    switch (phase) {
        case 'bite':
            return 'strike';
        case 'reel':
            return 'reel';
        case 'starting':
        case 'wait':
            return 'waiting';
        default:
            return tackle === 'reeling' ? 'reeling' : 'cast';
    }
}

/** A line in the water, or one on its way back, has nothing to press for. */
export function lakeActionIdle(phase: LakePhase, tackle: TacklePose = 'stowed'): boolean {
    const action = lakeActionFor(phase, tackle);
    return action === 'waiting' || action === 'reeling';
}

/** Explicit, so every key is greppable (validate:story-keys). */
export const LAKE_ACTION_KEYS: Readonly<Record<LakeAction, string>> = {
    cast: 'story.fishing.ui.lake.action.cast',
    waiting: 'story.fishing.ui.lake.action.waiting',
    reeling: 'story.fishing.ui.lake.action.reeling',
    strike: 'story.fishing.ui.lake.action.strike',
    reel: 'story.fishing.ui.lake.action.reel',
};

/**
 * What the canvas's accessible name adds for each phase (§3.4) — said on a
 * phase change, never per frame. At rest the line is ready to cast.
 */
export const LAKE_PHASE_SCENE_KEYS: Readonly<Partial<Record<LakePhase, string>>> = {
    idle: 'story.fishing.ui.lake.phase.cast',
    starting: 'story.fishing.ui.lake.phase.starting',
    wait: 'story.fishing.ui.lake.phase.wait',
    bite: 'story.fishing.ui.lake.phase.bite',
    reel: 'story.fishing.ui.lake.phase.reel',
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
