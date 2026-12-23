import type { Direction8 } from '../../types/grid';
import type { AccessoryDefinition, SnapPoint } from './accessory-pose';
import { usesBodyFit } from './fitted-facings';

/**
 * How a pair of glasses is seen in one facing (doc 45 §16.7; owner
 * 2026-12-02, after #2148: "the sun glasses appears as if its covering two
 * eyes, but one set of eyes is always hidden when looking sideways").
 *
 * Every eyewear piece is drawn straight on: two lenses and the bridge. The
 * measured seats (`cosmetic-fit.ts`) put that drawing on the right spot in
 * every facing, but a head turned sideways shows one eye, and a head turned
 * three-quarters shows the far eye foreshortened. So the drawing is cut per
 * facing, by rule, out of the piece's own pixels (no art per facing and no
 * numbers per species):
 *
 * - `profile` (left, right): the NEAR lens only, plus the temple arm running
 *   back from its outer rim toward the ear. The bridge and the far lens are
 *   behind the snout. The pivot is the lens's middle, because a profile's
 *   seat is the one eye that shows.
 * - `quarter` (the four diagonals, and OFF there since the owner's review of
 *   2026-12-03: `lensCut` returns no cut on a diagonal, `fitted-facings.ts`;
 *   kept, with its atlas frames, so turning it back on is one switch): the
 *   near lens in full, the bridge, and
 *   the far lens foreshortened (every other column, inner rim first) with
 *   its outer rim gone round the side of the head. Toward the camera the
 *   pivot is halfway between the two lenses, because a three-quarter seat
 *   is the middle of the eye pair; facing away (behind the head) the near
 *   lens stays where the authored drawing has it (`LensCut.away`).
 * - straight on and away (down, up): the drawing as authored.
 *
 * Which lens is near, in the drawing's own columns: turned toward the camera
 * (down-right) the Pokémon's right eye is the near one, and from the front
 * that eye is the drawing's LEFT lens; in profile facing right the camera
 * sees the right side of the head, so the same left lens. Turned away
 * (up-right) the eye nearer the camera is the one on the facing's own side
 * of the screen, so the right lens. A left facing is the mirror of each.
 * (Asymmetric art keeps its handedness: the 3D glasses show their blue lens
 * facing right and their red one facing left.)
 */
export type LensView = 'quarter' | 'profile';
export type LensSide = 'left' | 'right';

/** One facing's cut: how the pair is seen, and which of the drawing's lenses is the near one. */
export interface LensCut {
    view: LensView;
    near: LensSide;
    /**
     * A diagonal facing away (up-left, up-right): behind the head, where the
     * seat is the head's middle rather than the eyes, so the near lens stays
     * where the authored drawing puts it (its tip still peeking past the
     * face's side) and only the far one is cut back.
     */
    away?: true;
}

/** Columns of a cut drawing: `[x, x + width)`. */
export interface LensColumns {
    x: number;
    width: number;
}

/** A piece's drawing for one facing: what the rig paints, and where its lenses are in it. */
export interface AccessoryArt {
    /** The atlas frame: the piece's id, or `<id>#<view>[-away]-<near>` for a cut (`lensCutKey`). */
    key: string;
    pixels: readonly string[];
    pivot: SnapPoint;
    /** The near lens's columns (both lenses from the front: the left one), or null for a piece with no lenses. */
    near: LensColumns | null;
    /** The far lens's columns (from the front: the right one), or null where it is hidden. */
    far: LensColumns | null;
}

/** Every cut a piece with lenses can be drawn in: what the rig bakes into its atlas. */
export const LENS_CUTS: readonly LensCut[] = (['left', 'right'] as const).flatMap(near => [
    { view: 'quarter', near }, { view: 'quarter', near, away: true }, { view: 'profile', near },
] satisfies LensCut[]);

const SIDE: Readonly<Record<Direction8, -1 | 0 | 1>> = {
    down: 0, up: 0,
    'down-right': 1, right: 1, 'up-right': 1,
    'down-left': -1, left: -1, 'up-left': -1,
};

/**
 * The cut a facing draws for a placement's `lenses`, or undefined for the
 * drawing as authored (no `lenses`, a facing straight on or away, or a
 * diagonal: `usesBodyFit`, off by the owner's review of 2026-12-03, so a
 * pair on a diagonal shows both lenses as it did before the audit).
 */
export function lensCut(view: LensView | undefined, direction: Direction8): LensCut | undefined {
    const side = SIDE[direction];
    if (!view || side === 0 || !usesBodyFit(direction, 'face')) return undefined;
    const away = view === 'quarter' && direction.startsWith('up');
    // Toward the camera and in profile the near lens is on the side the snout turns from; turned away, toward.
    const nearOnRight = away ? side > 0 : side < 0;
    return { view, near: nearOnRight ? 'right' : 'left', ...(away ? { away: true } : {}) };
}

/** Does any placement of this piece cut its lenses? Then the atlas carries every cut. */
export function hasLensCuts(definition: AccessoryDefinition): boolean {
    return !!definition.placement.lenses
        || Object.values(definition.directions ?? {}).some(placement => !!placement?.lenses)
        || (definition.frameRules ?? []).some(rule => !!rule.placement.lenses);
}

export function lensCutKey(id: string, cut: LensCut): string {
    return `${id}#${cut.view}${cut.away ? '-away' : ''}-${cut.near}`;
}

const CLEAR = '.';

/** The drawing's lens halves: left `[0, half)`, the bridge (none or one column), right `[width - half, width)`. */
function halves(width: number): { half: number; bridge: number } {
    const half = Math.floor(width / 2);
    return { half, bridge: width - 2 * half };
}

/**
 * The far lens foreshortened: every other column out from its inner rim
 * (the one by the bridge), stopping short of the outer rim, which has gone
 * round the side of the head. At least the inner rim stays.
 */
function farColumns(inner: number, outward: -1 | 1, half: number): number[] {
    const columns: number[] = [];
    for (let step = 0; step <= half - 2; step += 2) columns.push(inner + outward * step);
    return columns.length ? columns : [inner];
}

/**
 * Where the arm meets the near lens: on the outermost column of the lens
 * that draws anything, its top drawn pixel, in that pixel's color (the
 * frame's). Null for a lens with nothing in it.
 */
function hinge(pixels: readonly string[], columns: readonly number[]): { row: number; color: string } | null {
    for (const column of columns) {
        for (let row = 0; row < pixels.length; row++) {
            const color = pixels[row][column];
            if (color !== CLEAR) return { row, color };
        }
    }
    return null;
}

/**
 * How long the temple arm runs back from the lens: two pixels short of the
 * lens's own width (3 for the sunglasses), so it reaches back along a PMD
 * head toward the ear without trailing off behind it.
 */
export function templeArmLength(half: number): number {
    return Math.max(2, half - 2);
}

/** Rows built column by column: `null` is a column of the arm (the hinge row only). */
function build(pixels: readonly string[], columns: readonly (number | null)[], arm: { row: number; color: string } | null): string[] {
    return pixels.map((line, row) => columns
        .map(column => column === null ? (arm && row === arm.row ? arm.color : CLEAR) : line[column])
        .join(''));
}

/**
 * A piece's drawing cut for one facing (see the file's header). Pure, and
 * cut from the pixels alone: a new eyewear piece gets its cuts for nothing.
 */
export function cutLenses(pixels: readonly string[], pivot: SnapPoint, cut: LensCut): Omit<AccessoryArt, 'key'> {
    const width = pixels[0]?.length ?? 0;
    const { half, bridge } = halves(width);
    const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);
    const left = range(0, half);
    const right = range(width - half, half);
    const middle = range(half, bridge);
    const nearLeft = cut.near === 'left';
    const center = (lens: LensColumns) => lens.x + lens.width / 2;
    // On the authored pivot's own grid (a 5.5 stays a half), so a cut lands
    // on the same pixel boundaries as the drawing it was cut from.
    const grid = pivot.x - Math.floor(pivot.x);
    const onGrid = (x: number) => Math.round(x - grid) + grid;
    if (cut.view === 'profile') {
        const lens = nearLeft ? left : right;
        // Outer rim first: the left lens's outer rim is column 0, the right lens's the last.
        const arm = hinge(pixels, nearLeft ? lens : [...lens].reverse());
        const armColumns: null[] = Array.from({ length: arm ? templeArmLength(half) : 0 }, () => null);
        const columns = nearLeft ? [...armColumns, ...lens] : [...lens, ...armColumns];
        const near = { x: nearLeft ? armColumns.length : 0, width: half };
        return { pixels: build(pixels, columns, arm), pivot: { x: onGrid(center(near)), y: pivot.y }, near, far: null };
    }
    const far = nearLeft
        ? farColumns(width - half, 1, half)
        : farColumns(half - 1, -1, half).reverse();
    const columns = nearLeft ? [...left, ...middle, ...far] : [...far, ...middle, ...right];
    const nearLens = nearLeft ? { x: 0, width: half } : { x: far.length + bridge, width: half };
    const farLens = nearLeft ? { x: half + bridge, width: far.length } : { x: 0, width: far.length };
    // Facing away the near lens keeps its authored place: the pivot moves with it.
    const x = cut.away
        ? pivot.x - ((nearLeft ? 0 : width - half) - nearLens.x)
        : onGrid((center(nearLens) + center(farLens)) / 2);
    return {
        pixels: build(pixels, columns, null),
        pivot: { x, y: pivot.y },
        near: nearLens,
        far: farLens,
    };
}

const arts = new WeakMap<AccessoryDefinition, Map<string, AccessoryArt>>();

/**
 * THE drawing of a worn piece in one pose: the authored one, or its lens cut
 * (`AccessoryPose.lenses`). Memoized per definition, so the rig's per-frame
 * read is a map lookup. The atlas (`PokemonAccessoryRig`) and the placement
 * audit's contact sheets both draw from it.
 */
export function accessoryArt(definition: AccessoryDefinition, cut?: LensCut): AccessoryArt {
    let byKey = arts.get(definition);
    if (!byKey) {
        byKey = new Map();
        arts.set(definition, byKey);
    }
    const key = cut ? lensCutKey(definition.id, cut) : definition.id;
    let art = byKey.get(key);
    if (!art) {
        if (cut) {
            art = { key, ...cutLenses(definition.pixels, definition.pivot, cut) };
        } else {
            const width = definition.pixels[0]?.length ?? 0;
            const { half, bridge } = halves(width);
            const lenses = hasLensCuts(definition);
            art = {
                key, pixels: definition.pixels, pivot: definition.pivot,
                near: lenses ? { x: 0, width: half } : null,
                far: lenses ? { x: half + bridge, width: half } : null,
            };
        }
        byKey.set(key, art);
    }
    return art;
}

/** Every drawing a piece can show: the authored one, then each lens cut when it has any. */
export function accessoryArts(definition: AccessoryDefinition): AccessoryArt[] {
    const all = [accessoryArt(definition)];
    if (hasLensCuts(definition)) for (const cut of LENS_CUTS) all.push(accessoryArt(definition, cut));
    return all;
}
