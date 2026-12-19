import { emptyGateSnapshot, type Gate } from '../../../shared/lib/progression-gate/gate';
import { defineCampaign, type StoryBeatDef, type StorySnapshot } from './campaign';
import { ACT3_CAMPAIGN } from './campaigns/act3.campaign';
import { storyDungeons } from './story-dungeons';

const ROAD_NORTH = 'act3.the-road-north';

/** Act 2 done and every Act 3 beat before The Road North played, plus `extra`. */
function act3At(...extra: string[]): StorySnapshot {
    const roadNorth = ACT3_CAMPAIGN.beats.findIndex(beat => beat.id === ROAD_NORTH);
    const before = ACT3_CAMPAIGN.beats.slice(0, roadNorth).map(beat => beat.id);
    return { ...emptyGateSnapshot(), beats: new Set(['act2.complete', ...before, ...extra]) };
}

describe('storyDungeons over Act 3 (player report 2026-12-19, Far Amp Plains)', () => {
    it('with The Road North played and no dragon yet, both dragon doors light', () => {
        const lit = storyDungeons([ACT3_CAMPAIGN], act3At(ROAD_NORTH));
        expect(lit.has('wyvern-hill')).toBe(true);
        expect(lit.has('far-amp-plains')).toBe(true);
    });

    it('once Reshiram played, Far Amp Plains is dark: Zekrom is shut out for good', () => {
        const lit = storyDungeons([ACT3_CAMPAIGN], act3At(ROAD_NORTH, 'act3.reshiram'));
        expect(lit.has('far-amp-plains')).toBe(false);
        expect(lit.has('wyvern-hill')).toBe(false);
    });

    it('once Zekrom played, Wyvern Hill is dark (the mirror)', () => {
        const lit = storyDungeons([ACT3_CAMPAIGN], act3At(ROAD_NORTH, 'act3.zekrom'));
        expect(lit.has('wyvern-hill')).toBe(false);
        expect(lit.has('far-amp-plains')).toBe(false);
    });

    it('before The Road North (a square scene), neither door promises story', () => {
        const lit = storyDungeons([ACT3_CAMPAIGN], act3At());
        expect(lit.has('wyvern-hill')).toBe(false);
        expect(lit.has('far-amp-plains')).toBe(false);
    });

    it('Vast Ice Mountain waits on Charizard Goes, a square scene, so it stays dark after a dragon', () => {
        expect(storyDungeons([ACT3_CAMPAIGN], act3At(ROAD_NORTH, 'act3.reshiram')).has('vast-ice-mountain')).toBe(false);
        expect(
            storyDungeons([ACT3_CAMPAIGN], act3At(ROAD_NORTH, 'act3.reshiram', 'act3.charizard-goes')).has('vast-ice-mountain'),
        ).toBe(true);
    });

    it('an act not open yet lights nothing', () => {
        expect(storyDungeons([ACT3_CAMPAIGN], { ...emptyGateSnapshot(), beats: new Set() }).size).toBe(0);
    });
});

describe('storyDungeons rules', () => {
    const cleared = (dungeonId: string): Gate => ({ kind: 'cleared', dungeonId });
    const played = (id: string): Gate => ({ kind: 'beat', beat: id });

    function campaign(...beats: StoryBeatDef[]) {
        return defineCampaign({ id: 'spec', order: 0, nameKey: 'spec', beats });
    }
    const snap = (beats: string[], clearedIds: string[] = [], clock?: StorySnapshot['clock']): StorySnapshot => ({
        ...emptyGateSnapshot(),
        beats: new Set(beats),
        clearedCounts: Object.fromEntries(clearedIds.map(id => [id, 1])),
        ...(clock ? { clock } : {}),
    });

    it('a beat whose gate only waits on clearing its own dungeon lights it; one waiting on another dungeon does not', () => {
        const own = campaign({ id: 'a', home: { kind: 'boss', dungeonId: 'tiny-woods' }, requires: cleared('tiny-woods') });
        const other = campaign({ id: 'b', home: { kind: 'boss', dungeonId: 'tiny-woods' }, requires: cleared('mt-steel') });
        expect(storyDungeons([own], snap([])).has('tiny-woods')).toBe(true);
        expect(storyDungeons([other], snap([])).has('tiny-woods')).toBe(false);
        expect(storyDungeons([other], snap([], ['mt-steel'])).has('tiny-woods')).toBe(true);
    });

    it('floor homes count; square homes and played, planned or excluded beats do not', () => {
        const c = campaign(
            { id: 'floor', home: { kind: 'floor', dungeonId: 'tiny-woods', floor: 3 } },
            { id: 'hub', home: { kind: 'hub' } },
            { id: 'done', home: { kind: 'boss', dungeonId: 'mt-steel' } },
            { id: 'planned', home: { kind: 'boss', dungeonId: 'silent-chasm' }, status: 'planned' },
            { id: 'rival', home: { kind: 'boss', dungeonId: 'thunderwave-cave' }, excludes: ['done'] },
        );
        expect([...storyDungeons([c], snap(['done']))]).toEqual(['tiny-woods']);
    });

    it('a beat on a day clock lights only once the day has come, or when a full clear would bring it', () => {
        const plain = campaign({
            id: 'next',
            home: { kind: 'boss', dungeonId: 'tiny-woods' },
            requires: played('anchor'),
            clock: { kind: 'next-game-day', after: 'anchor', source: 'local-game-day' },
        });
        const orClear = campaign({
            id: 'next',
            home: { kind: 'boss', dungeonId: 'tiny-woods' },
            requires: played('anchor'),
            clock: { kind: 'next-game-day', after: 'anchor', source: 'local-game-day', orAfterClear: true },
        });
        const sameDay = { today: '2026-12-19', source: 'local' as const, playedOn: { anchor: '2026-12-19' } };
        const nextDay = { ...sameDay, today: '2026-12-20' };
        expect(storyDungeons([plain], snap(['anchor'], [], sameDay)).size).toBe(0);
        expect(storyDungeons([plain], snap(['anchor'], [], nextDay)).has('tiny-woods')).toBe(true);
        expect(storyDungeons([orClear], snap(['anchor'], [], sameDay)).has('tiny-woods')).toBe(true);
    });
});
