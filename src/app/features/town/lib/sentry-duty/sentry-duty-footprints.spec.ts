import { describe, expect, it, vi } from 'vitest';
import { hasSprite } from '../../../../shared/config/sprite-coverage';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import {
    SENTRY_DUTY_FOOTPRINT_BLANKS,
    SENTRY_DUTY_FOOTPRINT_PRINTS,
    loadSentryFootprint,
    sentryDutyFootprint,
    type FootprintCanvas,
} from './sentry-duty-footprints';

const dex = pmdGenerations.get(9).species;

/** The cards on the CDN (owner 2026-12-20): 42 prints and 7 blanks, by dex number. */
const PRINT_DEX = [
    1, 4, 255, 7, 25, 37, 152, 155, 158, 133, 252, 258, 300, 387, 390, 393, 403, 447, 231, 399, 235, 278, 265, 511, 566,
    293, 396, 585, 194, 307, 345, 622, 66, 532, 322, 198, 509, 79, 329, 163, 417, 54,
];
const BLANK_DEX = [527, 74, 339, 218, 92, 41, 200];

describe('Sentry Duty footprint cards', () => {
    it('lists the 42 prints delivered, each keyed by its own dex number', () => {
        const entries = Object.entries(SENTRY_DUTY_FOOTPRINT_PRINTS);
        expect(entries).toHaveLength(42);
        for (const [species, key] of entries) {
            const found = dex.get(species);
            expect(found?.exists, species).toBe(true);
            expect(found!.name).toBe(species);
            expect(key).toBe(`feature/sentry-duty/footprints/${String(found!.num).padStart(4, '0')}.png`);
        }
        expect(entries.map(([species]) => dex.get(species)!.num).sort((a, b) => a - b)).toEqual(
            [...PRINT_DEX].sort((a, b) => a - b),
        );
    });

    it('lists the 7 species that leave no footprint as blanks', () => {
        expect([...SENTRY_DUTY_FOOTPRINT_BLANKS].map(species => dex.get(species)!.num).sort((a, b) => a - b)).toEqual(
            [...BLANK_DEX].sort((a, b) => a - b),
        );
        for (const species of SENTRY_DUTY_FOOTPRINT_BLANKS) {
            expect(SENTRY_DUTY_FOOTPRINT_PRINTS[species], species).toBeUndefined();
        }
    });

    it('names only species that can stand at the gate (a sprite, a base form)', () => {
        for (const species of [...Object.keys(SENTRY_DUTY_FOOTPRINT_PRINTS), ...SENTRY_DUTY_FOOTPRINT_BLANKS]) {
            const found = dex.get(species)!;
            expect(hasSprite(found.num), species).toBe(true);
            expect(found.forme, species).toBe('');
        }
    });

    it('gives a print, the bare sand, or no card at all', () => {
        expect(sentryDutyFootprint('Pikachu')).toEqual({ kind: 'print', key: 'feature/sentry-duty/footprints/0025.png' });
        expect(sentryDutyFootprint('Gastly')).toEqual({ kind: 'blank' });
        // Generation VI on has no footprint art, and Dwebble's print was dropped.
        for (const species of ['Klefki', 'Fomantis', 'Cutiefly', 'Wooloo', 'Applin', 'Chespin', 'Snom', 'Binacle', 'Sandygast', 'Dwebble']) {
            expect(sentryDutyFootprint(species), species).toBeNull();
        }
        expect(sentryDutyFootprint('Meowth')).toBeNull();
    });

    describe('loadSentryFootprint', () => {
        function fakeCanvas(): { create: (w: number, h: number) => FootprintCanvas; drawn: unknown[]; sizes: number[][] } {
            const drawn: unknown[] = [];
            const sizes: number[][] = [];
            return {
                drawn,
                sizes,
                create: (width, height) => {
                    sizes.push([width, height]);
                    return {
                        width,
                        height,
                        getContext: () => ({ drawImage: (image: unknown) => drawn.push(image) }),
                        toDataURL: () => 'data:image/png;base64,REPAINTED',
                    };
                },
            };
        }

        it('repaints the card so the picture never carries its CDN url', async () => {
            const canvas = fakeCanvas();
            const image = { width: 32, height: 32 };
            const loadImage = vi.fn(async () => image);
            const url = await loadSentryFootprint(
                { resolveUrl: key => `https://cdn.test/${key}`, loadImage, createCanvas: canvas.create },
                'feature/sentry-duty/footprints/0025.png',
            );
            expect(loadImage).toHaveBeenCalledWith('https://cdn.test/feature/sentry-duty/footprints/0025.png');
            expect(canvas.sizes).toEqual([[32, 32]]);
            expect(canvas.drawn).toEqual([image]);
            expect(url).toBe('data:image/png;base64,REPAINTED');
            expect(url).not.toContain('0025');
        });

        it('is null when the card cannot be had', async () => {
            const canvas = fakeCanvas();
            const resolveUrl = (key: string) => key;
            const failed = await loadSentryFootprint(
                { resolveUrl, loadImage: async () => Promise.reject(new Error('404')), createCanvas: canvas.create },
                'k.png',
            );
            expect(failed).toBeNull();
            const empty = await loadSentryFootprint(
                { resolveUrl, loadImage: async () => ({ width: 0, height: 0 }), createCanvas: canvas.create },
                'k.png',
            );
            expect(empty).toBeNull();
            const noContext = await loadSentryFootprint(
                {
                    resolveUrl,
                    loadImage: async () => ({ width: 32, height: 32 }),
                    createCanvas: (width, height) => ({ width, height, getContext: () => null, toDataURL: () => 'x' }),
                },
                'k.png',
            );
            expect(noContext).toBeNull();
            const tainted = await loadSentryFootprint(
                {
                    resolveUrl,
                    loadImage: async () => ({ width: 32, height: 32 }),
                    createCanvas: (width, height) => ({
                        width,
                        height,
                        getContext: () => ({ drawImage: () => undefined }),
                        toDataURL: () => {
                            throw new Error('SecurityError');
                        },
                    }),
                },
                'k.png',
            );
            expect(tainted).toBeNull();
        });
    });
});
