import { clearStoryCampaigns, registerStoryCampaign, storyCampaign } from './campaign-registry';
import type { StoryCampaign } from './campaign';
import { defineCampaign } from './campaign';
import { BUILT_IN_STORY_CAMPAIGNS, installBuiltInStoryCampaigns } from './campaigns';
import { CAMPAIGN_ROUTE, storyLineRoutes } from './campaigns/campaign-route';
import {
    clearStoryLines,
    MAIN_STORY_LINE,
    MAIN_STORY_LINE_ID,
    playableStoryLines,
    registerStoryLine,
    storyLine,
    storyLines,
    unregisterStoryLine,
} from './story-lines';
import en from '../../../../../public/i18n/en.json';

/**
 * Story lines (#6365's contract): both registries are module singletons
 * shared across spec files in this builder (app CLAUDE.md), so every test
 * puts back exactly the built-in lines and campaigns.
 */
afterEach(() => {
    clearStoryLines();
    clearStoryCampaigns();
    installBuiltInStoryCampaigns();
});

const FIXTURE_LINE = { id: 'fixture-line', nameKey: 'story.line.fixture.name', order: 5 };

function fixtureAct(act: number, overrides: Partial<StoryCampaign> = {}): StoryCampaign {
    return defineCampaign({
        id: `fixture-act${act}`,
        order: 100 + act,
        nameKey: `story.campaign.fixture-act${act}.name`,
        line: { id: FIXTURE_LINE.id, act },
        movements: [
            {
                id: `fixture-act${act}.m1`,
                title: 'Fixture',
                opens: { kind: 'beat', beat: 'act1.complete' },
                done: { kind: 'beat', beat: `fixture-act${act}.done` },
                requiredDungeons: [act === 1 ? 'tiny-woods' : 'thunderwave-cave'],
                optionalDungeons: [],
                beats: [`fixture-act${act}.beat`],
            },
        ],
        beats: [{ id: `fixture-act${act}.beat`, home: { kind: 'hub' } }],
        ...overrides,
    });
}

function readKey(key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
}

describe('story lines', () => {
    it('ships the main line, named "Main Story", and it is playable without preview', () => {
        expect(storyLines()).toEqual([MAIN_STORY_LINE]);
        expect(MAIN_STORY_LINE.nameKey).toBe('story.line.main.name');
        expect(readKey(MAIN_STORY_LINE.nameKey)).toBe('Main Story');
        expect(playableStoryLines({ preview: false }).map(line => line.id)).toEqual([MAIN_STORY_LINE_ID]);
    });

    it('tags Acts 1 to 4 as the main line, and nothing else (no epilogue, no square)', () => {
        const tagged = BUILT_IN_STORY_CAMPAIGNS.filter(campaign => campaign.line).map(campaign => [campaign.id, campaign.line]);
        expect(tagged).toEqual([
            ['act1', { id: 'main', act: 1 }],
            ['act2', { id: 'main', act: 2 }],
            ['act3', { id: 'main', act: 3 }],
            ['act4', { id: 'main', act: 4 }],
        ]);
    });

    it("the main line's acts ARE CAMPAIGN_ROUTE, the same objects", () => {
        const routes = storyLineRoutes({ preview: false });
        expect(routes.map(route => route.line.id)).toEqual([MAIN_STORY_LINE_ID]);
        expect(routes[0].acts).toBe(CAMPAIGN_ROUTE);
        expect(CAMPAIGN_ROUTE).toHaveLength(4);
        for (const act of CAMPAIGN_ROUTE) {
            expect(act.lineId).toBe(MAIN_STORY_LINE_ID);
            expect(storyCampaign(act.campaignId)?.line).toEqual({ id: act.lineId, act: act.act });
        }
    });

    it('a fixture line with two campaigns registers, lists in order, routes its acts in act order, and clears', () => {
        registerStoryLine(FIXTURE_LINE);
        // Act 2 first: the route sorts by act, not by registration.
        registerStoryCampaign(fixtureAct(2));
        registerStoryCampaign(fixtureAct(1));

        expect(storyLines().map(line => line.id)).toEqual([MAIN_STORY_LINE_ID, FIXTURE_LINE.id]);
        expect(storyLine(FIXTURE_LINE.id)).toBe(FIXTURE_LINE);
        expect(playableStoryLines({ preview: false }).map(line => line.id)).toEqual([MAIN_STORY_LINE_ID, FIXTURE_LINE.id]);

        const fixture = storyLineRoutes({ preview: false }).find(route => route.line.id === FIXTURE_LINE.id);
        expect(fixture?.acts.map(act => [act.lineId, act.act, act.campaignId])).toEqual([
            [FIXTURE_LINE.id, 1, 'fixture-act1'],
            [FIXTURE_LINE.id, 2, 'fixture-act2'],
        ]);
        expect(fixture?.acts[0].dungeonIds).toEqual(['tiny-woods']);
        expect(fixture?.acts[1].requiredGroups).toEqual([['thunderwave-cave']]);

        clearStoryLines();
        expect(storyLines()).toEqual([]);
    });

    it('re-registering replaces by id; unregistering removes', () => {
        registerStoryLine(FIXTURE_LINE);
        registerStoryLine({ ...FIXTURE_LINE, order: -1 });
        expect(storyLines().map(line => line.id)).toEqual([FIXTURE_LINE.id, MAIN_STORY_LINE_ID]);
        unregisterStoryLine(FIXTURE_LINE.id);
        expect(storyLines()).toEqual([MAIN_STORY_LINE]);
    });

    it('a line with no campaign, or none registered, is not playable', () => {
        registerStoryLine(FIXTURE_LINE);
        expect(playableStoryLines({ preview: true }).map(line => line.id)).toEqual([MAIN_STORY_LINE_ID]);
    });

    it("an unreleased campaign's line is hidden without preview and shown with it", () => {
        registerStoryLine(FIXTURE_LINE);
        registerStoryCampaign(fixtureAct(1, { released: false }));
        expect(playableStoryLines({ preview: false }).map(line => line.id)).toEqual([MAIN_STORY_LINE_ID]);
        expect(storyLineRoutes({ preview: false }).map(route => route.line.id)).toEqual([MAIN_STORY_LINE_ID]);
        expect(playableStoryLines({ preview: true }).map(line => line.id)).toEqual([MAIN_STORY_LINE_ID, FIXTURE_LINE.id]);
        const preview = storyLineRoutes({ preview: true }).find(route => route.line.id === FIXTURE_LINE.id);
        expect(preview?.acts.map(act => act.released)).toEqual([false]);
    });

    it('two campaigns claiming the same (line, act) throw, naming both', () => {
        registerStoryCampaign(fixtureAct(1));
        const rival = fixtureAct(1, { id: 'fixture-rival', beats: [{ id: 'fixture-rival.beat', home: { kind: 'hub' } }] });
        expect(() => registerStoryCampaign(rival)).toThrow(/act 1 of story line 'fixture-line'.*'fixture-act1'.*'fixture-rival'/);
        expect(() => registerStoryCampaign(fixtureAct(1, { id: 'fixture-main', line: { id: 'main', act: 2 }, beats: [] }))).toThrow(
            /'act2'.*'fixture-main'/,
        );
        // Re-registering the same campaign (a content patch) is not a clash.
        expect(() => registerStoryCampaign(fixtureAct(1))).not.toThrow();
    });
});
