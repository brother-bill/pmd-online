import {
    campaignOfBeat,
    clearStoryCampaigns,
    playableStoryCampaigns,
    registerStoryCampaign,
    storyBeat,
    storyCampaign,
    storyCampaigns,
    unregisterStoryCampaign,
} from './campaign-registry';
import { defineCampaign, isCampaignActive, isCampaignComplete } from './campaign';
import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import {
    ACT1_CAMPAIGN,
    BUILT_IN_STORY_CAMPAIGNS,
    SQUARE_CAMPAIGN,
    installBuiltInStoryCampaigns,
} from './campaigns';

/**
 * The registry is a module singleton and specs share module singletons in
 * this builder (app CLAUDE.md), so every test that touches it restores the
 * built-ins afterwards — a fixture campaign left behind fails somebody
 * else's file, on a machine with a different core count.
 */
afterEach(() => {
    clearStoryCampaigns();
    installBuiltInStoryCampaigns();
});

function snapshotWith(beats: string[], cleared: string[] = []): GateSnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: new Set(beats),
        clearedCounts: Object.fromEntries(cleared.map(id => [id, 1])),
    };
}

describe('campaign registry (doc 35 §6)', () => {
    it('ships Act 1, the square, Act 2 and its epilogue, in order', () => {
        expect(storyCampaigns().map(c => c.id)).toEqual(['act1', 'square', 'act2', 'act2-epilogue', 'act3', 'act3-epilogue', 'act4', 'act4-epilogue']);
        expect(storyCampaign('act1')).toBe(ACT1_CAMPAIGN);
        expect(BUILT_IN_STORY_CAMPAIGNS).toContain(SQUARE_CAMPAIGN);
    });

    it('finds the campaign and def that own a beat id', () => {
        expect(campaignOfBeat('act1.guild-induction')?.id).toBe('act1');
        expect(storyBeat('home.arrival')?.required).toBe(false);
        expect(campaignOfBeat('square.pond')?.id).toBe('square');
        expect(storyBeat('act1.guild-induction')?.patience).toBe(1);
        expect(storyBeat('nope.nothing')).toBeUndefined();
    });

    it('refuses two campaigns claiming the same beat id', () => {
        expect(() =>
            registerStoryCampaign(
                defineCampaign({
                    id: 'thief',
                    order: 99,
                    nameKey: 'story.campaign.act1.name',
                    beats: [{ id: 'act1.lugia', home: { kind: 'hub' } }],
                }),
            ),
        ).toThrow(/claimed by both/);
    });

    it('refuses a campaign that declares a beat twice', () => {
        expect(() =>
            registerStoryCampaign(
                defineCampaign({
                    id: 'stutter',
                    order: 99,
                    nameKey: 'story.campaign.act1.name',
                    beats: [
                        { id: 'stutter.one', home: { kind: 'hub' } },
                        { id: 'stutter.one', home: { kind: 'hub' } },
                    ],
                }),
            ),
        ).toThrow(/twice/);
    });

    it('re-registering the same id replaces rather than duplicates', () => {
        const patched = defineCampaign({ ...ACT1_CAMPAIGN, order: 5 });
        registerStoryCampaign(patched);
        expect(storyCampaigns().filter(c => c.id === 'act1')).toHaveLength(1);
        expect(storyCampaign('act1')?.order).toBe(5);
    });

    // ─── the DLC contract (doc 35 §7) ───

    it('a DLC campaign registers at runtime and gates on the main story', () => {
        const dlc = defineCampaign({
            id: 'dlc-frozen-coast',
            order: 100,
            nameKey: 'story.campaign.act1.name',
            gate: { kind: 'beat', beat: 'act1.complete' },
            completionBeat: 'dlc-frozen-coast.complete',
            beats: [
                { id: 'dlc-frozen-coast.arrival', home: { kind: 'hub' } },
                { id: 'dlc-frozen-coast.finale', home: { kind: 'boss', dungeonId: 'x' } },
            ],
        });
        registerStoryCampaign(dlc);

        expect(storyCampaigns().map(c => c.id)).toEqual([
            'act1',
            'square',
            'act2',
            'act2-epilogue',
            'act3',
            'act3-epilogue',
            'act4',
            'act4-epilogue',
            'dlc-frozen-coast',
        ]);

        // Mid-Act-1: present, but not active.
        expect(isCampaignActive(dlc, snapshotWith(['act1.awakening']))).toBe(false);
        // Main story finished: active, and nothing else had to change.
        expect(isCampaignActive(dlc, snapshotWith(['act1.complete']))).toBe(true);
    });

    it('unregistering a DLC campaign leaves the built-ins alone', () => {
        registerStoryCampaign(
            defineCampaign({
                id: 'dlc-temp',
                order: 100,
                nameKey: 'story.campaign.act1.name',
                beats: [{ id: 'dlc-temp.one', home: { kind: 'hub' } }],
            }),
        );
        unregisterStoryCampaign('dlc-temp');
        expect(storyCampaigns().map(c => c.id)).toEqual(['act1', 'square', 'act2', 'act2-epilogue', 'act3', 'act3-epilogue', 'act4', 'act4-epilogue']);
    });
});

describe('Act 1 on the registry (doc 35 §4)', () => {
    /**
     * The registry is a DECLARATION of the story the scenes execute. Until
     * the scenes are wired over (doc 35 §9), this is what keeps the two from
     * drifting: every id below is one the shipped scenes already pass to
     * `markBeat()`.
     */
    const SHIPPED_ACT1_BEATS = [
        'act1.awakening',
        'act1.tutorial',
        'home.arrival',
        'act1.bidoof',
        'act1.alakazam-sighting',
        'act1.guild-induction',
        'act1.first-graypatch',
        'act1.vignette-bell',
        'act1.mewtwo',
        'act1.wrongness-posted',
        'act1.wrongness-1',
        'act1.lugia',
    ];
    const SHIPPED_SQUARE_BEATS = [
        'square.charter',
        'square.chat-intro',
        'square.plot',
        'square.pond',
        'square.yard',
        'square.post-intro',
    ];

    it('declares exactly the beat ids the scenes write', () => {
        expect(ACT1_CAMPAIGN.beats.map(b => b.id)).toEqual(SHIPPED_ACT1_BEATS);
        expect(SQUARE_CAMPAIGN.beats.map(b => b.id)).toEqual(SHIPPED_SQUARE_BEATS);
    });

    it('offers the optional solo tutorial immediately after awakening', () => {
        expect(storyBeat('act1.tutorial')).toMatchObject({
            requires: { kind: 'beat', beat: 'act1.awakening' },
            home: { kind: 'hub' }, patience: 0, priority: 95,
            dismissible: false, required: false,
        });
    });

    it('preserves today behaviour: every beat that pushes now has patience 0', () => {
        const pushesToday = [
            'act1.awakening',
            'act1.tutorial',
            'act1.bidoof',
            'act1.alakazam-sighting',
            'act1.first-graypatch',
            'act1.vignette-bell',
            'act1.mewtwo',
            'act1.lugia',
            'square.charter',
            'square.plot',
        ];
        for (const id of pushesToday) {
            expect(storyBeat(id)?.patience ?? 0).toBe(0);
        }
    });

    it('gives a patience only to the beats that used to wait at a place', () => {
        const waited = [
            'act1.guild-induction',
            'act1.wrongness-posted',
            'act1.wrongness-1',
            'square.chat-intro',
            'square.pond',
            'square.yard',
            'square.post-intro',
        ];
        for (const id of waited) {
            expect(storyBeat(id)?.patience ?? 0).toBeGreaterThan(0);
            expect(storyBeat(id)?.nudgeKey).toMatch(/^story\.campaign\.nudge\./);
            expect(storyBeat(id)?.summonsKey).toMatch(/^story\.campaign\.summons\./);
        }
    });

    it('never makes a pushed beat unskippable unless it is unavoidable anyway', () => {
        const undismissable = ACT1_CAMPAIGN.beats
            .filter(beat => beat.dismissible === false)
            .map(beat => beat.id);
        // Boss floors and graypatch are unavoidable. The opening and tutorial
        // use their own choices rather than the director's dismiss button.
        expect(undismissable).toEqual([
            'act1.awakening',
            'act1.tutorial',
            'act1.bidoof',
            'act1.first-graypatch',
            'act1.mewtwo',
            'act1.lugia',
        ]);
        expect(SQUARE_CAMPAIGN.beats.every(beat => beat.dismissible !== false)).toBe(true);
    });

    it('the square campaign is gated on the guild induction, once', () => {
        expect(SQUARE_CAMPAIGN.gate).toEqual({
            kind: 'beat',
            beat: 'act1.guild-induction',
        });
        expect(isCampaignActive(SQUARE_CAMPAIGN, emptyGateSnapshot())).toBe(false);
        expect(
            isCampaignActive(SQUARE_CAMPAIGN, snapshotWith(['act1.guild-induction'])),
        ).toBe(true);
    });

    it('completion is derived from the required beats only', () => {
        const required = ACT1_CAMPAIGN.beats
            .filter(beat => beat.required !== false)
            .map(beat => beat.id);
        expect(required).not.toContain('act1.wrongness-1');
        expect(isCampaignComplete(ACT1_CAMPAIGN, snapshotWith(required))).toBe(true);
        expect(isCampaignComplete(ACT1_CAMPAIGN, snapshotWith(required.slice(1)))).toBe(false);
    });
});

describe('playableStoryCampaigns (doc 68: unfinished acts stay out of real play)', () => {
    beforeEach(() => installBuiltInStoryCampaigns());

    it('hides an unreleased campaign from real play and shows it in the dev slot', () => {
        // Act 2 shipped (doc 68 §3.2), so an unfinished act is a fixture now.
        registerStoryCampaign(
            defineCampaign({
                id: 'unreleased-test',
                order: 90,
                nameKey: 'story.campaign.act1.name',
                gate: { kind: 'beat', beat: 'act1.complete' },
                completionBeat: 'unreleased-test.complete',
                beats: [{ id: 'unreleased-test.arrival', home: { kind: 'hub' }, patience: 0 }],
                released: false,
            }),
        );
        const all = storyCampaigns().map(c => c.id);
        expect(all).toContain('unreleased-test');
        expect(playableStoryCampaigns({ preview: false }).map(c => c.id)).not.toContain('unreleased-test');
        expect(playableStoryCampaigns({ preview: true }).map(c => c.id)).toEqual(all);
    });

    it('plays Act 2 in real play now that it is released', () => {
        expect(playableStoryCampaigns({ preview: false }).map(c => c.id)).toContain('act2');
    });

    it('keeps every released campaign playable', () => {
        const released = storyCampaigns().filter(c => c.released !== false).map(c => c.id);
        expect(released).toEqual(expect.arrayContaining(['act1', 'square']));
        expect(playableStoryCampaigns({ preview: false }).map(c => c.id)).toEqual(released);
    });
});
