import { atlasFrameName, sheetDirections } from '../app/shared/lib/pokemon-sprite/sheet-directions';
import { pmdDirIndex } from '../app/shared/lib/grid/grid-util';
import type { Direction8 } from '../app/shared/types/grid';

/** A decoded sheet, four bytes a pixel. */
export interface SheetPicture {
    width: number;
    height: number;
    data: Uint8Array;
}

interface FrameRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * The directions a sheet really draws: the atlas has the row's frames AND
 * the picture has something on at least one of them. The game asks the atlas
 * alone (`sheetDirections`); the emitter asks the pixels too, so a row that
 * is there and blank is recorded as the gap it is. The manifest's list is
 * never asked.
 */
export function pictureDirections(
    prefix: string,
    atlas: { frames: Record<string, { frame: FrameRect } | undefined> },
    picture: SheetPicture,
): Direction8[] {
    return sheetDirections(prefix, frame => !!atlas.frames[frame]).filter(direction => {
        const row = pmdDirIndex(direction);
        for (let index = 0; ; index++) {
            const entry = atlas.frames[atlasFrameName(prefix, row, index)];
            if (!entry) return false;
            if (hasInk(picture, entry.frame)) return true;
        }
    });
}

function hasInk(picture: SheetPicture, rect: FrameRect): boolean {
    const right = Math.min(rect.x + rect.w, picture.width);
    const bottom = Math.min(rect.y + rect.h, picture.height);
    for (let y = rect.y; y < bottom; y++) {
        for (let x = rect.x; x < right; x++) {
            if (picture.data[(y * picture.width + x) * 4 + 3] > 0) return true;
        }
    }
    return false;
}
