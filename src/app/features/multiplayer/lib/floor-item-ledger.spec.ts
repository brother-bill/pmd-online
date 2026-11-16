import { FloorHost } from './floor-host';
import {
    applyEvent,
    floorItemAt,
    floorItemLedger,
    floorStateHash,
    initialFloorState,
    isItemClaimed,
    seedMissionFloorItems,
    upsertPeer,
} from './floor-state';
import type { FloorSimState } from './floor-state';
import { parseFloorSnapshot } from './parse';
import type { FloorEvent } from './protocol';

/**
 * The floor-item ledger — SNATCH arbitration (owner report 2026-09-21:
 * "the first player to claim a floor item gets it, everyone else sees it
 * vanish, no matter who is host").
 *
 * The bug this file pins down was three symptoms of one hole. Claims were
 * arbitrated, but the VERDICT only ever reached the winner and the host:
 *
 * - the host's own pickup never became a broadcast claim, so peers kept the
 *   item and could take it after the host had;
 * - a peer's pickup was recorded on the host and fanned out to nobody, so
 *   the OTHER peers kept it too — and the host, walking over the same tile
 *   later, was the only client that ever saw "a teammate snatched that";
 * - a drop landed on a tile whose old item every other client still had,
 *   and their materialise step refused to overwrite it — so drops "never
 *   appeared for anyone else, including the host".
 *
 * Every test here is written against the host + reducer pair, because that
 * is where the ruling has to live: a client cannot be trusted to enforce a
 * race it is one side of.
 */

const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const OTHER = 'ccc-peer';
const AT = { x: 4, y: 7 };

function seedState(): FloorSimState {
    let state = initialFloorState(2, HOST);
    state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
    state = upsertPeer(state, OTHER, { x: 7, y: 5 }, 0);
    return state;
}

/** Run a batch through the reducer the way every client does. */
function apply(state: FloorSimState, events: FloorEvent[]): FloorSimState {
    return events.reduce((s, event) => applyEvent(s, event), state);
}

describe('floor item ledger — claiming', () => {
    it('routes one quest-item instance to an owner and rejects a wrong objective claim', () => {
        const host = new FloorHost(2);
        let state = initialFloorState(2, HOST, ['find-a', 'find-b']);
        state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
        state = seedMissionFloorItems(state, [
            {
                at: AT,
                itemKey: 'oran_berry',
                missionId: 'find-a',
                ownerPeerIds: [HOST],
            },
        ]);

        expect(host.validate(state, PEER, {
            kind: 'claimItem',
            at: AT,
            itemKey: 'oran_berry',
            missionId: 'find-b',
        })[0].body).toMatchObject({ kind: 'itemClaimRejected', peerId: PEER });

        const won = host.validate(state, PEER, {
            kind: 'claimItem',
            at: AT,
            itemKey: 'oran_berry',
            missionId: 'find-a',
        });
        expect(won[0].body).toMatchObject({
            kind: 'itemClaimed',
            peerId: PEER,
            missionId: 'find-a',
            recipientPeerId: HOST,
        });
        state = apply(state, won);
        expect(floorItemAt(state, AT)).toMatchObject({
            by: PEER,
            missionId: 'find-a',
            ownerPeerIds: [HOST],
            recipientPeerId: HOST,
        });
        const parsed = parseFloorSnapshot(JSON.parse(JSON.stringify(state)));
        expect(parsed).toEqual(state);
        expect(floorStateHash(parsed!)).toBe(floorStateHash(state));
    });

    it('lets an objective owner who picks the item keep its sole physical copy', () => {
        const host = new FloorHost(2);
        let state = initialFloorState(2, HOST, ['shared']);
        state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
        state = seedMissionFloorItems(state, [{
            at: AT,
            itemKey: 'oran_berry',
            missionId: 'shared',
            ownerPeerIds: [HOST, PEER],
        }]);

        const [event] = host.validate(state, PEER, {
            kind: 'claimItem', at: AT, itemKey: 'oran_berry', missionId: 'shared',
        });
        expect(event.body).toMatchObject({ peerId: PEER, recipientPeerId: PEER });
    });

    it('keeps one helper-held copy until a disconnected owner rejoins under a new id', () => {
        const host = new FloorHost(2);
        const oldOwner = 'zzz-disconnected-owner';
        let state = initialFloorState(2, HOST, ['shared']);
        state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
        state = seedMissionFloorItems(state, [{
            at: AT,
            itemKey: 'oran_berry',
            missionId: 'shared',
            ownerPeerIds: [oldOwner],
        }]);

        const pickup = host.validate(state, PEER, {
            kind: 'claimItem', at: AT, itemKey: 'oran_berry', missionId: 'shared',
        });
        expect(pickup[0].body).toMatchObject({
            kind: 'itemClaimed',
            peerId: PEER,
            recipientPeerId: PEER,
            ownerPending: true,
        });
        state = apply(state, pickup);
        expect(state.missionItemClaims?.['shared']).toMatchObject({
            claimantPeerId: PEER,
            recipientPeerId: PEER,
            ownerPeerIds: [oldOwner],
            ownerPending: true,
        });

        state = upsertPeer(state, OTHER, { x: 7, y: 5 }, 0);
        const adopted = host.validate(state, OTHER, {
            kind: 'adoptMissionItem', missionId: 'shared',
        });
        expect(adopted).toHaveLength(1);
        expect(adopted[0].body).toEqual({
            kind: 'missionItemAdopted',
            missionId: 'shared',
            recipientPeerId: OTHER,
        });
        state = apply(state, adopted);
        expect(state.missionItemClaims?.['shared']).toMatchObject({
            claimantPeerId: PEER,
            recipientPeerId: OTHER,
        });
        expect(state.missionItemClaims?.['shared'].ownerPending).toBeUndefined();
        expect(host.validate(state, HOST, {
            kind: 'adoptMissionItem', missionId: 'shared',
        })).toEqual([]);
    });

    it('retains quest evidence when an ordinary drop overwrites the claimed tile', () => {
        const host = new FloorHost(2);
        const oldOwner = 'zzz-disconnected-owner';
        let state = initialFloorState(2, HOST, ['shared']);
        state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
        state = seedMissionFloorItems(state, [{
            at: AT, itemKey: 'oran_berry', missionId: 'shared', ownerPeerIds: [oldOwner],
        }]);
        state = apply(state, host.validate(state, PEER, {
            kind: 'claimItem', at: AT, itemKey: 'oran_berry', missionId: 'shared',
        }));
        const claim = state.missionItemClaims?.['shared'];

        state = apply(state, host.validate(state, PEER, {
            kind: 'dropItem', at: AT, itemKey: 'apple_red', count: 2,
        }));

        expect(floorItemAt(state, AT)).toMatchObject({ itemKey: 'apple_red', count: 2 });
        expect(state.missionItemClaims?.['shared']).toEqual(claim);
        const parsed = parseFloorSnapshot(JSON.parse(JSON.stringify(state)));
        expect(parsed?.missionItemClaims?.['shared']).toEqual(claim);
        expect(floorStateHash(parsed!)).toBe(floorStateHash(state));
    });

    it('remaps a selected recipient that disconnected before observing the claim', () => {
        const host = new FloorHost(2);
        let state = initialFloorState(2, HOST, ['shared']);
        state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
        state = seedMissionFloorItems(state, [{
            at: AT, itemKey: 'oran_berry', missionId: 'shared', ownerPeerIds: [HOST],
        }]);
        state = apply(state, host.validate(state, PEER, {
            kind: 'claimItem', at: AT, itemKey: 'oran_berry', missionId: 'shared',
        }));
        expect(state.missionItemClaims?.['shared']).toMatchObject({
            recipientPeerId: HOST,
        });
        expect(state.missionItemClaims?.['shared'].ownerPending).toBeUndefined();

        state = applyEvent(state, host.peerLeft(HOST));
        state = upsertPeer(state, OTHER, { x: 7, y: 5 }, 0);
        const adopted = host.validate(state, OTHER, {
            kind: 'adoptMissionItem', missionId: 'shared',
        });
        state = apply(state, adopted);

        expect(adopted[0]?.body).toEqual({
            kind: 'missionItemAdopted', missionId: 'shared', recipientPeerId: OTHER,
        });
        expect(state.missionItemClaims?.['shared'].recipientPeerId).toBe(OTHER);
    });

    it('a claim is recorded against the tile, whoever sent it', () => {
        // Host-first and peer-first must be the SAME rule. Before the fix
        // only one of these produced a broadcast the other clients saw.
        for (const claimer of [HOST, PEER]) {
            const host = new FloorHost(2);
            let state = seedState();
            const events = host.validate(state, claimer, {
                kind: 'claimItem',
                at: AT,
                itemKey: 'oran_berry',
            });
            expect(events.map(e => e.body.kind)).toEqual(['itemClaimed']);
            expect(events[0].body).toMatchObject({ peerId: claimer, at: AT });
            state = apply(state, events);
            expect(isItemClaimed(state, AT)).toBe(true);
            expect(floorItemAt(state, AT)?.by).toBe(claimer);
        }
    });

    it('a claim costs no round action — the step that carried you there paid', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = apply(
            state,
            host.validate(state, PEER, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        );
        expect(state.peers[PEER].spent).toBe(0);
        expect(state.round).toBe(0);
    });

    it('a second claimant loses, and is TOLD it lost', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = apply(
            state,
            host.validate(state, PEER, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        );

        const late = host.validate(state, HOST, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' });
        // Silence here is the whole bug: the loser has the item in its bag
        // and every bystander still has it on their floor. The refusal names
        // the LOSER, so only that client rolls a pickup back, while everyone
        // still learns the tile is spent.
        expect(late).toHaveLength(1);
        expect(late[0].body).toMatchObject({ kind: 'itemClaimRejected', peerId: HOST, at: AT });
        // …and the ledger does not change hands.
        expect(floorItemAt(apply(state, late), AT)?.by).toBe(PEER);
    });

    it('a duplicate claim from the WINNER re-confirms it and changes nothing', () => {
        // Peer→host intents have no ack, so an unconfirmed claim is re-sent.
        // The replay must be safe, or the back-stop would be worse than the
        // lost packet it exists to cover.
        const host = new FloorHost(2);
        let state = seedState();
        state = apply(
            state,
            host.validate(state, PEER, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        );
        const hash = floorStateHash(state);
        const instance = floorItemAt(state, AT)?.id;

        for (let i = 0; i < 3; i++) {
            const repeat = host.validate(state, PEER, {
                kind: 'claimItem',
                at: AT,
                itemKey: 'oran_berry',
            });
            expect(repeat[0].body).toMatchObject({ kind: 'itemClaimed', peerId: PEER });
            state = apply(state, repeat);
        }
        expect(floorItemAt(state, AT)?.id).toBe(instance);
        expect(floorStateHash(state)).toBe(hash);
    });

    it('a claim for an item the tile no longer holds credits nobody', () => {
        // The claimer took an Oran Berry; by the time the intent lands, a
        // drop has put an Apple there. Crediting the claim would hand them
        // a stack they never touched and delete it from every other floor.
        const host = new FloorHost(2);
        let state = seedState();
        state = apply(
            state,
            host.validate(state, HOST, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        );
        state = apply(
            state,
            host.validate(state, HOST, { kind: 'dropItem', at: AT, itemKey: 'apple_red' }),
        );

        expect(
            host.validate(state, PEER, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        ).toEqual([]);
        expect(isItemClaimed(state, AT)).toBe(false);
        expect(floorItemAt(state, AT)?.itemKey).toBe('apple_red');

        // …and a claim for what is actually there still wins normally.
        state = apply(
            state,
            host.validate(state, PEER, { kind: 'claimItem', at: AT, itemKey: 'apple_red' }),
        );
        expect(floorItemAt(state, AT)?.by).toBe(PEER);
    });

    it('a claim for an instance that is no longer there retires nothing', () => {
        // The race the instance id exists for: a claim in flight while the
        // tile was re-stocked by a drop. Keyed by tile alone it would retire
        // the new stack — two Oran Berries the ledger could not tell apart.
        const host = new FloorHost(2);
        let state = seedState();
        const stale = host.validate(state, PEER, {
            kind: 'claimItem',
            at: AT,
            itemKey: 'oran_berry',
        });
        state = apply(
            state,
            host.validate(state, HOST, {
                kind: 'dropItem',
                at: AT,
                itemKey: 'apple_red',
                count: 2,
            }),
        );
        expect(isItemClaimed(state, AT)).toBe(false);

        state = apply(state, stale);
        expect(isItemClaimed(state, AT)).toBe(false);
        expect(floorItemAt(state, AT)?.itemKey).toBe('apple_red');
        expect(floorItemAt(state, AT)?.count).toBe(2);
    });
});

describe('floor item ledger — dropping', () => {
    it('a drop is a NEW instance and can be snatched like any other item', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = apply(
            state,
            host.validate(state, PEER, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        );
        const claimed = floorItemAt(state, AT)!.id;

        state = apply(
            state,
            host.validate(state, PEER, {
                kind: 'dropItem',
                at: AT,
                itemKey: 'apple_red',
                count: 3,
            }),
        );
        const dropped = floorItemAt(state, AT)!;
        expect(dropped.id).not.toBe(claimed);
        expect(dropped.by).toBeUndefined();
        expect(dropped.count).toBe(3);

        // …and the drop is claimable, by somebody who is not the dropper.
        state = apply(
            state,
            host.validate(state, OTHER, { kind: 'claimItem', at: AT, itemKey: 'apple_red' }),
        );
        expect(floorItemAt(state, AT)).toMatchObject({ id: dropped.id, by: OTHER });
    });

    it('two drops on one tile never share an instance id', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const ids: string[] = [];
        for (const itemKey of ['oran_berry', 'oran_berry']) {
            state = apply(
                state,
                host.validate(state, PEER, { kind: 'dropItem', at: AT, itemKey }),
            );
            ids.push(floorItemAt(state, AT)!.id);
        }
        expect(new Set(ids).size).toBe(2);
    });

    it('a drop carries its stack size, not a unit', () => {
        const host = new FloorHost(2);
        const events = new FloorHost(2).validate(seedState(), PEER, {
            kind: 'dropItem',
            at: AT,
            itemKey: 'oran_berry',
            count: 12,
        });
        expect(events[0].body).toMatchObject({ count: 12 });
        // Absent still reads as one, for a client that sends the old shape.
        const bare = host.validate(seedState(), PEER, {
            kind: 'dropItem',
            at: AT,
            itemKey: 'oran_berry',
        });
        expect(floorItemAt(apply(seedState(), bare), AT)?.count).toBe(1);
    });
});

describe('floor item ledger — replication', () => {
    it('two sims replaying the same log agree, hash and ledger alike', () => {
        const host = new FloorHost(2);
        let authoritative = seedState();
        const log: FloorEvent[] = [];
        const record = (events: FloorEvent[]) => {
            log.push(...events);
            authoritative = apply(authoritative, events);
        };

        record(host.validate(authoritative, HOST, {
            kind: 'claimItem', at: AT, itemKey: 'oran_berry',
        }));
        record(host.validate(authoritative, PEER, {
            kind: 'claimItem', at: AT, itemKey: 'oran_berry',
        }));
        record(host.validate(authoritative, PEER, {
            kind: 'dropItem', at: AT, itemKey: 'apple_red', count: 2,
        }));
        record(host.validate(authoritative, OTHER, {
            kind: 'claimItem', at: AT, itemKey: 'apple_red',
        }));

        const a = apply(seedState(), log);
        const b = apply(seedState(), log);
        expect(floorStateHash(a)).toBe(floorStateHash(b));
        expect(floorStateHash(a)).toBe(floorStateHash(authoritative));
        expect(a.items).toEqual(authoritative.items);
    });

    it('a lost claim shows up in the state hash — the divergence heals', () => {
        // The failure mode the re-assert and the snapshot both cover: a peer
        // walked off with an item the host never heard about. Nothing else
        // in the shared state records items, so if the ledger were left out
        // of the fingerprint this split-brain would be invisible forever.
        const host = new FloorHost(2);
        const heard = apply(
            seedState(),
            host.validate(seedState(), PEER, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        );
        expect(floorStateHash(heard)).not.toBe(floorStateHash(seedState()));
    });

    it('the ledger survives a snapshot round-trip, hash included', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = apply(
            state,
            host.validate(state, HOST, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        );
        state = apply(
            state,
            host.validate(state, PEER, {
                kind: 'dropItem',
                at: { x: 1, y: 2 },
                itemKey: 'apple_red',
                count: 4,
            }),
        );

        // Over the wire and back through the parse gate — the exact trip a
        // mid-floor joiner's first snapshot takes.
        const parsed = parseFloorSnapshot(JSON.parse(JSON.stringify(state)));
        expect(parsed).toEqual(state);
        expect(floorStateHash(parsed!)).toBe(floorStateHash(state));
    });

    it('the ledger reads out as the tiles a joiner has to fix', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = apply(
            state,
            host.validate(state, HOST, { kind: 'claimItem', at: AT, itemKey: 'oran_berry' }),
        );
        state = apply(
            state,
            host.validate(state, PEER, {
                kind: 'dropItem',
                at: { x: 1, y: 2 },
                itemKey: 'apple_red',
                count: 4,
            }),
        );

        const ledger = floorItemLedger(state);
        expect(ledger).toHaveLength(2);
        // Claimed → the joiner takes it off the floor it generated itself.
        expect(ledger.find(e => e.at.x === AT.x && e.at.y === AT.y)?.item.by).toBe(HOST);
        // Still free → the joiner lays it down, count and all.
        const drop = ledger.find(e => e.at.x === 1 && e.at.y === 2)!;
        expect(drop.item).toMatchObject({ itemKey: 'apple_red', count: 4 });
        expect(drop.item.by).toBeUndefined();
    });

    it('an untouched floor has an empty ledger — the seeded spawn needs none', () => {
        // Every client generates identical items from the shared run seed,
        // so the ledger only ever carries the DIFFERENCES. Keeping it empty
        // until something happens is what keeps snapshots small and the
        // co-op hash unchanged on a floor nobody has looted.
        expect(floorItemLedger(seedState())).toEqual([]);
        expect(initialFloorState(1, HOST).items).toEqual({});
    });
});
