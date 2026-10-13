import { emptyGateSnapshot } from '../progression/gate';
import { defineCampaign } from './campaign';
import { emptyCampaignsRecord } from './story-record';
import { plazaSpawnOwed } from './home-arrival';
import { runStoryMoment } from './story-director';

const campaign = defineCampaign({
    id: 'arrival-test', order: 0, nameKey: 'story.campaign.act1.name',
    beats: [
        { id: 'plaza', home: { kind: 'hub' }, spawn: 'plaza',
            requires: { kind: 'cleared', dungeonId: 'tiny-woods' } },
        { id: 'summons', home: { kind: 'station', id: 'guild' }, patience: 1 },
    ],
});

describe('cold-start plaza preview', () => {
    it('waits for a plaza gate and stops requesting the plaza after the beat plays', () => {
        const snapshot = emptyGateSnapshot();
        const state = emptyCampaignsRecord();
        expect(plazaSpawnOwed(snapshot, state, [campaign])).toBe(false);
        snapshot.clearedCounts = { 'tiny-woods': 1 };
        expect(plazaSpawnOwed(snapshot, state, [campaign])).toBe(true);
        snapshot.beats = new Set(['plaza']);
        expect(plazaSpawnOwed(snapshot, state, [campaign])).toBe(false);
    });

    it('leaves summons patience untouched until the player walks east into the hub', () => {
        const snapshot = emptyGateSnapshot();
        const state = emptyCampaignsRecord();
        const before = structuredClone(state);
        expect(plazaSpawnOwed(snapshot, state, [campaign])).toBe(false);
        expect(state).toEqual(before);
        const firstEntry = runStoryMoment({ kind: 'hub-enter' }, snapshot, state, [campaign]);
        expect(firstEntry.due).toBeNull();
        const nextEntry = runStoryMoment({ kind: 'hub-enter' }, snapshot, firstEntry.state, [campaign]);
        expect(nextEntry.due?.beat.id).toBe('summons');
    });

    it('respects push rest and dismissal limits for a plaza summons', () => {
        const pushed = defineCampaign({ ...campaign, beats: [
            { id: 'summons', home: { kind: 'station', id: 'guild' }, spawn: 'plaza' },
        ] });
        expect(plazaSpawnOwed(emptyGateSnapshot(), emptyCampaignsRecord(), [pushed])).toBe(true);
        expect(plazaSpawnOwed(emptyGateSnapshot(), { rest: 1, byId: {} }, [pushed])).toBe(false);
        expect(plazaSpawnOwed(emptyGateSnapshot(), {
            rest: 0, byId: { 'arrival-test': { deferred: { summons: 3 } } },
        }, [pushed])).toBe(false);
    });
});
