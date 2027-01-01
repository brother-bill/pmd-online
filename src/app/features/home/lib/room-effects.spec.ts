import { describe, expect, it } from 'vitest';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { SWATCH_LIST, getSwatchDef, swatchRef } from '../../../shared/config/swatch-registry';
import type { SwatchDef } from '../../../shared/config/swatch-registry';
import {
    AMBIENCE_EMITTERS,
    AMBIENCE_PARTICLE,
    LIGHT_TINT,
    MOOD_BEHAVIOUR,
    ROOM_EFFECT_FIELDS,
} from '../../../shared/config/room-effects.config';
import type { RoomEffects } from '../../../shared/config/room-effects.config';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { ambienceEmitterCells, resolveRoomEffects, roomEffectSources, sameRoomEffects } from './room-effects';

/**
 * What a room DOES, resolved (design doc 31 §2.2, ticket D3).
 *
 * The precedence is the whole ticket: four independent fields, two classes
 * of source, and two devices — the owner's and a visitor's — that have to
 * compute the same answer from the same room or the guest hears different
 * music in the same house. Everything here is pure, so this is the spec that
 * holds it; the scene only mounts what comes out.
 */

let counter = 0;
function at(furnitureId: string, x: number, y: number): PlacedItem {
    const def = getFurnitureDef(furnitureId)!;
    return {
        instanceId: `${furnitureId}-${++counter}`,
        furnitureId,
        x,
        y,
        rot: 0,
        layer: def.layer,
    };
}

function room(overrides: Partial<RoomLayout> = {}): RoomLayout {
    return { id: 'main', w: 6, h: 5, placed: [], ...overrides };
}

const def = (id: string): SwatchDef => getSwatchDef(id)!;

/** The rows this spec leans on, by what they declare. */
const TIDEPOOL_FLOOR = def('swatch_floor_tidepool'); // mood restful, moonlit, bgm
const UPDRAFT_WALL = def('swatch_wall_updraft'); // mood lively, dawn
const GLOW_WALL = def('swatch_wall_crystalglow'); // ambience sparkles, moonlit

describe('resolveRoomEffects — precedence (doc 31 §2.2)', () => {
    it('is empty for a room that declares nothing at all', () => {
        expect(resolveRoomEffects(room())).toEqual({});
        expect(resolveRoomEffects(undefined)).toEqual({});
        // Every static theme is effect-free, so every pre-D3 save resolves
        // to nothing and nothing about those rooms changes.
        expect(
            resolveRoomEffects(room({ floor: swatchRef(def('swatch_floor_tinywoods')) })),
        ).toEqual({});
    });

    it('lets the floor beat the wall — doc 31 §2.2s stated rule', () => {
        const resolved = resolveRoomEffects(
            room({ wallpaper: swatchRef(UPDRAFT_WALL), floor: swatchRef(TIDEPOOL_FLOOR) }),
        );
        expect(resolved.mood).toBe('restful'); // the floor's, not the wall's 'lively'
        expect(resolved.light).toBe('moonlit');
    });

    it('resolves each field on its own, so two surfaces compose', () => {
        // The wall names an ambience the floor has no opinion about; the
        // floor names a mood and a track. A "first source wins the whole
        // bundle" rule would throw the wall's sparkles away.
        const resolved = resolveRoomEffects(
            room({ wallpaper: swatchRef(GLOW_WALL), floor: swatchRef(TIDEPOOL_FLOOR) }),
        );
        expect(resolved).toEqual({
            ambience: 'sparkles',
            mood: 'restful',
            light: 'moonlit',
            bgm: TIDEPOOL_FLOOR.effects!.bgm,
        });
    });

    it('ignores the furniture, a rug included', () => {
        expect(resolveRoomEffects(room({ placed: [at('crate', 2, 2), at('rug_long', 2, 3)] }))).toEqual({});
    });

    it('drops a surface this build does not know, rather than guessing', () => {
        // A save from a later build, or a peer naming a sheet we have never
        // heard of: the room draws flat and carries no effects.
        expect(
            resolveRoomEffects(room({ floor: { sheet: 'Floor_Invented.None', fps: 8 } })),
        ).toEqual({});
        expect(
            resolveRoomEffects(room({ floor: { tileset: 'NotAnAtlas', variant: '0' } })),
        ).toEqual({});
    });

    it('reads a surface only in its own section', () => {
        // The Sky Tower Updraft is a WALLPAPER. The same strip put on the
        // floor is a different row (or no row), never this one's effects.
        const ref = swatchRef(UPDRAFT_WALL);
        expect(resolveRoomEffects(room({ wallpaper: ref })).light).toBe('dawn');
        expect(resolveRoomEffects(room({ floor: ref })).light).toBeUndefined();
    });

    it('lists its sources most-specific first, for anything that has to explain', () => {
        const sources = roomEffectSources(
            room({
                wallpaper: swatchRef(UPDRAFT_WALL),
                floor: swatchRef(TIDEPOOL_FLOOR),
            }),
        );
        expect(sources).toEqual([
            TIDEPOOL_FLOOR.effects,
            UPDRAFT_WALL.effects,
        ]);
    });
});

describe('the effects vocabulary is closed (doc 31 §2.2)', () => {
    it('resolves nothing outside the four declared fields', () => {
        const resolved = resolveRoomEffects(
            room({
                wallpaper: swatchRef(GLOW_WALL),
                floor: swatchRef(TIDEPOOL_FLOOR),
            }),
        );
        for (const key of Object.keys(resolved)) {
            expect(ROOM_EFFECT_FIELDS as readonly string[]).toContain(key);
        }
    });

    it('gives every declared mood a behaviour the scene can read', () => {
        // A mood with no row in `MOOD_BEHAVIOUR` is a tag the residents
        // cannot act on — a declaration that looks live and does nothing.
        const rows = SWATCH_LIST.map(s => ({ id: s.id, effects: s.effects })).filter((row): row is { id: string; effects: RoomEffects } => !!row.effects);
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
            if (row.effects.mood) expect(MOOD_BEHAVIOUR[row.effects.mood], row.id).toBeDefined();
            if (row.effects.ambience) {
                expect(AMBIENCE_PARTICLE[row.effects.ambience], row.id).toBeTruthy();
            }
            if (row.effects.light) expect(LIGHT_TINT[row.effects.light], row.id).toBeDefined();
        }
    });

    it('compares two resolutions field by field', () => {
        expect(sameRoomEffects({}, {})).toBe(true);
        expect(sameRoomEffects({ mood: 'cosy' }, { mood: 'cosy' })).toBe(true);
        expect(sameRoomEffects({ mood: 'cosy' }, { mood: 'lively' })).toBe(false);
        expect(sameRoomEffects({ mood: 'cosy' }, { mood: 'cosy', light: 'dawn' })).toBe(false);
    });
});

describe('ambienceEmitterCells — one lattice for the 2D and the 3D room', () => {
    it('walks the room on two coprime strides, over the floor rows only', () => {
        // The cells `PlotScene.applyRoomAmbience` stood its emitters on before
        // the lattice moved here, pinned so the 3D room's stay the same ones.
        expect(ambienceEmitterCells({ w: 8, h: 6 })).toEqual([
            { x: 1, y: 1 }, { x: 4, y: 1 }, { x: 7, y: 1 }, { x: 2, y: 1 }, { x: 5, y: 1 },
        ]);
        expect(ambienceEmitterCells({ w: 10, h: 9 })).toEqual([
            { x: 1, y: 1 }, { x: 4, y: 6 }, { x: 7, y: 3 }, { x: 0, y: 8 }, { x: 3, y: 5 },
        ]);
        expect(ambienceEmitterCells({ w: 3, h: 4 })).toHaveLength(AMBIENCE_EMITTERS);
    });

    it('never divides by zero in a room one cell wide or one row deep', () => {
        for (const cell of ambienceEmitterCells({ w: 1, h: 1 })) expect(cell).toEqual({ x: 0, y: 1 });
    });
});
