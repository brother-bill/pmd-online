import {
    LINK_CONTROL_CHANNEL_ID, LINK_PROBE_CHANNEL_ID, probeRoundTrip, restartIceNow, upkeepPeerLinks,
    type LinkDropRestartEvent, type LinkUpkeepOptions,
} from './peer-link-upkeep';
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

    /** ICE moves first and the connection's state after it, as Chromium fires them. */
    setIce(ice: RTCIceConnectionState, connection: RTCPeerConnectionState): void {
        this.iceConnectionState = ice;
        this.dispatchEvent(new Event('iceconnectionstatechange'));
        this.connectionState = connection;
        this.dispatchEvent(new Event('connectionstatechange'));
    }
}

/**
 * Trystero 0.27's close on a link state (`peer.mjs`, `handleConnectionStateChange`),
 * installed the way it installs it: assigned to `onconnectionstatechange` and
 * added again for ICE. `failed` closes at once; `disconnected` closes 5 s
 * later if the link still reads it; `checking` or `connected` clears that.
 */
function trysteroClose(pc: FakeLink): { closedAt: () => number | null; calls: () => number } {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closedAt: number | null = null;
    let calls = 0;
    const disconnected = () => pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected';
    const handle = (): void => {
        calls += 1;
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.iceConnectionState === 'failed') {
            closedAt ??= Date.now();
            return;
        }
        if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'checking') {
            if (timer) clearTimeout(timer);
            timer = null;
            return;
        }
        if (disconnected() && !timer) {
            timer = setTimeout(() => {
                timer = null;
                if (disconnected()) closedAt ??= Date.now();
            }, 5_000);
        }
    };
    (pc as unknown as RTCPeerConnection).onconnectionstatechange = handle;
    pc.addEventListener('iceconnectionstatechange', handle);
    return { closedAt: () => closedAt, calls: () => calls };
}

const RESTART_AFTER = 20_000;
const RESTART_TIMEOUT = 25_000;
const SETTLE = 5_000;

describe('upkeepPeerLinks', () => {
    let reports: { side: 'offerer' | 'answerer'; detail: string; route?: IceRoute }[];
    let drops: { side: 'offerer' | 'answerer'; event: LinkDropRestartEvent }[];

    /** Two linked pages; `offerer` built Trystero's channel, as `peer.mjs` does on the initiating side. */
    function pair(configuration?: RTCConfiguration, extra: Partial<LinkUpkeepOptions> = {}) {
        const sides = new Map<object, 'offerer' | 'answerer'>();
        const Upkept = upkeepPeerLinks(FakeLink as unknown as typeof RTCPeerConnection, {
            restartAfterMs: RESTART_AFTER,
            restartTimeoutMs: RESTART_TIMEOUT,
            restartSettleMs: SETTLE,
            sink: {
                report: (pc, detail, route) => reports.push({ side: sides.get(pc)!, detail, ...(route ? { route } : {}) }),
                dropRestart: (pc, event) => drops.push({ side: sides.get(pc)!, event }),
            },
            ...extra,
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
        drops = [];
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

        it.each(['offerer', 'answerer'] as const)('never restarts, on its own or on demand, with Firefox as the %s', async firefoxSide => {
            const link = pair();
            const sdp = 'v=0\r\no=mozilla...THIS_IS_SDPARTA-99.0 1 0 IN IP4 0.0.0.0';
            const other = link[firefoxSide === 'offerer' ? 'answerer' : 'offerer'];
            link[firefoxSide].localDescription = { type: 'offer', sdp };
            await (other as unknown as RTCPeerConnection).setRemoteDescription({ type: 'answer', sdp });
            // Chromium keeps the far description under its own origin line.
            other.remoteDescription = { type: 'answer', sdp: 'v=0\r\no=- 1 0 IN IP4 127.0.0.1' };
            other.calls.length = 0;
            link.answerer.connect();
            link.offerer.connect();
            await vi.advanceTimersByTimeAsync(RESTART_AFTER * 2);
            await expect(restartIceNow(link.offerer)).resolves.toBe(false);
            await expect(restartIceNow(link.answerer)).resolves.toBe(false);
            expect([...link.offerer.calls, ...link.answerer.calls]).toEqual([]);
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
    describe('the restart when a link drops (doc 49 §7.2 item 5)', () => {
        const DROP_TIMEOUT = 6_000;
        const DROP_HOLD = 8_000;
        const DROP = { dropRestartTimeoutMs: DROP_TIMEOUT, dropRestartHoldMs: DROP_HOLD };

        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        /** A connected pair, a relay-free direct one, each with Trystero's close installed. */
        async function dropPair(extra: Partial<LinkUpkeepOptions> = DROP) {
            const link = pair(undefined, extra);
            link.offerer.route = { local: 'srflx', remote: 'srflx' };
            link.answerer.route = { local: 'srflx', remote: 'srflx' };
            const closes = { offerer: trysteroClose(link.offerer), answerer: trysteroClose(link.answerer) };
            link.answerer.connect();
            link.offerer.connect();
            await vi.advanceTimersByTimeAsync(0);
            return { ...link, closes, start: Date.now() };
        }

        it('restarts at once over the link, holds Trystero’s 5 s close meanwhile, and reports the link held', async () => {
            const { offerer, answerer, closes, start } = await dropPair();
            offerer.nextRoute = { local: 'relay', remote: 'srflx', relayProtocol: 'udp' };
            offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(0);
            expect(offerer.calls).toEqual(['createOffer(iceRestart)', 'setLocalDescription(offer)', 'setRemoteDescription(answer)']);
            expect(answerer.calls).toEqual(['setRemoteDescription(offer)', 'setLocalDescription(answer)']);
            expect(drops).toEqual([{ side: 'offerer', event: { kind: 'tried', by: 'offer' } }]);
            // The answer is in: the hold has ended and Trystero has seen the state as it is.
            await vi.advanceTimersByTimeAsync(3_000);
            offerer.setIce('checking', 'connecting');
            await vi.advanceTimersByTimeAsync(1_000);
            offerer.setIce('connected', 'connected');
            await vi.advanceTimersByTimeAsync(10_000);
            expect(closes.offerer.closedAt()).toBeNull();
            expect(drops.at(-1)).toEqual({ side: 'offerer', event: { kind: 'held', downMs: 4_000 } });
            expect(reports.map(r => r.detail)).toEqual([
                'dropped from direct-nat srflx↔srflx', 'answered', 'direct-nat srflx↔srflx → relayed udp relay↔srflx',
            ]);
            expect(Date.now() - start).toBeGreaterThan(5_000);
        });

        it('keeps the close held while the offer waits for its answer, and lets Trystero close a link that never answers', async () => {
            const { offerer, closes, start } = await dropPair();
            offerer.channels.find(c => c.label === 'pmd-link')!.delivers = false;
            offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(5_000);
            // Trystero alone would have closed it by now.
            expect(closes.offerer.closedAt()).toBeNull();
            await vi.advanceTimersByTimeAsync(DROP_TIMEOUT - 5_000);
            expect(offerer.calls).toEqual(['createOffer(iceRestart)', 'setLocalDescription(offer)', 'setLocalDescription(rollback)']);
            expect(reports.map(r => r.detail)).toEqual(['dropped from direct-nat srflx↔srflx', 'unanswered, rolled back']);
            // Shown the `disconnected` it was kept from, Trystero runs its own 5 s from there.
            await vi.advanceTimersByTimeAsync(5_000);
            expect(closes.offerer.closedAt()! - start).toBe(DROP_TIMEOUT + 5_000);
            expect(drops).toEqual([{ side: 'offerer', event: { kind: 'tried', by: 'offer' } }]);
        });

        it('has the answering side ask, and the offering side restart for it', async () => {
            const { offerer, answerer, closes } = await dropPair();
            answerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(0);
            const control = answerer.channels.find(c => c.label === 'pmd-link')!;
            expect(control.sent.map(m => (JSON.parse(m) as { t: string }).t)).toEqual(['ice-ask', 'ice-answer']);
            // Only the offering side ever offers, so two restarts never cross.
            expect(answerer.calls).toEqual(['setRemoteDescription(offer)', 'setLocalDescription(answer)']);
            expect(offerer.calls).toEqual(['createOffer(iceRestart)', 'setLocalDescription(offer)', 'setRemoteDescription(answer)']);
            expect(drops).toEqual([
                { side: 'answerer', event: { kind: 'tried', by: 'ask' } },
                { side: 'offerer', event: { kind: 'tried', by: 'offer' } },
            ]);
            answerer.setIce('connected', 'connected');
            await vi.advanceTimersByTimeAsync(10_000);
            expect(closes.answerer.closedAt()).toBeNull();
            expect(drops.at(-1)).toEqual({ side: 'answerer', event: { kind: 'held', downMs: 0 } });
        });

        it('holds an asker no longer than its bound when the far side never answers the ask (an older build)', async () => {
            const { offerer, answerer, closes, start } = await dropPair();
            answerer.channels.find(c => c.label === 'pmd-link')!.delivers = false;
            answerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(DROP_HOLD + 5_000);
            expect(offerer.calls).toEqual([]);
            expect(closes.answerer.closedAt()! - start).toBe(DROP_HOLD + 5_000);
        });

        it('never holds a failure: Trystero closes on ICE failed at once', async () => {
            const { offerer, closes, start } = await dropPair();
            offerer.channels.find(c => c.label === 'pmd-link')!.delivers = false;
            offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(2_000);
            offerer.setIce('failed', 'failed');
            await vi.advanceTimersByTimeAsync(0);
            expect(closes.offerer.closedAt()! - start).toBe(2_000);
        });

        it('keeps only Trystero’s handler from the drop: every other listener hears it as it comes', async () => {
            const { offerer, closes } = await dropPair();
            offerer.channels.find(c => c.label === 'pmd-link')!.delivers = false;
            const heard: string[] = [];
            offerer.addEventListener('iceconnectionstatechange', () => heard.push(offerer.iceConnectionState));
            const before = closes.offerer.calls();
            offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(1_000);
            expect(heard).toEqual(['disconnected']);
            expect(closes.offerer.calls()).toBe(before);
            expect((offerer as unknown as RTCPeerConnection).onconnectionstatechange).toBeTypeOf('function');
        });

        it('restarts once per drop, and again on a later drop after the link came back', async () => {
            const { offerer } = await dropPair();
            offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(0);
            offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(1_000);
            offerer.setIce('connected', 'connected');
            await vi.advanceTimersByTimeAsync(SETTLE + DROP_TIMEOUT);
            offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(0);
            expect(offerer.calls.filter(c => c.startsWith('createOffer'))).toHaveLength(2);
        });

        it('does nothing on a drop with Firefox at the far end, whichever side sees it', async () => {
            const { offerer, answerer } = await dropPair();
            const sdp = 'v=0\r\no=mozilla...THIS_IS_SDPARTA-99.0 1 0 IN IP4 0.0.0.0';
            answerer.localDescription = { type: 'answer', sdp };
            await (offerer as unknown as RTCPeerConnection).setRemoteDescription({ type: 'answer', sdp });
            offerer.calls.length = 0;
            for (const side of [offerer, answerer]) {
                side.iceConnectionState = 'disconnected';
                side.dispatchEvent(new Event('iceconnectionstatechange'));
            }
            await vi.advanceTimersByTimeAsync(DROP_TIMEOUT);
            expect(drops).toEqual([]);
            expect([...offerer.calls, ...answerer.calls]).toEqual([]);
        });

        it('does nothing on a drop without the option: Trystero closes at 5 s as before', async () => {
            const { offerer, closes, start } = await dropPair({});
            offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(5_000);
            expect(offerer.calls).toEqual([]);
            expect(closes.offerer.closedAt()! - start).toBe(5_000);
            expect(drops).toEqual([]);
        });

        it('restarts a dropped relayed link too, and where nothing but a relay is allowed', async () => {
            const link = pair({ iceTransportPolicy: 'relay' }, DROP);
            link.answerer.connect();
            link.offerer.connect();
            await vi.advanceTimersByTimeAsync(0);
            link.offerer.setIce('disconnected', 'disconnected');
            await vi.advanceTimersByTimeAsync(0);
            expect(link.offerer.calls).toEqual(['createOffer(iceRestart)', 'setLocalDescription(offer)', 'setRemoteDescription(answer)']);
            expect(reports[0]).toEqual({ side: 'offerer', detail: 'dropped from relayed tcp relay↔srflx', route: 'relayed' });
        });
    });
});
