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
 */
export function boundIceGathering(base: typeof RTCPeerConnection, capMs: number): typeof RTCPeerConnection {
    return class BoundedGatheringPeerConnection extends base {
        private endGatheringWait: (() => void) | undefined;

        override setLocalDescription(description?: RTCLocalSessionDescriptionInit): Promise<void> {
            const set = description === undefined ? super.setLocalDescription() : super.setLocalDescription(description);
            if (description?.type === 'rollback') return set;
            const gathered = this.gatheringEndsOrCap();
            return set.then(() => {
                if (this.iceGatheringState === 'complete') this.endGatheringWait?.();
                return gathered;
            });
        }

        override close(): void {
            this.endGatheringWait?.();
            super.close();
        }

        /** Resolves when gathering ends, the connection closes, or `capMs` pass. */
        private gatheringEndsOrCap(): Promise<void> {
            this.endGatheringWait?.();
            return new Promise(resolve => {
                const onState = () => {
                    if (this.iceGatheringState === 'complete') end(false);
                };
                const end = (capped: boolean) => {
                    clearTimeout(cap);
                    this.removeEventListener('icegatheringstatechange', onState);
                    if (this.endGatheringWait === endNow) this.endGatheringWait = undefined;
                    resolve();
                    // After Trystero's continuation has attached its listener.
                    if (capped) setTimeout(() => {
                        if (this.iceGatheringState !== 'complete' && this.signalingState !== 'closed') this.dispatchEvent(endOfCandidates());
                    }, 0);
                };
                const endNow = () => end(false);
                const cap = setTimeout(() => end(true), capMs);
                this.addEventListener('icegatheringstatechange', onState);
                this.endGatheringWait = endNow;
            });
        }
    };
}

/** `icecandidate` with a null candidate: the browser's own "gathering is over". */
function endOfCandidates(): Event {
    if (typeof RTCPeerConnectionIceEvent === 'function') return new RTCPeerConnectionIceEvent('icecandidate', { candidate: null });
    return Object.assign(new Event('icecandidate'), { candidate: null });
}
