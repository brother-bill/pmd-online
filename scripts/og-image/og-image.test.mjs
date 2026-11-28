/**
 * The link preview's pure parts: the crowd's placement rules, the crop's
 * arithmetic and the palette PNG. The capture itself needs a browser and a
 * built app, so it is run by hand (README.md); what it relies on is here.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PNG } from 'pngjs';

import { CARD, LAYOUT, SAFE_MARGIN } from './compose.mjs';
import { CROWD, PLAZA_FRAME, PLAZA_ZOOM, SIZE_RADIUS, WALKER, placementProblems, screenRect } from './crowd.mjs';
import { choosePalette, toPalettePng } from './palette-png.mjs';

const OPEN_SQUARE = { colliders: [], stations: {} };

describe('the crowd', () => {
    it('fills the card exactly at the plaza zoom', () => {
        assert.equal(PLAZA_FRAME.width * PLAZA_ZOOM, CARD.width);
        assert.equal(PLAZA_FRAME.height * PLAZA_ZOOM, CARD.height);
        assert.ok(Number.isInteger(PLAZA_ZOOM), 'integer scaling, so every art pixel is a whole square of card pixels');
    });

    it('is many different Pokémon, each with a size and a facing', () => {
        const species = CROWD.map(member => member.species);
        assert.equal(new Set(species).size, species.length, 'nobody twice');
        assert.ok(CROWD.length >= 15);
        for (const member of CROWD) {
            assert.ok(member.size in SIZE_RADIUS, `${member.species} has a size`);
            assert.match(member.dir, /^(down|up|left|right)(-(left|right))?$/, `${member.species} faces a Direction8`);
        }
        assert.ok(new Set(CROWD.map(member => member.dir)).size >= 5, 'facing different ways');
    });

    it('keeps to its own rules on an open square', () => {
        assert.deepEqual(placementProblems(OPEN_SQUARE, CROWD), []);
    });

    it('parks the walker outside the frame, beyond the walk-up radius of everyone in it', () => {
        const inFrame =
            WALKER.x >= PLAZA_FRAME.x && WALKER.x <= PLAZA_FRAME.x + PLAZA_FRAME.width &&
            WALKER.y >= PLAZA_FRAME.y && WALKER.y <= PLAZA_FRAME.y + PLAZA_FRAME.height;
        assert.equal(inFrame, false);
        // BALANCE.walkUpPromptRadiusPx is 56: a ghost nearer than that puts an [E] over the walker.
        for (const member of CROWD) assert.ok(Math.hypot(member.x - WALKER.x, member.y - WALKER.y) > 56, member.species);
    });

    it('refuses a body on a collider, at a station, on another body or out of the frame', () => {
        const at = { species: 'Eevee', x: 300, y: 300, dir: 'down', size: 'small' };
        assert.match(placementProblems({ colliders: [[296, 310, 8, 8]], stations: {} }, [at])[0], /collider/);
        assert.match(placementProblems({ colliders: [], stations: { bank: { x: 310, y: 300 } } }, [at])[0], /bank station/);
        assert.match(placementProblems(OPEN_SQUARE, [at, { ...at, species: 'Riolu', x: 310 }])[0], /overlap/);
        assert.match(placementProblems(OPEN_SQUARE, [{ ...at, x: PLAZA_FRAME.x + 2 }])[0], /outside the frame/);
        assert.match(
            placementProblems(OPEN_SQUARE, [at], { standing: [{ id: 'cultivator', x: 305, y: 304, size: 'medium' }] })[0],
            /Eevee and cultivator overlap/,
        );
    });

    it('does not count a body box that only touches a collider', () => {
        // The box is 16x16 from (x - 8, y): x 292..308, y 300..316.
        const at = { species: 'Eevee', x: 300, y: 300, dir: 'down', size: 'small' };
        assert.deepEqual(placementProblems({ colliders: [[308, 300, 10, 10]], stations: {} }, [at]), []);
    });
});

describe('the crop', () => {
    it('maps the frame through the camera to whole canvas pixels', () => {
        const rect = screenRect(PLAZA_FRAME, { x: -8, y: 0 }, 2);
        assert.deepEqual(rect, { x: 424, y: 160, width: 1200, height: 630, exact: true });
    });

    it('says so when the camera leaves the frame between pixels', () => {
        assert.equal(screenRect(PLAZA_FRAME, { x: -8.25, y: 0 }, 2).exact, false);
    });
});

describe('the layout', () => {
    it('keeps the wordmark inside the safe margin and in the upper third', () => {
        assert.ok(LAYOUT.wordmarkTop >= SAFE_MARGIN);
        const taglineBottom = LAYOUT.wordmarkTop + LAYOUT.wordmarkHeight + LAYOUT.taglineGap + LAYOUT.taglinePx / 2;
        assert.ok(taglineBottom < CARD.height / 2, 'the type stays in the top half; the crowd has the rest');
    });
});

function image(width, height, paint) {
    const png = new PNG({ width, height });
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const [r, g, b] = paint(x, y);
            const o = (y * width + x) * 4;
            png.data[o] = r;
            png.data[o + 1] = g;
            png.data[o + 2] = b;
            png.data[o + 3] = 255;
        }
    }
    return png;
}

describe('the palette PNG', () => {
    it('keeps every pixel of an image that already fits in 256 colors', () => {
        // 16 x 16 pixels, every one its own color: exactly 256.
        const source = image(16, 16, (x, y) => [x * 16, y * 16, 90]);
        assert.equal(choosePalette(source.data).exact, true);
        const out = PNG.sync.read(toPalettePng(PNG.sync.write(source)));
        assert.equal(out.width, 16);
        assert.equal(out.height, 16);
        assert.deepEqual([...out.data], [...source.data]);
    });

    it('brings a gradient of thousands of colors down to 256 and stays close to it', () => {
        const source = image(256, 64, (x, y) => [x, (x + y * 3) % 256, 255 - y * 2]);
        assert.ok(choosePalette(source.data).palette.length === 256);
        const encoded = toPalettePng(PNG.sync.write(source));
        assert.equal(encoded[25], 3, 'color type 3: indexed');
        const out = PNG.sync.read(encoded);
        let error = 0;
        for (let i = 0; i < source.data.length; i += 4) {
            for (let c = 0; c < 3; c++) error += (out.data[i + c] - source.data[i + c]) ** 2;
        }
        const psnr = 10 * Math.log10(255 ** 2 / (error / (source.width * source.height * 3)));
        assert.ok(psnr > 30, `PSNR ${psnr.toFixed(1)} dB`);
    });
});
