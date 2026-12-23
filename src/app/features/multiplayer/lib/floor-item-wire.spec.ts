import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TREASURE_BOX, treasureBoxIdFrom } from '../../../shared/config/treasure-box.config';
import { FAKE_SELF_ID, FakeSession, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { FloorSyncService } from '../services/floor-sync.service';
import { PartySessionService } from '../services/party-session.service';
import { FloorHost } from './floor-host';
import { localItemKey, parseBoxFoe, wireIntent } from './floor-item-wire';
import { applyEvent, floorItemAt, floorItemLedger, floorStateHash, initialFloorState, upsertPeer } from './floor-state';
import type { FloorSimState } from './floor-state';
import { parseFloorEvent, parseFloorIntent, parseFloorSnapshot } from './parse';
import type { FloorEvent, FloorIntent } from './protocol';

/**
 * A Treasure Box that remembers its foe, in a party (doc 88 §8 EX-4d). The
 * box's own id stays on the device; the wire says `treasure_box`, so a build
 * from before this one still takes every message, and the foe rides beside it.
 */

const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const AT = { x: 6, y: 5 };
const BOX = treasureBoxIdFrom('pikachu');
const DROP = { kind: 'dropItem', at: AT, itemKey: BOX, count: 1, spawned: true } as const satisfies FloorIntent;

/** What a data channel does to a message. */
const wire = <T>(value: T): unknown => JSON.parse(JSON.stringify(value));

function floor(): FloorSimState {
    let state = initialFloorState(2, HOST);
    state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
    return upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
}

/** A guest's drop, through the host: what the host broadcasts, and the floor after it. */
function dropped(): { state: FloorSimState; events: FloorEvent[] } {
    const events = new FloorHost(2).validate(floor(), PEER, parseFloorIntent(wire(wireIntent(DROP)))!);
    return { events, state: events.reduce(applyEvent, floor()) };
}

describe('what leaves this device', () => {
    it('is the plain box, with the foe beside a drop and nothing beside the rest', () => {
        expect(wireIntent(DROP)).toEqual({ ...DROP, itemKey: TREASURE_BOX.id, boxFoe: 'pikachu' });
        expect(wireIntent({ kind: 'claimItem', at: AT, itemKey: BOX })).toEqual({ kind: 'claimItem', at: AT, itemKey: TREASURE_BOX.id });
        expect(wireIntent({ kind: 'peerCue', cue: 'give', itemKey: BOX })).toEqual({ kind: 'peerCue', cue: 'give', itemKey: TREASURE_BOX.id });
    });

    it('is every other intent untouched', () => {
        for (const intent of [
            { kind: 'dropItem', at: AT, itemKey: TREASURE_BOX.id },
            { kind: 'dropItem', at: AT, itemKey: 'oran_berry', count: 3 },
            { kind: 'wait' },
        ] satisfies FloorIntent[]) {
            expect(wireIntent(intent)).toBe(intent);
        }
    });
});

describe('what arrives', () => {
    it('a drop reaches every floor with its foe: the event, the ledger, and a joiner’s snapshot', () => {
        const { state, events } = dropped();
        const event = parseFloorEvent(wire(events[0]))!;
        expect(event.body).toMatchObject({ kind: 'itemDropped', itemKey: TREASURE_BOX.id, boxFoe: 'pikachu' });
        const joined = parseFloorSnapshot(wire(state))!;
        expect(floorItemAt(joined, AT)).toMatchObject({ itemKey: TREASURE_BOX.id, boxFoe: 'pikachu' });
        expect(floorItemLedger(joined)).toEqual([{ at: AT, item: expect.objectContaining({ itemKey: BOX }) }]);
    });

    it('the picker’s claim, which names the plain box, wins it', () => {
        const { state } = dropped();
        const claim = parseFloorIntent(wire(wireIntent({ kind: 'claimItem', at: AT, itemKey: BOX })))!;
        const verdict = new FloorHost(2).validate(state, HOST, claim);
        expect(verdict.map(event => event.body)).toEqual([
            expect.objectContaining({ kind: 'itemClaimed', peerId: HOST, itemKey: TREASURE_BOX.id }),
        ]);
    });

    it('a build that drops the field agrees on the floor, and has a plain box', () => {
        const { state, events } = dropped();
        const { boxFoe: _boxFoe, ...body } = events[0].body as Extract<FloorEvent['body'], { kind: 'itemDropped' }>;
        const old = applyEvent(floor(), { ...events[0], body });
        expect(floorStateHash(old)).toBe(floorStateHash(state));
        expect(floorItemLedger(old)[0].item.itemKey).toBe(TREASURE_BOX.id);
    });

    it('a foe this build does not know costs the foe, never the message', () => {
        const event = { ...dropped().events[0] };
        for (const boxFoe of ['notapokemon', 'Pikachu', '', 7, null, 'x'.repeat(500)]) {
            expect(parseBoxFoe(boxFoe), String(boxFoe).slice(0, 20)).toEqual({});
            const parsed = parseFloorEvent(wire({ ...event, body: { ...event.body, boxFoe } }));
            expect(parsed?.body).toMatchObject({ kind: 'itemDropped', itemKey: TREASURE_BOX.id });
        }
    });

    it('the device’s own id is refused off the wire, and a foe on another item means nothing', () => {
        expect(parseFloorIntent(wire(DROP))).toBeNull();
        expect(localItemKey('oran_berry', 'pikachu')).toBe('oran_berry');
        expect(localItemKey(TREASURE_BOX.id, undefined)).toBe(TREASURE_BOX.id);
    });
});

describe('FloorSyncService sends and hears it', () => {
    let sync: FloorSyncService;
    let session: FakeSession;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({ providers: [{ provide: PartySessionService, useClass: FakeSession }] });
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        session.presence = [dungeonPresence(PEER, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: FAKE_SELF_ID, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 6, y: 5 }, roomIndex: 0 },
        ]);
        session.sent = [];
    });

    afterEach(() => {
        sync.stopFloor();
        vi.useRealTimers();
    });

    it('our foe’s box goes out plain with the foe beside it', () => {
        expect(sync.reportItemDropped(AT, BOX, 1, undefined, false, true)).toBe(true);
        const event = session.sent.find(sent => sent.body.kind === 'itemDropped')!;
        expect(event.body).toMatchObject({ itemKey: TREASURE_BOX.id, boxFoe: 'pikachu' });
        expect(parseFloorEvent(wire(event))).not.toBeNull();
    });

    it('a teammate’s box lies on our floor as the foe’s box, and a lost claim gives that same box back', () => {
        const heard: string[] = [];
        sync.onPeerItemDropped = (_at, itemKey) => void heard.push(itemKey);
        session.onFloorIntent!({ from: PEER, seq: 1, sentAt: 0, intent: wireIntent(DROP) }, PEER);
        expect(heard).toEqual([BOX]);

        const rolledBack: string[] = [];
        sync.onClaimRejected = (_at, itemKey) => void rolledBack.push(itemKey);
        session.onFloorIntent!(
            { from: PEER, seq: 2, sentAt: 0, intent: { kind: 'claimItem', at: AT, itemKey: TREASURE_BOX.id } },
            PEER,
        );
        sync.claimItem(AT, BOX);
        expect(rolledBack).toEqual([BOX]);
        for (const sent of session.sent) expect(JSON.stringify(sent)).not.toContain(BOX);
    });
});
