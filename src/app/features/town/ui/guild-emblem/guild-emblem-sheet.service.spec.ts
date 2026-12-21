import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { TestBed } from '@angular/core/testing';
import { decodePng } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { GUILD_EMBLEM_KEYS, GUILD_EMBLEM_OUTLINE, GUILD_EMBLEM_RIM, guildEmblemRamp, hexRgb } from '../../config/guild-emblem-art';
import { GuildEmblemSheetService, recolorGuildEmblemPixels } from './guild-emblem-sheet.service';

/** The strips' loader and the recolor it runs on each cell (the art order's wiring step 2). */

const FIXTURE = join(import.meta.dirname, '../../../../../testing/fixtures/guild-emblem/guild-emblem-symbols-64.png');

function hexAt(data: Uint8Array, i: number): string {
    return `#${[0, 1, 2].map(c => data[i * 4 + c]!.toString(16).padStart(2, '0')).join('')}`;
}

describe('recolorGuildEmblemPixels', () => {
    it('redraws the three body keys in the swatch ramp and leaves the outline, rim and transparency as they are', () => {
        const before = decodePng(new Uint8Array(readFileSync(FIXTURE)), bytes => new Uint8Array(inflateSync(bytes))).data;
        const after = new Uint8Array(before);
        recolorGuildEmblemPixels(after, 'crimson');
        const ramp = guildEmblemRamp('crimson');
        const want: Record<string, string> = {
            [GUILD_EMBLEM_KEYS.light]: `#${ramp.light.map(c => c.toString(16).padStart(2, '0')).join('')}`,
            [GUILD_EMBLEM_KEYS.base]: `#${ramp.base.map(c => c.toString(16).padStart(2, '0')).join('')}`,
            [GUILD_EMBLEM_KEYS.shade]: `#${ramp.shade.map(c => c.toString(16).padStart(2, '0')).join('')}`,
            [GUILD_EMBLEM_OUTLINE]: GUILD_EMBLEM_OUTLINE,
            [GUILD_EMBLEM_RIM]: GUILD_EMBLEM_RIM,
        };
        const seen = new Set<string>();
        for (let i = 0; i < before.length / 4; i++) {
            expect(after[i * 4 + 3]).toBe(before[i * 4 + 3]);
            if (before[i * 4 + 3] === 0) continue;
            const was = hexAt(before, i);
            seen.add(was);
            expect(hexAt(after, i), was).toBe(want[was]);
        }
        // The fixture holds all five, so every branch ran.
        expect(seen.size).toBe(5);
        expect(hexRgb(want[GUILD_EMBLEM_KEYS.base]!)).toEqual(ramp.base);
    });
});

describe('GuildEmblemSheetService', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('is not ready, and draws no part, before its strips have loaded', () => {
        const sheet = TestBed.inject(GuildEmblemSheetService);
        expect(sheet.ready()).toBe(false);
        expect(sheet.part('shapes', 0, 64, 'navy')).toBeNull();
        expect(sheet.part('symbols', 0, 24, 'gold')).toBeNull();
    });
});
