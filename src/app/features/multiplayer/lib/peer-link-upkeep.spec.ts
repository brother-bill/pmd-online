import { LINK_CONTROL_CHANNEL_ID, LINK_PROBE_CHANNEL_ID, probeRoundTrip, restartIceNow, upkeepPeerLinks } from './peer-link-upkeep';
import { observePeerConnections, sendBacklogBytes, type PeerConnectionSink } from './observed-peer-connection';
import type { IceRoute } from './connection-diagnostics';

/**
 * The link's own upkeep (ticket 5337 follow-up): a ping on a channel the
 * game's queue is not on, and one ICE restart, sent over the link, for a
 * link that stays relayed. Two fake connections stand for the two pages;
 * a negotiated channel on one reaches the channel with the same id on the
 * other, as SCTP streams do.
 */

type CandidateType = 'host' | 'srflx' | 'relay';

class FakeChannel {
    readyState: RTCDataChannelState = 'open';
    bufferedAmount = 0;
    onmessage: ((event: MessageEvent) => void) | null = null;
    readonly sent: string[] = [];
    peer: FakeChannel | null = null;
    /** Set false to stand for an older build that never opens this channel. */
    delivers = true;
    constructor(readonly label: string, readonly init?: RTCDataChannelInit) {}
    send(data: string): void {
        this.sent.push(data);
        const peer = this.peer;
        if (!peer || !this.delivers) return;
        queueMicrotask(() => peer.onmessage?.({ data } as MessageEvent));
    }
    close(): void {
        this.readyState = 'closed';
    }
}

class FakeLink extends EventTarget {
    connectionState: RTCPeerConnectionState = 'new';
    iceConnectionState: RTCIceConnectionState = 'new';
    signalingState: RTCSignalingState = 'stable';
    localDescription: RTCSessionDescriptionInit | null = null;
    remoteDescription: RTCSessionDescriptionInit | null = null;
    readonly channels: FakeChannel[] = [];
    readonly calls: string[] = [];
    route: { local: CandidateType; remote: CandidateType; relayProtocol?: 'udp' | 'tcp' } = { local: 'relay', remote: 'srflx', relayProtocol: 'tcp' };
    /** The route ICE settles on once a restart's answer is applied. */
    nextRoute: FakeLink['route'] | null = null;
    other: FakeLink | null = null;
    private generation = 0;

    constructor(readonly configuration: RTCConfiguration = {}) {
        super();
    }

    createDataChannel(label: string, init?: RTCDataChannelInit): RTCDataChannel {
        const channel = new FakeChannel(label, init);
        this.channels.push(channel);
        const twin = init?.negotiated ? this.other?.channels.find(c => c.init?.id === init.id) : undefined;
        if (twin) {
            twin.peer = channel;
            channel.peer = twin;
        }
        return channel as unknown as RTCDataChannel;
    }

    async createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
        this.calls.push(options?.iceRestart ? 'createOffer(iceRestart)' : 'createOffer');
        return { type: 'offer', sdp: `v=0\r\na=ice-ufrag:gen${++this.generation}` };
    }

    async setLocalDescription(description?: RTCLocalSessionDescriptionInit): Promise<void> {
        const type = description?.type ?? (this.signalingState === 'have-remote-offer' ? 'answer' : 'offer');
        this.calls.push(`setLocalDescription(${type})`);
        if (type === 'rollback') {
            this.signalingState = 'stable';
            this.localDescription = null;
            return;
        }
        this.localDescription = { type, sdp: description?.sdp ?? `v=0\r\na=ice-ufrag:${type}${++this.generation}` };
        this.signalingState = type === 'offer' ? 'have-local-offer' : 'stable';
    }

    async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
        this.calls.push(`setRemoteDescription(${description.type})`);
        this.remoteDescription = description;
        if (description.type === 'answer' && this.nextRoute) this.route = this.nextRoute;
        this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable';
    }

    async getStats(): Promise<unknown[]> {
        return [
            { id: 't', type: 'transport', selectedCandidatePairId: 'p' },
            { id: 'p', type: 'candidate-pair', localCandidateId: 'l', remoteCandidateId: 'r', currentRoundTripTime: 0.044 },
            { id: 'l', type: 'local-candidate', candidateType: this.route.local, protocol: 'udp', relayProtocol: this.route.relayProtocol },
            { id: 'r', type: 'remote-candidate', candidateType: this.route.remote, protocol: 'udp' },
        ];
    }

    getConfiguration(): RTCConfiguration {
        return this.configuration;
    }

    close(): void {
        this.connectionState = 'closed';
    }

    connect(): void {
        this.connectionState = 'connected';
        this.iceConnectionState = 'connected';
        this.dispatchEvent(new Event('connectionstatechange'));
    }
}

const RESTART_AFTER = 20_000;
const RESTART_TIMEOUT = 25_000;
const SETTLE = 5_000;

describe('upkeepPeerLinks', () => {
    let reports: { side: 'offerer' | 'answerer'; detail: string; route?: IceRoute }[];

    /** Two linked pages; `offerer` built Trystero's channel, as `peer.mjs` does on the initiating side. */
    function pair(configuration?: RTCConfiguration) {
        const sides = new Map<object, 'offerer' | 'answerer'>();
        const Upkept = upkeepPeerLinks(FakeLink as unknown as typeof RTCPeerConnection, {
            restartAfterMs: RESTART_AFTER,
            restartTimeoutMs: RESTART_TIMEOUT,
            restartSettleMs: SETTLE,
            sink: { report: (pc, detail, route) => reports.push({ side: sides.get(pc)!, detail, ...(route ? { route } : {}) }) },
        });
        const offerer = new Upkept(configuration) as unknown as FakeLink;
        const answerer = new Upkept(configuration) as unknown as FakeLink;
        sides.set(offerer, 'offerer');
        sides.set(answerer, 'answerer');
        offerer.other = answerer;
        answerer.other = offerer;
        (offerer as unknown as RTCPeerConnection).createDataChannel('data');
        return { offerer, answerer };
    }

    beforeEach(() => {
        reports = [];
    });

    describe('the probe', () => {
        it('opens its two negotiated channels on both sides once connected, and none before', () => {
            const { offerer, answerer } = pair();
            expect(answerer.channels).toEqual([]);
            answerer.connect();
            offerer.connect();
            for (const side of [offerer, answerer]) {
                const own = side.channels.filter(c => c.init?.negotiated);
                expect(own.map(c => [c.label, c.init])).toEqual([
                    ['pmd-link', { negotiated: true, id: LINK_CONTROL_CHANNEL_ID }],
                    ['pmd-probe', { negotiated: true, id: LINK_PROBE_CHANNEL_ID, ordered: false, maxRetransmits: 0 }],
                ]);
            }
        });

        it('is echoed by the far side’s channel handler, and not behind the game channel’s queue', async () => {
            const { offerer, answerer } = pair();
            answerer.connect();
            offerer.connect();
            // Trystero's channel is backed up with a floor snapshot.
            offerer.channels[0]!.bufferedAmount = 512_000;
            const ms = await probeRoundTrip(offerer, 1_000);
            expect(ms).not.toBeNull();
            expect(ms!).toBeLessThan(50);
            expect(answerer.channels.find(c => c.label === 'pmd-probe')!.sent).toEqual(['r1']);
        });

        it('reads null from a far side that never echoes (an older build), and from a connection it did not build', async () => {
            vi.useFakeTimers();
            try {
                const { offerer, answerer } = pair();
                offerer.connect();
                answerer.connect();
                answerer.channels.find(c => c.label === 'pmd-probe')!.delivers = false;
                const probed = probeRoundTrip(offerer, 1_000);
                await vi.advanceTimersByTimeAsync(1_000);
                await expect(probed).resolves.toBeNull();
                await expect(probeRoundTrip({}, 1_000)).resolves.toBeNull();
                await expect(probeRoundTrip(null, 1_000)).resolves.toBeNull();
            } finally {
                vi.useRealTimers();
            }
        });

        it('leaves the backlog the party reads on Trystero’s channel, not on its own', () => {
            const sink: PeerConnectionSink = { gathered: () => undefined, report: () => undefined };
            const Observed = observePeerConnections(FakeLink as unknown as typeof RTCPeerConnection, sink);
            const Upkept = upkeepPeerLinks(Observed, { restartAfterMs: RESTART_AFTER, restartTimeoutMs: RESTART_TIMEOUT });
            const pc = new Upkept() as unknown as FakeLink;
            (pc as unknown as RTCPeerConnection).createDataChannel('data');
            pc.channels[0]!.bufferedAmount = 4_096;
            pc.connect();
            expect(sendBacklogBytes(pc)).toBe(4_096);
        });
    });

    describe('the ICE restart', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        async function connected(configuration?: RTCConfiguration) {
            const link = pair(configuration);
            link.answerer.connect();
            link.offerer.connect();
            await vi.advanceTimersByTimeAsync(0);
            return link;
        }

        it('restarts a link still relayed over TCP once, over the link itself, and reports the route it found', async () => {
            const { offerer, answerer } = await connected();
            offerer.nextRoute = { local: 'srflx', remote: 'srflx' };
            await vi.advanceTimersByTimeAsync(RESTART_AFTER - 1);
            expect(offerer.calls).toEqual([]);
            await vi.advanceTimersByTimeAsync(1);
            expect(offerer.calls).toEqual(['createOffer(iceRestart)', 'setLocalDescription(offer)', 'setRemoteDescription(answer)']);
            expect(answerer.calls).toEqual(['setRemoteDescription(offer)', 'setLocalDescription(answer)']);
            // The SDP went over pmd-link, never through signaling.
            const control = offerer.channels.find(c => c.label === 'pmd-link')!;
            expect(control.sent.map(m => (JSON.parse(m) as { t: string }).t)).toEqual(['ice-offer']);
            await vi.advanceTimersByTimeAsync(SETTLE);
            expect(reports).toEqual([
                { side: 'offerer', detail: 'start from relayed tcp relay↔srflx', route: 'relayed' },
                { side: 'answerer', detail: 'answered' },
                { side: 'offerer', detail: 'relayed tcp relay↔srflx → direct-nat srflx↔srflx', route: 'direct-nat' },
            ]);
            // Once per connection.
            await vi.advanceTimersByTimeAsync(RESTART_AFTER * 3);
            expect(offerer.calls.filter(c => c.startsWith('createOffer'))).toHaveLength(1);
        });

        it('leaves a direct link alone, and never restarts from the answering side', async () => {
            const { offerer, answerer } = pair();
            offerer.route = { local: 'srflx', remote: 'host' };
            answerer.connect();
            offerer.connect();
            await vi.advanceTimersByTimeAsync(RESTART_AFTER * 2);
            expect(offerer.calls).toEqual([]);
            expect(answerer.calls).toEqual([]);
            expect(reports).toEqual([]);
        });

        it('does not restart where nothing but a relay is allowed', async () => {
            const { offerer } = await connected({ iceTransportPolicy: 'relay' });
            await vi.advanceTimersByTimeAsync(RESTART_AFTER * 2);
            expect(offerer.calls).toEqual([]);
        });

        it('rolls the offer back when the far side never answers, and the link keeps what it had', async () => {
            const { offerer, answerer } = await connected();
            offerer.channels.find(c => c.label === 'pmd-link')!.delivers = false;
            await vi.advanceTimersByTimeAsync(RESTART_AFTER);
            expect(offerer.signalingState).toBe('have-local-offer');
            await vi.advanceTimersByTimeAsync(RESTART_TIMEOUT);
            expect(offerer.calls).toEqual(['createOffer(iceRestart)', 'setLocalDescription(offer)', 'setLocalDescription(rollback)']);
            expect(offerer.signalingState).toBe('stable');
            expect(answerer.calls).toEqual([]);
            expect(reports.map(r => r.detail)).toEqual(['start from relayed tcp relay↔srflx', 'unanswered, rolled back']);
        });

        it('restarts on demand whatever the route, from either side (the party mesh check)', async () => {
            const { offerer, answerer } = pair();
            // A direct link, restarted by the side that did not offer it.
            answerer.route = { local: 'host', remote: 'host' };
            answerer.connect();
            offerer.connect();
            await vi.advanceTimersByTimeAsync(0);
            const started = restartIceNow(answerer);
            await vi.advanceTimersByTimeAsync(SETTLE);
            await expect(started).resolves.toBe(true);
            expect(answerer.calls).toEqual(['createOffer(iceRestart)', 'setLocalDescription(offer)', 'setRemoteDescription(answer)']);
            expect(offerer.calls).toEqual(['setRemoteDescription(offer)', 'setLocalDescription(answer)']);
            expect(reports.map(r => r.detail)).toEqual([
                'forced from direct-lan host↔host', 'answered', 'direct-lan host↔host → direct-lan host↔host',
            ]);
        });

        it('a restart on demand stands in for the armed once-per-connection one', async () => {
            const { offerer } = await connected();
            const started = restartIceNow(offerer);
            await vi.advanceTimersByTimeAsync(SETTLE);
            await expect(started).resolves.toBe(true);
            await vi.advanceTimersByTimeAsync(RESTART_AFTER * 2);
            expect(offerer.calls.filter(c => c.startsWith('createOffer'))).toEqual(['createOffer(iceRestart)']);
        });

        it('has nothing to restart over before the link’s channels open, or on a connection it did not build', async () => {
            const { offerer } = pair();
            await expect(restartIceNow(offerer)).resolves.toBe(false);
            await expect(restartIceNow({})).resolves.toBe(false);
            await expect(restartIceNow(undefined)).resolves.toBe(false);
            expect(offerer.calls).toEqual([]);
        });

        it('stops when the connection closes before its time', async () => {
            const { offerer } = await connected();
            (offerer as unknown as RTCPeerConnection).close();
            offerer.dispatchEvent(new Event('connectionstatechange'));
            await vi.advanceTimersByTimeAsync(RESTART_AFTER * 2);
            expect(offerer.calls).toEqual([]);
        });
    });
});
