import { describe, expect, it } from 'vitest';
import { BUILT_IN_STORY_CAMPAIGNS } from '../lib/campaigns';
import { FLOOR_ENCOUNTERS, STORY_FLOOR_OBJECTS } from './story-floor-encounters.config';

/**
 * R81: every story object a floor needs for the plot is listed, and each one
 * stands in the stairs' room. The placement itself is pinned on real floors
 * in `story-floor-placement.spec.ts`.
 */
describe('STORY_FLOOR_OBJECTS', () => {
    const floorBeats = BUILT_IN_STORY_CAMPAIGNS.flatMap(campaign => campaign.beats)
        .filter(beat => beat.home.kind === 'floor')
        .map(beat => beat.id);

    it('lists every beat whose home is a floor, and nothing else', () => {
        expect([...STORY_FLOOR_OBJECTS.map(object => object.beat)].sort()).toEqual([...floorBeats].sort());
    });

    it('is the seven objects R81 names, the graypatch and every floor encounter', () => {
        expect(STORY_FLOOR_OBJECTS.map(object => [object.beat, object.kind])).toEqual([
            ['act1.first-graypatch', 'patch-room'],
            ['act3.corsola-bound', 'bound'],
            ['act3.star-dreaming', 'sleeper'],
            ['act3.wingull-bound', 'bound'],
            ['act3.pachirisu-bound', 'bound'],
            ['act4.mouth', 'scene'],
            ['act4.lost-and-found', 'scene'],
        ]);
        expect(FLOOR_ENCOUNTERS.every(def => STORY_FLOOR_OBJECTS.some(object => object.beat === def.beat))).toBe(true);
    });

    it('puts every one of them in the stairs room', () => {
        expect(STORY_FLOOR_OBJECTS.every(object => object.placement === 'stairs-room')).toBe(true);
    });
});
