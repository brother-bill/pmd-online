import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { bodyFit, columnTop, frameParts, HAT_SINK_PX, innerCrown } from './cosmetic-fit-analysis.ts';
import type { FitFrame } from './cosmetic-fit-analysis.ts';

/**
 * A frame drawn as text: '.' clear, '#' outline/eye dark, 'o' fill, '-' a
 * highlight; `H` is the head dot (drawn as fill).
 */
function draw(rows: readonly string[]): FitFrame {
    const height = rows.length;
    const width = rows[0].length;
    const rgba = new Uint8Array(width * height * 4);
    let head = { x: 0, y: 0 };
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === '.') return;
        if (ch === 'H') head = { x, y };
        const v = ch === '#' ? 20 : ch === '-' ? 250 : 150;
        rgba.set([v, v, v, 255], (y * width + x) * 4);
    }));
    return { width, height, rgba, dots: { black: [head] } };
}

// A round head from the front: crown on row 1, eyes on row 4 either side of the mouth (the dot) on row 6.
const FRONT = draw([
    '..........',
    '...####...',
    '..#oooo#..',
    '.#oooooo#.',
    '.#o#oo#o#.',
    '.#oooooo#.',
    '.#ooHooo#.',
    '..#oooo#..',
    '...####...',
]);

// The same head in profile facing right, the dot on the snout's tip AT eye height.
const PROFILE = draw([
    '..........',
    '..####....',
    '.#oooo#...',
    '#oooooo#..',
    '#ooo#oooH#',
    '#oooooo##.',
    '.#oooo#...',
    '..####....',
    '..........',
]);

describe('cosmetic-fit-analysis', () => {
    it('reads the crown and both eyes from the front', () => {
        const parts = frameParts(FRONT, 0)!;
        assert.equal(parts.crown, 1);
        assert.equal(parts.hx, 4);
        assert.deepEqual(parts.eye, { x: 4.5, y: 4 });
    });

    it('in profile finds the eye on the front\'s eye line, not over the snout, and puts the middle behind it', () => {
        const parts = frameParts(PROFILE, 2, { eyeDepth: 3 })!;
        assert.deepEqual(parts.eye, { x: 4, y: 4 });
        assert.ok(parts.hx < parts.eye!.x, `head middle ${parts.hx} behind the eye`);
        assert.ok(parts.crown >= 1 && parts.crown <= 1.5, `crown ${parts.crown}`);
    });

    it('seats a hat HAT_SINK_PX into the crown and glasses on the eye line, relative to the dot', () => {
        const seats = bodyFit([[FRONT], [], [PROFILE], [], [], [], [], []], facing => (facing === 2 ? -4 : 0));
        assert.deepEqual(seats[0].hat, { x: 0, y: 1 + HAT_SINK_PX - 6 });
        assert.deepEqual(seats[0].face, { x: 1, y: -2 });
        // Profile: the eye is at the dot's height (the Piplup case), so the glasses are not raised.
        assert.equal(seats[2].face!.y, 0);
        // And never further forward than the default seat (-4), whose front lens ends at the snout.
        assert.ok(seats[2].face!.x <= -4);
        assert.deepEqual(seats[1], { hat: null, face: null });
    });

    it('takes the head\'s own outline under a part behind it (a bulb), but rides over a short mark', () => {
        const bulb = draw([
            '...####...',
            '..#oooo#..',
            '.#oooooo#.',
            '.#oooooo#.',
            '#########.',
            '#oooooooo#',
            '#oooooooo#',
            '#oooooooo#',
        ]);
        assert.equal(innerCrown(bulb, 4, 0, 7), 4);
        const tuft = draw([
            '...##.....',
            '..#oo#....',
            '.#o##oo#..',
            '#oooooooo#',
            '#oooooooo#',
            '#oooooooo#',
        ]);
        assert.equal(innerCrown(tuft, 3, 0, 5), null);
    });

    it('does not take a speckle over the head for its top', () => {
        const gas = draw([
            '....o.....',
            '..........',
            '...####...',
            '..#oooo#..',
            '..#oooo#..',
        ]);
        assert.equal(columnTop(gas, 4), 2);
    });
});
