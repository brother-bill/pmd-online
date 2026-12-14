import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../testing/en-pack';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { WORLD_MAP, getWorldMapNode } from '../../../../shared/config/town/world-map.config';
import { CAMPAIGN_ROUTE, routeActStates } from '../../../story/lib/campaigns/campaign-route';
import { ALAKAZAM_HAND_DASH, STORY_TRAIL_DASH } from './alakazam-hand.styles';
import { storyLayer, type StoryLayerInput } from './story-layer';

/**
 * The world map's story layer (doc 69 §9, R3): what it draws, and that
 * every drawn fact is also in words (the summary and the node names).
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const ACT1 = CAMPAIGN_ROUTE[0];
const FIRST_REGION = ACT1.stops[0].regionId;

function input(overrides: Partial<StoryLayerInput> = {}): StoryLayerInput {
    return {
        t,
        route: CAMPAIGN_ROUTE,
        states: routeActStates(CAMPAIGN_ROUTE, () => false),
        isCleared: () => false,
        storyDungeons: new Set(),
        peers: [],
        ...overrides,
    };
}

describe('storyLayer (R3)', () => {
    it("draws Act 1's road from the square, and no act banner over the nodes", () => {
        const view = storyLayer(input());
        const act1 = view.segments.find(segment => segment.act === 1)!;
        expect(act1.state).toBe('current');
        expect(act1.d.startsWith(`M ${WORLD_MAP.squareAnchor.x} ${WORLD_MAP.squareAnchor.y}`)).toBe(true);
        expect('banners' in view).toBe(false);
        // No unwritten act draws a road.
        for (const act of CAMPAIGN_ROUTE.filter(a => !a.released)) {
            expect(view.segments.some(segment => segment.act === act.act)).toBe(false);
        }
    });

    it('puts a beacon where a story scene waits, bright in the current act, and says so', () => {
        const dungeon = ACT1.stops[0].dungeonIds[0];
        const view = storyLayer(input({ storyDungeons: new Set([dungeon]) }));
        expect(view.beacons).toEqual([expect.objectContaining({ regionId: FIRST_REGION, bright: true })]);
        expect(view.nodeFacts.get(FIRST_REGION)).toContain(t('world_map.story.node_beacon'));
        expect(view.summary).toContain(t('world_map.story.summary_beacons', { regions: t('dungeon_select.region.' + FIRST_REGION + '.name') }));
    });

    it("plants each member's flag in their region, the Pit's node, or the square, and names them in the summary", () => {
        const view = storyLayer(
            input({
                peers: [
                    { peerId: 'a', name: 'Ash', location: 'dungeon', floor: 3, dungeonId: ACT1.stops[0].dungeonIds[0] },
                    { peerId: 'b', name: 'Bea', location: 'dungeon', floor: 2, dungeonId: PIT_ID },
                    { peerId: 'c', name: 'Cy', location: 'hub', floor: 0 },
                ],
            }),
        );
        const [ash, bea, cy] = view.flags;
        expect(ash.x).toBeGreaterThan(getWorldMapNode(FIRST_REGION)!.x);
        expect(bea.x).toBeGreaterThan(getWorldMapNode('pit')!.x);
        expect(cy.x).toBeGreaterThan(WORLD_MAP.squareAnchor.x);
        expect(view.summary).toContain('Ash is in');
        expect(view.summary).toContain('Cy is in');
    });

    it('says the act and its progress, or that the story so far is complete', () => {
        expect(storyLayer(input()).summary).toContain(
            t('world_map.story.summary_act', {
                act: t('set_out.story.act', { n: 1, name: t(ACT1.nameKey) }),
                met: 0,
                needed: 7,
            }),
        );
        const done = storyLayer(input({ states: routeActStates(CAMPAIGN_ROUTE, () => true) }));
        expect(done.summary).toContain(t('world_map.story.summary_done'));
        expect(storyLayer(input()).nodeFacts.get(FIRST_REGION)).toContain(t('world_map.story.act_short', { n: 1 }));
    });

    it("draws Act 4's road in Alakazam's hand once the act is open, and the trail while it is locked", () => {
        const act4 = CAMPAIGN_ROUTE.find(act => act.act === 4)!;
        const segment = (opened: boolean) =>
            storyLayer(
                input({ states: routeActStates(CAMPAIGN_ROUTE, beat => opened && beat !== act4.completionBeat) }),
            ).segments.find(entry => entry.act === 4)!;
        expect(segment(false)).toEqual(expect.objectContaining({ state: 'locked', hand: false }));
        expect(segment(true)).toEqual(expect.objectContaining({ state: 'current', hand: true }));
        const done = storyLayer(input({ states: routeActStates(CAMPAIGN_ROUTE, () => true) }));
        expect(done.segments.find(entry => entry.act === 4)?.hand).toBe(true);
        // Acts 1 to 3 are never the hand: none of their places is on the map's road.
        expect(done.segments.filter(entry => entry.hand).map(entry => entry.act)).toEqual([4]);
        // The act is said in words on its nodes as well as drawn.
        expect(done.nodeFacts.get(act4.stops[0].regionId)).toContain(t('world_map.story.act_short', { n: 4 }));
    });

    it('the hand and the trail differ by dash as well as color (WCAG 1.4.1)', () => {
        expect(ALAKAZAM_HAND_DASH).not.toBe(STORY_TRAIL_DASH);
    });
});
