import { GatheredSet, boundIceGathering, splitCandidates } from './bounded-ice-gathering';
import { BALANCE } from '../../../shared/config/balance.config';
import { SAMPLE_TURN } from '../../../../testing/turn-credentials.fixture';
import { importInstalledTrysteroCore } from '../../../../testing/installed-trystero';

/**
 * The cap on a party offer's or answer's wait for its candidates, against
 * the installed Trystero's own `peer.mjs`: its `waitForIceGathering` is what
 * would otherwise hold a description for 15 s on a network where TURN never
 * answers (production's TURN is 3478 over UDP and TCP, nothing on 443).
 */

const CAP = BALANCE.partyIceGatherCapMs;
const BACKSTOP = BALANCE.partyIceGatherBackstopMs;
const BOUNDS = { capMs: CAP, backstopMs: BACKSTOP };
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
/** What a loaded page has gathered at the cap: its host line only, no srflx or relay yet. */
const HOST_SO_FAR = [
    'v=0',
    'a=ice-ufrag:abcd',
    'a=candidate:1 1 udp 2113937151 1f0c2d3e.local 50000 typ host generation 0',
].join('\r\n');
const UDP_RELAY = 'candidate:3 1 udp 50340095 203.0.113.10 60000 typ relay raddr 203.0.113.21 rport 50000 generation 0';
const TCP_RELAY = 'candidate:4 1 udp 16785407 203.0.113.10 60002 typ relay raddr 203.0.113.21 rport 50001 generation 0';

/** The far page's offer: one data-channel section, its candidates gathered. */
const OFFER_HOST = 'candidate:5 1 udp 2113937151 9a8b7c6d.local 51000 typ host generation 0';
const OFFER_SRFLX = 'candidate:6 1 udp 1677729535 203.0.113.22 51000 typ srflx raddr 0.0.0.0 rport 0 generation 0';
const OFFER = [
    'v=0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    `a=${OFFER_HOST}`,
    `a=${OFFER_SRFLX}`,
    'a=end-of-candidates',
    'a=ice-ufrag:wxyz',
    'a=mid:0',
].join('\r\n');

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
    /** Every candidate handed to `addIceCandidate`, in order. */
    added: RTCIceCandidateInit[] = [];

    constructor(readonly configuration?: RTCConfiguration) {
        super();
        StalledGathering.built.push(this);
    }

    createDataChannel(): RTCDataChannel {
        return { readyState: 'connecting', close: () => undefined } as unknown as RTCDataChannel;
    }

    async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
        this.remoteDescription = description;
        this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable';
    }

    async setLocalDescription(): Promise<void> {
        const type = this.signalingState === 'have-remote-offer' ? 'answer' : 'offer';
        this.localDescription = { type, sdp: SDP_SO_FAR };
        this.signalingState = type === 'answer' ? 'stable' : 'have-local-offer';
        this.iceGatheringState = 'gathering';
        this.dispatchEvent(new Event('icegatheringstatechange'));
    }

    async addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
        if (candidate) this.added.push(candidate);
    }

    getSenders(): RTCRtpSender[] {
        return [];
    }

    getConfiguration(): RTCConfiguration {
        return this.configuration ?? {};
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

/** The same connection, slower: at the cap it has gathered only its host candidate. */
class SlowGathering extends StalledGathering {
    override async setLocalDescription(): Promise<void> {
        await super.setLocalDescription();
        this.localDescription = { ...this.localDescription!, sdp: HOST_SO_FAR };
    }
}

const asClass = (base: typeof StalledGathering) => base as unknown as typeof RTCPeerConnection;
const turnConfig: RTCIceServer[] = [{ urls: [...SAMPLE_TURN.urls], username: SAMPLE_TURN.username, credential: SAMPLE_TURN.credential }];

/** A Trystero answerer on `rtcPolyfill`, handed `OFFER`, and the answers it signals. */
async function answererOf(rtcPolyfill: typeof RTCPeerConnection) {
    const { default: makePeer } = await importInstalledTrysteroCore<{ default: MakePeer }>('peer.mjs');
    const peer = makePeer(false, { trickleIce: false, turnConfig, rtcPolyfill });
    const answers: Signal[] = [];
    peer.setHandlers({ signal: signal => answers.push(signal) });
    void peer.signal({ type: 'offer', sdp: OFFER });
    await vi.advanceTimersByTimeAsync(0);
    return { peer, answers, pc: StalledGathering.built[0] };
}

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
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(StalledGathering), BOUNDS));
        await vi.advanceTimersByTimeAsync(CAP - 1);
        expect(sent.at).toBeNull();
        await vi.advanceTimersByTimeAsync(1 + AFTER_CAP);
        expect(sent.at).toBeLessThanOrEqual(CAP + AFTER_CAP);
        expect(sent.signal).toEqual({ type: 'offer', sdp: SDP_SO_FAR });
        peer.destroy();
    });

    it('does not send at the cap with nothing another network can reach: the first relay candidate goes with it', async () => {
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(SlowGathering), BOUNDS));
        const pc = StalledGathering.built[0];
        await vi.advanceTimersByTimeAsync(CAP + AFTER_CAP + 2_000);
        expect(sent.at).toBeNull();
        const gatheredAt = CAP + AFTER_CAP + 2_000;
        pc.relay(UDP_RELAY);
        await vi.advanceTimersByTimeAsync(AFTER_CAP);
        expect(sent.at).toBeGreaterThanOrEqual(gatheredAt);
        expect(sent.at).toBeLessThanOrEqual(gatheredAt + AFTER_CAP);
        expect(sent.signal?.sdp).toContain(UDP_RELAY);
        peer.destroy();
    });

    it('answers the same way: no answer without a routable candidate in it', async () => {
        const { peer, answers, pc } = await answererOf(boundIceGathering(asClass(SlowGathering), BOUNDS));
        await vi.advanceTimersByTimeAsync(CAP + AFTER_CAP + 1_000);
        expect(answers).toEqual([]);
        // The offer's candidates still wait with the answer.
        expect(pc.added).toEqual([]);
        pc.relay(UDP_RELAY);
        await vi.advanceTimersByTimeAsync(AFTER_CAP);
        expect(answers).toHaveLength(1);
        expect(answers[0]!.sdp).toContain(UDP_RELAY);
        expect(pc.added.map(candidate => candidate.candidate)).toEqual([OFFER_HOST, OFFER_SRFLX]);
        peer.destroy();
    });

    it('sends with what it has at the backstop when nothing routable is ever gathered, still before Trystero’s 15 s', async () => {
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(SlowGathering), BOUNDS));
        await vi.advanceTimersByTimeAsync(BACKSTOP - 1);
        expect(sent.at).toBeNull();
        await vi.advanceTimersByTimeAsync(1 + AFTER_CAP);
        expect(sent.at).toBe(BACKSTOP + AFTER_CAP);
        expect(sent.signal).toEqual({ type: 'offer', sdp: HOST_SO_FAR });
        expect(BACKSTOP).toBeLessThan(TRYSTERO_ICE_TIMEOUT_MS);
        peer.destroy();
    });

    it('takes a host candidate as routable only on a connection with no STUN or TURN server', async () => {
        const Bounded = boundIceGathering(asClass(SlowGathering), BOUNDS);
        const waits = { none: new Bounded({ iceServers: [] }), stun: new Bounded({ iceServers: [{ urls: 'stun:stun.example.org' }] }) };
        const done: string[] = [];
        for (const [name, pc] of Object.entries(waits)) {
            void pc.setLocalDescription().then(() => done.push(name));
        }
        await vi.advanceTimersByTimeAsync(CAP);
        expect(done).toEqual(['none']);
        for (const pc of Object.values(waits)) pc.close();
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
        const peer = makePeer(false, { trickleIce: false, turnConfig, rtcPolyfill: boundIceGathering(asClass(StalledGathering), BOUNDS) });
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
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(StalledGathering), BOUNDS));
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
        const Bounded = boundIceGathering(asClass(StalledGathering), BOUNDS);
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
    it('checks nothing while it gathers for its answer: the offer goes in without its candidates, and they follow the answer', async () => {
        const { peer, answers, pc } = await answererOf(boundIceGathering(asClass(StalledGathering), BOUNDS));
        expect(pc.remoteDescription?.sdp).not.toContain('a=candidate:');
        expect(pc.remoteDescription?.sdp).not.toContain('a=end-of-candidates');
        expect(pc.remoteDescription?.sdp).toContain('a=mid:0');
        await vi.advanceTimersByTimeAsync(500);
        expect(pc.added).toEqual([]);
        pc.complete();
        await vi.advanceTimersByTimeAsync(0);
        expect(answers).toEqual([{ type: 'answer', sdp: SDP_SO_FAR }]);
        expect(pc.added).toEqual([
            { candidate: OFFER_HOST, sdpMLineIndex: 0, sdpMid: '0' },
            { candidate: OFFER_SRFLX, sdpMLineIndex: 0, sdpMid: '0' },
        ]);
        peer.destroy();
    });

    it('holds them until the cap when gathering never ends', async () => {
        const { peer, pc } = await answererOf(boundIceGathering(asClass(StalledGathering), BOUNDS));
        await vi.advanceTimersByTimeAsync(CAP - 1);
        expect(pc.added).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(pc.added.map(candidate => candidate.candidate)).toEqual([OFFER_HOST, OFFER_SRFLX]);
        peer.destroy();
    });

    it('holds a candidate a trickling peer sends meanwhile with them', async () => {
        const { peer, pc } = await answererOf(boundIceGathering(asClass(StalledGathering), BOUNDS));
        const trickled = { candidate: UDP_RELAY.replace('203.0.113.21', '203.0.113.22'), sdpMid: '0', sdpMLineIndex: 0 };
        await peer.signal({ type: 'candidate', sdp: JSON.stringify(trickled) });
        expect(pc.added).toEqual([]);
        pc.complete();
        await vi.advanceTimersByTimeAsync(0);
        expect(pc.added.map(candidate => candidate.candidate)).toEqual([OFFER_HOST, OFFER_SRFLX, trickled.candidate]);
        // Once the answer is out, a candidate goes straight in.
        const later = { ...trickled, candidate: TCP_RELAY };
        await peer.signal({ type: 'candidate', sdp: JSON.stringify(later) });
        expect(pc.added.at(-1)?.candidate).toBe(TCP_RELAY);
        peer.destroy();
    });

    it('is what does it: unbounded, the answerer is handed the offer’s candidates at once', async () => {
        const { peer, pc } = await answererOf(asClass(StalledGathering));
        expect(pc.remoteDescription?.sdp).toBe(OFFER);
        peer.destroy();
    });

    it('leaves the offering side’s remote answer whole', async () => {
        const Bounded = boundIceGathering(asClass(StalledGathering), BOUNDS);
        const pc = new Bounded() as unknown as StalledGathering;
        const answer = { type: 'answer' as const, sdp: OFFER };
        await (pc as unknown as RTCPeerConnection).setRemoteDescription(answer);
        expect(pc.remoteDescription).toEqual(answer);
    });
});

/** A relay candidate as the browser reports it: its line, and the protocol it reached TURN by. */
function relayEvent(pc: StalledGathering, line: string, relayProtocol: 'udp' | 'tcp'): void {
    pc.localDescription = { ...pc.localDescription!, sdp: `${pc.localDescription!.sdp}\r\na=${line}` };
    pc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: { candidate: line, relayProtocol } }));
}

describe('boundIceGathering, adaptive cap (2026-12-02)', () => {
    const EXTENDED = BALANCE.partyIceGatherExtendedCapMs;
    const ADAPTIVE = { capMs: CAP, extendedCapMs: EXTENDED, backstopMs: BACKSTOP };

    beforeEach(() => {
        vi.useFakeTimers();
        StalledGathering.built = [];
    });
    afterEach(() => vi.useRealTimers());

    it('does not cut off a UDP relay that is still coming: a srflx and a TCP relay at the cap wait for it', async () => {
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(StalledGathering), ADAPTIVE));
        const pc = StalledGathering.built[0];
        await vi.advanceTimersByTimeAsync(300);
        relayEvent(pc, TCP_RELAY, 'tcp');
        await vi.advanceTimersByTimeAsync(CAP + 500);
        // The old fixed cap would have sent here, with no UDP relay in it.
        expect(sent.at).toBeNull();
        relayEvent(pc, UDP_RELAY, 'udp');
        await vi.advanceTimersByTimeAsync(AFTER_CAP);
        expect(sent.at).toBeGreaterThanOrEqual(300 + CAP + 500);
        expect(sent.at).toBeLessThanOrEqual(300 + CAP + 500 + AFTER_CAP);
        expect(sent.signal?.sdp).toContain(UDP_RELAY);
        expect(sent.signal?.sdp).toContain(TCP_RELAY);
        peer.destroy();
    });

    it('sends at the cap once the set is complete: a srflx and a UDP relay', async () => {
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(StalledGathering), ADAPTIVE));
        const pc = StalledGathering.built[0];
        relayEvent(pc, UDP_RELAY, 'udp');
        await vi.advanceTimersByTimeAsync(CAP + AFTER_CAP);
        expect(sent.at).toBe(CAP + AFTER_CAP);
        peer.destroy();
    });

    it('goes with what it has at the extended cap when the UDP relay never comes (TURN over UDP blocked)', async () => {
        const { peer, sent } = await offerFrom(boundIceGathering(asClass(StalledGathering), ADAPTIVE));
        const pc = StalledGathering.built[0];
        relayEvent(pc, TCP_RELAY, 'tcp');
        await vi.advanceTimersByTimeAsync(EXTENDED - 1);
        expect(sent.at).toBeNull();
        await vi.advanceTimersByTimeAsync(1 + AFTER_CAP);
        expect(sent.at).toBe(EXTENDED + AFTER_CAP);
        expect(EXTENDED).toBeLessThan(BACKSTOP);
        peer.destroy();
    });

    it('answers by the same rule', async () => {
        const { peer, answers, pc } = await answererOf(boundIceGathering(asClass(StalledGathering), ADAPTIVE));
        await vi.advanceTimersByTimeAsync(CAP + AFTER_CAP);
        expect(answers).toEqual([]);
        relayEvent(pc, UDP_RELAY, 'udp');
        await vi.advanceTimersByTimeAsync(AFTER_CAP);
        expect(answers).toHaveLength(1);
        peer.destroy();
    });

    it('waits out gathering, to the backstop, on a connection that is already connected (an ICE restart)', async () => {
        const Bounded = boundIceGathering(asClass(StalledGathering), ADAPTIVE);
        const pc = new Bounded() as unknown as StalledGathering;
        pc.iceConnectionState = 'connected';
        let done: number | null = null;
        void (pc as unknown as RTCPeerConnection).setLocalDescription().then(() => { done = Date.now(); });
        const started = Date.now();
        relayEvent(pc, UDP_RELAY, 'udp');
        await vi.advanceTimersByTimeAsync(EXTENDED + 1);
        expect(done).toBeNull();
        await vi.advanceTimersByTimeAsync(BACKSTOP - EXTENDED);
        expect(done! - started).toBe(BACKSTOP);
        pc.close();
    });
});

describe('GatheredSet', () => {
    const both: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: [...SAMPLE_TURN.urls] }] };
    const SRFLX_V4 = 'candidate:2 1 udp 1677729535 203.0.113.21 50000 typ srflx raddr 0.0.0.0 rport 0 generation 0';
    const SRFLX_V6 = 'candidate:7 1 udp 1677724415 2001:db8::21 50010 typ srflx raddr :: rport 0 generation 0';
    const HOST_V6 = 'candidate:8 1 udp 2122262783 2001:db8::21 50010 typ host generation 0';

    it('is complete with a srflx and a UDP relay, and not with a TCP one', () => {
        const set = new GatheredSet(both);
        set.add(SRFLX_V4);
        set.add(TCP_RELAY, 'tcp');
        expect(set.routable()).toBe(true);
        expect(set.complete()).toBe(false);
        set.add(UDP_RELAY, 'udp');
        expect(set.complete()).toBe(true);
    });

    it('waits for an IPv6 srflx once the device has shown an IPv6 address (a DS-Lite home connects directly only there)', () => {
        const set = new GatheredSet(both);
        set.add(SRFLX_V4);
        set.add(UDP_RELAY, 'udp');
        set.add(HOST_V6);
        expect(set.complete()).toBe(false);
        set.add(SRFLX_V6);
        expect(set.complete()).toBe(true);
    });

    it('asks for no UDP relay when TURN is TCP only, and no srflx under a relay-only policy', () => {
        const tcpOnly = new GatheredSet({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'turn:turn.example:3478?transport=tcp' }] });
        tcpOnly.add(SRFLX_V4);
        expect(tcpOnly.complete()).toBe(true);
        const relayOnly = new GatheredSet({ ...both, iceTransportPolicy: 'relay' });
        relayOnly.add(UDP_RELAY, 'udp');
        expect(relayOnly.complete()).toBe(true);
    });

    it('takes a description’s relay line at the protocol its event named', () => {
        const set = new GatheredSet(both);
        set.add(SRFLX_V4);
        set.add(TCP_RELAY, 'tcp');
        set.addDescription(`v=0\r\na=${TCP_RELAY}`);
        expect(set.complete()).toBe(false);
    });
});

describe('splitCandidates', () => {
    it('takes each candidate line out with its section’s index and mid, and keeps every other line', () => {
        const sdp = [
            'v=0',
            'm=audio 9 UDP/TLS/RTP/SAVPF 111',
            'a=mid:a',
            `a=${OFFER_HOST}`,
            'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
            `a=${OFFER_SRFLX}`,
            'a=end-of-candidates',
            'a=mid:d',
        ].join('\n');
        expect(splitCandidates(sdp)).toEqual({
            sdp: ['v=0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'a=mid:a', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'a=mid:d'].join('\n'),
            candidates: [
                { candidate: OFFER_HOST, sdpMLineIndex: 0, sdpMid: 'a' },
                { candidate: OFFER_SRFLX, sdpMLineIndex: 1, sdpMid: 'd' },
            ],
        });
    });

    it('gives a section without a mid a null one', () => {
        expect(splitCandidates(['v=0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', `a=${OFFER_HOST}`].join('\r\n')).candidates)
            .toEqual([{ candidate: OFFER_HOST, sdpMLineIndex: 0, sdpMid: null }]);
    });
});

describe('a restart waits for its own gathering', () => {
    /** A browser on a restart: `complete` still stands from the last round when the description is set. */
    class Restarting extends StalledGathering {
        generation = 0;
        override async setLocalDescription(): Promise<void> {
            this.localDescription = { type: 'offer', sdp: `v=0\r\na=ice-ufrag:gen${++this.generation}` };
        }
    }

    it('not for the `complete` left over from the round before', async () => {
        const Bounded = boundIceGathering(asClass(Restarting as unknown as typeof StalledGathering), BOUNDS);
        const pc = new Bounded() as unknown as Restarting;
        const first = pc.setLocalDescription();
        pc.complete();
        await first;

        let sent = false;
        const restart = pc.setLocalDescription().then(() => { sent = true; });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(pc.iceGatheringState).toBe('complete');
        expect(sent).toBe(false);
        pc.complete();
        await restart;
        expect(sent).toBe(true);
    });
});
