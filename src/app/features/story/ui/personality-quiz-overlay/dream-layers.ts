/**
 * The personality quiz's two scrolling "dream" backgrounds, drawn in code.
 *
 * They replaced `feature/personality-quiz/dream{back,front}loop.png` on
 * 2026-10-13: nobody could say where those two strips came from, and the
 * owner's rule for an asset with no known source is to replace it before the
 * beta (records/handoffs/2026-10-13-generated-art-and-unknown-licences.md).
 * Each layer keeps what the old strip measured: its image size (so the
 * overlay's percentage scroll moves at the same speed), its ground colour,
 * and its glow. The glow is one vertical stack of shades, white-to-red with
 * hard steps, that every column shifts up or down along a zigzag: so each
 * band is equally tall everywhere, and its edges zigzag in step with the
 * core. The overlay's own blur, hue rotation and glow pass still go on top.
 */

/** One layer: a wavy band of nested shades on a flat ground. */
export interface DreamLayer {
    /**
     * Image size in px, the old strip's: the overlay scrolls by percentage,
     * so the distance travelled (and so the speed) follows the image width.
     */
    readonly width: number;
    readonly height: number;
    /**
     * Whole waves across the image, so it repeats without a seam. The width
     * divides by it exactly, so every pattern cell is whole pixels.
     */
    readonly waves: number;
    /** How far the zigzag lifts or drops the stack from `centre`, in px. */
    readonly amplitude: number;
    /** The band's centre line, from the top, in px. */
    readonly centre: number;
    readonly ground: string;
    /** Outermost shade first, each with its full height in px. */
    readonly bands: readonly { readonly colour: string; readonly height: number }[];
}

/**
 * Measured off the old back strip (9216 x 240, 2026-10-13), at its crests
 * and troughs, where a column cuts the stack square. Its crests came every
 * 38.4 px; 36 is the nearest period that divides the width.
 */
export const DREAM_BACK: DreamLayer = {
    width: 9216,
    height: 240,
    waves: 256,
    amplitude: 20,
    centre: 120,
    ground: '#ff0000',
    bands: [
        { colour: '#ff1f1f', height: 143 },
        { colour: '#ff3f3f', height: 136 },
        { colour: '#ff5757', height: 127 },
        { colour: '#ff7777', height: 107 },
        { colour: '#ff8f8f', height: 94 },
        { colour: '#ffafaf', height: 79 },
        { colour: '#ffc7c7', height: 58 },
        { colour: '#ffffff', height: 36 },
    ],
};

/** Measured off the old front strip (11520 x 240; the overlay draws it half-transparent). */
export const DREAM_FRONT: DreamLayer = {
    width: 11520,
    height: 240,
    waves: 240,
    amplitude: 21,
    centre: 116,
    ground: '#ff171f',
    bands: [
        { colour: '#ff373f', height: 103 },
        { colour: '#ff4f57', height: 97 },
        { colour: '#ff676f', height: 88 },
        { colour: '#ff8787', height: 69 },
        { colour: '#ff9f9f', height: 54 },
        { colour: '#ffb7bf', height: 35 },
        { colour: '#ffcfcf', height: 24 },
    ],
};

/**
 * The layer as a standalone SVG. One wave goes in a pattern cell, drawn one
 * wave wider on each side so nothing is cut at the cell edge. Each band is a
 * filled zigzag strip, widest first, and `crispEdges` keeps the steps
 * between shades hard, like the pixel art it stands in for.
 */
export function dreamLayerSvg(layer: DreamLayer): string {
    const period = layer.width / layer.waves;
    // Crest, trough, crest …: the zigzag's corners from one wave before the
    // cell to one wave after it.
    const corners: { x: number; y: number }[] = [];
    for (let k = -2; k <= 4; k++) {
        corners.push({ x: (k * period) / 2, y: layer.centre + (k % 2 === 0 ? -1 : 1) * layer.amplitude });
    }
    const bands = layer.bands
        .map(band => {
            const half = band.height / 2;
            const top = corners.map(c => `${round(c.x)},${round(c.y - half)}`);
            const bottom = [...corners].reverse().map(c => `${round(c.x)},${round(c.y + half)}`);
            return `<path d="M${[...top, ...bottom].join('L')}Z" fill="${band.colour}"/>`;
        })
        .join('');
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${layer.width}" height="${layer.height}" ` +
        `viewBox="0 0 ${layer.width} ${layer.height}" shape-rendering="crispEdges">` +
        `<defs><pattern id="w" width="${round(period)}" height="${layer.height}" patternUnits="userSpaceOnUse">` +
        `<rect width="${round(period)}" height="${layer.height}" fill="${layer.ground}"/>${bands}</pattern></defs>` +
        `<rect width="${layer.width}" height="${layer.height}" fill="url(#w)"/></svg>`
    );
}

/** The layer as a CSS `background-image` value. */
export function dreamLayerBackground(layer: DreamLayer): string {
    return `url("data:image/svg+xml,${encodeURIComponent(dreamLayerSvg(layer))}")`;
}

function round(n: number): string {
    return String(Math.round(n * 100) / 100);
}
