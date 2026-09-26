import { describe, expect, it } from 'vitest';

import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../shared/config/restaurant/blueprints';
import { BALANCE } from '../../shared/config/balance.config';
import { gridOf, initKitchen } from '../../shared/lib/kitchen/kitchen-machine';
import { cafe3dFacingCell, cafe3dPanFor, cafe3dSoundCues, cafe3dTargetCue } from './cafe-3d-cues';

function kitchen() {
    const blueprint = getBlueprint(DEFAULT_BLUEPRINT_ID)!;
    return initKitchen({
        seed: 48,
        blueprintId: blueprint.id,
        menu: blueprint.defaultMenu,
        chefs: [{ peer: 'local-cafe3d', species: '0252' }],
        countdownSeconds: 0,
    });
}

describe('Café 3D cues (doc 48 C3D-7)', () => {
    it('describes a faced station from the same target cell the intent uses', () => {
        const state = kitchen();
        state.phase = 'service';
        const grid = gridOf(state);
        const station = grid.stations.find(candidate => candidate.kind === 'crate')!;
        const cue = cafe3dTargetCue(state, grid, station.c);

        expect(cue?.station?.nameKey).toBe('story.restaurant.station.crateOf');
        expect(cue?.prompt).toEqual({ verb: 'interact', mark: null, word: null });
    });

    it('uses the alternate work prompt and preserves its notches when the chef grips a board', () => {
        const state = initKitchen({
            seed: 7,
            blueprintId: 'diner',
            menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
            chefs: [{ peer: 'local-cafe3d', species: '0025' }],
            countdownSeconds: 0,
        });
        state.schedule = [];
        state.phase = 'service';
        const grid = gridOf(state);
        const boardCell = 13 + grid.w;
        const boardIndex = grid.stationAt[boardCell];
        const item = state.nextId++;
        state.items[item] = { id: item, kind: 'ing', itemId: 'apple_red', via: [], progress: 0 };
        state.cells[boardIndex].holds = [item];

        expect(cafe3dTargetCue(state, grid, boardCell)?.prompt).toEqual({
            verb: 'work', mark: '↑↓', word: null, notches: { done: 0, need: 6 },
        });
        state.chefs[0].work = boardCell;
        expect(cafe3dTargetCue(state, grid, boardCell)?.prompt).toEqual({
            verb: null, mark: '↑↓', word: null, notches: { done: 0, need: 6 },
        });
    });

    it('keeps facing at the edge of a row from wrapping onto the next row', () => {
        const state = kitchen();
        const grid = gridOf(state);
        const cellUnits = BALANCE.restaurant.cellUnits;
        state.chefs[0].x = (grid.w - 1) * cellUnits + Math.floor(cellUnits / 2);
        state.chefs[0].y = Math.floor(cellUnits / 2);
        state.chefs[0].face = 3;

        expect(cafe3dFacingCell(state, grid)).toBe(-1);
    });

    it('keeps a source in the same stereo image as the camera listener', () => {
        expect(cafe3dPanFor({ x: -1, z: 0 }, { x: 0, z: 0 })).toBe(-1);
        expect(cafe3dPanFor({ x: 1, z: 0 }, { x: 0, z: 0 })).toBe(1);
        expect(cafe3dPanFor({ x: 0, z: 1 }, { x: 0, z: 0, rightX: 0, rightZ: 1 })).toBe(1);
        expect(cafe3dPanFor({ x: 0, z: 0 }, { x: 0, z: 0 })).toBe(0);
    });

    it('does not invent audio on the first frame or for an unchanged state', () => {
        const state = kitchen();
        expect(cafe3dSoundCues(gridOf(state), state, state)).toEqual([]);
    });
});
