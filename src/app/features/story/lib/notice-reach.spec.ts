import { generateDailyBoard, type Mission } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import { ACT1_LEADS } from '../config/act1-leads.config';
import { STORY_QUESTS } from '../config/story-quests';
import { ACT2_CAMPAIGN } from './campaigns/act2.campaign';
import { CAMPAIGN_ROUTE, routeActOf } from './campaigns/campaign-route';
import { noticesInReach } from './notice-reach';
import { evaluateUnlocks } from './progression/unlock';

/** One notice per dungeon, so a test reads the rule for every place at once. */
const EVERYWHERE = DUNGEON_REGISTRY.map(({ id }) => ({ id: `daily-spec-${id}`, dungeonId: id }) as Mission);
const EVERY_ID = DUNGEON_REGISTRY.map(({ id }) => id);

/** The dungeons named to a team, its doors opened by the real web from the same save. */
function named(clearedIds: string[], { rankTier = 1, beats = [] as string[] } = {}): string[] {
    const { dungeons } = evaluateUnlocks({
        ...emptyGateSnapshot(),
        rankTier,
        beats: new Set(beats),
        clearedCounts: Object.fromEntries(clearedIds.map(id => [id, 1])),
    });
    return noticesInReach(EVERYWHERE, { beats: new Set(beats), clearedIds, unlockedIds: [...dungeons] }).map(m => m.dungeonId);
}

/** The same with every door open, so only the story can hold a notice back. */
const namedAllOpen = (clearedIds: string[], beats: string[]): string[] =>
    noticesInReach(EVERYWHERE, { beats: new Set(beats), clearedIds, unlockedIds: EVERY_ID }).map(m => m.dungeonId);

const BIRDS = ['tiny-woods', 'frosty-forest', 'mt-thunder', 'mt-blaze'];

describe('the daily notices a team is shown (owner 2026-12-23)', () => {
    it('names Tiny Woods and Frosty Forest to a new team, though five doors opened', () => {
        expect(named(['tiny-woods'])).toEqual(['tiny-woods', 'frosty-forest']);
    });

    it('follows the guild one place at a time up to Mt. Blaze', () => {
        expect(named(['tiny-woods', 'frosty-forest'])).toEqual(BIRDS.slice(0, 3));
        expect(named(['tiny-woods', 'frosty-forest', 'mt-thunder'])).toEqual(BIRDS);
    });

    it('past Mt. Thunder and Mt. Blaze it names Western Cave and the first beast, and none beyond', () => {
        const act1 = named(BIRDS).filter(id => routeActOf(id)?.act === 1);
        expect(act1).toEqual([...BIRDS, 'western-cave', 'lightning-field']);
    });

    it('a rank opens doors, never the story behind them', () => {
        const veteran = named(['tiny-woods'], { rankTier: 8 });
        expect(veteran.filter(id => routeActOf(id))).toEqual(['tiny-woods', 'frosty-forest']);
        // A place no act holds is named once its door is open.
        expect(veteran.length).toBeGreaterThan(2);
        expect(named(['tiny-woods']).some(id => !routeActOf(id))).toBe(false);
    });

    it('a cleared dungeon is always named: its boss has been met', () => {
        expect(named(['tiny-woods', 'western-cave'])).toContain('western-cave');
    });

    it('after Lugia the beasts a team skipped are named too', () => {
        const act1 = CAMPAIGN_ROUTE[0].dungeonIds;
        const shown = namedAllOpen(['tiny-woods', 'surrounded-sea'], []);
        expect(act1.filter(id => !shown.includes(id))).toEqual([]);
    });

    it("a later act's places wait for their movement, and for the boss's own scene inside it", () => {
        expect(namedAllOpen([], [])).not.toContain('mt-faraway');
        const act2 = namedAllOpen([], ['act1.complete']);
        expect(act2).toEqual(expect.arrayContaining(['mt-faraway', 'pitfall-valley']));
        expect(act2).not.toContain('stormy-sea');
        const shore = namedAllOpen([], ['act1.complete', 'act2.ho-oh']);
        expect(shore).toContain('stormy-sea');
        expect(shore).not.toContain('sky-tower');
        expect(namedAllOpen([], ['act1.complete', 'act2.ho-oh', 'act2.clash'])).toContain('sky-tower');
        // Jirachi's cave is in a movement open from the start; the last day is not.
        expect(act2).not.toContain('wish-cave');
        expect(namedAllOpen([], ['act1.complete', 'act2.complete'])).toEqual(
            expect.arrayContaining([...CAMPAIGN_ROUTE[1].dungeonIds]),
        );
    });

    it('every later act declares a movement for each of its dungeons, so none slips past the rule', () => {
        for (const act of CAMPAIGN_ROUTE.slice(1)) {
            const early = namedAllOpen([], []);
            expect(act.dungeonIds.filter(id => early.includes(id)), act.campaignId).toEqual([]);
        }
        expect(ACT2_CAMPAIGN.movements?.length).toBeGreaterThan(0);
    });

    it('leaves the seeded board exactly as it is for a team past every step', () => {
        const beats = CAMPAIGN_ROUTE.map(act => act.completionBeat);
        for (const day of ['2026-12-24', '2026-12-28', '2027-02-01']) {
            const board = generateDailyBoard(day);
            expect(noticesInReach(board, { beats: new Set(beats), clearedIds: [], unlockedIds: EVERY_ID })).toEqual(board);
        }
    });

    it('only leaves rows out: what is shown is the seed\'s own notice, in its order', () => {
        const board = generateDailyBoard('2026-12-28');
        const shown = noticesInReach(board, { beats: new Set(), clearedIds: BIRDS, unlockedIds: EVERY_ID });
        expect(shown.length).toBeLessThan(board.length);
        expect(shown).toEqual(board.filter(mission => shown.includes(mission)));
    });

    it("the side quests held back wait on the same clear as their dungeon's notices", () => {
        for (const [id, dungeonId] of [
            ['poochyena-outlaw', 'mt-thunder'],
            ['torchic-blaze-walk', 'mt-blaze'],
            ['beasts-thunder-relic', 'lightning-field'],
        ]) {
            const quest = STORY_QUESTS.find(entry => entry.id === id)!;
            expect(quest.mission.dungeonId, id).toBe(dungeonId);
            expect(quest.requires.dungeonCleared, id).toBe(ACT1_LEADS.find(lead => lead.dungeonId === dungeonId)!.follows);
        }
    });
});
