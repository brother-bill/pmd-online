import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { sheetFrameName } from '../src/app/shared/lib/rendering/sheet-manifest';
import { boxFaults, needsFolding, type AtlasFrames, type Pixels } from './move-vfx-sheets.ts';

const sheet = { key: 'Test.None', rows: 1, frames_per_row: 2, frame_width: 4, frame_height: 4 };

function atlas(frameWidth = 4): AtlasFrames {
    return Object.fromEntries([0, 1].map(col =>
        [sheetFrameName(sheet.key, 0, col), { frame: { x: col * frameWidth, y: 0, w: frameWidth, h: 4 } }]));
}

/** An 8x4 picture whose alpha is `alpha(x, y)`. */
function picture(alpha: (x: number, y: number) => number, width = 8): Pixels {
    const data = new Uint8Array(width * 4 * 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = alpha(x, y);
    return { width, height: 4, data };
}
/** A 2x2 dot in the middle of each frame. */
const dot = (x: number, y: number) => (x % 4 === 1 || x % 4 === 2) && (y === 1 || y === 2) ? 255 : 0;

test('a sheet with a see-through background is clean', () => {
    assert.deepEqual(boxFaults(sheet, atlas(), picture(dot)), []);
});

test('a frame with no transparency is reported, and only that frame', () => {
    const faults = boxFaults(sheet, atlas(), picture((x, y) => x >= 4 ? 255 : dot(x, y)));
    assert.equal(faults.length, 1);
    assert.match(faults[0], /Test\.None_000_001\.png is 100% opaque/);
});

test('a wrong frame size is reported, in the picture or in the atlas', () => {
    assert.match(boxFaults(sheet, atlas(), picture(dot, 12))[0], /12x4, its frames need 8x4/);
    assert.match(boxFaults(sheet, atlas(3), picture(dot))[0], /the atlas puts frame/);
    assert.match(boxFaults(sheet, {}, picture(dot))[0], /nowhere/);
});

test('a strip over a phone GPU\'s limit needs folding; one at the limit does not', () => {
    assert.equal(needsFolding({ ...sheet, frame_width: 80, frame_height: 80, frames_per_row: 52 }), true);
    assert.equal(needsFolding({ ...sheet, frame_width: 64, frame_height: 64, frames_per_row: 64 }), false);
});
