import { GUILD_EMBLEM_COLORS, RAID_SCHEDULE } from '@singularity/pmd-contracts';
import { rgbContrast, type Rgb } from '../../config/guild-emblem-art';
import type { PixelArt } from './guild-banner';
import {
    GUILD_LAMP_SIZE,
    GUILD_PENNANTS_SIZE,
    GUILD_PENNANT_SIZE,
    hungPennants,
    paintLampRow,
    paintPennant,
    paintPennants,
    pennantColors,
} from './guild-lamp-art';

/** The week's lamps and the pennants, as pixels (doc 102 §4 idea 2). */

const picture = (art: PixelArt) => Buffer.from(art.data).toString('base64');
const at = (art: PixelArt, x: number, y: number): Rgb => {
    const i = (y * art.width + x) * 4;
    return [art.data[i], art.data[i + 1], art.data[i + 2]];
};

describe('the week\'s lamps', () => {
    it('is as wide as its row, the lit ones first', () => {
        for (const size of [2, 3, 4, 5]) {
            const art = paintLampRow(size, 1);
            expect([art.width, art.height]).toEqual([GUILD_LAMP_SIZE.width * size, GUILD_LAMP_SIZE.height]);
        }
        const [lit, unlit, both] = [paintLampRow(1, 1), paintLampRow(1, 0), paintLampRow(2, 1)];
        for (let y = 0; y < both.height; y++) {
            for (let x = 0; x < GUILD_LAMP_SIZE.width; x++) {
                expect(at(both, x, y)).toEqual(at(lit, x, y));
                expect(at(both, GUILD_LAMP_SIZE.width + x, y)).toEqual(at(unlit, x, y));
            }
        }
    });

    it('tells a lit lamp from a dark one by its flame and light, not only its color', () => {
        const [lit, unlit] = [paintLampRow(1, 1), paintLampRow(1, 0)];
        // Light round the lamp, on the wall; none round a dark one.
        expect(lit.alpha(1, 8)).toBeGreaterThan(0);
        expect(unlit.alpha(1, 8)).toBe(0);
        // The flame in the middle of the glass, against the glass beside it.
        expect(rgbContrast(at(lit, 7, 8), at(lit, 6, 6))).toBeGreaterThanOrEqual(3);
        expect(at(unlit, 7, 8)).toEqual(at(unlit, 6, 7));
        expect(rgbContrast(at(lit, 6, 6), at(unlit, 6, 6))).toBeGreaterThanOrEqual(2);
    });
});

describe('the pennants', () => {
    it('gives every boss of the rotation its own, and any other boss one too', () => {
        const all = RAID_SCHEDULE.map(week => picture(paintPennant(week.dexNo)));
        expect(new Set(all).size).toBe(RAID_SCHEDULE.length);
        for (const dexNo of [1, 144, 1025]) for (const color of pennantColors(dexNo)) expect(GUILD_EMBLEM_COLORS).toContain(color);
    });

    it('hangs up to six on a cord, round its middle, and the thirteenth on neither', () => {
        const dexNos = RAID_SCHEDULE.map(week => week.dexNo);
        const flags = (art: PixelArt, top: number) => {
            // A pennant is solid just under its band's line; the shadow is not.
            const row = Array.from({ length: art.width }, (_, x) => art.alpha(x, top + 1) === 255);
            return { count: row.filter(Boolean).length / GUILD_PENNANT_SIZE.width, first: row.indexOf(true), last: row.lastIndexOf(true) };
        };
        const second = GUILD_PENNANT_SIZE.height + 1;
        for (const [hung, onFirst, onSecond] of [[1, 1, 0], [6, 6, 0], [7, 6, 1], [12, 6, 6]] as const) {
            const art = paintPennants(dexNos.slice(0, hung));
            expect([art.width, art.height]).toEqual([GUILD_PENNANTS_SIZE.width, GUILD_PENNANTS_SIZE.height]);
            expect(flags(art, 0).count, `${hung} pennants`).toBe(onFirst);
            expect(flags(art, second).count, `${hung} pennants`).toBe(onSecond);
        }
        const one = flags(paintPennants([384]), 0);
        expect(Math.abs(one.first + one.last - (GUILD_PENNANTS_SIZE.width - 3))).toBeLessThanOrEqual(1);
        const many = Array.from({ length: 13 }, (_, i) => ({ boss: `Boss ${i}`, dexNo: i + 1, weekKey: `2027-W${i + 10}` }));
        expect(hungPennants(many).map(pennant => pennant.dexNo)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    });
});
