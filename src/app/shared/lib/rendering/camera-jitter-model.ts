/**
 * The render-jitter model: what a walking sprite's SCREEN position does,
 * frame by frame, under a lerp-following camera at an integer zoom.
 *
 * This is not a guess about Phaser — it is a transcription of the two pieces
 * of arithmetic that decide where a pixel lands, both from phaser 3.90.0:
 *
 *   1. `Camera.preRender` (src/cameras/2d/Camera.js:489)
 *        sx = Linear(sx, follow.x - originX, lerp.x)
 *        if (this.roundPixels) { sx = Math.floor(sx); }
 *        this.scrollX = sx;                       // ← the floored value is
 *                                                 //   what next frame lerps
 *                                                 //   FROM. It is a feedback
 *                                                 //   loop, not a display
 *                                                 //   rounding.
 *   2. `TransformMatrix.setQuad` (src/gameobjects/components/TransformMatrix.js:926)
 *        rx0 = Math.floor(x0 + 0.5)               // whole SCREEN px, and the
 *                                                 //   rest of the quad is
 *                                                 //   shifted by the same dx
 *      reached for every Sprite/Image/Text/TilemapLayer via
 *      `MultiPipeline.batchTexture`, which passes `camera.renderRoundPixels`
 *      — itself `roundPixels && Number.isInteger(zoom)`.
 *
 * So `roundPixels` on the camera does TWO different jobs off one flag, and
 * the first one is the expensive one: **the scroll is quantised to a whole
 * WORLD pixel, which at zoom 5 is five screen pixels.** A walker covers
 * `dungeonWalkSpeedPxPerSec / 60` = 1.6 world px a frame; the camera can only
 * answer that in 1s and 2s, so it advances 5 screen px on some frames and 10
 * on others while every sprite advances 8. The difference is what the eye
 * sees, and it changes sign twice a frame-pair.
 *
 * `simulateWalk` below runs that loop and reports the per-frame screen deltas
 * for the leader (integrated per frame, `DungeonPlayer.updateMovement`) and
 * for an ally (a linear tween, `EnemyEntity.executeMove`) — the two motion
 * models grid-walk.ts describes. `pnpm run measure:camera-jitter` prints the
 * series; `camera-jitter-model.spec.ts` locks the verdicts.
 *
 * Deliberately app-import-free and Phaser-import-free: the caller supplies
 * the tuning numbers (they live in BALANCE), so this file can run under
 * `node --experimental-strip-types` in a script and under vitest in a spec
 * without dragging a game in.
 */

/**
 * What the camera's scroll is quantised to before the frame is drawn.
 *
 * - `world-pixel` — Phaser's own `roundPixels` behaviour: `Math.floor(scroll)`.
 * - `screen-pixel` — the fix: `Math.round(scroll * zoom) / zoom`, so the
 *   camera can still move a single screen pixel at a time, and a world texel
 *   still lands on a whole screen pixel (the reason `roundPixels` existed).
 * - `none` — `roundPixels = false`: a continuous scroll, and no sprite
 *   rounding either, because the same flag drives `renderRoundPixels`.
 */
export type ScrollGrid = 'world-pixel' | 'screen-pixel' | 'none';

export interface WalkProbeOptions {
    /** Camera zoom. Integer, or sprite rounding is off in Phaser too. */
    zoom: number;
    /** Walk pace in px/sec — `BALANCE.dungeonWalkSpeedPxPerSec`. */
    speedPxPerSec: number;
    /** Camera follow lerp — `BALANCE.dungeonCameraLerp`. */
    lerp: number;
    /** Which grid the scroll is quantised to. */
    grid: ScrollGrid;
    /** Frames to sample. */
    frames?: number;
    /** Nominal frame time in ms. */
    dtMs?: number;
    /** Camera viewport width in px (origin 0.5 ⇒ half of it is the anchor). */
    viewportWidth?: number;
    /**
     * Fractional spread of frame times, 0..1 — a real browser does not hand
     * out 16.667ms forever. `0.2` means each frame is dt ±10%, drawn from a
     * seeded LCG so the series is reproducible (no `Math.random` here: this
     * is read as a measurement).
     */
    frameJitter?: number;
    /** Seed for that jitter. */
    seed?: number;
}

export interface WalkProbeSeries {
    /** Per-frame screen-x delta of the leader (the camera's follow target). */
    leader: number[];
    /** Per-frame screen-x delta of an ally one tile behind, same pace. */
    ally: number[];
    /** Per-frame screen-x delta of the camera itself, for context. */
    camera: number[];
}

const DEFAULT_FRAMES = 60;
const DEFAULT_DT_MS = 1000 / 60;
const DEFAULT_VIEWPORT_W = 1920;
/** A tile, in world px — only used to stand the ally behind the leader. */
const ALLY_TRAIL_PX = 24;
/** Frames spent settling the camera before the walk is sampled. */
const SETTLE_FRAMES = 300;

/** Phaser's `Math.Linear`, verbatim. */
function linear(from: number, to: number, t: number): number {
    return (to - from) * t + from;
}

/** Quantise a scroll value onto `grid`. */
export function snapScroll(scroll: number, zoom: number, grid: ScrollGrid): number {
    switch (grid) {
        case 'world-pixel':
            return Math.floor(scroll);
        case 'screen-pixel':
            return Math.round(scroll * zoom) / zoom;
        case 'none':
            return scroll;
    }
}

/**
 * Where a world x lands on screen, as `setQuad` would put it.
 *
 * The constant part of Phaser's camera matrix (viewport origin, camera x) is
 * a fixed offset that cancels in every delta taken here, so it is left out.
 */
export function projectToScreenPx(
    worldX: number,
    scrollX: number,
    zoom: number,
    roundSprite: boolean,
): number {
    const screen = (worldX - scrollX) * zoom;
    return roundSprite ? Math.floor(screen + 0.5) : screen;
}

/** Deterministic frame-time wobble: a 32-bit LCG, seeded by the caller. */
function frameClock(dtMs: number, jitter: number, seed: number): () => number {
    let state = seed >>> 0 || 1;
    return () => {
        if (jitter <= 0) return dtMs;
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return dtMs * (1 + jitter * (state / 0x100000000 - 0.5));
    };
}

/**
 * Walk the leader and one ally in a straight line at the shared pace and
 * report what each one's screen x DID, frame to frame.
 *
 * Both walk at `speedPxPerSec` from the same tick, which is what the shipped
 * code does today (grid-walk.ts: distance over a constant speed; turn-engine
 * puts the ally's tween and the leader's step in one movement batch). So any
 * difference between the two series is the renderer's, not the turn loop's —
 * and there is none, which is the finding.
 */
export function simulateWalk(options: WalkProbeOptions): WalkProbeSeries {
    const {
        zoom,
        speedPxPerSec,
        lerp,
        grid,
        frames = DEFAULT_FRAMES,
        dtMs = DEFAULT_DT_MS,
        viewportWidth = DEFAULT_VIEWPORT_W,
        frameJitter = 0,
        seed = 1,
    } = options;

    const anchor = viewportWidth / 2; // camera origin 0.5
    const pxPerMs = speedPxPerSec / 1000;
    const roundSprite = grid !== 'none' && Number.isInteger(zoom);

    let leader = 5000;
    let ally = leader - ALLY_TRAIL_PX;
    let scroll = snapScroll(leader - anchor, zoom, grid);
    for (let i = 0; i < SETTLE_FRAMES; i++) {
        scroll = snapScroll(linear(scroll, leader - anchor, lerp), zoom, grid);
    }

    const nextDt = frameClock(dtMs, frameJitter, seed);
    const series: WalkProbeSeries = { leader: [], ally: [], camera: [] };
    let prevLeader = projectToScreenPx(leader, scroll, zoom, roundSprite);
    let prevAlly = projectToScreenPx(ally, scroll, zoom, roundSprite);
    let prevScroll = scroll;

    for (let f = 0; f < frames; f++) {
        const dt = nextDt();
        leader += pxPerMs * dt;
        ally += pxPerMs * dt;
        scroll = snapScroll(linear(scroll, leader - anchor, lerp), zoom, grid);

        const leaderPx = projectToScreenPx(leader, scroll, zoom, roundSprite);
        const allyPx = projectToScreenPx(ally, scroll, zoom, roundSprite);
        series.leader.push(round2(leaderPx - prevLeader));
        series.ally.push(round2(allyPx - prevAlly));
        series.camera.push(round2((scroll - prevScroll) * zoom));
        prevLeader = leaderPx;
        prevAlly = allyPx;
        prevScroll = scroll;
    }
    return series;
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

/**
 * How many times the series reverses direction — the jitter figure.
 *
 * A sprite walking one way should never move backwards on screen; every
 * reversal here is a frame where the picture jumped the other way. Zeroes do
 * not count as a reversal (a stalled frame is a pause, not a jump).
 */
export function signFlips(series: number[]): number {
    let flips = 0;
    let last = 0;
    for (const value of series) {
        const sign = Math.sign(value);
        if (sign === 0) continue;
        if (last !== 0 && sign !== last) flips++;
        last = sign;
    }
    return flips;
}

/** Widest excursion in the series — `[min, max]` of the per-frame deltas. */
export function deltaSpread(series: number[]): [number, number] {
    return [Math.min(...series), Math.max(...series)];
}
