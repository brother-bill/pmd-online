import { SignalingClock, TRYSTERO_ANSWERED_TTL_MS, TRYSTERO_OFFER_TTL_MS, signalingPayload } from './signaling-clock';

/**
 * The offer→answer clock over Trystero's relay sockets (ticket 5337
 * follow-up: "the answer to an offer took 40 s in signaling"). Frames are
 * shaped as `@trystero-p2p/nostr` 0.26 sends and receives them.
 */

class Socket extends EventTarget {
    readonly sent: string[] = [];
    send(data: string): void {
        this.sent.push(data);
    }
    receive(data: string): void {
        this.dispatchEvent(Object.assign(new Event('message'), { data }));
    }
}

const content = (payload: Record<string, string>) => JSON.stringify({ peerId: 'peer-a', ...payload });
const out = (payload: Record<string, string>) => JSON.stringify(['EVENT', { kind: 21234, tags: [['x', 'topic']], content: content(payload) }]);
const inbound = (payload: Record<string, string>) => JSON.stringify(['EVENT', 'sub-1', { kind: 21234, content: content(payload) }]);

describe('signalingPayload', () => {
    it('reads the kind and offer id of an offer, an answer or a candidate, either way', () => {
        expect(signalingPayload(out({ offerId: 'o1', offer: 'x' }), 'out')).toEqual({ kind: 'offer', offerId: 'o1' });
        expect(signalingPayload(inbound({ offerId: 'o1', answer: 'x' }), 'in')).toEqual({ kind: 'answer', offerId: 'o1' });
        expect(signalingPayload(inbound({ offerId: 'o1', candidate: 'x' }), 'in')).toEqual({ kind: 'candidate', offerId: 'o1' });
    });

    it('ignores everything else a relay socket carries', () => {
        // An announcement: no offer id, nothing to time.
        expect(signalingPayload(out({ nonce: 'n' }), 'out')).toBeNull();
        expect(signalingPayload(JSON.stringify(['EOSE', 'sub-1']), 'in')).toBeNull();
        expect(signalingPayload(JSON.stringify(['OK', 'id', true, '']), 'in')).toBeNull();
        expect(signalingPayload('["EVENT", not json offer', 'in')).toBeNull();
        expect(signalingPayload(new ArrayBuffer(4), 'in')).toBeNull();
    });
});

describe('SignalingClock', () => {
    let now: number;
    let hidden: boolean;
    let reports: string[];
    let clock: SignalingClock;
    let relay1: Socket;
    let relay3: Socket;

    beforeEach(() => {
        now = 1_000_000;
        hidden = false;
        reports = [];
        clock = new SignalingClock(detail => reports.push(detail), () => now, () => hidden);
        relay1 = new Socket();
        relay3 = new Socket();
        clock.watch([{ relay: 1, socket: relay1 }, { relay: 3, socket: relay3 }]);
    });

    it('times an offer to its first answer and names the relay that carried it', () => {
        relay1.send(out({ offerId: 'o1', offer: 'sealed' }));
        relay3.send(out({ offerId: 'o1', offer: 'sealed' }));
        now += 40_200;
        relay3.receive(inbound({ offerId: 'o1', answer: 'sealed' }));
        // The same answer again on another relay is the same exchange.
        relay1.receive(inbound({ offerId: 'o1', answer: 'sealed' }));
        expect(reports).toEqual(['offer→answer 40.2s via relay 3 (offer on 1,3)']);
        // The frames still went out: the wrap only listens.
        expect(relay1.sent).toHaveLength(1);
    });

    it('times its own answer to an offer, and says the tab was hidden when the offer came', () => {
        hidden = true;
        relay3.receive(inbound({ offerId: 'o2', offer: 'sealed' }));
        now += 1_900;
        relay3.send(out({ offerId: 'o2', answer: 'sealed' }));
        expect(reports).toEqual(['answered in 1.9s (offer via relay 3, hidden)']);
    });

    it('says so of an offer Trystero let expire unanswered, and stops counting it as progress then', () => {
        relay1.send(out({ offerId: 'o3', offer: 'sealed' }));
        now += TRYSTERO_OFFER_TTL_MS - 1;
        expect(clock.inProgress()).toBe(true);
        now += 1;
        expect(clock.inProgress()).toBe(false);
        expect(reports).toEqual(['offer unanswered (on 1)']);
        clock.inProgress();
        expect(reports).toHaveLength(1);
    });

    it('counts an answered exchange as in progress for Trystero’s post-answer TTL', () => {
        relay1.send(out({ offerId: 'o4', offer: 'sealed' }));
        relay1.receive(inbound({ offerId: 'o4', answer: 'sealed' }));
        now += TRYSTERO_ANSWERED_TTL_MS - 1;
        expect(clock.inProgress()).toBe(true);
        now += 1;
        expect(clock.inProgress()).toBe(false);
    });

    it('never puts an offer id, a peer id or a URL in a report', () => {
        relay1.send(out({ offerId: 'secret-offer-id', offer: 'sealed' }));
        relay1.receive(inbound({ offerId: 'secret-offer-id', answer: 'sealed' }));
        expect(reports.join(' ')).not.toMatch(/secret|peer-a|wss:/);
    });

    it('stops watching a socket that is gone, and puts its send back', () => {
        const original = Socket.prototype.send;
        clock.watch([{ relay: 3, socket: relay3 }]);
        expect(relay1.send).toBe(original);
        relay1.receive(inbound({ offerId: 'o5', offer: 'sealed' }));
        clock.unwatch();
        expect(relay3.send).toBe(original);
        relay3.receive(inbound({ offerId: 'o6', offer: 'sealed' }));
        expect(clock.lastProgressAt()).toBeNull();
    });

    it('forgets the last attempt on reset', () => {
        relay1.send(out({ offerId: 'o7', offer: 'sealed' }));
        clock.reset();
        expect(clock.inProgress()).toBe(false);
        expect(clock.lastProgressAt()).toBeNull();
    });
});
