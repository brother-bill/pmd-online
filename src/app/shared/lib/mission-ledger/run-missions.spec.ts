import type { Mission } from '@singularity/pmd-contracts';
import {
    buildDungeonMissionPlan,
    conflictingStoryMissions,
    isRunObjectiveDone,
    mayStageMissionItem,
    ownsRunMission,
    runMissionsFromPlan,
    runMissionsFromShared,
    unfinishedFloorObjectives,
} from './run-missions';

/** A doc shaped like the accepted-mission record the scene passes in. */
interface AcceptedDoc {
    id: string;
    status: string;
    missionJson: Record<string, unknown>;
}

function mission(over: Partial<Mission> & Pick<Mission, 'id'>): Mission {
    return {
        kind: 'daily',
        type: 'find-item',
        dungeonId: 'tiny-woods',
        targetFloor: 2,
        client: 'Bidoof',
        target: 'oran_berry',
        difficulty: 1,
        reward: { money: 100, rp: 10 },
        ...over,
    };
}

describe('shared run missions (doc 05 §1 + doc 10 §2)', () => {
    it('unions host and guest jobs, merging duplicate objectives while preserving owners', () => {
        const duplicate = mission({ id: 'daily-shared', type: 'rescue', target: 'Caterpie' });
        const guest = mission({ id: 'guest-delivery', type: 'deliver-item' });
        const plan = buildDungeonMissionPlan('tiny-woods', [
            { peerId: 'host', missions: [duplicate] },
            { peerId: 'guest', missions: [duplicate, guest] },
        ]);

        expect(plan.entries).toEqual([
            { mission: duplicate, ownerPeerIds: ['guest', 'host'] },
            { mission: guest, ownerPeerIds: ['guest'] },
        ]);
        expect(
            runMissionsFromPlan(
                plan,
                [{
                    id: 'guest-delivery',
                    status: 'accepted',
                    missionJson: guest as unknown as Record<string, unknown>,
                }],
                'tiny-woods',
            ).map(entry => [entry.mission.id, entry.doc?.id ?? null]),
        ).toEqual([
            ['daily-shared', null],
            ['guest-delivery', 'guest-delivery'],
        ]);
    });

    it('requires an explicit story selection and never advances the unrelated story', () => {
        const hostStory = mission({ id: 'story-host', kind: 'story', type: 'rescue' });
        const guestStory = mission({ id: 'story-guest', kind: 'story', type: 'rescue' });
        const daily = mission({ id: 'daily', type: 'defeat-outlaw' });
        const offers = [
            { peerId: 'host', missions: [hostStory, daily] },
            { peerId: 'guest', missions: [guestStory] },
        ];

        expect(conflictingStoryMissions(offers).map(m => m.id)).toEqual([
            'story-guest',
            'story-host',
        ]);
        expect(buildDungeonMissionPlan('tiny-woods', offers, 'story-guest').entries.map(
            entry => entry.mission.id,
        )).toEqual(['daily', 'story-guest']);
    });

    it('advertises synchronized escorts and rescue jobs while gating find-item staging by ownership', () => {
        const plan = buildDungeonMissionPlan('tiny-woods', [{
            peerId: 'guest',
            missions: [
                mission({ id: 'find', type: 'find-item' }),
                mission({ id: 'escort', type: 'escort' }),
                mission({ id: 'rescue', type: 'rescue' }),
            ],
        }]);
        expect(plan.entries.map(entry => entry.mission.id)).toEqual(['escort', 'find', 'rescue']);
        const entries = runMissionsFromPlan<AcceptedDoc>(plan, [], 'tiny-woods');
        expect(mayStageMissionItem(entries[1])).toBe(true);
    });

    it('keeps distinct same-item jobs as distinct physical objectives', () => {
        const first = mission({ id: 'first', target: 'oran_berry' });
        const second = mission({ id: 'second', target: 'oran_berry' });
        const plan = buildDungeonMissionPlan('tiny-woods', [
            { peerId: 'host', missions: [first] },
            { peerId: 'guest', missions: [second] },
        ]);

        expect(plan.entries).toEqual([
            { mission: first, ownerPeerIds: ['host'] },
            { mission: second, ownerPeerIds: ['guest'] },
        ]);
    });

    it('preserves owners when equivalent mission properties arrive in a different order', () => {
        const accepted = mission({ id: 'reordered' });
        const reordered = Object.fromEntries(Object.entries(accepted).reverse()) as Mission;
        reordered.reward = { rp: accepted.reward.rp, money: accepted.reward.money };
        const plan = buildDungeonMissionPlan('tiny-woods', [
            { peerId: 'host', missions: [accepted] },
            { peerId: 'guest', missions: [reordered] },
        ]);
        expect(plan.entries[0].ownerPeerIds).toEqual(['guest', 'host']);
        const doc = {
            id: accepted.id, status: 'accepted',
            missionJson: accepted as unknown as Record<string, unknown>,
        };
        expect(runMissionsFromPlan(plan, [doc], 'tiny-woods')[0].doc).toBe(doc);
    });

    it('does not treat a modified plan payload as our accepted contract', () => {
        const accepted = mission({ id: 'same-id', target: 'apple_red' });
        const modified = mission({ id: 'same-id', target: 'reviver_seed' });
        const plan = {
            dungeonId: 'tiny-woods',
            entries: [{ mission: modified, ownerPeerIds: ['host'] }],
        };

        const [entry] = runMissionsFromPlan(plan, [{
            id: accepted.id,
            status: 'accepted',
            missionJson: accepted as unknown as Record<string, unknown>,
        }], 'tiny-woods');
        expect(entry.doc).toBeNull();
        expect(mayStageMissionItem(entry)).toBe(true);
    });
    it('pairs the starter’s list with our own accepted docs, in the list’s order', () => {
        const shared = [
            mission({ id: 'm-1' }),
            mission({ id: 'm-2', dungeonId: 'mt-blaze' }),
            mission({ id: 'm-3' }),
        ];
        const docs: AcceptedDoc[] = [
            {
                id: 'm-3',
                status: 'accepted',
                missionJson: shared[2] as unknown as Record<string, unknown>,
            },
            {
                id: 'm-1',
                status: 'completed',
                missionJson: shared[0] as unknown as Record<string, unknown>,
            },
        ];

        const entries = runMissionsFromShared(shared, docs, 'tiny-woods');

        // Another dungeon's job is not this run's job…
        expect(entries.map(e => e.mission.id)).toEqual(['m-1', 'm-3']);
        // …an already-completed doc is not an accepted one…
        expect(entries[0].doc).toBeNull();
        // …and order follows the SHARED list, which is what keeps every
        // client's mission-spawn rng draws aligned.
        expect(entries[1].doc).toEqual({
            id: 'm-3',
            status: 'accepted',
            missionJson: shared[2],
        });
        expect(ownsRunMission(entries, 'm-3')).toBe(true);
        expect(ownsRunMission(entries, 'm-1')).toBe(false);
        expect(ownsRunMission(entries, 'nonexistent')).toBe(false);
    });

    /**
     * MP-1 (doc 19 §1). `runStart.missions` is a peer's word, `find-item`
     * names the item key to place, and anything placed on the floor can be
     * picked up — which writes it to the bag, then through `returnLootToBag`
     * into RxDB and up to the server. A forged mission must therefore stage
     * nothing, however well-formed it is.
     */
    it('refuses to stage a find-item target for a mission we never accepted', () => {
        const forged = mission({
            id: 'forged-1',
            // A well-formed mission naming a very expensive real item.
            target: 'reviver_seed',
        });
        const mine = mission({ id: 'mine-1', target: 'apple_red' });
        const entries = runMissionsFromShared(
            [forged, mine],
            [{ id: 'mine-1', status: 'accepted' }],
            'tiny-woods',
        );

        const forgedEntry = entries.find(e => e.mission.id === 'forged-1')!;
        const myEntry = entries.find(e => e.mission.id === 'mine-1')!;

        expect(mayStageMissionItem(forgedEntry)).toBe(false);
        // Our own job still works exactly as it did — the gate is about
        // provenance, not about making find-item missions unplayable.
        expect(mayStageMissionItem(myEntry)).toBe(true);
    });

    it('stages nothing for a mission type that places no item, or one with no target', () => {
        const entries = runMissionsFromShared(
            [
                mission({ id: 'a', type: 'rescue', target: 'Caterpie' }),
                mission({ id: 'b', target: undefined }),
            ],
            [
                { id: 'a', status: 'accepted' },
                { id: 'b', status: 'accepted' },
            ],
            'tiny-woods',
        );
        expect(entries.map(mayStageMissionItem)).toEqual([false, false]);
    });

    it('solo play is unaffected: our own accepted missions stage their items', () => {
        const mine = mission({ id: 'solo-1' });
        const entries = runMissionsFromShared(
            [mine],
            [{ id: 'solo-1', status: 'accepted' }],
            'tiny-woods',
        );
        expect(mayStageMissionItem(entries[0])).toBe(true);
    });
});

describe('what the stairs ask about (owner 2026-10-05)', () => {
    const rescue = mission({ id: 'rescue-1', type: 'rescue', target: 'Caterpie' });
    const find = mission({ id: 'find-1', type: 'find-item' });
    const escort = mission({ id: 'escort-1', type: 'escort' });
    const none = new Set<string>();

    it('names only objectives this floor staged and has not settled', () => {
        const entries = [
            { doc: { status: 'accepted' }, mission: rescue },
            { doc: null, mission: find },
            { doc: { status: 'accepted' }, mission: escort },
        ];
        // Nothing staged: a floor with nothing on it never asks, whatever
        // `targetFloor` says (no free tile, a detour room, a later floor).
        expect(unfinishedFloorObjectives(entries, none, none, none)).toEqual([]);
        const staged = new Set(['rescue-1', 'find-1', 'escort-1']);
        // The escort walks WITH the party, so leaving never abandons it.
        expect(unfinishedFloorObjectives(entries, staged, none, none)).toEqual([rescue, find]);
    });

    it('names a bodyguard job whose attacker is staged, until it is done (#7152)', () => {
        const guard = mission({ id: 'guard-1', type: 'escort', variant: 'bodyguard', target: 'Zubat' });
        const none = new Set<string>();
        const staged = new Set(['guard-1']);
        const entries = [{ doc: { status: 'accepted' }, mission: guard }];
        expect(unfinishedFloorObjectives(entries, staged, none, none)).toEqual([guard]);
        expect(unfinishedFloorObjectives(entries, none, none, none)).toEqual([]);
        expect(unfinishedFloorObjectives([{ doc: { status: 'completed' }, mission: guard }], staged, none, none)).toEqual([]);
        // With no target it is played as the plain escort, which walks with the party.
        const aimless = { doc: { status: 'accepted' }, mission: { ...guard, target: undefined } };
        expect(unfinishedFloorObjectives([aimless], staged, none, none)).toEqual([]);
    });

    it('drops an owned job once its doc settles, a shared one once its completion lands, and an item once found', () => {
        const owned = { doc: { status: 'completed' }, mission: rescue };
        const shared = { doc: null, mission: rescue };
        const found = { doc: null, mission: find };
        expect(isRunObjectiveDone(owned, none, none)).toBe(true);
        expect(isRunObjectiveDone(shared, none, none)).toBe(false);
        expect(isRunObjectiveDone(shared, new Set(['rescue-1']), none)).toBe(true);
        expect(isRunObjectiveDone(found, none, new Set(['find-1']))).toBe(true);
        expect(
            unfinishedFloorObjectives(
                [owned, shared, found],
                new Set(['rescue-1', 'find-1']),
                new Set(['rescue-1']),
                new Set(['find-1']),
            ),
        ).toEqual([]);
    });
});
