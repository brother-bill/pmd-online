import { mulberry32 } from '@singularity/pmd-contracts';
import type { StagePoint } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { PixelBuffer, WaterMaskSpec } from '../district/district-water-mask';

/**
 * The beach the hero wakes on (doc 15 A1-1), as data.
 *
 * One screen, no walker, no colliders: the cold open is staged, never
 * played in. The stage is 640×360 world px, which is exactly the 1920×1080
 * canvas at the zoom every outdoor map uses (3), so the camera never moves
 * and nothing is cropped on any screen (the canvas is FIT, always 16:9).
 *
 * Everything that acts stands in the upper two thirds: the story box
 * covers the bottom quarter of the canvas (world y ≳ 270) for most of the
 * scene, so the sea, the surf line and the cast are all above it.
 *
 * **The art is a placeholder.** No painting on the CDN is a dusk shoreline —
 * the Landing (`feature/district/south.png`) is a meadow with a strip of
 * sand and a tiled sea, and the square's painting has a river — so
 * `paintPlaceholderBeach` paints one at runtime: sky, a low sun, open sea
 * with glints, a foam line and sand, all in DAY colours. The dusk is not in
 * the art; it is the town-lighting grade at `BALANCE.beachIntro.duskHour`,
 * exactly as the square gets it at that hour, and the glints are what
 * `mountPaintedWater` animates. When the commissioned painting lands, it
 * goes in `backdrop` as `{ kind: 'painting', url }`, and the anchors and the
 * water window below are re-read off it — the scene does not change.
 */
export interface BeachStage {
    width: number;
    height: number;
    zoom: number;
    backdrop: { kind: 'placeholder' } | { kind: 'painting'; url: string };
    /** The lit surface of the sea, for `mountPaintedWater` (see the painter). */
    water: { mask: WaterMaskSpec; surface: readonly [number, number, number] };
    /** Where the hero lies on the sand. */
    hero: StagePoint;
    /** Off the east edge, on the wet sand: where the Partner walks in from. */
    partnerEntry: StagePoint;
    /** Beside the hero, a step toward the sea. */
    partnerStop: StagePoint;
    /**
     * Off the west edge, up the beach: the way into town. Smeargle runs in
     * from here with the plea, and the team runs out the same way.
     */
    exit: StagePoint;
    /** On the town side of the hero, where Smeargle stops to ask. */
    parentStop: StagePoint;
}

/** Texture key of whichever backdrop the stage is showing. */
export const BEACH_BACKDROP_KEY = 'beach-intro:backdrop';

/**
 * The placeholder's bands, top to bottom, in world px. Exported for the
 * spec, which reads the painted pixels back against them.
 */
export const PLACEHOLDER_BANDS = {
    /** Sky above, sea below. */
    horizon: 84,
    /** Where the surf breaks: open sea above, foam and wet sand below. */
    foam: 176,
    /** Wet sand gives way to dry. */
    dry: 200,
    /** The sun's centre (its lower half is under the horizon). */
    sun: { x: 468, y: 78, r: 20 },
} as const;

/**
 * Day palette. Every colour of the SEA is in the 204°–225° hue family at
 * saturation ≥ 0.5, and nothing else on the stage is: the sky is pushed
 * toward cyan (≈197°) and the foam is white, so the water mask below finds
 * the sea and only the sea, without a hand-drawn region.
 */
const PALETTE = {
    skyTop: [104, 192, 240],
    skyHaze: [192, 232, 248],
    sun: [255, 248, 208],
    sunRim: [255, 236, 168],
    sea: [40, 120, 208],
    glint: [144, 200, 255],
    glintHot: [208, 232, 255],
    foam: [248, 252, 255],
    wetSand: [200, 168, 112],
    sand: [232, 208, 152],
    sandShade: [216, 188, 132],
    shell: [248, 224, 216],
    rock: [120, 116, 124],
    rockShade: [88, 84, 96],
} as const satisfies Record<string, readonly [number, number, number]>;

export const BEACH_STAGE: BeachStage = {
    width: 640,
    height: 360,
    zoom: 3,
    backdrop: { kind: 'placeholder' },
    water: {
        mask: {
            hue: [204, 225],
            minSaturation: 0.5,
            minLightness: 0.3,
            maxLightness: 0.95,
            erode: 1,
            minRegionPx: 256,
        },
        surface: PALETTE.sea,
    },
    hero: { x: 300, y: 228 },
    partnerEntry: { x: 680, y: 190 },
    partnerStop: { x: 332, y: 220 },
    exit: { x: -40, y: 236 },
    parentStop: { x: 262, y: 232 },
};

/**
 * Paint the placeholder beach, in day colours (see `BeachStage`).
 *
 * Pure and deterministic — one `mulberry32` stream, drawn in a fixed order —
 * so the spec can judge the water window against the very pixels the scene
 * puts on screen, and two visits paint the same beach.
 */
export function paintPlaceholderBeach(width: number, height: number): PixelBuffer {
    const data = new Uint8ClampedArray(width * height * 4);
    const rng = mulberry32(0x5eaf00d);
    const { horizon, foam, dry, sun } = PLACEHOLDER_BANDS;
    const put = (x: number, y: number, rgb: readonly number[]): void => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const at = (y * width + x) * 4;
        data[at] = rgb[0];
        data[at + 1] = rgb[1];
        data[at + 2] = rgb[2];
        data[at + 3] = 255;
    };
    const mix = (a: readonly number[], b: readonly number[], t: number): number[] =>
        a.map((value, channel) => Math.round(value + (b[channel] - value) * t));

    // ── Sky: a banded gradient into the haze at the horizon (bands, not a
    // smooth ramp — this is pixel art, and the grade keeps the steps) ──
    for (let y = 0; y < horizon; y++) {
        const t = Math.floor((y / horizon) * 8) / 8;
        const band = mix(PALETTE.skyTop, PALETTE.skyHaze, t * t);
        for (let x = 0; x < width; x++) put(x, y, band);
    }
    // The sun, sitting on the horizon: a rim, then a core.
    for (let y = sun.y - sun.r - 2; y < horizon; y++) {
        for (let x = sun.x - sun.r - 2; x <= sun.x + sun.r + 2; x++) {
            const d = Math.hypot(x - sun.x, y - sun.y);
            if (d <= sun.r) put(x, y, PALETTE.sun);
            else if (d <= sun.r + 2) put(x, y, PALETTE.sunRim);
        }
    }

    // ── Sea: ONE flat colour. The shimmer fades every masked pixel toward
    // `water.surface` in 16px cells, so a second sea colour would breathe as
    // a grid of squares; depth reads from the glints thinning out instead.
    // Painted a few rows under the foam line, which the wavy surf below
    // overwrites — a crest that dips under it would otherwise leave a hole ──
    for (let y = horizon; y < foam + 6; y++) {
        for (let x = 0; x < width; x++) put(x, y, PALETTE.sea);
    }
    // Glints: short horizontal dashes, dense in the sun's column and sparse
    // elsewhere. These are the pixels the shimmer breathes.
    for (let y = horizon + 1; y < foam - 4; y += 2) {
        const nearness = 1 - (y - horizon) / (foam - horizon);
        const columnHalf = 6 + (y - horizon) * 0.55;
        for (let x = 0; x < width; x++) {
            const inColumn = Math.abs(x - sun.x) < columnHalf;
            const odds = inColumn ? 0.16 + 0.12 * nearness : 0.012;
            if (rng() >= odds) continue;
            const length = 2 + Math.floor(rng() * (inColumn ? 6 : 3));
            const colour = inColumn && rng() < 0.5 ? PALETTE.glintHot : PALETTE.glint;
            for (let i = 0; i < length; i++) put(x + i, y, colour);
            x += length;
        }
    }

    // ── Surf: a wavy foam edge, then wet sand, then dry ──
    for (let x = 0; x < width; x++) {
        const edge = foam + Math.round(Math.sin(x / 23) * 3 + Math.sin(x / 7.3) * 1.5);
        const wash = dry + Math.round(Math.sin(x / 41 + 1.3) * 4);
        for (let y = edge - 2; y < height; y++) {
            if (y < edge) put(x, y, PALETTE.foam);
            else if (y < edge + 2 && (x + y) % 3 === 0) put(x, y, PALETTE.foam);
            else if (y < wash) put(x, y, PALETTE.wetSand);
            else put(x, y, PALETTE.sand);
        }
    }
    // Dry sand texture: scattered shade grains, a few shells.
    for (let y = dry; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const roll = rng();
            if (roll < 0.06) put(x, y, PALETTE.sandShade);
            else if (roll > 0.9993) {
                put(x, y, PALETTE.shell);
                put(x + 1, y, PALETTE.shell);
            }
        }
    }

    // ── Rocks at the west end, where the beach runs up toward town ──
    const rocks = [
        { x: 34, y: 222, rx: 26, ry: 14 },
        { x: 70, y: 240, rx: 16, ry: 9 },
        { x: 14, y: 262, rx: 20, ry: 12 },
        { x: 604, y: 236, rx: 22, ry: 10 },
    ];
    for (const rock of rocks) {
        for (let y = rock.y - rock.ry; y <= rock.y + rock.ry; y++) {
            for (let x = rock.x - rock.rx; x <= rock.x + rock.rx; x++) {
                const d = ((x - rock.x) / rock.rx) ** 2 + ((y - rock.y) / rock.ry) ** 2;
                if (d > 1) continue;
                put(x, y, y > rock.y + rock.ry * 0.3 ? PALETTE.rockShade : PALETTE.rock);
            }
        }
    }

    return { width, height, data };
}
