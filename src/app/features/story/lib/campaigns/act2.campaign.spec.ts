import { ACT2_CAMPAIGN, ACT2_GATE, ACT2_MOVEMENTS } from './act2.campaign';
import { BUILT_IN_STORY_CAMPAIGNS } from './index';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { STORY_RUNS } from '../../config/story-runs.config';
import { evaluateGate, emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import {
    isBeatBuilt,
    isCampaignActive,
    isCampaignComplete,
    keyScenes,
    playableBeats,
    requiredBeats,
} from '../campaign';
import type { StorySnapshot } from '../campaign';
import { JIRACHI_DAY_BEATS, jirachiDayBeat } from '../jirachi-week';

function snapshotWith(beats: readonly string[], witnessed: readonly string[] = []): StorySnapshot {
    return { ...emptyGateSnapshot(), beats: new Set(beats), witnessed: new Set(witnessed) };
}

const movement = (id: string) => {
    const found = ACT2_MOVEMENTS.find(m => m.id === id);
    if (!found) throw new Error(`no movement ${id}`);
    return found;
};

describe('Act 2: The Toll on the registry (doc 68 §2.0)', () => {
    it('is a built-in campaign gated on Act 1 being complete', () => {
        expect(BUILT_IN_STORY_CAMPAIGNS).toContain(ACT2_CAMPAIGN);
        expect(ACT2_CAMPAIGN.gate).toEqual(ACT2_GATE);
        expect(isCampaignActive(ACT2_CAMPAIGN, snapshotWith(['act1.lugia']))).toBe(false);
        expect(isCampaignActive(ACT2_CAMPAIGN, snapshotWith(['act1.complete']))).toBe(true);
    });

    it('declares the six movements in order', () => {
        expect(ACT2_MOVEMENTS.map(m => m.id)).toEqual(['act2.m0', 'act2.m1', 'act2.m2', 'act2.m3', 'act2.m4', 'act2.m5']);
        const beatIds = new Set(ACT2_CAMPAIGN.beats.map(b => b.id));
        for (const m of ACT2_MOVEMENTS) for (const id of m.beats) expect(beatIds.has(id)).toBe(true);
    });

    it('opens Movement 3 when Movement 1 OR 2 is done, and Movement 5 when 2, 3 and 4 are', () => {
        const m3 = movement('act2.m3').opens;
        expect(evaluateGate(m3, snapshotWith(['act1.complete']))).toBe(false);
        expect(evaluateGate(m3, snapshotWith(['act2.ho-oh']))).toBe(true);
        expect(evaluateGate(m3, snapshotWith(['act2.latias']))).toBe(false);
        expect(evaluateGate(m3, snapshotWith(['act2.latias', 'act2.latios']))).toBe(true);

        const m5 = movement('act2.m5').opens;
        const m2 = ['act2.latias', 'act2.latios'];
        const m3Done = ['act2.kyogre', 'act2.groudon', 'act2.rayquaza'];
        const m4Done = [jirachiDayBeat(7)];
        expect(evaluateGate(m5, snapshotWith([...m2, ...m3Done]))).toBe(false);
        expect(evaluateGate(m5, snapshotWith([...m2, ...m4Done]))).toBe(false);
        expect(evaluateGate(m5, snapshotWith([...m3Done, ...m4Done]))).toBe(false);
        expect(evaluateGate(m5, snapshotWith([...m2, ...m3Done, ...m4Done]))).toBe(true);
    });

    it('names only dungeons the registry (or a story run) has', () => {
        const known = new Set([...DUNGEON_REGISTRY.map(d => d.id), ...Object.keys(STORY_RUNS)]);
        const named = [
            ...ACT2_MOVEMENTS.flatMap(m => [...m.requiredDungeons, ...m.optionalDungeons]),
            ...ACT2_CAMPAIGN.beats.flatMap(b => (b.home.kind === 'boss' ? [b.home.dungeonId] : [])),
        ];
        expect(named.length).toBeGreaterThan(0);
        expect(named.filter(id => !known.has(id))).toEqual([]);
    });

    it('marks the key scenes doc 68 §2.0 names', () => {
        expect(keyScenes(ACT2_CAMPAIGN).map(b => b.id).sort()).toEqual(
            [
                'act2.team-alakazam',
                'act2.ho-oh',
                'act2.rascal-heist',
                'act2.clash',
                'act2.rayquaza',
                'act2.uxie',
                'act2.mesprit',
                'act2.azelf',
                'act2.old-well',
                ...JIRACHI_DAY_BEATS,
            ].sort(),
        );
    });

    it("brings Jirachi days 2, 3, 5, 6 and 7 forward after a clear, never day 4 (owner 2026-12-06, #5705)", () => {
        const clocks = JIRACHI_DAY_BEATS.slice(1).map(id => ACT2_CAMPAIGN.beats.find(b => b.id === id)?.clock);
        // Every day keeps the game-day clock on the day before it, offline path included.
        clocks.forEach((clock, i) =>
            expect(clock, jirachiDayBeat(i + 2)).toMatchObject({
                kind: 'next-game-day',
                after: jirachiDayBeat(i + 1),
                source: 'server-game-day',
                offline: 'local-game-day',
            }),
        );
        const takesClears = clocks.map((clock, i) => [i + 2, clock?.orAfterClear === true]);
        expect(takesClears).toEqual([[2, true], [3, true], [4, false], [5, true], [6, true], [7, true]]);
        // Only the Week takes clears: no other Act 2 clock does.
        expect(ACT2_CAMPAIGN.beats.filter(b => b.clock?.orAfterClear).every(b => JIRACHI_DAY_BEATS.includes(b.id))).toBe(true);
    });

    const M0_TO_M2 = [
        'act2.sea-sound',
        'act2.team-alakazam',
        jirachiDayBeat(1),
        'act2.saltlight',
        'act2.ho-oh',
        'act2.celebi',
        'act2.cafe-visitor',
        'act2.latias',
        'act2.rascal-heist',
        'act2.rascal-chase',
        'act2.latios',
    ];

    it('builds every movement whole (released 2026-11-03, doc 68 §3.2)', () => {
        expect(ACT2_CAMPAIGN.released).not.toBe(false);
        expect(ACT2_CAMPAIGN.beats.filter(b => !isBeatBuilt(b)).map(b => b.id)).toEqual([]);
        for (const m of ['act2.m0', 'act2.m1', 'act2.m2']) {
            for (const id of movement(m).beats) expect(M0_TO_M2).toContain(id);
        }
    });

    it('hands out the act start beats, then each movement as its gate opens', () => {
        const start = snapshotWith(['act1.complete']);
        expect(playableBeats(ACT2_CAMPAIGN, start).map(b => b.id).sort()).toEqual(
            ['act2.sea-sound', 'act2.team-alakazam', jirachiDayBeat(1), 'act2.ho-oh', 'act2.celebi', 'act2.cafe-visitor', 'act2.latias', 'act2.latios'].sort(),
        );
        // Saltlight waits for the sea sound; the heist for Latias; the chase for the heist.
        const after = snapshotWith(['act1.complete', 'act2.sea-sound', 'act2.latias']);
        expect(playableBeats(ACT2_CAMPAIGN, after).map(b => b.id)).toEqual(expect.arrayContaining(['act2.saltlight', 'act2.rascal-heist']));
        expect(playableBeats(ACT2_CAMPAIGN, after).map(b => b.id)).not.toContain('act2.rascal-chase');

        // Days 1–3 played: day 4, the lantern festival, is playable.
        const day3 = snapshotWith(['act1.complete', ...[1, 2, 3].map(jirachiDayBeat)]);
        expect(playableBeats(ACT2_CAMPAIGN, day3).map(b => b.id)).toContain(jirachiDayBeat(4));
        // Movement 3 opens once Movement 1 is done, never before.
        expect(playableBeats(ACT2_CAMPAIGN, start).map(b => b.id)).not.toContain('act2.kyogre');
        const m1 = snapshotWith(['act1.complete', 'act2.ho-oh']);
        expect(playableBeats(ACT2_CAMPAIGN, m1).map(b => b.id)).toEqual(
            expect.arrayContaining(['act2.two-weathers', 'act2.kyogre', 'act2.groudon']),
        );
    });

    it('is complete only when every required beat is done and every key scene witnessed', () => {
        const keys = new Set(keyScenes(ACT2_CAMPAIGN).map(b => b.id));
        const nonKeyRequired = requiredBeats(ACT2_CAMPAIGN).filter(b => !keys.has(b.id)).map(b => b.id);
        const allKeys = [...keys];

        // Key scenes witnessed (a guest saw them in someone else's party), the rest played.
        expect(isCampaignComplete(ACT2_CAMPAIGN, snapshotWith(nonKeyRequired, allKeys))).toBe(true);
        // One key scene neither played nor witnessed: not complete.
        expect(isCampaignComplete(ACT2_CAMPAIGN, snapshotWith(nonKeyRequired, allKeys.slice(1)))).toBe(false);
        // A non-key beat cannot be "witnessed" into done.
        expect(isCampaignComplete(ACT2_CAMPAIGN, snapshotWith(nonKeyRequired.slice(1), [...allKeys, nonKeyRequired[0]]))).toBe(false);
    });
});
