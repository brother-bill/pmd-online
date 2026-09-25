/**
 * Camera render-jitter measurement — the offline twin of
 * `__pmdTestApi.renderJitter()`.
 *
 * The in-app probe measures a REAL walk in a browser; this replays the same
 * two pieces of Phaser arithmetic (`Camera#preRender` and the quad's
 * rounding, both transcribed in camera-jitter-model.ts)
 * against the shipped tuning numbers, so a before/after can be produced
 * without standing up a dev server. They count the same thing — per-frame
 * screen-space deltas — so their numbers are comparable.
 *
 * Run:
 *   pnpm run measure:camera-jitter
 *   pnpm run measure:camera-jitter -- --json
 *   pnpm run measure:camera-jitter -- --frames 120 --jitter 0.2
 *
 * What to read: `flips` is the number of times a sprite walking in ONE
 * direction moved BACKWARDS on screen between two frames. That is the
 * artifact three reports have described as shaky/blurry allies. `spread` is
 * how far the per-frame delta ranges; a walker covers 8 screen px a frame at
 * zoom 5, so a healthy series sits near that and never goes negative.
 */
import { BALANCE } from '../src/app/shared/config/balance.config.ts';
import {
    deltaSpread,
    signFlips,
    simulateWalk,
} from '../src/app/shared/lib/rendering/camera-jitter-model.ts';
import type { ScrollGrid } from '../src/app/shared/lib/rendering/camera-jitter-model.ts';

const args = process.argv.slice(2);
const flag = (name: string, fallback: number): number => {
    const at = args.indexOf(`--${name}`);
    if (at < 0) return fallback;
    const value = Number(args[at + 1]);
    return Number.isFinite(value) ? value : fallback;
};
const asJson = args.includes('--json');
const frames = flag('frames', 60);
const frameJitter = flag('jitter', 0);

interface Candidate {
    label: string;
    grid: ScrollGrid;
    lerp: number;
    note: string;
    roundSprites?: boolean;
}

/**
 * The four cameras the third jitter ticket asked to be tried, in the order
 * it asked for them, then Phaser 4's own `roundPixels` (doc 47 P4-3).
 * `screen-pixel` is what ships.
 */
const CANDIDATES: Candidate[] = [
    {
        label: 'world-pixel grid, lerp 0.1',
        grid: 'world-pixel',
        lerp: BALANCE.dungeonCameraLerp,
        note: 'Phaser roundPixels=true — the pre-2026-09-22 shipped camera',
    },
    {
        label: 'no grid (roundPixels=false)',
        grid: 'none',
        lerp: BALANCE.dungeonCameraLerp,
        note: 'smooth scroll, but sprites+tiles lose their screen-pixel snap',
    },
    {
        label: 'world-pixel grid, lerp 1.0',
        grid: 'world-pixel',
        lerp: 1,
        note: 'camera pinned to the leader — re-floors a moving target every frame',
    },
    {
        label: 'screen-pixel grid, lerp 0.1',
        grid: 'screen-pixel',
        lerp: BALANCE.dungeonCameraLerp,
        note: 'SHIPPED (camera-pixel-grid.ts) — scroll on 1/zoom, sprites still snapped',
    },
    {
        label: 'Phaser 4 roundPixels, no grid, lerp 0.1',
        grid: 'none',
        roundSprites: true,
        lerp: BALANCE.dungeonCameraLerp,
        note: 'v4 without camera-pixel-grid — continuous scroll, sprites on the pixel grid',
    },
];

const rows = CANDIDATES.map(candidate => {
    const series = simulateWalk({
        zoom: BALANCE.dungeonZoom.base,
        speedPxPerSec: BALANCE.dungeonWalkSpeedPxPerSec,
        lerp: candidate.lerp,
        grid: candidate.grid,
        roundSprites: candidate.roundSprites,
        frames,
        frameJitter,
    });
    return {
        label: candidate.label,
        note: candidate.note,
        leaderFlips: signFlips(series.leader),
        allyFlips: signFlips(series.ally),
        leaderSpread: deltaSpread(series.leader),
        allySpread: deltaSpread(series.ally),
        series,
    };
});

if (asJson) {
    console.log(JSON.stringify({ frames, frameJitter, rows }, null, 2));
} else {
    const zoom = BALANCE.dungeonZoom.base;
    const perFrame = (BALANCE.dungeonWalkSpeedPxPerSec / 60) * zoom;
    console.log(
        `\nCamera render jitter — zoom ${zoom}, walk ${BALANCE.dungeonWalkSpeedPxPerSec}px/s ` +
            `(${perFrame} screen px/frame at 60fps), ${frames} frames, ` +
            `frame-time jitter ${Math.round(frameJitter * 100)}%\n`,
    );
    for (const row of rows) {
        console.log(`  ${row.label}`);
        console.log(`    ${row.note}`);
        console.log(
            `    reversals  leader ${row.leaderFlips}  ally ${row.allyFlips}` +
                `    spread  leader ${row.leaderSpread.join('..')}` +
                `  ally ${row.allySpread.join('..')}`,
        );
        console.log(`    camera Δpx  ${row.series.camera.slice(0, 24).join(' ')}`);
        console.log(`    leader Δpx  ${row.series.leader.slice(0, 24).join(' ')}`);
        console.log(`    ally   Δpx  ${row.series.ally.slice(0, 24).join(' ')}\n`);
    }
    console.log(
        '  Leader and ally series are identical by construction: the camera is one\n' +
            '  translation over the whole frame, so its quantisation error lands on\n' +
            '  every sprite equally. Take the live counterpart with\n' +
            '  __pmdTestApi.renderJitter(60) while walking.\n',
    );
}
