import { SignalingDelivery, signalingTags, signalingVerdict, type RelaySocketReading } from './signaling-delivery';

/**
 * Which relays delivered anything for a room (doc 49 §6 item 5). Frames are
 * shaped as `@trystero-p2p/nostr` 0.26 sends and receives them: an
 * announcement on the room's topic, a signal on one peer's.
 */

const ROOM = 'topic-room';
const ME = 'selfSELFselfSELFself';
const ALICE = 'aliceAAAAAAAAAAAAAAA';

const announce = (peerId: string, topic = ROOM) => ({ kind: 21234, tags: [['x', topic]], content: JSON.stringify({ peerId, nonce: 'n1' }) });
const offer = (peerId: string) => ({ kind: 22222, tags: [['x', 'topic-me']], content: JSON.stringify({ peerId, offerId: 'o1', offer: 'sealed' }) });
const out = (event: object) => JSON.stringify(['EVENT', event]);
const inbound = (event: object) => JSON.stringify(['EVENT', 'sub-1', event]);

const open = (...relays: number[]): RelaySocketReading[] => relays.map(relay => ({ relay, state: 'open', watched: true }));

describe('SignalingDelivery', () => {
    let first: number[];
    let delivery: SignalingDelivery;

    beforeEach(() => {
        first = [];
        delivery = new SignalingDelivery(relay => first.push(relay));
        delivery.frame(1, out(announce(ME)), 'out');
        delivery.frame(2, out(announce(ME)), 'out');
    });

    it('open sockets that deliver nothing are no signaling, whatever else they say', () => {
        delivery.frame(1, JSON.stringify(['EOSE', 'sub-1']), 'in');
        delivery.frame(1, JSON.stringify(['OK', 'id', true, '']), 'in');
        delivery.frame(2, JSON.stringify(['OK', 'id', false, 'blocked: no']), 'in');
        delivery.frame(2, JSON.stringify(['AUTH', 'challenge']), 'in');
        const facts = delivery.facts(open(1, 2));
        expect(signalingVerdict(facts)).toBe('none');
        expect(signalingTags(facts)).toEqual({ relays_open: '1,2', relays_delivered: 'none', relays_refused: '2', room_heard: 'none' });
        expect(first).toEqual([]);
    });

    it('our own announcement coming back is a working relay and an empty room', () => {
        delivery.frame(2, inbound(announce(ME)), 'in');
        delivery.frame(1, inbound(announce(ME)), 'in');
        const facts = delivery.facts(open(1, 2));
        expect(signalingVerdict(facts)).toBe('delivered');
        expect(signalingTags(facts)).toMatchObject({ relays_delivered: '1,2', room_heard: 'own' });
        expect(first).toEqual([2]);
    });

    it('somebody else\'s announcement, or a signal to us, is a peer', () => {
        delivery.frame(1, inbound(announce(ALICE)), 'in');
        expect(delivery.facts(open(1, 2))?.heard).toBe('peer');
        // Our own echo after it does not make the room empty again.
        delivery.frame(1, inbound(announce(ME)), 'in');
        expect(delivery.facts(open(1, 2))?.heard).toBe('peer');
        delivery.reset();
        delivery.frame(1, inbound(offer(ALICE)), 'in');
        expect(delivery.facts(open(1))?.heard).toBe('peer');
    });

    it('an event for another room is not this room\'s, and a new attempt starts from nothing', () => {
        delivery.frame(1, inbound(announce(ALICE, 'topic-last-room')), 'in');
        expect(signalingVerdict(delivery.facts(open(1, 2)))).toBe('none');
        delivery.frame(1, inbound(announce(ME)), 'in');
        delivery.reset();
        // The last room's echo, still arriving.
        delivery.frame(1, inbound(announce(ME)), 'in');
        expect(signalingVerdict(delivery.facts(open(1, 2)))).toBe('none');
    });

    it('every socket closed is no signaling; sockets that cannot be read or heard prove nothing', () => {
        expect(signalingVerdict(delivery.facts([{ relay: 1, state: 'closed', watched: false }, { relay: 2, state: 'connecting', watched: true }]))).toBe('none');
        expect(signalingVerdict(delivery.facts([{ relay: 1, state: 'open', watched: false }]))).toBe('unknown');
        expect(signalingVerdict(delivery.facts([]))).toBe('unknown');
        expect(signalingVerdict(delivery.facts(null))).toBe('unknown');
        expect(signalingTags(null)['relays_open']).toBe('unknown');
        expect(signalingTags(delivery.facts([{ relay: 1, state: 'open', watched: false }]))).toMatchObject({ relays_open: '1', relays_delivered: 'unknown' });
    });

    it('ignores what is not a relay message of Trystero\'s, and keeps nothing that names anybody', () => {
        for (const data of [new ArrayBuffer(4), '["EVENT", broken', '["EVENT","sub-1",null]', inbound({ tags: [['x', ROOM]], content: 'text' })]) {
            delivery.frame(1, data, 'in');
        }
        expect(first).toEqual([]);
        delivery.frame(1, inbound(announce(ALICE)), 'in');
        const facts = JSON.stringify(delivery.facts(open(1, 2)));
        for (const secret of [ROOM, ME, ALICE]) expect(facts).not.toContain(secret);
    });
});
