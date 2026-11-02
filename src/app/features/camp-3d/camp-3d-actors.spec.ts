import { describe, expect, it } from 'vitest';

import type { PlotFrame } from '../../core/services/home/camp-3d-walk.service';
import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../shared/config/sprite-animation-sets';
import { campTestField, RAMP_BASE, RAMP_STEP } from '../../../testing/camp-3d-field';
import { camp3dActors } from './camp-3d-actors';

/**
 * The camp's bodies on its ground (ticket #3303): the plot's frame in
 * plot-world px, laid on the heightfield, keyed as the room keys them.
 */

const body = { species: 'Pikachu', variant: { shiny: false }, dir: 'right' as const, moving: false };

function frame(leader: { x: number; y: number }, ghosts: { id: string; x: number; y: number }[] = [], residents: { id: string; x: number; y: number }[] = []): PlotFrame {
    return {
        terrainId: 'forest',
        leader: { ...body, ...leader, running: false, sitting: false },
        ghosts: ghosts.map(ghost => ({ ...body, ...ghost })),
        residents: residents.map(resident => ({ ...body, ...resident })),
        prompt: null,
        chat: [],
        pickups: [],
        camera: { x: 0, y: 0, following: true },
    };
}

describe('camp3dActors', () => {
    it('draws nobody without a frame', () => {
        expect(camp3dActors(campTestField(), null)).toEqual([]);
    });

    it('stands each body on the slope at the heightfield\'s height, and higher uphill', () => {
        const field = campTestField();
        // Both on the ramp (texel columns 2..7), on the same row, the second further east.
        const [low, high] = camp3dActors(field, frame({ x: 28, y: 300 }, [{ id: 'a', x: 52, y: 300 }]));
        expect(low.feetY).toBeCloseTo(field.heightAt(28, 300), 12);
        expect(high.feetY).toBeCloseTo(field.heightAt(52, 300), 12);
        // Three texel columns east: three ramp steps up.
        const perStep = (RAMP_STEP * CAMP_3D.heightWorld) / 255;
        expect(high.feetY - low.feetY).toBeCloseTo(3 * perStep, 9);
        expect(low.feetY).toBeGreaterThan((RAMP_BASE * CAMP_3D.heightWorld) / 255);
        // And on the ground plane where the painting puts it.
        expect(low.anchor).toEqual({ x: 28 * field.worldPerPx, z: 300 * field.worldPerPx });
    });

    it('keys the leader, ghosts and residents as the room does, with the room\'s animation sets', () => {
        const actors = camp3dActors(campTestField(), frame({ x: 10, y: 10 }, [{ id: 'p1', x: 20, y: 20 }], [{ id: 'r1', x: 30, y: 30 }]));
        expect(actors.map(actor => actor.id)).toEqual(['leader', 'peer:p1', 'roster:r1']);
        expect(actors.map(actor => actor.animations)).toEqual([HUB_PLAYER_ANIMATIONS, HUB_PLAYER_ANIMATIONS, HUB_NPC_ANIMATIONS]);
    });

    it('faces the frame\'s direction on the ground and walks while moving', () => {
        const [still] = camp3dActors(campTestField(), frame({ x: 10, y: 10 }));
        expect(still.facing).toEqual({ x: 1, z: 0 });
        expect(still.animation).toBe('Idle');
        const moving = { ...frame({ x: 10, y: 10 }) };
        const [walker] = camp3dActors(campTestField(), { ...moving, leader: { ...moving.leader, moving: true, dir: 'up' } });
        expect(walker.facing).toEqual({ x: 0, z: -1 });
        expect(walker.animation).toBe('Walk');
    });
});
