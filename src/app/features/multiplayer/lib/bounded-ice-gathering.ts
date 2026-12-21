import { candidateRelayProtocol } from './connection-diagnostics';

/**
 * How long a party offer or answer waits for its candidates: until gathering
 * ends, and never longer than a cap.
 *
 * The party room does not trickle ICE (`trickleIce: false` in
 * `PartySessionService`'s join config; e2e/network/README.md, "Why rtt-150
 * could end on two pairs"): each offer and answer carries the candidates
 * gathered for it, because a candidate the far page never sees reaches it
 * as a peer-reflexive one, which Chromium ranks above every signalled direct
 * candidate when it came through TURN. Trystero 0.26 alone gets both ends of
 * that wrong (its `peer.ts`, neither configurable):
 *
 *  - it sends 150 ms after the last relay candidate, and a TURN/TCP relay
 *    candidate typically comes one TURN round trip after the UDP one, so it
 *    missed the description and won the far page's ranking (the matrix's
 *    loss-10 row, measured 2026-11-08);
 *  - with no relay candidate it waits for gathering to end or 15 s, and
 *    production's TURN is `turn:...:3478` over UDP and TCP, nothing on 443:
 *    on a network that blocks 3478 every offer and answer would wait 15 s.
 *
 * So `joinRoom` is handed this subclass (inside its `rtcPolyfill`).
 * Trystero awaits `setLocalDescription` and only then starts its own wait,
 * so here that promise resolves once gathering has ended (Trystero then
 * sends at once, every candidate in it) or once `capMs` have passed since
 * the call. At the cap, gathering still running, it also dispatches the
 * end-of-candidates event (an `icecandidate` with a null candidate, which
 * Trystero's wait listens for) as soon as that wait is listening, so the
 * description goes with what has been gathered. Only for a room that does
 * not trickle: a trickling one would hold its first candidates back too.
 *
 * The cap never sends a description with nothing another network can
 * reach. Without trickling, a candidate gathered after the description has
 * gone never reaches the far page, so a description with no srflx or relay
 * candidate (or none at all) cannot connect, and Trystero only tries again
 * once its own timers let the attempt go: about 20 s an attempt, after
 * ICE gives up at 15 s. A device or network whose first routable candidate
 * takes longer than the cap paid that on every attempt, and two players
 * could go a minute without meeting (deploy run 46789465463: a loaded
 * runner took 4.6 s to gather each page's one relay candidate, so both
 * descriptions left at 2 s with no candidates and the e2e's 45 s ran out;
 * `cafe-song-party.spec.ts`). So when the cap comes with no routable
 * candidate yet, the wait goes on until the first one is gathered,
 * gathering ends, the connection closes, or `backstopMs` have passed since
 * the call, and the description then goes as at the cap. A connection with
 * no STUN or TURN server can only gather host candidates, so there any
 * candidate counts.
 *
 * The answering side also holds the offer's candidates back until that same
 * wait ends (`setRemoteDescription` takes the offer without them, and they
 * are added after), so it checks no pair before its own gathering is over.
 * An answerer that checks while gathering can connect through its first
 * relay candidate before its host or srflx one exists, and Chromium stops
 * gathering once a pair is strongly connected: its answer then carries no
 * direct candidate, and the party runs through TURN when a direct route was
 * there (the matrix's loss-10 row, where a lost STUN request left A's TCP
 * relay its first candidate; e2e/network/README.md). The offering side
 * never checks before the answer comes, by which time it has gathered.
 *
 * The cap is adaptive (ticket 5337 follow-up, 2026-12-02). A fixed 2 s cap
 * sent whatever had been gathered by then, and on a slow home router that
 * could be a srflx candidate and a TCP relay with the UDP relay (or an IPv6
 * srflx) a few hundred milliseconds behind: the far page then had no UDP
 * relay to pair with, and the party rode TURN over TCP when TURN over UDP
 * was there. So at `capMs` the description goes only once its set is
 * COMPLETE (`GatheredSet.complete`): a srflx candidate, a UDP relay when
 * the configuration names a UDP TURN server, and an IPv6 srflx when an
 * IPv6 candidate showed the device has IPv6 at all. A set that is not
 * complete waits on, to `extendedCapMs`, and goes from there with any
 * routable candidate, as it went at the cap before. A connection already
 * CONNECTED when it gathers (an ICE restart over a live link,
 * `peer-link-upkeep.ts`) has nothing to hurry for: the working link carries
 * the party meanwhile, so it waits for gathering to end, or the backstop.
 *
 * "Gathering has ended" means THIS description's gathering. On a restart
 * `iceGatheringState` still reads `complete`, from the round before, when
 * `setLocalDescription` resolves, and the new round starts just after.
 * Taking that for the end sent every restart's offer and answer with no
 * candidate in it (found 2026-12-20): Chromium then kept the old pair, so a
 * restart never found a better route, and Firefox failed the link 5 s later,
 * which dropped its players about every 30 s. A description with new ICE
 * credentials therefore waits for its own `complete` event
 * (e2e/network/ice-restart-browsers.spec.ts, in both browsers).
 */
export interface GatherBounds {
    /** The earliest a description goes before gathering ends, and then only with a complete set. */
    capMs: number;
    /** From here any routable candidate will do (the old fixed cap). Defaults to `capMs`. */
    extendedCapMs?: number;
    /** The latest, routable candidate or not. */
    backstopMs: number;
}

/**
 * `base` with the bounded wait (see above).
 */
export function boundIceGathering(
    base: typeof RTCPeerConnection,
    { capMs, backstopMs, extendedCapMs = capMs }: GatherBounds,
): typeof RTCPeerConnection {
    return class BoundedGatheringPeerConnection extends base {
        private endGatheringWait: (() => void) | undefined;
        /** The remote offer's candidates, while this side gathers for its answer. */
        private heldCandidates: RTCIceCandidateInit[] | null = null;

        override setLocalDescription(description?: RTCLocalSessionDescriptionInit): Promise<void> {
            const ufragBefore = iceUfrag(this.localDescription?.sdp);
            const set = description === undefined ? super.setLocalDescription() : super.setLocalDescription(description);
            if (description?.type === 'rollback') {
                this.heldCandidates = null;
                return set;
            }
            const gathered = this.gatheringEndsOrCap();
            return set.then(() => {
                // New credentials are a new gathering: `complete` here is the last one's.
                const restarted = ufragBefore !== null && iceUfrag(this.localDescription?.sdp) !== ufragBefore;
                if (this.iceGatheringState === 'complete' && !restarted) this.endGatheringWait?.();
                return gathered;
            }).then(() => this.releaseHeldCandidates());
        }

        override setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
            if (description.type !== 'offer' || !description.sdp) return super.setRemoteDescription(description);
            const { sdp, candidates } = splitCandidates(description.sdp);
            this.heldCandidates = candidates;
            return super.setRemoteDescription({ type: 'offer', sdp }).catch((error: unknown) => {
                this.heldCandidates = null;
                throw error;
            });
        }

        override addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
            // A trickling peer's candidate waits with the offer's.
            if (this.heldCandidates && candidate) {
                this.heldCandidates.push(candidate);
                return Promise.resolve();
            }
            return super.addIceCandidate(candidate);
        }

        override close(): void {
            this.heldCandidates = null;
            this.endGatheringWait?.();
            super.close();
        }

        /**
         * The held candidates, added as the description would have added them:
         * one the browser refuses is skipped, as `setRemoteDescription` skips
         * a candidate line it cannot use.
         */
        private async releaseHeldCandidates(): Promise<void> {
            const held = this.heldCandidates;
            this.heldCandidates = null;
            if (!held || this.signalingState === 'closed') return;
            for (const candidate of held) await super.addIceCandidate(candidate).catch(() => undefined);
        }

        /**
         * Resolves when gathering ends, the connection closes, at `capMs`
         * once the set is complete, at `extendedCapMs` once anything
         * routable is gathered, or at `backstopMs`. A connection that is
         * already connected (a restart) skips both caps.
         */
        private gatheringEndsOrCap(): Promise<void> {
            this.endGatheringWait?.();
            const live = this.iceConnectionState === 'connected' || this.iceConnectionState === 'completed';
            const gathered = new GatheredSet(typeof this.getConfiguration === 'function' ? this.getConfiguration() : undefined);
            return new Promise(resolve => {
                let pastCap = false;
                let pastExtended = false;
                const onState = () => {
                    if (this.iceGatheringState === 'complete') end(false);
                };
                const onCandidate = (event: Event) => {
                    const candidate = (event as RTCPeerConnectionIceEvent).candidate;
                    if (!candidate?.candidate) return;
                    gathered.add(candidate.candidate, candidateRelayProtocol(candidate));
                    check();
                };
                const check = () => {
                    if (live) return;
                    gathered.addDescription(this.localDescription?.sdp);
                    if ((pastCap && gathered.complete()) || (pastExtended && gathered.routable())) end(true);
                };
                const end = (capped: boolean) => {
                    clearTimeout(cap);
                    clearTimeout(extended);
                    clearTimeout(backstop);
                    this.removeEventListener('icegatheringstatechange', onState);
                    this.removeEventListener('icecandidate', onCandidate);
                    if (this.endGatheringWait === endNow) this.endGatheringWait = undefined;
                    resolve();
                    // After Trystero's continuation has attached its listener.
                    if (capped) setTimeout(() => {
                        if (this.iceGatheringState !== 'complete' && this.signalingState !== 'closed') this.dispatchEvent(endOfCandidates());
                    }, 0);
                };
                const endNow = () => end(false);
                const cap = setTimeout(() => {
                    pastCap = true;
                    check();
                }, capMs);
                const extended = setTimeout(() => {
                    pastCap = true;
                    pastExtended = true;
                    check();
                }, Math.max(capMs, extendedCapMs));
                const backstop = setTimeout(() => end(true), Math.max(capMs, extendedCapMs, backstopMs));
                this.addEventListener('icegatheringstatechange', onState);
                this.addEventListener('icecandidate', onCandidate);
                this.endGatheringWait = endNow;
            });
        }
    };
}

/**
 * What one gathering has produced, as far as the cap needs to know: which
 * kinds of candidate another network can reach. Read from each candidate's
 * line (its `typ` token and whether its address is IPv6) and, for a relay,
 * the browser's `relayProtocol`. Nothing is kept but these flags.
 */
export class GatheredSet {
    private srflx = false;
    private srflxV6 = false;
    private sawV6 = false;
    private relay = false;
    private udpRelay = false;
    private host = false;
    /** Relay lines whose protocol an event named, so a description's copy of them is not guessed at. */
    private readonly relayProtocols = new Map<string, string>();
    private readonly hasServers: boolean;
    private readonly wantsSrflx: boolean;
    private readonly wantsUdpRelay: boolean;

    constructor(configuration: RTCConfiguration | undefined) {
        const servers = configuration?.iceServers;
        const urls = (servers ?? []).flatMap(server => (typeof server.urls === 'string' ? [server.urls] : server.urls));
        this.hasServers = servers === undefined || servers.length > 0;
        const relayOnly = configuration?.iceTransportPolicy === 'relay';
        this.wantsSrflx = !relayOnly && urls.some(url => /^(?:stun|turn):/i.test(url));
        this.wantsUdpRelay = urls.some(url => /^turn:/i.test(url) && !/[?&]transport=tcp\b/i.test(url));
    }

    /** One gathered candidate line; `relayProtocol` is the browser's, when it says. */
    add(line: string, relayProtocol?: string | null): void {
        const fields = line.trim().replace(/^a=/, '').split(/\s+/);
        const typ = fields[fields.indexOf('typ') + 1];
        const v6 = (fields[4] ?? '').includes(':');
        if (v6) this.sawV6 = true;
        if (typ === 'host') this.host = true;
        if (typ === 'srflx') {
            this.srflx = true;
            if (v6) this.srflxV6 = true;
        }
        if (typ === 'relay') {
            this.relay = true;
            const known = relayProtocol ?? this.relayProtocols.get(line);
            if (relayProtocol) this.relayProtocols.set(line, relayProtocol);
            // A browser that does not say is taken at its word for UDP, the first relay it gathers.
            if (known === undefined || known === 'udp') this.udpRelay = true;
        }
    }

    /** Every candidate line in a local description gathered so far. */
    addDescription(sdp: string | undefined): void {
        for (const line of (sdp ?? '').split(/\r?\n/)) {
            if (line.startsWith('a=candidate:')) this.add(line.slice(2));
        }
    }

    /**
     * A srflx or relay candidate. With no STUN or TURN server configured
     * the connection can gather nothing but host candidates, so any
     * candidate is as good as it gets.
     */
    routable(): boolean {
        return this.srflx || this.relay || (!this.hasServers && this.host);
    }

    /** Everything the configuration can be expected to give, so waiting longer buys nothing. */
    complete(): boolean {
        if (!this.hasServers) return this.host;
        if (this.wantsSrflx && !this.srflx) return false;
        if (this.wantsUdpRelay && !this.udpRelay) return false;
        if (this.wantsSrflx && this.sawV6 && !this.srflxV6) return false;
        return this.routable();
    }
}

/**
 * A description's SDP without its candidate lines, and those lines as the
 * candidates `addIceCandidate` takes (each with its m-section's index and mid).
 * `a=end-of-candidates` goes too: added after the candidates, it would only
 * say what their absence from the description says already.
 */
export function splitCandidates(sdp: string): { sdp: string; candidates: RTCIceCandidateInit[] } {
    const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
    const kept: string[] = [];
    const found: { line: string; section: number }[] = [];
    const mids: (string | null)[] = [];
    let section = -1;
    for (const line of sdp.split(eol)) {
        if (line.startsWith('m=')) mids[++section] = null;
        if (section >= 0 && line.startsWith('a=mid:')) mids[section] = line.slice('a=mid:'.length);
        if (section >= 0 && line.startsWith('a=candidate:')) found.push({ line: line.slice(2), section });
        else if (line !== 'a=end-of-candidates') kept.push(line);
    }
    return {
        sdp: kept.join(eol),
        candidates: found.map(({ line, section: index }) => ({ candidate: line, sdpMLineIndex: index, sdpMid: mids[index] })),
    };
}

/** A description's ICE username fragment (its first), which every restart changes; null without one. */
function iceUfrag(sdp: string | undefined): string | null {
    return /^a=ice-ufrag:(\S+)/m.exec(sdp ?? '')?.[1] ?? null;
}

/** `icecandidate` with a null candidate: the browser's own "gathering is over". */
function endOfCandidates(): Event {
    if (typeof RTCPeerConnectionIceEvent === 'function') return new RTCPeerConnectionIceEvent('icecandidate', { candidate: null });
    return Object.assign(new Event('icecandidate'), { candidate: null });
}
