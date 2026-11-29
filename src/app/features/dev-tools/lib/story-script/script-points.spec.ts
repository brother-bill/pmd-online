import { describe, expect, it } from 'vitest';
import { pointForScene } from './script-points';
import type { StoryStep } from '../../../town/lib/story-stage/story-timeline';

describe('pointForScene', () => {
    it('jumps to the point that records the beat, else the dungeon boss point', () => {
        const adds = (beats: string[]) => ({ beats, clears: [], flags: [], grants: [] });
        const steps = [
            { kind: 'beat', index: 0, beat: { id: 'act1.awakening' }, adds: adds(['act1.awakening']) },
            { kind: 'boss', index: 1, dungeonId: 'mt-thunder', adds: adds([]) },
        ] as unknown as StoryStep[];
        expect(pointForScene(steps, { beatId: 'act1.awakening' })).toBe(0);
        expect(pointForScene(steps, { dungeonId: 'mt-thunder' })).toBe(1);
        expect(pointForScene(steps, { beatId: 'nope' })).toBeNull();
    });

    it('jumps to the sitting a beat plays in, never to a point that only records it', () => {
        const steps = [
            { kind: 'beat', index: 0, beat: { id: 'act1.awakening' }, adds: { beats: ['act1.awakening'], clears: [], flags: [], grants: [] } },
            {
                kind: 'beat', index: 1, beat: { id: 'act1.tutorial' }, alsoPlays: ['home.arrival'],
                adds: { beats: ['act1.tutorial', 'square.plot', 'home.arrival'], clears: [], flags: [], grants: ['tutorial-plot'] },
            },
        ] as unknown as StoryStep[];
        // The camp welcome plays straight after the tutorial's thanks.
        expect(pointForScene(steps, { beatId: 'home.arrival' })).toBe(1);
        // The tent records Persian's beat, but no point plays his grant.
        expect(pointForScene(steps, { beatId: 'square.plot' })).toBeNull();
    });
});
