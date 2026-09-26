import { describe, expect, it } from 'vitest';

import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../shared/config/restaurant/blueprints';
import { gridOf, initKitchen } from '../../shared/lib/kitchen/kitchen-machine';
import { cafe3dPanFor, cafe3dSoundCues, cafe3dTargetCue } from './cafe-3d-cues';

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
        expect(cue?.prompt).toEqual({ verb: 'interact', word: null });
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
