import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import { defineCampaign } from './campaign';
import {
    STORY_RECORD_VERSION,
    beatDeferrals,
    beatWaiting,
    campaignState,
    campaignsRecordOf,
    emptyCampaignsRecord,
    migrateStoryRecord,
    stampCampaignMilestones,
    storyRecordVersion,
} from './story-record';
import { ACT1_CAMPAIGN } from './campaigns';

function snapshot(beats: string[]): GateSnapshot {
    return { ...emptyGateSnapshot(), beats: new Set(beats) };
}

/** A save written before campaigns existed — the v1 shape (doc 35 §8). */
const V1_MID_ACT1 = {
    beats: {
        'spine.act1.awakening': true,
        'spine.act1.bidoof': true,
        'spine.act1.alakazam-sighting': true,
    },
    choices: { 'spine.awakening-anthony': 'yes' },
    witnessed: {},
};

describe('story record migration (doc 35 §8)', () => {
    it('reads an absent version as v1', () => {
        expect(storyRecordVersion(V1_MID_ACT1)).toBe(1);
        expect(storyRecordVersion(undefined)).toBe(1);
        expect(storyRecordVersion({ v: 2 })).toBe(2);
    });

    it('grandfathers the tutorial without changing existing progress', () => {
        const migrated = migrateStoryRecord(V1_MID_ACT1);
        expect(migrated.v).toBe(STORY_RECORD_VERSION);
        expect(migrated.beats).toEqual({ ...V1_MID_ACT1.beats, 'spine.act1.tutorial': true });
        expect(V1_MID_ACT1.beats).not.toHaveProperty('spine.act1.tutorial');
        expect(migrated.choices).toEqual(V1_MID_ACT1.choices);
        expect(migrated.campaigns).toEqual(emptyCampaignsRecord());
    });

    it('migrates v2 only when awakening was already done', () => {
        expect(migrateStoryRecord({ ...V1_MID_ACT1, v: 2 }).beats['spine.act1.tutorial']).toBe(true);
        expect(migrateStoryRecord({ v: 2, beats: {} }).beats).toEqual({});
        expect(migrateStoryRecord({ v: 2, beats: { 'spine.act1.awakening': false } }).beats)
            .not.toHaveProperty('spine.act1.tutorial');
    });

    it('leaves the tutorial due for a new save after its first awakening write', () => {
        const fresh = migrateStoryRecord(undefined);
        fresh.beats['spine.act1.awakening'] = true;
        expect(migrateStoryRecord(fresh).beats).not.toHaveProperty('spine.act1.tutorial');
    });

    it('is idempotent', () => {
        const once = migrateStoryRecord(V1_MID_ACT1);
        const twice = migrateStoryRecord(once);
        expect(twice).toEqual(once);
    });

    it('migrates an empty/absent record into a usable one', () => {
        const fresh = migrateStoryRecord(undefined);
        expect(fresh).toEqual({
            v: STORY_RECORD_VERSION,
            beats: {},
            choices: {},
            witnessed: {},
            campaigns: { rest: 0, byId: {} },
        });
    });

    it('preserves fields this client has never heard of (doc 35 §8.3)', () => {
        const withFuture = {
            ...V1_MID_ACT1,
            standing: { kecleon: 3 },
            tokens: { ember: 2 },
        };
        const migrated = migrateStoryRecord(withFuture);
        expect((migrated as unknown as { standing: unknown }).standing).toEqual({
            kecleon: 3,
        });
        expect((migrated as unknown as { tokens: unknown }).tokens).toEqual({ ember: 2 });
    });

    it('never migrates a NEWER record down', () => {
        const future = {
            v: STORY_RECORD_VERSION + 5,
            beats: { 'spine.act1.awakening': true },
            choices: {},
            witnessed: {},
            campaigns: { rest: 1, byId: { act1: { waiting: { 'act1.lugia': 4 } } } },
            somethingNew: true,
        };
        const migrated = migrateStoryRecord(future);
        expect(migrated).toEqual(future);
        expect(migrated.v).toBe(STORY_RECORD_VERSION + 5);
        expect(migrated.campaigns.byId['act1'].waiting?.['act1.lugia']).toBe(4);
        expect((migrated as unknown as { somethingNew: boolean }).somethingNew).toBe(true);
    });

    it('survives a corrupt or hand-edited campaigns container', () => {
        expect(campaignsRecordOf({ campaigns: 'nope' })).toEqual(emptyCampaignsRecord());
        expect(campaignsRecordOf({ campaigns: { rest: -4, byId: null } })).toEqual(
            emptyCampaignsRecord(),
        );
        expect(campaignsRecordOf(null)).toEqual(emptyCampaignsRecord());
        const salvaged = campaignsRecordOf({
            campaigns: { byId: { act1: { waiting: null, startedAt: 7 } } },
        });
        expect(salvaged.byId['act1']).toEqual({ waiting: {}, deferred: {} });
    });

    it('defaults every per-beat counter', () => {
        const state = campaignState(emptyCampaignsRecord(), 'act1');
        expect(beatWaiting(state, 'act1.lugia')).toBe(0);
        expect(beatDeferrals(state, 'act1.lugia')).toBe(0);
    });
});

describe('campaign milestone stamping (doc 35 §8.2)', () => {
    const NOW = '2026-09-20T12:00:00.000Z';

    it('stamps startedAt for a campaign whose beats have already played', () => {
        const stamped = stampCampaignMilestones(
            emptyCampaignsRecord(),
            [ACT1_CAMPAIGN],
            snapshot(['act1.awakening']),
            NOW,
        );
        expect(stamped.byId['act1']).toEqual({ startedAt: NOW });
    });

    it('stamps completedAt for a save that finished before campaigns existed', () => {
        const required = ACT1_CAMPAIGN.beats
            .filter(beat => beat.required !== false)
            .map(beat => beat.id);
        const stamped = stampCampaignMilestones(
            emptyCampaignsRecord(),
            [ACT1_CAMPAIGN],
            snapshot(required),
            NOW,
        );
        expect(stamped.byId['act1'].startedAt).toBe(NOW);
        expect(stamped.byId['act1'].completedAt).toBe(NOW);
    });

    it('returns the SAME object when nothing changed, so nothing is written', () => {
        const state = emptyCampaignsRecord();
        const stamped = stampCampaignMilestones(state, [ACT1_CAMPAIGN], snapshot([]), NOW);
        expect(stamped).toBe(state);

        const already = stampCampaignMilestones(
            { rest: 0, byId: { act1: { startedAt: '2020-01-01T00:00:00.000Z' } } },
            [ACT1_CAMPAIGN],
            snapshot(['act1.awakening']),
            NOW,
        );
        expect(already.byId['act1'].startedAt).toBe('2020-01-01T00:00:00.000Z');
    });

    it('a campaign with no beats played stamps nothing', () => {
        const empty = defineCampaign({
            id: 'unstarted',
            order: 0,
            nameKey: 'story.campaign.act1.name',
            beats: [{ id: 'unstarted.one', home: { kind: 'hub' } }],
        });
        const stamped = stampCampaignMilestones(
            emptyCampaignsRecord(),
            [empty],
            snapshot([]),
            NOW,
        );
        expect(stamped.byId['unstarted']).toBeUndefined();
    });
});

it('retains an old Anthony yes independently of the new square answer', () => {
    const old = migrateStoryRecord({ v: 2, beats: {}, choices: {
        'spine.awakening-anthony': 'yes', 'spine.square-anthony-name': 'no',
    } });
    expect(old.choices['spine.awakening-anthony']).toBe('yes');
    expect(old.choices['spine.square-anthony-name']).toBe('no');
});
