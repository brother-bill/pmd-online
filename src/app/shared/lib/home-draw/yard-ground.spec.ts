import { describe, expect, it } from 'vitest';

import { HOME_STYLE_LIST, roomSurfaces } from '../../config/home/home-style.config';
import type { SwatchRef } from '../../config/swatch-registry';
import { EXTERIOR_ID } from '../home-layout/placement';
import { isOutdoorRoom } from './yard-ground';

/**
 * The yard is outdoors (owner playtest 2026-10-07: "is the yard supposed to
 * have the same tiling as the room?"). The pure half: which rooms are the
 * yard, and that no interior surface ever resolves for it.
 */

const SWATCH: SwatchRef = { tileset: 'StormySea1', variant: '0' };

describe('the yard never resolves an interior surface', () => {
    it.each(HOME_STYLE_LIST.map(style => [style.id, style] as const))('in a %s', (_id, style) => {
        expect(roomSurfaces({ id: EXTERIOR_ID }, style)).toBeNull();
        // A swatch saved on it before the store refused them changes nothing.
        expect(roomSurfaces({ id: EXTERIOR_ID, floor: SWATCH, wallpaper: SWATCH }, style)).toBeNull();
    });

    it('while every room still draws its swatch, or its style', () => {
        const style = HOME_STYLE_LIST[0];
        expect(roomSurfaces({ id: 'main' }, style)).toEqual({ wall: style.wall, floor: style.floor, wallIsFace: true });
        expect(roomSurfaces({ id: 'main', floor: SWATCH }, style)?.floor).toBe(SWATCH);
    });

    it('asks one question: is this the yard', () => {
        expect(isOutdoorRoom({ id: EXTERIOR_ID })).toBe(true);
        expect(isOutdoorRoom({ id: 'main' })).toBe(false);
        expect(isOutdoorRoom({ id: 'tent' })).toBe(false);
    });
});
