import { describe, expect, it } from 'vitest';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { campPlotFacts } from './yard-camp-view';

describe('campPlotFacts', () => {
    it('copies every point, keeps the yard room by identity', () => {
        const ground = {
            terrainId: 'forest' as const,
            painting: { key: 'k', image: null, w: 10, h: 20 },
            door: { x: 5, y: 6 },
            sign: { x: 1, y: 2 },
            exits: [{ dir: 'right' as const, trigger: { x: 1, y: 1, w: 2, h: 2 }, path: { x: 0, y: 1, w: 1, h: 2 } }],
        };
        const room: RoomLayout = { id: 'yard', w: 3, h: 3, placed: [] };
        const origin = { x: 3, y: 4 };
        const facts = campPlotFacts(ground, { origin, size: { w: 3, h: 3 }, room, dressing: [] }, null);
        expect(facts.yard).toBe(room);
        expect(facts.yardOrigin).toEqual(origin);
        expect(facts.yardOrigin).not.toBe(origin);
        expect(facts.sign).not.toBe(ground.sign);
        expect(facts.exits?.[0].trigger).not.toBe(ground.exits[0].trigger);
        // No room and no dressing: no yard at all.
        expect(campPlotFacts(ground, { origin, size: { w: 3, h: 3 }, room: null, dressing: [] }, null).yard).toBeNull();
    });
});
