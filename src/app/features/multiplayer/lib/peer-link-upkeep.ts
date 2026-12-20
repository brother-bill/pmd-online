/**
 * Two things a party link needs after it connects that Trystero 0.26 cannot
 * give it (ticket 5337 follow-up, 2026-12-02): a ping that does not wait
 * behind the game's own traffic, and a second look for a better route.
 *
 * Both ride two NEGOTIATED data channels of our own on the same
 * `RTCPeerConnection`, opened by each side once the connection is
 * connected. Negotiated means both sides create the channel with the same
 * id and nothing is signalled for it: the association already exists (it
 * carries Trystero's own "data" channel), so a new SCTP stream costs no
 * renegotiation, and Trystero never sees it (`ondatachannel` does not fire
 * for a negotiated channel).
 *
 * - `pmd-probe` (id `LINK_PROBE_CHANNEL_ID`, unordered, no retransmits): a
 *   ping. Trystero sends every action over ONE ordered channel, so the
 *   game's ping (`rttProbe`) queued behind whatever bulk was in flight: a
 *   44 ms ICE round trip read as a 385 ms ping (launch-day report). SCTP
 *   schedules its streams separately, so a probe on its own stream is not
 *   behind that queue, and the far side echoes it from the channel's own
 *   message handler, before any game code runs. The prober times the echo
 *   on its own clock (`performance.now()`), so two clocks are never
 *   compared.
 * - `pmd-link` (id `LINK_CONTROL_CHANNEL_ID`, ordered, reliable): an ICE
 *   restart's offer and answer.
 *
 * Why the restart goes over the link and not over signaling: Trystero's
 * `peer.signal` drops every offer and answer once its data channel is open
 * (`if (dataChannel?.readyState === "open" && !sdp.sdp?.includes("a=rtpmap"))
 * return;` in `peer.mjs`), and its signal handler drops every message from a
 * peer whose connection is live (`signal-handler.mjs`, `health === "live"`).
 * Its `getOffer(true)` builds a restart offer, but nothing in 0.26 calls it
 * or carries the answer back. What would let Trystero do it itself: a
 * `restartIce(peerId)` on the room that sends the restart offer over the
 * existing channel (as here) or lets a live peer's signals through.
 *
 * The restart (`partyIceRestartAfterMs` after connecting, once per
 * connection, by the side that OFFERED the connection, so two restarts
 * never cross): only when the selected pair is relayed and the
 * configuration allows another route (`iceTransportPolicy` is not
 * `relay`). It offers with `iceRestart: true`, which gathers afresh (the
 * bounded wait in `bounded-ice-gathering.ts` sees the connection is live
 * and waits for gathering to end), and the far side answers. The old pair
 * keeps carrying the party until ICE nominates a new one, and one that ends
 * on the same route changes nothing. An offer the far side does not answer
 * inside `partyIceRestartTimeoutMs` is rolled back, which restores the old
 * ICE credentials. Every step is one `ice-restart` report.
 *
 * The same exchange also runs on demand (`restartIceNow`, whatever the
 * route): the party mesh check (`party-mesh.ts`) asks for it on a link
 * Trystero still lists but that carries no presence, before it closes one.
 *
 * Privacy: the SDP goes only to the peer it describes, over the link the two
 * already share; the reports carry route words and counts only.
 */

import { summarizeLinkStats, type IceRoute, type PeerLinkStats } from './connection-diagnostics';
import { formatRoute } from './observed-peer-connection';

/** The restart's offer and answer. Both sides must use the same id. */
export const LINK_CONTROL_CHANNEL_ID = 1000;
/** The ping. Below 1024, the stream count Chromium negotiates. */
export const LINK_PROBE_CHANNEL_ID = 1001;

export interface LinkUpkeepSink {
    /**
     * One step of an ICE restart, as words and counts; `route` once a restart
     * has read one, and `relayProtocol` when that read named the relay's transport.
     */
    report(pc: RTCPeerConnection, detail: string, route?: IceRoute, relayProtocol?: PeerLinkStats['relayProtocol']): void;
}

export interface LinkUpkeepOptions {
    restartAfterMs: number;
    restartTimeoutMs: number;
    /** How long after a restart's answer the route is read again. */
    restartSettleMs?: number;
    sink?: LinkUpkeepSink;
}

/** A restart's offer or answer on `pmd-link`. */
interface ControlMessage {
    t: 'ice-offer' | 'ice-answer';
    sdp: string;
}

const PROBE_ASK = 'q';
const PROBE_ECHO = 'r';

const clock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function parseControl(data: unknown): ControlMessage | null {
    if (typeof data !== 'string' || data.length > 64 * 1024) return null;
    try {
        const parsed: unknown = JSON.parse(data);
        if (typeof parsed !== 'object' || parsed === null) return null;
        const { t, sdp } = parsed as { t?: unknown; sdp?: unknown };
        if ((t !== 'ice-offer' && t !== 'ice-answer') || typeof sdp !== 'string' || !sdp.startsWith('v=')) return null;
        return { t, sdp };
    } catch {
        return null;
    }
}

/**
 * A round trip on `connection`'s probe channel, in ms, or null: a
 * connection this file did not build, no open probe channel, or no echo
 * inside `timeoutMs`.
 */
export function probeRoundTrip(connection: unknown, timeoutMs: number): Promise<number | null> {
    if (typeof connection !== 'object' || connection === null) return Promise.resolve(null);
    const probe = (connection as { probeRoundTrip?: unknown }).probeRoundTrip;
    if (typeof probe !== 'function') return Promise.resolve(null);
    const result: unknown = probe.call(connection, timeoutMs);
    return result instanceof Promise ? (result as Promise<number | null>) : Promise.resolve(null);
}

/**
 * An ICE restart on `connection` now, over its control channel
 * (`restartIceNow` on the class below). False for a connection this file
 * did not build, or one with nothing to restart over.
 */
export function restartIceNow(connection: unknown): Promise<boolean> {
    if (typeof connection !== 'object' || connection === null) return Promise.resolve(false);
    const restart = (connection as { restartIceNow?: unknown }).restartIceNow;
    if (typeof restart !== 'function') return Promise.resolve(false);
    const result: unknown = restart.call(connection);
    return result instanceof Promise ? (result as Promise<boolean>) : Promise.resolve(false);
}

/**
 * `base` with the probe and restart channels (see the file header). Built
 * outermost, over `boundIceGathering`'s class, so the restart's own
 * `setLocalDescription` gets the bounded wait.
 */
export function upkeepPeerLinks(base: typeof RTCPeerConnection, options: LinkUpkeepOptions): typeof RTCPeerConnection {
    const settleMs = options.restartSettleMs ?? 5_000;
    return class UpkeptPeerConnection extends base {
        /** This side built Trystero's channel, so it offered the connection, and it is the one that restarts. */
        private offeredConnection = false;
        private linkChannelsOpened = false;
        private control: RTCDataChannel | undefined;
        private probe: RTCDataChannel | undefined;
        private probeSeq = 0;
        private readonly pendingProbes = new Map<number, { sentAt: number; resolve: (ms: number | null) => void; timer: ReturnType<typeof setTimeout> }>();
        private restartTimer: ReturnType<typeof setTimeout> | undefined;
        private restartPhase: 'idle' | 'armed' | 'offered' | 'done' = 'idle';
        private answerWaiter: ((sdp: string | null) => void) | undefined;

        constructor(configuration?: RTCConfiguration) {
            super(configuration);
            const onState = () => this.upkeepStateChanged();
            this.addEventListener('connectionstatechange', onState);
            this.addEventListener('iceconnectionstatechange', onState);
        }

        override createDataChannel(label: string, init?: RTCDataChannelInit): RTCDataChannel {
            const channel = super.createDataChannel(label, init);
            if (!init?.negotiated) this.offeredConnection = true;
            return channel;
        }

        override close(): void {
            this.endUpkeep();
            super.close();
        }

        /** One echo on the probe channel, timed here; null if none comes in `timeoutMs`. */
        probeRoundTrip(timeoutMs: number): Promise<number | null> {
            const probe = this.probe;
            if (!probe || probe.readyState !== 'open') return Promise.resolve(null);
            const seq = ++this.probeSeq;
            return new Promise(resolve => {
                const timer = setTimeout(() => {
                    this.pendingProbes.delete(seq);
                    resolve(null);
                }, timeoutMs);
                this.pendingProbes.set(seq, { sentAt: clock(), resolve, timer });
                try {
                    probe.send(`${PROBE_ASK}${seq}`);
                } catch {
                    clearTimeout(timer);
                    this.pendingProbes.delete(seq);
                    resolve(null);
                }
            });
        }

        private upkeepStateChanged(): void {
            const connected = this.connectionState === 'connected'
                || this.iceConnectionState === 'connected' || this.iceConnectionState === 'completed';
            if (this.connectionState === 'closed' || this.connectionState === 'failed') {
                this.endUpkeep();
                return;
            }
            if (!connected || this.linkChannelsOpened) return;
            this.linkChannelsOpened = true;
            this.openLinkChannels();
            if (this.offeredConnection && this.restartPhase === 'idle') {
                this.restartPhase = 'armed';
                this.restartTimer = setTimeout(() => void this.maybeRestart(), options.restartAfterMs);
            }
        }

        private openLinkChannels(): void {
            try {
                this.control = super.createDataChannel('pmd-link', { negotiated: true, id: LINK_CONTROL_CHANNEL_ID });
                this.probe = super.createDataChannel('pmd-probe', {
                    negotiated: true, id: LINK_PROBE_CHANNEL_ID, ordered: false, maxRetransmits: 0,
                });
            } catch {
                // A connection closing under us: no upkeep, the link is going anyway.
                return;
            }
            this.probe.onmessage = event => this.probeMessage(event.data);
            this.control.onmessage = event => void this.controlMessage(event.data);
        }

        private probeMessage(data: unknown): void {
            if (typeof data !== 'string' || data.length > 16) return;
            const seq = Number(data.slice(1));
            if (!Number.isSafeInteger(seq) || seq < 0) return;
            if (data[0] === PROBE_ASK) {
                try {
                    this.probe?.send(`${PROBE_ECHO}${seq}`);
                } catch {
                    // Closing; the prober times out.
                }
                return;
            }
            if (data[0] !== PROBE_ECHO) return;
            const pending = this.pendingProbes.get(seq);
            if (!pending) return;
            this.pendingProbes.delete(seq);
            clearTimeout(pending.timer);
            pending.resolve(Math.max(0, Math.round(clock() - pending.sentAt)));
        }

        private async controlMessage(data: unknown): Promise<void> {
            const message = parseControl(data);
            if (!message) return;
            if (message.t === 'ice-answer') {
                this.answerWaiter?.(message.sdp);
                return;
            }
            // The far side restarts: answer it, unless we are mid-offer ourselves.
            if (this.signalingState !== 'stable') return;
            try {
                await this.setRemoteDescription({ type: 'offer', sdp: message.sdp });
                await this.setLocalDescription();
                const sdp = this.localDescription?.sdp;
                if (!sdp || this.control?.readyState !== 'open') return;
                this.control.send(JSON.stringify({ t: 'ice-answer', sdp } satisfies ControlMessage));
                options.sink?.report(this, 'answered');
            } catch {
                options.sink?.report(this, 'answer failed');
            }
        }

        private async readLink(): Promise<PeerLinkStats | null> {
            try {
                return summarizeLinkStats(await this.getStats());
            } catch {
                return null;
            }
        }

        private async maybeRestart(): Promise<void> {
            this.restartTimer = undefined;
            if (this.restartPhase !== 'armed') return;
            this.restartPhase = 'done';
            if (this.getConfiguration?.().iceTransportPolicy === 'relay') return;
            const before = await this.readLink();
            if (!before || before.route !== 'relayed') return;
            await this.exchangeRestart(before, 'start');
        }

        /**
         * An ICE restart now, whatever the route (`party-mesh.ts`: a link
         * Trystero lists that carries no presence). False when there is
         * nothing to restart over: no open control channel, a restart
         * already in flight, or signaling not stable. True once the offer
         * went and the exchange ran, answered or rolled back.
         */
        async restartIceNow(): Promise<boolean> {
            if (this.restartPhase === 'offered' || this.signalingState !== 'stable' || this.control?.readyState !== 'open') {
                return false;
            }
            clearTimeout(this.restartTimer);
            this.restartTimer = undefined;
            const before = await this.readLink();
            return this.exchangeRestart(before, 'forced');
        }

        /** The offer, the answer and the read after (see the file header). */
        private async exchangeRestart(before: PeerLinkStats | null, why: 'start' | 'forced'): Promise<boolean> {
            if (this.signalingState !== 'stable' || this.control?.readyState !== 'open') return false;
            const from = before ? formatRoute(before) : 'unknown';
            options.sink?.report(this, `${why} from ${from}`, before?.route ?? 'unknown', before?.relayProtocol);
            this.restartPhase = 'offered';
            let answer: string | null = null;
            try {
                const offer = await this.createOffer({ iceRestart: true });
                await this.setLocalDescription(offer);
                const sdp = this.localDescription?.sdp;
                if (!sdp || this.control?.readyState !== 'open') throw new Error('no offer');
                answer = await new Promise<string | null>(resolve => {
                    const timer = setTimeout(() => resolve(null), options.restartTimeoutMs);
                    this.answerWaiter = value => {
                        clearTimeout(timer);
                        resolve(value);
                    };
                    this.control?.send(JSON.stringify({ t: 'ice-offer', sdp } satisfies ControlMessage));
                });
            } catch {
                answer = null;
            } finally {
                this.answerWaiter = undefined;
            }
            if (this.isClosed()) return true;
            if (answer === null) {
                await this.rollBack();
                this.restartPhase = 'done';
                options.sink?.report(this, 'unanswered, rolled back');
                return true;
            }
            try {
                await this.setRemoteDescription({ type: 'answer', sdp: answer });
            } catch {
                await this.rollBack();
                this.restartPhase = 'done';
                options.sink?.report(this, 'answer refused, rolled back');
                return true;
            }
            this.restartPhase = 'done';
            await new Promise(resolve => setTimeout(resolve, settleMs));
            if (this.isClosed()) return true;
            const after = await this.readLink();
            const detail = after ? `${from} → ${formatRoute(after)}` : `${from} → unknown`;
            options.sink?.report(this, detail, after?.route ?? 'unknown', after?.relayProtocol);
            return true;
        }

        /** Read fresh after an await (a narrowed `connectionState` would not be). */
        private isClosed(): boolean {
            return this.connectionState === 'closed';
        }

        private async rollBack(): Promise<void> {
            if (this.signalingState !== 'have-local-offer') return;
            try {
                await this.setLocalDescription({ type: 'rollback' });
            } catch {
                // Nothing to restore: the connection keeps what it has.
            }
        }

        private endUpkeep(): void {
            clearTimeout(this.restartTimer);
            this.restartTimer = undefined;
            this.restartPhase = 'done';
            this.answerWaiter?.(null);
            for (const pending of this.pendingProbes.values()) {
                clearTimeout(pending.timer);
                pending.resolve(null);
            }
            this.pendingProbes.clear();
        }
    };
}
