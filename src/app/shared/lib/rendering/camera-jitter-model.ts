/**
 * The render-jitter model: what a walking sprite's SCREEN position does,
 * frame by frame, under a lerp-following camera at an integer zoom.
 *
 * This is not a guess about Phaser — it is a transcription of the two pieces
 * of arithmetic that decide where a pixel lands. On phaser 4.2.1:
 *
 *   1. `Camera#preRender` (src/cameras/2d/Camera.js:522-640)
 *        sx = Linear(sx, follow.x - originX, lerp.x)
 *        this.scrollX = sx;                        // continuous: v4 never
 *                                                  //   floors the scroll,
 *        matrix.translate(-sx - originX, …)        //   and bakes it into
 *                                                  //   the camera matrix
 *   2. `TransformerImage#run` (src/renderer/webgl/renderNodes/transformer/
 *      TransformerImage.js) — the quad, after the camera matrix, has every
 *      vertex `Math.round`ed when `willRoundVertices(camera, onlyTranslate)`
 *      says so. The default `vertexRoundMode` (`safeAuto`) says so only for
 *      a quad the camera neither scales nor rotates — never at zoom 5. But
 *      the game samples every texture NEAREST (`pixelArt: true`), and at an
 *      integer texel scale a quad whose corner sits at 52.4 fills exactly the
 *      pixels a quad at 52 would: the sampler rounds what the vertex did
 *      not. So a sprite still LANDS on `Math.round(screen)`.
 *
 * Phaser 3.90 (what the shipped fix was measured on) differed in step 1:
 * `if (this.roundPixels) sx = Math.floor(sx)` was written back into
 * `scrollX`, so the next frame lerped FROM the floored value — a feedback
 * loop that quantised the camera to a whole WORLD pixel, five screen pixels
 * at zoom 5. A walker covers `dungeonWalkSpeedPxPerSec / 60` = 1.6 world px a
 * frame; that camera could only answer in 1s and 2s, so it advanced 5 screen
 * px on some frames and 10 on others while every sprite advanced 8. That
 * grid is still here as `world-pixel`, the recorded before; Phaser 4 alone
 * is `none` with the sprites rounded.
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
 * - `world-pixel` — Phaser 3's own `roundPixels` behaviour: `Math.floor(scroll)`
 *   fed back into the next frame's lerp. Gone in Phaser 4; kept as the
 *   measured before.
 * - `screen-pixel` — the fix: `Math.round(scroll * zoom) / zoom`, so the
 *   camera can still move a single screen pixel at a time, and a world texel
 *   still lands on a whole screen pixel (the reason `roundPixels` existed).
 * - `none` — a continuous scroll: Phaser 4's `roundPixels`, or Phaser 3's
 *   with the flag off.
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
    /**
     * Whether a sprite lands on a whole screen pixel. Defaults to what each
     * grid meant on Phaser 3 — on unless `none` (the flag off), and only at
     * an integer zoom. Phaser 4 at any grid is `true` (see the header: the
     * NEAREST sampler rounds at an integer texel scale).
     */
    roundSprites?: boolean;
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
 * Where a world x lands on screen: `Math.round` when the sprite is rounded
 * (Phaser 3's `setQuad` wrote it `Math.floor(x + 0.5)`, the same number;
 * Phaser 4's `TransformerImage` or the NEAREST sampler, see the header).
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
        roundSprites,
    } = options;

    const anchor = viewportWidth / 2; // camera origin 0.5
    const pxPerMs = speedPxPerSec / 1000;
    const roundSprite = roundSprites ?? (grid !== 'none' && Number.isInteger(zoom));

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
