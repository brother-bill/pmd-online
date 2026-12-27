import { describe, expect, it } from 'vitest';
import { atlasFrameName } from '../../../../shared/lib/pokemon-sprite/sheet-directions';
import {
    atlasDirectionGaps,
    atlasGeometryFaults,
    describeAtlasFaults,
    expectedFrameRect,
    expectedSheetSize,
    overGpuLimit,
    type AtlasGridSpec,
    type SpriteAtlasJson,
} from './atlas-geometry';

/**
 * The frame-geometry rule (player report 2026-11-13: Fezandipiti's Idle
 * frames misaligned). Phaser cuts each frame where the atlas JSON says, so
 * the JSON has to tile the sheet at the manifest's cell size: frame F of
 * row D at (F * w, D * h), one cell big. The CDN shipped a 48x64 Idle sheet
 * with the 40x56 JSON of the sheet before it; these specs are that case and
 * its neighbors, built from the grid rather than copied per species.
 */

const EIGHT = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];

/**
 * A TexturePacker JSON hash that cuts `cell` cells out of the grid of `spec`,
 * `sheetRows` rows tall (all eight directions, by default).
 */
function atlasFor(
    prefix: string,
    spec: AtlasGridSpec,
    cell = { w: spec.frame_width, h: spec.frame_height },
    sheetRows = 8,
): SpriteAtlasJson {
    const rows = sheetRows;
    const frames: SpriteAtlasJson['frames'] = {};
    for (let row = 0; row < rows; row++) {
        for (let frame = 0; frame < spec.frame_count; frame++) {
            frames[atlasFrameName(prefix, row, frame)] = {
                frame: { x: frame * cell.w, y: row * cell.h, w: cell.w, h: cell.h },
            };
        }
    }
    return { frames, meta: { size: { w: cell.w * spec.frame_count, h: cell.h * rows } } };
}

// Fezandipiti's Idle as the manifest and AnimData.xml describe it (2026-07-17).
const IDLE: AtlasGridSpec = { frame_width: 48, frame_height: 64, frame_count: 6, available_directions: EIGHT };

describe('atlas geometry', () => {
    it('a sheet is at least frame_count cells wide and reaches the last row asked for', () => {
        expect(expectedSheetSize(IDLE, [0, 1, 2, 3, 4, 5, 6, 7])).toEqual({ w: 288, h: 512 });
        expect(expectedSheetSize({ ...IDLE, frame_count: 2 }, [0])).toEqual({ w: 96, h: 64 });
    });

    it('checks every row the atlas has, not the ones the manifest lists (Weedle\'s Hurt)', () => {
        // Five directions listed, eight rows on the sheet: the game cuts all eight.
        const hurt: AtlasGridSpec = {
            frame_width: 56, frame_height: 64, frame_count: 2,
            available_directions: ['down', 'up-right', 'up', 'up-left', 'left'],
        };
        const sheet = atlasFor('Hurt-Anim', hurt, undefined, 8);
        expect(sheet.meta?.size).toEqual({ w: 112, h: 512 });
        expect(atlasGeometryFaults('Hurt-Anim', hurt, sheet, { w: 112, h: 512 })).toEqual([]);
        expect(atlasGeometryFaults('Hurt-Anim', { ...hurt, available_directions: [] }, sheet)).toEqual([]);
        // ...and row 2 (right), which the list leaves out, cut where row 4 should be is a fault.
        sheet.frames['Hurt-Anim_002_000.png'] = { frame: { x: 0, y: 256, w: 56, h: 64 } };
        expect(atlasGeometryFaults('Hurt-Anim', hurt, sheet).map(f => f.kind === 'frame-rect' && f.frame)).toEqual([
            'Hurt-Anim_002_000.png',
        ]);
    });

    it('names the directions a sheet truly lacks, which is no fault of its grid', () => {
        const atlas = atlasFor('Idle-Anim', IDLE);
        expect(atlasDirectionGaps('Idle-Anim', atlas)).toEqual([]);
        for (let frame = 0; frame < IDLE.frame_count; frame++) {
            delete atlas.frames[atlasFrameName('Idle-Anim', 2, frame)];
            delete atlas.frames[atlasFrameName('Idle-Anim', 6, frame)];
        }
        expect(atlasDirectionGaps('Idle-Anim', atlas)).toEqual(['right', 'left']);
        expect(atlasGeometryFaults('Idle-Anim', IDLE, atlas, { w: 288, h: 512 })).toEqual([]);
        // One row is a direction-less sheet, not one short of seven.
        expect(atlasDirectionGaps('Sleep-Anim', atlasFor('Sleep-Anim', IDLE, undefined, 1))).toEqual([]);
    });

    it('fails an atlas that names none of the frames', () => {
        const other = atlasFor('Walk-Anim', IDLE);
        expect(atlasGeometryFaults('Idle-Anim', IDLE, other)).toHaveLength(48);
    });

    it('frame F of row D is the cell at (F * w, D * h)', () => {
        expect(expectedFrameRect(IDLE, 0, 0)).toEqual({ x: 0, y: 0, w: 48, h: 64 });
        expect(expectedFrameRect(IDLE, 3, 5)).toEqual({ x: 240, y: 192, w: 48, h: 64 });
        expect(atlasFrameName('Idle-Anim', 3, 5)).toBe('Idle-Anim_003_005.png');
    });

    it('passes a JSON that tiles its sheet, art and shadow alike', () => {
        expect(atlasGeometryFaults('Idle-Anim', IDLE, atlasFor('Idle-Anim', IDLE), { w: 288, h: 512 })).toEqual([]);
        expect(atlasGeometryFaults('Idle-Shadow', IDLE, atlasFor('Idle-Shadow', IDLE))).toEqual([]);
        const sleep: AtlasGridSpec = { frame_width: 48, frame_height: 48, frame_count: 2, available_directions: ['down'] };
        expect(atlasGeometryFaults('Sleep-Anim', sleep, atlasFor('Sleep-Anim', sleep, undefined, 1), { w: 96, h: 48 })).toEqual([]);
    });

    it('fails the JSON of an older, smaller sheet laid over the new art (the Fezandipiti case)', () => {
        const stale = atlasFor('Idle-Anim', IDLE, { w: 40, h: 56 });
        const faults = atlasGeometryFaults('Idle-Anim', IDLE, stale, { w: 288, h: 512 });

        expect(faults[0]).toEqual({ kind: 'sheet-size', expected: { w: 288, h: 512 }, actual: { w: 240, h: 448 } });
        const offCell = faults.filter(f => f.kind === 'frame-rect');
        // Every one of the 48 frames is cut short, so not even frame 0 is whole.
        expect(offCell).toHaveLength(48);
        // And each later frame drifts 8 px a column and 8 px a row from its cell.
        expect(offCell.find(f => f.frame === 'Idle-Anim_002_003.png')).toEqual({
            kind: 'frame-rect',
            frame: 'Idle-Anim_002_003.png',
            expected: { x: 144, y: 128, w: 48, h: 64 },
            actual: { x: 120, y: 112, w: 40, h: 56 },
        });
        expect(describeAtlasFaults(faults)).toBe(
            'json sheet 240x448, grid wants >= 288x512; 48 frames off-cell (first Idle-Anim_000_000.png at 0,0 40x56)',
        );
    });

    it('fails a single misplaced frame even when the declared size is right', () => {
        const atlas = atlasFor('Idle-Anim', IDLE);
        atlas.frames['Idle-Anim_000_004.png'] = { frame: { x: 190, y: 0, w: 48, h: 64 } };
        expect(atlasGeometryFaults('Idle-Anim', IDLE, atlas)).toEqual([
            {
                kind: 'frame-rect',
                frame: 'Idle-Anim_000_004.png',
                expected: { x: 192, y: 0, w: 48, h: 64 },
                actual: { x: 190, y: 0, w: 48, h: 64 },
            },
        ]);
    });

    it('fails a PNG that is not the grid, even under a JSON that is', () => {
        expect(atlasGeometryFaults('Idle-Anim', IDLE, atlasFor('Idle-Anim', IDLE), { w: 240, h: 448 })).toEqual([
            { kind: 'image-size', expected: { w: 288, h: 512 }, actual: { w: 240, h: 448 } },
        ]);
        // Big enough but not a whole number of cells: the grid does not line up.
        expect(atlasGeometryFaults('Idle-Anim', IDLE, atlasFor('Idle-Anim', IDLE), { w: 300, h: 512 })[0]?.kind)
            .toBe('image-size');
    });

    it('fails a JSON with no size or with frames the game asks for missing', () => {
        const atlas = atlasFor('Idle-Anim', IDLE);
        delete atlas.meta;
        delete atlas.frames['Idle-Anim_007_005.png'];
        const faults = atlasGeometryFaults('Idle-Anim', IDLE, atlas);
        expect(faults).toEqual([
            { kind: 'sheet-size', expected: { w: 288, h: 512 }, actual: null },
            { kind: 'missing-frame', frame: 'Idle-Anim_007_005.png' },
        ]);
        expect(describeAtlasFaults(faults)).toBe('json sheet none, grid wants >= 288x512; 1 frames missing');
    });

    it('a different cell size between two animations is no fault by itself', () => {
        // Idle 48x64 beside Walk 48x56: each sheet only has to tile at its OWN size.
        const walk: AtlasGridSpec = { frame_width: 48, frame_height: 56, frame_count: 4, available_directions: EIGHT };
        expect(atlasGeometryFaults('Walk-Anim', walk, atlasFor('Walk-Anim', walk), { w: 192, h: 448 })).toEqual([]);
        expect(atlasGeometryFaults('Idle-Anim', IDLE, atlasFor('Idle-Anim', IDLE), { w: 288, h: 512 })).toEqual([]);
    });

    it('lists a sheet over a GPU\'s texture limit, by its picture\'s size, and says whether it folds', () => {
        // Jirachi's cutscene Special2: 86 frames in one row.
        const wide = atlasFor('Special2-Anim', { frame_width: 72, frame_height: 96, frame_count: 86 }, undefined, 1);
        expect(overGpuLimit(wide, 4096)).toEqual({ size: { w: 6192, h: 96 }, folds: true });
        expect(overGpuLimit(wide, 8192)).toBeNull();
        expect(overGpuLimit(wide, 4096, { w: 4096, h: 4096 })).toBeNull();
        // Mega Zygarde's SpAttack fits no 2048px square: 7 frames across, 24 rows of 184px.
        const huge = atlasFor('SpAttack-Anim', { frame_width: 264, frame_height: 184, frame_count: 21 });
        expect(overGpuLimit(huge, 4096)).toEqual({ size: { w: 5544, h: 1472 }, folds: true });
        expect(overGpuLimit(huge, 2048)).toEqual({ size: { w: 5544, h: 1472 }, folds: false });
    });
});
