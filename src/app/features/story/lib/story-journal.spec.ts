/**
 * The Story page's "what next" and "what opens it" lines (Discord pass dec7,
 * owner 2026-12-06): players with every Act 2 dungeon cleared saw no Act 3
 * and thought the story was broken.
 *
 * The cause, pinned first: Act 3 opens on `act2.complete`, which needs every
 * required Act 2 SCENE, Jirachi's Week and the Toll included. A dungeon
 * cleared before its scene was due (Wish Cave before Sky Tower; Foggy Forest
 * before the week ended) plays no scene, and the scene still waits on that
 * dungeon's deepest floor. Nothing is broken; nothing said so either.
 */
import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { StorySnapshot } from './campaign';
import { isCampaignActive, isCampaignComplete } from './campaign';
import { ACT1_CAMPAIGN } from './campaigns/act1.campaign';
import { ACT2_CAMPAIGN, ACT2_MOVEMENTS } from './campaigns/act2.campaign';
import { ACT3_BEATS, ACT3_CAMPAIGN } from './campaigns/act3.campaign';
import { ACT4_BEATS, ACT4_CAMPAIGN } from './campaigns/act4.campaign';
import { ACT3_EPILOGUE_CAMPAIGN, CHARIZARD_LETTER_BEAT } from './campaigns/act3-epilogue.campaign';
import { jirachiDayBeat } from './jirachi-week';
import { nextStep, storyJournalRows } from './story-journal';

const CAMPAIGNS = [ACT1_CAMPAIGN, ACT2_CAMPAIGN, ACT3_CAMPAIGN];

/** Every Act 2 dungeon a movement needs or reads, cleared once. */
const EVERY_ACT2_DUNGEON = ACT2_MOVEMENTS.flatMap(movement => [...movement.requiredDungeons, ...movement.optionalDungeons]);

function snapshot(beats: readonly string[], cleared: readonly string[] = [], clock?: StorySnapshot['clock']): StorySnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: new Set(['act1.complete', ...beats]),
        clearedCounts: Object.fromEntries(cleared.map(id => [id, 1])),
        ...(clock ? { clock } : {}),
    };
}

/** Act 2's beats up to and including Sky Tower, without the week's later days. */
const ACT2_TO_SKY_TOWER = [
    'act2.team-alakazam',
    jirachiDayBeat(1),
    'act2.ho-oh',
    'act2.latias',
    'act2.rascal-heist',
    'act2.latios',
    'act2.kyogre',
    'act2.groudon',
    'act2.clash',
    'act2.rayquaza',
];
const WEEK = (through: number) => Array.from({ length: through }, (_, i) => jirachiDayBeat(i + 1));

function rows(snap: StorySnapshot) {
    const out = storyJournalRows(CAMPAIGNS, snap, { preview: false });
    return { act2: out.find(row => row.id === 'act2')!, act3: out.find(row => row.id === 'act3')! };
}

describe('Story page: what opens Act 3, and what Act 2 waits for', () => {
    it('cause: every Act 2 dungeon cleared is not Act 2 complete, so Act 3 stays shut', () => {
        // Sky Tower climbed, all twelve places cleared, the week at day 3.
        const snap = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(3)], EVERY_ACT2_DUNGEON);
        expect(isCampaignComplete(ACT2_CAMPAIGN, snap)).toBe(false);
        expect(isCampaignActive(ACT3_CAMPAIGN, snap)).toBe(false);

        const { act2, act3 } = rows(snap);
        expect(act2.status).toBe('in-progress');
        expect(act3.status).toBe('locked');
        // The "what unlocks Act 3" line names the act it waits on.
        expect(act3.unlock).toEqual({ key: 'story.square.log.story.unlock.after', campaignNameKey: ACT2_CAMPAIGN.nameKey });
        expect(act3.next).toBeUndefined();
    });

    it('the Lantern Festival waiting for its evening says so, and where', () => {
        const day3 = jirachiDayBeat(3);
        const today = '2026-12-06';
        const held = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(3)], EVERY_ACT2_DUNGEON, {
            today,
            source: 'server',
            playedOn: { [day3]: today },
        });
        expect(rows(held).act2.next).toEqual({
            key: 'story.square.log.story.next.festival-tomorrow',
            opensAt: new Date('2026-12-07T07:00:00Z'),
        });

        // The next game day it is due, at the Landing pond.
        const due = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(3)], EVERY_ACT2_DUNGEON, {
            today: '2026-12-07',
            source: 'server',
            playedOn: { [day3]: today },
        });
        expect(rows(due).act2.next).toEqual({ key: 'story.square.log.story.next.festival' });
    });

    it('another Jirachi day held by its clock says a full clear brings it sooner', () => {
        const day4 = jirachiDayBeat(4);
        const snap = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(4)], [], {
            today: '2026-12-06',
            source: 'local',
            playedOn: { [day4]: '2026-12-06' },
        });
        expect(rows(snap).act2.next).toEqual({
            key: 'story.square.log.story.next.jirachi-tomorrow',
            params: { day: 5 },
            opensAt: new Date('2026-12-07T07:00:00Z'),
        });
    });

    it('out of order: Wish Cave cleared before Sky Tower, day 7 still waits on its deepest floor', () => {
        // In-game report 2026-12-06: every later dungeon done first, then Sky Tower.
        const snap = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(6)], EVERY_ACT2_DUNGEON);
        expect(rows(snap).act2.next).toEqual({ key: 'story.square.log.story.next.boss-again', dungeonId: 'wish-cave' });

        // Never cleared: the same floor, without "go back".
        const fresh = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(6)]);
        expect(rows(fresh).act2.next).toEqual({ key: 'story.square.log.story.next.boss', dungeonId: 'wish-cave' });
    });

    it('out of order: the Toll\'s dungeons cleared before it opened are named to go back to', () => {
        const snap = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(7)], EVERY_ACT2_DUNGEON);
        expect(rows(snap).act2.next).toEqual({ key: 'story.square.log.story.next.boss-again', dungeonId: 'foggy-forest' });

        // Azelf waits for the other two, then the well is in the square.
        const azelf = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(7), 'act2.uxie', 'act2.mesprit'], EVERY_ACT2_DUNGEON);
        expect(rows(azelf).act2.next).toEqual({ key: 'story.square.log.story.next.boss-again', dungeonId: 'crystal-crossing' });
        const well = snapshot([...ACT2_TO_SKY_TOWER, ...WEEK(7), 'act2.uxie', 'act2.mesprit', 'act2.azelf'], EVERY_ACT2_DUNGEON);
        expect(rows(well).act2.next).toEqual({ key: 'story.square.log.story.next.square' });
    });

    it('a scene due in the square comes before a dungeon (it is the one that pushes)', () => {
        // Day 1 not yet played, Mt. Faraway open too: the square first.
        const snap = snapshot(['act2.team-alakazam']);
        expect(nextStep(ACT2_CAMPAIGN, snap)).toEqual({ key: 'story.square.log.story.next.square' });
    });

    it('every Act 2 scene played: Act 2 complete with no next line, Act 3 open with one', () => {
        const all = ACT2_CAMPAIGN.beats.map(beat => beat.id);
        const { act2, act3 } = rows(snapshot([...all, 'act2.complete']));
        expect(act2.status).toBe('complete');
        expect(act2.next).toBeUndefined();
        expect(act3.status).toBe('in-progress');
        expect(act3.unlock).toBeUndefined();
        // The square's skipping day (optional) is what the briefing waits on.
        expect(act3.next).toEqual({ key: 'story.square.log.story.next.square' });
    });

    it("names the board for a scene pinned there: §10.1's letter, then the charter (doc 70 item 15)", () => {
        expect(nextStep(ACT3_EPILOGUE_CAMPAIGN, snapshot(['act3.complete']))).toEqual({ key: 'story.square.log.story.next.board' });
        expect(nextStep(ACT3_EPILOGUE_CAMPAIGN, snapshot(['act3.complete', CHARIZARD_LETTER_BEAT])))
            .toEqual({ key: 'story.square.log.story.next.board' });
    });

    it('Act 2 itself, before Act 1 is done, names Act 1', () => {
        const snap: StorySnapshot = { ...emptyGateSnapshot() };
        const act2 = storyJournalRows(CAMPAIGNS, snap, { preview: false }).find(row => row.id === 'act2')!;
        expect(act2.status).toBe('locked');
        expect(act2.unlock).toEqual({ key: 'story.square.log.story.unlock.after', campaignNameKey: ACT1_CAMPAIGN.nameKey });
    });
});

/**
 * The real-time waits of Acts 3 and 4 (doc 68 §3.7), kept by the owner on
 * 2026-12-19 (#5072) on the condition that the Team Log says when the next
 * scene opens. Each act's beats up to the wait are taken as played, the
 * anchor on today's evening (Act 3) or game day (Act 4).
 */
describe('Story page: the real-time waits of Acts 3 and 4 say when the story picks up', () => {
    function playedBefore(campaign: typeof ACT3_CAMPAIGN, beatId: string): string[] {
        const ids = campaign.beats.map(beat => beat.id);
        return ids.slice(0, ids.indexOf(beatId));
    }

    it('the Long Walk held by its dusk: "at dusk", then the square once the dusk has come', () => {
        const before = ['act2.complete', ...playedBefore(ACT3_CAMPAIGN, ACT3_BEATS.longWalk)];
        const held = snapshot(before, [], {
            today: '2026-12-19',
            dusk: '2026-12-18',
            source: 'server',
            playedOn: { [ACT3_BEATS.offer]: '2026-12-18' },
        });
        expect(nextStep(ACT3_CAMPAIGN, held)).toEqual({
            key: 'story.square.log.story.next.dusk',
            opensAt: new Date('2026-12-20T00:00:00Z'),
        });

        const due = snapshot(before, [], {
            today: '2026-12-19',
            dusk: '2026-12-19',
            source: 'server',
            playedOn: { [ACT3_BEATS.offer]: '2026-12-18' },
        });
        expect(nextStep(ACT3_CAMPAIGN, due)).toEqual({ key: 'story.square.log.story.next.square' });
    });

    it('the walk to the Chasm held to the game day after the festival: "the next game day", then the square', () => {
        // The walk is trimmable (not required), but the Chasm's scenes all wait on it.
        const before = ['act2.complete', 'act3.complete', ...playedBefore(ACT4_CAMPAIGN, ACT4_BEATS.walk)];
        const held = snapshot(before, [], {
            today: '2026-12-19',
            source: 'server',
            playedOn: { [ACT4_BEATS.festival]: '2026-12-19' },
        });
        expect(nextStep(ACT4_CAMPAIGN, held)).toEqual({
            key: 'story.square.log.story.next.tomorrow',
            opensAt: new Date('2026-12-20T07:00:00Z'),
        });

        const due = snapshot(before, [], {
            today: '2026-12-20',
            source: 'server',
            playedOn: { [ACT4_BEATS.festival]: '2026-12-19' },
        });
        expect(nextStep(ACT4_CAMPAIGN, due)).toEqual({ key: 'story.square.log.story.next.square' });
    });
});
