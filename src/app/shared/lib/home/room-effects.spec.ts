import { describe, expect, it } from 'vitest';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../config/furniture-registry';
import { SWATCH_LIST, getSwatchDef, swatchRef } from '../../config/swatch-registry';
import type { SwatchDef } from '../../config/swatch-registry';
import {
    AMBIENCE_PARTICLE,
    LIGHT_TINT,
    MOOD_BEHAVIOUR,
    ROOM_EFFECT_FIELDS,
} from '../../config/room-effects.config';
import type { RoomEffects } from '../../config/room-effects.config';
import type { PlacedItem, RoomLayout } from './placement';
import { resolveRoomEffects, roomEffectSources, sameRoomEffects } from './room-effects';

/**
 * What a room DOES, resolved (design doc 31 §2.2, ticket D3).
 *
 * The precedence is the whole ticket: four independent fields, three classes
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

/** The three rows this spec leans on, by what they declare. */
const TIDEPOOL_FLOOR = def('swatch_floor_tidepool'); // mood restful, moonlit, bgm
const SIGNAL_FLOOR = def('swatch_floor_signal'); // ambience sparkles, mood lively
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

    it('lets a carpet beat both — the latest, most deliberate choice', () => {
        const resolved = resolveRoomEffects(
            room({
                wallpaper: swatchRef(UPDRAFT_WALL),
                floor: swatchRef(SIGNAL_FLOOR),
                placed: [at('carpet_tidepool', 1, 1)],
            }),
        );
        expect(resolved.mood).toBe('restful'); // the mat's
        expect(resolved.light).toBe('moonlit'); // the mat's
        expect(resolved.ambience).toBe('sparkles'); // nobody above it says otherwise
    });

    it('orders two carpets by their cell, never by the order they were sent', () => {
        // A peer can send `placed[]` in any order it likes. Two rugs with
        // different moods must not make the same room sound different on two
        // devices, so the tie-break is the CELL (top-left first).
        const top = at('carpet_gust', 3, 1); // lively
        const bottom = at('carpet_tidepool', 0, 3); // restful
        expect(resolveRoomEffects(room({ placed: [top, bottom] })).mood).toBe('lively');
        expect(resolveRoomEffects(room({ placed: [bottom, top] })).mood).toBe('lively');
        // …and the bottom one still wins the fields the top one leaves open.
        expect(resolveRoomEffects(room({ placed: [bottom, top] })).light).toBe('dawn');
    });

    it('ignores furniture that is not a rug, however it was sent', () => {
        // `layer` is re-derived from the registry by every sanitiser, so this
        // is belt-and-braces — but the resolver is the last place a peer
        // could otherwise make a bookshelf change the music.
        const sofa = { ...at('chest', 2, 2), layer: 'rug' as const };
        expect(resolveRoomEffects(room({ placed: [sofa] }))).toEqual({});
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
                placed: [at('carpet_gust', 0, 1)],
            }),
        );
        expect(sources).toEqual([
            getFurnitureDef('carpet_gust')!.effects,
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
                placed: [at('carpet_gust', 0, 1)],
            }),
        );
        for (const key of Object.keys(resolved)) {
            expect(ROOM_EFFECT_FIELDS as readonly string[]).toContain(key);
        }
    });

    it('gives every declared mood a behaviour the scene can read', () => {
        // A mood with no row in `MOOD_BEHAVIOUR` is a tag the residents
        // cannot act on — a declaration that looks live and does nothing.
        const rows = [
            ...SWATCH_LIST.map(s => ({ id: s.id, effects: s.effects })),
            ...Object.values(FURNITURE_REGISTRY).map(f => ({ id: f.id, effects: f.effects })),
        ].filter((row): row is { id: string; effects: RoomEffects } => !!row.effects);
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
