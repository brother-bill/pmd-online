import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import type Phaser from 'phaser';
import {
    EMOTE_PORTRAIT_SOURCE_PX,
    emotePortraitIcon,
    emotePortraitKey,
    emotePortraitTrait,
    emotePortraitWorldPx,
    loadEmotePortrait,
} from './emote-portrait';
import type { PortraitSource } from './emote-portrait';

/**
 * Portrait reactions a little smaller (owner 2026-11-06: "roughly 15–25%
 * smaller, not drastically, and still crisp at pixel scale (integer or
 * half-step scaling, no blur)").
 *
 * The scale that decides crispness is device px per SOURCE pixel, because
 * the art is sampled nearest: at the old 40 world px that was the camera's
 * own device px per world px. Every row below is a density a scene draws at
 * (zoom x render scale: the square's zoom 3 at 1x and 2x, a dungeon wheel
 * stop, a phone's fractional DPR).
 */
describe('emotePortraitWorldPx', () => {
    const devicePerSource = (density: number) => (emotePortraitWorldPx(density) * density) / EMOTE_PORTRAIT_SOURCE_PX;

    it.each([2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7.5, 9])(
        'draws a source pixel on a whole or half device pixel, 15–25%% under 1:1, at %s device px per world px',
        density => {
            const drawn = devicePerSource(density);
            expect(Number.isInteger(drawn * 2), `${drawn} is not a half step`).toBe(true);
            const shrink = 1 - drawn / density;
            expect(shrink).toBeGreaterThanOrEqual(0.125);
            expect(shrink).toBeLessThanOrEqual(0.25);
        },
    );

    it('averages close to the target over the densities scenes draw at', () => {
        const densities = [2, 3, 4, 6, 4.5, 2.25, 3.75];
        const mean = densities.reduce((sum, d) => sum + devicePerSource(d) / d, 0) / densities.length;
        expect(mean).toBeCloseTo(BALANCE.emotePortraitScale, 1);
    });

    it('never goes under one device pixel per source pixel', () => {
        for (const density of [1, 1.1, 1.2, 1.5, 1.75]) {
            expect(devicePerSource(density)).toBeGreaterThanOrEqual(1);
            expect(devicePerSource(density)).toBeLessThanOrEqual(density);
        }
        // Under 1.25 the nearest half step is one device px per source px:
        // at exactly 1 that is the old size, just above it a little smaller.
        expect(emotePortraitWorldPx(1)).toBe(EMOTE_PORTRAIT_SOURCE_PX);
        expect(devicePerSource(1.2)).toBe(1);
    });

    it('keeps the old size under a camera that already samples the art down', () => {
        expect(emotePortraitWorldPx(0.75)).toBe(EMOTE_PORTRAIT_SOURCE_PX);
    });

    it('falls back to the plain target for a camera that cannot say', () => {
        for (const density of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(emotePortraitWorldPx(density)).toBe(Math.round(EMOTE_PORTRAIT_SOURCE_PX * BALANCE.emotePortraitScale));
        }
    });

    it('is the rule the bubble icon carries', () => {
        expect(emotePortraitIcon('k')).toEqual({ key: 'k', sizeWorldPx: emotePortraitWorldPx });
    });
});

describe('emotePortraitTrait (the face the bubble and the shop preview both show)', () => {
    it('takes the row emotion when the species has it', () => {
        expect(emotePortraitTrait(['Normal', 'Happy', 'Sad'], 'Sad')).toBe('Sad');
    });

    it('falls back to Normal, then to the first face the species has', () => {
        expect(emotePortraitTrait(['Normal', 'Happy'], 'Teary-Eyed')).toBe('Normal');
        expect(emotePortraitTrait(['Happy'], 'Teary-Eyed')).toBe('Happy');
    });

    it('is null for a species with no faces at all', () => {
        expect(emotePortraitTrait([], 'Happy')).toBeNull();
    });
});

describe("loadEmotePortrait (the speaker's own face, owner 2026-12-10)", () => {
    const traits = ['Normal', 'Happy'];
    const portraits: PortraitSource = {
        getManifest: async () => ({
            id: '0383',
            default_variant: '0000',
            variants: {
                '0000': { id: '0000', path: '0000', traits },
                '0000/0001': { id: '0000/0001', path: '0000_0001', traits },
            },
        }),
        buildImageUrl: (id, variant, trait) => `portraits/${id}/${variant.path}/${trait}.png`,
    };
    // A scene whose texture is already there: the key is the answer, no load.
    const scene = { textures: { exists: () => true } } as unknown as Phaser.Scene;

    it('bubbles a shiny speaker with its shiny face and a plain one with the plain face, never one texture for both', async () => {
        const shiny = await loadEmotePortrait(scene, portraits, '0383', 'Happy', { shiny: true });
        const plain = await loadEmotePortrait(scene, portraits, '0383', 'Happy');
        expect(shiny).toBe(emotePortraitKey('0383', 'Happy', '0000/0001'));
        expect(plain).toBe(emotePortraitKey('0383', 'Happy'));
        expect(shiny).not.toBe(plain);
    });
});
