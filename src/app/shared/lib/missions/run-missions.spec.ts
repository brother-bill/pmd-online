import type { Mission } from '@singularity/pmd-contracts';
import { mayStageMissionItem, ownsRunMission, runMissionsFromShared } from './run-missions';

/** A doc shaped like the accepted-mission record the scene passes in. */
interface AcceptedDoc {
    id: string;
    status: string;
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
    it('pairs the starter’s list with our own accepted docs, in the list’s order', () => {
        const shared = [
            mission({ id: 'm-1' }),
            mission({ id: 'm-2', dungeonId: 'mt-blaze' }),
            mission({ id: 'm-3' }),
        ];
        const docs: AcceptedDoc[] = [
            { id: 'm-3', status: 'accepted' },
            { id: 'm-1', status: 'completed' },
        ];

        const entries = runMissionsFromShared(shared, docs, 'tiny-woods');

        // Another dungeon's job is not this run's job…
        expect(entries.map(e => e.mission.id)).toEqual(['m-1', 'm-3']);
        // …an already-completed doc is not an accepted one…
        expect(entries[0].doc).toBeNull();
        // …and order follows the SHARED list, which is what keeps every
        // client's mission-spawn rng draws aligned.
        expect(entries[1].doc).toEqual({ id: 'm-3', status: 'accepted' });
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
