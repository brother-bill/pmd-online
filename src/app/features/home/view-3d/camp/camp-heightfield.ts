import { CAMP_3D } from '../../config/camp-3d.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { campYardLimit } from '../../../../shared/config/home/yard-plots.config';
import type { CampId } from '../../../../shared/config/camp-id';
import { yardOrigin } from '../../scenes/base-ground';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';

/**
 * The camp's ground as a height over every painting px (ticket #3303,
 * step 3) — a PURE module. No three.js, no DOM, no fetch: it takes the
 * decoded heightmap as bytes and answers questions a spec can ask against
 * the committed PNG, and `camp-3d-ground.ts` builds its mesh from the same
 * answers, so the ground the walker is told about and the ground that is
 * drawn cannot disagree.
 *
 * The heightmap is `public/maps/heightmaps/<camp>.png`: 8-bit greyscale, one
 * texel per `CAMP_3D.texelPx` painting px, a texel of 255 standing
 * `CAMP_3D.heightWorld` units up. Texel (i, j) covers the painting px
 * square `[i·8, i·8+8) × [j·8, j·8+8)` and its value is the height at that
 * square's CENTRE; between centres the ground is bilinear, and past the
 * outermost centres it is held flat, so a sample anywhere on the painting
 * (or off it) is finite.
 */

/** One 8-bit greyscale image, row-major, one byte a texel. */
export interface GrayImage {
    readonly w: number;
    readonly h: number;
    readonly data: Uint8Array | Uint8ClampedArray;
}

export interface Vec3 {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/** The slope of the ground at a point: world units of rise per world unit along each axis. */
export interface Gradient {
    /** Rise per unit east (painting +x). */
    readonly dx: number;
    /** Rise per unit south (painting +y, world +z). */
    readonly dz: number;
}

/** How a heightmap's texels become world lengths. `CAMP_3D` is the shipped one. */
export interface CampHeightScale {
    /** Painting px per texel. */
    readonly texelPx: number;
    /** World units per painting px. */
    readonly worldPerPx: number;
    /** The world height a texel of 255 stands at. */
    readonly heightWorld: number;
}

export interface CampHeightfield {
    readonly cols: number;
    readonly rows: number;
    /** Painting px per texel. */
    readonly texelPx: number;
    /** The painting px the field covers: `cols × texelPx` by `rows × texelPx`. */
    readonly widthPx: number;
    readonly heightPx: number;
    /** World units per painting px, the plot's own scale. */
    readonly worldPerPx: number;
    /** The ground's height at a painting px, in world units. Bilinear; finite everywhere. */
    heightAt(px: number, py: number): number;
    /** The ground's gradient at a painting px, world per world. */
    gradientAt(px: number, py: number): Gradient;
    /** The steepness at a painting px: the gradient's length, rise over run. */
    slopeAt(px: number, py: number): number;
    /** The unit normal at a painting px, y up. Flat ground is (0, 1, 0). */
    normalAt(px: number, py: number): Vec3;
    /** A painting px as a world point ON the ground: x east, y up, z south. */
    toWorld(px: number, py: number): Vec3;
}

/** The two texel indices a coordinate falls between along one axis, and how far along. */
interface Span {
    readonly a: number;
    readonly b: number;
    readonly t: number;
}

function span(px: number, texelPx: number, count: number): Span {
    // Texel centres sit half a texel in, so the first centre is at px 4 and
    // anything before it (or after the last) is held at that end's value.
    const u = px / texelPx - 0.5;
    if (!(u > 0)) return { a: 0, b: 0, t: 0 };
    if (u >= count - 1) return { a: count - 1, b: count - 1, t: 0 };
    const a = Math.floor(u);
    return { a, b: a + 1, t: u - a };
}

/**
 * Read a heightmap into a sampler. Throws on a size that does not match its
 * bytes, because a short buffer would otherwise read as a cliff of zeros.
 */
export function decodeCampHeightfield(
    image: GrayImage,
    config: CampHeightScale = CAMP_3D,
): CampHeightfield {
    const { w: cols, h: rows, data } = image;
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols <= 0 || rows <= 0) {
        throw new Error(`heightmap size must be positive integers, got ${cols}×${rows}`);
    }
    if (data.length !== cols * rows) {
        throw new Error(`heightmap ${cols}×${rows} needs ${cols * rows} bytes, got ${data.length}`);
    }
    const { texelPx, worldPerPx, heightWorld } = config;
    const perValue = heightWorld / 255;
    const texelWorld = texelPx * worldPerPx;
    const value = (i: number, j: number): number => data[j * cols + i] * perValue;

    const corners = (px: number, py: number) => {
        const x = span(px, texelPx, cols);
        const y = span(py, texelPx, rows);
        return {
            x,
            y,
            h00: value(x.a, y.a),
            h10: value(x.b, y.a),
            h01: value(x.a, y.b),
            h11: value(x.b, y.b),
        };
    };

    const heightAt = (px: number, py: number): number => {
        const { x, y, h00, h10, h01, h11 } = corners(px, py);
        const top = h00 + (h10 - h00) * x.t;
        const bottom = h01 + (h11 - h01) * x.t;
        return top + (bottom - top) * y.t;
    };

    const gradientAt = (px: number, py: number): Gradient => {
        // The bilinear patch's own partial derivatives, per texel, then per
        // world unit. Past the outermost centres a span has a = b, and the
        // differences are zero: the held edge is flat.
        const { x, y, h00, h10, h01, h11 } = corners(px, py);
        const du = (h10 - h00) * (1 - y.t) + (h11 - h01) * y.t;
        const dv = (h01 - h00) * (1 - x.t) + (h11 - h10) * x.t;
        return { dx: du / texelWorld, dz: dv / texelWorld };
    };

    const slopeAt = (px: number, py: number): number => {
        const { dx, dz } = gradientAt(px, py);
        return Math.hypot(dx, dz);
    };

    const normalAt = (px: number, py: number): Vec3 => {
        const { dx, dz } = gradientAt(px, py);
        const length = Math.hypot(dx, 1, dz);
        return { x: -dx / length, y: 1 / length, z: -dz / length };
    };

    const toWorld = (px: number, py: number): Vec3 => ({
        x: px * worldPerPx,
        y: heightAt(px, py),
        z: py * worldPerPx,
    });

    return {
        cols,
        rows,
        texelPx,
        widthPx: cols * texelPx,
        heightPx: rows * texelPx,
        worldPerPx,
        heightAt,
        gradientAt,
        slopeAt,
        normalAt,
        toWorld,
    };
}

/**
 * The largest yard this camp can hold round a door (its limit row,
 * `campYardLimit`, #6142: 15×15 on most camps, 19×19 where the ground
 * holds it), as the rect it covers on the map in px, laid out by the
 * plot's own `yardOrigin`. Every yard is laid out round the same door cell
 * with odd sides, so any yard a player can have on this camp, bought or a
 * tier's own, sits inside it. The heightmap is flat at the door's height
 * over all of it (`author-camp-heightmap.ts`), save the texels under the
 * map's own colliders, whose cells the yard refuses anyway, so a yard of
 * ANY size stands level and a piece placed at its edge never leans.
 */
export function campYardSquare(door: MapPoint, terrain: CampId): MapRect {
    const size = campYardLimit(terrain);
    const origin = yardOrigin(door, 0, size);
    return { x: origin.x, y: origin.y, w: size.w * CELL_PX, h: size.h * CELL_PX };
}
