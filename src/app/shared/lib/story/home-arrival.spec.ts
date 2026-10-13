import { describe, expect, it } from 'vitest';
import { coldStartAtHome, HOME_ARRIVAL_BEAT } from './home-arrival';
import { emptyGateSnapshot } from '../progression/gate';
import { emptyCampaignsRecord } from './story-record';
import { defineCampaign } from './campaign';
import { runStoryMoment } from './story-director';

const campaign = defineCampaign({
    id: 'arrival-test', order: 0, nameKey: 'story.campaign.act1.name',
    beats: [{ id: 'plaza-beat', home: { kind: 'hub' }, requires: { kind: 'beat', beat: 'ready' }, spawn: 'plaza' }],
});

describe('home cold start', () => {
    it('keeps saves without the home welcome in the square', () => {
        expect(coldStartAtHome(emptyGateSnapshot(), emptyCampaignsRecord(), [])).toBe(false);
    });

    it('starts at home after the welcome, until a plaza beat is actually due', () => {
        const snapshot = { ...emptyGateSnapshot(), beats: new Set([HOME_ARRIVAL_BEAT]) };
        const state = emptyCampaignsRecord();
        expect(coldStartAtHome(snapshot, state, [campaign])).toBe(true);
        snapshot.beats.add('ready');
        expect(coldStartAtHome(snapshot, state, [campaign])).toBe(false);
        expect(state).toEqual(emptyCampaignsRecord());
        // Preview did not mark or spend the beat. The real next entry gets it.
        expect(runStoryMoment({ kind: 'hub-enter' }, snapshot, state, [campaign]).due?.beat.id).toBe('plaza-beat');
        snapshot.beats.add('plaza-beat');
        expect(coldStartAtHome(snapshot, state, [campaign])).toBe(true);
    });

    it('respects push rest and dismissal limits for a plaza summons', () => {
        const pushed = defineCampaign({ ...campaign, beats: [
            { id: 'summons', home: { kind: 'station', id: 'guild' }, spawn: 'plaza' },
        ] });
        const snapshot = { ...emptyGateSnapshot(), beats: new Set([HOME_ARRIVAL_BEAT]) };
        expect(coldStartAtHome(snapshot, emptyCampaignsRecord(), [pushed])).toBe(false);
        expect(coldStartAtHome(snapshot, { rest: 1, byId: {} }, [pushed])).toBe(true);
        expect(coldStartAtHome(snapshot, {
            rest: 0, byId: { 'arrival-test': { deferred: { summons: 3 } } },
        }, [pushed])).toBe(true);
    });

    it('leaves an unflagged summon waiting for the walk east', () => {
        const pushed = defineCampaign({ ...campaign, beats: [{ id: 'summon', home: { kind: 'station', id: 'guild' } }] });
        const snapshot = { ...emptyGateSnapshot(), beats: new Set([HOME_ARRIVAL_BEAT]) };
        expect(coldStartAtHome(snapshot, emptyCampaignsRecord(), [pushed])).toBe(true);
        expect(runStoryMoment({ kind: 'hub-enter' }, snapshot, emptyCampaignsRecord(), [pushed]).due?.beat.id).toBe('summon');
    });
});
