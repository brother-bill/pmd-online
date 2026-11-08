import { boundIceGathering } from './bounded-ice-gathering';
import { BALANCE } from '../../config/balance.config';
import { SAMPLE_TURN } from '../../../../testing/turn-credentials.fixture';
import { importInstalledTrysteroCore } from '../../../../testing/installed-trystero';

/**
 * The cap on a party offer's or answer's wait for its candidates, against
 * the installed Trystero's own `peer.mjs`: its `waitForIceGathering` is what
 * would otherwise hold a description for 15 s on a network where TURN never
 * answers (production's TURN is 3478 over UDP and TCP, nothing on 443).
 */

const CAP = BALANCE.partyIceGatherCapMs;
const TRYSTERO_ICE_TIMEOUT_MS = 15_000;
/**
 * The end-of-candidates event goes one task after the cap, once Trystero's
 * wait is listening: a zero-delay timeout, which fake timers run 1 ms on.
 */
const AFTER_CAP = 1;

/** What gathering has produced so far: a host and a srflx line, and no relay. */
const SDP_SO_FAR = [
    'v=0',
    'a=ice-ufrag:abcd',
    'a=candidate:1 1 udp 2113937151 1f0c2d3e.local 50000 typ host generation 0',
    'a=candidate:2 1 udp 1677729535 203.0.113.21 50000 typ srflx raddr 0.0.0.0 rport 0 generation 0',
].join('\r\n');
const UDP_RELAY = 'candidate:3 1 udp 50340095 203.0.113.10 60000 typ relay raddr 203.0.113.21 rport 50000 generation 0';
const TCP_RELAY = 'candidate:4 1 udp 16785407 203.0.113.10 60002 typ relay raddr 203.0.113.21 rport 50001 generation 0';

/** The slice of the installed `dist/peer.mjs` this spec drives (not public API). */
interface Signal { type: string; sdp: string }
interface TrysteroPeer {
    getOffer(): Promise<Signal | undefined>;
    signal(signal: Signal): Promise<Signal | undefined>;
    setHandlers(handlers: { signal?: (signal: Signal) => void }): void;
    destroy(): void;
}
type MakePeer = (initiator: boolean, config: {
    trickleIce?: boolean;
    turnConfig?: RTCIceServer[];
    rtcPolyfill?: typeof RTCPeerConnection;
}) => TrysteroPeer;

/**
 * A connection whose gathering never ends on its own, as when every TURN
 * allocation goes unanswered. A spec ends it (`complete`) or adds a relay
 * candidate (`relay`) by hand.
 */
class StalledGathering extends EventTarget {
    static built: StalledGathering[] = [];
    localDescription: RTCSessionDescriptionInit | null = null;
    remoteDescription: RTCSessionDescriptionInit | null = null;
    signalingState: RTCSignalingState = 'stable';
    iceGatheringState: RTCIceGatheringState = 'new';
    connectionState: RTCPeerConnectionState = 'new';
    iceConnectionState: RTCIceConnectionState = 'new';
    onnegotiationneeded: ((event: Event) => void) | null = null;

    constructor(readonly configuration?: RTCConfiguration) {
        super();
        StalledGathering.built.push(this);
    }

    createDataChannel(): RTCDataChannel {
        return { readyState: 'connecting', close: () => undefined } as unknown as RTCDataChannel;
    }

    async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
        this.remoteDescription = description;
        this.signalingState = 'have-remote-offer';
    }

    async setLocalDescription(): Promise<void> {
        const type = this.signalingState === 'have-remote-offer' ? 'answer' : 'offer';
        this.localDescription = { type, sdp: SDP_SO_FAR };
        this.signalingState = type === 'answer' ? 'stable' : 'have-local-offer';
        this.iceGatheringState = 'gathering';
        this.dispatchEvent(new Event('icegatheringstatechange'));
    }

    async addIceCandidate(): Promise<void> {}

    getSenders(): RTCRtpSender[] {
        return [];
    }

    close(): void {
        this.signalingState = 'closed';
        this.connectionState = 'closed';
    }

    /** A relay candidate is gathered after all. */
    relay(line: string): void {
        this.localDescription = { ...this.localDescription!, sdp: `${this.localDescription!.sdp}\r\na=${line}` };
        this.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { candidate: line } }));
    }

    /** Gathering ends, as the browser reports it. */
    complete(): void {
        this.iceGatheringState = 'complete';
        this.dispatchEvent(new Event('icegatheringstatechange'));
    }
}

const asClass = (base: typeof StalledGathering) => base as unknown as typeof RTCPeerConnection;
const turnConfig: RTCIceServer[] = [{ urls: [...SAMPLE_TURN.urls], username: SAMPLE_TURN.username, credential: SAMPLE_TURN.credential }];

/** Trystero's offer from `rtcPolyfill`, and the time it was signalled at (null until it is). */
async function offerFrom(rtcPolyfill: typeof RTCPeerConnection) {
    const { default: makePeer } = await importInstalledTrysteroCore<{ default: MakePeer }>('peer.mjs');
    const peer = makePeer(true, { trickleIce: false, turnConfig, rtcPolyfill });
    const started = Date.now();
    const sent: { at: number | null; signal: Signal | undefined } = { at: null, signal: undefined };
    void peer.getOffer().then(signal => {
        sent.at = Date.now() - started;
        sent.signal = signal;
    });
    return { peer, sent };
}

describe('boundIceGathering', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        StalledGathering.built = [];
    });
    afterEach(() => vi.useRealTimers());

    it('sends the offer of a peer whose TURN never answers at the cap, with what it has gathered', async () => {
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(StalledGathering), CAP));
        await vi.advanceTimersByTimeAsync(CAP - 1);
        expect(sent.at).toBeNull();
        await vi.advanceTimersByTimeAsync(1 + AFTER_CAP);
        expect(sent.at).toBeLessThanOrEqual(CAP + AFTER_CAP);
        expect(sent.signal).toEqual({ type: 'offer', sdp: SDP_SO_FAR });
        peer.destroy();
    });

    it('is what does it: unbounded, the same connection waits Trystero’s whole 15 s', async () => {
        const { peer, sent } = await offerFrom(asClass(StalledGathering));
        await vi.advanceTimersByTimeAsync(TRYSTERO_ICE_TIMEOUT_MS - 1);
        expect(sent.at).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        expect(sent.at).toBe(TRYSTERO_ICE_TIMEOUT_MS);
        peer.destroy();
    });

    it('caps an answer the same way', async () => {
        const { default: makePeer } = await importInstalledTrysteroCore<{ default: MakePeer }>('peer.mjs');
        const peer = makePeer(false, { trickleIce: false, turnConfig, rtcPolyfill: boundIceGathering(asClass(StalledGathering), CAP) });
        const answers: Signal[] = [];
        peer.setHandlers({ signal: signal => answers.push(signal) });
        void peer.signal({ type: 'offer', sdp: 'v=0' });
        await vi.advanceTimersByTimeAsync(CAP - 1);
        expect(answers).toEqual([]);
        await vi.advanceTimersByTimeAsync(1 + AFTER_CAP);
        expect(answers).toEqual([{ type: 'answer', sdp: SDP_SO_FAR }]);
        peer.destroy();
    });

    it('sends once gathering ends, with the TCP relay candidate that came after the UDP one', async () => {
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(StalledGathering), CAP));
        const pc = StalledGathering.built[0];
        await vi.advanceTimersByTimeAsync(300);
        pc.relay(UDP_RELAY);
        // Past Trystero's own 150 ms settle, which would have sent without it.
        await vi.advanceTimersByTimeAsync(300);
        pc.relay(TCP_RELAY);
        await vi.advanceTimersByTimeAsync(100);
        expect(sent.at).toBeNull();
        pc.complete();
        await vi.advanceTimersByTimeAsync(0);
        expect(sent.at).toBe(700);
        expect(sent.signal?.sdp).toContain(UDP_RELAY);
        expect(sent.signal?.sdp).toContain(TCP_RELAY);
        peer.destroy();
    });

    it('says nothing once gathering has ended, or the connection has closed', async () => {
        const Bounded = boundIceGathering(asClass(StalledGathering), CAP);
        const ended = new Bounded() as unknown as StalledGathering;
        const closed = new Bounded() as unknown as StalledGathering;
        const ends: string[] = [];
        for (const [name, pc] of [['ended', ended], ['closed', closed]] as const) {
            pc.addEventListener('icecandidate', event => {
                if ((event as RTCPeerConnectionIceEvent).candidate === null) ends.push(name);
            });
            // Not awaited: it resolves when gathering ends or at the cap.
            void (pc as unknown as RTCPeerConnection).setLocalDescription();
        }
        await vi.advanceTimersByTimeAsync(0);
        ended.complete();
        (closed as unknown as RTCPeerConnection).close();
        await vi.advanceTimersByTimeAsync(CAP * 2);
        expect(ends).toEqual([]);
    });
});
