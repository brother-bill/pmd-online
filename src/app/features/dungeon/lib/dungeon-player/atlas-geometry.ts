/**
 * The geometry rule a sprite animation's per-frame atlas has to obey, and
 * the check that says where one breaks it.
 *
 * A SpriteCollab sheet is a grid: one column per frame, one row per
 * direction, every cell `frame_width` x `frame_height` (the manifest's and
 * AnimData.xml's numbers). The game never cuts that grid itself. It hands
 * Phaser the sheet AND its atlas JSON (`load.atlas`, in
 * `PokemonSpriteManager.queueAnimationFiles`), and Phaser cuts each frame at
 * the rectangle the JSON names, then centers the sprite on that rectangle.
 * So the JSON IS the frame geometry on screen: frame `<Anim>-Anim_DDD_FFF`
 * must sit at `(FFF * frame_width, DDD * frame_height)` and be one cell in
 * size (DDD is the direction's PMD index), and the sheet must be a whole
 * number of cells that reaches every frame asked for. Two animations with
 * different cell sizes (Idle 48x64 beside Walk 48x56) are no fault:
 * SpriteCollab draws every cell around the same anchor at its center, so a
 * frame cut on its own grid lines up with every other animation's.
 *
 * Fezandipiti's Idle (player report 2026-11-13) is what breaking it looks
 * like. The CDN re-published `Idle-Anim.png` on 2026-07-17 at 48x64 a cell
 * (288x512) but kept the 2025-08-27 `Idle-Anim.json`, which still cuts
 * 40x56 cells out of a 240x448 sheet. Frame n of row d was cut 8n px left
 * and 8d px above its real cell and 8 px short each way, so each frame of
 * the idle showed a different slice of the art: the body slid between
 * frames and the edges of its neighbor cells bled in.
 *
 * This file is pure (no Phaser) so the CDN audit
 * (`scripts/audit-sprite-atlases.ts`) and the unit spec share one rule.
 */
import { PMD_DIRECTIONS, pmdDirIndex } from '../../../../shared/lib/grid/grid-util';

/** The part of a manifest animation entry the grid is built from. */
export interface AtlasGridSpec {
    frame_width: number;
    frame_height: number;
    frame_count: number;
    /**
     * The directions the sprite manager registers. Absent means all eight;
     * an empty list registers nothing. A row is named by its PMD direction
     * index (`pmdDirIndex`), NOT by its place in this list: Weedle's Hurt
     * lists five directions on an eight-row sheet and names rows 0, 3, 4, 5
     * and 6.
     */
    available_directions?: readonly string[];
}

export interface AtlasRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface AtlasSize {
    w: number;
    h: number;
}

/** The TexturePacker-style JSON hash the CDN ships beside each sheet. */
export interface SpriteAtlasJson {
    frames: Record<string, { frame: AtlasRect } | undefined>;
    meta?: { size?: AtlasSize };
}

export type AtlasGeometryFault =
    /** The JSON's own `meta.size` is not a whole grid of cells that holds every frame asked for. */
    | { kind: 'sheet-size'; expected: AtlasSize; actual: AtlasSize | null }
    /** The PNG itself is not such a grid (only when it was measured). */
    | { kind: 'image-size'; expected: AtlasSize; actual: AtlasSize }
    /** A frame the game asks for is not in the JSON. */
    | { kind: 'missing-frame'; frame: string }
    /** A frame is cut somewhere other than its cell. */
    | { kind: 'frame-rect'; frame: string; expected: AtlasRect; actual: AtlasRect };

/** The sheet rows the sprite manager cuts frames from, by direction index. */
export function atlasRows(spec: AtlasGridSpec): number[] {
    // The same read as `PokemonSpriteManager.createAnimations`.
    const listed = spec.available_directions ?? PMD_DIRECTIONS;
    return listed.map(pmdDirIndex).filter(row => row >= 0);
}

/**
 * The smallest sheet that holds every frame the game asks for. A real sheet
 * may be taller (an eight-row sheet whose manifest lists five directions),
 * but never narrower or shorter, and always a whole number of cells.
 */
export function expectedSheetSize(spec: AtlasGridSpec): AtlasSize {
    const rows = atlasRows(spec);
    return { w: spec.frame_width * spec.frame_count, h: spec.frame_height * (Math.max(-1, ...rows) + 1) };
}

/** `Idle-Anim_003_005.png`: the frame name the game asks Phaser for. */
export function atlasFrameName(prefix: string, row: number, frame: number): string {
    return `${prefix}_${String(row).padStart(3, '0')}_${String(frame).padStart(3, '0')}.png`;
}

/** The cell frame `frame` of row `row` occupies in a correct sheet. */
export function expectedFrameRect(spec: AtlasGridSpec, row: number, frame: number): AtlasRect {
    return {
        x: frame * spec.frame_width,
        y: row * spec.frame_height,
        w: spec.frame_width,
        h: spec.frame_height,
    };
}

/** Is `size` a whole grid of the spec's cells, holding at least `expectedSheetSize`? */
function holdsGrid(spec: AtlasGridSpec, size: AtlasSize): boolean {
    const least = expectedSheetSize(spec);
    return size.w % spec.frame_width === 0 && size.h % spec.frame_height === 0 &&
        size.w >= least.w && size.h >= least.h;
}

const sameRect = (a: AtlasRect, b: AtlasRect) =>
    a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * Every way `atlas` (and, when measured, the PNG it cuts) breaks the grid of
 * `spec`. `prefix` is the frame-name stem: `Idle-Anim` for the art,
 * `Idle-Shadow` for its shadow. An empty result is a sheet the game draws
 * as the art was drawn. Only the frames the game asks for are checked: the
 * listed directions' rows, `frame_count` columns.
 */
export function atlasGeometryFaults(
    prefix: string,
    spec: AtlasGridSpec,
    atlas: SpriteAtlasJson,
    imageSize?: AtlasSize,
): AtlasGeometryFault[] {
    const faults: AtlasGeometryFault[] = [];
    const expected = expectedSheetSize(spec);
    const declared = atlas.meta?.size ?? null;
    if (!declared || !holdsGrid(spec, declared)) {
        faults.push({ kind: 'sheet-size', expected, actual: declared });
    }
    if (imageSize && !holdsGrid(spec, imageSize)) {
        faults.push({ kind: 'image-size', expected, actual: imageSize });
    }
    for (const row of atlasRows(spec)) {
        for (let frame = 0; frame < spec.frame_count; frame++) {
            const name = atlasFrameName(prefix, row, frame);
            const entry = atlas.frames[name];
            if (!entry) {
                faults.push({ kind: 'missing-frame', frame: name });
                continue;
            }
            const want = expectedFrameRect(spec, row, frame);
            if (!sameRect(entry.frame, want)) {
                faults.push({ kind: 'frame-rect', frame: name, expected: want, actual: entry.frame });
            }
        }
    }
    return faults;
}

/** One line for a log or an audit table. */
export function describeAtlasFaults(faults: readonly AtlasGeometryFault[]): string {
    if (faults.length === 0) return 'ok';
    const parts: string[] = [];
    const sheet = faults.find(f => f.kind === 'sheet-size');
    if (sheet && sheet.kind === 'sheet-size') {
        const got = sheet.actual ? `${sheet.actual.w}x${sheet.actual.h}` : 'none';
        parts.push(`json sheet ${got}, grid wants >= ${sheet.expected.w}x${sheet.expected.h}`);
    }
    const image = faults.find(f => f.kind === 'image-size');
    if (image && image.kind === 'image-size') {
        parts.push(`png ${image.actual.w}x${image.actual.h}, grid wants >= ${image.expected.w}x${image.expected.h}`);
    }
    const rects = faults.filter(f => f.kind === 'frame-rect');
    if (rects.length) {
        const first = rects[0];
        if (first.kind === 'frame-rect') {
            const a = first.actual;
            parts.push(`${rects.length} frames off-cell (first ${first.frame} at ${a.x},${a.y} ${a.w}x${a.h})`);
        }
    }
    const missing = faults.filter(f => f.kind === 'missing-frame').length;
    if (missing) parts.push(`${missing} frames missing`);
    return parts.join('; ');
}
