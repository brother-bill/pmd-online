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
 * And it runs when the link DROPS (doc 49 §7.2 item 5, the 2026-12-19 read): the moment
 * ICE reads `disconnected` on a link that was connected, whatever the
 * route and whatever the transport policy. Trystero closes a connection
 * 5 s after `disconnected` (`peer.mjs`, `disconnectedCloseDelayMs`) unless
 * ICE is back in `checking` or `connected` by then, so this restart is
 * bounded by `dropRestartTimeoutMs`, under that close: an answer applied in
 * time starts fresh checks (with fresh relay candidates, from the TURN set
 * `setConfiguration` last installed), and the close timer is cleared. The
 * offering side restarts, as above; the answering side, which never
 * offers, sends `ice-ask` and the offering side restarts for it, so two
 * restarts still never cross. One drop restart per episode: the episode
 * ends when the link is back (`held`, reported with how long it was down)
 * or closes. A link whose path is wholly gone carries neither the offer
 * nor the ask, and is re-paired over signaling after Trystero closes it
 * (`PartyRejoinService.linkLost`). ICE `failed` is not restartable here:
 * Trystero closes on it at once.
 *
 * The hold. Neither page trickles (`bounded-ice-gathering.ts`), so a
 * restart's offer waits on this side's gathering and its answer on the far
 * side's, each up to a 2 s cap and more: the exchange does not fit in
 * Trystero's 5 s. So while a drop episode is being acted on, the state
 * handler Trystero installs (`peer.mjs` assigns it to
 * `onconnectionstatechange` and adds the same function for
 * `iceconnectionstatechange`) is not shown a `disconnected`, and its 5 s
 * timer is never armed. The hold ends when the exchange does (answered,
 * refused or rolled back), when this side has answered the far side's
 * offer, or `dropRestartHoldMs` after the drop, whichever is first, and
 * Trystero is then shown the state as it is: still `disconnected` arms its
 * 5 s from there, `checking` or `connected` keeps the link. A `failed` or
 * `closed` is never held. Only that one handler is gated; every other
 * listener (the diagnostics, the event log) hears every state as it comes.
 *
 * No restart, the drop's included, runs with Firefox at either end
 * (`firefoxEnd`, 2026-12-20). Chromium
 * restarting a link to Firefox stops its own messages arriving there, with
 * both sides' ICE still reading connected, whatever candidates the restart
 * carries (Firefox 150, Chromium 148), and a Firefox link whose restart
 * finds no pair in 5 s is failed outright, where Chromium keeps the old
 * one. In production 63 of 65 restarts with Firefox killed the link, and
 * its players were dropped about every 30 s. A relayed link that stays
 * relayed is the better deal. `e2e/network/ice-restart-browsers.spec.ts`
 * runs both browsers against this.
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
    /**
     * A drop episode (see the file header): `tried` once this side offered a
     * restart for it or asked the far side to, `held` when the link came
     * back to connected after that, with how long it was down. A link that
     * closes instead reports nothing here: its drop is the party's.
     */
    dropRestart?(pc: RTCPeerConnection, event: LinkDropRestartEvent): void;
}

/** A drop episode's step, for `LinkUpkeepSink.dropRestart`. */
export type LinkDropRestartEvent =
    | { kind: 'tried'; by: 'offer' | 'ask' }
    | { kind: 'held'; downMs: number };

export interface LinkUpkeepOptions {
    restartAfterMs: number;
    restartTimeoutMs: number;
    /**
     * How long a drop restart waits for its answer before it rolls back.
     * Unset, no drop restart runs.
     */
    dropRestartTimeoutMs?: number;
    /**
     * The longest Trystero's close is held after a drop (see the file
     * header). Defaults to `dropRestartTimeoutMs`.
     */
    dropRestartHoldMs?: number;
    /** How long after a restart's answer the route is read again. */
    restartSettleMs?: number;
    sink?: LinkUpkeepSink;
}

/** A restart's offer or answer on `pmd-link`, or the answering side's ask for a drop restart. */
type ControlMessage =
    | { t: 'ice-offer' | 'ice-answer'; sdp: string }
    | { t: 'ice-ask' };

const PROBE_ASK = 'q';
const PROBE_ECHO = 'r';

const clock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function parseControl(data: unknown): ControlMessage | null {
    if (typeof data !== 'string' || data.length > 64 * 1024) return null;
    try {
        const parsed: unknown = JSON.parse(data);
        if (typeof parsed !== 'object' || parsed === null) return null;
        const { t, sdp } = parsed as { t?: unknown; sdp?: unknown };
        if (t === 'ice-ask') return { t };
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

/** Whether a browser's own SDP is Firefox's, which names itself in the origin line (`o=mozilla...`). */
const firefoxSdp = (sdp: string | undefined): boolean => /^o=mozilla/m.test(sdp ?? '');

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
        /** The far side is Firefox, read as its description arrives: Chromium's `remoteDescription` drops the name. */
        private farFirefox = false;
        private linkChannelsOpened = false;
        private control: RTCDataChannel | undefined;
        private probe: RTCDataChannel | undefined;
        private probeSeq = 0;
        private readonly pendingProbes = new Map<number, { sentAt: number; resolve: (ms: number | null) => void; timer: ReturnType<typeof setTimeout> }>();
        private restartTimer: ReturnType<typeof setTimeout> | undefined;
        private restartPhase: 'idle' | 'armed' | 'offered' | 'done' = 'idle';
        private answerWaiter: ((sdp: string | null) => void) | undefined;
        /** The drop episode under way: when ICE first read `disconnected`, and whether this side acted on it. */
        private dropEpisode: { at: number; tried: boolean } | null = null;
        /** When this side last started a drop restart, so a repeated ask does not start a second. */
        private lastDropRestartAt = Number.NEGATIVE_INFINITY;
        /** The handler assigned to `onconnectionstatechange` (Trystero's), called through `forwardState`. */
        private outsideStateHandler: ((this: RTCPeerConnection, event: Event) => unknown) | null = null;
        /** Trystero's close is held (see the file header); `heldState` when a state was kept from it meanwhile. */
        private holdingClose = false;
        private heldState = false;
        private holdTimer: ReturnType<typeof setTimeout> | undefined;

        constructor(configuration?: RTCConfiguration) {
            super(configuration);
            const onState = () => this.upkeepStateChanged();
            this.addEventListener('connectionstatechange', onState);
            this.addEventListener('iceconnectionstatechange', onState);
            // After `onState`, so a drop's hold is in place before the handler hears it.
            Object.defineProperty(this, 'onconnectionstatechange', {
                configurable: true,
                enumerable: true,
                get: () => this.outsideStateHandler,
                set: (handler: unknown) => {
                    this.outsideStateHandler = typeof handler === 'function'
                        ? handler as (this: RTCPeerConnection, event: Event) => unknown
                        : null;
                },
            });
            this.addEventListener('connectionstatechange', event => this.forwardState(event));
        }

        /**
         * The handler assigned to `onconnectionstatechange`, added again for
         * ICE (as `peer.mjs` does), goes through `forwardState` too; every
         * other listener is added as it is.
         */
        override addEventListener(
            type: string,
            listener: EventListenerOrEventListenerObject,
            options?: boolean | AddEventListenerOptions,
        ): void {
            if (type === 'iceconnectionstatechange' && listener === this.outsideStateHandler) {
                super.addEventListener(type, event => this.forwardState(event), options);
                return;
            }
            super.addEventListener(type, listener, options);
        }

        override createDataChannel(label: string, init?: RTCDataChannelInit): RTCDataChannel {
            const channel = super.createDataChannel(label, init);
            if (!init?.negotiated) this.offeredConnection = true;
            return channel;
        }

        override setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
            this.farFirefox ||= firefoxSdp(description.sdp);
            return super.setRemoteDescription(description);
        }

        /** Firefox at either end: this link is never restarted (the file header). */
        private firefoxEnd(): boolean {
            return this.farFirefox || firefoxSdp(this.localDescription?.sdp);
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
            if (this.linkChannelsOpened) {
                this.watchDrop(connected);
                return;
            }
            if (!connected) return;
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
            if (message.t === 'ice-ask') {
                // The answering side saw its link drop: restart for it.
                if (this.offeredConnection) void this.dropRestart();
                return;
            }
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
            } finally {
                // An asker's hold: its checks are under way now, or the offer failed.
                this.endHold(true);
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
            if (this.getConfiguration?.().iceTransportPolicy === 'relay' || this.firefoxEnd()) return;
            const before = await this.readLink();
            if (!before || before.route !== 'relayed') return;
            await this.exchangeRestart(before, 'start');
        }

        /**
         * An ICE restart now, whatever the route (`party-mesh.ts`: a link
         * Trystero lists that carries no presence). False when there is
         * nothing to restart over: no open control channel, a restart
         * already in flight, signaling not stable, or Firefox at either end
         * (the file header). True once the offer
         * went and the exchange ran, answered or rolled back.
         */
        async restartIceNow(): Promise<boolean> {
            if (this.restartPhase === 'offered' || this.signalingState !== 'stable' || this.control?.readyState !== 'open') {
                return false;
            }
            if (this.firefoxEnd()) return false;
            clearTimeout(this.restartTimer);
            this.restartTimer = undefined;
            const before = await this.readLink();
            return this.exchangeRestart(before, 'forced');
        }

        /**
         * A drop episode (see the file header). `disconnected` opens one and
         * acts on it once; back to connected ends it as `held`. ICE moving
         * through `checking` after a restart's answer neither opens nor ends one.
         */
        private watchDrop(connected: boolean): void {
            const episode = this.dropEpisode;
            // Either state may lead: Chromium fires the ICE change while `connectionState` still reads the old one.
            const dropped = this.iceConnectionState === 'disconnected' || this.connectionState === 'disconnected';
            if (!dropped) {
                if (!connected) return;
                this.endHold(false);
                if (!episode) return;
                this.dropEpisode = null;
                if (episode.tried) options.sink?.dropRestart?.(this, { kind: 'held', downMs: Math.max(0, Math.round(clock() - episode.at)) });
                return;
            }
            // With Firefox there is nothing to act on: Trystero hears the drop, and the link often comes back by itself.
            if (episode || options.dropRestartTimeoutMs === undefined || this.firefoxEnd()) return;
            this.dropEpisode = { at: clock(), tried: false };
            if (this.offeredConnection) {
                void this.dropRestart();
                return;
            }
            if (this.control?.readyState !== 'open') return;
            try {
                this.control.send(JSON.stringify({ t: 'ice-ask' } satisfies ControlMessage));
            } catch {
                return;
            }
            // Held until the offer it asked for is answered, or the hold runs out.
            this.startHold();
            this.dropEpisode.tried = true;
            options.sink?.dropRestart?.(this, { kind: 'tried', by: 'ask' });
        }

        /**
         * The offering side's drop restart: for its own drop, or for the far
         * side's ask. Nothing while a restart is already in flight, or within
         * one answer bound of the last drop restart (an ask that crossed it).
         */
        private async dropRestart(): Promise<void> {
            const timeoutMs = options.dropRestartTimeoutMs;
            if (timeoutMs === undefined || this.restartPhase === 'offered' || this.firefoxEnd()) return;
            if (this.signalingState !== 'stable' || this.control?.readyState !== 'open') return;
            const now = clock();
            if (now - this.lastDropRestartAt < timeoutMs) return;
            this.lastDropRestartAt = now;
            clearTimeout(this.restartTimer);
            this.restartTimer = undefined;
            // Marked before the stats read, so a second ask or state change cannot start another.
            this.restartPhase = 'offered';
            // Only for this side's own drop: an ask on a link this side reads as live has nothing to hold.
            if (this.dropEpisode) {
                this.dropEpisode.tried = true;
                this.startHold();
            }
            options.sink?.dropRestart?.(this, { kind: 'tried', by: 'offer' });
            try {
                const before = await this.readLink();
                this.restartPhase = 'done';
                await this.exchangeRestart(before, 'dropped', timeoutMs);
            } finally {
                this.restartPhase = 'done';
                this.endHold(true);
            }
        }

        /** The offer, the answer and the read after (see the file header). */
        private async exchangeRestart(before: PeerLinkStats | null, why: 'start' | 'forced' | 'dropped', timeoutMs = options.restartTimeoutMs): Promise<boolean> {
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
                    const timer = setTimeout(() => resolve(null), timeoutMs);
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
            // A drop restart's checks are under way: Trystero may hear the state now.
            this.endHold(true);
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

        /** Show Trystero's handler a state change, unless it is a `disconnected` the hold keeps from it. */
        private forwardState(event: Event): void {
            const handler = this.outsideStateHandler;
            if (this.holdingClose && this.onlyDisconnected()) {
                this.heldState = true;
                return;
            }
            // Anything else ends the hold: Trystero must hear a failure, and a link back needs none.
            this.endHold(false);
            handler?.call(this, event);
        }

        /** `disconnected` and nothing worse: the one state the hold keeps from Trystero. */
        private onlyDisconnected(): boolean {
            const dropped = this.iceConnectionState === 'disconnected' || this.connectionState === 'disconnected';
            const ended = this.iceConnectionState === 'failed' || this.iceConnectionState === 'closed'
                || this.connectionState === 'failed' || this.connectionState === 'closed';
            return dropped && !ended;
        }

        private startHold(): void {
            if (this.holdingClose) return;
            this.holdingClose = true;
            const holdMs = options.dropRestartHoldMs ?? options.dropRestartTimeoutMs ?? 0;
            this.holdTimer = setTimeout(() => this.endHold(true), holdMs);
        }

        /** End the hold; `replay` shows Trystero the state it was kept from, as it is now. */
        private endHold(replay: boolean): void {
            if (!this.holdingClose) return;
            clearTimeout(this.holdTimer);
            this.holdTimer = undefined;
            this.holdingClose = false;
            const held = this.heldState;
            this.heldState = false;
            if (replay && held && this.connectionState !== 'closed') {
                this.outsideStateHandler?.call(this, new Event('connectionstatechange'));
            }
        }

        private endUpkeep(): void {
            clearTimeout(this.restartTimer);
            this.restartTimer = undefined;
            this.restartPhase = 'done';
            this.dropEpisode = null;
            clearTimeout(this.holdTimer);
            this.holdTimer = undefined;
            this.holdingClose = false;
            this.heldState = false;
            this.answerWaiter?.(null);
            for (const pending of this.pendingProbes.values()) {
                clearTimeout(pending.timer);
                pending.resolve(null);
            }
            this.pendingProbes.clear();
        }
    };
}
