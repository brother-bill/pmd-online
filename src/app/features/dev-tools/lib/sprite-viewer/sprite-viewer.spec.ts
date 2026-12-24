import { describe, expect, it } from 'vitest';
import type { PokemonManifest } from '../../../../shared/types/sprite-manifest';
import { PMD_DIRECTIONS } from '../../../../shared/lib/grid/grid-util';
import {
    checkSheetSize,
    filterSpecies,
    missingFileLabel,
    parseSpotSeed,
    spriteViewerAnimations,
    spriteViewerSpecies,
    spriteViewerVariants,
    spotSeedHex,
    stepSpotSeed,
} from './sprite-viewer';

/**
 * The sprite viewer's model: what a manifest's animations list says, what a
 * loaded sheet should measure, and which species a search finds. No spec per
 * species: the manifests are the CDN's, and this is the reading of them.
 */

const files = (name: string, extra: object = {}) => ({
    Anim: { image: `${name}-Anim.png`, json: `${name}-Anim.json` },
    ...extra,
});

/** A trimmed copy of a live manifest's shape (Pikachu's, 2026-11-14). */
const MANIFEST: PokemonManifest = {
    id: '0025',
    name: 'Pikachu',
    default_variant: '0000',
    variants: {
        '0000/0001': {
            metadata: { id: '0000/0001', name: 'Shiny', path: '0000_0001' },
            animations: {},
        },
        '0000': {
            metadata: { id: '0000', name: '0000', path: '0000' },
            animations: {
                Walk: {
                    frame_width: 32,
                    frame_height: 40,
                    frame_count: 4,
                    durations: [8, 10, 8, 10],
                    available_directions: [...PMD_DIRECTIONS],
                    files: files('Walk', {
                        Shadow: { image: 'Walk-Shadow.png', json: 'Walk-Shadow.json' },
                        offset_data: 'Walk-Offsets-Data.json',
                    }),
                },
                Idle: {
                    frame_width: 24,
                    frame_height: 40,
                    frame_count: 3,
                    durations: [40, 2, 3],
                    files: files('Idle'),
                },
                // A one-row sheet (it faces down only) whose durations
                // disagree with its own frame count.
                Sleep: {
                    frame_width: 32,
                    frame_height: 24,
                    frame_count: 2,
                    durations: [30, 35, 30],
                    available_directions: ['down'],
                    files: files('Sleep'),
                },
            },
        },
        '0000/0000/0002': {
            metadata: { id: '0000/0000/0002', name: 'Female', path: '0000_0000_0002' },
            animations: {},
        },
        '0001': {
            metadata: { id: '0001', name: 'Mega_X', path: '0001' },
            animations: {},
        },
        '0006': {
            metadata: { id: '0006', name: 'Libre_Shiny', path: '0006' },
            animations: {},
        },
    },
};

describe('the manifest-to-animation list', () => {
    const rows = spriteViewerAnimations(MANIFEST, '0000');

    it('lists every animation the variant declares, in the manifest order', () => {
        expect(rows.map(r => r.name)).toEqual(['Walk', 'Idle', 'Sleep']);
    });

    it('carries the manifest numbers: frame box, count, durations and their total', () => {
        const walk = rows[0];
        expect(walk).toMatchObject({
            frameWidth: 32,
            frameHeight: 40,
            frameCount: 4,
            durations: [8, 10, 8, 10],
            totalTicks: 36,
            totalMs: 600,
            hasShadow: true,
            hasOffsets: true,
            sheetFile: 'Walk-Anim.png',
            durationMismatch: false,
            loops: false,
        });
        expect(walk.directions).toEqual(PMD_DIRECTIONS);
    });

    it('reads a missing direction list as all eight, and a listed one as written, until the sheet is in', () => {
        expect(rows[1].directions).toEqual(PMD_DIRECTIONS);
        expect(rows[2].directions).toEqual(['down']);
        const drawn = spriteViewerAnimations(MANIFEST, '0000', name => (name === 'Sleep' ? ['down', 'up'] : null));
        expect(drawn.map(r => r.directions.length)).toEqual([8, 8, 2]);
    });

    it("says which loop in the game (the sprite manager's own rule)", () => {
        expect(rows.find(r => r.name === 'Idle')?.loops).toBe(true);
        expect(rows.find(r => r.name === 'Sleep')?.loops).toBe(true);
    });

    it('flags durations that disagree with the frame count', () => {
        expect(rows[2].durationMismatch).toBe(true);
        expect(rows[1].hasShadow).toBe(false);
        expect(rows[1].hasOffsets).toBe(false);
    });

    it('is empty for a variant with no animations, or none at all', () => {
        expect(spriteViewerAnimations(MANIFEST, '0001')).toEqual([]);
        expect(spriteViewerAnimations(MANIFEST, 'nope')).toEqual([]);
    });
});

describe('the sheet-size check', () => {
    const [walk, , sleep] = spriteViewerAnimations(MANIFEST, '0000');

    it('passes a sheet of frame width x frames by frame height x directions', () => {
        expect(checkSheetSize(walk, { width: 128, height: 320 })).toEqual({
            expected: { width: 128, height: 320 },
            actual: { width: 128, height: 320 },
            ok: true,
        });
    });

    it('flags a sheet a column short, or a row too many', () => {
        expect(checkSheetSize(walk, { width: 96, height: 320 }).ok).toBe(false);
        expect(checkSheetSize(walk, { width: 128, height: 360 }).ok).toBe(false);
    });

    it('counts only the directions the animation has: one row for a down-only sheet', () => {
        expect(checkSheetSize(sleep, { width: 64, height: 24 }).ok).toBe(true);
        expect(checkSheetSize(sleep, { width: 64, height: 192 })).toMatchObject({
            expected: { width: 64, height: 24 },
            ok: false,
        });
    });
});

describe('variants', () => {
    it('puts the default first and names the rest by the manifest name', () => {
        const variants = spriteViewerVariants(MANIFEST);
        expect(variants.map(v => v.id)).toEqual(['0000', '0000/0001', '0000/0000/0002', '0001', '0006']);
        expect(variants.map(v => v.label)).toEqual([null, 'Shiny', 'Female', 'Mega X', 'Libre Shiny']);
        expect(variants[0].isDefault).toBe(true);
        expect(variants[3].traits).toMatchObject({ mega: true, megaLetter: 'x' });
        expect(variants[4].traits).toMatchObject({ shiny: true, otherForm: true });
    });
});

describe('the species search', () => {
    const species = spriteViewerSpecies([
        { id: '0000', name: 'Test' },
        { id: '0025', name: 'Pikachu' },
        { id: '0122', name: 'Mr. Mime' },
        { id: '0250', name: 'Ho-Oh' },
        { id: '0514', name: 'Simisear' },
        { id: '0026', name: 'Raichu' },
    ]);

    it('marks the species the CDN audit found no sprite folder for, and keeps them', () => {
        expect(species.find(s => s.id === '0514')?.spriteFolder).toBe(false);
        expect(species.find(s => s.id === '0025')?.spriteFolder).toBe(true);
        expect(species.find(s => s.id === '0000')?.spriteFolder).toBe(true);
    });

    it('finds a dex number first, then ids holding the digits', () => {
        expect(filterSpecies(species, '25').map(s => s.id)).toEqual(['0025', '0250']);
        expect(filterSpecies(species, '#025').map(s => s.id)).toEqual(['0025', '0250']);
        expect(filterSpecies(species, '0').map(s => s.id)[0]).toBe('0000');
    });

    it('finds a name however it is punctuated, prefixes first', () => {
        expect(filterSpecies(species, 'mr mime').map(s => s.name)).toEqual(['Mr. Mime']);
        expect(filterSpecies(species, 'hooh').map(s => s.name)).toEqual(['Ho-Oh']);
        expect(filterSpecies(species, 'chu').map(s => s.name)).toEqual(['Pikachu', 'Raichu']);
        expect(filterSpecies(species, 'rai').map(s => s.name)).toEqual(['Raichu']);
    });

    it('shows everything for an empty query and nothing for punctuation alone', () => {
        expect(filterSpecies(species, '  ')).toHaveLength(species.length);
        expect(filterSpecies(species, '..')).toEqual([]);
    });
});

describe('a missing file is named', () => {
    it('from the sprites folder down, without the query', () => {
        expect(missingFileLabel('https://assets.tahatime.com/sprites/0514/manifest.json?v=3')).toBe(
            'sprites/0514/manifest.json',
        );
        expect(missingFileLabel('https://example.test/other.png')).toBe('https://example.test/other.png');
    });
});

describe('spot seeds', () => {
    it('reads decimal and 0x hex, from 1 to 0xFFFFFFFF', () => {
        expect(['1', ' 42 ', '4294967295', '0x1f', '0XFFFFFFFF'].map(parseSpotSeed)).toEqual([1, 42, 0xffffffff, 31, 0xffffffff]);
    });

    it('refuses everything else', () => {
        for (const bad of ['', '0', '0x0', '4294967296', '0x100000000', '-1', '1.5', '1e3', 'ff', '0x', 'seed']) {
            expect(parseSpotSeed(bad), bad).toBeNull();
        }
    });

    it('writes hex in eight digits, which reads back as the same seed', () => {
        expect(spotSeedHex(31)).toBe('0x0000001F');
        expect(parseSpotSeed(spotSeedHex(0xdeadbeef))).toBe(0xdeadbeef);
    });

    it('steps by one and wraps, with the stock spots between the two ends', () => {
        expect(stepSpotSeed(5, 1)).toBe(6);
        expect(stepSpotSeed(1, -1)).toBe(0xffffffff);
        expect(stepSpotSeed(0xffffffff, 1)).toBe(1);
        expect(stepSpotSeed(null, 1)).toBe(1);
        expect(stepSpotSeed(null, -1)).toBe(0xffffffff);
    });
});
