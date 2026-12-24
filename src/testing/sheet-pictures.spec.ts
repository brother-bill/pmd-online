import { describe, expect, it } from 'vitest';
import { PMD_DIRECTIONS } from '../app/shared/lib/grid/grid-util';
import { atlasFrameName } from '../app/shared/lib/pokemon-sprite/sheet-directions';
import { pictureDirections, type SheetPicture } from './sheet-pictures';

/** What `emit:sprite-sets` calls a real gap: a row the atlas lacks, or one with nothing drawn. */

const CELL = 8;
const FRAMES = 2;

function sheet(rows: number): { atlas: Parameters<typeof pictureDirections>[1]; picture: SheetPicture } {
    const frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> = {};
    const picture = { width: CELL * FRAMES, height: CELL * rows, data: new Uint8Array(CELL * FRAMES * CELL * rows * 4) };
    for (let row = 0; row < rows; row++) {
        for (let frame = 0; frame < FRAMES; frame++) {
            frames[atlasFrameName('Idle-Anim', row, frame)] = { frame: { x: frame * CELL, y: row * CELL, w: CELL, h: CELL } };
        }
    }
    return { atlas: { frames }, picture };
}

/** One opaque pixel in `row`'s last frame, off every quarter point the CDN's list looked at. */
function ink(picture: SheetPicture, row: number): void {
    picture.data[((row * CELL + 1) * picture.width + CELL * (FRAMES - 1) + 1) * 4 + 3] = 255;
}

describe('pictureDirections', () => {
    it('finds a row drawn in one corner of one frame', () => {
        const { atlas, picture } = sheet(8);
        for (let row = 0; row < 8; row++) ink(picture, row);
        expect(pictureDirections('Idle-Anim', atlas, picture)).toEqual(PMD_DIRECTIONS);
    });

    it('leaves out a blank row, and a row with no frames', () => {
        const { atlas, picture } = sheet(8);
        for (const row of [0, 1, 3, 4, 5, 6, 7]) ink(picture, row);
        for (let frame = 0; frame < FRAMES; frame++) delete atlas.frames[atlasFrameName('Idle-Anim', 6, frame)];
        expect(pictureDirections('Idle-Anim', atlas, picture))
            .toEqual(PMD_DIRECTIONS.filter(d => d !== 'right' && d !== 'left'));
    });

    it('reads a one-row sheet as its one row', () => {
        const { atlas, picture } = sheet(1);
        ink(picture, 0);
        expect(pictureDirections('Idle-Anim', atlas, picture)).toEqual(['down']);
    });
});
